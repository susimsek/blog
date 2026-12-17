---
title: 'Managing the Helm Release Lifecycle'
publishedDate: '2026-07-17'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Install a Helm release, upgrade it with readiness checks, inspect revision history, and roll back a failed change while understanding rollback limits.'
thumbnail: '/images/helm-release-lifecycle-upgrade-rollback-thumbnail.webp'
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

A Helm release is an installed instance of a chart, with its own configuration and revision history in a namespace. That history gives operators a practical way to inspect changes and restore an earlier chart revision, but it is not a transaction that can reverse every effect of an application deployment. This walkthrough creates a small release, upgrades it, checks what Helm recorded, and rolls it back.

## 🌟 How Release Revisions Work

Helm records a revision when a release is installed, upgraded, or rolled back. An upgrade produces a new revision; rollback also creates a new revision that applies the selected older release configuration. It does not erase the newer revision from history.

For a fresh lab with each command succeeding, the sequence is:

```mermaid
flowchart LR
  accTitle: Helm release revisions
  accDescr: An initial install creates revision one, an upgrade creates revision two, and a rollback to revision one creates revision three.
  A["Revision 1: Install"] --> B["Revision 2: Upgrade"]
  B --> C["Revision 3: Rollback to revision 1"]
```

A release is addressed by its name and namespace. This tutorial uses the dedicated `helm-lifecycle-lab` namespace and the release name `web`, so the commands do not depend on the current namespace in your kubeconfig. Choose a fresh namespace for the lab to make the initial revision predictable.

## 📋 Prerequisites

- Helm 3 or later installed as `helm` and available in `PATH`.
- `kubectl` configured for a test Kubernetes cluster where you can create a namespace and workloads.
- Permission to create Deployments, Services, and related chart resources in that namespace.
- Network access from the cluster to pull the public `nginx` image. Replace the example image with an approved, immutable image reference in production.

## 🛠️ Step 1: Create and Check a Starter Chart

Create a chart from Helm's starter template, then lint it before installing anything:

```bash
helm create lifecycle-demo
helm lint ./lifecycle-demo
```

`helm create` produces a chart with a Deployment, Service, default values, and helper templates. `helm lint` should finish with a successful chart check. The generated example has more resources than this lab needs, but it provides a concrete chart to install without hand-writing Kubernetes manifests. Review the generated templates and values before adapting a starter chart for an application.

## ▶️ Step 2: Install the First Release

Use `helm upgrade --install` for a command that installs when `web` is absent and upgrades it when that release already exists. `--create-namespace` creates the namespace if needed, and `--wait` asks Helm to wait for Kubernetes resources to become ready:

```bash
helm upgrade --install web ./lifecycle-demo \
  --namespace helm-lifecycle-lab \
  --create-namespace \
  --set image.tag=1.27.5-alpine \
  --wait \
  --timeout 5m
```

The command should complete successfully after the chart resources are ready. Confirm the release and its namespace:

```bash
helm status web --namespace helm-lifecycle-lab
kubectl get deployments,pods,services --namespace helm-lifecycle-lab
```

Helm status should show `deployed`; Kubernetes should show a Deployment with its desired replica available and a Ready pod. If `--wait` reaches the timeout, Helm reports failure, but that does not prove every created resource has been removed. Inspect the release with `helm status` and the workload with `kubectl describe` before deciding what to do next. The timeout bounds Helm's wait; select one appropriate for the workload's startup time.

The [Helm upgrade reference](https://helm.sh/docs/helm/helm_upgrade/) documents the `--install`, `--create-namespace`, `--wait`, and `--timeout` options. In automation, keep the namespace explicit and review any values passed on the command line.

## 🛠️ Step 3: Apply a Change as a New Revision

Change the replica count to create a visible release update. Run the same chart and image configuration, adding `--set replicaCount=2`:

```bash
helm upgrade --install web ./lifecycle-demo \
  --namespace helm-lifecycle-lab \
  --set image.tag=1.27.5-alpine \
  --set replicaCount=2 \
  --wait \
  --timeout 5m
```

Helm should report a successful upgrade. Check the current release and Kubernetes' observed replica count:

```bash
helm status web --namespace helm-lifecycle-lab
kubectl get deployments --namespace helm-lifecycle-lab
```

The Deployment should now report two desired replicas and, after the rollout completes, two available replicas. `helm upgrade --install` makes repeated deployment commands convenient, but it does not replace reviewing the diff or rendered manifests. Use `helm template` for local rendering, and review the changes in CI or your deployment process before applying them to a production cluster.

## 🧪 Step 4: Inspect the Release History

List the revisions Helm has retained for this release:

```bash
helm history web --namespace helm-lifecycle-lab
```

For a fresh lab, the output should include revision `1` for the initial installation and a later revision for the replica-count upgrade. The status column identifies which revision is currently deployed and which revisions have been superseded. History is scoped to both release name and namespace; running the command against a different namespace can return a not-found error even if a release with the same name exists elsewhere.

Use `helm status` for the current release state and `helm history` to choose a rollback target. Do not assume the desired revision number in a long-lived environment: inspect the history, then select the revision that contains the configuration you intend to restore. See the official [`helm history` reference](https://helm.sh/docs/helm/helm_history/).

## 🧪 Step 5: Roll Back and Verify the Result

In this fresh lab, revision `1` is the initial release. Roll back to it, then inspect the history and workload:

```bash
helm rollback web 1 --namespace helm-lifecycle-lab --wait --timeout 5m
helm history web --namespace helm-lifecycle-lab
helm status web --namespace helm-lifecycle-lab
kubectl get deployments --namespace helm-lifecycle-lab
```

The rollback should complete after the restored resources are ready. The Deployment should return to one desired replica. History should now contain a new revision whose description indicates it was rolled back to revision `1`; Helm records the rollback as a change rather than deleting the revisions created before it. In a real release, replace `1` with the revision you selected from `helm history`. The [`helm rollback` reference](https://helm.sh/docs/helm/helm_rollback/) describes the command and its revision argument.

:::warning
Rollback restores a prior Helm release configuration by applying the resources represented by that revision. It cannot rewind a database migration, undo an email or payment already sent, reverse external infrastructure changes outside the release, or guarantee compatibility with data written by the newer application. Design migrations to remain compatible across the rollback window, and use application-level recovery for effects Helm does not own.
:::

## ▶️ Step 6: Remove Only the Lab Release

When finished, uninstall the named release from the namespace used by this tutorial:

```bash
helm uninstall web --namespace helm-lifecycle-lab
helm list --namespace helm-lifecycle-lab --all
```

The release should no longer appear in the list. This removes the chart-managed resources for `web`; it does not delete the namespace. Keeping cleanup scoped to the known release avoids removing unrelated workloads that may share a cluster. If you use a namespace that was not created solely for this lab, do not delete it as a shortcut.

---

## 🏁 Conclusion

Use explicit release names and namespaces, wait for readiness, and inspect history before choosing a rollback target. A rollback creates another revision and restores chart-managed configuration, but application data and external side effects need their own recovery plan. Before using this workflow in production, test rollback with the actual chart, migrations, readiness probes, and deployment permissions.
