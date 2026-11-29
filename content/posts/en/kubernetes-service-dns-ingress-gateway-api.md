---
title: 'Routing Traffic in Kubernetes: Services, DNS, Ingress, and Gateway API'
publishedDate: '2026-11-23'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-29'
summary: 'Build a namespace-scoped ClusterIP Service, resolve it through Kubernetes DNS, then route HTTP traffic with an Ingress controller or Gateway API.'
thumbnail: '/images/kubernetes-service-dns-ingress-gateway-api-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'kubernetes-networking'
    name: 'Kubernetes Networking'
    color: 'cyan'
---

A Kubernetes Service gives changing Pods a stable in-cluster address, while DNS lets other workloads find that address by name. Ingress and Gateway API solve a different problem: they describe how HTTP traffic entering a cluster reaches a Service. This tutorial builds those pieces in one dedicated Namespace and shows which controller prerequisites sit outside the manifests.

## 🌟 What You Will Build

You will run a small web Deployment behind a `ClusterIP` Service, resolve and call that Service from another Pod, and compare equivalent HTTP routing resources using Ingress and Gateway API. The Service and route resources are created in one Namespace; cluster-wide controller classes must already be provided by your platform.

## 📋 Prerequisites

- A Kubernetes cluster, a working `kubectl` context, and permission to create a Namespace and namespaced workloads.
- The `traffic-demo` Namespace must be unused and dedicated to this walkthrough; cleanup deletes the entire Namespace.
- A container runtime that can pull `nginx:stable` and `busybox:1.36`.
- Cluster DNS enabled, as it is in a standard Kubernetes cluster, for the Service discovery check.
- For the Ingress step, an installed Ingress controller and its actual `IngressClass` name. An Ingress object alone does not route traffic.
- For the Gateway API step, the Gateway API CRDs, a compatible controller, and an existing `GatewayClass` name. These are not installed by applying a `Gateway` or `HTTPRoute`.
- An HTTP endpoint exposed by your controller or environment if you want to test routing from outside the cluster.

The examples use the dedicated Namespace `traffic-demo`. Ingress and Gateway API controller installation is platform-specific, so the tutorial does not assume a particular implementation or class name.

## 🛠️ Step 1: Prepare a Dedicated Namespace

The Namespace isolates the sample Deployment, Service, Ingress, Gateway, and HTTPRoute from similarly named objects elsewhere. The Namespace itself is a cluster-level object; the application and routing resources created in the following steps are namespaced.

Create the Namespace and check that it is active:

```bash
kubectl create namespace traffic-demo
kubectl get namespace traffic-demo
```

The second command should show `traffic-demo` with status `Active`. The commands below pass `-n traffic-demo` explicitly so they do not depend on the current context's default Namespace.

## 🛠️ Step 2: Create a Deployment and ClusterIP Service

The Deployment applies the stable label `app.kubernetes.io/name: web` to its Pods. The Service selects that label; its `port` is the client-facing Service port, while `targetPort` names the port on each selected Pod.

Save this manifest as `web.yaml`:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 2
  selector:
    matchLabels:
      app.kubernetes.io/name: web
  template:
    metadata:
      labels:
        app.kubernetes.io/name: web
    spec:
      containers:
        - name: nginx
          image: nginx:stable
          ports:
            - name: http
              containerPort: 80
              protocol: TCP
---
apiVersion: v1
kind: Service
metadata:
  name: web
spec:
  type: ClusterIP
  selector:
    app.kubernetes.io/name: web
  ports:
    - name: http
      protocol: TCP
      port: 80
      targetPort: http
```

Apply it and wait for both replicas to become ready:

```bash
kubectl apply -n traffic-demo -f web.yaml
kubectl rollout status deployment/web -n traffic-demo
kubectl get pods,service -n traffic-demo -o wide
kubectl get endpointslices -n traffic-demo -l kubernetes.io/service-name=web
```

The rollout should complete with two ready Pods. The Service should have type `ClusterIP` and an assigned cluster IP; the EndpointSlice should list the ready Pod addresses. The IP can change if the Service is recreated, so clients should use its DNS name instead of saving that address.

## 🧪 Step 3: Discover and Call the Service Through DNS

Cluster DNS publishes Service records, while the Service virtual IP and its selected endpoints handle the network forwarding. A Pod in the same Namespace can use the short name `web`; a Pod in a different Namespace should qualify it as `web.traffic-demo` or `web.traffic-demo.svc`.

Start a temporary diagnostic Pod in the same Namespace and look up and call the Service:

```bash
kubectl run dns-check -n traffic-demo --rm -i --restart=Never \
  --image=busybox:1.36 -- sh -c \
  'nslookup web && nslookup web.traffic-demo.svc.cluster.local && wget -qO- http://web/'
```

The lookup should return the same cluster IP shown by `kubectl get service`, and the request should return the NGINX welcome page HTML. The default cluster domain is `cluster.local`, so the full name is commonly `web.traffic-demo.svc.cluster.local`; clusters can configure a different domain. The short name within the Service's Namespace avoids hard-coding that domain.

## 🛠️ Step 4: Route HTTP Requests with Ingress

Ingress describes HTTP host and path rules that forward matching requests to a Service. It does not install a proxy or load balancer: an Ingress controller must watch the resource, and an `IngressClass` identifies which controller handles it. Find the class available in your cluster before applying the example:

```bash
kubectl get ingressclass
```

Save this manifest as `web-ingress.yaml`, replacing `replace-with-installed-class` with the exact class name reported by your platform:

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: web
spec:
  ingressClassName: replace-with-installed-class
  rules:
    - host: web.example.test
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: web
                port:
                  number: 80
```

Apply it in the same Namespace and inspect the controller's status:

