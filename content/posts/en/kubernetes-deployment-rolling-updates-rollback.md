---
title: 'Managing Kubernetes Deployment Rollouts'
publishedDate: '2026-11-23'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-23'
summary: 'Configure a safe Kubernetes Deployment rollout, understand maxSurge and maxUnavailable, inspect revisions, pause or resume changes, and roll back a bad release.'
thumbnail: '/images/kubernetes-deployment-rolling-updates-rollback-thumbnail.webp'
topics:
  - id: kubernetes
    name: Kubernetes
    color: blue
  - id: containerization
    name: Containerization
    color: orange
---

A Deployment update changes the pod template, not the running Pods in place. Kubernetes creates a new ReplicaSet and replaces old Pods gradually, but the rollout settings determine how much temporary capacity and reduced availability the process can use. This tutorial builds a small Deployment, performs a controlled update, and rolls back an intentionally broken revision.

## 🌟 What You Will Learn

You will set explicit `maxSurge` and `maxUnavailable` values, watch a rollout complete, inspect its revision history, and use pause, resume, and undo safely. During a healthy rollout the controller keeps three Pods available while replacing the old Pods, with at most one extra non-terminating Pod; that policy is not a guarantee against node failures or application errors.

## 📋 Prerequisites

- A Kubernetes cluster and `kubectl` configured for it.
- Permission to create and update Deployments in the current namespace.
- Capacity for four Pods during an update: three desired replicas plus one surge Pod.
- Network access from cluster nodes to `registry-1.docker.io` to pull the public NGINX image.

Check the target before applying anything:

```bash
kubectl config current-context
kubectl get nodes
```

The context should point to a disposable or intended test cluster, and the nodes should be `Ready`.

## 🛠️ Step 1: Define a Deployment with a Safe Rollout Budget

This manifest requests three replicas and configures the controller to create at most one extra non-terminating Pod while not deliberately scaling below three available replicas during the rollout. The readiness probe makes a new NGINX Pod ready only after its HTTP endpoint responds successfully; a matching Service could then route traffic to it.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: rollout-demo
spec:
  replicas: 3
  revisionHistoryLimit: 5
  progressDeadlineSeconds: 300
  selector:
    matchLabels:
      app: rollout-demo
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
  template:
    metadata:
      labels:
        app: rollout-demo
    spec:
      containers:
        - name: web
          image: nginx:1.25.0
          ports:
            - name: http
              containerPort: 80
          readinessProbe:
            httpGet:
              path: /
              port: http
            periodSeconds: 5
            timeoutSeconds: 2
            failureThreshold: 3
```

Save it as `deployment.yaml`. With three desired replicas, `maxSurge: 1` allows one extra non-terminating Pod for the update, while `maxUnavailable: 0` tells the Deployment controller not to reduce the desired available count as part of that rollout. The cluster still needs spare capacity to schedule the extra Pod. A readiness probe helps gate traffic when a Service selects the Pods, but it cannot prove that the application works correctly for every request.

Pods being terminated can take time to exit, so the observed total number of Pods and resource use may temporarily exceed `replicas + maxSurge`. The surge limit is not a hard cap on all terminating Pods; see the Deployment documentation's [terminating Pods note](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#terminating-pods).

Both fields also accept percentages. Kubernetes rounds percentage `maxSurge` up and percentage `maxUnavailable` down. The default for each is 25%; the values cannot both be zero. The [Deployment documentation](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#rolling-update-deployment) describes these limits and their interaction.

## ▶️ Step 2: Apply the Workload and Check Its Initial State

Apply the manifest, wait for the controller to finish, and confirm all three replicas are available before changing the image.

```bash
kubectl apply -f deployment.yaml
kubectl rollout status deployment/rollout-demo --timeout=120s
kubectl get deployment rollout-demo
```

Expected result: `rollout status` reports that the Deployment successfully rolled out, and `READY` is `3/3`. If the wait times out, do not proceed with the update; the baseline must be healthy first.

## 🧪 Step 3: Inspect Revisions and Perform a Controlled Update

Rollout history records changes to the Pod template. Pause the Deployment before changing its image to demonstrate batching; while it is paused, the template can change but the controller does not advance the rollout until it is resumed.

```bash
kubectl rollout history deployment/rollout-demo
kubectl rollout history deployment/rollout-demo --revision=1

kubectl rollout pause deployment/rollout-demo
kubectl set image deployment/rollout-demo web=nginx:1.26.0
kubectl get deployment rollout-demo -o jsonpath='{.spec.paused}{"\n"}'
kubectl rollout resume deployment/rollout-demo
kubectl rollout status deployment/rollout-demo --timeout=120s
kubectl get deployment rollout-demo
kubectl rollout history deployment/rollout-demo
```

The paused-state check should print `true`. After resume, the status command should finish successfully and the Deployment should return to `3/3` ready replicas. The history should now include a revision whose Pod template uses `nginx:1.26.0`. Revision numbers are assigned by Kubernetes, so inspect the history instead of assuming a number in an existing cluster.

`kubectl rollout status` watches the latest revision by default. If another update can start concurrently, pass `--revision=N` to pin the watch to the revision you intend to verify. The official [rolling update task](https://kubernetes.io/docs/tasks/run-application/update-deployment-rolling/) documents status, pause, and resume. If you manage this workload from Git or a GitOps controller, update that source too; the imperative `kubectl set image` command alone can otherwise be overwritten by reconciliation.

## 🛠️ Step 4: Simulate a Bad Release and Roll It Back

The next image tag is intentionally invalid. With `maxUnavailable: 0`, the existing three ready Pods should remain while the new Pod cannot become ready. The bounded status wait is expected to time out; that failure is part of this rollback exercise.

```bash
kubectl set image deployment/rollout-demo web=nginx:0.0.0-does-not-exist
kubectl rollout status deployment/rollout-demo --timeout=60s
```

Expected result: the second command exits with a timeout rather than reporting a completed rollout. Check the history to identify the last known-good revision, then undo the most recent update:

```bash
kubectl rollout history deployment/rollout-demo
kubectl rollout undo deployment/rollout-demo
kubectl rollout status deployment/rollout-demo --timeout=120s
kubectl get deployment rollout-demo
kubectl get deployment rollout-demo -o jsonpath='{.spec.template.spec.containers[?(@.name=="web")].image}{"\n"}'
```

Expected result: the rollback completes, the Deployment returns to `3/3`, and the image is `nginx:1.26.0`, the template that was active before the invalid update. To select a particular retained revision instead, use `kubectl rollout undo deployment/rollout-demo --to-revision=N` with the number shown by history. The official [`kubectl rollout undo` reference](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_rollout/kubectl_rollout_undo/) documents that option.

A paused Deployment must be resumed before it can be rolled back. A Deployment rollback restores a previous Pod template; it does not reverse database migrations, external side effects, or data written by the newer application. Keep those changes backward-compatible or plan their recovery separately. Also, `revisionHistoryLimit` controls how many old ReplicaSets are retained, so an older revision may no longer be available to undo.

When finished, delete the example Deployment from the test namespace with `kubectl delete -f deployment.yaml`.

---

## 🏁 Conclusion

Explicit surge and availability limits make the rollout's capacity trade-off visible, while revision history and `kubectl rollout undo` provide a fast way back to a retained Pod template. Before production use, replace the illustrative image tags with reviewed immutable digests, verify readiness reflects real service health, and test the rollback alongside any schema or data changes.
