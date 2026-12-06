---
title: 'Building and Validating Helm Charts'
publishedDate: '2026-11-23'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Build a small Helm chart from its metadata, values, helpers, and templates, then validate configuration and inspect the rendered Kubernetes resources.'
thumbnail: '/images/helm-chart-structure-templates-values-schema-thumbnail.webp'
readingTime: '9 min read'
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

A Helm chart is a versioned package of Kubernetes manifests, not just a collection of YAML files. Its metadata, default values, templates, and validation schema work together to produce resources for a particular release. This tutorial builds a small NGINX chart so you can follow each part from source files to rendered manifests.

## 🌟 What Makes Up a Helm Chart?

The chart directory is the unit Helm validates, renders, packages, and installs. `Chart.yaml` identifies the package, `values.yaml` supplies defaults, and files under `templates/` turn those values into Kubernetes resources. A `values.schema.json` file can reject invalid configuration before the rendered manifests are used.

Helm templates use Go's template syntax plus Helm objects and functions. The template receives release-specific context such as `.Release.Name`, while `.Values` contains the merged configuration. Keeping the resource structure in templates and environment-specific choices in values makes changes easier to review without copying whole manifests. See the [chart format reference](https://helm.sh/docs/topics/charts/) and the [template guide](https://helm.sh/docs/chart_template_guide/) for the complete model.

## 📋 Prerequisites

- Helm CLI installed; verify it with `helm version`.
- `kubectl` and access to a Kubernetes cluster only for the optional install-and-cleanup step. Chart creation, linting, and rendering work without a cluster.
- A terminal with permission to create files in the current directory.
- Familiarity with YAML and basic Kubernetes Deployments and Services.

## 🛠️ Step 1: Create the Chart Metadata and Defaults

Create the chart directory and its template folder. A chart using the current chart format declares `apiVersion: v2`; the chart version is separate from the application version.

```bash
mkdir -p tiny-web/templates
```

Stay in the parent directory for the commands in this tutorial. Create the package metadata at `tiny-web/Chart.yaml`:

```yaml filename="Chart.yaml"
apiVersion: v2
name: tiny-web
description: A small NGINX web application chart
type: application
version: 0.1.0
appVersion: '1.0.0'
```

`version` tracks changes to the chart package. `appVersion` is informational application metadata and does not automatically select the container image; the image is configured explicitly below.

Create the chart's default values at `tiny-web/values.yaml`:

```yaml filename="values.yaml"
replicaCount: 2

nameOverride: ''
fullnameOverride: ''

image:
  repository: nginx
  tag: stable-alpine
  pullPolicy: IfNotPresent

service:
  type: ClusterIP
  port: 80

resources:
  requests:
    cpu: 50m
    memory: 64Mi
  limits:
    cpu: 250m
    memory: 128Mi
```

These defaults make the chart render two replicas behind an internal Service. `stable-alpine` is convenient for a local exercise, but a production chart should use an image digest reviewed by the team so a tag change cannot silently alter the deployed image. The template below constructs a `repository:tag` reference; supporting `repository@sha256:...` requires changing the template and schema rather than putting the digest in `image.tag`.

## 🛠️ Step 2: Add Reusable Helpers and Resource Templates

Named templates keep repeated labels and resource names consistent. Put helper definitions in `tiny-web/templates/_helpers.tpl`; Helm parses this file but does not render it as a Kubernetes resource by itself.

```gotemplate filename="_helpers.tpl"
{{- define "tiny-web.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "tiny-web.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name (include "tiny-web.name" .) | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{- define "tiny-web.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" }}
app.kubernetes.io/name: {{ include "tiny-web.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}

{{- define "tiny-web.selectorLabels" -}}
app.kubernetes.io/name: {{ include "tiny-web.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}
```

The selector helper deliberately contains only labels that stay stable for the life of a release. Kubernetes requires a Deployment's selector to match its Pod template labels; putting a changing chart version in the selector can make a later upgrade invalid.

