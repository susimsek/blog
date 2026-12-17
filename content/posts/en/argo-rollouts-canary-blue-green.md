---
title: 'Progressive Kubernetes Releases with Argo Rollouts: Canary and Blue-Green'
publishedDate: '2026-09-28'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Install an Argo Rollouts canary and blue-green example, pause before promotion, inspect the preview, and understand when replica weights need traffic routing.'
thumbnail: '/images/argo-rollouts-canary-blue-green-thumbnail.webp'
readingTime: '9 min read'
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

A Deployment replaces Pods, but it does not by itself provide a review point before a new version receives production traffic. Argo Rollouts adds progressive strategies to Kubernetes. This guide walks through a manual canary and a blue-green release, with a clear pause where an operator can inspect or promote the candidate.

## 🌟 What You Will Build

The canary example increases the new ReplicaSet in stages and waits at a manual pause. Without a traffic router, `setWeight` controls the relative number of canary replicas; it is not an exact HTTP traffic percentage. The blue-green example keeps an active Service on the stable ReplicaSet and sends a preview Service to the candidate until you promote it.

Canary and blue-green are alternative strategies. Argo Rollouts is a separate controller and custom resource from Argo CD, although it can be managed by Argo CD as part of a GitOps workflow.

```mermaid
flowchart LR
  accTitle: Rollout strategies
  accDescr: Canary increases candidate replicas, pauses, then promotes or aborts. Active Service routes to the stable ReplicaSet and preview Service to the candidate; promotion switches active traffic.
  Canary[Canary update] --> Weight[Increase candidate replicas]
  Weight --> Pause[Manual pause]
  Pause --> Decision[Promote or abort]
  Active[Active Service] --> Stable[Stable ReplicaSet]
  Preview[Preview Service] --> Candidate[Candidate ReplicaSet]
  Active -.->|after promotion| Candidate
```

The `--watch` commands below keep displaying status. Once the expected healthy or paused state appears, press `Ctrl+C` to stop watching before continuing; this does not stop the Rollout.

## 📋 Prerequisites

