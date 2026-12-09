# Multilingual Blog Platform

[![Vercel Website](https://img.shields.io/badge/Vercel-Website-000000?logo=vercel&logoColor=white)](https://suaybsimsek.com)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE.md)
[![CI](https://github.com/susimsek/blog/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/susimsek/blog/actions/workflows/ci.yml)
[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=blog&metric=alert_status)](https://sonarcloud.io/summary/overall?id=blog&branch=main)
[![Coverage](https://sonarcloud.io/api/project_badges/measure?project=blog&metric=coverage)](https://sonarcloud.io/summary/overall?id=blog&branch=main)
[![Docker Image Size](https://img.shields.io/docker/image-size/suayb/blog/main?label=Docker%20image)](https://hub.docker.com/r/suayb/blog)
[![Node.js](https://img.shields.io/badge/Node.js-26.13-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![pnpm](https://img.shields.io/badge/pnpm-12.18-F69220?logo=pnpm&logoColor=white)](https://pnpm.io/)
[![Go](https://img.shields.io/badge/Go-1.27-00ADD8?logo=go)](https://go.dev/)
[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![GraphQL](https://img.shields.io/badge/GraphQL-API-E10098?logo=graphql&logoColor=white)](https://graphql.org/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Database-47A248?logo=mongodb&logoColor=white)](https://www.mongodb.com/)

This repository is a multilingual blog platform with a static-exported Next.js frontend and a Go backend for GraphQL, GraphiQL, and newsletter flows.

## Table of Contents

- [Features](#features)
- [Requirements](#requirements)
- [Tech Stack](#tech-stack)
- [Project Layout](#project-layout)
- [Local Development](#local-development)
- [Backend API Endpoints](#backend-api-endpoints)
- [Environment Variables](#environment-variables)
- [Quality and Testing](#quality-and-testing)
- [Build and Deployment](#build-and-deployment)
- [License](#license)
- [Notes](#notes)

## Features

- Static-export frontend (`next export` style output to `build/`)
- Admin panel at `/admin` backed by admin GraphQL APIs
- GraphQL API for posts, likes/hits, and newsletter subscription flows
- GraphiQL playground support (`/graphiql`)
- Newsletter confirmation, unsubscribe, and dispatch flows
- i18n support for English and Turkish (`en`, `tr`)
- Markdown-based content + generated post/topic/category indexes

## Requirements

- Node.js: `>= 26.13.0`
- pnpm (recommended via Corepack)
- Go: `1.27.x`
- Optional: Docker / Helm for deployment

## Tech Stack

- Frontend: Next.js 16, React 19, TypeScript, Redux Toolkit, i18next, Sass, Bootstrap
- Backend: Go 1.27, gqlgen, MongoDB Go Driver v2, `net/http`, cookie/JWT auth for admin and reader flows
- Tooling: ESLint, Prettier, Jest + Testing Library, SonarCloud, golangci-lint

## Project Layout

### Frontend

| Path                           | Purpose                                                            |
| ------------------------------ | ------------------------------------------------------------------ |
| `src/app`                      | App Router routes and layouts                                      |
| `src/app/(default)`            | Default route group, including `/admin`                            |
| `src/app/(localized)/[locale]` | Locale-prefixed pages                                              |
| `src/app/(default)/admin`      | Admin panel route (`/admin`)                                       |
| `src/views`                    | Route-level page views                                             |
| `src/components`               | Shared UI and game components                                      |
| `src/lib`                      | Frontend helpers, Markdown/content utilities, and metadata helpers |
| `src/i18n`                     | Locale runtime and translation loading                             |
| `public/locales`               | Translation namespaces                                             |

### Backend

| Path                               | Purpose                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------ |
| `api/graphql/index.go`             | GraphQL and GraphiQL HTTP handler                                        |
| `api/admin-graphql/index.go`       | Admin GraphQL HTTP handler                                               |
| `api/admin-avatar/index.go`        | Admin avatar endpoint                                                    |
| `api/github/*`, `api/google/*`     | Reader OAuth connect/callback handlers                                   |
| `api/reader-auth/index.go`         | Reader session and logout endpoint                                       |
| `api/newsletter-dispatch/index.go` | Newsletter dispatch endpoint                                             |
| `internal/config`                  | Backend-only environment and configuration resolution                    |
| `internal/domain`                  | Domain entities and shared records                                       |
| `internal/graphql`                 | Schema, generated execution code, resolvers, and mapping helpers         |
| `internal/service`                 | Business service orchestration                                           |
| `internal/repository`              | MongoDB-backed repository implementations                                |
| `pkg/graphql`                      | GraphiQL page handler                                                    |
| `pkg/newsletter`                   | Mail templates, unsubscribe tokens/status, and dispatch helpers          |
| `pkg/apperrors`                    | Normalized backend error types                                           |
| `pkg/httpapi`                      | JSON error response helpers                                              |
| `pkg/httpauth`                     | Cookie/JWT auth helpers for admin and reader flows                       |
| `pkg/adminmail`                    | Admin email-change status page templates and helpers                     |
| `pkg/commentsub`                   | Comment subscription helpers                                             |
| `pkg/web`                          | HTTP handler layer for admin/reader auth, OAuth, and newsletter dispatch |
| `cmd/app/main.go`                  | Local backend entrypoint                                                 |
| `api/*`                            | Transport and HTTP entrypoints                                           |
| `internal/*`                       | Private config, domain, service, repository, and GraphQL internals       |
| `pkg/*`                            | Reusable shared packages and helpers                                     |

Do not introduce new feature-first Go package trees.

### Content and Data

| Path                                             | Purpose                              |
| ------------------------------------------------ | ------------------------------------ |
| `content/posts/en/*.md`, `content/posts/tr/*.md` | English and Turkish Markdown posts   |
| `public/data/posts.<locale>.json`                | Generated post indexes by locale     |
| `public/data/topics.<locale>.json`               | Generated topic indexes by locale    |
| `public/data/categories.<locale>.json`           | Generated category indexes by locale |
| `content/external/medium-feed.json`              | External Medium feed data            |

## Local Development

Install dependencies:

```bash
corepack enable
pnpm install --frozen-lockfile
```

Start frontend only:

```bash
pnpm dev
```

Start backend + frontend:

```bash
# terminal 1
pnpm run backend:dev

# terminal 2
pnpm dev
```

Backend local runner (`cmd/app/main.go`) also loads `.env.local` automatically when present.

Local endpoints:

- App: `http://localhost:3000`
- Admin panel: `http://localhost:3000/admin`
- GraphQL: `http://localhost:8080/graphql`
- GraphQL alias: `http://localhost:8080/api/graphql`
- Admin GraphQL: `http://localhost:8080/api/admin/graphql`
- Reader auth session: `http://localhost:8080/api/reader-auth/session`
- Reader auth logout: `http://localhost:8080/api/reader-auth/logout`
- GraphiQL: `http://localhost:8080/graphiql`
- Newsletter dispatch: `http://localhost:8080/api/newsletter-dispatch`
- Health: `http://localhost:8080/health`

In development, `next.config.ts` rewrites `/graphql` and `/api/:path*` to the Go backend (`NEXT_PUBLIC_DEV_API_ORIGIN`, default `http://localhost:8080`).

## Backend API Endpoints

Routes registered by `cmd/app/main.go`:

### Public and Reader

| Method             | Path                       | Purpose                            |
| ------------------ | -------------------------- | ---------------------------------- |
| `GET/POST/OPTIONS` | `/graphql`                 | Public GraphQL endpoint.           |
| `GET/POST/OPTIONS` | `/api/graphql`             | Alias for public GraphQL endpoint. |
| `GET`              | `/api/github/connect`      | Reader GitHub OAuth start.         |
| `GET`              | `/api/github/callback`     | Reader GitHub OAuth callback.      |
| `GET`              | `/api/google/connect`      | Reader Google OAuth start.         |
| `GET`              | `/api/google/callback`     | Reader Google OAuth callback.      |
| `GET`              | `/api/reader-auth/session` | Reader session check.              |
| `POST`             | `/api/reader-auth/logout`  | Reader logout.                     |

### Admin

| Method             | Path                 | Purpose                                     |
| ------------------ | -------------------- | ------------------------------------------- |
| `GET/POST/OPTIONS` | `/api/admin/graphql` | Admin GraphQL endpoint.                     |
| `GET/HEAD/OPTIONS` | `/api/admin-avatar`  | Admin avatar fetch endpoint.                |
| `POST`             | `/api/mcp`           | Authenticated streamable HTTP MCP endpoint. |

### Blog MCP

In the admin UI, open **Settings > Security > Personal access tokens**, then create a token at `/admin/settings/tokens`. The secret is displayed only when created or regenerated. Store it in a secret manager; tokens expire, can be revoked, and are invalidated when the owner's password version changes. Tokens default to content read access; enable writing only when needed.

Configure an MCP client that supports stateless Streamable HTTP and a bearer authorization header. For example, use these connection settings (the configuration format and secret substitution depend on the client):

```text
URL: http://localhost:8080/api/mcp
Authorization: Bearer <personal-access-token>
```

For a deployed backend, replace the URL with `https://<your-backend-host>/api/mcp`. Send the header with every request, use HTTPS outside a trusted local machine, and avoid putting the token in committed configuration or logs. Browser-origin requests are rejected. After connecting, list the available tools to verify access; write tools appear only for a write-enabled token.

The MCP server supports catalog and article reads, paginated article revision history, taxonomy reads, an article-idea context tool and a suggestion prompt. `list_posts` supports source, category and topic filters. `article_idea_context` returns `page`, `pageSize`, and `hasMore` so clients can check every matching page. Resource templates expose articles and taxonomy at `blog://posts/{locale}/{id}`, `blog://topics/{locale}`, and `blog://categories/{locale}`; article resources may include drafts and require a token. A write-enabled token can create draft articles and update article content or metadata. Suggestions are generated by the connected MCP client, not by an AI model in the backend. Review all generated content before publication.

MCP updates do not prevent concurrent edits from overwriting each other. `prepare_publication` is a read-only, create-only review plan for matching EN/TR articles. It needs the content repository in the server's current working directory and fails if it is unavailable, as can happen on serverless deployments. It does not write, publish or deploy; review its limitations and verify the repository snapshot before applying anything.

Drafts and MCP edits are stored in the backend and are not automatically published. Article routes and metadata are statically exported from the repository; a database draft does not add a static page, and edits to an existing article do not update the exported site. Admin detail routes are also generated from the repository, so a new draft can be edited through MCP but its admin detail URL is unavailable until it has been added to the repository and rebuilt.

To publish, review the content and incorporate it into `content/posts/<locale>/` and the corresponding `public/data/posts.<locale>.json` index, updating topic and category indexes as needed. Follow the repository's content validation and deployment workflow to build and deploy the static site. MCP does not automatically export, commit, sync, or deploy these files. Reconcile the database and repository versions before running backend content sync: a matching locale and post ID can have its database metadata replaced by the repository data.

### Shared and System

| Method | Path                       | Purpose                        |
| ------ | -------------------------- | ------------------------------ |
| `GET`  | `/graphiql`                | GraphiQL IDE (toggle via env). |
| `GET`  | `/api/newsletter-dispatch` | Newsletter dispatch endpoint.  |
| `GET`  | `/health`                  | Health check (`ok`).           |

Note: exact allowed HTTP methods are enforced in each handler; the table reflects intended usage in current code.

## Environment Variables

### Frontend

| Variable                     | Required | Default                   | Notes                                                           |
| ---------------------------- | -------- | ------------------------- | --------------------------------------------------------------- |
| `NEXT_PUBLIC_BASE_PATH`      | No       | `""`                      | App base path (used in runtime + sitemap/rss/robots scripts).   |
| `NEXT_PUBLIC_ASSET_PREFIX`   | No       | `""`                      | Static asset prefix for Next.js export.                         |
| `NEXT_PUBLIC_GA_ID`          | No       | `""`                      | Google Analytics ID.                                            |
| `NEXT_PUBLIC_SITE_URL`       | No       | `https://suaybsimsek.com` | Public site URL used by frontend helpers.                       |
| `NEXT_PUBLIC_DEV_API_ORIGIN` | No       | `http://localhost:8080`   | Dev rewrite target for `/graphql` and `/api/*`.                 |
| `NEXT_PUBLIC_API_BASE_URL`   | No       | auto                      | Optional explicit API base URL for GraphQL/comment auth client. |

### Shared

| Variable   | Required                       | Default | Notes                                                     |
| ---------- | ------------------------------ | ------- | --------------------------------------------------------- |
| `SITE_URL` | Yes (backend/newsletter flows) | -       | Required by newsletter/auth flows; should be full origin. |

### Backend and Newsletter

| Variable                                 | Required                          | Default                    | Notes                                      |
| ---------------------------------------- | --------------------------------- | -------------------------- | ------------------------------------------ |
| `API_CORS_ORIGIN`                        | Yes (in production backend flows) | `""`                       | Allowed CORS origin for API responses.     |
| `MONGODB_URI`                            | Yes                               | -                          | MongoDB connection URI.                    |
| `MONGODB_DATABASE`                       | Yes                               | -                          | MongoDB database name.                     |
| `GMAIL_SMTP_USER`                        | Yes (mail/newsletter)             | -                          | SMTP auth username.                        |
| `GMAIL_SMTP_APP_PASSWORD`                | Yes (mail/newsletter)             | -                          | SMTP app password.                         |
| `GMAIL_FROM_EMAIL`                       | No                                | `GMAIL_SMTP_USER`          | Sender email address.                      |
| `GMAIL_FROM_NAME`                        | No                                | `Suayb's Blog`             | Sender display name.                       |
| `GMAIL_SMTP_HOST`                        | No                                | `smtp.gmail.com`           | SMTP host.                                 |
| `GMAIL_SMTP_PORT`                        | No                                | `587`                      | SMTP port.                                 |
| `NEWSLETTER_UNSUBSCRIBE_SECRET`          | Yes                               | -                          | Secret used for unsubscribe tokens.        |
| `NEWSLETTER_MAX_RECIPIENTS_PER_RUN`      | No                                | `200`                      | Newsletter dispatch batch size cap.        |
| `NEWSLETTER_MAX_ITEM_AGE_HOURS`          | No                                | `168`                      | Max age of items included in a dispatch.   |
| `NEWSLETTER_UNSUBSCRIBE_TOKEN_TTL_HOURS` | No                                | `8760`                     | Unsubscribe token TTL in hours.            |
| `CRON_SECRET`                            | Yes (dispatch endpoint)           | -                          | Protects cron-triggered dispatch endpoint. |
| `GRAPHIQL_ENABLED`                       | No                                | `false`                    | Enables `/graphiql`.                       |
| `GRAPHQL_INTROSPECTION_ENABLED`          | No                                | follows `GRAPHIQL_ENABLED` | Explicitly controls GraphQL introspection. |
| `LOCAL_GO_API_PORT`                      | No                                | `8080`                     | Local backend port.                        |

### Auth and OAuth

| Variable                      | Required    | Default                       | Notes                                               |
| ----------------------------- | ----------- | ----------------------------- | --------------------------------------------------- |
| `JWT_SECRET`                  | Conditional | `""`                          | Needed for admin/reader JWT signing in auth flows.  |
| `COOKIE_SECURE`               | No          | auto (`SITE_URL` https check) | Forces secure cookie flag when set.                 |
| `ADMIN_JWT_ISSUER`            | No          | `blog-admin`                  | Admin token issuer.                                 |
| `ADMIN_JWT_AUDIENCE`          | No          | `blog-admin`                  | Admin token audience.                               |
| `ADMIN_ACCESS_COOKIE_NAME`    | No          | `admin_access`                | Admin access cookie name.                           |
| `ADMIN_REFRESH_COOKIE_NAME`   | No          | `admin_refresh`               | Admin refresh cookie name.                          |
| `ADMIN_CSRF_COOKIE_NAME`      | No          | `admin_csrf`                  | Admin CSRF cookie name.                             |
| `ADMIN_ACCESS_TTL`            | No          | `12h`                         | Admin access token duration (`time.ParseDuration`). |
| `ADMIN_REFRESH_TTL`           | No          | `168h`                        | Admin refresh token duration.                       |
| `ADMIN_REMEMBER_REFRESH_TTL`  | No          | `720h`                        | Admin remember-me refresh duration.                 |
| `READER_JWT_ISSUER`           | No          | `blog-reader`                 | Reader token issuer.                                |
| `READER_JWT_AUDIENCE`         | No          | `blog-reader`                 | Reader token audience.                              |
| `READER_ACCESS_COOKIE_NAME`   | No          | `reader_access`               | Reader access cookie name.                          |
| `READER_REFRESH_COOKIE_NAME`  | No          | `reader_refresh`              | Reader refresh cookie name.                         |
| `READER_ACCESS_TTL`           | No          | `12h`                         | Reader access token duration.                       |
| `READER_REFRESH_TTL`          | No          | `168h`                        | Reader refresh token duration.                      |
| `READER_REMEMBER_REFRESH_TTL` | No          | `720h`                        | Reader remember-me refresh duration.                |
| `GITHUB_CLIENT_ID`            | No          | `""`                          | Enables GitHub OAuth when paired with secret.       |
| `GITHUB_CLIENT_SECRET`        | No          | `""`                          | Enables GitHub OAuth when paired with client ID.    |
| `GOOGLE_CLIENT_ID`            | No          | `""`                          | Enables Google OAuth when paired with secret.       |
| `GOOGLE_CLIENT_SECRET`        | No          | `""`                          | Enables Google OAuth when paired with client ID.    |

### Content Sync Script

| Variable                  | Required | Default        | Notes                                              |
| ------------------------- | -------- | -------------- | -------------------------------------------------- |
| `NEWSLETTER_SYNC_LOCALES` | No       | script-defined | Used by `scripts/sync-newsletter-content/main.go`. |

### SonarCloud

| Variable          | Required | Default | Notes                                                 |
| ----------------- | -------- | ------- | ----------------------------------------------------- |
| `SONAR_TOKEN`     | No       | -       | Token for SonarCloud scan auth.                       |
| `SONARQUBE_TOKEN` | No       | -       | Alternative token variable used in some environments. |

### GitHub Actions CI and Release

The `CI` workflow runs tests, backend lint, security analysis, and the production build on pushes and pull requests. After a successful push to `main`, the separate `Release` workflow downloads that run's static-site artifact, publishes the Docker image, and deploys to Vercel.

Configure these repository secrets for releases:

| Secret              | Purpose                              |
| ------------------- | ------------------------------------ |
| `DOCKER_LOGIN`      | Docker Hub username.                 |
| `DOCKER_PASSWORD`   | Docker Hub password or access token. |
| `VERCEL_TOKEN`      | Vercel deployment token.             |
| `VERCEL_ORG_ID`     | Vercel account or team ID.           |
| `VERCEL_PROJECT_ID` | Vercel project ID.                   |

`SONAR_TOKEN` and `SNYK_TOKEN` are optional. Their scans are skipped when the corresponding secret is absent; Snyk findings remain non-blocking.

## Quality and Testing

Frontend checks:

```bash
pnpm test
pnpm run lint
pnpm run typecheck
```

Backend checks:

```bash
pnpm run backend:lint
pnpm run backend:test
pnpm run backend:ci
```

Coverage and quality reports consumed by Sonar:

- `coverage/lcov.info`
- `coverage/test-report.xml`
- `coverage/go-cover.out`
- `golangci-lint-report.xml`

## Build and Deployment

Static build:

```bash
pnpm build
```

Docker Compose:

```bash
docker-compose -f deploy/docker-compose/docker-compose.yml up -d
docker-compose -f deploy/docker-compose/docker-compose.yml down
```

Helm:

```bash
helm install blog deploy/helm/blog
helm uninstall blog
```

Deployment files:

- `deploy/docker-compose/docker-compose.yml`
- `deploy/helm/blog`

## License

The application source code is licensed under the Apache License 2.0; see [LICENSE.md](LICENSE.md).
Blog posts, translations, images, thumbnails, and other editorial or third-party assets are excluded
unless a file or asset provides a separate license or permission notice.

## Notes

- Frontend is static-exported; avoid server-only Next.js patterns.
- Admin panel runs at `/admin`; admin mutations go through `/api/admin/graphql` and require `X-CSRF-Token` (except login/refresh operations).
- When adding UI copy, update both locale files (`en` and `tr`).
- When adding posts, keep locale markdown and JSON indexes in sync.

### Article Markdown

- Highlight code lines with fence metadata, for example ` ```java {2,5-7} `. Code copied by readers excludes the metadata.
- Use `:::note`, `:::tip`, `:::info`, `:::warning`, or `:::danger` containers for callouts; close each with `:::`. GitHub-style `> [!WARNING]` callouts are also supported.
- Use Docusaurus-style declarative `<Tabs>` and `<TabItem>` for tabbed blocks, with literal `groupId`, `defaultValue`, `queryString`, `lazy`, `className`, `value`, and `label` attributes. A `values` array of literal `{label, value}` objects can define tab order and labels. Give related blocks the same `groupId` to remember matching selections in the browser. Arbitrary MDX expressions and imports are not executed.
- Use a `mermaid` code fence for diagrams. Mermaid loads only when a diagram is present; invalid diagrams fall back to source text.
