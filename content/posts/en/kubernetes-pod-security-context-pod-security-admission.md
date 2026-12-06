---
title: 'Kubernetes Pod Security: SecurityContext and Pod Security Admission'
publishedDate: '2026-07-13'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-25'
summary: 'Harden a non-root Kubernetes workload with a read-only root filesystem, RuntimeDefault seccomp, minimal capabilities, and namespace-level Pod Security Admission.'
thumbnail: '/images/kubernetes-pod-security-context-pod-security-admission-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'security'
    name: 'Security'
    color: 'yellow'
---

Container defaults are often broader than an application needs: a process may start as root, write anywhere in its image filesystem, or inherit capabilities it never uses. This tutorial hardens a small workload with `SecurityContext` and makes the namespace reject Pods that violate the Restricted Pod Security Standard.

## 🌟 What You Will Build

You will run a non-root container with `seccompProfile: RuntimeDefault`, no Linux capabilities, no privilege escalation, and a read-only root filesystem. A small `emptyDir` mounted at `/work` is the only writable path; `fsGroup` lets the process access that volume. Pod Security Admission (PSA) will enforce the `restricted` policy for the namespace.

The examples follow Kubernetes guidance for [container security contexts](https://kubernetes.io/docs/tasks/configure-pod-container/security-context/), [Pod Security Standards](https://kubernetes.io/docs/concepts/security/pod-security-standards/), and [Pod Security Admission](https://kubernetes.io/docs/concepts/security/pod-security-admission/). PSA checks Pod specifications at admission time; it does not replace RBAC, which controls access to the Kubernetes API, or network policy, which controls selected traffic.

## 📋 Prerequisites

- A Kubernetes cluster, a working `kubectl` context, and permission to create a namespace and Deployment.
- Pod Security Admission enabled by the cluster's API server. Namespace labels have no enforcement effect if the admission plugin is unavailable or exempted by cluster configuration.
- Permission to read Pods, their status, and logs in the example namespace.

The sample uses the `busybox:1.36.1` image for a shell and `sleep` command. Use an approved image pinned to an immutable digest in a real deployment, and confirm that its entrypoint works as the selected non-root UID.

## 🛠️ Step 1: Create a Restricted Namespace

For a new tutorial namespace, apply the Restricted policy in enforcement, warning, and audit modes. The `latest` policy version follows the policy shipped with the cluster; pin the labels to the cluster's Kubernetes minor version instead when you need policy changes to be explicit during upgrades.

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: pod-security-demo
  labels:
    pod-security.kubernetes.io/enforce: restricted
    pod-security.kubernetes.io/enforce-version: latest
    pod-security.kubernetes.io/warn: restricted
    pod-security.kubernetes.io/warn-version: latest
    pod-security.kubernetes.io/audit: restricted
    pod-security.kubernetes.io/audit-version: latest
```

Save this as `namespace.yaml`, then create the namespace and inspect the labels. If it already exists, stop and choose a different name throughout the lab instead of changing an existing namespace's admission policy:

```sh
kubectl create -f namespace.yaml
kubectl get namespace pod-security-demo --show-labels
```

Enforcement is immediate. For an existing namespace, first add `warn` and `audit` labels at the desired level, review warnings and audit records, and fix affected workloads before setting `enforce`; otherwise a rollout can be rejected while replacing non-compliant Pods.

## 🛠️ Step 2: Define the Pod Security Context

This Deployment meets the Restricted requirements relevant to its container. The process uses UID and GID `10001`; `fsGroup: 20001` grants group access to the mounted work volume. The image filesystem stays read-only, while the `emptyDir` provides one deliberate writable directory.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: hardened-app
  namespace: pod-security-demo
spec:
  replicas: 1
  selector:
    matchLabels:
      app: hardened-app
  template:
    metadata:
      labels:
        app: hardened-app
    spec:
      automountServiceAccountToken: false
      securityContext:
        runAsNonRoot: true
        runAsUser: 10001
        runAsGroup: 10001
        fsGroup: 20001
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: app
          image: busybox:1.36.1
          command: ['sh', '-c']
          args:
            - 'id; printf "ready\n" > /work/ready; sleep 3600'
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ['ALL']
          volumeMounts:
            - name: work
              mountPath: /work
      volumes:
        - name: work
          emptyDir: {}
```

Save it as `deployment.yaml` and start the workload:

```sh
kubectl apply -f deployment.yaml
kubectl rollout status deployment/hardened-app -n pod-security-demo --timeout=120s
```

The rollout should complete with one available replica. `runAsNonRoot` makes the kubelet reject an image that resolves to UID 0, while the explicit UID makes the intended identity unambiguous. `allowPrivilegeEscalation: false` prevents gaining privileges through mechanisms such as set-user-ID binaries. Dropping `ALL` avoids granting capabilities by default; add one back only when a demonstrated application requirement justifies it. If an application needs to bind a low port, prefer a port above 1023 where possible; the Restricted standard permits only `NET_BIND_SERVICE` to be added.

`readOnlyRootFilesystem` is additional hardening, not a Restricted-policy requirement. If the application needs temporary or generated files, mount a dedicated writable volume at those specific paths instead of making the whole image filesystem writable. `fsGroup` is useful only when a process needs group access to a supported volume. On large persistent volumes, ownership changes can slow startup; `fsGroupChangePolicy: OnRootMismatch` can help for supported volume types, but it has no effect on `emptyDir`, Secret, or ConfigMap volumes. A CSI driver that handles mount groups may perform the ownership work itself.

## 🧪 Step 3: Verify the Process and Writable Boundary

Check the process identity and the file written to the mounted volume. Then attempt to write to the image filesystem; the second command should fail because the root filesystem is read-only.

```sh
kubectl exec -n pod-security-demo deploy/hardened-app -- sh -c 'id; cat /work/ready'
kubectl exec -n pod-security-demo deploy/hardened-app -- sh -c 'touch /tmp/should-fail'
```

The first command should show UID `10001`, GID `10001`, the supplementary group `20001`, and `ready`. The second should return a read-only-filesystem error and a non-zero exit code. If the first command fails, check the image's user support, the mounted volume, and Pod events rather than disabling the security settings wholesale.

## 🧪 Step 4: Confirm Admission Rejects a Privileged Pod

Use a server-side dry run to submit a Pod that violates the namespace policy without persisting it. The API server should reject this request with a Pod Security violation.

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: privileged-probe
  namespace: pod-security-demo
spec:
  containers:
    - name: probe
      image: busybox:1.36.1
      command: ['sh', '-c', 'sleep 1']
      securityContext:
        privileged: true
```

Save it as `privileged-probe.yaml` and run:

```sh
kubectl apply --dry-run=server -f privileged-probe.yaml
```

Expect a non-zero exit and a message that the Pod violates the `restricted` policy. If it is accepted, verify the namespace labels and confirm that the cluster has not exempted the namespace or disabled PSA enforcement. Do not apply the probe without `--dry-run=server`.

When finished, delete the namespace only if you created it for this lab; this also removes its Deployment and Pods:

```sh
kubectl delete namespace pod-security-demo
```

---

## 🏁 Conclusion

This workload combines a non-root identity, RuntimeDefault seccomp, no added capabilities, disabled privilege escalation, and a read-only root filesystem, while `fsGroup` grants access only to its mounted work directory. Namespace-level PSA turns the Restricted standard into an admission guardrail; before enforcing it on existing workloads, observe violations and test every application path that writes files or depends on Linux capabilities.
