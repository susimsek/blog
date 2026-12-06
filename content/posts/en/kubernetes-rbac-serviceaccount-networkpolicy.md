---
title: 'Kubernetes Workload Access and Network Security'
publishedDate: '2026-07-18'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-29'
summary: 'Create a dedicated ServiceAccount with namespace-scoped RBAC, disable unused API credentials, and restrict workload traffic with an ingress and DNS-aware egress NetworkPolicy.'
thumbnail: '/images/kubernetes-rbac-serviceaccount-networkpolicy-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'security'
    name: 'Security'
    color: 'yellow'
---

A Pod's ServiceAccount determines its Kubernetes API identity, while NetworkPolicy controls selected Pod traffic. These controls solve different problems, so a workload can have narrowly scoped API permissions and still need explicit network boundaries. This tutorial builds both in an isolated namespace and verifies what is allowed and denied.

## 🌟 What You Will Build

You will bind a dedicated `config-reader` ServiceAccount to a Role that can only read one named ConfigMap in one namespace. Separate identities for the sample web and frontend Pods will not mount API credentials because those containers do not call the Kubernetes API. A NetworkPolicy will allow frontend-to-API ingress and DNS egress from the API Pod.

The examples follow Kubernetes guidance on [RBAC least privilege](https://kubernetes.io/docs/concepts/security/rbac-good-practices/), [ServiceAccounts](https://kubernetes.io/docs/concepts/security/service-accounts/), and [NetworkPolicies](https://kubernetes.io/docs/concepts/services-networking/network-policies/). NetworkPolicy enforcement depends on the cluster's network plugin; creating the object alone does not guarantee that traffic is filtered.

## 📋 Prerequisites

- A running Kubernetes cluster and a `kubectl` context pointed at it.
- Permission to create a namespace, namespaced RBAC objects, Deployments, a Service, and NetworkPolicies. The RBAC impersonation checks also require permission to impersonate the tested ServiceAccount.
- A CNI/network plugin that enforces Kubernetes NetworkPolicy, plus permission to inspect labels on Pods and namespaces.
- Access to pull the sample `nginx` and `busybox` images.

The disposable workload images make the traffic checks self-contained. Replace them with approved, pinned images for a real deployment.

## 🛠️ Step 1: Create a Namespace and Scoped Identity

Start with a new, isolated namespace, a ConfigMap, and a dedicated identity for a component that genuinely needs to read that ConfigMap. If the namespace already exists, stop and choose a different name throughout the lab; cleanup deletes the entire namespace. The Role grants only `get` on that one named object; it does not grant list access, Secret access, or cluster-wide permissions. No wildcard permissions or `cluster-admin` access are used, and the RoleBinding connects only this namespace's Role and ServiceAccount.

```sh
kubectl create namespace rbac-netpol-demo
kubectl label namespace rbac-netpol-demo purpose=security-tutorial
```

Create the namespaced objects:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: app-settings
  namespace: rbac-netpol-demo
data:
  LOG_LEVEL: info
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: config-reader
  namespace: rbac-netpol-demo
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: read-app-settings
  namespace: rbac-netpol-demo
rules:
  - apiGroups: ['']
    resources: ['configmaps']
    resourceNames: ['app-settings']
    verbs: ['get']
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: config-reader-settings
  namespace: rbac-netpol-demo
subjects:
  - kind: ServiceAccount
    name: config-reader
    namespace: rbac-netpol-demo
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: read-app-settings
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: web
  namespace: rbac-netpol-demo
automountServiceAccountToken: false
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: frontend
  namespace: rbac-netpol-demo
automountServiceAccountToken: false
```

Save the YAML as `security-identity.yaml` and apply it:

```sh
kubectl apply -f security-identity.yaml
```

An API-calling Pod selects the scoped identity with `spec.serviceAccountName: config-reader`; automount remains at its default because this caller needs API credentials. The sample web and frontend containers do not use the Kubernetes API, so their separate ServiceAccounts disable credential automounting and receive no RoleBinding. In general, do not mount API credentials into a workload that does not call the API. Kubernetes documents this opt-out on [ServiceAccounts and Pods](https://kubernetes.io/docs/tasks/configure-pod-container/configure-service-account/); a Pod-level `automountServiceAccountToken` value takes precedence over the ServiceAccount value.

For workloads that do call the API, use a dedicated ServiceAccount and grant only the required verbs and resources. In Kubernetes v1.22 and later, automatically mounted credentials use short-lived, rotating projected tokens; older releases may use long-lived Secret-based tokens. See the [ServiceAccount version details](https://kubernetes.io/docs/concepts/security/service-accounts/) and avoid creating legacy long-lived tokens unless an integration specifically requires them.

## 🧪 Step 2: Verify the RBAC Boundary

Use `kubectl auth can-i` with the ServiceAccount identity to check both the intended grant and nearby denials. The checks are authorization queries; they do not require launching a process with the account's token.

```sh
kubectl auth can-i get configmap/app-settings \
  --as=system:serviceaccount:rbac-netpol-demo:config-reader \
  -n rbac-netpol-demo
kubectl auth can-i list configmaps \
  --as=system:serviceaccount:rbac-netpol-demo:config-reader \
  -n rbac-netpol-demo
kubectl auth can-i get secrets \
  --as=system:serviceaccount:rbac-netpol-demo:config-reader \
  -n rbac-netpol-demo
kubectl auth can-i get configmap/app-settings \
  --as=system:serviceaccount:rbac-netpol-demo:config-reader \
  -n default
```

The first result should be `yes`; the remaining three should be `no`. If the checks are forbidden rather than returning those answers, the current operator identity needs permission to impersonate the ServiceAccount. Inspect the actual binding and role with `kubectl get role,rolebinding -n rbac-netpol-demo` before proceeding.

## ▶️ Step 3: Start the Sample Workloads

The API Deployment runs NGINX behind a Service, while a minimal BusyBox Pod acts as the frontend client. Both use the API-independent accounts created above, so their Pod specs do not receive automatically mounted Kubernetes API credentials.

Save and apply this manifest as `security-workloads.yaml`:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  namespace: rbac-netpol-demo
spec:
  replicas: 1
  selector:
    matchLabels:
      app: api
  template:
    metadata:
      labels:
        app: api
    spec:
      serviceAccountName: web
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
  name: api
  namespace: rbac-netpol-demo
spec:
  selector:
    app: api
  ports:
    - name: http
      port: 80
      targetPort: 80
      protocol: TCP
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: frontend
  namespace: rbac-netpol-demo
spec:
  replicas: 1
  selector:
    matchLabels:
      app: frontend
  template:
    metadata:
      labels:
        app: frontend
    spec:
      serviceAccountName: frontend
      containers:
        - name: client
          image: busybox:1.36.1
          command: ['sh', '-c', 'sleep 3600']
```

```sh
kubectl apply -f security-workloads.yaml
kubectl rollout status deployment/api -n rbac-netpol-demo
kubectl rollout status deployment/frontend -n rbac-netpol-demo
kubectl get pods -n rbac-netpol-demo --show-labels
```

Both rollouts should complete and the Pods should show `app=api` and `app=frontend`. Those exact labels will be used by the policy; if your own workload labels differ, change the selectors to match them.

## 🛠️ Step 4: Allow Only the Required Network Paths

Before applying the policy, inspect the cluster's DNS namespace and Pod labels. The example below uses the common `kube-system` namespace and `k8s-app=kube-dns` Pod label. Distributions can label DNS Pods differently, so verify and adjust both selectors for your cluster rather than assuming they match.

```sh
kubectl get namespace kube-system --show-labels
kubectl get pods -n kube-system --show-labels
```

Apply a policy that selects only `app=api`, permits HTTP ingress from `app=frontend` Pods in this namespace, and permits DNS egress to the selected DNS Pods over UDP and TCP port 53:

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: api-ingress-and-dns-egress
  namespace: rbac-netpol-demo
spec:
  podSelector:
    matchLabels:
      app: api
  policyTypes:
    - Ingress
    - Egress
  ingress:
    - from:
        - podSelector:
            matchLabels:
              app: frontend
      ports:
        - protocol: TCP
          port: 80
  egress:
    - to:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: kube-system
          podSelector:
            matchLabels:
              k8s-app: kube-dns
      ports:
        - protocol: UDP
          port: 53
        - protocol: TCP
          port: 53
```

Save it as `api-network-policy.yaml`, then apply and inspect it:

```sh
kubectl apply -f api-network-policy.yaml
kubectl describe networkpolicy api-ingress-and-dns-egress -n rbac-netpol-demo
```

The two selectors in the DNS peer are combined: traffic must be headed to Pods with the selected label in the selected namespace. The frontend `podSelector` is also namespace-local because no `namespaceSelector` is present. Ingress and egress permissions from multiple policies are additive, so inspect every policy selecting these Pods when assessing the effective rules.

## 🧪 Step 5: Test Traffic and Remove the Demo

First test the allowed HTTP path and the DNS lookup from the selected API Pod:

```sh
kubectl exec -n rbac-netpol-demo deployment/frontend -- \
  wget -qO- -T 3 http://api/
kubectl exec -n rbac-netpol-demo deployment/api -- \
  nslookup kubernetes.default.svc.cluster.local
```

The HTTP request should return the NGINX welcome page, and the lookup should return a cluster DNS answer. Now launch a client that is not selected by the ingress rule:

```sh
kubectl run untrusted \
  --namespace rbac-netpol-demo \
  --image=busybox:1.36.1 \
  --restart=Never \
  --labels=app=untrusted \
  --command -- sleep 3600
kubectl wait --for=condition=Ready pod/untrusted -n rbac-netpol-demo --timeout=90s
kubectl exec -n rbac-netpol-demo untrusted -- wget -qO- -T 3 http://api/
```

That last request should fail or time out. If it succeeds, check that the CNI enforces NetworkPolicy, that the policy selects the API Pod, and that the frontend and DNS selectors match the live labels. A created NetworkPolicy object without an enforcing plugin has no filtering effect.

Delete the test client and then remove the namespace and all resources created by this tutorial:

```sh
kubectl delete pod untrusted -n rbac-netpol-demo --ignore-not-found
kubectl delete namespace rbac-netpol-demo
```

---

## 🏁 Conclusion

This setup keeps API authorization namespace-scoped, separates the identity that needs ConfigMap access from workloads that need no API credentials, and limits the API Pod's network paths to frontend HTTP and DNS. Before production use, verify effective RBAC and live selectors, confirm NetworkPolicy enforcement with the cluster's CNI, and replace the sample images with approved immutable image references.
