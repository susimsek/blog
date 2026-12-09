---
title: 'Kubernetes Init Containers and Sidecars: Control Pod Startup'
publishedDate: '2026-09-29'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'See how regular init containers gate application startup and how restartable sidecars run beside the app while sharing Pod resources.'
thumbnail: '/images/kubernetes-init-containers-sidecars-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: kubernetes
    name: Kubernetes
    color: blue
  - id: containerization
    name: Containerization
    color: orange
  - id: reliability
    name: Reliability
    color: green
---

An application may need a setup task to finish before it starts, while a helper such as a log shipper must keep running beside it. Kubernetes supports both patterns, but their lifecycles differ. This tutorial creates a regular init container and a restartable sidecar in one Pod, then verifies their startup behavior.

## 🌟 What You Will Build

Regular init containers run in order and must complete successfully before ordinary application containers start. A restartable sidecar is also declared in `initContainers`, but has container-level `restartPolicy: Always` and remains running for the Pod's lifetime. Both patterns can mount the same Pod volume; neither should hide a dependency that the main application cannot recover from.

## 📋 Prerequisites

- A Kubernetes cluster and `kubectl` access to create and inspect Pods in a test namespace.
- A Kubernetes release whose API server and kubelets support restartable sidecars using `restartPolicy: Always` on an init container. Check the documentation for your cluster version before applying the example.
- A shell able to run `kubectl` commands.

Confirm the context is not a production cluster:

```bash
kubectl config current-context
```

## 🛠️ Step 1: Define an Initialization Task and a Sidecar

The first init container writes a setup marker and exits. Kubernetes then starts the restartable sidecar, which appends heartbeat timestamps to a shared `emptyDir`. The application waits for both files before printing the setup marker and staying alive.

```yaml filename="pod-startup.yaml" {9,15-17}
apiVersion: v1
kind: Pod
metadata:
  name: startup-flow
  labels:
    app: startup-flow
spec:
  initContainers:
    - name: prepare
      image: busybox:1.36
      command: ['sh', '-c', 'echo prepared-v1 > /work/config && echo initialization-complete']
      volumeMounts:
        - name: work
          mountPath: /work
    - name: heartbeat-sidecar
      image: busybox:1.36
      restartPolicy: Always
      command: ['sh', '-c', "while true; do date '+%Y-%m-%dT%H:%M:%S%z' >> /work/heartbeat.log; sleep 5; done"]
      volumeMounts:
        - name: work
          mountPath: /work
  containers:
    - name: app
      image: busybox:1.36
      command: ['sh', '-c', 'until test -s /work/heartbeat.log; do sleep 1; done; cat /work/config; sleep 3600']
      volumeMounts:
        - name: work
          mountPath: /work
  volumes:
    - name: work
      emptyDir: {}
```

Apply it and watch the Pod become ready:

```bash
kubectl apply -f pod-startup.yaml
kubectl get pod startup-flow --watch
```

Expected result: `prepare` completes, `heartbeat-sidecar` stays running, and the `app` container starts. Stop the watch with Ctrl-C; the Pod continues running.

## 🧪 Step 2: Verify Startup Order and Shared Files

Inspect the initialization log, the app output, and the sidecar's heartbeat file.

```bash
kubectl logs startup-flow -c prepare
kubectl logs startup-flow -c app
kubectl exec startup-flow -c heartbeat-sidecar -- cat /work/heartbeat.log
```

Expected result: the init log contains `initialization-complete`, the application prints `prepared-v1`, and the heartbeat output has one or more timestamps. The shared `emptyDir` exists only for the lifetime of this Pod and is not durable storage.

## 🛠️ Step 3: Understand the Lifecycle Difference

The `prepare` container is a regular init container: Kubernetes waits for it to exit successfully before proceeding. The `heartbeat-sidecar` entry is restartable because its container-level restart policy is `Always`; it keeps running after startup instead of blocking the application indefinitely. The app and sidecar can restart independently, but a replacement Pod begins its init sequence again with a fresh `emptyDir`.

Use an init container for bounded setup that can safely be retried, such as rendering configuration or waiting for a prerequisite endpoint with a timeout. Use a sidecar for a process that needs to share the Pod's network or files, such as a proxy or telemetry helper. Avoid placing long-running work in a regular init container: the application will not start until that process exits.

## 🧪 Step 4: Inspect Container States and Remove the Lab

Query the Pod status to distinguish completed init work from the running sidecar and application.

```bash
kubectl get pod startup-flow \
  -o jsonpath='{range .status.initContainerStatuses[*]}{.name}{" "}{.state}{"\n"}{end}'
kubectl get pod startup-flow \
  -o jsonpath='{range .status.containerStatuses[*]}{.name}{" "}{.ready}{"\n"}{end}'
kubectl delete pod startup-flow
```

The first query should show `prepare` terminated successfully and the sidecar running. The second should list the `app` container as ready once it has started. Deleting the Pod also stops the sidecar and removes its temporary volume.

---

## 🏁 Conclusion

Regular init containers provide ordered, one-time startup work; restartable sidecars provide a long-running helper with the same Pod network and mounted volumes. Keep initialization idempotent, give sidecars useful health signals, and test termination behavior with the real application. Before production rollout, verify your cluster's sidecar support and set resource requests, probes, and graceful shutdown handling for every container.
