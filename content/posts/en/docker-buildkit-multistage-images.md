---
title: 'BuildKit Multi-Stage Dockerfiles for Small, Repeatable Images'
publishedDate: '2026-10-01'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Build a Go service with BuildKit cache mounts, copy only its binary into a non-root runtime image, and verify the build tools stay behind.'
thumbnail: '/images/docker-buildkit-multistage-images-thumbnail.webp'
topics:
  - id: 'docker'
    name: 'Docker'
    color: 'blue'
  - id: 'containerization'
    name: 'Containerization'
    color: 'orange'
---

A single-stage image often carries compilers, package caches, and source files into production even though the service needs only its executable. BuildKit and a multi-stage Dockerfile separate compilation from runtime. This tutorial builds a Go service, reuses dependency and compiler caches, and copies only the binary into a smaller non-root image.

## 🌟 What You Will Build

The build stage contains Go and the source tree; the runtime stage contains Alpine, CA certificates, and the compiled executable. BuildKit cache mounts speed up later builds without making those caches part of the final image. See Docker's [multi-stage build](https://docs.docker.com/build/building/multi-stage/) and [cache optimization](https://docs.docker.com/build/cache/optimize/) guidance.

## 📋 Prerequisites

- Docker Desktop or Docker Engine with Buildx available.
- A Go project with `go.mod`, `go.sum`, and a main package at `./cmd/server`.
- A terminal and a free local port `8080`.
- Change the example Go and Alpine image tags to versions supported by your project.

## 🛠️ Step 1: Exclude Local and Secret Files

Create `.dockerignore` so credentials, Git history, and generated output do not enter the build context. A smaller context is faster to transfer and reduces the chance that a secret is copied into an image layer.

```text filename=".dockerignore"
.git
.env
.env.*
coverage
*.log
```

Keep any non-secret example configuration outside the excluded patterns if the application needs it during the build.

## 🛠️ Step 2: Create the Multi-Stage Dockerfile

The first stage downloads modules and compiles the application; the final stage receives only the executable. Replace `./cmd/server` if your main package lives elsewhere. This example uses a statically linked Go binary so it can run in the Alpine runtime stage.

```text filename="Dockerfile" {5-6,9-11,13,17-18}
# syntax=docker/dockerfile:1
FROM golang:1.27-alpine AS build
WORKDIR /src

COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download

COPY . .
RUN --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=linux go build -trimpath \
      -ldflags="-s -w" -o /out/app ./cmd/server

FROM alpine:3.22 AS runtime
RUN apk add --no-cache ca-certificates \
    && addgroup -S app \
    && adduser -S -G app app
COPY --from=build --chown=app:app /out/app /usr/local/bin/app
USER app
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/app"]
```

The `--mount=type=cache` directories persist between BuildKit builds on the same builder, but they are not copied into the runtime stage. `CGO_ENABLED=0` is suitable only when the application and its dependencies do not require cgo.

## ▶️ Step 3: Build with BuildKit

Buildx uses BuildKit. `--load` places the single-platform result in the local Docker image store so `docker run` can use it.

```bash
docker buildx build --load --tag demo-api:local .
```

On a later build, unchanged module-download and compile steps can reuse cached results. A source change should rerun the steps affected by the changed files rather than invalidating every earlier layer.

## 🧪 Step 4: Check the Runtime Image

Inspect the configured user and verify that the final stage does not contain the Go compiler. The image should report user `app`, and the check should print `Go toolchain absent`.

```bash
docker image inspect --format='{{.Config.User}}' demo-api:local
docker run --rm --entrypoint /bin/sh demo-api:local \
  -c 'if command -v go >/dev/null; then exit 1; else echo "Go toolchain absent"; fi'
```

If the image fails to start, check that the build output path matches the main package and that the application listens on `0.0.0.0:8080`, not only on loopback inside the container.

## 🛠️ Step 5: Run and Review the Image

Start the service and call its health endpoint if it provides one. The application should respond through the published port, while the runtime image remains independent of the compiler and source tree.

```bash
docker run --rm --name demo-api \
  --publish 127.0.0.1:8080:8080 \
  demo-api:local
```

In another terminal, request the service's health route. Stop the foreground container with `Ctrl+C`; remove `--rm` only when you need to retain a stopped container for inspection.

---

## 🏁 Conclusion

BuildKit cache mounts improve rebuilds, while multi-stage copying keeps build tools out of the runtime image. Before production, pin base images by digest, scan and attest the pushed image, test the non-root process with its real filesystem permissions, and document whether cgo or runtime certificates are required.
