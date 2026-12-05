---
title: 'Upgrading to Spring Boot 4.2: A Practical Migration from 3.x'
publishedDate: '2026-12-05'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'A staged 3.x-to-4.2 migration covering the 4.0 module split, configuration updates, compatibility checks, and release validation.'
thumbnail: '/images/spring-boot-4-2-migration-thumbnail.webp'
readingTime: '10 min read'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'java'
    name: 'Java'
    color: 'red'
  - id: 'configuration'
    name: 'Configuration'
    color: 'cyan'
---

Moving a production application from Spring Boot 3.x to 4.2 is more than changing a version number. The major release reorganizes modules and starters, while 4.2 adds configuration changes and removes APIs deprecated in 4.0. This tutorial uses small, verifiable upgrade steps so failures stay attributable.

## 🌟 Overview

Treat the migration as a sequence of checkpoints: stabilize on the latest 3.5 release, cross the 4.0 boundary, pass through 4.1, then adopt 4.2.0. Keep each checkpoint buildable and testable before moving on. This follows Spring's guidance to upgrade to 3.5 before 4.0 and to review release notes for versions skipped during an upgrade. The [Spring Boot 4.0 Migration Guide](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide) covers the major module changes; the [4.2 release notes](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.2-Release-Notes) cover the final hop.

The examples use Maven and Spring MVC with JPA, but the same checkpoints apply to Gradle and other starters. The target here is the released Spring Boot 4.2.0, not a snapshot.

## 📋 Prerequisites

