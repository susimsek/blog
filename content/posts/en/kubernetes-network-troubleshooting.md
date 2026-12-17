---
title: 'Kubernetes Network Troubleshooting from Pod to Service'
publishedDate: '2026-10-24'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
summary: 'Trace a request from a client Pod through DNS and a Service to its endpoints, then diagnose selector, port, readiness, and NetworkPolicy failures.'
thumbnail: '/images/kubernetes-network-troubleshooting-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'containerization'
    name: 'Containerization'
    color: 'orange'
---

A request that works from your laptop can still fail between Pods. Instead of changing DNS, a Service, and a NetworkPolicy at once, test each hop from the actual client and compare the results.

## 🌟 What We Will Trace

We will run an HTTP server and a client in an isolated namespace, then compare direct Pod IP, Service ClusterIP, and DNS requests. We will deliberately break the Service selector and restrict ingress, restore both, and use EndpointSlices and readiness to interpret the results. These checks follow the Kubernetes guides for [debugging Services](https://kubernetes.io/docs/tasks/debug/debug-application/debug-service/), [DNS](https://kubernetes.io/docs/tasks/administer-cluster/dns-debugging-resolution/), and [NetworkPolicy](https://kubernetes.io/docs/concepts/services-networking/network-policies/).

```mermaid
flowchart LR
  accTitle: Kubernetes network paths
  accDescr: A client Pod resolves the Service through cluster DNS and sends HTTP traffic through the Service to the web Pod; it can also reach the web Pod directly.
    Client[Client Pod] -->|DNS lookup| DNS[Cluster DNS]
    DNS -->|Service ClusterIP| Client
    Client -->|HTTP :8080| Service[Service]
    Service -->|HTTP :80| Backend[Web Pod]
    Client -->|Direct HTTP :80| Backend
```

## 📋 Prerequisites

- A disposable Kubernetes cluster with DNS, a working Pod network, and `kubectl` configured for the intended cluster. These examples use `apps/v1`, `discovery.k8s.io/v1`, and `networking.k8s.io/v1` APIs; a supported Kubernetes release and a compatible `kubectl` are recommended.
- Permission to create and delete a namespace, Deployments, Pods, Services, and NetworkPolicies, to execute commands in Pods, and to read EndpointSlices. Inspecting cluster DNS in `kube-system` may require additional read access.
- Access to pull `nginx:1.27` and `busybox:1.36`. The temporary demo uses HTTP and mutable image tags; production workloads should use approved images pinned by digest, least privilege, and TLS where appropriate.
- A network plugin that enforces Kubernetes NetworkPolicy for the policy experiment. Without one, the API may accept the policy while traffic remains allowed.

Run shell commands on your workstation; commands after `kubectl exec ... --` run inside the client container. Do not use a production namespace. If `network-lab` already exists, stop and choose another name consistently: cleanup deletes the entire namespace.

## 🛠️ Step 1: Start a Client and Backend

Create the namespace, then save the following complete manifest as `network-lab.yaml`. The server listens on container port 80. The ClusterIP Service exposes port 8080 and forwards it to the named container port `http`.

```sh
kubectl create namespace network-lab
```

```yaml filename="network-lab.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: network-lab
spec:
  replicas: 1
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      automountServiceAccountToken: false
      containers:
        - name: web
          image: nginx:1.27
          ports:
            - name: http
              containerPort: 80
          readinessProbe:
            httpGet:
              path: /
              port: http
            periodSeconds: 5
---
apiVersion: v1
kind: Service
metadata:
  name: web
  namespace: network-lab
spec:
  selector:
    app: web
  ports:
    - name: http
      port: 8080
      targetPort: http
---
apiVersion: v1
kind: Pod
metadata:
  name: client
  namespace: network-lab
  labels:
    role: client
spec:
  automountServiceAccountToken: false
  containers:
    - name: client
      image: busybox:1.36
      command: ['sh', '-c', 'sleep 36000']
```

Apply it and wait for both workloads:

```sh
kubectl apply -f network-lab.yaml
kubectl -n network-lab rollout status deployment/web --timeout=120s
kubectl -n network-lab wait --for=condition=Ready pod/client --timeout=120s
kubectl -n network-lab get pods -o wide --show-labels
```

Expect one ready `web` Pod and a ready `client`. If not, inspect `kubectl -n network-lab describe pod client` and `kubectl -n network-lab describe pods -l app=web` for scheduling, image-pull, and probe events before investigating networking. This lab intentionally runs only one backend, so deleting or restarting it changes its Pod IP.

## 🧪 Step 2: Compare Each Hop

Capture current addresses and test from the client. Run these assignments again if the backend Pod is replaced. This lab assumes a single-stack IPv4 cluster; IPv6 HTTP URLs require brackets around the address.

```sh
POD_IP=$(kubectl -n network-lab get pod -l app=web -o jsonpath='{.items[0].status.podIP}')
SERVICE_IP=$(kubectl -n network-lab get service web -o jsonpath='{.spec.clusterIP}')
printf 'Pod IP: %s\nService IP: %s\n' "$POD_IP" "$SERVICE_IP"
kubectl -n network-lab exec client -- wget -T 3 -qO- "http://${POD_IP}:80/"
kubectl -n network-lab exec client -- wget -T 3 -qO- "http://${SERVICE_IP}:8080/"
kubectl -n network-lab exec client -- nslookup web.network-lab
kubectl -n network-lab exec client -- wget -T 3 -qO- http://web.network-lab:8080/
```

All three HTTP requests should print the NGINX welcome page. DNS should return the Service ClusterIP; `nslookup` also prints the DNS server address, which is not the answer to compare. The short name `web` resolves within the client's namespace, and `web.network-lab` includes the Service namespace. A full name is `web.network-lab.svc.<cluster-domain>`; many clusters use `cluster.local`, but do not assume that suffix in every cluster.

Interpret differences, not just success or failure:

| Observation                      | Next place to inspect                                                                                           |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Pod IP fails                     | Application listener and logs, Pod readiness, source and destination policies, and Pod-to-Pod routing.          |
| Pod IP works but ClusterIP fails | Service selector, EndpointSlice conditions, `port`/`targetPort`, protocol, and the cluster's Service dataplane. |
| ClusterIP works but name fails   | DNS lookup, client `/etc/resolv.conf`, DNS Service and endpoints, and DNS traffic policy.                       |
| HTTP returns an error            | The network path reached an HTTP responder; inspect application routing, Host headers, and backend logs.        |

An HTTP response is not proof that the intended backend handled the request. Likewise, a timeout can result from several layers, and connection refusal usually means a destination actively rejected the connection or no listener accepted it. Confirm with evidence rather than treating either symptom as a unique diagnosis.

## 🧪 Step 3: Inspect Service Selection and Readiness

```sh
kubectl -n network-lab describe service web
kubectl -n network-lab get pods -l app=web --show-labels
kubectl -n network-lab get endpointslices -l kubernetes.io/service-name=web
kubectl -n network-lab describe endpointslices -l kubernetes.io/service-name=web
```

The Service selector should match the Pod label. The EndpointSlice should contain the backend Pod IP and port 80, with an endpoint whose `ready` condition is true. An endpoint can appear in a slice yet be unready, so an address alone is not enough. Normally, unready endpoints are not used for Service traffic; `publishNotReadyAddresses` changes readiness handling. Also distinguish Service port 8080 from backend port 80: `containerPort` documents the intended port and supplies the name used here, but does not open a socket.

Introduce a selector mismatch, observe it, then restore it:

```sh
kubectl -n network-lab patch service web --type=merge -p '{"spec":{"selector":{"app":"missing"}}}'
kubectl -n network-lab get endpointslices -l kubernetes.io/service-name=web
```

Repeat the second command until no backend address remains, then test and restore the selector:

```sh
kubectl -n network-lab exec client -- wget -T 3 -qO- "http://${SERVICE_IP}:8080/"
kubectl -n network-lab patch service web --type=merge -p '{"spec":{"selector":{"app":"web"}}}'
```

The failing request should exit nonzero; its exact error depends on the dataplane. EndpointSlice reconciliation is asynchronous, so after restoration repeat the inspection until the ready endpoint returns. Then repeat the Service request and expect the welcome page. A direct Pod-IP request can still work while the selector is wrong.

For a real incident, also check `kubectl -n network-lab logs deployment/web` and `kubectl -n network-lab describe pod -l app=web`. If a ready endpoint exists but the Service still fails, verify the listening address and target port, protocol, dataplane health, and node-to-node connectivity. A process bound only to loopback cannot accept requests addressed to its Pod IP. Do not assume a failed readiness probe means the Service or DNS is broken.

## 🧪 Step 4: Test NetworkPolicy

Save this policy as `network-policy.yaml`. It isolates ingress to `app: web` Pods and allows TCP port 80 only from Pods labeled `role: client` in the same namespace. It does not select or restrict client egress.

```yaml filename="network-policy.yaml"
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: web-ingress
  namespace: network-lab
spec:
  podSelector:
    matchLabels:
      app: web
  policyTypes:
    - Ingress
  ingress:
    - from:
        - podSelector:
            matchLabels:
              role: client
      ports:
        - protocol: TCP
          port: 80
```

```sh
kubectl apply -f network-policy.yaml
kubectl -n network-lab exec client -- wget -T 3 -qO- http://web.network-lab:8080/
kubectl -n network-lab label pod client role=blocked --overwrite
kubectl -n network-lab exec client -- wget -T 3 -qO- http://web.network-lab:8080/
kubectl -n network-lab label pod client role=client --overwrite
```

With enforcement and after policy propagation, the first request succeeds and the second times out or otherwise fails; after restoring the label, retry until it succeeds. DNS is not restricted by this ingress-only policy. If the blocked request succeeds, allow for propagation, then check plugin support and all policies selecting the backend. Policies are additive: another matching ingress policy may allow the connection. Existing source egress policies can also block traffic; for a Pod-to-Pod connection, applicable source egress and destination ingress must both permit it. Actual behavior around Service address translation can depend on the network implementation.

When restricting egress in a real cluster, explicitly account for DNS on both UDP and TCP port 53 as needed and verify the actual resolver path, including any node-local DNS cache. Avoid a blanket allow-all merely to make a test pass.

## 🧪 Step 5: Investigate DNS and Clean Up

If IP requests work but lookup fails, inspect the client's resolver and the cluster DNS Service and its endpoints:

```sh
kubectl -n network-lab exec client -- cat /etc/resolv.conf
kubectl -n kube-system get service kube-dns
kubectl -n kube-system get endpointslices -l kubernetes.io/service-name=kube-dns
```

The configured nameserver and search domains should match your cluster's DNS setup; node-local DNS may use a different nameserver address. If DNS endpoints are missing or unready, investigate the DNS Pods and their logs with an operator who has access. If lookup succeeds but HTTP fails, continue with Service and backend checks instead. `kubectl port-forward` is useful for inspecting a process but follows a different path and does not prove Pod-to-Service traffic works.

When finished, delete only the namespace created for this lab. This removes everything in it, including the policy:

```sh
kubectl delete namespace network-lab
```

---

## 🏁 Conclusion

The same request now gives you checkpoints at the Pod, ClusterIP, DNS, EndpointSlice, and policy layers. Start with the failing client's actual path, record what works, and use the first difference to narrow the investigation; this lab does not cover external ingress or every CNI-specific dataplane.
