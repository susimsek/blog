---
title: 'Managing Environment Configuration with Helm'
publishedDate: '2026-11-20'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Layer and validate Helm values, compare rendered environments, and practice explicit upgrades and rollbacks without carrying unexpected overrides.'
thumbnail: '/images/helm-environment-configuration-management-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'helm'
    name: 'Helm'
    color: 'purple'
---

An environment file is not the whole configuration of a Helm release. Chart defaults, ordered values files, command-line overrides, and potentially previous release values all affect what reaches the cluster. This tutorial makes those layers visible and practices a repeatable upgrade and rollback. The small chart exists to demonstrate the workflow; it is not a production application.

## 🌟 Choose an Explicit Values Policy

Helm starts with the chart's `values.yaml`. Values files supplied with `-f` override it in order: the rightmost file wins for overlapping keys. `--set` and related flags override values files. Maps merge recursively; lists and scalar values are replaced, not appended. Setting a key to `null` can remove a default key during merging. See the [values guide](https://helm.sh/docs/chart_template_guide/values_files/) and [upgrade reference](https://helm.sh/docs/helm/helm_upgrade/).

Use a common file for shared choices and a separate file per environment. Check both into version control without secrets. During an upgrade, `--reset-values` explicitly starts from the new chart defaults before applying the supplied overrides; always provide the complete intended file list. By contrast, `--reuse-values` merges previous release values with new overrides, which can preserve obsolete settings. Avoid depending on implicit upgrade behavior.

## 📋 Prerequisites

- Helm CLI, verified with `helm version`. Local rendering and linting do not require a cluster.
- A shell and `diff`. For the optional release exercise, install `kubectl` and use a disposable Kubernetes cluster with permission to create a namespace and Deployments. The cluster must be able to pull `nginx:1.27.5`.
- Run the commands from an empty working directory. The example has no chart dependencies or application source code; NGINX is the container image.

## 🛠️ Step 1: Create the Example Inputs

Create the directories and remain in their parent directory throughout the tutorial:

```bash
mkdir -p env-demo/templates environments
```

Create `env-demo/Chart.yaml`:

```yaml filename="Chart.yaml"
apiVersion: v2
name: env-demo
description: A values layering demonstration
type: application
version: 0.1.0
```

Create `env-demo/values.yaml` with the baseline. The environment variables are observable configuration for this exercise; the standard NGINX image does not change its behavior based on them.

```yaml filename="values.yaml"
replicas: 1
image: nginx:1.27.5
app:
  environment: local
  logLevel: info
```

Create `env-demo/templates/deployment.yaml`. Stable selectors use the release name, and changes to environment values update the Pod template on upgrade.

```yaml filename="deployment.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ .Release.Name }}-web
spec:
  replicas: {{ .Values.replicas }}
  selector:
    matchLabels:
      app: {{ .Release.Name }}-web
  template:
    metadata:
      labels:
        app: {{ .Release.Name }}-web
    spec:
      containers:
        - name: web
          image: {{ .Values.image | quote }}
          ports:
            - containerPort: 80
          env:
            - name: APP_ENV
              value: {{ .Values.app.environment | quote }}
            - name: LOG_LEVEL
              value: {{ .Values.app.logLevel | quote }}
```

Add shared configuration in `environments/common.yaml` and environment-specific overrides in the next two files:

```yaml filename="common.yaml"
app:
  logLevel: warn
```

```yaml filename="dev.yaml"
replicas: 1
app:
  environment: dev
  logLevel: debug
```

```yaml filename="prod.yaml"
replicas: 3
app:
  environment: prod
```

With `common.yaml` followed by `prod.yaml`, production inherits `warn`. Development overrides it with `debug`. The image and other unspecified keys still come from the chart defaults.

## 🛠️ Step 2: Validate the Merged Values

Create `env-demo/values.schema.json`. The schema validates the merged result, not each overlay in isolation. It rejects unknown fields as well as invalid types and choices.

```json filename="values.schema.json"
{
  "$schema": "https://json-schema.org/draft-07/schema#",
  "type": "object",
  "additionalProperties": false,
  "required": ["replicas", "image", "app"],
  "properties": {
    "replicas": { "type": "integer", "minimum": 1 },
    "image": { "type": "string", "minLength": 1 },
    "app": {
      "type": "object",
      "additionalProperties": false,
      "required": ["environment", "logLevel"],
      "properties": {
        "environment": { "type": "string", "enum": ["local", "dev", "prod"] },
        "logLevel": { "type": "string", "enum": ["debug", "info", "warn", "error"] }
      }
    }
  }
}
```

Lint both combinations and confirm that an invalid override fails:

```bash
helm lint --strict ./env-demo -f environments/common.yaml -f environments/dev.yaml
helm lint --strict ./env-demo -f environments/common.yaml -f environments/prod.yaml
helm template demo ./env-demo -f environments/common.yaml -f environments/prod.yaml --set replicas=0
```