- A Spring Boot 3.x application that builds with its checked-in Maven or Gradle wrapper.
- A Java toolchain of at least 17. Spring Boot 4.2.0 also requires Spring Framework 7.1 or later; the Boot-managed dependencies supply compatible versions when you use its dependency management.
- Maven 3.6.3 or later, or Gradle 8.14+ in the 8.x line or Gradle 9.x. Confirm your CI image and local wrapper meet the [official system requirements](https://docs.spring.io/spring-boot/4.2/system-requirements.html).
- Access to the application's integration-test services, such as its database, broker, identity provider, and reverse proxy configuration.

## 🛠️ Step 1: Stabilize the 3.x Baseline

If your application is earlier than 3.5, first move it to the latest 3.5.x patch. Spring's 4.0 migration guide specifically recommends this because the latest 3.5 line gives you a cleaner baseline and surfaces deprecated APIs before the major upgrade. Do not combine that work with unrelated framework or Java changes.

Record the current Java version, active profiles, dependency overrides, startup time, and test results. Run the full verification command for your build tool and save the output. Also search for direct dependencies or overrides of Spring Framework, Jackson, Hibernate, Spring Cloud, and vendor SDKs; Boot's dependency management cannot make an independently pinned version compatible for you.

```bash
./mvnw clean verify
./gradlew clean check
```

Run only the command for the wrapper your project uses. The baseline is useful only if it is green and represents the production profile. Capture failures that already exist so they are not mistaken for migration regressions.

## 🛠️ Step 2: Cross the 4.0 Boundary Deliberately

Read the 3.5-to-4.0 migration guide before editing the version. Boot 4's modules are smaller and more focused, and starter names are more specific. In a 3.x web application, `spring-boot-starter-web` becomes `spring-boot-starter-webmvc`. Test support is split by technology as well; an MVC and JPA module can use `spring-boot-starter-webmvc-test` and `spring-boot-starter-data-jpa-test`.

For a large application, the migration guide documents temporary classic starters as a bridge while you repair imports and validate behavior. Treat them as scaffolding, not the final dependency design. For a small service, move directly to the focused starters and compile after each dependency group. Check the guide's tables for every feature you actually use; third-party libraries such as Flyway may now need the corresponding Boot starter. An application that calls other HTTP services should add `spring-boot-starter-restclient` and its `spring-boot-starter-restclient-test` companion.

After a 4.0 build is clean, review the 4.1 release notes, apply that upgrade, and only then move to 4.2. Keep the parent or plugin as the sole source of the Boot version. This example shows the final Maven coordinates; during a staged upgrade, change `4.2.0` to the checkpoint version, run the checks, and advance it in a separate change.

```xml filename="pom.xml"
<parent>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-parent</artifactId>
  <version>4.2.0</version>
  <relativePath/>
</parent>

<properties>
  <java.version>17</java.version>
</properties>

<dependencies>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-webmvc</artifactId>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-data-jpa</artifactId>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-restclient</artifactId>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-webmvc-test</artifactId>
    <scope>test</scope>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-data-jpa-test</artifactId>
    <scope>test</scope>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-restclient-test</artifactId>
    <scope>test</scope>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-properties-migrator</artifactId>
    <scope>runtime</scope>
  </dependency>
</dependencies>
```

The last dependency is temporary and is removed in Step 3. Technology-specific test starters bring the shared Boot test infrastructure transitively, so do not add `spring-boot-starter-test` automatically without checking the migration guide.

## 🛠️ Step 3: Repair Imports and Configuration Binding

The 4.0 module split changes package ownership as well as Maven artifact names. Fix compiler errors by following the package of the module that now owns the API; avoid copying old classes into your project or adding broad, unmaintained compatibility dependencies. If you have custom Jackson configuration, verify it against Jackson 3: Boot 4 changes its JSON defaults and mapper setup. Use the documented compatibility switch only as a temporary bridge, and test serialized payloads against real clients.

The properties migrator in the example reports renamed or removed properties at startup and can temporarily adapt supported values. Start the application with representative profiles, record each diagnostic, update the source configuration, and restart. It does not inspect values added late through every mechanism, so compare the resolved configuration and deployment environment too. Remove the migrator after the warnings are resolved; it is a diagnostic aid, not a permanent production dependency. See the [Spring Boot upgrading guide](https://docs.spring.io/spring-boot/4.2/upgrading.html) for its limits and behavior.

At every checkpoint, run `clean verify` or `clean check`. A successful compile alone is not enough: configuration binding and JSON output can change without producing a Java compiler error.

## 🛠️ Step 4: Reconcile 4.2 Configuration Changes

Compare your configuration with the 4.2 release notes and the configuration changelog. One high-impact example is forwarded-header handling. In 4.2, `server.forward-headers-strategy` is deprecated in favor of `server.request.header.forwarded.strategy`; the old `native` value maps to `web-server`, while `framework` and `none` keep their names. Do not leave both properties set, because startup fails when both are present.

For an application that previously used the framework strategy, the new configuration is:

```yaml filename="application.yaml"
server:
  request:
    header:
      forwarded:
        strategy: framework
```

The `X-Forwarded-Prefix` header is ignored by default in 4.2. If your gateway uses it, opt in with `server.request.header.forwarded.use-prefix` only after confirming your server supports it; Tomcat does not support that option. Test requests through the actual proxy, not only against localhost, and ensure the edge proxy overwrites untrusted forwarded headers.

Also move any servlet-specific Tomcat settings under `server.tomcat.servlet`. For example, `server.tomcat.use-relative-redirects` becomes `server.tomcat.servlet.use-relative-redirects`; its default is now `true`. Preserve the old behavior explicitly if your redirects depend on the previous default. These changes are listed in the [4.2 upgrade notes](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.2-Release-Notes).

## 🧪 Step 5: Validate Framework and Integration Behavior

Boot 4.2 removes APIs that were deprecated in 4.0, so resolve those deprecations before the final version bump rather than suppressing warnings. Search application and test code for `RestTemplate`, `TestRestTemplate`, and their Boot builders. In 4.2, Spring's `RestTemplate` path is deprecated in favor of `RestClient`; `TestRestTemplate` is deprecated, with `RestTestClient` documented as a practical test replacement. Migrate callers in small groups and preserve timeout, authentication, error mapping, and observability behavior. The [4.2 release notes](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.2-Release-Notes) list the affected support classes.

Run tests that exercise database migrations, transaction boundaries, serialization, security filters, scheduled work, and messaging. For each external integration, assert an observable contract rather than merely checking that the application context starts. Confirm that test-only starters are present for the slices you use, especially security or MVC test support.

```bash
./mvnw clean verify
./gradlew clean check
rg -n 'RestTemplate|TestRestTemplate' src
```

Again, select the build command that matches your project. The search may return no matches, or only intentional adapters awaiting a tracked follow-up. A passing full test suite should leave no new deprecation warnings tied to APIs removed in 4.2.

## ▶️ Step 6: Rehearse the Production Release

Build and start the same artifact that will be deployed. Check readiness, one authenticated request, one database-backed write/read, and a request routed through the real ingress or proxy. If Actuator is installed and the health endpoint is exposed, verify its configured health URL; do not expose management endpoints just to make this check possible.

If you build OCI images with Spring Boot's buildpacks, inspect the 4.2 release-note change to the default builder and run image. Pin the builder and run image when reproducibility matters, and test the image in the same runtime environment as production. Compare resource use and startup behavior with the recorded baseline, then roll out gradually with a rollback artifact ready.

---

## 🏁 Conclusion

A reliable 3.x-to-4.2 upgrade separates the 4.0 module and API changes from later configuration changes, then proves the result through production-shaped tests and a deployment rehearsal. For the next step, make the 3.5 baseline green and use the 4.0 migration guide to create a service-specific checklist before changing the target version.