Add `tiny-web/templates/deployment.yaml`, which consumes the values and helpers:

```yaml filename="deployment.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ include "tiny-web.fullname" . }}
  labels:
    {{- include "tiny-web.labels" . | nindent 4 }}
spec:
  replicas: {{ .Values.replicaCount }}
  selector:
    matchLabels:
      {{- include "tiny-web.selectorLabels" . | nindent 6 }}
  template:
    metadata:
      labels:
        {{- include "tiny-web.selectorLabels" . | nindent 8 }}
    spec:
      containers:
        - name: {{ include "tiny-web.name" . }}
          image: "{{ .Values.image.repository }}:{{ .Values.image.tag }}"
          imagePullPolicy: {{ .Values.image.pullPolicy }}
          ports:
            - name: http
              containerPort: 80
              protocol: TCP
          resources:
            {{- toYaml .Values.resources | nindent 12 }}
```

Add `tiny-web/templates/service.yaml` using the same selector labels. Its `port` is the client-facing port; `targetPort: http` resolves to the named container port above.

```yaml filename="service.yaml"
apiVersion: v1
kind: Service
metadata:
  name: {{ include "tiny-web.fullname" . }}
  labels:
    {{- include "tiny-web.labels" . | nindent 4 }}
spec:
  type: {{ .Values.service.type }}
  ports:
    - name: http
      port: {{ .Values.service.port }}
      targetPort: http
      protocol: TCP
  selector:
    {{- include "tiny-web.selectorLabels" . | nindent 4 }}
```

The `include` function returns the helper output so it can be indented with `nindent`. That makes it more useful in YAML templates than the older `template` action, which writes output directly. Keep the whitespace-trimming markers (`{{-` and `-}}`) deliberate; careless trimming can join YAML lines and make rendered resources invalid.

## 🛠️ Step 3: Define and Check the Values Schema

The chart can validate user-supplied configuration with `values.schema.json`. Helm applies this JSON Schema to the final merged values during `helm lint`, `helm template`, `helm install`, and `helm upgrade`, so a bad override is caught before the cluster receives the resources.

Create `tiny-web/values.schema.json` for the values used by this chart:

```json filename="values.schema.json"
{
  "$schema": "https://json-schema.org/draft-07/schema#",
  "type": "object",
  "required": ["replicaCount", "image", "service", "resources"],
  "properties": {
    "replicaCount": {
      "type": "integer",
      "minimum": 1
    },
    "nameOverride": {
      "type": "string"
    },
    "fullnameOverride": {
      "type": "string"
    },
    "image": {
      "type": "object",
      "required": ["repository", "tag", "pullPolicy"],
      "properties": {
        "repository": { "type": "string", "minLength": 1 },
        "tag": { "type": "string", "minLength": 1 },
        "pullPolicy": {
          "type": "string",
          "enum": ["Always", "IfNotPresent", "Never"]
        }
      },
      "additionalProperties": false
    },
    "service": {
      "type": "object",
      "required": ["type", "port"],
      "properties": {
        "type": {
          "type": "string",
          "enum": ["ClusterIP", "NodePort", "LoadBalancer"]
        },
        "port": {
          "type": "integer",
          "minimum": 1,
          "maximum": 65535
        }
      },
      "additionalProperties": false
    },
    "resources": {
      "type": "object",
      "required": ["requests", "limits"],
      "properties": {
        "requests": { "$ref": "#/definitions/resourceQuantities" },
        "limits": { "$ref": "#/definitions/resourceQuantities" }
      },
      "additionalProperties": false
    }
  },
  "definitions": {
    "resourceQuantities": {
      "type": "object",
      "required": ["cpu", "memory"],
      "properties": {
        "cpu": { "type": "string", "minLength": 1 },
        "memory": { "type": "string", "minLength": 1 }
      },
      "additionalProperties": false
    }
  },
  "additionalProperties": false
}
```

