---
title: 'Kubernetes First Steps: Deploy Your First App to a Local Cluster'
publishedDate: '2026-11-23'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-29'
summary: 'Create a local kind cluster, deploy an NGINX app with a Deployment and ClusterIP Service, test it with port-forward, and clean up.'
thumbnail: '/images/kubernetes-kind-first-app-thumbnail.webp'
readingTime: '5 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'containerization'
    name: 'Containerization'
    color: 'orange'
  - id: 'beginner-guide'
    name: 'Beginner Guide'
    color: 'pink'
---

A local Kubernetes cluster is a practical place to learn how workloads and networking fit together, without creating cloud resources. In this tutorial, you will run a small NGINX application on kind, expose it inside the cluster with a ClusterIP Service, and reach it from your computer with port forwarding. You will also remove the cluster when you are done.

---

## 🌟 What You'll Build

The Deployment will keep two NGINX Pods running, while a Service provides a stable address for traffic to those Pods. A ClusterIP Service is reachable from within the cluster, not directly from your host; `kubectl port-forward` creates a temporary local path for the test.

## 📋 Prerequisites

- A container runtime supported by kind, such as Docker or Podman, installed and running.
- `kind` and `kubectl` installed and available in your terminal.
- `curl` available for the HTTP check.

kind can detect Docker, Podman, or nerdctl automatically. Rootless Podman needs additional setup; see kind's [rootless guide](https://kind.sigs.k8s.io/docs/user/rootless/).

## ▶️ Step 1: Create a Local Cluster

Create a named cluster and wait up to 60 seconds for its control plane to become ready:

```bash
kind create cluster --name first-app --wait 60s
```

kind configures a `kubectl` context named `kind-first-app`. Confirm that it points to the new cluster and that its node is ready:

```bash
kubectl cluster-info --context kind-first-app
kubectl get nodes --context kind-first-app
```

The cluster-info command should return control-plane details, and the node should eventually show `Ready`. If the node is still starting, give it a little longer and run `kubectl get nodes --context kind-first-app` again. The remaining commands use the current context, so explicitly select the new cluster before applying resources:

```bash
kubectl config use-context kind-first-app
```

This changes the current context for subsequent `kubectl` commands. Switch back to your previous context after the lab if needed.

## 🛠️ Step 2: Define a Deployment and Service

Save the following as `app.yaml`. The Deployment selector must match the labels on its Pod template; the Service uses that same label to find the Pods it should route to.

```yaml filename="app.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: hello-nginx
spec:
  replicas: 2
  selector:
    matchLabels:
      app: hello-nginx
  template:
    metadata:
      labels:
        app: hello-nginx
    spec:
      containers:
        - name: nginx
          image: nginx:stable-alpine
          ports:
            - name: http
              containerPort: 80
              protocol: TCP
---
apiVersion: v1
kind: Service
metadata:
  name: hello-nginx
spec:
  type: ClusterIP
  selector:
    app: hello-nginx
  ports:
    - name: http
      protocol: TCP
      port: 80
      targetPort: http
```

The Service's `targetPort` refers to the named container port. Its `port` is the port clients use on the Service, so both the Service and the NGINX container listen on port 80 here.

## ▶️ Step 3: Apply the Manifest and Check the Workload

Apply both resources and wait for the Deployment rollout to finish:

```bash
kubectl apply -f app.yaml
kubectl rollout status deployment/hello-nginx --timeout=120s
```

Inspect the Deployment, Pods, and Service:

```bash
kubectl get deployment hello-nginx
kubectl get pods -l app=hello-nginx
kubectl get service hello-nginx
```

The Deployment should report two available replicas, both selected Pods should reach `Running`, and the Service should have a ClusterIP. If the Pods do not become ready, inspect their events and container output with `kubectl describe pod <pod-name>` and `kubectl logs <pod-name>`.

## 🧪 Step 4: Forward a Local Port and Test HTTP

Start a temporary tunnel from local port 8080 to port 80 on the Service:

```bash
kubectl port-forward service/hello-nginx 8080:80
```

Leave that command running, open a second terminal, and request the NGINX welcome page:

```bash
curl --fail --silent --show-error http://127.0.0.1:8080/ | grep -F 'Welcome to nginx!'
```

The command should print a line containing `Welcome to nginx!`. Stop port forwarding with Ctrl+C when the check is complete. The tunnel is temporary and does not change the Service's ClusterIP type.

## 🛠️ Step 5: Clean Up and Continue Learning

To remove only the two Kubernetes resources and keep the cluster, run `kubectl delete -f app.yaml`. To remove this tutorial's entire local cluster, stop any port-forward command and run:

```bash
kind delete cluster --name first-app
```

kind should report that the `first-app` cluster is being deleted. This removes the cluster and its workloads from the local container runtime.

### Further Reading

These official references cover the cluster lifecycle and the Kubernetes resources used in this walkthrough.

- [kind Quick Start](https://kind.sigs.k8s.io/docs/user/quick-start/)
- [kind with Rootless Podman](https://kind.sigs.k8s.io/docs/user/rootless/)
- [Kubernetes Workloads](https://kubernetes.io/docs/concepts/workloads/)
- [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)
- [Services](https://kubernetes.io/docs/concepts/services-networking/service/)
- [`kubectl port-forward` reference](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_port-forward/)

---

## 🏁 Conclusion

You have deployed a two-Pod workload, routed to it through a ClusterIP Service, and verified the response without exposing a public endpoint. Before adapting this pattern for production, add application-appropriate readiness and liveness probes and set resource requests and limits based on observed usage.
