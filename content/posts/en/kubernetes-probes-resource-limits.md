---
title: 'Prepare an App for Production: Health Probes and Resource Limits'
publishedDate: '2026-11-24'
updatedDate: '2026-11-29'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Configure Kubernetes startup, liveness, and readiness probes, then set CPU and memory requests and limits using measured application behavior.'
thumbnail: '/images/kubernetes-probes-resource-limits-thumbnail.webp'
readingTime: '5 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'monitoring'
    name: 'Monitoring'
    color: 'purple'
  - id: 'containerization'
    name: 'Containerization'
    color: 'orange'
---

A Pod being scheduled does not mean its application is ready to serve traffic, and a running process is not always a healthy one. Kubernetes probes help distinguish those states, while resource requests and limits make scheduling and runtime capacity explicit. This guide adds both to a web API Deployment and shows how to check the result.

---

## 🌟 What You Will Configure

You will use a startup probe to allow initialization, a liveness probe to detect a process that should be restarted, and a readiness probe to control whether a Pod receives Service traffic. You will also define CPU and memory requests and limits, then inspect rollout, probe, and resource behavior. The endpoint paths and resource values below are examples; your application must implement the endpoints, and resource values must be tuned to measured usage.

---

## 📋 Prerequisites

- A Kubernetes cluster and a working `kubectl` context.
- A container image for your application, published to a registry the cluster can access.
- An HTTP API that listens on port `8080` and implements the three health endpoints used below.
- Permission to create or update a Deployment and inspect its Pods.

---

## 🛠️ Step 1: Define What Each Health Endpoint Means

The kubelet calls probe handlers inside the Pod. Kubernetes does not create application routes for you: `/health/startup`, `/health/live`, and `/health/ready` must exist in your image and return a successful HTTP status when their respective check passes. If your framework exposes different paths, use those paths instead.

- **Startup** answers whether initialization has completed. While it is failing, Kubernetes holds off on running the liveness and readiness probes. If it never succeeds within the configured allowance, the container is restarted.
- **Liveness** answers whether the process can continue making progress. Repeated failures cause Kubernetes to restart the container. It should not fail merely because a remote dependency is briefly unavailable; that can create restart loops and amplify an outage.
- **Readiness** answers whether this instance can serve requests now. A failed readiness check marks the Pod not ready, so a matching Service stops sending it new traffic. The container keeps running and the kubelet continues checking it.

Keep the checks fast and bounded. A liveness endpoint should usually report local process health rather than make a chain of network calls. Readiness can account for whether the app is able to serve its intended requests, including required initialization or dependencies, but avoid making it a source of excessive load.

---

## 🛠️ Step 2: Add Probes and Resource Budgets

Save the following as `deployment.yaml`. Replace the example image with your published image and make sure its health routes match the paths in the manifest. The numbers illustrate one small API workload; they are not universal production defaults.

```yaml filename="deployment.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: checkout-api
spec:
  replicas: 2
  selector:
    matchLabels:
      app: checkout-api
  template:
    metadata:
      labels:
        app: checkout-api
    spec:
      containers:
        - name: checkout-api
          image: ghcr.io/your-org/checkout-api:1.0.0
          ports:
            - name: http-api
              containerPort: 8080
          startupProbe:
            httpGet:
              path: /health/startup
              port: http-api
            periodSeconds: 5
            timeoutSeconds: 2
            failureThreshold: 36
          livenessProbe:
            httpGet:
              path: /health/live
              port: http-api
            periodSeconds: 10
            timeoutSeconds: 2
            failureThreshold: 3
          readinessProbe:
            httpGet:
              path: /health/ready
              port: http-api
            periodSeconds: 5
            timeoutSeconds: 2
            failureThreshold: 2
          resources:
            requests:
              cpu: 250m
              memory: 256Mi
            limits:
              cpu: '1'
              memory: 512Mi
```

With this startup configuration, the app has roughly three minutes for its startup endpoint to succeed before the kubelet treats startup as failed. Once it succeeds, liveness and readiness checks begin. The thresholds and intervals should reflect observed startup time and the time your service needs to recover from transient slowdowns.

---

## 🛠️ Step 3: Understand Requests and Limits

Requests and limits have different jobs:

- **CPU request (`250m`)** is used when Kubernetes schedules Pods and influences their relative CPU share when a node is contended. `1000m` is one CPU core.
- **CPU limit (`1`)** is a ceiling enforced by CPU throttling. A container can remain running while throttling makes responses slower, so investigate latency and throttling before simply raising the limit.
- **Memory request (`256Mi`)** is used by the scheduler when placing the Pod on a node. It should reflect the application’s normal needs, with room for its runtime and workload.
- **Memory limit (`512Mi`)** is a hard boundary. If the container exceeds it, the kernel can kill a process for out-of-memory (OOM); if the main process exits, Kubernetes may restart the container according to its restart policy.

These sample values are intentionally illustrative. Observe representative startup and peak traffic, review historical usage, and leave headroom for bursts. A request set too high can leave Pods unschedulable; one set too low can lead to contention. A limit set too low can cause throttling or OOM kills. Adjust values from measurements and load tests, not from a copied template.

---

## 🛠️ Step 4: Apply and Validate the Deployment

Apply the manifest and wait for both replicas to become available:

```bash
kubectl apply -f deployment.yaml
kubectl rollout status deployment/checkout-api
kubectl get pods -l app=checkout-api
```

The rollout should complete and both Pods should show `Running` and `1/1` in the `READY` column. `Running` alone is not enough: confirm the Pods are also Ready. If your app exposes the routes through the Pod, you can forward a local port and check them directly:

```bash
kubectl port-forward deployment/checkout-api 8080:8080
```

In another terminal, request each route using the status codes your health contract defines. For a conventional HTTP probe, a successful response is a status from `200` through `399`; a missing route, connection refusal, timeout, or unsuccessful status makes the probe fail.

```bash
curl -i http://localhost:8080/health/startup
curl -i http://localhost:8080/health/live
curl -i http://localhost:8080/health/ready
```

Check probe events and configured resources when a Pod is not Ready:

```bash
kubectl describe pod -l app=checkout-api
kubectl get events --sort-by=.lastTimestamp
kubectl get pod -l app=checkout-api -o yaml
```

Look for `Unhealthy` events, connection errors, timeouts, or a path/port mismatch. A repeated restart with startup or liveness failures points to the check, application startup, or process health; a readiness failure should remove the Pod from Service traffic without restarting it. For resource symptoms, inspect `kubectl describe pod` for `OOMKilled` and restart counts. If Metrics Server is installed, `kubectl top pod -l app=checkout-api` can show current CPU and memory use, but it is not a substitute for historical metrics or a representative load test.

---

## 🛠️ Further Reading

- [Configure Liveness, Readiness and Startup Probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)
- [Resource Management for Pods and Containers](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)

---

## 🏁 Conclusion

Startup, liveness, and readiness checks describe different failure states; keeping those contracts separate prevents slow initialization or temporary dependency issues from becoming avoidable restarts. Requests guide placement, while limits constrain runtime use and can lead to CPU throttling or memory OOM kills. Before production, replace the sample endpoints and values with application-specific checks, then validate them under representative load and review the resulting metrics and events.
