---
title: 'Helm Chart Testing: helm lint, helm template, and helm test in CI'
publishedDate: '2026-11-24'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Validate chart metadata and values, inspect rendered Kubernetes resources, and run a Helm test hook as a repeatable CI gate.'
thumbnail: '/images/helm-chart-testing-lint-template-helm-test-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'helm'
    name: 'Helm'
    color: 'purple'
  - id: 'testing'
    name: 'Testing'
    color: 'orange'
---

A chart can pass YAML parsing and still produce the wrong Kubernetes objects or an application that cannot serve traffic. A useful test strategy checks configuration and rendering on every change, then exercises the installed release in a cluster. This tutorial builds those checks around a small web chart and a Helm test hook.

## 🌟 Separate Static Validation from Release Tests

`helm lint` checks a chart for common packaging and template problems, while `helm template` renders its resources locally so CI can inspect what would be applied. Neither command proves that a running application responds correctly. A chart test, invoked with `helm test`, runs a test Pod or Job against an installed release; it needs a reachable Kubernetes cluster and should be treated as an integration test. Helm documents these as distinct tools in the [`helm lint`](https://helm.sh/docs/helm/helm_lint/), [`helm template`](https://helm.sh/docs/helm/helm_template/), and [`helm test`](https://helm.sh/docs/helm/helm_test/) references.

## 📋 Prerequisites

- Helm CLI installed on the workstation and CI runner. Use the version pinned by your project and check it with `helm version`.
- A terminal, editor, and permission to create the chart files below.
- For the final integration steps, `kubectl` access to a disposable Kubernetes namespace and permission to create Deployments, Services, and Jobs.
- Basic familiarity with YAML, Kubernetes Services, and container images.

## 🛠️ Step 1: Create a Small Chart

Create the chart directories:

```bash
mkdir -p web-check/templates web-check/templates/tests
```

Add the metadata and defaults. Keep the chart version separate from the application image tag:

```yaml filename="web-check/Chart.yaml"
apiVersion: v2
name: web-check
description: A small HTTP service for chart-testing examples
type: application
version: 0.1.0
appVersion: '1.0'
```

```yaml filename="web-check/values.yaml"
replicaCount: 1
image:
  repository: nginx
  tag: stable
service:
  port: 80
```

Add `templates/deployment.yaml` and `templates/service.yaml`. The matching labels let the Service route traffic to the chart's Pods:

```gotemplate filename="web-check/templates/deployment.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ .Release.Name }}
spec:
  replicas: {{ .Values.replicaCount }}
  selector:
    matchLabels:
      app.kubernetes.io/instance: {{ .Release.Name }}
  template:
    metadata:
      labels:
        app.kubernetes.io/instance: {{ .Release.Name }}
    spec:
      containers:
        - name: web
          image: '{{ .Values.image.repository }}:{{ .Values.image.tag }}'
          ports:
            - name: http
              containerPort: 80
```

```gotemplate filename="web-check/templates/service.yaml"
apiVersion: v1
kind: Service
metadata:
  name: {{ .Release.Name }}
spec:
  selector:
    app.kubernetes.io/instance: {{ .Release.Name }}
  ports:
    - name: http
      port: {{ .Values.service.port }}
      targetPort: http
```

For a real chart, also set resource requests and limits, probes, security settings, and an immutable image reference appropriate to the workload. The short defaults here keep the test focused on the validation flow.

## 🧪 Step 2: Validate Values with a Schema

Add `values.schema.json` to reject invalid values before they reach a cluster. Helm validates the merged values against the chart schema during commands such as linting, rendering, installation, and upgrade; see the [chart schema documentation](https://helm.sh/docs/topics/charts/#schema-files).

```json filename="web-check/values.schema.json"
{
  "$schema": "https://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "replicaCount": { "type": "integer", "minimum": 1 },
    "image": {
      "type": "object",
      "properties": {
        "repository": { "type": "string", "minLength": 1 },
        "tag": { "type": "string", "minLength": 1 }
      },
      "required": ["repository", "tag"]
    },
    "service": {
      "type": "object",
      "properties": { "port": { "type": "integer", "minimum": 1, "maximum": 65535 } },
      "required": ["port"]
    }
  },
  "required": ["replicaCount", "image", "service"]
}
```

Now lint both the default chart and a deliberately invalid override:

```bash
helm lint --strict ./web-check
helm lint --strict ./web-check --set replicaCount=0
```

The first command should finish successfully with no lint warnings. The second should exit non-zero because zero is below the schema minimum; the exact diagnostic text can vary by Helm version. This negative check is useful in a test script because it proves that the schema is actually being applied, not merely present in the repository.

## 🧪 Step 3: Render and Inspect the Manifests

Render the chart with a representative release name and save its output:

```bash
helm template web-check ./web-check \
  --namespace chart-test \
  --set replicaCount=2 \
  --debug > rendered.yaml
```

The output should contain one Deployment with two replicas and a Service named `web-check` whose port targets the named `http` container port. `helm template` does not contact the cluster or create resources. Review image references, selectors, namespaces, security-sensitive values, and any generated Secret before deployment. The [`helm template` reference](https://helm.sh/docs/helm/helm_template/) describes local rendering and its validation options.

## 🛠️ Step 4: Add a Helm Test Job

Create `templates/tests/smoke.yaml`. The `test` hook annotation tells Helm to execute this Job when `helm test` is called for the release. It requests the Service from inside the cluster, so DNS, routing, and an HTTP response are exercised together.

```gotemplate filename="web-check/templates/tests/smoke.yaml"
apiVersion: batch/v1
kind: Job
metadata:
  name: '{{ .Release.Name }}-connectivity'
  annotations:
    'helm.sh/hook': test
    'helm.sh/hook-delete-policy': before-hook-creation,hook-succeeded
spec:
  backoffLimit: 0
  template:
    spec:
      containers:
        - name: request
          image: busybox:latest
          command: ['sh', '-c']
          args:
            - wget -q -O /dev/null "http://{{ .Release.Name }}:{{ .Values.service.port }}/"
      restartPolicy: Never
```

The test Job uses a throwaway utility image; pin it by digest in a production pipeline. `backoffLimit: 0` avoids silently retrying a failed smoke check. The hook delete policy removes a successful Job and removes an older test Job before a subsequent run. Helm's [chart test guide](https://helm.sh/docs/topics/chart_tests/) explains hook annotations, supported test resources, and execution behavior.

## ▶️ Step 5: Install and Run the Integration Test

On a disposable cluster, install the chart and wait for its Deployment to become ready before running the test:

```bash
helm upgrade --install web-check ./web-check \
  --namespace chart-test \
  --create-namespace \
  --wait \
  --timeout 3m

helm test web-check --namespace chart-test --timeout 2m
```

The install command should complete with the release deployed and ready. A passing test reports its suite as passed and exits with status zero. A failed request, unschedulable Job, or timeout makes the test command fail; inspect `kubectl get pods,jobs -n chart-test` and `kubectl describe job web-check-connectivity -n chart-test` before changing the chart. Remove the lab release when finished with `helm uninstall web-check --namespace chart-test`; delete the namespace separately only if it was created for this exercise.

## 🛠️ Step 6: Put the Checks in CI

Run linting and rendering on every pull request, using the same pinned Helm CLI as the deployment pipeline. This static stage does not need cluster credentials:

```yaml
steps:
  - name: Lint and render chart
    run: |
      helm version
      helm lint --strict ./web-check
      helm template web-check ./web-check --namespace chart-test > rendered.yaml
      grep -q '^kind: Deployment$' rendered.yaml
      grep -q '^kind: Service$' rendered.yaml
      grep -q 'helm.sh/hook' rendered.yaml
```

The step should fail immediately if linting, rendering, or a manifest assertion fails. Put the install and `helm test` commands in a separate integration job that targets an ephemeral cluster, then uninstall the release in an always-run cleanup step. Do not put long-lived cluster credentials in an untrusted pull-request job. A rendered-manifest diff can add review context, but it is not a substitute for the test Job because local rendering cannot verify cluster DNS or application behavior.

## 🏁 Conclusion

This pipeline uses schema validation and strict linting to catch chart mistakes early, rendered manifests to make proposed resources reviewable, and a test hook to verify the installed Service from within the cluster. The next production-hardening step is to run the integration job against an ephemeral cluster with digest-pinned images, least-privilege permissions, and cleanup that still runs after failures.
