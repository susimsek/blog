---
title: 'Kubernetes GitOps with Argo CD'
publishedDate: '2026-08-21'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-04'
summary: 'Build a Git-backed Kubernetes deployment with Argo CD, compare manual and automated sync, test pruning and self-healing, and keep secret values out of Git.'
thumbnail: '/images/kubernetes-gitops-argocd-thumbnail.webp'
readingTime: '12 min read'
topics:
  - id: kubernetes
    name: Kubernetes
    color: blue
  - id: argocd
    name: Argo CD
    color: orange
  - id: gitops
    name: GitOps
    color: purple
---

Kubernetes manifests describe the desired state, but a reliable delivery workflow also needs to keep that state tied to a reviewed source of truth. Argo CD watches a Git repository, compares its manifests with the cluster, and reports or reconciles differences. This tutorial deploys a small web service, exercises both manual and automated sync, and shows how to recover without treating the cluster as the source of truth.

## 🌟 What You Will Build

The repository will contain a Deployment and Service under one application directory, plus an Argo CD `Application` that points to that directory. You will start with automated sync, switch to manual sync for a change, then re-enable automation with pruning and self-healing. The examples use a public NGINX image and contain no credentials.

The key distinction is between two statuses: `Synced` means the live resources match the rendered Git state, while `Healthy` describes the health Argo CD derives from those resources. A workload can be synced but unhealthy, or healthy while still out of sync. Neither status alone proves that every user request or business transaction succeeds. See the official [Argo CD health model](https://argo-cd.readthedocs.io/en/stable/operator-manual/health/).

## 📋 Prerequisites

- A reachable Kubernetes cluster and `kubectl` configured for the intended context.
- Argo CD already installed in the cluster, with API access and an authenticated CLI session (`argocd login`). See the official [installation guide](https://argo-cd.readthedocs.io/en/stable/getting_started/).
- A Git repository that Argo CD can read. The example uses a public HTTPS repository; private repository credentials must be configured in Argo CD, not committed with the application.
- Permission to create a namespace, Deployment, and Service in the target cluster.
- Git and network access from the cluster nodes to pull the NGINX image.

Confirm the current context before applying resources:

```bash
kubectl config current-context
kubectl get nodes
kubectl get namespace argocd
argocd version --client
```

The context must identify the intended cluster, its nodes should be `Ready`, and the `argocd` namespace should exist. Do not continue against a production context unless that is the explicit target.

## 🛠️ Step 1: Prepare the Git Repository

Keep each application's source manifests together. Argo CD will render the directory named in the `Application` resource; it does not require a particular repository layout.

```text
repository-root/
├── apps/
│   └── gitops-demo/
│       ├── deployment.yaml
│       └── service.yaml
└── argocd/
    └── applications/
        └── gitops-demo-application.yaml
```

The example uses a dedicated directory for workload resources and stores the bootstrap `Application` manifest separately. In a larger setup, a platform-owned root application or another bootstrap process can manage application definitions. Avoid pointing the `Application` at a parent directory that accidentally includes unrelated environments or credentials.

## 🛠️ Step 2: Define the Workload

Create a two-replica NGINX Deployment and an internal ClusterIP Service. The readiness probe keeps a Pod out of the Service endpoints until its HTTP endpoint responds; resource requests help the scheduler place the Pods. Kubernetes documents these behaviors in its [Deployment](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/), [Service](https://kubernetes.io/docs/concepts/services-networking/service/), and [probe](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/) guides.

Save this as `deployment.yaml` in `apps/gitops-demo`:

```yaml filename="deployment.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: gitops-demo
  namespace: gitops-demo
  labels:
    app.kubernetes.io/name: gitops-demo
spec:
  replicas: 2
  selector:
    matchLabels:
      app.kubernetes.io/name: gitops-demo
  template:
    metadata:
      labels:
        app.kubernetes.io/name: gitops-demo
    spec:
      containers:
        - name: web
          image: nginx:1.27.5-alpine
          ports:
            - name: http
              containerPort: 80
              protocol: TCP
          resources:
            requests:
              cpu: 50m
              memory: 64Mi
            limits:
              cpu: 250m
              memory: 128Mi
          readinessProbe:
            httpGet:
              path: /
              port: http
            periodSeconds: 5
            timeoutSeconds: 2
            failureThreshold: 3
```

Save this as `service.yaml` in the same directory:

```yaml filename="service.yaml"
apiVersion: v1
kind: Service
metadata:
  name: gitops-demo
  namespace: gitops-demo
  labels:
    app.kubernetes.io/name: gitops-demo
spec:
  type: ClusterIP
  selector:
    app.kubernetes.io/name: gitops-demo
  ports:
    - name: http
      port: 80
      targetPort: http
      protocol: TCP
```

The Service selector must match the Pod template labels exactly. For production, review the image provenance and pin the image by digest; a version tag is easier to read in a tutorial but is not as strong an immutable deployment reference.

## 🛠️ Step 3: Point Argo CD at the Application

The Argo CD `Application` is a Kubernetes custom resource. It identifies a repository, a revision, a path to render, and the destination cluster and namespace. Replace the repository URL and branch with values that exist in your own Git repository. Keep `server` as the in-cluster API URL when deploying to the same cluster that runs Argo CD. See the [Application specification](https://argo-cd.readthedocs.io/en/stable/user-guide/application-specification/).

Save this as `gitops-demo-application.yaml` under `argocd/applications`:

```yaml filename="gitops-demo-application.yaml"
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: gitops-demo
  namespace: argocd
spec:
  project: default
  source:
    repoURL: https://github.com/ORG/REPOSITORY.git
    targetRevision: main
    path: apps/gitops-demo
  destination:
    server: https://kubernetes.default.svc
    namespace: gitops-demo
  syncPolicy:
    automated:
      enabled: true
      prune: true
      selfHeal: true
      allowEmpty: false
    syncOptions:
      - CreateNamespace=true
```

`CreateNamespace=true` lets Argo CD create the destination namespace if it is missing. The manifest opts into pruning and self-healing, but explicitly keeps the empty-application safety guard. The Argo CD [sync options reference](https://argo-cd.readthedocs.io/en/stable/user-guide/sync-options/) describes namespace creation and other sync behavior.

Commit and push the application directory and its `Application` manifest first. Then create the bootstrap resource:

```bash
git add apps/gitops-demo argocd/applications/gitops-demo-application.yaml
git commit -m "feat: add Argo CD GitOps demo"
git push origin main
kubectl apply -f argocd/applications/gitops-demo-application.yaml
```

The repository URL, branch, and path must resolve from the Argo CD repo server. If repository access fails, check the `Application` conditions and configure repository credentials in Argo CD through your approved secret-management process; do not add a token or private key to this repository.

## ▶️ Step 4: Inspect the First Reconciliation

Argo CD may need time to refresh the repository and reconcile the new resource. Check the Application status, then wait for both sync and health:

```bash
argocd app get gitops-demo
argocd app wait gitops-demo --sync --health --timeout 180
kubectl get deployment,service -n gitops-demo
kubectl get pods -n gitops-demo -o wide
```

Expected result: the Application reports `Synced` and `Healthy`; the Deployment reaches `2/2` ready replicas; the Service exists in `gitops-demo`. If the Application is `OutOfSync`, inspect `argocd app diff gitops-demo`. If it is `Degraded` or the wait times out, inspect `kubectl describe deployment gitops-demo -n gitops-demo` and the Pod events before changing the manifests.

Test the HTTP endpoint without exposing the Service publicly. In one terminal, start port-forwarding; in another, send a request:

```bash
kubectl port-forward -n gitops-demo service/gitops-demo 8080:80
```

```bash
curl --fail --silent --show-error http://127.0.0.1:8080/
```

The request should return HTTP 200 and the NGINX welcome page. Stop port-forwarding with `Ctrl+C` when the check is complete. For a production service, use an ingress or Gateway configured for that environment rather than exposing this tutorial Service directly.

## 🧪 Step 5: Compare Manual and Automated Sync

Automated sync is useful when a successful Git change should deploy without a separate pipeline credential that calls the Argo CD API. With automated sync enabled, the CI job can validate and push manifests while Argo CD performs the deployment from inside the cluster. Automated sync runs when the Application is `OutOfSync`; it is not a general-purpose retry loop for every failed operation. Review the official [automated sync semantics](https://argo-cd.readthedocs.io/en/stable/user-guide/auto_sync/).

For a manual-sync workflow, remove the `automated` block from `syncPolicy`, commit and push the tracked manifest, then apply it to update the live `Application`. This bootstrap resource is outside the workload path, so the demo Application does not reconcile its own sync policy. If a separate root Application manages this manifest, sync that root instead. Keep `CreateNamespace=true` if Argo CD should still create the namespace:

```bash
git add argocd/applications/gitops-demo-application.yaml
git commit -m "chore: switch GitOps demo to manual sync"
git push origin main
kubectl apply -f argocd/applications/gitops-demo-application.yaml
```

Now change `replicas` from `2` to `3` in `apps/gitops-demo/deployment.yaml`, commit and push the change, then inspect the difference before applying it:

```bash
git add apps/gitops-demo/deployment.yaml
git commit -m "feat: scale GitOps demo to three replicas"
git push origin main
argocd app diff gitops-demo --hard-refresh
```

The diff should show the replica change and exits with status `1` when differences are found. After reviewing it, run:

```bash
argocd app sync gitops-demo
argocd app wait gitops-demo --sync --health --timeout 180
```

Expected result: the diff shows the pending Git changes, `app sync` applies them, and the wait completes with the Application synced and healthy. Manual sync is appropriate when an operator must approve a release; it does not remove the need to review what the diff will change.

To try automated sync again, restore the `automated` settings in the tracked manifest, commit and push it, then apply the manifest so the live `Application` enables automation. Update the `replicas` value from `3` to `4` in `deployment.yaml`, commit, and push. After Argo CD refreshes the source, the live Deployment should converge to four replicas without running `argocd app sync`:

```bash
git add argocd/applications/gitops-demo-application.yaml
git commit -m "chore: enable automated sync for GitOps demo"
git push origin main
kubectl apply -f argocd/applications/gitops-demo-application.yaml
git add apps/gitops-demo/deployment.yaml
git commit -m "feat: scale GitOps demo to four replicas"
git push origin main
argocd app get gitops-demo --hard-refresh
argocd app wait gitops-demo --sync --health --timeout 180
kubectl get deployment gitops-demo -n gitops-demo
```

The `READY` column should become `4/4`. Repository refresh and reconciliation are periodic, so do not treat a short delay after `git push` as a failed deployment; inspect the Application conditions and configured refresh behavior.

## 🧪 Step 6: Verify Pruning, Self-Healing, and Health

Pruning and self-healing solve different problems. With `prune: true`, a resource removed from the rendered Git source can be deleted from the cluster during automated sync. With `selfHeal: true`, a live change that diverges from Git can trigger reconciliation back to the declared state. These controls make Git authoritative, so review deletion diffs and restrict who can change the tracked branch.

Test self-healing in a non-production cluster by changing the replica count directly:

```bash
kubectl scale deployment/gitops-demo -n gitops-demo --replicas=1
kubectl get deployment gitops-demo -n gitops-demo
argocd app get gitops-demo
```

The Deployment may briefly show one replica, then Argo CD should restore the Git-declared count of four. `Synced` describes comparison with Git, while `Healthy` is a health assessment; an application can be `Synced` while its Pods are not ready. For a pruning exercise, use a separate disposable Application that tracks a disposable branch, remove `service.yaml` from that branch, push it, and confirm the Service is pruned. The example above tracks `main`, so a change only on another branch has no effect on it. Restore the file immediately afterward. Never run this destructive check against shared or production resources.

`allowEmpty: false` is a guard against automated pruning when the rendered application unexpectedly contains no resources. It does not protect an individual resource intentionally removed from a non-empty application. For stateful resources, assess deletion behavior and backups separately before enabling prune.

## 🛠️ Step 7: Roll Back Through the Source of Truth

With automated sync enabled, Argo CD does not allow its application rollback action. The GitOps recovery path is to revert the bad commit, push the revert, and let Argo CD reconcile that reviewed state:

```bash
BAD_COMMIT_SHA=REPLACE_WITH_BAD_COMMIT_SHA
git revert "$BAD_COMMIT_SHA"
git push origin main
argocd app wait gitops-demo --sync --health --timeout 180
```

Set `BAD_COMMIT_SHA` to the commit that introduced the bad desired state. Expected result: Git contains a new revert commit, Argo CD syncs that revision, and the Application returns to the previous declared configuration. This keeps Git and the cluster aligned and leaves an auditable recovery record.

For a manually synced Application with automated sync disabled, Argo CD can roll back to a retained history entry:

```bash
argocd app history gitops-demo
HISTORY_ID=REPLACE_WITH_HISTORY_ID
argocd app rollback gitops-demo "$HISTORY_ID"
```

Set `HISTORY_ID` to the desired ID from the history output. This changes the deployed revision, not the Git branch. If the branch still declares the newer version, a later sync can apply it again. Follow an emergency rollback by reverting or correcting Git so the declared state matches the intended recovery. Argo CD documents the restrictions in its [rollback command reference](https://argo-cd.readthedocs.io/en/stable/user-guide/commands/argocd_app_rollback/).

## 🛠️ Step 8: Keep Secret Values Out of Git

Never commit plaintext credentials, private keys, tokens, or production `.env` files. A Kubernetes `Secret` manifest with base64-encoded `data` is not encryption; anyone who can read it can decode the value. Kubernetes also recommends restricting Secret access and configuring encryption at rest where appropriate; see its [Secret good practices](https://kubernetes.io/docs/concepts/security/secrets-good-practices/).

Argo CD strongly recommends populating secrets on the destination cluster so that Argo CD does not need to render or store their values. Use a system such as External Secrets Operator, Sealed Secrets, or the Secrets Store CSI Driver. Git may contain a reference to an external secret name or store, but the actual value must remain in the external provider and must not be rendered into a committed manifest. Follow Argo CD's [secret management guidance](https://argo-cd.readthedocs.io/en/stable/operator-manual/secret-management/).

If a credential is committed by mistake, revoke or rotate it immediately. Deleting the file in a later commit does not remove copies from history, clones, build logs, or caches. Also scope Argo CD projects and repository credentials narrowly: the `default` project above is suitable for a demonstration, not a multi-team production boundary.

---

## 🏁 Conclusion

This setup makes Git the reviewed desired state and uses Argo CD to expose sync status, resource health, pruning, and drift correction. For production, harden the workflow next by replacing `default` with a restricted `AppProject`, protecting the deployment branch with review checks, pinning images by digest, and keeping secrets in a destination-side secret manager.
