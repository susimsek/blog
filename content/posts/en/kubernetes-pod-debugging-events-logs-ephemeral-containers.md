---
title: 'Debugging Kubernetes Pods with Events, Logs, and Ephemeral Containers'
publishedDate: '2026-11-24'
updatedDate: '2026-11-24'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Triage Kubernetes Pods with status, Events, current and previous logs, then use a permission-aware ephemeral container when a distroless image has no shell.'
thumbnail: '/images/kubernetes-pod-debugging-events-logs-ephemeral-containers-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'monitoring'
    name: 'Monitoring'
    color: 'cyan'
  - id: 'containerization'
    name: 'Containerization'
    color: 'orange'
---

When a Pod is unhealthy, changing its manifest before collecting evidence can hide the cause. A reliable first pass is to inspect the Pod and its Events, compare the current container logs with the previous run, and only then attach a debug container if the image lacks the tools you need. This tutorial uses a deliberately failing Pod so you can practice that sequence without modifying an application.

## 🌟 A Triage Order That Preserves Evidence

Kubernetes reports symptoms at different layers: Pod conditions describe scheduling and readiness, Events record recent actions and failures, and container logs show process output. None is a complete incident history. The [official Pod debugging guide](https://kubernetes.io/docs/tasks/debug/debug-application/debug-running-pod/) and [Pod lifecycle reference](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/) are useful companions when a condition or event needs deeper interpretation.

## 📋 Prerequisites

- A test Kubernetes cluster and a `kubectl` context that points to it.
- Permission to create a namespace and Pod, and to read Pods, logs, and Events in that namespace.
- An approved registry path for the example BusyBox image. Replace the sample image with one allowed by your environment if necessary.
- For the ephemeral-container section, permission to update the `pods/ephemeralcontainers` subresource and an approved debugging image.

## 🛠️ Step 1: Create a Reproducible CrashLoop

This Pod writes two lines and exits with code `1`. With the default restart policy for a Pod, Kubernetes starts it again; after repeated failures, the container is shown in `CrashLoopBackOff`. That status is a retry/backoff symptom, not a diagnosis.

Create an isolated namespace:

```sh
kubectl create namespace pod-debug-demo --dry-run=client -o yaml | kubectl apply -f -
```

Save the following as `crash-demo.yaml` and apply it:

```yaml filename="crash-demo.yaml"
apiVersion: v1
kind: Pod
metadata:
  name: crash-demo
  namespace: pod-debug-demo
  labels:
    app: crash-demo
spec:
  containers:
    - name: app
      image: busybox:1.36.1
      command: ['sh', '-c']
      args:
        - |
          echo "starting"
          echo "simulated failure" >&2
          exit 1
```

```sh
kubectl apply -f crash-demo.yaml
kubectl get pod crash-demo -n pod-debug-demo -w
```

Wait for the restart count to increase and the container to enter `CrashLoopBackOff`, then stop the watch with `Ctrl-C`. The Pod itself may still be `Running` while its container is repeatedly restarting; inspect container status rather than treating the Pod phase as the whole story.

## 🧪 Step 2: Read Pod Status and Events

Start with the exact Pod and namespace. `describe` combines conditions, container state, restart counts, image details, and recent Events in one view:

```sh
NS=pod-debug-demo
POD=crash-demo
CONTAINER=app

kubectl get pod "$POD" -n "$NS" -o wide
kubectl describe pod "$POD" -n "$NS"
```

You can also inspect the container status fields directly:

```sh
kubectl get pod "$POD" -n "$NS" \
  -o jsonpath='{range .status.containerStatuses[*]}{.name}{" restarts="}{.restartCount}{" waiting="}{.state.waiting.reason}{" last="}{.lastState.terminated.reason}{" exitCode="}{.lastState.terminated.exitCode}{"\n"}{end}'
```

For this example, expect the restart count to grow, a waiting reason of `CrashLoopBackOff` between attempts, and the last terminated instance to report exit code `1`. Other common clues include `FailedScheduling` for a Pod that cannot be placed, `FailedMount` for a volume problem, and `ErrImagePull` or `ImagePullBackOff` for an image retrieval problem. Read the event message and affected object; a reason by itself rarely identifies the underlying fix.

To focus on this Pod's recent Events:

```sh
kubectl get events -n "$NS" \
  --field-selector "involvedObject.name=$POD" \
  --sort-by=.metadata.creationTimestamp
```

Events are useful, short-lived clues and may be aggregated or expire. They do not replace application logs or a central event and log store. If the output is empty, check `describe` and confirm the namespace and Pod name before concluding that nothing happened.

## 🛠️ Step 3: Compare Current and Previous Container Logs

Read the current container attempt first, then the last terminated attempt:

```sh
kubectl logs "$POD" -n "$NS" -c "$CONTAINER" --timestamps --tail=100
kubectl logs "$POD" -n "$NS" -c "$CONTAINER" --previous --timestamps --tail=100
```

The previous command should include `starting` and `simulated failure`. `--previous` asks for the last terminated instance of that container in this Pod; it does not retrieve an arbitrary historical run. If the container has not restarted, there is no previous instance. If a Pod was replaced or node-level logs were rotated, the output may no longer be available. For multiple containers, name each one with `-c` so output from a sidecar is not mistaken for the application.

Use the evidence together. A non-zero exit code points to the process or its startup configuration; an image pull event points to the registry reference or credentials; a scheduling event points to placement constraints or available capacity. If logs are empty, check whether the process writes to standard output/error, whether it starts at all, and whether you selected the right container. This workflow is about locating the failing layer, not changing probes or resource limits without evidence.

## 🛠️ Step 4: Add an Ephemeral Container When the Image Has No Shell

Minimal and distroless images intentionally omit shells and debugging utilities, so `kubectl exec` may not be an option. An ephemeral container adds a separate debugging image to the existing Pod. With `--target`, Kubernetes asks the runtime to let the debug container inspect the target container's process namespace; runtime support is required. The [ephemeral containers guide](https://kubernetes.io/docs/concepts/workloads/pods/ephemeral-containers/) documents this use and its limits.

Check access before attempting to add one:

```sh
kubectl auth can-i patch pods/ephemeralcontainers -n "$NS"
kubectl auth can-i update pods/ephemeralcontainers -n "$NS"
```

`kubectl debug` must be allowed to use the verb required by the cluster's API and authorization setup; `patch` is commonly needed, and some setups also require `update`. If either check is denied, ask an administrator to grant only the necessary verb on this subresource in the target namespace. Then attach an approved debugging image to the existing Pod:

```sh
kubectl debug -it "$POD" -n "$NS" \
  --image=busybox:1.36.1 \
  --target="$CONTAINER"
```

In the debug shell, inspect processes that are visible through the targeted process namespace:

```sh
ps
```

For a distroless application, replace `POD` and `CONTAINER` with the names of its existing Pod and container, and use your organization's approved debug image. An ephemeral container can provide its own shell and tools, but it does not recreate the crashed process or recover its memory. In a rapid CrashLoop, the application may be between attempts when you inspect it; use `--previous` logs for the terminated attempt and use the debug container for observations available while the Pod exists. If the runtime cannot target the process namespace, `ps` may show only the debug container. The debug image has its own filesystem; do not assume it can read the application container's files.

Ephemeral containers are added through the `pods/ephemeralcontainers` subresource, not by ordinary Pod patch permission alone. They cannot be removed or restarted independently; delete and recreate the Pod through its controller when the debugging container should be gone. Pod Security Admission evaluates ephemeral containers against the Pod's security standards, and admission policies must account for this subresource. In production, grant only the required namespace-scoped access, use a reviewed image, avoid weakening security controls to get a shell, and follow audit and incident procedures. See Kubernetes' [ephemeral-container access-control guidance](https://kubernetes.io/docs/concepts/workloads/pods/ephemeral-containers/#access-control).

## ▶️ Step 5: Remove the Practice Workload

Delete only the disposable namespace created for this walkthrough:

```sh
kubectl delete namespace "$NS"
```

The namespace and its Pod should disappear. Do not use this cleanup command against a production namespace; for a controller-managed production Pod, coordinate replacement through the owning Deployment or other workload controller.

---

## 🏁 Conclusion

Inspecting status and Events before reading current and previous logs preserves the evidence needed to identify whether a failure comes from scheduling, startup, image retrieval, or the process itself. Ephemeral containers add useful tools when an application image is minimal, but they cannot recover a terminated process and require deliberate access, admission, and cleanup controls. Before using the workflow in production, validate the debug image and namespace-scoped permissions with the cluster security owner and ensure logs and Events are retained where incident responders can reach them.
