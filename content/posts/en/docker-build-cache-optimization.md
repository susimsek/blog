---
title: 'Build Docker Images Faster with Build Cache'
publishedDate: '2026-12-02'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Order Dockerfile layers and use a BuildKit cache mount to avoid unnecessary dependency downloads when rebuilding a small Node.js application.'
thumbnail: '/images/docker-build-cache-optimization-thumbnail.webp'
topics:
  - id: 'docker'
    name: 'Docker'
    color: 'blue'
  - id: 'containerization'
    name: 'Containerization'
    color: 'orange'
---

Installing dependencies on every image build wastes time when only application code changes. Docker's build cache can reuse the dependency installation layer while rebuilding the changed source layer.

## 🌟 What You Will Build

You will build a small Node.js image, observe cache hits, and change its source without reinstalling dependencies. A separate BuildKit cache mount can reuse downloaded packages even when the installation layer must run again. See Docker's [cache optimization guide](https://docs.docker.com/build/cache/optimize/) and [cache invalidation rules](https://docs.docker.com/build/cache/invalidation/).

## 📋 Prerequisites

- Docker Desktop or Docker Engine with the Buildx plugin and a running daemon; check with `docker version` and `docker buildx version`.
- Node.js 22 and npm 10 on the host to generate the lockfile; the container uses `node:22.16.0-bookworm-slim` and `is-number` version `7.0.0`.
- A POSIX shell, network access to Docker Hub and the npm registry, and permission to pull images. Commands below run on the host in a new empty directory.

## 🛠️ Step 1: Create the Application and Lockfile

Create a disposable directory and enter it:

```bash
mkdir docker-cache-demo
cd docker-cache-demo
```

Create `package.json`:

```json filename="package.json"
{
  "name": "docker-cache-demo",
  "version": "1.0.0",
  "private": true,
  "dependencies": {
    "is-number": "7.0.0"
  }
}
```

Create `app.js`:

```javascript filename="app.js"
const isNumber = require('is-number');

console.log(`42 is a number: ${isNumber('42')}`);
```

Generate `package-lock.json` before building. Keep the lockfile with `package.json` in a real project; `npm ci` requires a matching lockfile.

```bash
npm install --package-lock-only --ignore-scripts
```

If this fails, check registry access and npm configuration. If the manifest changes later, regenerate and review the lockfile before building; a mismatch makes `npm ci` fail.

## 🛠️ Step 2: Limit the Build Context

Create `.dockerignore` in the same directory:

```text filename=".dockerignore"
node_modules
.git
.env
.env.*
*.log
```

This excludes local dependencies, Git history, and common environment files from the build context. It is not a complete secret filter: keep credentials and other sensitive files out of the directory or explicitly exclude them. Never pass secrets through `ARG` or `COPY`; use [BuildKit secret mounts](https://docs.docker.com/build/building/secrets/) when a build needs them. A secret mount does not prevent a build command from printing or copying its contents, so review commands and logs as well.

## 🛠️ Step 3: Order the Dockerfile Layers

Create `Dockerfile` alongside the other files:

```text filename="Dockerfile" {5-7}
# syntax=docker/dockerfile:1
FROM node:22.16.0-bookworm-slim
WORKDIR /app

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts
COPY app.js ./

USER node
CMD ["node", "app.js"]
```

The dependency files are copied before the source, so an `app.js` change does not invalidate `npm ci`. Changes to the manifest, lockfile, base image, or earlier instructions can invalidate that layer. `--ignore-scripts` suits this dependency; applications requiring install scripts must assess them before removing the flag. The cache mount is builder-local and is not part of the final image; it can be empty or garbage-collected, so the build must also work with an empty cache. The application and `node_modules` are still included in this single-stage image.

## ▶️ Step 4: Build and Run

Build with plain progress output, then run the local image:

```bash
docker buildx build --load --progress=plain -t docker-cache-demo:local .
docker run --rm docker-cache-demo:local
```

The container prints:

```text
42 is a number: true
```

`--load` imports this single-platform image into the local image store. If the build cannot pull the base image or reach npm, check network access and registry credentials. If Buildx or the daemon is unavailable, start Docker and verify the selected builder with `docker buildx inspect --bootstrap`.

## 🧪 Step 5: Observe Cache Reuse

Run the build again without changing files:

```bash
docker buildx build --load --progress=plain -t docker-cache-demo:local .
```

The progress output should show `CACHED` for the unchanged `COPY` and `RUN` steps. Now append a harmless source change and rebuild:

```bash
printf '\nconsole.log("source changed");\n' >> app.js
docker buildx build --load --progress=plain -t docker-cache-demo:local .
docker run --rm docker-cache-demo:local
```

The dependency installation should remain `CACHED`; the later source copy is rebuilt. The container now prints the original line followed by `source changed`. A fresh builder, changed base image, or cache eviction can cause a miss; compare the progress output instead of assuming a fixed speedup. When dependency files change, `npm ci` runs again, but the npm cache mount can reuse previously downloaded packages on the same builder. Remote layer-cache export does not automatically preserve cache-mount contents.

## 🛠️ Step 6: Clean Up

From inside `docker-cache-demo`, remove the demo image and then the demo directory:

```bash
docker image rm docker-cache-demo:local
cd ..
rm -r docker-cache-demo
```

The builder may retain cached data. Avoid pruning a shared builder just for this demo; its cache can be used by other builds. Cached packages and intermediate layers can contain sensitive material, so use trusted builders and restrict access to any shared or exported cache. Image tags are mutable: pin reviewed base-image digests and audit dependencies for production use. Cached `RUN` instructions do not automatically pick up upstream updates; deliberately refresh and rebuild when updating dependencies or base images.

---

## 🏁 Conclusion

Copying dependency manifests before application code keeps source-only edits from repeating `npm ci`, while a cache mount can reduce downloads when installation must run again. Check cache hits on your own builder and measure performance with your project's actual dependencies.
