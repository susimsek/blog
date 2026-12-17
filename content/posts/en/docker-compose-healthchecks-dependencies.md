---
title: 'Docker Compose Health Checks and Service Dependencies'
publishedDate: '2026-11-24'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Use Compose health checks and dependency conditions to coordinate PostgreSQL startup, a schema step, and a worker that recovers from outages.'
thumbnail: '/images/docker-compose-healthchecks-dependencies-thumbnail.webp'
topics:
  - id: 'docker'
    name: 'Docker'
    color: 'blue'
  - id: 'containerization'
    name: 'Containerization'
    color: 'orange'
---

A running container is not necessarily ready to accept work. A database may still be initializing when its client starts, and a schema may not exist even after the database accepts connections. Compose can coordinate the initial sequence, but your application still needs to handle failures afterward.

## 🌟 Overview

We will start PostgreSQL, wait for its health check, run an idempotent schema step, and then start a worker that queries the table. The worker retries when the database becomes unavailable. All three services use the official PostgreSQL image, so there is no application build or host database installation.

Compose provides three useful dependency conditions: `service_started` waits for the container to start, `service_healthy` waits for a passing health check, and `service_completed_successfully` waits for a one-shot service to exit with code zero. See Docker's [startup order documentation](https://docs.docker.com/compose/how-tos/startup-order/).

```mermaid
flowchart LR
  accTitle: Compose startup order
  accDescr: PostgreSQL becomes healthy before the schema step runs; the worker starts after that step completes successfully.
  DB[PostgreSQL] -->|healthy| Migrate[Schema step]
  Migrate -->|completed successfully| Worker[Worker]
```

## 📋 Prerequisites

- Docker Engine or Docker Desktop running with the Docker Compose plugin and access to pull `postgres:17-alpine`.
- A terminal and a new, empty working directory. No host port is published and no host PostgreSQL client is required.
- This is an isolated local demonstration. The password below is public example data, not a production secret. Image tags can move; pin an approved digest for reproducible deployments.

## 🛠️ Step 1: Define the Services

Create a directory, enter it, and save the following as `compose.yaml`:

```bash
mkdir compose-health-demo
cd compose-health-demo
```

```yaml filename="compose.yaml"
services:
  db:
    image: postgres:17-alpine
    environment:
      POSTGRES_USER: demo
      POSTGRES_PASSWORD: local-demo-only
      POSTGRES_DB: demo
    volumes:
      - db-data:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -h 127.0.0.1 -U $${POSTGRES_USER} -d $${POSTGRES_DB}']
      interval: 5s
      timeout: 3s
      retries: 5
      start_period: 20s

  migrate:
    image: postgres:17-alpine
    environment:
      PGHOST: db
      PGUSER: demo
      PGPASSWORD: local-demo-only
      PGDATABASE: demo
      PGCONNECT_TIMEOUT: '3'
    volumes:
      - ./schema.sql:/schema.sql:ro
    command: ['psql', '-v', 'ON_ERROR_STOP=1', '-f', '/schema.sql']
    restart: 'no'
    depends_on:
      db:
        condition: service_healthy

  worker:
    image: postgres:17-alpine
    environment:
      PGHOST: db
      PGUSER: demo
      PGPASSWORD: local-demo-only
      PGDATABASE: demo
      PGCONNECT_TIMEOUT: '3'
    entrypoint: ['/bin/sh', '-c']
    command:
      - |
        while :; do
          if psql -v ON_ERROR_STOP=1 -c 'SELECT * FROM demo_status;'; then
            echo 'query succeeded'
          else
            echo 'database unavailable or query failed; retrying in 5 seconds' >&2
          fi
          sleep 5
        done
    depends_on:
      migrate:
        condition: service_completed_successfully

volumes:
  db-data:
```

The named volume retains data across ordinary restarts. Compose's default network makes the database reachable as `db`; the database has no published host port. `PGCONNECT_TIMEOUT` bounds connection attempts, not every possible query delay. The worker is deliberately simple: real clients should also use suitable query timeouts, bounded backoff, and reconnection logic.

The health check runs inside `db`. `pg_isready` checks whether PostgreSQL accepts connections; it does not prove that the application credentials work or that the table exists. The separate migration and worker queries exercise both. `$$` passes a literal `$` through Compose so the container shell expands the database environment variables. The TCP address avoids treating the temporary initialization-only socket server as the final database server.

`interval` sets the probe cadence, `timeout` limits a probe, and `retries` is the consecutive failure threshold for an unhealthy status. `start_period` gives initialization a grace period for failed probes; probes still run during it, and a successful probe ends that grace behavior. These settings are examples, not universal timing guarantees. See the [Compose service reference](https://docs.docker.com/reference/compose-file/services/#healthcheck).

## 🛠️ Step 2: Add the Schema

Save `schema.sql` in the same directory as `compose.yaml`:

```sql filename="schema.sql"
CREATE TABLE IF NOT EXISTS demo_status (
  id integer PRIMARY KEY,
  message text NOT NULL
);

INSERT INTO demo_status (id, message)
VALUES (1, 'database ready')
ON CONFLICT (id) DO NOTHING;
```

The read-only bind mount exposes this file to `migrate`. `ON_ERROR_STOP=1` makes SQL errors cause a nonzero exit, so Compose will not start the worker when the schema step fails. This small, repeatable script is not a substitute for a versioned migration system.

## ▶️ Step 3: Start and Inspect

From the directory containing both files, validate the configuration and start the stack:

```bash
docker compose config --quiet
docker compose up -d
docker compose ps -a
docker compose logs migrate
docker compose logs --tail=20 worker
```

Allow time for initialization. The database should become healthy, `migrate` should exit with code `0`, and worker logs should show `database ready` and `query succeeded`. The one-shot service being exited is expected. If startup fails, inspect `docker compose logs db migrate worker`; check image access, health status, and SQL errors rather than adding an arbitrary sleep.

## 🧪 Step 4: Test a Later Outage

Stop only the database, observe failed worker queries, then bring the database back and observe recovery:

```bash
docker compose stop db
sleep 7
docker compose logs --tail=20 worker
docker compose start db
docker compose logs --follow worker
```

Wait at least one worker interval after stopping and after starting the database. Exit the log stream with Ctrl+C. You should see failed queries followed by successful ones once the database is accepting connections again. The worker remains running throughout: `depends_on` is a startup gate, not continuous dependency monitoring. An unhealthy status alone does not automatically restart a container. Dependency-level `restart: true` applies to explicit Compose-controlled dependency updates or restarts, not every runtime crash; it is not configured here. See [Docker's startup-order guide](https://docs.docker.com/compose/how-tos/startup-order/).

## 🛠️ Step 5: Clean Up

Remove the containers and network while retaining the database volume:

```bash
docker compose down
```

To remove the demo's named volume too, run the following from the same directory. This permanently deletes its database data:

```bash
docker compose down --volumes
```

For real deployments, use managed secrets rather than committing credentials or embedding them in Compose files; environment variables and configuration output may expose values. Restrict database privileges, control network access, and apply authenticated TLS where traffic crosses trust boundaries. The sample's database user is the initial PostgreSQL superuser and is appropriate only for this local demo.

---

## 🏁 Conclusion

You built an ordered database, schema, and worker startup flow and tested recovery after startup. Health checks improve initial coordination, but application-level retries, correct credentials, and a migration strategy remain necessary.
