---
title: 'Kubernetes Pod Priority and Preemption in Practice'
publishedDate: '2026-11-25'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
summary: 'Use a disposable Kubernetes cluster to observe how Pod priority and preemption affect scheduling, and understand their operational risks.'
thumbnail: '/images/kubernetes-pod-priority-preemption-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'containerization'
    name: 'Containerization'
    color: 'orange'
---

When capacity is scarce, a pending Pod may need to run before less important work. Kubernetes priority influences scheduling order and can allow the scheduler to remove lower-priority Pods to make room.

## 🌟 What You Will Learn

You will create two PriorityClasses and observe a higher-priority Pod displace a lower-priority Pod in a disposable, single-node cluster. Priority is an ordering mechanism, not reserved capacity or a guarantee that a Pod will run.

:::warning
Preemption terminates victim Pods and can interrupt requests or lose unfinished work. A PodDisruptionBudget (PDB) is only best effort during preemption: the scheduler tries to avoid violating it, but may still choose victims protected by one. Do not run this experiment on an existing cluster, especially a shared or production cluster.
:::

## 📋 Prerequisites

- A machine with a running Docker engine, at least 2 CPUs and 4 GB of available memory, and permission to download container images.
- `kind` v0.27.0 and `kubectl` v1.32; the example uses the `kindest/node:v1.32.2` Kubernetes image and `registry.k8s.io/pause:3.10` container image. Network access to those registries is required.
- A POSIX-compatible shell and permission to create local Docker containers. No existing Kubernetes cluster is used.

This lab creates cluster-scoped PriorityClasses and deliberately deletes a Pod. It uses a separate kubeconfig, but Docker containers and downloaded images remain local machine resources. Image tags are convenient for the lab, not immutable supply-chain pins; use verified digests and your organization's image policy in production. The example mounts no service-account token and contains no credentials. It does not establish production isolation or authorization.

## ▶️ Step 1: Create an Isolated Cluster

In a dedicated shell, select Docker and check that no cluster called `priority-lab` already exists. Stop if it appears: the cleanup command deletes that cluster by name.

```bash
export KIND_EXPERIMENTAL_PROVIDER=docker
kind get clusters
```

Create a new working directory and a separate kubeconfig. Stop on any error. `mkdir` intentionally fails if the directory already exists; choose another empty parent directory rather than overwriting files. Run all following commands in the same shell and directory.

```bash
mkdir priority-lab
cd priority-lab
export KUBECONFIG="$PWD/kubeconfig"
kind create cluster --name priority-lab --image kindest/node:v1.32.2 --wait 120s
kubectl config current-context
kubectl get nodes
```

The context should be `kind-priority-lab` and the single node should become `Ready`. If creation fails, check Docker and registry access; do not continue against another context. If a failed creation left a cluster behind, use the cleanup step below.

## 🛠️ Step 2: Define Priorities and Pods

Save the following as `priorities.yaml` in the working directory. Both classes are non-default; existing Pods without these classes are not assigned either one.

```yaml filename="priorities.yaml"
apiVersion: scheduling.k8s.io/v1
kind: PriorityClass
metadata:
  name: lab-low
value: 100
globalDefault: false
description: Low priority lab workload
---
apiVersion: scheduling.k8s.io/v1
kind: PriorityClass
metadata:
  name: lab-high
value: 1000
globalDefault: false
preemptionPolicy: PreemptLowerPriority
description: High priority lab workload
```

Apply the classes and create a namespace. Next, generate two complete Pod manifests with identical CPU requests: each asks for slightly more than half of the node's allocatable CPU. The scheduler considers requests, not actual CPU usage, so the two requests cannot fit together even though the pause containers use little CPU.

