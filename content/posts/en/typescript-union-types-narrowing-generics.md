---
title: 'TypeScript Fundamentals: Union Types, Narrowing, and Generics'
publishedDate: '2026-12-05'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Model related values with union types, narrow them safely at runtime, and use generics to preserve useful relationships across reusable functions.'
thumbnail: '/images/typescript-union-types-narrowing-generics-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'typescript'
    name: 'TypeScript'
    color: 'yellow'
  - id: 'react'
    name: 'React'
    color: 'cyan'
  - id: 'beginner-guide'
    name: 'Beginner Guide'
    color: 'pink'
---

TypeScript becomes much more useful when a value can take several valid shapes without losing its safety. This tutorial builds a small search-result flow to show how unions describe those shapes, narrowing selects the right one, and generics keep reusable helpers precise.

## 🌟 Describe real alternatives without giving up type safety

A union type says that a value is one member of a known set, such as a book result or an author result. Narrowing uses runtime checks to determine which member is present before accessing its specific fields. Generics let a function work with many types while preserving the connection between what goes in and what comes out.

We will model a search response, handle its variants exhaustively, validate unknown input, and add generic collection and API-result helpers. These ideas are useful in React props, component states, and data returned by services: the same patterns make valid states explicit and keep invalid assumptions visible during development. Type annotations do not validate incoming JSON at runtime, so the example also includes a small parser at that boundary.

## 📋 Prerequisites

- Node.js and a TypeScript compiler available in a terminal. Run `node --version` and `tsc --version`; both should print installed versions.
- A working directory where you can create a `src` folder and save the files below.
- Basic familiarity with JavaScript objects, functions, and `if` statements. No React package is needed; the examples are plain TypeScript and can be reused in React code.

The snippets use the TypeScript Handbook's [union types](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html#union-types), [narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html), and [generics](https://www.typescriptlang.org/docs/handbook/2/generics.html) guidance.

## 🛠️ Step 1: Model search results as a union

Create `src/search.ts`. Each object has a `kind` field with a string literal value. That field is the discriminant: it identifies the variant and lets TypeScript expose only the fields that belong to it. The result is more informative than an object with many optional fields, where a book might accidentally have no title or an author might carry irrelevant book data.

```typescript filename="search.ts"
export type SearchResult =
  | { kind: 'book'; id: string; title: string; isbn: string }
  | { kind: 'author'; id: string; name: string; bookCount: number };

export function formatResult(result: SearchResult): string {
  if (result.kind === 'book') {
    return `${result.title} (ISBN ${result.isbn})`;
  }

  return `${result.name}: ${result.bookCount} books`;
}
```

Outside the `if`, the compiler knows `result` is still a `SearchResult`, so reading `result.title` there would fail: author results do not have that field. Inside the book branch, the literal comparison narrows the type to the book shape. This is a useful design signal. If two values need unrelated fields and behavior, represent them as distinct alternatives instead of making every field optional.

## 🛠️ Step 2: Narrow variants and make the switch exhaustive

As the union grows, a `switch` statement makes each supported case visible. Add an `assertNever` helper and replace `formatResult` in `src/search.ts` with the version below. Its default branch accepts only `never`, a type with no possible values. If you later add a third member to `SearchResult` but forget to handle it, the compiler reports an error at that branch.

```typescript filename="search.ts"
export type SearchResult =
  | { kind: 'book'; id: string; title: string; isbn: string }
  | { kind: 'author'; id: string; name: string; bookCount: number };

function assertNever(value: never): never {
  throw new Error(`Unexpected search result: ${JSON.stringify(value)}`);
}

export function formatResult(result: SearchResult): string {
  switch (result.kind) {
    case 'book':
      return `${result.title} (ISBN ${result.isbn})`;
    case 'author':
      return `${result.name}: ${result.bookCount} books`;
    default:
      return assertNever(result);
  }
}
```

