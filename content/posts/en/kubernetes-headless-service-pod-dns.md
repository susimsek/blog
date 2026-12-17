---
title: 'Kubernetes Headless Services and Pod DNS'
publishedDate: '2026-11-13'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Use a headless Service and StatefulSet to discover individual Pods through DNS, inspect EndpointSlices, and understand readiness and caching.'
thumbnail: '/images/kubernetes-headless-service-pod-dns-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'kubernetes-networking'
    name: 'Kubernetes Networking'
    color: 'cyan'
---

Some applications need to find a particular peer instead of sending every connection to a shared Service address. A headless Service exposes endpoint addresses through DNS, and a StatefulSet gives each replica a stable name. This tutorial builds both and checks the resulting records from inside the cluster.

## 🌟 What You Will Build

A two-replica StatefulSet serves the default NGINX page. A headless Service selects those Pods, while a temporary BusyBox Pod queries the Service and individual Pod names. There is no persistent storage or peer protocol in this example.

A normal ClusterIP Service name resolves to a virtual Service IP. With `clusterIP: None`, the headless Service has no virtual IP: DNS returns eligible endpoint addresses instead. The client chooses an address and connects directly; DNS alone does not guarantee even distribution, retry, or application-level membership.

## 📋 Prerequisites

- A Kubernetes cluster with working cluster DNS and a `kubectl` context with permission to create a Namespace, Services, StatefulSets and Pods and read EndpointSlices.
- An unused Namespace named `dns-demo`. Cleanup deletes the entire Namespace, so do not use one containing other resources.
- Nodes able to pull `nginx:1.27` and `busybox:1.36`. The client image provides `nslookup` and `wget`; no local DNS tools are required.
- The examples assume an IPv4-capable cluster using the common `cluster.local` domain. Replace `cluster.local` in every full DNS name if your cluster uses a different domain. On IPv6-only clusters, inspect AAAA records and IPv6 addresses instead.

## 🛠️ Step 1: Create the Namespace and Workload

Create the dedicated Namespace:

```bash
kubectl create namespace dns-demo
```

Save the following as `headless.yaml` in your working directory. The Service selector matches the Pod labels, and the StatefulSet's `serviceName` points to that Service. The HTTP readiness probe prevents an unready Pod from being advertised by default.

```yaml filename="headless.yaml" {6,20}
apiVersion: v1
kind: Service
metadata:
  name: peers
spec:
  clusterIP: None
  selector:
    app: dns-web
  ports:
    - name: http
      port: 80
      targetPort: http
      protocol: TCP
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: web
spec:
  serviceName: peers
  replicas: 2
  selector:
    matchLabels:
      app: dns-web
  template:
    metadata:
      labels:
        app: dns-web
    spec:
      automountServiceAccountToken: false
      containers:
        - name: nginx
          image: nginx:1.27
          ports:
            - name: http
              containerPort: 80
          readinessProbe:
            httpGet:
              path: /
              port: http
            periodSeconds: 5
```

Apply the file and wait for both replicas:

```bash
kubectl apply -n dns-demo -f headless.yaml
kubectl rollout status -n dns-demo statefulset/web --timeout=180s
kubectl get pods -n dns-demo -l app=dns-web -o wide
```

Expect `web-0` and `web-1` to be Ready with their own Pod IPs. Image pulls, scheduling, and DNS propagation can take time. A StatefulSet normally creates replicas in ordinal order; a failing `web-0` can delay `web-1`.

## 🧪 Step 2: Inspect Service Endpoints

```bash
kubectl get service -n dns-demo peers
kubectl get endpointslices -n dns-demo -l kubernetes.io/service-name=peers -o yaml
```

The Service's `CLUSTER-IP` is `None`. In the EndpointSlice output, find the addresses and `conditions.ready` values for the two Pods. IPs vary by cluster; dual-stack clusters can have separate IPv4 and IPv6 EndpointSlices. The named Service port also creates an SRV record for `_http._tcp.peers.dns-demo.svc.cluster.local`, with a target and port for each backing Pod.

## 🧪 Step 3: Resolve and Call Individual Pods

