---
title: 'Kubernetes Scaling and Safer Deployments with HPA and PodDisruptionBudget'
publishedDate: '2026-07-09'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-24'
summary: 'Build a CPU-aware Deployment with an autoscaling/v2 HPA and a policy/v1 PDB, then validate scaling, rolling updates, and voluntary eviction limits.'
thumbnail: '/images/kubernetes-hpa-poddisruptionbudget-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: kubernetes
    name: Kubernetes
    color: blue
  - id: kubernetes-autoscaling
    name: Kubernetes Autoscaling
    color: green
---

CPU-based autoscaling and disruption protection solve different problems. This tutorial deploys a small HTTP workload, scales it from measured CPU usage, and sets a budget for voluntary pod evictions so you can see where each control applies.

## 🌟 What You Will Build

The Deployment starts with two pods and declares CPU requests, which give the HorizontalPodAutoscaler (HPA) a baseline for its utilization target. An `autoscaling/v2` HPA can scale that Deployment from two to eight replicas; a `policy/v1` PodDisruptionBudget (PDB) limits voluntary evictions based on the number already unavailable. These settings complement one another, but neither reserves capacity nor makes the application immune to outages.

## 📋 Prerequisites

- A Kubernetes cluster and a `kubectl` context with permission to create Deployments, Services, HPAs, PDBs, and pods in the current namespace.
- Enough schedulable CPU and memory for the workload to scale, plus room for one surge pod during a rolling update.
- A disposable multi-node cluster and a node you can safely drain if you want to exercise a real eviction; the dry-run check below does not require draining a node.
- Permission to inspect nodes and their pods and to cordon and drain a node for the optional drain checks.
- A working Resource Metrics API at `metrics.k8s.io`, commonly provided by Metrics Server. HPA cannot calculate CPU utilization without metrics; the [resource metrics pipeline documentation](https://kubernetes.io/docs/tasks/debug/debug-cluster/resource-metrics-pipeline/) explains the API and its role. Installation and configuration depend on the cluster provider.
- A terminal able to run `kubectl` commands. Check the context before applying manifests:

```bash
kubectl config current-context
kubectl get nodes
```

The context should be the intended cluster and the nodes should be `Ready`. The examples use the Kubernetes documentation's `registry.k8s.io/hpa-example` image; see the [HPA walkthrough](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale-walkthrough/) for the sample workload.

## 🛠️ Step 1: Deploy a Workload with CPU Requests

Create a Deployment and an internal Service. The readiness probe prevents a new pod from receiving traffic before its HTTP endpoint responds; the rolling-update settings require one extra pod of temporary capacity rather than intentionally taking a serving replica down.

```bash
kubectl apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: hpa-demo
spec:
  replicas: 2
  selector:
    matchLabels:
      app: hpa-demo
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
  template:
    metadata:
      labels:
        app: hpa-demo
    spec:
      containers:
        - name: web
          image: registry.k8s.io/hpa-example
          ports:
            - name: http
              containerPort: 80
          resources:
            requests:
              cpu: 200m
              memory: 64Mi
            limits:
              cpu: 500m
              memory: 128Mi
          readinessProbe:
            httpGet:
              path: /
              port: http
            periodSeconds: 5
            timeoutSeconds: 2
            failureThreshold: 3
---
apiVersion: v1
kind: Service
metadata:
  name: hpa-demo
spec:
  selector:
    app: hpa-demo
  ports:
    - name: http
      port: 80
      targetPort: http
EOF

kubectl rollout status deployment/hpa-demo --timeout=120s
kubectl get pods -l app=hpa-demo
```

Expected result: the rollout completes and two pods become `Ready`. HPA CPU utilization is measured relative to CPU requests, not limits or node capacity. Set a realistic request on every container whose CPU use contributes to the pod metric; without a CPU request, utilization for that pod cannot be calculated reliably.

The sample's `200m` value is illustrative, not a measurement or a general recommendation. For your service, derive the request from representative load tests or historical monitoring; `kubectl top` is a point-in-time view and cannot characterize normal peaks on its own. After changing the request, verify in the later HPA step that CPU metrics produce a numeric target.

## 🧪 Step 2: Confirm the Resource Metrics API

Check metrics before creating the HPA. Metrics Server is a common provider of the Resource Metrics API, but some clusters use a provider-managed equivalent. Follow the provider's installation instructions rather than applying a generic Metrics Server manifest with assumptions about network access or kubelet certificates.

```bash
kubectl get apiservice v1beta1.metrics.k8s.io
kubectl top nodes
kubectl top pods -l app=hpa-demo
```

Expected result: the APIService is available and `kubectl top` displays recent CPU and memory measurements. If the APIService is absent or `kubectl top` reports that the Metrics API is unavailable, fix that prerequisite first. HPA status can remain `<unknown>` until the API returns pod metrics.

## 🛠️ Step 3: Configure the HPA

The target below is 60% of each pod's requested CPU. With a `200m` request, that corresponds to about `120m` CPU per pod on average. The controller periodically compares measured utilization with the target and adjusts the Deployment within the replica bounds; it does not change the CPU request itself.

```bash
kubectl apply -f - <<'EOF'
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: hpa-demo
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: hpa-demo
  minReplicas: 2
  maxReplicas: 8
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 60
EOF

kubectl get hpa hpa-demo
kubectl describe hpa hpa-demo
```

Expected result: the target appears as `60%`, the replica range is 2–8, and a CPU reading becomes available after metrics arrive. The current count can initially stay at two. Once the HPA owns scaling, remove the fixed `spec.replicas` value from the ongoing declarative source, or manage field ownership deliberately; reapplying a manifest that pins two replicas can reset the HPA's scale. Do not manually scale the Deployment while HPA controls it. See the official [Horizontal Pod Autoscaling documentation](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/) for metric behavior and scaling details.

## ▶️ Step 4: Generate Load and Observe Scaling

The sample endpoint consumes CPU while serving requests. Run a request loop from a pod in the same namespace, then watch the HPA and its selected pods. HPA decisions are periodic, so leave the load running while the controller collects several measurements.

```bash
kubectl run load-generator \
  --image=busybox:1.36 \
  --restart=Never \
  -- /bin/sh -c 'while true; do wget -q -O- http://hpa-demo >/dev/null; done'

kubectl top pods -l app=hpa-demo
kubectl get hpa hpa-demo --watch
```

Expected result: sustained CPU above the target causes the desired and current replica counts to rise above two, without exceeding eight. The exact count and timing depend on the cluster, workload, metrics, and HPA control-loop settings. Stop the watch with Ctrl-C; it does not stop the load generator. If the count stays at two, inspect `kubectl describe hpa hpa-demo`, `kubectl top pods`, pod readiness, and the HPA events for missing metrics or scheduling constraints.

## 🛠️ Step 5: Add a PodDisruptionBudget

This PDB selects exactly the pods managed by the example Deployment. `maxUnavailable: 1` permits a voluntary eviction when doing so stays within the budget; pods already unavailable for any reason reduce the allowance. At the two-replica floor, that means one healthy pod may remain during an accepted eviction; it is not a promise that requests will always succeed.

```bash
kubectl apply -f - <<'EOF'
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: hpa-demo-pdb
spec:
  maxUnavailable: 1
  selector:
    matchLabels:
      app: hpa-demo
EOF

kubectl get pdb hpa-demo-pdb
kubectl describe pdb hpa-demo-pdb
```

Expected result: `currentHealthy` reflects Ready pods, `desiredHealthy` is based on the workload's intended replicas and budget, and `disruptionsAllowed` is no more than one. It can be zero while pods are unready or already disrupted. A PDB is enforced for voluntary operations that use the Eviction API, such as a normal node drain. It does not prevent involuntary loss, and deleting a pod directly can bypass eviction checks. See [Pod disruptions](https://kubernetes.io/docs/concepts/workloads/pods/disruptions/) and [Configure a PDB](https://kubernetes.io/docs/tasks/run-application/configure-pdb/).

## 🧪 Step 6: Check Rollouts and Evictions

Restart the Deployment to exercise its rolling-update policy, then inspect both rollout and budget status. A Deployment rollout is governed by `maxSurge` and `maxUnavailable` in the Deployment strategy, not blocked by the PDB. Pods made unavailable during a rollout still affect PDB status, so a concurrent drain may have fewer allowed evictions.

```bash
kubectl rollout restart deployment/hpa-demo
kubectl rollout status deployment/hpa-demo --timeout=180s
kubectl get deployment hpa-demo
kubectl describe pdb hpa-demo-pdb
```

Expected result: the rollout completes with the desired replicas available, provided the cluster has capacity for the surge pod and replacement pods pass readiness. The PDB's allowed-disruption count may briefly fall during the update. HPA scaling, PDB policy, readiness, and Deployment rollout settings are separate controls; configure all of them for the application's availability needs.

Stop the unmanaged load-generator Pod before the drain check; otherwise drain can refuse to proceed if it runs on the selected node. To inspect the eviction path without changing a node or deleting workload pods, you can run a server-side dry-run drain in a test cluster:

```bash
kubectl delete pod load-generator --ignore-not-found
NODE=$(kubectl get pod -l app=hpa-demo -o jsonpath='{.items[0].spec.nodeName}')
kubectl drain "$NODE" --ignore-daemonsets --dry-run=server
```

The dry run reports what drain would attempt, but it is not proof that a real drain will finish: other pods on the node, concurrent disruptions, and cluster capacity also matter. In a real drain, an eviction can be rejected or wait when the PDB has no disruptions available. Conversely, PDBs cannot guarantee zero downtime: node or zone failures are involuntary, a remaining pod may be unhealthy or overloaded, and replacement pods may have nowhere to schedule. For the API's exact policy fields and status, see the [`policy/v1` PDB reference](https://kubernetes.io/docs/reference/kubernetes-api/policy/pod-disruption-budget-v1/).

:::warning
For an actual eviction test, use only a disposable cluster and a node whose other workloads are safe to disrupt. Inspect every pod on the node first; `drain` applies to eligible workloads across the node, not just this example. After confirming the impact, run the drain and restore scheduling even if the drain is blocked:
:::

```bash
kubectl drain "$NODE" --ignore-daemonsets
kubectl uncordon "$NODE"
```

HPA reacts to its configured metrics, not to `disruptionsAllowed`; it will not add a replica just because a drain is blocked. Involuntary disruptions cannot be prevented by a PDB, but they count against its budget and can leave fewer pods available for a later eviction.

## 🛠️ Step 7: Remove the Demo Resources

Delete the load generator and PDB before the workload. Removing the budget first avoids leaving an eviction policy attached while cleaning up the example.

```bash
kubectl delete pod load-generator --ignore-not-found
kubectl delete hpa hpa-demo --ignore-not-found
kubectl delete pdb hpa-demo-pdb --ignore-not-found
kubectl delete service hpa-demo --ignore-not-found
kubectl delete deployment hpa-demo --ignore-not-found
```

Expected result: each example resource is deleted or reported as not found. This cleanup does not uninstall or modify a cluster's shared Metrics Server.

---

## 🏁 Conclusion

The Deployment's CPU requests make utilization-based HPA decisions meaningful, while its rollout strategy and the PDB govern different kinds of planned change. Before production, load-test the target and replica range, verify spare scheduling capacity, and rehearse node drains against the application's real availability requirements.
