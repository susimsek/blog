---
title: 'Pod Placement in Kubernetes: Node Affinity, Taints, and Tolerations'
publishedDate: '2026-11-27'
updatedDate: '2026-11-29'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Constrain Kubernetes Pod placement with required and preferred node affinity, then test a NoSchedule taint and matching toleration.'
thumbnail: '/images/kubernetes-pod-placement-affinity-taints-tolerations-thumbnail.webp'
readingTime: '6 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'kubernetes-scheduling'
    name: 'Kubernetes Scheduling'
    color: 'brown'
---

Kubernetes chooses a node only after checking a Pod's scheduling constraints and the node's available capacity. Node affinity can narrow that choice or express a preference, while taints keep workloads away unless they tolerate them. This tutorial tests both mechanisms on a disposable worker and then removes the exact changes it made.

## 🌟 What You Will Learn

You will label a worker, compare required and preferred node affinity, and observe how a `NoSchedule` taint affects newly created Pods. The final pair of Pods makes the distinction visible: one remains `Pending` without a matching toleration, while another can use the tainted node. Its required affinity chooses the node; the toleration only makes that choice permissible.

## 📋 Prerequisites

- A disposable Kubernetes cluster with a `Ready`, schedulable worker that has enough free CPU and memory for two small Pods.
- A `kubectl` context pointed at that cluster, plus permission to create a namespace, label and taint the selected node, and create Pods.
- Network access from the cluster to `registry.k8s.io/pause:3.10`.
- A Bash-compatible terminal. Keep the shell variables set below in the same terminal session.

Do not run the node-label or taint commands against a shared or production cluster. This exercise changes node-level state, even though its Pods live in a temporary namespace.

## 🛠️ Step 1: Select a Worker and Create a Lab Namespace

Check the active context before making changes. Set `NODE` to the exact name of an untainted worker shown by `kubectl get nodes`; replace `kind-worker` if your cluster uses another name. Stop and choose another worker if it already has taints, is not `Ready`, is cordoned, or already uses the `tutorial-scheduling` label.

```bash
kubectl config current-context
kubectl get nodes

NODE=kind-worker
kubectl get node "$NODE" -o wide
kubectl get node "$NODE" -o jsonpath='{.spec.unschedulable}{"\n"}{.spec.taints}{"\n"}{.metadata.labels.tutorial-scheduling}{"\n"}'

NS="scheduling-lab-$(date +%s)"
kubectl create namespace "$NS"
```

The selected node should be `Ready`; the first jsonpath line should be empty or `false`, the taint list should be empty or `[]`, and the label check should print nothing. Namespace creation should report `created`. If any check differs, do not continue until you have selected a suitable disposable worker and unused label key.

## 🛠️ Step 2: Compare Required and Preferred Node Affinity

Add a label to the selected worker, then save the following two Pods in `affinity-pods.yaml`. The required rule acts as a hard filter; the preferred rule influences scoring but cannot guarantee a placement.

```bash
kubectl label node "$NODE" tutorial-scheduling=target
```

```yaml filename="affinity-pods.yaml"
apiVersion: v1
kind: Pod
metadata:
  name: affinity-required
spec:
  affinity:
    nodeAffinity:
      requiredDuringSchedulingIgnoredDuringExecution:
        nodeSelectorTerms:
          - matchExpressions:
              - key: tutorial-scheduling
                operator: In
                values:
                  - target
  containers:
    - name: pause
      image: registry.k8s.io/pause:3.10
      resources:
        requests:
          cpu: 10m
          memory: 16Mi
---
apiVersion: v1
kind: Pod
metadata:
  name: affinity-preferred
spec:
  affinity:
    nodeAffinity:
      preferredDuringSchedulingIgnoredDuringExecution:
        - weight: 80
          preference:
            matchExpressions:
              - key: tutorial-scheduling
                operator: In
                values:
                  - target
  containers:
    - name: pause
      image: registry.k8s.io/pause:3.10
      resources:
        requests:
          cpu: 10m
          memory: 16Mi
```

Apply the manifest and inspect where the scheduler placed each Pod:

```bash
kubectl apply -n "$NS" -f affinity-pods.yaml
kubectl get pods -n "$NS" -o wide
```

Both Pods should become `Running` with `1/1` ready. `affinity-required` must be on `$NODE`; its required expression excludes every node without the label. `affinity-preferred` should favor `$NODE`, but the scheduler may select another eligible node because other scheduling constraints and scores also matter. With just one eligible worker, both will be on `$NODE`.

Within one `nodeSelectorTerm`, all `matchExpressions` must match; separate terms are alternatives. If a Pod has both `nodeSelector` and node affinity, both sets of requirements must pass. Preferred affinity weights range from 1 to 100 and contribute to the node's score alongside other scheduler scoring. The `IgnoredDuringExecution` suffix also matters: changing a node label later does not, by itself, evict a Pod that is already running there. Scheduler plugins and scores depend on cluster configuration and can differ across Kubernetes versions and distributions, so verify the configuration for your target cluster before relying on a preference to win. A weight is a score contribution, not a percentage or placement guarantee. See the official [node affinity documentation](https://kubernetes.io/docs/concepts/scheduling-eviction/assign-pod-node/) for the full operator and scoring behavior.

