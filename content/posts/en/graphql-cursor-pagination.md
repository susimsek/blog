---
title: 'GraphQL Cursor Pagination for Large Lists'
publishedDate: '2026-09-19'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Design a GraphQL connection with stable cursors, keyset SQL, bounded page sizes, and a clear hasNextPage result.'
thumbnail: '/images/graphql-cursor-pagination-thumbnail.webp'
topics:
  - id: 'graphql'
    name: 'GraphQL'
    color: 'pink'
---

Offset pagination is easy to start with, but deep offsets can make a database scan and discard many rows. Cursor pagination asks for records after a known position instead. This tutorial builds a forward GraphQL connection backed by a stable database ordering.

## 🌟 What You Will Build

The API will return `edges`, each containing a post and an opaque cursor, plus `pageInfo` for the next request. The database will sort by `created_at` and a unique ID, fetch one extra row to detect another page, and use that same ordering in the cursor boundary.

```mermaid
flowchart LR
  accTitle: Cursor pagination request flow
  accDescr: The client sends first and after to the resolver. The resolver queries one extra ordered row, then returns edges and pageInfo to the client.
  Client[Client] -->|first and after| Resolver[Resolver]
  Resolver -->|ordered query, first + 1| Database[(Database)]
  Database -->|rows| Resolver
  Resolver -->|edges and pageInfo| Client
```

## 📋 Prerequisites

- A GraphQL schema and resolver for a list of records.
- A relational database with a timestamp and unique identifier for each post.
- Familiarity with GraphQL arguments, object types, and parameterized SQL.

## 🛠️ Step 1: Define a Connection Shape

A connection makes pagination metadata part of the schema rather than a convention hidden in client code. The cursor is a string to the client; its internal representation belongs to the server.

This edge-and-page-info shape follows the [Relay Cursor Connections Specification](https://relay.dev/graphql/connections.htm); GraphQL itself does not prescribe a pagination model.

```graphql filename="schema.graphql"
type Post {
  id: ID!
  title: String!
  createdAt: String!
}

type PostEdge {
  node: Post!
  cursor: String!
}

type PageInfo {
  hasNextPage: Boolean!
  hasPreviousPage: Boolean!
  startCursor: String
  endCursor: String
}

type PostConnection {
  edges: [PostEdge!]!
  pageInfo: PageInfo!
}

type Query {
  posts(first: Int!, after: String): PostConnection!
}
```

`first` asks for a page size and `after` carries the previous page's ending cursor. Validate `first` in the resolver, for example allowing values from 1 through 100. Compute `hasPreviousPage` with an existence query using the same filters and ordering boundary; do not return a guessed value.

## 🛠️ Step 2: Choose a Total, Stable Ordering

Sorting only by a timestamp is not enough because several posts may share the same value. Add a unique tie-breaker and use both fields in the index and cursor comparison.

```sql filename="posts.sql"
CREATE INDEX posts_created_at_id_idx
    ON posts (created_at DESC, id DESC);
```

For this tutorial, both columns are non-null and `id` is unique. The pair (`created_at`, `id`) therefore gives each row a stable position. If the selected sort field can change while a client paginates, records may move across page boundaries; prefer an immutable ordering key or document that behavior.

## 🛠️ Step 3: Encode and Validate a Cursor

A cursor can be a base64url-encoded JSON object containing the ordering values and a format version. Base64url makes the value convenient to transport, not secret or tamper-proof, so decode and validate it on every request.

```json filename="cursor.json"
{
  "v": 1,
  "createdAt": "2026-12-06T10:00:00.123456Z",
  "id": "6b02cf56-0c99-4d80-9d73-ec13af2e4a25"
}
```

:::warning
Keep the timestamp at the same precision returned by the database. Reject malformed cursors, unsupported versions, and IDs or timestamps that do not match the expected types. Reapply the caller's filters and authorization rules on every page; possession of a cursor must never grant access to a record.
:::

## 🛠️ Step 4: Fetch One Extra Row

The first page has no cursor boundary. For later pages, select rows older than the cursor in descending order. In either case, request `first + 1` rows so the resolver can determine whether another page exists without a separate count query.

```sql filename="posts.sql" {10-11}
-- First page
SELECT id, title, created_at
FROM posts
ORDER BY created_at DESC, id DESC
LIMIT $1;

-- Following page
SELECT id, title, created_at
FROM posts
WHERE (created_at, id) < ($1, $2)
ORDER BY created_at DESC, id DESC
LIMIT $3;
```

Pass validated values as SQL parameters: `$1` is the cursor timestamp and `$2` its ID for the second query; `$3` is the bounded limit. Never concatenate cursor data into SQL. To calculate `hasPreviousPage` for a forward request, check whether a matching row exists at or before the cursor's position in the descending result order, using the same authorization and filter predicates.

## 🧪 Step 5: Build the Page and Request Its Successor

If the database returns more than `first` rows, remove the extra row and set `hasNextPage` to true. Build each edge cursor from that row's exact ordering values; `endCursor` is the final returned edge's cursor, or null when the page is empty.

```graphql filename="posts.graphql"
query NextPostsPage($cursor: String!) {
  posts(first: 2, after: $cursor) {
    edges {
      cursor
      node {
        id
        title
        createdAt
      }
    }
    pageInfo {
      hasNextPage
      hasPreviousPage
      startCursor
      endCursor
    }
  }
}
```

Set the `$cursor` variable to the previous response's `endCursor`. Expect at most two edges here and `hasNextPage: true` only when the extra row was found. For an empty result, return an empty `edges` list and null start/end cursors. Avoid calculating `totalCount` on every page unless the product needs it; a full count can be more expensive than fetching the page.

## 🛠️ Step 6: Test Boundary Cases

Test the resolver against data where timestamps are tied, because that is where a timestamp-only cursor skips or repeats records. Also test empty lists, the final partial page, a deleted cursor row, malformed cursor input, and maximum page size.

With a stable dataset, concatenate the nodes from every page and compare them with one query using the same sort order. Every ID should appear once, in order. Then add concurrent inserts between requests: explain whether new records should appear in the current traversal or only after the client starts a new one.

---

## 🏁 Conclusion

A reliable cursor connection uses one stable ordering in its cursor, SQL predicate, and index, then fetches one extra row to report whether another page exists. Before production, add authorization and filter-boundary tests, measure the query plan on realistic data, and version the cursor format so future ordering changes can be handled deliberately.
