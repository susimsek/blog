---
title: 'Docker Networking: Bridge, Port Mapping, and Container DNS'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Connect containers on a user-defined bridge, resolve services by container name, and publish only the ports that need to reach the host.'
thumbnail: '/images/docker-networking-bridge-port-mapping-dns-thumbnail.webp'
topics:
  - id: 'docker'
    name: 'Docker'
    color: 'blue'
  - id: 'containerization'
    name: 'Containerization'
    color: 'orange'
---

Containers can communicate over a Docker network without exposing every service to the host. The key distinction is between a container port used on the network and a published host port. This tutorial creates a user-defined bridge, checks name-based DNS, and publishes one port only on the local machine.

## 🌟 What You Will Build

Two containers will share a private bridge network: a PostgreSQL container and an Nginx container. Docker's embedded DNS lets peers reach a container by its name; port publishing separately maps a host address and port to a container port. User-defined bridges provide this name resolution, unlike the legacy default bridge. See Docker's [bridge network documentation](https://docs.docker.com/engine/network/drivers/bridge/).

## 📋 Prerequisites

- Docker Desktop or Docker Engine running with permission to create networks and pull images.
- A terminal and `curl`.
- Local ports `5433` and `8080` available.

## 🛠️ Step 1: Create a User-Defined Bridge

Create a dedicated network for the containers. It isolates this small application group from containers on unrelated networks.

```bash
docker network create app-net
docker network inspect app-net
```

The inspect output should show a bridge driver and an empty container list before anything is started.

## 🛠️ Step 2: Start PostgreSQL on the Network

Attach the database to the bridge. The optional host mapping below binds PostgreSQL to loopback for a local database client; containers on `app-net` still connect to its internal port `5432`.

```bash
docker run --detach \\
  --name app-db \\
  --network app-net \\
  --env POSTGRES_DB=app \\
  --env POSTGRES_PASSWORD=dev-only-change-me \\
  --publish 127.0.0.1:5433:5432 \\
  postgres:19-alpine
```

This password is for a disposable local example only. Do not store real credentials in shell history or publish a database port to a public interface.

## 🧪 Step 3: Verify Container DNS and Connectivity

Run a temporary PostgreSQL client on the same network. It resolves `app-db` through Docker DNS and checks that the database accepts connections.

The official image performs initialization in the background. If the first check reports that there is no response yet, wait a few seconds and run it again.

```bash
docker run --rm --network app-net postgres:19-alpine \\
  pg_isready -h app-db -p 5432 -U postgres
```

Expected output ends with `accepting connections`. From a host machine, the optional mapping uses a different address and port: `127.0.0.1:5433`. From another container, use `app-db:5432`; `localhost` would refer to that client container itself.

## 🛠️ Step 4: Publish an Application Port to the Host

Start a small web container and bind its HTTP port to loopback. This mapping makes the web service reachable from the host without binding it to every network interface.

```bash
docker run --detach \\
  --name app-web \\
  --network app-net \\
  --publish 127.0.0.1:8080:80 \\
  nginx:alpine
curl -I http://127.0.0.1:8080
```

The request should return an HTTP success response. `EXPOSE` in an image documents a port; it does not publish that port. The `--publish` option creates the host-to-container mapping.

## 🛠️ Step 5: Inspect and Clean Up

Inspect the network to see both attached containers and remove the demo resources when finished.

```bash
docker network inspect app-net
docker rm --force app-web app-db
docker network rm app-net
```

If another container still uses the network, Docker will refuse to remove it. Disconnect or remove that container first instead of force-removing unrelated workloads.

---

## 🏁 Conclusion

A user-defined bridge provides private container-to-container communication and name-based discovery; publishing is a separate decision for host access. Before production, publish only required application ports, keep databases off public interfaces, move credentials into a secret manager, and scope networks to the services that need to communicate.