Start a temporary client and wait until it is ready:

```bash
kubectl run dns-client -n dns-demo --image=busybox:1.36 --restart=Never --command -- sleep 3600
kubectl wait -n dns-demo --for=condition=Ready pod/dns-client --timeout=180s
```

Query the Service and each stable Pod name:

```bash
kubectl exec -n dns-demo dns-client -- nslookup peers.dns-demo.svc.cluster.local
kubectl exec -n dns-demo dns-client -- nslookup web-0.peers.dns-demo.svc.cluster.local
kubectl exec -n dns-demo dns-client -- nslookup web-1.peers.dns-demo.svc.cluster.local
kubectl exec -n dns-demo dns-client -- nslookup -type=SRV _http._tcp.peers.dns-demo.svc.cluster.local
```

The Service lookup should return the two ready Pod IPs; each Pod lookup should return its corresponding IP. Compare them with `kubectl get pods -o wide` and the EndpointSlices. The SRV response should name both Pod targets and port `80`; answer order and presentation can vary by DNS server and client. A dual-stack cluster can return both A and AAAA answers.

Connect to each Pod by name:

```bash
kubectl exec -n dns-demo dns-client -- wget -qO- http://web-0.peers.dns-demo.svc.cluster.local/
kubectl exec -n dns-demo dns-client -- wget -qO- http://web-1.peers.dns-demo.svc.cluster.local/
```

Both responses should contain the NGINX welcome page. Identical content does not itself prove which Pod answered; the DNS and EndpointSlice checks establish the address mapping. The hostname format is `<statefulset>-<ordinal>.<service>.<namespace>.svc.<cluster-domain>`.

## 🧪 Step 4: Observe Stable Names and Handle Failures

Delete one replica and let the StatefulSet recreate it:

```bash
kubectl delete pod -n dns-demo web-1
kubectl rollout status -n dns-demo statefulset/web --timeout=180s
kubectl get pods -n dns-demo -l app=dns-web -o wide
kubectl exec -n dns-demo dns-client -- nslookup web-1.peers.dns-demo.svc.cluster.local
```

The replacement is again named `web-1`; its IP may change, but is not guaranteed to. Existing connections can break, and DNS answers can remain cached. An earlier failed query can also be negatively cached after the Pod becomes ready. Retry after the DNS cache expires; applications that need prompt updates can watch the Kubernetes API with appropriately scoped permissions.

If a lookup fails, check Pod readiness and events with `kubectl describe pod -n dns-demo web-1`, then verify Service selectors, EndpointSlices, the cluster domain, and cluster DNS. If DNS works but HTTP fails, inspect network policies and connectivity. By default, unready Pods are excluded from DNS answers. `publishNotReadyAddresses: true` changes endpoint publication so peers can discover unready Pods, which can help bootstrap a clustered application but also exposes endpoints that cannot yet serve traffic. Use it only when clients handle that state; it is not enabled here.

## 🛠️ Step 5: Clean Up

Delete only the dedicated Namespace after confirming it contains no resources you need:

```bash
kubectl delete namespace dns-demo
```

This also deletes the client, Service, StatefulSet, and Pods. Remove the local `headless.yaml` file when it is no longer needed.

## 🌟 Security and References

This is an isolated HTTP demonstration, not a production deployment. A headless Service is not an access-control boundary; use TLS, application authentication, least-privilege RBAC, and appropriate NetworkPolicies enforced by your network plugin. Pin trusted images by digest, apply resource limits and a compatible security context, and assess cluster admission policies before deployment. The example disables automatic ServiceAccount token mounting on the web Pods; apply equivalent controls to diagnostic Pods in your environment.

For the authoritative details, see [DNS for Services and Pods](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/), [Headless Services](https://kubernetes.io/docs/concepts/services-networking/service/#headless-services), and [StatefulSets](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/).

---

## 🏁 Conclusion

The headless Service exposes ready endpoint addresses, while the StatefulSet supplies stable Pod DNS names. Clients still need to handle readiness, changing IPs, cached answers, and secure peer connections.
