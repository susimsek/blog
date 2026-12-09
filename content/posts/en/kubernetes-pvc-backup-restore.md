---
title: 'Kubernetes PVC Backup and Restore'
publishedDate: '2026-10-25'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Create a CSI snapshot and a separate file archive, restore a PVC, and verify the recovered data in an isolated Kubernetes example.'
thumbnail: '/images/kubernetes-pvc-backup-restore-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'persistent-storage'
    name: 'Persistent Storage'
    color: 'green'
---

A PersistentVolumeClaim (PVC) keeps data separate from a Pod, but it does not protect that data from accidental deletion or a storage failure. In this tutorial, you will capture a point-in-time CSI snapshot, restore it into a new claim, and also practice recovering a small file archive stored outside the cluster.

## 🌟 What You Will Build

The lab writes a marker to a filesystem-backed PVC, takes a `VolumeSnapshot`, and changes the original marker after the snapshot becomes ready. A second PVC is provisioned from that snapshot; its marker should contain the earlier value. You will also stream the original files to your workstation and restore that archive into the second PVC to verify a separate file-level recovery path.

A snapshot is not automatically an independent backup: its storage location, failure domain, retention, and portability depend on the provider. The archive in this lab is a simple demonstration, not an automated or database-aware backup system. Use an application-native backup or a documented quiescing procedure for databases and other stateful applications.

## 📋 Prerequisites

- A disposable Kubernetes cluster and `kubectl` configured for it. Confirm `kubectl config current-context` before starting. The commands create and delete the `pvc-recovery-lab` namespace; do not use an existing namespace with that name.
- Permission to create namespaces, Pods, PVCs, and `VolumeSnapshot` objects, execute commands in Pods (`pods/exec`), and inspect StorageClasses and VolumeSnapshotClasses. Pull access to `busybox:1.37` is required. No Helm chart or application dependencies are needed.
- A CSI StorageClass that dynamically provisions filesystem volumes and supports snapshot restore, the snapshot CRDs and controller, a compatible CSI snapshotter, and an existing `VolumeSnapshotClass` for the same CSI driver. A standard local cluster may not provide these. Ask its administrator or storage provider for a supported setup.
- A POSIX shell, local `tar`, and enough private workstation disk space for the archive. This example creates two `1Gi` claims; actual allocation, snapshot charges, and limits are provider-specific.

Inspect the available classes:

```bash
kubectl get storageclass
kubectl get volumesnapshotclass
```

Choose the CSI StorageClass and VolumeSnapshotClass supplied by your administrator. Compare the StorageClass `provisioner` with the snapshot class `driver`; they must identify the same CSI driver. Check the snapshot class `deletionPolicy` and the StorageClass `reclaimPolicy` before cleanup. The sample below uses explicit class names, not a default class. If the snapshot resource is unknown, the CRDs/controller are not available; do not continue until the cluster supports them.

## 🛠️ Step 1: Create a Source Volume

Save `source.yaml`, replacing `REPLACE_STORAGE_CLASS` with the selected class name. The Pod stays idle; the commands below are its only writer. Run this lab only with synthetic data.

```yaml filename="source.yaml"
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: source-data
spec:
  storageClassName: REPLACE_STORAGE_CLASS
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 1Gi
---
apiVersion: v1
kind: Pod
metadata:
  name: source
spec:
  restartPolicy: Never
  containers:
    - name: tools
      image: busybox:1.37
      command: ['sh', '-c', 'sleep 36000']
      volumeMounts:
        - name: data
          mountPath: /data
  volumes:
    - name: data
      persistentVolumeClaim:
        claimName: source-data
```

Create the namespace. If this command fails, including because the namespace already exists, stop and choose a fresh lab environment rather than continuing.

```bash
kubectl create namespace pvc-recovery-lab
```

Apply the manifest and wait for the Pod before inspecting the claim. Creating the Pod first also supports a StorageClass using `WaitForFirstConsumer` binding.

```bash
kubectl -n pvc-recovery-lab apply -f source.yaml
kubectl -n pvc-recovery-lab wait --for=condition=Ready pod/source --timeout=180s
kubectl -n pvc-recovery-lab get pvc source-data
kubectl -n pvc-recovery-lab exec source -- sh -c 'printf "before-snapshot\n" > /data/marker.txt && sync'
kubectl -n pvc-recovery-lab exec source -- cat /data/marker.txt
```

The claim should be `Bound` and the file should print `before-snapshot`. If the Pod is not ready, inspect `kubectl -n pvc-recovery-lab describe pod source` and `kubectl -n pvc-recovery-lab describe pvc source-data`; provisioning, scheduling, image pulls, and volume attachment can all prevent readiness.

## 🛠️ Step 2: Take a Snapshot

Save `snapshot.yaml`, replacing `REPLACE_SNAPSHOT_CLASS` with the matching class. Keep the source unchanged until the snapshot is ready.

```yaml filename="snapshot.yaml"
apiVersion: snapshot.storage.k8s.io/v1
kind: VolumeSnapshot
metadata:
  name: source-snapshot
spec:
  volumeSnapshotClassName: REPLACE_SNAPSHOT_CLASS
  source:
    persistentVolumeClaimName: source-data
```

```bash
kubectl -n pvc-recovery-lab apply -f snapshot.yaml
kubectl -n pvc-recovery-lab wait --for=jsonpath='{.status.readyToUse}'=true volumesnapshot/source-snapshot --timeout=300s
kubectl -n pvc-recovery-lab get volumesnapshot source-snapshot -o yaml
```

Confirm `status.readyToUse: true` and inspect `status.restoreSize`. If it exceeds `1Gi`, increase the request in `restore.yaml` below to at least that size, subject to provider requirements. If readiness times out, inspect `kubectl -n pvc-recovery-lab describe volumesnapshot source-snapshot` and the snapshot-controller and CSI-driver events; do not proceed as though a usable snapshot exists.