The last command should exit nonzero with a schema error. Validation is also performed by install and upgrade; see [Helm chart schemas](https://helm.sh/docs/topics/charts/#schema-files). It checks the values contract, not whether an image exists or a cluster has enough capacity.

## 🧪 Step 3: Compare Rendered Environments

Render both configurations to local files, then inspect their differences:

```bash
helm template demo ./env-demo -f environments/common.yaml -f environments/dev.yaml > /tmp/env-demo-dev.yaml
helm template demo ./env-demo -f environments/common.yaml -f environments/prod.yaml > /tmp/env-demo-prod.yaml
diff -u /tmp/env-demo-dev.yaml /tmp/env-demo-prod.yaml || true
```

Expect differences in replicas (`1` versus `3`), `APP_ENV` (`dev` versus `prod`), and `LOG_LEVEL` (`debug` versus `warn`). `diff` returns a nonzero status when files differ; `|| true` keeps this inspection command from stopping a shell script. Local rendering does not check live cluster state, admission policies, or whether an upgrade will succeed. In CI, render each environment and review the output against the currently deployed revision separately.

## ▶️ Step 4: Inspect, Upgrade, and Roll Back a Release

:::warning
Use only a disposable cluster. Check the context before creating the dedicated namespace. Do not use an existing namespace named `helm-env-demo` because the cleanup deletes it.
:::

```bash
kubectl config current-context
kubectl create namespace helm-env-demo
helm install demo ./env-demo -n helm-env-demo -f environments/common.yaml -f environments/dev.yaml --wait --timeout 5m
helm history demo -n helm-env-demo
helm get values demo -n helm-env-demo
helm get values demo -n helm-env-demo --all
```

`helm get values` shows user-supplied release values; `--all` shows computed values including defaults. These commands inspect the stored release, not arbitrary changes made directly to live objects. For the initial install, the computed values should include `replicas: 1`, `environment: dev`, and `logLevel: debug`. Confirm the actual workload separately:

```bash
kubectl rollout status deployment/demo-web -n helm-env-demo
kubectl get deployment demo-web -n helm-env-demo -o yaml
```

Now simulate an approved configuration change while retaining the dev environment. `--set` is intentionally temporary and has the highest precedence:

```bash
helm upgrade demo ./env-demo -n helm-env-demo --reset-values -f environments/common.yaml -f environments/dev.yaml --set app.logLevel=info --wait --timeout 5m
helm get values demo -n helm-env-demo --all
helm history demo -n helm-env-demo
```

The computed log level is now `info`. To remove that one-off override, deploy the complete intended files again with an explicit reset:

```bash
helm upgrade demo ./env-demo -n helm-env-demo --reset-values -f environments/common.yaml -f environments/dev.yaml --wait --timeout 5m
helm get values demo -n helm-env-demo --all
helm history demo -n helm-env-demo
```

The log level returns to `debug`. Find the revision from the preceding history whose computed values had `info` (revision 2 in a fresh successful run), inspect it, then roll back to it:

```bash
helm get values demo -n helm-env-demo --revision 2 --all
helm rollback demo 2 -n helm-env-demo --wait --timeout 5m
helm history demo -n helm-env-demo
helm get values demo -n helm-env-demo --all
kubectl rollout status deployment/demo-web -n helm-env-demo
```

Rollback creates another release revision using the selected historical release; it does not reverse external side effects or database migrations. Verify the actual revision number before using it in a non-fresh release. See the official [get values](https://helm.sh/docs/helm/helm_get_values/), [history](https://helm.sh/docs/helm/helm_history/), and [rollback](https://helm.sh/docs/helm/helm_rollback/) references.

## 🛠️ Step 5: Clean Up and Protect Configuration

Remove the demo release and its dedicated namespace, then remove the locally rendered manifests:

```bash
helm uninstall demo -n helm-env-demo
kubectl delete namespace helm-env-demo
rm -f /tmp/env-demo-dev.yaml /tmp/env-demo-prod.yaml
```

Skip the first two commands if you did not install the release. Delete the local `env-demo` and `environments` directories when no longer needed.

Do not put passwords, tokens, or private keys in values files, `--set` arguments, rendered manifests, or CI logs. Helm release storage and `helm get values` can expose supplied values to authorized readers; Kubernetes Secrets also need appropriate encryption at rest and restrictive RBAC. Use an approved external secret manager and a cluster-side integration, pass only secret references in chart configuration, and review who can read releases and workloads. This demo's image tag is convenient for practice, not immutable: use a reviewed digest and appropriate resource limits, health checks, and security controls for a real workload.

---

## 🏁 Conclusion

You built a small values contract, compared two rendered environments, and observed how explicit reset and rollback affect release values. Keep the ordered file list alongside the deployment procedure, review changes before applying them, and test rollback against the application's actual data and external dependencies.