```bash
kubectl apply -n traffic-demo -f web-ingress.yaml
kubectl get ingress web -n traffic-demo -o wide
kubectl describe ingress web -n traffic-demo
```

The rule sends requests with host `web.example.test` and a path beginning with `/` to Service `web` on port 80. A working controller may publish an address in the Ingress `ADDRESS` column; some environments expose the controller address elsewhere. Point a test client at the controller's actual HTTP endpoint while preserving the host header:

```bash
CONTROLLER_ADDRESS=replace-with-controller-address
curl --fail --show-error \
  --header 'Host: web.example.test' \
  "http://${CONTROLLER_ADDRESS}/"
```

Set `CONTROLLER_ADDRESS` to the reachable IP address or hostname provided by your environment. A successful route returns the NGINX welcome page. If no controller has claimed the Ingress, or the class name is wrong, the object can exist without any traffic being routed. Creating the Ingress also does not automatically create a public DNS record for `web.example.test`.

The `networking.k8s.io/v1` Ingress API is generally available and remains supported, but Kubernetes has frozen its development and has no plans to remove it. Older Ingress beta API versions are no longer served.

## 🛠️ Step 5: Express the Route with Gateway API

Gateway API separates infrastructure ownership from application routing. A `Gateway` represents a controller-managed listener, and an `HTTPRoute` attaches host/path rules to it and names a Service backend. The current Kubernetes Gateway API overview lists the core `GatewayClass`, `Gateway`, and `HTTPRoute` `v1` APIs as stable; controller support for specific features can still differ.

Gateway API is a controller-provided successor to Ingress, not a built-in replacement that automatically converts existing resources. Ingress remains available, but its feature set is frozen; existing installations do not need to migrate solely because Gateway API exists. For a new route or a migration, compare the controller's supported features and verify parity rather than assuming the two APIs behave identically. The CRDs and a compatible Gateway controller must be installed first. `GatewayClass` is cluster-scoped, so this example does not create one; inspect the preinstalled classes and use one supported by your controller:

```bash
kubectl get gatewayclass
kubectl get crd gateways.gateway.networking.k8s.io httproutes.gateway.networking.k8s.io
```

Save the following as `web-gateway.yaml`, replacing the class placeholder with an existing `GatewayClass` name:

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: web
spec:
  gatewayClassName: replace-with-installed-class
  listeners:
    - name: http
      protocol: HTTP
      port: 80
      hostname: web.example.test
      allowedRoutes:
        namespaces:
          from: Same
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: web
spec:
  parentRefs:
    - name: web
      sectionName: http
  hostnames:
    - web.example.test
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /
      backendRefs:
        - name: web
          port: 80
```

Both objects are namespaced and are applied alongside the Service in `traffic-demo`:

```bash
kubectl apply -n traffic-demo -f web-gateway.yaml
kubectl get gateway,httproute -n traffic-demo
kubectl describe gateway web -n traffic-demo
kubectl describe httproute web -n traffic-demo
```

After reconciliation, look for `Accepted=True` on the Gateway and route, `ResolvedRefs=True` on the route, and `Programmed=True` on the Gateway when the controller reports that condition. The Gateway should receive an address or otherwise expose an endpoint according to that implementation. Send a request to that endpoint with `Host: web.example.test`:

```bash
GATEWAY_ADDRESS=replace-with-gateway-address
curl --fail --show-error \
  --header 'Host: web.example.test' \
  "http://${GATEWAY_ADDRESS}/"
```

Set `GATEWAY_ADDRESS` to the address from the Gateway status or the controller's documented endpoint. A successful request returns the same NGINX page. If a condition is absent or false, check the controller's supported API features, class name, and events before treating the route as active.

The traffic path here is client → controller-managed Gateway infrastructure and listener → matching HTTPRoute → Service `web` → selected Pods. With Ingress, the controller's proxy evaluates the Ingress rules and then forwards to the referenced Service. In both cases the Service remains the stable in-cluster backend; DNS discovery is separate from publishing an external hostname and address.

## 🧪 Step 6: Review the Results and Clean Up

The Service and DNS test are independent of HTTP ingress controllers. Ingress and Gateway API tests require their respective controller, class, and reachable endpoint. Use these checks to distinguish a Service problem from a route/controller problem:

```bash
kubectl get deployment,service,endpointslices -n traffic-demo
kubectl get ingress -n traffic-demo
kubectl get gateway,httproute -n traffic-demo
```

The Deployment should be ready, the Service should have endpoints, and configured routing resources should report controller status. Run the Ingress check when its API is in use, and the Gateway check only after its CRDs are installed. If DNS resolves but the response is unavailable, inspect the Service's EndpointSlice first; if the Service works from a Pod but external routing fails, inspect the controller and route status.

When finished, remove the dedicated tutorial Namespace and all of its namespaced resources:

```bash
kubectl delete namespace traffic-demo
```

Run that command only if `traffic-demo` contains no resources you need to keep. It does not uninstall cluster-wide controllers, CRDs, `IngressClass`, or `GatewayClass` resources.

### Official Documentation

These Kubernetes references cover Service selection, DNS discovery, Ingress behavior, and Gateway API resources and migration:

- [Services](https://kubernetes.io/docs/concepts/services-networking/service/)
- [DNS for Services and Pods](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/)
- [Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)
- [Gateway API](https://kubernetes.io/docs/concepts/services-networking/gateway/)
- [Gateway API project documentation](https://gateway-api.sigs.k8s.io/)

---

## 🏁 Conclusion

A `ClusterIP` Service and its DNS name give workloads a stable internal destination, while Ingress or Gateway API rules direct HTTP traffic from a controller-managed entry point to that Service. Before production, verify controller feature support and status, configure TLS and DNS deliberately, and add the workload's readiness, resource, and network policies.
