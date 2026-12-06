---
title: 'Collect Logs on Every Node with Kubernetes DaemonSets'
publishedDate: '2026-11-14'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Run Fluent Bit as a DaemonSet, collect a sample workload’s node-local container logs, and verify the result on each eligible node.'
thumbnail: '/images/kubernetes-daemonset-log-collection-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'monitoring'
    name: 'Monitoring'
    color: 'cyan'
---

Container logs are written on the node where a Pod runs. When workloads move between nodes, a collector on only one node cannot see all of those files. This tutorial runs a collector and a sample log generator on each eligible Linux node, then checks the records through the collectors' own logs.

## 🌟 Why Use a DaemonSet?

A [DaemonSet](https://kubernetes.io/docs/concepts/workloads/controllers/daemonset/) maintains a Pod on each eligible node, including nodes added later. The kubelet normally writes container stdout and stderr under `/var/log/pods`; the exact location can be changed by the cluster administrator. Kubernetes describes this node-level approach in its [logging architecture](https://kubernetes.io/docs/concepts/cluster-administration/logging/).

Here, Fluent Bit tails only the lab generator's CRI log files and writes parsed records to its own stdout. This proves node-local collection, not centralized storage. The sample generator is also a DaemonSet so there is a local source to check on each eligible node.

## 📋 Prerequisites

- A disposable Kubernetes cluster with Linux nodes, a CRI-compatible runtime, and the default `/var/log/pods` layout. Do not run this lab in a shared or production cluster.
- `kubectl` configured for that cluster and permissions to create a namespace, ConfigMap, and DaemonSets. Check `kubectl config current-context` before continuing.
- Ability to pull `busybox:1.36.1` and `cr.fluentbit.io/fluent/fluent-bit:3.2.10`, and a cluster policy that permits the collector's read-only hostPath mount and root user. Pod Security Standards `baseline` and `restricted` prohibit hostPath; use an isolated lab namespace with an appropriate policy rather than weakening a shared namespace.
- A POSIX-compatible shell on your machine. No external logging backend or Kubernetes API permissions for the collector are required.

The example selects Linux nodes and tolerates the standard control-plane `NoSchedule` taint. Custom taints, admission policies, resource shortages, inaccessible log paths, or image pull failures can still exclude nodes or prevent readiness. The DaemonSet controller adds some condition-related tolerations automatically; it does not tolerate every custom taint.

## 🛠️ Step 1: Create the Lab Namespace

Check the context and create a new namespace. If the name already exists, stop and choose another name throughout the manifest and commands; cleanup deletes the whole namespace.

```bash
kubectl config current-context
kubectl create namespace logging-lab
```

## 🛠️ Step 2: Deploy the Generator and Collector

Save the complete manifest as `logging-lab.yaml` in your working directory:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: fluent-bit-config
  namespace: logging-lab
data:
  fluent-bit.conf: |
    [SERVICE]
        Flush 1
        Log_Level info

    [INPUT]
        Name tail
        Tag lab.logs
        Path /var/log/pods/logging-lab_log-generator-*/*/*.log
        DB /state/tail.db
        Read_From_Head true
        Multiline.Parser cri

    [OUTPUT]
        Name stdout
        Match lab.logs
        Format json_lines
---
apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: log-generator
  namespace: logging-lab
spec:
  selector:
    matchLabels:
      app: log-generator
  template:
    metadata:
      labels:
        app: log-generator
    spec:
      automountServiceAccountToken: false
      nodeSelector:
        kubernetes.io/os: linux
      tolerations:
        - key: node-role.kubernetes.io/control-plane
          operator: Exists
          effect: NoSchedule
      containers:
        - name: generator
          image: busybox:1.36.1
          command: ['/bin/sh', '-c']
          args:
            - 'while true; do echo "log-lab node=${NODE_NAME}"; sleep 5; done'
          env:
            - name: NODE_NAME
              valueFrom:
                fieldRef:
                  fieldPath: spec.nodeName
          resources:
            requests:
              cpu: 10m
              memory: 16Mi
            limits:
              cpu: 100m
              memory: 32Mi
---
apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: fluent-bit
  namespace: logging-lab
spec:
  selector:
    matchLabels:
      app: fluent-bit
  template:
    metadata:
      labels:
        app: fluent-bit
    spec:
      automountServiceAccountToken: false
      nodeSelector:
        kubernetes.io/os: linux
      tolerations:
        - key: node-role.kubernetes.io/control-plane
          operator: Exists
          effect: NoSchedule
      containers:
        - name: fluent-bit
          image: cr.fluentbit.io/fluent/fluent-bit:3.2.10
          args: ['-c', '/fluent-bit/etc/fluent-bit.conf']
          securityContext:
            runAsUser: 0
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ['ALL']
            seccompProfile:
              type: RuntimeDefault
          resources:
            requests:
              cpu: 50m
              memory: 64Mi
            limits:
              cpu: 500m
              memory: 128Mi
          volumeMounts:
            - name: config
              mountPath: /fluent-bit/etc/fluent-bit.conf
              subPath: fluent-bit.conf
              readOnly: true
            - name: pod-logs
              mountPath: /var/log/pods
              readOnly: true
            - name: state
              mountPath: /state
      volumes:
        - name: config
          configMap:
            name: fluent-bit-config
        - name: pod-logs
          hostPath:
            path: /var/log/pods
            type: Directory
        - name: state
          emptyDir: {}
```

Apply the file and wait for both rollouts:

```bash
kubectl apply -f logging-lab.yaml
kubectl rollout status daemonset/log-generator -n logging-lab --timeout=180s
kubectl rollout status daemonset/fluent-bit -n logging-lab --timeout=180s
kubectl get daemonsets -n logging-lab
```

Both DaemonSets should have the same nonzero desired and ready counts. `DESIRED` counts eligible nodes, not necessarily every node in the cluster; compare it with `kubectl get nodes -o wide` and inspect taints and events for any omissions.

The [Tail input](https://docs.fluentbit.io/manual/pipeline/inputs/tail) uses the built-in CRI multiline parser to reassemble runtime-split records, not arbitrary application stack traces. `Read_From_Head` reads existing files when no saved offset exists. The SQLite offset database is on `emptyDir`: it survives a container restart within the same Pod, but not Pod replacement or node loss. A replacement can reread existing lines; rotation, node loss, buffering limits, or a slow destination can also cause loss. Changing this ConfigMap through a `subPath` mount requires restarting the collector Pods to load the new configuration.

## 🧪 Step 3: Verify Per-Node Collection

List the Pods and their nodes, then check each collector after allowing a few seconds for the Tail input to discover the generator's file:

```bash
kubectl get pods -n logging-lab -o wide
sleep 15
for pod in $(kubectl get pods -n logging-lab -l app=fluent-bit -o name); do
  echo "--- $pod ---"
  kubectl logs -n logging-lab "$pod" --tail=100 | grep 'log-lab node=' || echo 'No sample record found; inspect this Pod.'
done
```

Each collector should show a JSON record containing `log-lab node=<node-name>`, with the node name matching the collector Pod's `NODE` column. The exact timestamp and JSON fields vary. If the lists or counts differ, inspect `kubectl describe daemonset fluent-bit -n logging-lab`, `kubectl describe pod -n logging-lab <pod-name>`, and the collector logs without `grep`. Check scheduling events, image pulls, permissions, the actual kubelet log directory, and whether the runtime emits CRI-format logs. The generator must also be running on the same node.

## 🛠️ Step 4: Understand the Security and Delivery Boundary

Even read-only, a hostPath mount exposes node files to the collector. This example mounts all of `/var/log/pods`, although its configured input selects only the lab files; anyone who can change the collector workload can potentially read other accessible logs. Root helps with common file permissions but does not bypass every SELinux or filesystem policy. Use a dedicated, tightly controlled service account and namespace, limit who can modify the DaemonSet and ConfigMap, and follow your cluster's admission and node-access policies. The collector has no Kubernetes API token in this lab.

The stdout output is intentionally a demonstration, not a central log service. For a real destination, choose a supported Fluent Bit output, configure TLS and authentication with appropriately managed secrets, restrict network access, and decide how to handle sensitive data, retention, backpressure, disk buffering, retries, monitoring, and duplicate or missing records. Size resources and test failure behavior against your workload; the example does not establish performance or delivery guarantees. Pin approved image digests and review the collector's permissions before deployment.

## 🛠️ Step 5: Clean Up

Delete the namespace only if it was created for this lab:

```bash
kubectl delete namespace logging-lab
```

This removes both DaemonSets, the ConfigMap, and the Pods' `emptyDir` offset databases. It does not remove node log files; kubelet manages their lifecycle. Remove `logging-lab.yaml` from your working directory when no longer needed.

---

## 🏁 Conclusion

The DaemonSet places a Fluent Bit collector alongside the sample generator on each eligible Linux node and makes its collected records visible through `kubectl logs`. A production logging pipeline still needs a secured destination and an explicit durability and access-control design.