The runtime check and the type check solve different problems. A `switch` handles values that actually arrive; exhaustiveness makes changes to the declared union harder to overlook. The TypeScript [narrowing handbook](https://www.typescriptlang.org/docs/handbook/2/narrowing.html#discriminated-unions) explains how literal discriminants narrow union members. For a two-variant union, an `if`/`else` can be enough; use the explicit `never` check when missing a case could produce a misleading result.

## 🧪 Step 3: Validate unknown data before treating it as a union

Static types cannot prove that a network response matches `SearchResult`. Accept external input as `unknown`, check its shape, and construct a typed value only after each required field passes validation. Create `src/parse-search-result.ts`:

```typescript filename="parse-search-result.ts"
import type { SearchResult } from './search';

export function parseSearchResult(value: unknown): SearchResult | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const record = value as Record<string, unknown>;

  if (
    record.kind === 'book' &&
    typeof record.id === 'string' &&
    typeof record.title === 'string' &&
    typeof record.isbn === 'string'
  ) {
    return {
      kind: 'book',
      id: record.id,
      title: record.title,
      isbn: record.isbn,
    };
  }

  if (
    record.kind === 'author' &&
    typeof record.id === 'string' &&
    typeof record.name === 'string' &&
    typeof record.bookCount === 'number' &&
    Number.isInteger(record.bookCount) &&
    record.bookCount >= 0
  ) {
    return {
      kind: 'author',
      id: record.id,
      name: record.name,
      bookCount: record.bookCount,
    };
  }

  return null;
}
```

The assertion to `Record<string, unknown>` only gives safe property access after confirming that the input is a non-null object. Each property still has type `unknown` until its check succeeds; the returned object is built from those checked values rather than casting the whole payload to `SearchResult`. A malformed record, an unsupported `kind`, or a negative/non-integer author count returns `null`. For larger schemas, a runtime validation library can reduce repetitive checks, but the boundary must still be validated somewhere.

## 🛠️ Step 4: Use generics to preserve input and output types

Create `src/collections.ts`. A generic function can accept values of any element type and return that same type, rather than falling back to `any` or losing information. The `keyof` constraint on `getProperty` restricts the key to one that exists on the supplied object, while `T[K]` describes the corresponding value type.

```typescript filename="collections.ts"
export function first<T>(values: readonly T[]): T | undefined {
  return values[0];
}

export function getProperty<T, K extends keyof T>(value: T, key: K): T[K] {
  return value[key];
}
```

The compiler infers `T` from the argument, so callers usually do not need to write type arguments. `first` returns `T | undefined` because an empty array has no first element. `getProperty` accepts a valid property name and returns its actual type: asking for a book's `title` produces a `string`, while asking for `bookCount` produces a `number`. A key such as `publisher` is rejected when the object has no such property. See the Handbook sections on [generic functions](https://www.typescriptlang.org/docs/handbook/2/generics.html#generic-functions) and [keyof type operator](https://www.typescriptlang.org/docs/handbook/2/keyof-types.html).

## 🛠️ Step 5: Combine a generic with a discriminated union

An API result has a success state with data and an error state with a message. Make the result generic so the success payload can be any type while the state-specific fields remain clear. Add `src/api-result.ts`:

```typescript filename="api-result.ts"
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string };

export function unwrap<T>(result: ApiResult<T>): T {
  if (result.ok) {
    return result.data;
  }

  throw new Error(result.error);
}
```

When `ok` is true, narrowing makes `data` available and preserves its `T` type. In the other branch, TypeScript knows the result has an `error` string. A value such as `ApiResult<SearchResult[]>` therefore carries both the state information and the exact successful payload type through the function. This is often easier to reason about than a generic result with optional `data` and `error` fields, which permits states where both fields are missing or present together.

## ▶️ Step 6: Run the example and check the compiler

Create `src/demo.ts` to connect the parser and helpers. The raw payload is deliberately typed `unknown`; the demo stops if parsing fails, then wraps the results in the generic API type. The final property lookup happens only after narrowing the result to a book.

```typescript filename="demo.ts"
import { formatResult, type SearchResult } from './search';
import { parseSearchResult } from './parse-search-result';
import { first, getProperty } from './collections';
import { unwrap, type ApiResult } from './api-result';

const payload: unknown = {
  kind: 'book',
  id: 'b-1',
  title: 'Refactoring',
  isbn: '9780201485677',
};

const parsed = parseSearchResult(payload);
if (!parsed) {
  throw new Error('Invalid search payload');
}

const results: SearchResult[] = [parsed, { kind: 'author', id: 'a-1', name: 'Martin Fowler', bookCount: 12 }];
const response: ApiResult<SearchResult[]> = { ok: true, data: results };
const firstResult = first(unwrap(response));

if (firstResult) {
  console.log(formatResult(firstResult));
}

const book = results.find(result => result.kind === 'book');
if (book?.kind === 'book') {
  console.log(getProperty(book, 'title'));
}
```

Type-check the complete example from the project root:

```bash
tsc --ignoreConfig --strict --noEmit src/demo.ts
```

The compiler should exit with code `0` and print no diagnostics. Because `demo.ts` imports the other files, this checks all five modules. TypeScript 6 reports an error when explicit file arguments are used beside a `tsconfig.json`; `--ignoreConfig` makes this an isolated check using the options shown here. See the official [TypeScript 6.0 release notes](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-6-0.html#specifying-command-line-files-when-tsconfigjson-exists-is-now-an-error). On earlier compiler versions, omit that flag or run the example outside a directory containing `tsconfig.json`. To run it without placing generated JavaScript in the project, compile into a temporary directory:

```bash
out_dir="$(mktemp -d)"
tsc --ignoreConfig --strict --target ES2022 --module commonjs --outDir "$out_dir" src/demo.ts
node "$out_dir/demo.js"
```

The output should be `Refactoring (ISBN 9780201485677)` followed by `Refactoring`. If you temporarily add a new `kind` to `SearchResult` without adding a matching case, the strict check should instead point to `assertNever(result)`. Restore the handled union after this check. These validations confirm the declared examples; they do not replace tests for the actual service response or application behavior.

---

## 🏁 Conclusion

Unions make the allowed alternatives explicit, narrowing connects runtime checks to safe field access, and generics preserve useful type relationships in reusable code. The search flow adds a runtime parser where external data enters, then keeps those guarantees as the data moves through helpers. Before using the pattern in production, add tests for malformed payloads and every union variant, and validate the real API contract at its boundary.