- A disposable Kubernetes cluster with `kubectl` configured and permission to create Rollouts, Deployments, and Services.
- The Argo Rollouts controller and its CRD installed by following the [official installation guide](https://argo-rollouts.readthedocs.io/en/stable/installation/). Applying a `Rollout` manifest without the controller and CRD will fail.
- The `kubectl-argo-rollouts` plugin for watching, promoting, and aborting a rollout.
- Cluster capacity for the old and candidate replicas to overlap during an update.

Check that the custom resource definition is present and confirm the cluster context:

```bash
kubectl config current-context
kubectl get crd rollouts.argoproj.io
```

## 🛠️ Step 1: Deploy a Canary Rollout

This example starts with five replicas. It moves the candidate ReplicaSet to 20%, pauses for an operator, then advances to 50% and 100%. A normal Service selects the application Pods. With no traffic router configured, the replica ratio gives an approximate distribution as Pods are balanced; it does not guarantee a precise request percentage.

```yaml filename="rollout-canary.yaml" {23-30}
apiVersion: argoproj.io/v1alpha1
kind: Rollout
metadata:
  name: rollout-canary
spec:
  replicas: 5
  revisionHistoryLimit: 3
  selector:
    matchLabels:
      app: rollout-canary
  template:
    metadata:
      labels:
        app: rollout-canary
    spec:
      containers:
        - name: rollouts-demo
          image: argoproj/rollouts-demo:blue
          ports:
            - name: http
              containerPort: 8080
  strategy:
    canary:
      steps:
        - setWeight: 20
        - pause: {}
        - setWeight: 50
        - pause:
            duration: 30s
        - setWeight: 100
---
apiVersion: v1
kind: Service
metadata:
  name: rollout-canary
spec:
  selector:
    app: rollout-canary
  ports:
    - name: http
      port: 80
      targetPort: http
```

Apply the manifest and inspect the initial stable version:

```bash
kubectl apply -f rollout-canary.yaml
kubectl argo rollouts get rollout rollout-canary
```

Expected result: the Rollout reports five healthy replicas. Update the candidate by changing the image tag from `blue` to `green` in `rollout-canary.yaml`, then apply it again:

```bash
kubectl apply -f rollout-canary.yaml
kubectl argo rollouts get rollout rollout-canary --watch
```

The controller should create a new ReplicaSet and stop at the empty `pause` step after setting the canary replica weight. The tag change is the only change required to trigger this example's next revision.

## 🧪 Step 2: Review, Promote, or Abort the Canary

At the manual pause, check the candidate's status, events, and application-level signals before allowing more replicas to run the new version.

```bash
kubectl argo rollouts get rollout rollout-canary
kubectl describe rollout rollout-canary
kubectl get pods -l app=rollout-canary
```

Promote to continue through the remaining steps:

```bash
kubectl argo rollouts promote rollout-canary
kubectl argo rollouts get rollout rollout-canary --watch
```

Expected result: the rollout reaches 100% on the new ReplicaSet and reports healthy replicas. If the candidate is unhealthy, stop the rollout instead of promoting it:

```bash
kubectl argo rollouts abort rollout-canary
```

An abort stops progression and returns traffic/replica ownership toward the stable version according to the strategy. Confirm the resulting state and application behavior; do not treat a successful command response as proof that all user requests recovered.

## 🛠️ Step 3: Define an Explicit Blue-Green Preview

Blue-green uses two Services. The `activeService` represents production traffic; the `previewService` points to the candidate before promotion. Disabling auto-promotion keeps that preview available for manual verification.

```yaml filename="rollout-blue-green.yaml" {47-50}
apiVersion: v1
kind: Service
metadata:
  name: rollout-bluegreen-active
spec:
  selector:
    app: rollout-bluegreen
  ports:
    - name: http
      port: 80
      targetPort: http
---
apiVersion: v1
kind: Service
metadata:
  name: rollout-bluegreen-preview
spec:
  selector:
    app: rollout-bluegreen
  ports:
    - name: http
      port: 80
      targetPort: http
---
apiVersion: argoproj.io/v1alpha1
kind: Rollout
metadata:
  name: rollout-bluegreen
spec:
  replicas: 3
  revisionHistoryLimit: 3
  selector:
    matchLabels:
      app: rollout-bluegreen
  template:
    metadata:
      labels:
        app: rollout-bluegreen
    spec:
      containers:
        - name: rollouts-demo
          image: argoproj/rollouts-demo:blue
          ports:
            - name: http
              containerPort: 8080
  strategy:
    blueGreen:
      activeService: rollout-bluegreen-active
      previewService: rollout-bluegreen-preview
      autoPromotionEnabled: false
```

Apply the initial blue version and wait until the Rollout is healthy and the active Service points to it:

```bash
kubectl apply -f rollout-blue-green.yaml
kubectl argo rollouts get rollout rollout-bluegreen --watch
```

Then change the image from `blue` to `green` in `rollout-blue-green.yaml` and apply the file again:

```bash
kubectl apply -f rollout-blue-green.yaml
kubectl argo rollouts get rollout rollout-bluegreen --watch
```

Expected result: the preview Service is associated with the new ReplicaSet while the active Service remains on the stable one. For a local check, forward the preview Service in one terminal and request it from another:

```bash
kubectl port-forward service/rollout-bluegreen-preview 8080:80
```

```bash
curl --fail http://127.0.0.1:8080/
```

The sample page should respond from the candidate version. Keep production checks read-only until you have decided to promote.

## ▶️ Step 4: Promote and Verify the Blue-Green Release

After the preview passes its checks, promote it so the active Service switches to the new ReplicaSet.

```bash
kubectl argo rollouts promote rollout-bluegreen
kubectl argo rollouts get rollout rollout-bluegreen --watch
kubectl get endpoints rollout-bluegreen-active
```

Expected result: the Rollout becomes healthy and the active Service endpoints refer to ready candidate Pods. If the candidate fails checks, do not promote it; inspect the rollout and abort it:

```bash
kubectl argo rollouts abort rollout-bluegreen
```

The controller manages the Service selectors and ReplicaSets. Avoid manually changing the generated `rollouts-pod-template-hash` selector. Remove only the demo resources when finished:

```bash
kubectl delete -f rollout-blue-green.yaml
kubectl delete -f rollout-canary.yaml
```

---

## 🏁 Conclusion

Canary releases expose a candidate in stages, while blue-green keeps a separately addressable preview and switches the active Service at promotion. Replica weights are not precise traffic percentages unless an integrated traffic router shapes requests. For production, connect rollout analysis to service-level error and latency metrics, define explicit rollback ownership, and require an observable health gate before every promotion.
