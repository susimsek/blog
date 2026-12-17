---
title: 'A Local Development Stack with Docker Compose'
publishedDate: '2026-09-06'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Build a local app, PostgreSQL, and Redis stack with Compose health checks, persistent volumes, private service networking, and a practical verification flow.'
thumbnail: '/images/docker-compose-local-dev-stack-thumbnail.webp'
readingTime: '5 min read'
topics:
  - id: 'docker'
    name: 'Docker'
    color: 'blue'
  - id: 'database'
    name: 'Database'
    color: 'cyan'
  - id: 'containerization'
    name: 'Containerization'
    color: 'orange'
  - id: 'beginner-guide'
    name: 'Beginner Guide'
    color: 'pink'
---

A local app often depends on more than its own runtime: it may need a relational database and a fast key-value store before it can serve useful requests. Docker Compose gives those pieces one repeatable configuration, so a new developer can start the stack without installing PostgreSQL or Redis on the host. This tutorial builds a small HTTP app and verifies that it can reach both services.

## 🌟 Overview

The finished setup has three Compose services: a Node.js app, PostgreSQL, and Redis. Compose puts them on a private network, persists database and Redis data in named volumes, and waits for dependency health checks before starting the app. Only the app's HTTP port is published to the host.

The example uses the current official image major tags `node:26-alpine`, `postgres:19-alpine`, and `redis:8-alpine`. Tags that name only a major version can move as patch releases arrive; pin image digests when you need identical builds across machines. The [official Node image tags](https://hub.docker.com/_/node), [PostgreSQL image tags](https://hub.docker.com/_/postgres), and [Redis image tags](https://hub.docker.com/_/redis) change over time, so check team policy before adopting a different major.

## 📋 Prerequisites

- Docker Desktop or Docker Engine with the Docker Compose v2 plugin, running and able to pull images.
- Node.js 22 or later and npm for generating the app's dependency lockfile on your host. The runtime image below uses Node 26.
- A terminal, a browser, and `curl` for the checks in Step 6.
- A free host port `3000`. PostgreSQL and Redis do not need host ports because Compose services can reach them by service name.

## 🛠️ Step 1: Create the App Skeleton

Make a project directory, install the two client libraries, and add scripts for normal and watch-mode startup. `npm install` records exact resolved dependency versions in `package-lock.json`; the image will use `npm ci` to install from that lockfile. Node's built-in [watch mode](https://nodejs.org/api/cli.html#--watch) restarts the process when source files change.

```bash
mkdir -p local-dev-stack/src
cd local-dev-stack
npm init -y
npm install pg redis
npm pkg set type=module scripts.dev="node --watch src/server.js" scripts.start="node src/server.js"
```

Create `src/server.js`. The PostgreSQL pool reuses database connections, while the Redis client connects using a URL. `GET /` runs a real SQL query and increments a Redis counter; `GET /health` checks both dependencies and returns a non-success status when either is unreachable. The [node-postgres pool guide](https://node-postgres.com/features/pooling) recommends a pool for applications making frequent queries, and Redis documents the [node-redis connection flow](https://redis.io/docs/latest/develop/clients/nodejs/).

```typescript filename="server.js"
import { createServer } from 'node:http';
import pg from 'pg';
import { createClient } from 'redis';

const { Pool } = pg;
const pool = new Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

const redis = createClient({ url: process.env.REDIS_URL });
redis.on('error', error => console.error('Redis client error', error));

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

const server = createServer(async (request, response) => {
  if (request.url === '/health') {
    try {
      await pool.query('SELECT 1');
      await redis.ping();
      sendJson(response, 200, { status: 'ok' });
    } catch (error) {
      console.error('Dependency health check failed', error);
      sendJson(response, 503, { status: 'unavailable' });
    }
    return;
  }

  if (request.url !== '/') {
    sendJson(response, 404, { error: 'not found' });
    return;
  }

  try {
    const result = await pool.query('SELECT current_database() AS database_name, now() AS database_time');
    const visits = await redis.incr('demo:visits');
    sendJson(response, 200, {
      database: result.rows[0].database_name,
      databaseTime: result.rows[0].database_time,
      visits,
    });
  } catch (error) {
    console.error('Request failed', error);
    sendJson(response, 503, { error: 'dependency unavailable' });
  }
});

async function start() {
  await redis.connect();
  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`App listening on port ${port}`);
  });
}

start().catch(error => {
  console.error('Unable to start app', error);
  process.exitCode = 1;
});
```

The process listens on `0.0.0.0` so the container network can reach it. That does not publish the port by itself; the Compose `ports` mapping controls host access. Redis's `error` listener is important because an unhandled client error can otherwise terminate a Node process.

## 🛠️ Step 2: Package the App for Development

Add a small Dockerfile. Copy the package manifest and lockfile before application source so dependency installation remains reusable when only `src/server.js` changes. The non-root `node` user can run the example, and Compose will mount source code over `/app/src` for editing without rebuilding on every change.

```text filename="Dockerfile"
FROM node:26-alpine

WORKDIR /app
COPY --chown=node:node package*.json ./
RUN npm ci
COPY --chown=node:node src ./src

USER node
EXPOSE 3000
CMD ["npm", "run", "dev"]
```

Keep local dependencies, Git metadata, and credentials out of the image build context:

```text filename=".dockerignore"
node_modules
npm-debug.log*
.git
.env
.env.*
!.env.example
```

The `.env.example` file is not secret and remains available for onboarding. A real `.env` will supply the database initialization values, so add it to your project's `.gitignore` as well if that file is not already ignored.

## 🛠️ Step 3: Define Local Settings

Create `.env.example` and copy it to `.env`. The sample password is intentionally for an isolated machine only. The PostgreSQL image requires `POSTGRES_PASSWORD`; its `POSTGRES_USER` is also a bootstrap superuser, which keeps a tiny demo short but is not a suitable production app account. The [official image reference](https://hub.docker.com/_/postgres) documents these initialization variables and notes they only initialize an empty data directory.

```properties filename=".env.example"
POSTGRES_DB=appdb
POSTGRES_USER=app
POSTGRES_PASSWORD=local-dev-only-change-me
```

```bash
cp .env.example .env
```

Compose reads `.env` for `${...}` interpolation in `compose.yaml`; the `env_file` property separately passes the settings into the PostgreSQL container. The required-value syntax makes a missing setting fail during configuration rather than producing an app that cannot connect. Docker's [Compose interpolation guide](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/) explains this distinction and the supported required-variable form.

## 🛠️ Step 4: Connect the Three Services

Create `compose.yaml`. The app uses `db` and `redis` as DNS hostnames because they are Compose service names; `localhost` inside the app container would point back to the app itself. PostgreSQL 19's official image uses `/var/lib/postgresql` as its volume target and places data in a major-version subdirectory. PostgreSQL 17 and earlier instead require `/var/lib/postgresql/data`, so do not copy the mount path across majors without checking the [image's PGDATA notes](https://hub.docker.com/_/postgres).

```yaml filename="compose.yaml" {7-8,12,18-22}
services:
  app:
    build: .
    init: true
    environment:
      PORT: '3000'
      DB_HOST: db
      DB_PORT: '5432'
      DB_NAME: '${POSTGRES_DB:?Copy .env.example to .env first}'
      DB_USER: '${POSTGRES_USER:?Copy .env.example to .env first}'
      DB_PASSWORD: '${POSTGRES_PASSWORD:?Copy .env.example to .env first}'
      REDIS_URL: redis://redis:6379
    ports:
      - '127.0.0.1:3000:3000'
    volumes:
      - ./src:/app/src
    depends_on:
      db:
        condition: service_healthy
      redis:
        condition: service_healthy

  db:
    image: postgres:19-alpine
    env_file:
      - .env
    volumes:
      - postgres_data:/var/lib/postgresql
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}']
      interval: 5s
      timeout: 3s
      retries: 10
      start_period: 10s

  redis:
    image: redis:8-alpine
    command: ['redis-server', '--appendonly', 'yes']
    volumes:
      - redis_data:/data
    healthcheck:
      test: ['CMD', 'redis-cli', 'ping']
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  postgres_data:
  redis_data:
```

```mermaid
flowchart LR
  accTitle: Local Compose service connections
  accDescr: The host reaches the app on port 3000; the app connects to PostgreSQL on port 5432 and Redis on port 6379.
  Host["Host :3000"] --> App["app :3000"]
  App --> DB["db :5432"]
  App --> Redis["redis :6379"]
```

The doubled dollar signs in the PostgreSQL health check defer variable expansion to the container shell. `pg_isready` checks whether the server accepts connections; the app's `/health` route separately checks that its actual credentials work. Compose's [startup-order documentation](https://docs.docker.com/compose/how-tos/startup-order/) explains why `depends_on` alone waits for a container to start, while `condition: service_healthy` waits for the declared health check.

Both databases keep their ports off the host. This reduces accidental exposure and avoids collisions with locally installed services. The app port binds only to `127.0.0.1`, so it is reachable from your machine but not from other machines on the network. The Redis image's [official guidance](https://hub.docker.com/_/redis) warns against exposing an unauthenticated Redis server beyond a trusted environment.

The `./src:/app/src` bind mount reflects host edits inside the app container without hiding `/app/node_modules` from the image. `postgres_data` and `redis_data` preserve service data when Compose replaces the containers. Editing source does not require an image rebuild; changing the dependency manifest does.

## 🧪 Step 5: Validate and Start the Stack

First, ask Compose to resolve the file and environment. `config --quiet` exits successfully without printing the expanded configuration, which can contain your local password. Then build the app image and run all three services in the background:

```bash
docker compose config --quiet
docker compose up --build -d
docker compose ps
```

On the first start, Compose downloads the image tags, builds the Node image using `package-lock.json`, creates the named volumes, and initializes PostgreSQL. The app is created after both health checks pass. In `docker compose ps`, the `db` and `redis` services should show `healthy`; the app should show `running`. Compose documents this health-gated startup in its [service dependency guide](https://docs.docker.com/compose/how-tos/startup-order/).

If validation says a variable is missing, check that `.env` sits beside `compose.yaml`. If the app exits, inspect `docker compose logs app`; if a database health check fails, inspect `docker compose logs db` or `docker compose logs redis`. When editing a dependency manifest, rebuild with `docker compose up --build -d`; editing a file under `src/` should trigger Node watch mode without rebuilding.

## 🧪 Step 6: Verify HTTP, PostgreSQL, and Redis

Check the app-level health route first:

```bash
curl -i http://localhost:3000/health
```

The expected result is HTTP `200` with `{"status":"ok"}`. A failed dependency returns HTTP `503`, which is more useful than a route that reports healthy while requests cannot use its data stores.

Now request the root path twice:

```bash
curl -sS http://localhost:3000/
curl -sS http://localhost:3000/
```

Each response should contain `"database":"appdb"` and a database timestamp. The `visits` value should increase from `1` to `2` because Redis handles the increment. The exact timestamp and JSON property order can differ.

Verify each dependency directly from its own container:

```bash
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT current_database();"'
docker compose exec redis redis-cli PING
docker compose exec redis redis-cli GET demo:visits
```

PostgreSQL should report `appdb`, Redis should answer `PONG`, and the last command should return `2` after the two root requests. Redis documents `PING` as a simple connectivity check and expects `PONG` in its [command reference](https://redis.io/docs/latest/commands/ping/). The app itself reaches databases over Compose's internal network; it does not need host port mappings for either one.

## 🛠️ Step 7: Keep Data and Reset Intentionally

Source edits under `src/` are bind-mounted, so Node watch mode restarts the app. Changes to `package.json` or `package-lock.json` require a rebuild so `npm ci` runs again. `docker compose logs -f app` follows app output; use `docker compose down` to stop and remove the containers while leaving both named volumes intact.

:::warning
Changing `POSTGRES_USER`, `POSTGRES_PASSWORD`, or `POSTGRES_DB` in `.env` does not rewrite an already initialized PostgreSQL database. Its entrypoint initialization runs only for an empty data directory. To deliberately discard this tutorial's local data and initialize again, run `docker compose down -v` and then `docker compose up --build -d`. The `-v` flag deletes named volumes, so never add it to a routine stop command when you need the data.
:::

---

## 🏁 Conclusion

You now have a repeatable local stack with a source-watched app, private service-to-service networking, startup health checks, and persistent PostgreSQL and Redis volumes. Before adapting it for a shared or production environment, replace the demo superuser with a restricted database role, move credentials into an appropriate secret store, and pin reviewed image digests.
