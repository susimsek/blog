---
title: 'Helm Configuration: Values Precedence and Secret-Safe Deployments'
publishedDate: '2026-07-08'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Set clear Helm values precedence, validate chart configuration with JSON Schema, and keep credentials out of values files, command history, rendered manifests, and release access.'
thumbnail: '/images/helm-secrets-configuration-values-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'helm'
    name: 'Helm'
    color: 'purple'
  - id: 'security'
    name: 'Security'
    color: 'yellow'
---

Helm configuration becomes hard to reason about when defaults, environment files, and command-line overrides all contribute values. A chart can also make a deployment less secure if credentials are treated like ordinary configuration. This tutorial builds a small chart, proves its precedence rules, validates its contract, and keeps the example free of secrets.

## 🌟 What Values Validation Solves

Helm starts with a chart's `values.yaml`, then merges user-supplied overrides. When multiple `-f` files define the same key, the rightmost file wins; command-line `--set` values take precedence over those files. A chart's `values.schema.json` can reject invalid configuration during operations such as `helm lint`, `helm template`, `helm install`, and `helm upgrade`.

Schema validation checks shape and allowed values, not confidentiality. Helm release records can contain submitted values and rendered manifests, so credentials should enter through a dedicated secret-management path rather than chart values. The examples below use only non-sensitive settings.

## 📋 Prerequisites

- Helm CLI installed; verify it with `helm version`.
- A shell, text editor, and permission to create files in a working directory.
- No Kubernetes cluster is required: `helm lint` and `helm template` validate and render locally.
- Familiarity with YAML and basic Kubernetes resources.

## 🛠️ Step 1: Create a Small Configuration Chart

Create a minimal chart whose settings are ordinary application configuration. The output will be a ConfigMap, not a Secret.

```bash
mkdir -p safe-config/templates
```

Create `safe-config/Chart.yaml`:

```yaml filename="Chart.yaml"
apiVersion: v2
name: safe-config
description: A small chart for validating non-sensitive application settings
type: application
version: 0.1.0
appVersion: '1.0.0'
```

Create `safe-config/values.yaml` with the chart defaults:

```yaml filename="values.yaml"
app:
  environment: development
  logLevel: info

service:
  port: 8080
```

Create `safe-config/templates/configmap.yaml` to render those values:

```yaml filename="configmap.yaml"
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ .Release.Name }}-config
data:
  APP_ENV: {{ .Values.app.environment | quote }}
  LOG_LEVEL: {{ .Values.app.logLevel | quote }}
  SERVICE_PORT: {{ .Values.service.port | quote }}
```

These keys are public configuration, such as an environment label, a logging level, and a port. Do not add passwords, tokens, private keys, or connection strings containing credentials to this file.

## 🛠️ Step 2: Define a Typed Values Contract

Add `safe-config/values.schema.json`. It describes the supported keys, types, and range so a typo or unsupported value fails early.

```json filename="values.schema.json"
{
  "$schema": "https://json-schema.org/draft-07/schema#",
  "type": "object",
  "additionalProperties": false,
  "required": ["app", "service"],
  "properties": {
    "app": {
      "type": "object",
      "additionalProperties": false,
      "required": ["environment", "logLevel"],
      "properties": {
        "environment": {
          "type": "string",
          "enum": ["development", "staging", "production"]
        },
        "logLevel": {
          "type": "string",
          "enum": ["debug", "info", "warn", "error"]
        }
      }
    },
    "service": {
      "type": "object",
      "additionalProperties": false,
      "required": ["port"],
      "properties": {
        "port": {
          "type": "integer",
          "minimum": 1,
          "maximum": 65535
        }
      }
    }
  }
}
```

