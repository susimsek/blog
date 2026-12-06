---
title: 'Limit Namespace Resources with Kubernetes ResourceQuota and LimitRange'
publishedDate: '2026-09-30'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Set namespace-wide resource budgets and per-container defaults with ResourceQuota and LimitRange, then test accepted and rejected workloads safely.'
thumbnail: '/images/kubernetes-resourcequota-limitrange-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: kubernetes
    name: Kubernetes
    color: blue
  - id: containerization
    name: Containerization
    color: orange
---

A namespace can contain many workloads, so a limit on one Deployment is not enough to control total cluster consumption. In this tutorial, you will place a CPU, memory, and Pod-count budget on a namespace, then use a `LimitRange` to supply safe defaults and per-container bounds.

## 🌟 What You Will Build

`ResourceQuota` caps aggregate usage across a namespace. `LimitRange` applies defaults and bounds to individual containers or Pods when they are admitted. They solve different problems: a quota is the shared budget, while a limit range helps each workload declare values that fit that budget.

The lab uses a disposable namespace and a small `pause` workload. It intentionally submits one Pod that exceeds the quota so you can recognize the admission error without affecting a production namespace.

## 📋 Prerequisites

- A Kubernetes cluster and a `kubectl` context with permission to create namespaces, quotas, limit ranges, and Pods.
- Enough cluster capacity to run two small Pods.
- A shell with `kubectl`; verify the selected cluster before applying anything:

```bash
kubectl config current-context
kubectl get nodes
```

The context should name your disposable or development cluster, and its nodes should be `Ready`.

## 🛠️ Step 1: Create an Isolated Namespace

Use a dedicated namespace so the quota cannot affect unrelated applications. The same file creates a budget for aggregate CPU and memory requests and limits, along with a maximum number of Pods.

```yaml filename="namespace-budget.yaml"
apiVersion: v1
kind: Namespace
metadata:
  name: quota-lab
---
apiVersion: v1
kind: ResourceQuota
metadata:
  name: workload-budget
  namespace: quota-lab
spec:
  hard:
    pods: '10'
    requests.cpu: '1'
    requests.memory: 2Gi
    limits.cpu: '4'
    limits.memory: 4Gi
```

Apply it and inspect the initial usage:

```bash
kubectl apply -f namespace-budget.yaml
kubectl describe resourcequota workload-budget -n quota-lab
```

Expected result: the quota exists and shows limits of 10 Pods, 1 CPU core and 2 GiB of requested memory, plus 4 CPU cores and 4 GiB of memory limits. Current usage should be zero before workloads are created.

## 🛠️ Step 2: Set Container Defaults and Bounds

The limit range below supplies requests and limits when a container omits them. It also rejects a container whose request or limit is outside the declared minimum and maximum.

```yaml filename="container-limits.yaml"
apiVersion: v1
kind: LimitRange
metadata:
  name: container-defaults
  namespace: quota-lab
spec:
  limits:
    - type: Container
      min:
        cpu: 50m
        memory: 64Mi
      max:
        cpu: '1'
        memory: 1Gi
      defaultRequest:
        cpu: 100m
        memory: 128Mi
      default:
        cpu: 500m
        memory: 512Mi
```

```bash
kubectl apply -f container-limits.yaml
kubectl describe limitrange container-defaults -n quota-lab
```

Expected result: the namespace reports one `LimitRange` with the configured defaults and bounds. Kubernetes applies defaults when new Pods are admitted; existing Pods are not retroactively changed. A default limit without an explicit request can also influence the effective request, so review the resulting Pod spec rather than assuming omitted values stay unset.

## ▶️ Step 3: Admit a Workload Within the Budget

This Deployment creates two Pods and explicitly requests 100 millicores and 128 MiB per Pod. Explicit values make the quota calculation visible and avoid relying on defaults in this first example.

```yaml filename="quota-demo.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: quota-demo
  namespace: quota-lab
spec:
  replicas: 2
  selector:
    matchLabels:
      app: quota-demo
  template:
    metadata:
      labels:
        app: quota-demo
    spec:
      containers:
        - name: pause
          image: registry.k8s.io/pause:3.10
          resources:
            requests:
              cpu: 100m
              memory: 128Mi
            limits:
              cpu: 500m
              memory: 256Mi
```

```bash
kubectl apply -f quota-demo.yaml
kubectl rollout status deployment/quota-demo -n quota-lab --timeout=120s
kubectl get pods -n quota-lab
kubectl describe resourcequota workload-budget -n quota-lab
```

Expected result: both Pods become `Ready`. The quota should show aggregate usage of `200m` CPU and `256Mi` requested memory, with `1` of the `4` allowed CPU cores and `512Mi` of the `4Gi` allowed memory limits in use.

## 🧪 Step 4: Observe a Quota Rejection

The following Pod requests 1 CPU core, within the per-container maximum. Together with the two existing Pods' 200m request, it exceeds the namespace's `requests.cpu` quota of 1 core. Kubernetes should reject Pod admission rather than partially granting the request.

```yaml filename="over-budget-pod.yaml"
apiVersion: v1
kind: Pod
metadata:
  name: over-budget
  namespace: quota-lab
spec:
  containers:
    - name: pause
      image: registry.k8s.io/pause:3.10
      resources:
        requests:
          cpu: '1'
          memory: 128Mi
        limits:
          cpu: '1'
          memory: 256Mi
```

```bash
kubectl apply -f over-budget-pod.yaml
kubectl get pods -n quota-lab
kubectl describe resourcequota workload-budget -n quota-lab
```

Expected result: `kubectl apply` reports that the request exceeds the quota, and no `over-budget` Pod is created. Quota enforcement is an admission decision, so the request can fail before a Pod reaches scheduling. If admission succeeds unexpectedly, check that the manifest is targeting `quota-lab` and that the quota is active in that namespace.

## 🧪 Step 5: Verify Defaults and Clean Up

Create a temporary Pod without resource values to see the `LimitRange` defaults in the admitted Pod spec.

```bash
kubectl run defaults-check \
  --image=registry.k8s.io/pause:3.10 \
  --restart=Never \
  -n quota-lab
kubectl get pod defaults-check -n quota-lab \
  -o jsonpath='{.spec.containers[0].resources}'
kubectl delete namespace quota-lab
```

The JSON output should contain the default request and limit values. Deleting the disposable namespace removes the lab workloads and its namespace-scoped controls. In a shared cluster, do not delete a namespace you did not create for this exercise.

---

## 🏁 Conclusion

`ResourceQuota` provides a namespace-wide ceiling, while `LimitRange` supplies per-container defaults and validation boundaries. Together they make resource admission more predictable, but they do not reserve node capacity or replace workload-level sizing. Before using these settings in production, compare the budget with measured workloads, test every controller's peak replica count, and monitor quota usage with alerts before the namespace reaches its limit.
