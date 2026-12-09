---
title: 'Kubernetes VPA: Pod Resource Recommendations and Update Modes'
publishedDate: '2026-07-03'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Install a VPA policy for a sample Deployment, inspect bounded CPU and memory recommendations, and compare Off, Initial, deprecated Auto, and Recreate safely.'
thumbnail: '/images/kubernetes-vpa-pod-resource-recommendations-update-modes-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: kubernetes
    name: Kubernetes
    color: blue
  - id: kubernetes-autoscaling
    name: Kubernetes Autoscaling
    color: green
---

CPU and memory requests determine where Kubernetes can schedule a pod, but hand-picked values often drift from real workload needs. The Vertical Pod Autoscaler (VPA) learns from observed usage and recommends better requests; its update mode decides whether those recommendations remain advisory or affect pods. This tutorial builds a small, disposable workload so you can inspect recommendations before enabling any replacement behavior.

## 🌟 What You Will Learn

VPA is made up of cooperating components, not one controller that edits a Deployment. The recommender calculates resource recommendations from usage history, the updater selects running pods that should be changed, and the admission controller applies VPA values when a pod is created. VPA does not change the Deployment's pod template, and it does not scale the replica count. Those distinctions matter when debugging or combining VPA with a HorizontalPodAutoscaler (HPA).