```bash
kubectl apply -f priorities.yaml
kubectl create namespace priority-demo
CPU=$(kubectl get node priority-lab-control-plane -o jsonpath='{.status.allocatable.cpu}')
case "$CPU" in
  *m) CPU_M=${CPU%m} ;;
  *) CPU_M=$((CPU * 1000)) ;;
esac
REQUEST_M=$((CPU_M / 2 + 1))
printf 'Node allocatable: %sm; request per Pod: %sm\n' "$CPU_M" "$REQUEST_M"
for level in low high; do
  cat > "pod-$level.yaml" <<EOF
apiVersion: v1
kind: Pod
metadata:
  name: lab-$level
  namespace: priority-demo
spec:
  priorityClassName: lab-$level
  automountServiceAccountToken: false
  terminationGracePeriodSeconds: 5
  containers:
    - name: pause
      image: registry.k8s.io/pause:3.10
      resources:
        requests:
          cpu: ${REQUEST_M}m
          memory: 16Mi
        limits:
          memory: 64Mi
EOF
done
```

The generated files `pod-low.yaml` and `pod-high.yaml` are inputs to the next steps. For example, a node with `2000m` allocatable CPU produces a `1001m` request for each Pod. This assumes enough capacity remains after system Pod requests for either individual Pod. The memory limit is a lab setting, not a production sizing recommendation.

## 🧪 Step 3: Observe Preemption

Start the low-priority Pod and wait until it is ready before creating its competitor:

```bash
kubectl apply -f pod-low.yaml
kubectl -n priority-demo wait --for=condition=Ready pod/lab-low --timeout=180s
kubectl apply -f pod-high.yaml
kubectl -n priority-demo wait --for=condition=Ready pod/lab-high --timeout=180s
kubectl -n priority-demo get pods -o wide
kubectl -n priority-demo describe pod lab-high
kubectl -n priority-demo get events --sort-by=.lastTimestamp
```

Expected result: `lab-high` becomes `Running`; `lab-low` is terminated and, because it is a bare Pod with no controller, is not recreated. Events may show `Preempting` or scheduling messages; their exact wording and retention vary. During termination, the high-priority Pod can briefly remain pending. `status.nominatedNodeName` may identify a candidate node, but it is not a final placement guarantee.

If the low Pod stays pending, inspect `kubectl -n priority-demo describe pod lab-low`: system requests may leave too little capacity, or image pulling may have failed. If the high Pod stays pending, inspect its events for insufficient resources, image errors, or scheduler constraints. Preemption cannot fix every constraint: for example, the scheduler does not perform cross-node preemption. Do not interpret a timeout as proof of preemption.

## 🛠️ Step 4: Choose a Safer Policy

`preemptionPolicy: Never` on a PriorityClass keeps its Pods ahead of lower-priority queued Pods without letting them preempt others. They still wait for resources and can themselves be preempted by higher-priority Pods. This is an alternative policy, not a change applied in this lab.

Before using priorities in a real cluster, restrict who can create or use high-priority classes through appropriate authorization, admission controls and priority-scoped ResourceQuotas. Test graceful shutdown and recovery, provision capacity for critical workloads, and do not rely on a PDB as an absolute shield against preemption. Priority does not replace resource requests, limits, or workload-specific availability design.

## 🛠️ Step 5: Clean Up

After confirming the cluster name is the one created for this lab, delete it and remove only the lab kubeconfig. This destroys all resources in that disposable cluster; it does not delete downloaded Docker images. Keep or remove the local YAML files as needed.

```bash
kind delete cluster --name priority-lab
rm -f ./kubeconfig
unset KUBECONFIG
unset KIND_EXPERIMENTAL_PROVIDER
```

These examples describe expected behavior; the complete live-cluster scenario was not executed for this article. See the [Kubernetes priority and preemption documentation](https://kubernetes.io/docs/concepts/scheduling-eviction/pod-priority-preemption/) and [priority-scoped ResourceQuota documentation](https://kubernetes.io/docs/concepts/policy/resource-quotas/#resource-quota-per-priorityclass) for current details.

---

## 🏁 Conclusion

The lab demonstrates how resource requests and PriorityClasses can make a higher-priority Pod displace a lower-priority one. Use non-preempting priority when interruption is unacceptable, and validate capacity and recovery separately before applying these ideas outside a disposable cluster.