This lab stops writing and calls `sync` before requesting the snapshot. It does not establish application consistency for a database, guarantee coordinated multi-volume recovery, or demonstrate an off-site copy. Follow the application's and storage provider's instructions for freezing, flushing, or safely stopping writers, and resume them only at the appropriate point in that procedure.

## 🛠️ Step 3: Capture a Separate File Archive

Change the original file after the snapshot, then write an archive to your workstation. These commands run locally; redirection creates the archive on the workstation, not inside the Pod.

```bash
kubectl -n pvc-recovery-lab exec source -- sh -c 'printf "after-snapshot\n" > /data/marker.txt && sync'
umask 077
kubectl -n pvc-recovery-lab exec source -- tar -C /data -cf - . > pvc-recovery-lab.tar
tar -tf pvc-recovery-lab.tar
```

The listing should include `./marker.txt`. Check that the `kubectl exec` command succeeded before trusting the archive; on failure, remove the partial file and retry. Protect the archive as sensitive data, including in transit and at rest. For real backups, use an approved encrypted, access-controlled destination in a separate failure domain, record retention and recovery objectives, monitor failures, and test the copy. A workstation file can be lost along with the workstation.

:::warning
This tar example copies ordinary files from one quiesced filesystem. It does not demonstrate database consistency, raw block volumes, or reliable preservation of every filesystem attribute such as ACLs and extended attributes. Select and test a backup tool suited to your data and storage provider.
:::

## 🧪 Step 4: Restore and Verify

Save `restore.yaml`. Replace `REPLACE_STORAGE_CLASS` with the same compatible class as the source. A restore creates a new volume; it does not overwrite the original. The snapshot and destination claim must be in the same namespace for this `dataSource` example.

```yaml filename="restore.yaml"
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: restored-data
spec:
  storageClassName: REPLACE_STORAGE_CLASS
  accessModes: [ReadWriteOnce]
  dataSource:
    apiGroup: snapshot.storage.k8s.io
    kind: VolumeSnapshot
    name: source-snapshot
  resources:
    requests:
      storage: 1Gi
---
apiVersion: v1
kind: Pod
metadata:
  name: restored
spec:
  restartPolicy: Never
  containers:
    - name: tools
      image: busybox:1.37
      command: ['sh', '-c', 'sleep 36000']
      volumeMounts:
        - name: data
          mountPath: /data
  volumes:
    - name: data
      persistentVolumeClaim:
        claimName: restored-data
```

```bash
kubectl -n pvc-recovery-lab apply -f restore.yaml
kubectl -n pvc-recovery-lab wait --for=condition=Ready pod/restored --timeout=180s
kubectl -n pvc-recovery-lab get pvc restored-data
kubectl -n pvc-recovery-lab exec restored -- cat /data/marker.txt
kubectl -n pvc-recovery-lab exec restored -- sh -c 'test "$(cat /data/marker.txt)" = before-snapshot'
kubectl -n pvc-recovery-lab exec source -- sh -c 'test "$(cat /data/marker.txt)" = after-snapshot'
```

The restored claim should be `Bound`, and the restored marker should print `before-snapshot`; both `test` commands should exit successfully without output. If restore provisioning fails, inspect the destination PVC and events, the requested size, class compatibility, topology, and provider support.

Now test the separately captured archive. The next command deliberately removes the marker from the restored demo volume, not from the source. Never run it against a volume containing data you need.

```bash
kubectl -n pvc-recovery-lab exec restored -- rm /data/marker.txt
kubectl -n pvc-recovery-lab exec -i restored -- tar -C /data -xf - < pvc-recovery-lab.tar
kubectl -n pvc-recovery-lab exec restored -- sh -c 'test "$(cat /data/marker.txt)" = after-snapshot'
kubectl -n pvc-recovery-lab exec restored -- cat /data/marker.txt
```

The final command prints `after-snapshot` and the assertion exits successfully. Extraction can overwrite files and untrusted archives can contain unsafe paths or links; inspect provenance and restore only trusted archives into an isolated destination. This demonstration uses the snapshot-restored volume as that destination; an actual disaster-recovery test must provision and validate a separate destination without relying on the original snapshot.

## 🛠️ Step 5: Clean Up and Plan Recovery

Deleting this namespace deletes its Pods, PVCs, and snapshot objects. Depending on the PV reclaim policy and snapshot deletion policy, backing volumes or snapshots may be deleted permanently or retained and billed. Inspect the policies and provider resources first; do not use this cleanup for real data.

```bash
kubectl delete namespace pvc-recovery-lab
rm -i pvc-recovery-lab.tar
```

Check the provider for retained volumes or snapshots and remove only lab resources according to its procedure. In production, track the recovery point objective (acceptable data loss) and recovery time objective (acceptable outage), include application configuration and secrets in the recovery plan without exposing them in archives, and rehearse recovery in an isolated environment. Snapshot readiness alone is not a restore test.

### Official documentation

- [Kubernetes volume snapshots](https://kubernetes.io/docs/concepts/storage/volume-snapshots/)
- [VolumeSnapshotClasses](https://kubernetes.io/docs/concepts/storage/volume-snapshot-classes/)
- [Persistent volumes and restoring from a snapshot](https://kubernetes.io/docs/concepts/storage/persistent-volumes/)
- [StorageClasses and volume binding](https://kubernetes.io/docs/concepts/storage/storage-classes/)

---

## 🏁 Conclusion

You restored a new PVC from a CSI snapshot and separately verified a file archive containing a later value. Before applying the pattern to real workloads, choose an independent backup destination and rehearse application-consistent recovery with your CSI driver and backup tooling.
