---
title: 'Run Database Migrations Before an Upgrade with Helm Hooks'
publishedDate: '2026-09-12'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Build a Helm Job that runs database migrations before install or upgrade, then configure ordering, retries, cleanup, and failure checks without assuming rollback can undo schema changes.'
thumbnail: '/images/helm-hooks-pre-upgrade-database-migrations-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: 'helm'
    name: 'Helm'
    color: 'purple'
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'database'
    name: 'Database'
    color: 'cyan'
---

A new application version can expect a database schema that the current version has not created yet. A Helm hook can run a Kubernetes Job at the right point in the release lifecycle, before the regular application resources change. This tutorial adds that Job to a chart and shows how to inspect failures without treating a database migration as reversible.

## 🌟 Run Schema Changes Before the Application Changes

Helm's `pre-upgrade` hook runs after Helm renders the new chart, but before it updates the release's regular resources. A migration Job can therefore use the new application image to prepare the database before the new Deployment starts. Helm waits for a hook Job to complete; if it fails, the release operation fails too. See the [Helm chart hooks guide](https://helm.sh/docs/topics/charts_hooks/).

:::warning
The hook is an orchestration point, not a database transaction manager. A Job may retry, a process may lose its connection after committing a change, and an operator may run the upgrade again. Design migrations to be safe to resume, and do not assume they execute exactly once. A Helm rollback can restore Kubernetes resources, but it cannot automatically reverse a schema change or data transformation.
:::

## 📋 Prerequisites

- Helm CLI and `kubectl` configured for a disposable or non-production Kubernetes namespace. Check them with `helm version` and `kubectl config current-context`; the commands should print the installed Helm version and the selected cluster context.
- An existing Helm chart with an application image and a Deployment.
- A migration command packaged in the application image, such as `./web-app migrate up`. Replace the example command below with the one your application actually supports.
- A Kubernetes Secret in the release namespace containing the database connection string under the key `url`. The migration Job needs permission to connect to the database and apply the required schema changes.
- Basic familiarity with Helm values, Kubernetes Jobs, and database schema changes.

## 🛠️ Step 1: Choose a Rollback-Safe Migration Strategy

Before adding a hook, decide how the old and new application versions will behave while the schema changes. Prefer an expand-and-contract rollout: first add backward-compatible fields or tables, deploy code that can work with both shapes, migrate data if needed, and remove old schema only in a later release after the old code is no longer running.

The example chart uses this layout:

```text
web-app/
  Chart.yaml
  values.yaml
  templates/
    deployment.yaml
    migration-job.yaml
```

`pre-upgrade` does not run on a first installation. The Job below uses both `pre-install` and `pre-upgrade` so a fresh environment can also initialize its schema. If another process owns initial database setup, remove `pre-install` and keep only `pre-upgrade`.

## 🛠️ Step 2: Keep Connection Details in a Kubernetes Secret

Add migration settings to `values.yaml`. The image tag is the version Helm will render for both the application and migration Job; do not place a password or full connection string in chart values.

```yaml filename="values.yaml"
image:
  repository: ghcr.io/example/web-app
  tag: '1.4.0'
migration:
  enabled: true
  backoffLimit: 3
  activeDeadlineSeconds: 300
database:
  existingSecret: web-app-database
```

Create or provision the Secret through your existing secret-management process. It must be named `web-app-database` in the same namespace as the Helm release and contain a `url` key. Kubernetes Secrets are not automatically safe just because they are base64-encoded; restrict access with RBAC and follow the [Kubernetes Secret guidance](https://kubernetes.io/docs/concepts/configuration/secret/).

## 🛠️ Step 3: Add the Migration Job Hook

Create `templates/migration-job.yaml`. The fixed Job name lets `before-hook-creation` remove the previous run before a new one starts. A negative hook weight places this Job ahead of hooks with a higher weight; weights are sorted from low to high. Set an explicit weight when ordering matters, especially if the chart has other hooks.

```gotemplate filename="migration-job.yaml"
{{- if .Values.migration.enabled }}
apiVersion: batch/v1
kind: Job
metadata:
  name: {{ printf "%s-migrate" .Release.Name | trunc 63 | trimSuffix "-" | quote }}
  labels:
    app.kubernetes.io/instance: {{ .Release.Name | quote }}
    app.kubernetes.io/component: migration
  annotations:
    "helm.sh/hook": "pre-install,pre-upgrade"
    "helm.sh/hook-weight": "-5"
    "helm.sh/hook-delete-policy": "before-hook-creation"
spec:
  backoffLimit: {{ .Values.migration.backoffLimit }}
  activeDeadlineSeconds: {{ .Values.migration.activeDeadlineSeconds }}
  template:
    metadata:
      labels:
        app.kubernetes.io/instance: {{ .Release.Name | quote }}
        app.kubernetes.io/component: migration
    spec:
      automountServiceAccountToken: false
      restartPolicy: Never
      containers:
        - name: migrate
          image: "{{ .Values.image.repository }}:{{ .Values.image.tag }}"
          imagePullPolicy: IfNotPresent
          command: ["/app/web-app"]
          args: ["migrate", "up"]
          env:
            - name: DATABASE_URL
              valueFrom:
                secretKeyRef:
                  name: {{ required "database.existingSecret is required" .Values.database.existingSecret | quote }}
                  key: url
          resources:
            requests:
              cpu: 50m
              memory: 64Mi
            limits:
              cpu: 500m
              memory: 256Mi
{{- end }}
```

The command and image are examples: use a migration binary that is present in your image and that exits with status `0` only after all required changes succeed. `backoffLimit` allows Kubernetes to retry failed Pods up to the configured limit, while `activeDeadlineSeconds` bounds the Job's total runtime. Retries can repeat work, so the migration tool and scripts must handle an already-applied change safely. Tune CPU and memory for the size of your schema operation.

The annotations have separate jobs:

- `pre-install,pre-upgrade` runs the Job for a new installation and before an upgrade. Use only `pre-upgrade` if initial schema setup is handled elsewhere.
- `helm.sh/hook-weight` orders this Job relative to other hooks. Lower weights run first; `-5` is an example, not a universal value.
- `before-hook-creation` removes the previous Job before creating its replacement. The successful Job remains available for inspection until the next install/upgrade runs this hook. Adding `hook-succeeded` would remove it immediately after success; adding `hook-failed` would remove failure evidence, so retain failed Jobs until you have checked their logs.

Helm does not manage hook resources like ordinary release resources, and `helm uninstall` will not necessarily remove them. The [hook deletion policy documentation](https://helm.sh/docs/topics/charts_hooks/#hook-deletion-policies) explains the cleanup options.

## 🧪 Step 4: Render and Check the Hook Before Applying It

Lint the chart, then render it with a representative release name. Rendering is local: it does not check whether the Secret exists in the cluster or whether the database accepts the connection.

```bash
helm lint --strict ./web-app
helm template blog ./web-app \
  --namespace blog \
  --set image.tag=1.4.1
```

`helm lint` should report that the chart passed. The rendered output should include a `batch/v1` Job with the `pre-install,pre-upgrade` annotation, weight `-5`, the expected image tag, and the configured retry/deadline values. It should not contain a literal database password. If the render is wrong, fix the chart before connecting it to a cluster.

Check that the Secret and key exist without printing their contents:

```bash
kubectl get secret web-app-database --namespace blog \
  -o jsonpath='{.data.url}' | grep -q . \
  && printf 'Database Secret key is present\n'
```

The command should print `Database Secret key is present`. A missing Secret or key should make it exit non-zero; do not decode or paste the connection string into logs while debugging.

## ▶️ Step 5: Install Once, Then Exercise a Real Upgrade

Run the install against a disposable namespace first. `--wait` checks readiness of ordinary chart resources, and `--timeout` also bounds individual operations such as hook Jobs. Helm itself waits for a Job hook to complete; `--wait-for-jobs` additionally waits for ordinary Jobs managed by the chart.

```bash
helm upgrade --install blog ./web-app \
  --namespace blog \
  --create-namespace \
  --set image.tag=1.4.0 \
  --wait \
  --wait-for-jobs \
  --timeout 8m
```

The first command should finish with the release deployed after the `pre-install` migration succeeds. To exercise the upgrade path, change the image tag and run:

```bash
helm upgrade blog ./web-app \
  --namespace blog \
  --set image.tag=1.4.1 \
  --wait \
  --wait-for-jobs \
  --timeout 8m
```

Helm should start the migration Job before updating the chart's regular resources. A successful Job lets the upgrade continue; a failed Job or timeout makes the Helm command fail before the normal upgrade proceeds. The [upgrade command reference](https://helm.sh/docs/helm/helm_upgrade/) describes the wait and timeout flags. Confirm the Job completed before treating the release as ready.

## 🧪 Step 6: Inspect Results, Retry Deliberately, and Clean Up

The Job label makes it easy to find the migration run. Inspect status and logs before retrying a failed upgrade:

```bash
kubectl get jobs --namespace blog \
  -l 'app.kubernetes.io/instance=blog,app.kubernetes.io/component=migration'
kubectl describe job blog-migrate --namespace blog
kubectl logs job/blog-migrate --namespace blog
helm history blog --namespace blog
```

After success, `kubectl get jobs` should show `1/1` completions. If it failed, `describe` shows Job conditions and Pod events, while `logs` shows the migration command's output. Check database connectivity, permissions, image command, and migration state before running the upgrade again. The next hook run deletes the previous fixed-name Job because of `before-hook-creation`, so collect diagnostics first.

For a failed migration, a retry is safe only when the migration can resume from the database's actual state. Do not add retries to compensate for non-idempotent SQL. Migration history tables and transactions help, but their guarantees depend on the migration tool and database; they do not turn Helm into an exactly-once executor.

If you need to revert the application, first verify that the old version supports the changed schema. `helm rollback` changes Helm-managed Kubernetes resources and may run rollback hooks; it does not reverse SQL or restore transformed data. Keep destructive cleanup for a later release after the rollback window has closed. Hook Jobs also survive `helm uninstall`, so remove them explicitly when the environment is retired:

```bash
kubectl delete jobs --namespace blog \
  -l 'app.kubernetes.io/instance=blog,app.kubernetes.io/component=migration' \
  --ignore-not-found
```

The command should report deletion or say that no matching Jobs were found. For production, use database backups and a tested recovery procedure in addition to Helm's release history; see the [`helm rollback` reference](https://helm.sh/docs/helm/helm_rollback/).

---

## 🏁 Conclusion

A Helm migration hook gives the release a clear gate: the new image prepares the database before the application resources advance, and a failed Job stops that upgrade. Reliable rollouts still depend on resumable migrations, schema compatibility, and deliberate cleanup. Before production, rehearse both a failed migration and an application rollback against a disposable database snapshot.
