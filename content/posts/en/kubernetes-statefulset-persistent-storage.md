---
title: 'Persistent Storage with Kubernetes StatefulSets'
publishedDate: '2026-11-27'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-29'
summary: 'Build a small StatefulSet, provision a per-Pod volume with a PVC, and verify that its data survives Pod replacement while learning what storage does not protect.'
thumbnail: '/images/kubernetes-statefulset-persistent-storage-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'persistent-storage'
    name: 'Persistent Storage'
    color: 'green'
  - id: 'containerization'
    name: 'Containerization'
    color: 'orange'
---

A container's writable layer is not a durable place for application data: when a Pod is replaced, that layer goes with it. Kubernetes storage separates the workload from its data, while a StatefulSet gives each replica a predictable identity and its own claim. This tutorial builds a one-Pod example and checks that its marker file remains after the Pod is deleted and recreated.

## 🌟 What You Will Build

The example pairs a StatefulSet with a headless Service and a `volumeClaimTemplates` entry. Kubernetes creates a PVC named `data-ledger-0` for the Pod `ledger-0`; a StorageClass provisions the backing volume when the claim is created. Replacing the Pod should attach that same claim again.

These resources solve workload identity and storage attachment, not data protection. A StatefulSet and PVC do not create backups, replicate application data, or make a single-replica service highly available.

## 📋 Prerequisites

- A working Kubernetes cluster and a current `kubectl` context with permission to create Services, StatefulSets, and PVCs.
- A default StorageClass that can dynamically provision a volume, or a pre-provisioned PersistentVolume that matches the claim. Check with `kubectl get storageclass`.
- A cluster storage provisioner that is healthy and can satisfy the requested `1Gi` volume.

If there is no default StorageClass and no matching pre-provisioned volume, the PVC can remain `Pending`. In that case, use a StorageClass supported by the cluster or ask the cluster administrator to provision a matching PersistentVolume.

## 🛠️ Step 1: Define the Headless Service and StatefulSet

Save the following manifest as `ledger.yaml`. The Service name must match `spec.serviceName`; its `clusterIP: None` makes it headless and lets Kubernetes publish stable DNS identities for the StatefulSet Pods.

```yaml filename="ledger.yaml"
apiVersion: v1
kind: Service
metadata:
  name: ledger
spec:
  clusterIP: None
  selector:
    app: ledger
  ports:
    - name: peer
      port: 80
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: ledger
spec:
  serviceName: ledger
  replicas: 1
  selector:
    matchLabels:
      app: ledger
  template:
    metadata:
      labels:
        app: ledger
    spec:
      containers:
        - name: writer
          image: busybox:1.37
          command: ['/bin/sh', '-c']
          args:
            - >-
              if [ ! -f /data/marker.txt ]; then date -u +%FT%TZ > /data/marker.txt; fi;
              while true; do sleep 3600; done
          volumeMounts:
            - name: data
              mountPath: /data
  volumeClaimTemplates:
    - metadata:
        name: data
      spec:
        accessModes: ['ReadWriteOnce']
        resources:
          requests:
            storage: 1Gi
```

The StatefulSet assigns the Pod the stable name `ledger-0`. Its claim template creates `data-ledger-0` and mounts it at `/data`. Since `storageClassName` is omitted, Kubernetes uses the default StorageClass if one is configured; otherwise a matching pre-provisioned volume is needed. For a real deployment, replace the demo image with an approved image pinned according to your release policy, and use the storage class and access mode supported by your application and cluster.

## ▶️ Step 2: Create the Workload and Inspect Its Storage

Apply the manifest and wait for the Pod to become ready:

```bash
kubectl apply -f ledger.yaml
kubectl rollout status statefulset/ledger --timeout=120s
kubectl get pods
kubectl get pvc
```

The expected Pod is `ledger-0`; the expected claim is `data-ledger-0` with status `Bound`. If the claim is `Pending`, inspect `kubectl describe pvc data-ledger-0` and `kubectl get storageclass` before troubleshooting the Pod. A scheduler cannot start the Pod until its required volume is available.

## 🧪 Step 3: Replace the Pod and Verify the Data

Read the file created on the volume, delete only the Pod, then wait for its replacement:

```bash
kubectl exec ledger-0 -- cat /data/marker.txt
kubectl delete pod ledger-0
for i in $(seq 1 120); do
  kubectl get pod ledger-0 >/dev/null 2>&1 && break
  sleep 1
done
kubectl wait --for=condition=Ready pod/ledger-0 --timeout=120s
kubectl exec ledger-0 -- cat /data/marker.txt
kubectl get pvc data-ledger-0
```

The bounded loop gives the controller time to recreate `ledger-0` before waiting for readiness; if it never appears, inspect the StatefulSet and its events. The same `data-ledger-0` claim is mounted again. The timestamp printed before deletion should match the one printed afterward, and the PVC should still be `Bound`. This demonstrates persistence across Pod replacement; it does not test node failure, storage failure, or restoration from backup.

## 🛠️ Step 4: Understand the Boundaries

StatefulSet ordinals provide predictable identities such as `ledger-0` and `ledger-1`. The governing headless Service provides stable network identities, while `volumeClaimTemplates` requests a separate PVC for each Pod. A PersistentVolumeClaim is a request for storage; the StorageClass describes how the cluster can provision that storage.

Deleting a Pod normally leaves its PVC intact so the replacement can reuse the data. Deleting a PVC is different: what happens to the underlying PersistentVolume depends on its reclaim policy and the storage provider. Inspect those policies before cleanup, and do not delete a claim containing data you need.

Neither a StatefulSet nor a PVC is a backup system or an availability guarantee. Replicas may each have separate volumes and do not automatically replicate application-level data. Production systems still need tested backups and restores, an appropriate replication or failover design, monitoring, and a deliberate storage-failure plan.

### Official documentation

These Kubernetes references describe the workload, claim, and storage-class behavior used in this example.

- [StatefulSets](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/)
- [Persistent Volumes and PersistentVolumeClaims](https://kubernetes.io/docs/concepts/storage/persistent-volumes/)
- [StorageClasses](https://kubernetes.io/docs/concepts/storage/storage-classes/)
- [Headless Services](https://kubernetes.io/docs/concepts/services-networking/service/#headless-services)

When finished, remove the demo StatefulSet and Service. The claim is retained by default; inspect its contents and the volume's reclaim policy before deciding whether to delete it separately.

```bash
kubectl delete -f ledger.yaml
kubectl get pvc data-ledger-0
```

---

## 🏁 Conclusion

This example combines StatefulSet identity with a per-Pod PVC and confirms that the claim survives Pod replacement. Before using the pattern for production data, choose an explicit storage and retention policy, then rehearse a backup restore and the failure scenarios your application must handle.
