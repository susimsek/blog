---
title: 'Managing Helm Chart Dependencies'
publishedDate: '2026-07-26'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Declare Helm subcharts with version constraints, aliases, and conditions; use Chart.lock to reproduce dependency builds, then lint and compare rendered output.'
thumbnail: '/images/helm-chart-dependencies-library-charts-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'helm'
    name: 'Helm'
    color: 'purple'
  - id: 'containerization'
    name: 'Containerization'
    color: 'orange'
---

A Helm chart can depend on other charts instead of copying their templates into every application. This tutorial adds an optional `hello-world` subchart to a parent chart, scopes its values with an alias, and records a repeatable dependency resolution in `Chart.lock`. The examples render manifests locally; they do not create cluster resources.

## 🌟 What Chart Dependencies Provide

A dependency packages another chart inside a parent chart. The parent can then install and manage the dependency as part of one release, while its templates and defaults remain maintained separately. This is useful when a component is tightly coupled to the application release, but it also couples their upgrade and rollback lifecycle.

Helm declares dependencies in `Chart.yaml`. A dependency entry names a chart, a repository, and a version or version constraint. Optional fields such as `alias` and `condition` control the name exposed to the parent and whether Helm includes the chart. See the [Helm chart dependency reference](https://helm.sh/docs/topics/charts/).

## 📋 Prerequisites

- Helm 3 or later installed and available as `helm`.
- A shell with `grep` for the rendered-output checks.
- Basic familiarity with Helm charts, YAML, and Kubernetes resources.
- Internet access to retrieve the pinned `hello-world` chart from the Helm project's example chart repository.

## 🛠️ Step 1: Create a Parent Chart

Create a starter chart named `checkout`. Helm generates a parent chart with a `Chart.yaml`, `values.yaml`, templates, and a test template.

```bash
helm create checkout
```

Open `checkout/Chart.yaml` and add the dependency below under the chart's existing metadata. Keep the generated `apiVersion`, `name`, and chart `version`; replace any existing `dependencies` section rather than creating a second one.

```yaml filename="Chart.yaml"
dependencies:
  - name: hello-world
    version: '0.1.0'
    repository: 'https://helm.github.io/examples'
    alias: cache
    condition: cache.enabled
```

This example pins the `hello-world` chart, maintained in the [Helm project's examples repository](https://github.com/helm/examples), to version `0.1.0`. Helm also accepts semantic-version constraints such as `~0.1.0`, which permits compatible patch releases below `0.2.0`. A broader constraint gives `helm dependency update` more versions to select from, so commit the resulting lock file and review changes whenever the constraint or lock is updated.

## 🛠️ Step 2: Scope and Gate the Subchart

An alias provides the dependency's parent-facing name. Since this dependency is aliased as `cache`, configure it beneath `cache:` in the parent chart's `values.yaml`; the child's original name, `hello-world`, is not the values key.

```yaml filename="values.yaml"
cache:
  enabled: false
  replicaCount: 2
```

The `condition` points at `cache.enabled`, so the subchart is disabled by default and can be enabled with a values file or `--set cache.enabled=true`. The `replicaCount` setting is scoped to this child chart because it is nested under `cache`; the parent chart's own replica count remains unchanged. Child values stay under the alias, except values deliberately shared through Helm's `global` key. Check the dependency's own values schema before setting more options; a parent's values are not automatically copied into a child's scope.

## 🛠️ Step 3: Resolve Dependencies and Create the Lock File

Register the chart repository, then run `helm dependency update` from the repository root. The command reads the constraints in `Chart.yaml`, resolves a matching chart version, downloads the chart archive into `checkout/charts/`, and writes `checkout/Chart.lock`.

```bash
helm repo add helm-examples https://helm.github.io/examples
helm dependency update ./checkout
```

The lock file records the resolved dependency details and a digest of the dependency declarations. Commit both `Chart.yaml` and `Chart.lock`; do not edit the lock by hand. The downloaded archive is what Helm uses to render locally. If you need builds to work without reaching the chart repository, also retain or publish the dependency archive through your approved artifact process.

For a checkout or CI build, register the repository and use the lock file instead of resolving versions again:

```bash
helm repo add helm-examples https://helm.github.io/examples
helm dependency build ./checkout
helm dependency list ./checkout
```

`build` reconstructs `charts/` from `Chart.lock` without renegotiating versions. `update` intentionally resolves dependencies again from `Chart.yaml` and refreshes the lock. Run `update` when you mean to change dependency resolution; use `build` for repeatable builds. If there is no lock file, `build` behaves like `update`, so it is not a substitute for committing the lock. These semantics are documented in [`helm dependency build`](https://helm.sh/docs/helm/helm_dependency_build/) and [`helm dependency update`](https://helm.sh/docs/helm/helm_dependency_update/).

## 🧪 Step 4: Lint and Compare Both Renderings

Lint the chart and inspect its declared dependencies before installing anything. The first render uses the default disabled condition; the second explicitly enables the aliased `hello-world` chart and overrides its replica count.

```bash
helm lint --strict ./checkout
helm dependency list ./checkout

helm template checkout ./checkout > /tmp/checkout-disabled.yaml
helm template checkout ./checkout --set cache.enabled=true --set cache.replicaCount=2 > /tmp/checkout-enabled.yaml
```

Lint should finish without errors, and the dependency list should show the `hello-world` dependency at `0.1.0`. The disabled rendering should contain only the parent chart's resources. The enabled rendering should include the child's Deployment as well, with its replica count set to two while the parent Deployment remains at one. Compare the number of Deployment documents in each output:

```bash
grep -c '^kind: Deployment$' /tmp/checkout-disabled.yaml
grep -c '^kind: Deployment$' /tmp/checkout-enabled.yaml
grep -n '^  replicas:' /tmp/checkout-enabled.yaml
```

The Deployment counts should be `1` and `2`. The last command should show replica values `2` for the child and `1` for the parent. `helm template` renders manifests on the local machine and does not contact a Kubernetes cluster. Review the rendered names, image references, resource requests, and Secrets before using a dependency in a real release. Do not put credentials in committed values files.

### Share Helpers with a Library Chart

An application subchart renders its own resources; a library chart supplies named templates that an application chart can include. Create a library beside `checkout`:

```bash
mkdir -p common-labels/templates
```

Save these two files in `common-labels/` and `common-labels/templates/` respectively:

```yaml filename="Chart.yaml"
apiVersion: v2
name: common-labels
version: 0.1.0
type: library
```

```gotemplate filename="_labels.tpl"
{{- define "common-labels.labels" -}}
app.kubernetes.io/instance: {{ .Release.Name | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service | quote }}
{{- end -}}
```

Add this entry to the existing `dependencies` list in `checkout/Chart.yaml`, keeping the `hello-world` entry already there:

```yaml
- name: common-labels
  version: '0.1.0'
  repository: 'file://../common-labels'
```

Create `checkout/templates/library-demo.yaml` to use the helper in a parent-owned resource:

```gotemplate filename="library-demo.yaml"
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ .Release.Name }}-library-demo
  labels:
    {{- include "common-labels.labels" . | nindent 4 }}
data:
  enabled: 'true'
```

Update the lock and render again:

```bash
helm dependency update ./checkout
helm lint --strict ./checkout
helm template checkout ./checkout > /tmp/checkout-library.yaml
grep -A 5 '^  name: checkout-library-demo$' /tmp/checkout-library.yaml
```

The ConfigMap should include `app.kubernetes.io/instance: "checkout"` and `app.kubernetes.io/managed-by: "Helm"`. The library itself creates no resource; the parent template creates the ConfigMap. Commit the library source and updated `Chart.lock` together, and use `helm dependency build` in CI with the same relative directory layout. See Helm's [library chart guide](https://helm.sh/docs/topics/library_charts/).

## 🛠️ Step 5: Choose the Right Release Boundary

An umbrella chart is appropriate when the parent application and its dependency are normally deployed, upgraded, and rolled back together. The parent release then provides one values interface and a single operation for the grouped resources. That convenience also creates a shared lifecycle: changing a subchart can affect the whole release, and a rollback returns the release's chart configuration rather than undoing arbitrary external side effects.

Keep independently operated systems in separate releases. Databases, shared caches, observability stacks, and services owned by another team often need their own access controls, maintenance windows, persistence policies, and upgrade cadence. A dependency is packaging and release orchestration, not a guarantee that the child is isolated or production-ready.

The walkthrough rendered locally, so it created no cluster resources. If the chart was only for this exercise, remove its working files after saving anything you want to keep:

```bash
helm repo remove helm-examples # only if you added it for this tutorial
rm -rf ./checkout ./common-labels /tmp/checkout-disabled.yaml /tmp/checkout-enabled.yaml /tmp/checkout-library.yaml
```

---

## 🏁 Conclusion

The parent chart now declares an aliased, optional dependency, while `Chart.lock` captures the selected version for repeatable builds. Keep version changes deliberate, validate both enabled and disabled renderings in CI, and use a separate release whenever a component needs an independent operational lifecycle.