The recommendation includes `target`, `lowerBound`, `upperBound`, and `uncappedTarget` values for each container. `target` is the suggested request; the bounds communicate a range, while `uncappedTarget` shows the target before a configured resource policy limits it. These are inputs to a capacity decision, not a promise that a node has room. See the upstream [VPA quick start](https://github.com/kubernetes/autoscaler/blob/master/vertical-pod-autoscaler/docs/quickstart.md) and [VPA API types](https://github.com/kubernetes/autoscaler/blob/master/vertical-pod-autoscaler/pkg/apis/autoscaling.k8s.io/v1/types.go) for the current fields and mode descriptions.

## 📋 Prerequisites

- A disposable Kubernetes cluster and a `kubectl` context allowed to create a namespace, Deployments, pods, a PodDisruptionBudget, and VPA objects.
- VPA installed in the cluster, including its recommender, updater, admission controller, and the `verticalpodautoscalers.autoscaling.k8s.io` CRD. Installation is cluster-specific; follow the [upstream installation guide](https://github.com/kubernetes/autoscaler/blob/master/vertical-pod-autoscaler/docs/installation.md).
- A working Resource Metrics API, commonly provided by Metrics Server. The sample uses an `ubuntu-slim` image from the Kubernetes registry and a shell command available in that image.
- Enough spare CPU and memory for two sample pods. Verify the target context before proceeding:
- An unused `vpa-lab` namespace; cleanup deletes the whole namespace.

```bash
kubectl config current-context
kubectl get nodes
kubectl get crd verticalpodautoscalers.autoscaling.k8s.io
```

Use a test cluster rather than a production namespace: `Recreate` can evict pods. The commands below isolate all sample resources in `vpa-lab`.

## 🛠️ Step 1: Create an Isolated Workload

Create a two-replica Deployment with intentionally modest requests and a CPU workload. The sample does not expose a network service; the loop produces enough activity for the recommender to collect observations. The PodDisruptionBudget leaves one replica available during a voluntary eviction, but it does not make the application highly available by itself.

```bash
kubectl create namespace vpa-lab

kubectl apply -n vpa-lab -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: vpa-demo
spec:
  replicas: 2
  selector:
    matchLabels:
      app: vpa-demo
  template:
    metadata:
      labels:
        app: vpa-demo
    spec:
      securityContext:
        runAsNonRoot: true
        runAsUser: 65534
      containers:
        - name: worker
          image: registry.k8s.io/ubuntu-slim:0.14
          command: ["/bin/sh", "-c"]
          args: ["while true; do timeout 0.5s yes >/dev/null; sleep 0.5; done"]
          resources:
            requests:
              cpu: 100m
              memory: 50Mi
            limits:
              cpu: "1"
              memory: 256Mi
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: vpa-demo
spec:
  minAvailable: 1
  selector:
    matchLabels:
      app: vpa-demo
EOF

kubectl rollout status deployment/vpa-demo -n vpa-lab --timeout=120s
kubectl top pods -n vpa-lab -l app=vpa-demo
```

Expected result: both pods become `Ready`, and `kubectl top` returns CPU and memory values. If metrics are unavailable, fix the Resource Metrics API before interpreting VPA output; an empty recommendation is not evidence that the declared requests are correct.

## 🧪 Step 2: Ask VPA for Recommendations Without Changing Pods

Start in `Off` mode. This lets the recommender observe the Deployment while the updater and admission controller leave its pods untouched. The resource policy bounds the recommendation to a range suitable for this small lab; production limits should come from capacity and load testing, not copied from this example.

```bash
kubectl apply -n vpa-lab -f - <<'EOF'
apiVersion: autoscaling.k8s.io/v1
kind: VerticalPodAutoscaler
metadata:
  name: vpa-demo
spec:
  targetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: vpa-demo
  updatePolicy:
    updateMode: "Off"
  resourcePolicy:
    containerPolicies:
      - containerName: "*"
        controlledResources: ["cpu", "memory"]
        minAllowed:
          cpu: 50m
          memory: 32Mi
        maxAllowed:
          cpu: "1"
          memory: 512Mi
EOF

kubectl get vpa vpa-demo -n vpa-lab -o yaml
kubectl describe vpa vpa-demo -n vpa-lab
```

Give the recommender time to collect usage; the upstream example notes that an initial recommendation can take several minutes. Inspect `status.recommendation.containerRecommendations` and the VPA conditions. A `RecommendationProvided` condition and per-container target values indicate that a recommendation is available. Compare `target` with the bounds, then compare it with `kubectl top`; a short-lived sample is not a substitute for representative peak and seasonal load. `Off` is useful for review and for gradually establishing a baseline without changing running pods.

## ▶️ Step 3: Apply Recommendations Only to New Pods

:::warning
Change the policy to `Initial`. The admission controller can now set recommended requests when new pods are admitted, but the updater does not rewrite existing pods in this mode. In this disposable lab, delete both sample pods to let their Deployment recreate them through admission. Direct deletion bypasses the PDB and causes a temporary outage; do not use this procedure for an availability-sensitive workload.
:::

```bash
kubectl patch vpa vpa-demo -n vpa-lab --type=merge \
  -p '{"spec":{"updatePolicy":{"updateMode":"Initial"}}}'
kubectl delete pods -n vpa-lab -l app=vpa-demo --wait=true
kubectl rollout status deployment/vpa-demo -n vpa-lab --timeout=120s
kubectl get pods -n vpa-lab -l app=vpa-demo \
  -o custom-columns=NAME:.metadata.name,CPU:.spec.containers[0].resources.requests.cpu,MEMORY:.spec.containers[0].resources.requests.memory
```

Expected result: the Deployment brings back two pods; inspect their resource requests to see whether admission applied the recommendation. A pod that already existed before the mode change is not retroactively resized. If requests are unchanged, check that the admission-controller webhook is healthy and that the recommendation is available. `Initial` suits workloads where new replicas should use current sizing while running instances remain stable until another planned restart.

## 🛠️ Step 4: Choose a Running-Pod Update Mode Deliberately

`Recreate` applies requests at pod creation and lets the updater evict an existing pod when its resources need a meaningful update. The controller that owns the pod then creates a replacement, and admission can set its new requests. The updater respects PodDisruptionBudgets, but node capacity, readiness, and application shutdown behavior still determine whether a replacement can become healthy. Observe the lab after explicitly enabling the mode:

```bash
kubectl patch vpa vpa-demo -n vpa-lab --type=merge \
  -p '{"spec":{"updatePolicy":{"updateMode":"Recreate"}}}'
kubectl get pods -n vpa-lab -l app=vpa-demo --watch
```

An eviction is not guaranteed immediately: the recommendation must differ enough, and the updater's safety checks must allow the change. Stop the watch with Ctrl-C. Avoid setting `Auto`; current upstream VPA documentation marks it deprecated and defines it as equivalent to `Recreate`. Prefer an explicit mode so the disruption behavior is visible in configuration.

Current VPA releases also document `InPlaceOrRecreate`, which attempts an in-place resize and can fall back to recreation, and `InPlace`, which does not evict when an in-place resize is infeasible. Their availability depends on VPA release, feature gates, and Kubernetes support; consult the upstream [in-place update notes](https://github.com/kubernetes/autoscaler/blob/master/vertical-pod-autoscaler/docs/features.md#in-place-updates-inplaceorrecreate) before selecting one. If an HPA scales on CPU utilization, avoid having VPA simultaneously change the CPU requests that form that utilization denominator; the [VPA FAQ](https://github.com/kubernetes/autoscaler/blob/master/vertical-pod-autoscaler/docs/faq.md#how-can-i-configure-vpa-to-manage-only-specific-resources) describes resource-specific policies for this case.

---

## 🏁 Conclusion

VPA separates measuring, recommending, and applying resource changes: start with `Off` to review bounded recommendations, use `Initial` for admission-time sizing, and choose `Recreate` only when controlled pod replacement is acceptable. After this lab, harden a production rollout by comparing recommendations with historical peak traffic, validating disruption budgets and spare capacity, and testing rollback and application shutdown behavior in a staging cluster. Remove the disposable namespace when finished with `kubectl delete namespace vpa-lab`.