## 🛠️ Step 3: Add a Taint and Test a Matching Toleration

Taint the worker only after the first two Pods have been scheduled. `NoSchedule` prevents the scheduler from placing new Pods there unless they tolerate the taint; it does not evict Pods already running on the node. `PreferNoSchedule` is a soft avoidance preference, while `NoExecute` can evict running Pods, so neither is needed for this exercise.

```bash
kubectl taint node "$NODE" tutorial-reserved=demo:NoSchedule
```

Save the next pair in `taint-pods.yaml`. Both Pods require the worker's label so the untolerating one cannot simply land on a different untainted node. Only `placement-allowed` has an exact key, value, and effect match for the taint.

```yaml filename="taint-pods.yaml"
apiVersion: v1
kind: Pod
metadata:
  name: placement-blocked
spec:
  affinity:
    nodeAffinity:
      requiredDuringSchedulingIgnoredDuringExecution:
        nodeSelectorTerms:
          - matchExpressions:
              - key: tutorial-scheduling
                operator: In
                values:
                  - target
  containers:
    - name: pause
      image: registry.k8s.io/pause:3.10
      resources:
        requests:
          cpu: 10m
          memory: 16Mi
---
apiVersion: v1
kind: Pod
metadata:
  name: placement-allowed
spec:
  affinity:
    nodeAffinity:
      requiredDuringSchedulingIgnoredDuringExecution:
        nodeSelectorTerms:
          - matchExpressions:
              - key: tutorial-scheduling
                operator: In
                values:
                  - target
  tolerations:
    - key: tutorial-reserved
      operator: Equal
      value: demo
      effect: NoSchedule
  containers:
    - name: pause
      image: registry.k8s.io/pause:3.10
      resources:
        requests:
          cpu: 10m
          memory: 16Mi
```

Create the Pods and check both status and node assignment:

```bash
kubectl apply -n "$NS" -f taint-pods.yaml
kubectl get pods -n "$NS" -o wide
kubectl describe pod -n "$NS" placement-allowed
```

`placement-blocked` should stay `Pending` because its required affinity selects the tainted node but it has no matching toleration. `placement-allowed` should become `Running` and land on `$NODE`. The node affinity is what selects that worker; the toleration only permits the Pod past its matching `NoSchedule` taint. A toleration by itself does not attract a Pod to a node. Kubernetes filters out taints without matching tolerations, so other unmatched taints can still prevent scheduling. The [taints and tolerations documentation](https://kubernetes.io/docs/concepts/scheduling-eviction/taint-and-toleration/) describes how the three effects are processed.

## 🧪 Step 4: Diagnose a Pod That Remains Pending

Use the Pod's events and the node state to identify which constraint is unsatisfied. Scheduler messages vary with the other nodes and constraints in a cluster, but the `FailedScheduling` event usually names the relevant filter.

```bash
kubectl describe pod -n "$NS" placement-blocked
kubectl get events -n "$NS" --sort-by=.metadata.creationTimestamp
kubectl get node "$NODE" -L tutorial-scheduling
kubectl describe node "$NODE"
```

For this test, expect a `FailedScheduling` event that mentions an untolerated taint. An affinity mismatch points to a missing or misspelled label, while insufficient CPU or memory, an unschedulable node, or another untolerated taint can also keep a Pod pending. Compare the Pod's required affinity and tolerations with the node's labels and taints; do not add a broad wildcard toleration just to make the event disappear. The official [Pod debugging guide](https://kubernetes.io/docs/tasks/debug/debug-application/debug-pods/) covers additional checks. If you change a Pod's scheduling rules, update the manifest and recreate that tutorial Pod.

## 🛠️ Step 5: Remove the Lab Resources and Node Changes

Delete only the unique namespace created for this run, then remove the exact taint and label added to the worker. These commands leave unrelated namespaces, labels, and taints alone.

```bash
kubectl delete namespace "$NS" --wait=true
kubectl taint node "$NODE" tutorial-reserved=demo:NoSchedule-
kubectl label node "$NODE" tutorial-scheduling-
```

Confirm the custom label is gone and the tutorial taint no longer appears. Other node taints in the output may belong to the cluster and should remain untouched.

```bash
kubectl get node "$NODE" -o jsonpath='{.metadata.labels.tutorial-scheduling}{"\n"}{.spec.taints}{"\n"}'
```

The first line should be empty, and the taint list should not contain `tutorial-reserved=demo:NoSchedule`.

---

## 🏁 Conclusion

Required node affinity filters candidates, preferred affinity ranks eligible nodes, and taints exclude Pods unless a matching toleration permits placement. In this lab, affinity selected the worker and the toleration only allowed the Pod through its `NoSchedule` taint. Before using these controls in production, review node labels and taints as shared cluster policy, verify capacity and failure-domain requirements, and test how workload replicas behave when an eligible node is unavailable.
