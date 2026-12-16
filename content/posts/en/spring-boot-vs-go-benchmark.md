---
title: 'Spring Boot vs Go Benchmark'
publishedDate: '2026-12-16'
updatedDate: '2026-12-16'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Compare Spring Boot JVM, Native Image, and Go Fiber using a PostgreSQL-backed Todo API, k6 journeys, and OpenTelemetry metrics.'
thumbnail: '/images/spring-boot-vs-go-benchmark-thumbnail.webp'
topics:
  - id: spring-boot
    name: Spring Boot
    color: green
  - id: go
    name: Go
    color: brown
  - id: performance
    name: Performance
    color: purple
---

How do Spring Boot on the JVM, Spring Boot Native Image, and Go Fiber behave under the same application workload? This benchmark compares three implementations of a PostgreSQL-backed Todo API, including authentication, cache operations, and observability. The results are useful for understanding this particular workload, not for declaring a universal winner.

## 🌟 What this benchmark compares

Each candidate runs separately against the same PostgreSQL schema and seeded data. The two Spring candidates share Java source code; one runs on the JVM and the other is compiled with GraalVM Native Image. The third uses Go Fiber. k6 generates the workload, while the applications export telemetry to Grafana OTel LGTM.

![Architecture overview showing k6, the three application candidates, PostgreSQL, and Grafana OTel LGTM](/images/posts/spring-boot-vs-go-benchmark/overview.webp)

The [benchmark repository](https://github.com/susimsek/spring-vs-go-benchmark) contains the applications, runner, load scripts, and report. It is private at the time of writing, so the link and reproduction commands require access.

## 📋 Prerequisites

- Access to the repository and a dedicated PostgreSQL 19 benchmark database on macOS.
- GraalVM Community 25.6.5.1 with Java 25, Maven, Go 1.27.5, k6 2.4.0, Python 3, and `curl`.
- The local Grafana OTel LGTM service configured as described in the repository's `scripts/README.md`.
- Familiarity with HTTP latency percentiles, application resource measurements, and synthetic load tests.

:::warning
The runner resets and reseeds the configured benchmark database before each candidate. Use an isolated database containing no data you need to keep; do not point it at a shared or production database.
:::

## 🛠️ Step 1: Understand the common workload

The candidates implement the same Todo API with JWT authentication, role-based access control, BCrypt password verification at cost 10, and the same PostgreSQL schema and seed data. Spring uses Spring Data JPA, HikariCP, virtual threads, and Caffeine. Go uses GORM, `database/sql`, goroutines, and Ristretto. Pool limits are configured as 4 minimum and 32 maximum, although the pool implementations do not have identical idle-connection semantics.

Each successful journey makes 12 HTTP requests: login, refresh, create, list, two reads, PATCH, a verification read, PUT, another verification read, delete, and logout. The repeat read provides an opportunity for a cache hit; it does not prove that a hit occurred. The workload refreshes immediately after login and has no user think time, so it is authentication-heavy synthetic traffic rather than a model of every production application.

## 🧪 Step 2: Read the measurement setup

The reported run used an Apple M2 Pro with 12 logical CPUs, 32 GiB RAM, macOS 26.3, PostgreSQL 19.0, and k6 2.4.0. Applications, the database, k6, and the observability stack shared that machine. Each candidate ran as a separate local process, without container resource limits.

The report measured 60 journeys/s after staged prewarming at 20 and 40 journeys/s and a 30-second warm-up at 60 journeys/s. Each candidate had three 180-second measurements, with the order rotated between rounds. At 12 requests per completed journey, the target corresponds to approximately 720 HTTP requests/s. All nine measurements reported zero failed requests, failed checks, and dropped iterations.

The latency table uses the median of each statistic across three runs. For example, p95 is the median of three per-run p95 values, not a percentile calculated from all pooled requests. CPU and resident memory are sampled application-process measurements; PostgreSQL, k6, and observability overhead are not included in those application figures.

### Results at 60 journeys per second

| Metric                               | Spring Boot JVM | Spring Boot Native | Go Fiber |
| ------------------------------------ | --------------: | -----------------: | -------: |
| HTTP throughput (requests/s)         |          719.66 |             719.66 |   719.79 |
| HTTP average (ms)                    |            9.24 |               8.69 |     5.97 |
| HTTP p50 (ms)                        |            1.88 |               1.02 |     0.62 |
| HTTP p95 (ms)                        |           87.79 |              89.87 |    62.24 |
| HTTP p99 (ms)                        |           93.32 |              92.96 |    62.93 |
| HTTP errors (%)                      |            0.00 |               0.00 |     0.00 |
| Average application CPU (cores)      |            5.91 |               5.64 |     3.89 |
| Average application memory (MiB)     |           590.2 |              270.8 |     62.4 |
| Startup time (ms)                    |           3,279 |                283 |       23 |
| Compressed image download size (MiB) |           135.0 |               77.0 |     13.8 |

Source: the repository's `docs/benchmark-results.md`, dated December 12, 2026. Image sizes were checked on December 14, 2026, for Linux/amd64 Docker Hub tags. The local load test did not run those images; download size is not unpacked disk usage. Startup was measured separately from load, and the Spring and Go measurements use different lifecycle boundaries, so treat that row as indicative rather than a perfectly equivalent comparison.

### Interpret the results

At the selected rate all three candidates delivered roughly the requested throughput. Go Fiber had the lowest reported overall p95, application CPU, and resident memory in this run; Native Image used less application memory than the JVM candidate. These numbers do not isolate the effect of one language or framework: the implementations also differ in web server, ORM, connection pool, and cache.

Login is a significant part of the aggregate latency. Its reported p95 was 95.74 ms for JVM, 112.53 ms for Native, and 63.24 ms for Go. A workload with longer sessions and fewer logins can have a different latency distribution. Review per-operation metrics and actual cache hit rates before attributing the difference to one component.

:::note
The shared machine also ran the load generator, database, and telemetry stack. Only this offered rate is reported here; the results establish neither maximum throughput nor the latency your own deployment will achieve. The raw `results/` directory is not included in the repository.
:::

## ▶️ Step 3: Run the default sweep

With repository access and the prerequisites configured, run from the checkout root:

```bash
source "$HOME/.sdkman/bin/sdkman-init.sh"
sdk env
test -f .env || cp .env.example .env
./scripts/run-benchmarks.sh
```

Configure `.env` for the isolated benchmark database and local telemetry service before starting. The runner checks the existing Homebrew PostgreSQL 19 installation and database, builds local artifacts, resets the fixture between candidates, and waits for readiness. Its default sweep uses 20, 40, and 60 journeys/s, a 30-second warm-up, and three 60-second measurements per rate. Those defaults differ from the 180-second measurements in the reported run above; consult `scripts/README.md` before attempting a like-for-like repeat.

Inspect `results/<timestamp>/runs.tsv`, per-run `summary.json` and `run-metadata.json`, logs, and CPU/RSS samples. Verify that requests and checks succeeded and that `dropped_iterations` is zero before comparing latency. The runner leaves PostgreSQL running; its contents remain benchmark fixture data.

---

## 🏁 Conclusion

The comparison shows how deployment model and implementation choices affect this PostgreSQL-backed, authentication-heavy workload at a fixed arrival rate. Use it as a repeatable starting point: vary the workload, isolate the load generator and database when possible, and measure your own latency, resource use, and correctness before choosing a stack.