The schema checks types and allowed values; it does not prove that a Kubernetes cluster can schedule the requested resources or pull the image. It also restricts unknown keys here, which helps catch misspellings such as `replica_count` instead of silently accepting unused configuration.

Create a valid override and an intentionally invalid one in the parent directory, beside `tiny-web/`:

```yaml filename="values-demo.yaml"
replicaCount: 3

image:
  tag: 'stable-alpine'

service:
  port: 8080
```

```yaml filename="values-invalid.yaml"
replicaCount: 'three'
```

The invalid file is merged with chart defaults, but the resulting `replicaCount` is a string. Schema validation should reject it and identify `replicaCount` as the value with the wrong type.

## 🧪 Step 4: Understand Values Precedence

Helm merges chart defaults with increasingly specific configuration. In broad terms, parent-chart values override a dependency's defaults, user-supplied values files override chart defaults, and command-line settings override values files. If multiple `-f` files are passed, the rightmost file wins for keys defined more than once. This ordering is documented in the [values files guide](https://helm.sh/docs/chart_template_guide/values_files/).

Render with the demo override, then add a one-off command-line value:

```bash
helm template demo ./tiny-web --namespace chart-anatomy-lab \
  -f values-demo.yaml \
  --set replicaCount=4
```

In the rendered Deployment, `spec.replicas` should be `4`: the `--set` value overrides `replicaCount: 3` from `values-demo.yaml`. The Service should expose port `8080`, while the Pods still declare the named container port `http` on port `80`. Use committed values files for reviewed configuration; reserve `--set` for deliberate, small overrides, and use `--set-string` when a command-line value must remain a string.

## 🧪 Step 5: Lint and Render the Chart Locally

Run the chart checks and inspect the output without needing a Kubernetes connection:

```bash
helm lint ./tiny-web --strict
helm template demo ./tiny-web \
  --namespace chart-anatomy-lab \
  -f values-demo.yaml
```

`helm lint` should report that the chart passes. `helm template` should print one `Deployment` named `demo-tiny-web` with three replicas and one `Service` named `demo-tiny-web` on port `8080`. It renders locally; it does not create a release or contact a cluster. Schema validation also runs here, so verify the invalid example fails as expected:

```bash
helm template demo ./tiny-web \
  --namespace chart-anatomy-lab \
  -f values-invalid.yaml
```

This command should exit with an error that points to the string value at `replicaCount`. If lint or rendering fails, read the file and line in the diagnostic first; a YAML indentation error, an undefined helper, and a schema mismatch require different fixes.

## ▶️ Step 6: Install, Verify, and Clean Up

Only this step needs a cluster. Use a namespace reserved for the exercise so the resources are easy to find and remove:

```bash
helm upgrade --install demo ./tiny-web \
  --namespace chart-anatomy-lab \
  --create-namespace

kubectl rollout status deployment/demo-tiny-web \
  --namespace chart-anatomy-lab
kubectl get deployment,service \
  --namespace chart-anatomy-lab
```

The rollout should complete with two available replicas. The `demo-tiny-web` Service should be `ClusterIP` on port `80`. If the rollout stalls, inspect `kubectl describe deployment/demo-tiny-web -n chart-anatomy-lab` and the Pod events; successful template rendering alone does not prove an image can be pulled or a workload can become Ready.

Remove the release when finished. Delete the namespace only if it was created solely for this exercise and contains no other workloads:

```bash
helm uninstall demo --namespace chart-anatomy-lab
kubectl delete namespace chart-anatomy-lab
```

---

## 🏁 Conclusion

This chart keeps package metadata, defaults, reusable naming and label helpers, Kubernetes resources, and values validation in separate files while rendering them as one release. Before using the pattern in production, pin the image by digest, add probes and workload-specific resource settings, and test the rendered manifests against the Kubernetes versions and policies your cluster actually supports.
