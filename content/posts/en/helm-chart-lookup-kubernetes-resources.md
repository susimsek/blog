---
title: 'Reading Kubernetes Resources with Helm lookup'
publishedDate: '2026-11-28'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Read an existing ConfigMap with Helm lookup, compare local and cluster-aware rendering, and handle missing data and access errors.'
thumbnail: '/images/helm-chart-lookup-kubernetes-resources-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'helm'
    name: 'Helm'
    color: 'purple'
---

Sometimes a chart needs a value that already exists in a cluster. Helm's `lookup` can read that object while rendering, but the result depends on the cluster and the identity running Helm. This lab copies a non-secret ConfigMap value into a rendered manifest and makes the offline fallback visible.

## 🌟 How lookup Works

The signature is `lookup apiVersion kind namespace name`. A named lookup returns an object as a dictionary, or an empty result when it is not found. An empty name requests a list whose objects are in `items`; that requires `list` permission instead of the `get` used here. For a cluster-scoped kind, use an empty namespace. See the [Helm lookup reference](https://helm.sh/docs/chart_template_guide/functions_and_pipelines/#using-the-lookup-function).

This is a snapshot at render time, not a live reference or reconciliation mechanism. It cannot reliably read an object being created by the same render: Helm renders templates before applying them. A later change to the source ConfigMap does not automatically update an installed release.

## 📋 Prerequisites

- Helm `4.1.0` and `kubectl` compatible with the target Kubernetes cluster. The chart uses API version `v1` ConfigMaps and has no chart dependencies; the lab targets Kubernetes 1.34. Check versions with `helm version` and `kubectl version --client`.
- For the cluster-aware steps only, a disposable test cluster and a kubeconfig context you have explicitly checked. Never use a shared or production cluster for this lab. `kubectl config current-context` shows the selected context; verify the actual cluster separately before continuing.
- Permission to create and delete a fresh namespace and create its test ConfigMap. The Helm identity needs `get` on the named source ConfigMap; API discovery or server-side validation may require additional permissions. Ask an administrator for narrowly scoped access rather than granting cluster-admin.
- A shell and an empty working directory. No container image or network pull is needed for the chart.

The offline commands were checked with Helm 4.1.0. The live-cluster, RBAC, and cleanup paths require a disposable cluster and were not exercised for this article.

## 🛠️ Step 1: Create the Chart

Create `lookup-demo/templates/` and save the first two files as `lookup-demo/Chart.yaml` and `lookup-demo/values.yaml`:

```yaml filename="Chart.yaml"
apiVersion: v2
name: lookup-demo
description: Read a ConfigMap during rendering
type: application
version: 0.1.0
```

```yaml filename="values.yaml"
sourceName: source-settings
fallbackRegion: unknown
```

Save the following as `lookup-demo/templates/result.yaml`. The lookup uses the release namespace, and `default dict` protects access when `data` is absent or null.

```yaml filename="result.yaml" {1-6}
{{- $source := lookup "v1" "ConfigMap" .Release.Namespace .Values.sourceName -}}
{{- $region := .Values.fallbackRegion -}}
{{- if $source -}}
  {{- $data := default dict $source.data -}}
  {{- $region = default $region (get $data "region") -}}
{{- end }}
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ .Release.Name }}-result
data:
  region: {{ $region | quote }}
```

The source is only read; the output is a separate ConfigMap. An absent object, missing or null `data`, missing `region`, or an empty `region` produces `unknown`. Change `fallbackRegion` in `values.yaml` if that is not appropriate. A forbidden request or API failure is an error, not a missing object, and stops rendering.

## 🧪 Step 2: Render Without a Cluster

Run these commands from the directory containing `lookup-demo`:

```bash
helm lint ./lookup-demo
helm template demo ./lookup-demo --namespace helm-lookup-lab --dry-run=client
```

The rendered manifest contains:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: demo-result
data:
  region: 'unknown'
```

Client-side rendering does not query the cluster, so this fallback does not prove that the source is absent. `helm lint` and local output are useful checks, but cannot verify live lookup permissions or the real value. See [Helm's debugging guide](https://helm.sh/docs/chart_template_guide/debugging/).

## ▶️ Step 3: Compare a Cluster-Aware Dry Run

Only on your verified disposable cluster, create a new namespace. If it already exists, stop and choose another unused name, replacing `helm-lookup-lab` consistently below. These commands create real test resources; the Helm command only renders the chart.

```bash
kubectl create namespace helm-lookup-lab
kubectl -n helm-lookup-lab create configmap source-settings --from-literal=region=eu-west
kubectl auth can-i get configmaps/source-settings -n helm-lookup-lab
helm template demo ./lookup-demo --namespace helm-lookup-lab --dry-run=server
```

The authorization check should say `yes`. With access and a healthy API, the last command should render `region: "eu-west"` in `demo-result`. A `no` means the current identity lacks the named read; have an administrator grant it before retrying. The check alone does not guarantee API discovery or every other operation required by Helm will succeed.

Now remove the source and repeat the server dry run:

```bash
kubectl -n helm-lookup-lab delete configmap source-settings
helm template demo ./lookup-demo --namespace helm-lookup-lab --dry-run=server
```

The rendered region should return to `"unknown"`. Recreate the source without data to exercise the empty-data path as well:

```bash
kubectl -n helm-lookup-lab create configmap source-settings
helm template demo ./lookup-demo --namespace helm-lookup-lab --dry-run=server
```

The region should again be `"unknown"`, whether the API omits `data` or returns it as null. An unreachable API, incorrect context, invalid kind, or `Forbidden` response is not treated as a harmless absence: inspect the error and fix connectivity, API availability, or permissions. The [Kubernetes RBAC guide](https://kubernetes.io/docs/reference/access-authn-authz/rbac/) explains scoped grants. A `Role` can restrict `get` to `resourceNames: [source-settings]`; a list lookup instead needs `list` and can expose more objects.

## 🛠️ Step 4: Understand Security and Cleanup

`lookup` runs as the Helm client's Kubernetes identity, not as a future workload's service account. Avoid reading Secrets into templates: rendered manifests, command output, CI logs, and Helm release records can expose their contents. Do not grant Secret access merely for convenience. Cluster-dependent rendering also makes offline CI and repeated deployments less reproducible; prefer explicit values when live state is unnecessary.

Delete only the fresh namespace created for this lab, after confirming it contains no other resources. Namespace deletion removes everything in it:

```bash
kubectl delete namespace helm-lookup-lab
```

No Helm release was installed, so there is nothing to uninstall. Remove the local `lookup-demo` directory when it is no longer needed.

---

## 🏁 Conclusion

This chart reads a named ConfigMap during cluster-aware rendering and falls back when the object or value is missing. Local rendering always exercises the fallback, while permissions and API failures require separate investigation. Treat the lookup as a point-in-time input, and test it with the actual deployment identity before relying on it.
