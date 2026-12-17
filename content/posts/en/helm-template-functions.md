---
title: 'Helm Templates: Include, With, and Range'
publishedDate: '2026-10-23'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Build and test a Helm chart that uses named templates, scoped values, loops, and pipelines to render a ConfigMap.'
thumbnail: '/images/helm-template-functions-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'helm'
    name: 'Helm'
    color: 'purple'
---

Helm templates become difficult to maintain when the same labels are copied across resources or nested values obscure which object `.` refers to. A small ConfigMap chart is enough to explore reusable helpers, scoped blocks, and loops without deploying an application.

## 🌟 What You Will Build

The chart renders a ConfigMap with reusable labels, optional annotations, and two pieces of configuration generated from a map and a list. You will inspect normal output, exercise empty inputs, and check an intentional error. `include` is a Helm function; `with` and `range` are Go template actions. Helm adds functions and objects to Go templates, as described in the [template guide](https://helm.sh/docs/chart_template_guide/).

## 📋 Prerequisites

- Helm CLI, version 4.1.0 for the examples; check with `helm version`. No external chart dependencies, container images, imports, cluster, or `kubectl` are needed.
- A POSIX-compatible shell and permission to create files in a disposable working directory. The checks use `grep` and `mktemp`.
- Familiarity with YAML and the purpose of a Kubernetes ConfigMap.

## 🛠️ Step 1: Create the Chart and Values

From an empty working directory, create the chart folder. Run all commands below from its parent directory.

```bash
mkdir -p template-lab/templates
```

Create `template-lab/Chart.yaml`:

```yaml filename="Chart.yaml"
apiVersion: v2
name: template-lab
description: A chart for learning Helm templates
type: application
version: 0.1.0
```

Create `template-lab/values.yaml`:

```yaml filename="values.yaml"
environment: development
annotations:
  example.com/owner: platform
settings:
  logLevel: info
  retries: '3'
upstreams:
  - catalog
  - billing
```

The settings and upstreams are demonstration data. ConfigMaps are not secret storage: do not put credentials or tokens in these values, rendered output, or release records. Use an appropriate secret-management mechanism for sensitive configuration.

## 🛠️ Step 2: Define and Include a Helper

Create `template-lab/templates/_helpers.tpl`:

```gotemplate filename="_helpers.tpl"
{{- define "template-lab.labels" -}}
app.kubernetes.io/name: {{ .Chart.Name | quote }}
app.kubernetes.io/instance: {{ .Release.Name | quote }}
{{- end -}}
```

Files beginning with `_` are parsed as helpers rather than rendered as standalone resources. Template names are shared across a chart and its dependencies, so the chart-specific prefix reduces collisions. `include "template-lab.labels" .` passes the current context to the helper and returns text that can be piped to `nindent`. By contrast, the `template` action writes its output directly. See [named templates](https://helm.sh/docs/chart_template_guide/named_templates/).

## 🛠️ Step 3: Render Scoped Values and Loops

Create `template-lab/templates/configmap.yaml`:

```yaml filename="configmap.yaml" {6-10,14,20-21}
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ printf "%s-%s" .Release.Name .Chart.Name | trunc 63 | trimSuffix "-" | quote }}
  labels:
    {{- include "template-lab.labels" . | nindent 4 }}
  {{- with .Values.annotations }}
  annotations:
    {{- toYaml . | nindent 4 }}
  {{- end }}
data:
  environment: {{ required "environment must be set" .Values.environment | quote }}
  settings: |-
    {{- range $key, $value := .Values.settings }}
    {{ printf "%s=%s" $key $value | quote }}
    {{- else }}
    no settings
    {{- end }}
  upstreams: |-
    {{- range $index, $upstream := .Values.upstreams }}
    {{ printf "%d:%s/%s" $index $.Release.Name $upstream | quote }}
    {{- else }}
    no upstreams
    {{- end }}
```

`with` runs only for a non-empty value and changes `.` to the annotations map inside the block. `toYaml` serializes that map; `nindent 4` adds a newline and indentation under `annotations`. An empty map omits the entire field. Back outside the block, `.` is the original context again.

`range` iterates over the settings map as key/value pairs and over the upstream list as index/value pairs. Within a range, `.` becomes the current value; `$` refers to the root context of this template invocation, so `$.Release.Name` remains accessible. A named template gets the context passed to it: its own `$` is rooted at that argument, not automatically at the caller's original root. Capture the root in a variable or explicitly pass it via `dict` when a helper needs both root and an item. See [flow control](https://helm.sh/docs/chart_template_guide/control_structures/) and [variables](https://helm.sh/docs/chart_template_guide/variables/).

The `else` branches supply a readable value for empty collections. `quote` escapes each generated line before it enters the YAML block scalar; the quote characters are part of the resulting ConfigMap string, not YAML syntax for each individual line. Consumers must account for that format. The example expects annotation keys and values, setting keys and values, and upstream entries to be strings; add a `values.schema.json` if accepting untrusted or varied input. Annotation keys must also satisfy Kubernetes rules.

`{{-` trims whitespace to the left, while `nindent` deliberately starts a new line. Changing trim markers around YAML keys can join lines or break indentation. Here `required` rejects a missing or empty-string `environment` during rendering. Do not use it as a substitute for type and presence validation: for example, Helm 4.1.0 accepts `false` here, while `default` treats `false` and `0` as empty. Use a schema to enforce the intended type.

## 🧪 Step 4: Lint, Render, and Test Edge Cases

Lint and render locally:

```bash
helm lint ./template-lab --strict
helm template demo ./template-lab
```

Lint should pass. The rendered ConfigMap is named `demo-template-lab`, has labels for `template-lab` and `demo`, and contains the owner annotation. Its `environment` is `"development"`; `settings` contains `"logLevel=info"` and `"retries=3"`, and `upstreams` contains `"0:demo/catalog"` and `"1:demo/billing"`. These quotes are literal characters inside the two block-scalar values. Rendering is local and does not install anything.

Helm merges maps with defaults, so an override such as `settings: {}` alone does not remove default map entries. To test the empty-map branches, set the existing keys to `null`, which removes them during the merge. Create `empty-values.yaml` alongside the chart, not inside it:

```yaml filename="empty-values.yaml"
annotations:
  example.com/owner: null
settings:
  logLevel: null
  retries: null
upstreams: []
```

Run these checks; a failing assertion exits the subshell with a nonzero status:

```bash
(
  set -eu
  output=$(mktemp)
  trap 'rm -f "$output"' 0
  helm template demo ./template-lab > "$output"
  grep -Fq '"0:demo/catalog"' "$output"
  grep -Fq '"retries=3"' "$output"
  helm template demo ./template-lab -f empty-values.yaml > "$output"
  grep -Fq 'no settings' "$output"
  grep -Fq 'no upstreams' "$output"
  if grep -q '^[[:space:]]*annotations:' "$output"; then exit 1; fi
  if helm template demo ./template-lab --set-string environment= > "$output" 2>&1; then
    exit 1
  fi
  grep -Fq 'environment must be set' "$output"
  printf 'All render checks passed\n'
)
```

The last render must fail because the required value is empty. `helm template` checks rendering, not admission policies or behavior in a cluster; validate the chart against your target Kubernetes versions before deploying. The example name truncation is suitable for these short chart and release names, but can collide for long names with the same prefix.

## 🧪 Step 5: Clean Up

The commands above create no Kubernetes resources. When finished, remove the files only if this directory was created for the exercise:

```bash
rm -r template-lab empty-values.yaml
```

---

## 🏁 Conclusion

The chart uses a named helper for labels, `with` for optional annotations, and `range` for collection output while retaining access to the release context. For a real chart, define the accepted value types and application format explicitly, then test rendered resources against the target cluster.