The schema intentionally rejects unknown keys. When the chart evolves, update the schema and defaults together so users get a clear validation error instead of a silently ignored setting. Helm documents this mechanism in [Chart structure and `values.schema.json`](https://helm.sh/docs/topics/charts/).

## 🛠️ Step 3: Add a Non-Secret Environment Overlay

Place `values-production.yaml` next to the chart directory. It changes the deployment environment and log level without duplicating the chart defaults.

```yaml filename="values-production.yaml"
app:
  environment: production
  logLevel: error
```

Values files are merged from left to right, so if two files set `app.logLevel`, the value in the later file wins. The chart's built-in `values.yaml` remains the baseline; `-f` files overlay it. This is useful for separating common chart defaults from reviewed, environment-specific configuration. See the [Helm values files guide](https://helm.sh/docs/chart_template_guide/values_files/) for the merge rules.

## 🧪 Step 4: Verify Precedence and Schema Validation

Lint the chart, then render the production overlay with a command-line override:

```bash
helm lint -f ./values-production.yaml --set app.logLevel=warn ./safe-config

helm template storefront ./safe-config \
  --namespace storefront \
  -f ./values-production.yaml \
  --set app.logLevel=warn
```

Both commands should complete successfully. In the rendered ConfigMap, expect `APP_ENV: "production"`, `LOG_LEVEL: "warn"`, and `SERVICE_PORT: "8080"`. The overlay replaces the default environment and log level; `--set` then replaces the overlay's `error` log level. The [Helm install documentation](https://helm.sh/docs/helm/helm_install/) describes file ordering and command-line overrides.

Now try an unsupported value. Create `values-invalid.yaml`:

```yaml filename="values-invalid.yaml"
app:
  environment: production
  logLevel: trace

service:
  port: 8080
```

Run the following command:

```bash
helm template storefront ./safe-config -f ./values-invalid.yaml
```

It should exit with an error identifying `app.logLevel` as outside the schema's allowed values. Fix the input to `warn` or another permitted value; do not bypass validation to make an invalid configuration render.

## 🛠️ Step 5: Keep Credentials Out of Helm Values

:::warning
Do not put credentials in `values.yaml`, environment overlays, `--set`, or `--set-file`. Command-line values may be captured in shell history, process inspection, terminal recordings, or CI logs. Values supplied to a release can also be retrievable from its release record, and credentials rendered into a manifest may appear in that stored manifest. `helm get values <release>` is an inspection command, not a secret-protection mechanism.
:::

Kubernetes Secret data is Base64-encoded, not encrypted by that encoding. Apply encryption at rest in the cluster, restrict Secret and Helm release access with least-privilege RBAC, and avoid printing secret-bearing manifests in CI. A chart's JSON Schema only validates inputs; it does not redact or encrypt them.

Instead, obtain credentials from a managed secret store or another approved secret-management system. A controller or deployment integration can materialize a Kubernetes Secret, while the chart receives only a non-sensitive reference such as an existing Secret name. Configure the application to read the value from the mounted Secret or an approved injection mechanism. Keep the secret value out of Git, rendered templates, command arguments, and logs.

## 🧪 Step 6: Review the Release Boundary

Before promoting a chart, render the exact values used by the deployment and review the output for accidental credentials:

```bash
helm lint ./safe-config -f ./values-production.yaml
helm template storefront ./safe-config \
  --namespace storefront \
  -f ./values-production.yaml > rendered.yaml
```

The result should contain only the intended ConfigMap and the three non-sensitive keys. `helm template` creates no cluster resources, but it does write the local `rendered.yaml` file; remove that file when finished. If you adapt it to install a release, inspect the rendered output first and remove the demo resources with `helm uninstall storefront --namespace storefront` when finished.

## 🛠️ Further Reading

- [Helm: Values files](https://helm.sh/docs/chart_template_guide/values_files/)
- [Helm: Chart structure and schema validation](https://helm.sh/docs/topics/charts/)
- [Helm: Install command and value precedence](https://helm.sh/docs/helm/helm_install/)
- [Kubernetes: Good practices for Secrets](https://kubernetes.io/docs/concepts/security/secrets-good-practices/)

---

---

## 🏁 Conclusion

Layered values make configuration predictable, while `values.schema.json` turns the chart's expectations into an executable contract. Keep credentials outside Helm inputs and rendered manifests, then restrict access to the secret store and release records as part of production hardening.
