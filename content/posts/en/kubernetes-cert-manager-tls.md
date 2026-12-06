---
title: 'Kubernetes TLS Certificate Management with cert-manager'
publishedDate: '2026-11-15'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Issue a local self-signed certificate, then use cert-manager and ACME HTTP-01 to obtain and verify an Ingress certificate.'
thumbnail: '/images/kubernetes-cert-manager-tls-thumbnail.webp'
readingTime: '10 min read'
topics:
  - id: kubernetes
    name: Kubernetes
    color: blue
  - id: security
    name: Security
    color: yellow
---

TLS certificates expire, and manually replacing them across a cluster is easy to miss. cert-manager tracks certificate requests and renewals as Kubernetes resources. This tutorial starts with a self-signed local test, then switches the same Ingress to Let's Encrypt using ACME HTTP-01.

## 🌟 What You Will Build

A namespaced `Issuer` signs a test certificate stored in a Kubernetes Secret. An Ingress terminates TLS using that Secret and routes HTTP to an NGINX Service. You will then replace the issuer reference with a staging `ClusterIssuer`, verify domain validation, and optionally switch to a separate production issuer for a publicly trusted certificate. cert-manager manages the certificate and Secret; the Ingress controller serves the certificate and must reload changes. Traffic from the controller to the demo Service remains HTTP.

## 📋 Prerequisites

- A disposable cluster supported by [cert-manager](https://cert-manager.io/docs/installation/supported-releases/), `kubectl`, Helm 3+, `curl`, and OpenSSL. Check `kubectl config current-context` before applying anything.
- An installed Ingress controller with an `IngressClass` named `nginx`, accessible through its Service, and permission to create a namespace, workload, Ingress, Issuer, Certificate and ClusterIssuer. `kubectl get ingressclass` shows available classes. If yours has a different name, change all three `ingressClassName` values below.
- For ACME only: a real DNS name you control pointing to the controller's public address, inbound TCP ports 80 and 443, working public DNS and outbound access from the cluster to Let's Encrypt. HTTP-01 must reach the solver on port 80; a hosts-file entry or localhost alone is insufficient. Fix or remove any incorrect AAAA record too. Wildcard certificates require a different challenge, such as DNS-01.
- cert-manager v1.21.3 installed once cluster-wide, including its CRDs. If it is absent and you have cluster-admin permission, use the [official Helm installation guide](https://cert-manager.io/docs/installation/helm/) and its chart-signature verification instructions:

```bash
helm install cert-manager oci://quay.io/jetstack/charts/cert-manager \
  --version v1.21.3 --namespace cert-manager --create-namespace \
  --set crds.enabled=true
```

Check the installation before continuing:

```bash
kubectl -n cert-manager rollout status deployment/cert-manager
kubectl -n cert-manager rollout status deployment/cert-manager-webhook
kubectl -n cert-manager rollout status deployment/cert-manager-cainjector
kubectl get crd certificates.cert-manager.io
```

The deployments should become available and the CRD should exist. Do not install a second copy into a shared cluster.

## 🛠️ Step 1: Create a Self-Signed Local Example

In a new working directory, save the following as `demo.yaml`. Replace every `demo.example.com` with the same DNS name. For the local test it can be an invented name; for ACME it **must** be a real public name you control. The namespace name is dedicated to this tutorial; do not reuse an existing namespace.

```yaml filename="demo.yaml"
apiVersion: v1
kind: Namespace
metadata:
  name: tls-demo
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: tls-demo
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
      containers:
        - name: web
          image: nginx:1.27.5-alpine
          ports:
            - containerPort: 80
---
apiVersion: v1
kind: Service
metadata:
  name: web
  namespace: tls-demo
spec:
  selector:
    app: web
  ports:
    - port: 80
      targetPort: 80
---
apiVersion: cert-manager.io/v1
kind: Issuer
metadata:
  name: local-selfsigned
  namespace: tls-demo
spec:
  selfSigned: {}
---
apiVersion: cert-manager.io/v1
kind: Certificate
metadata:
  name: web-tls
  namespace: tls-demo
spec:
  secretName: web-tls
  dnsNames:
    - demo.example.com
  privateKey:
    rotationPolicy: Always
  issuerRef:
    name: local-selfsigned
    kind: Issuer
    group: cert-manager.io
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: web
  namespace: tls-demo
spec:
  ingressClassName: nginx
  tls:
    - hosts:
        - demo.example.com
      secretName: web-tls
  rules:
    - host: demo.example.com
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

```bash
kubectl apply -f demo.yaml
kubectl -n tls-demo rollout status deployment/web
kubectl -n tls-demo wait --for=condition=Ready certificate/web-tls --timeout=120s
kubectl -n tls-demo get certificate,ingress,secret
kubectl -n tls-demo get secret web-tls -o jsonpath='{.data.tls\.crt}' | openssl base64 -d -A | openssl x509 -noout -subject -issuer -dates -ext subjectAltName
```

The Certificate should be `Ready`, the Secret should exist, and the displayed SAN should contain your name. This is a self-signed certificate, **not** a publicly trusted identity. Do not expose it as production TLS or disable verification in real clients. See [self-signed issuers](https://cert-manager.io/docs/configuration/selfsigned/) and [Certificate resources](https://cert-manager.io/docs/usage/certificate/).

To exercise the local Ingress, identify its controller namespace and Service with `kubectl get svc -A`. In a separate terminal, replace `CONTROLLER_NAMESPACE` and `CONTROLLER_SERVICE` below with those values; forward the Service's HTTPS port (443 in this example):

```bash
kubectl -n CONTROLLER_NAMESPACE port-forward svc/CONTROLLER_SERVICE 8443:443
```

With the forward running, replace the name in both places below. `--resolve` sends the connection to localhost while preserving the hostname and SNI. `-k` bypasses certificate verification **only for this local self-signed test**:

```bash
curl -k --resolve demo.example.com:8443:127.0.0.1 https://demo.example.com:8443/
```

You should see the NGINX welcome page. Stop the port-forward with Ctrl+C. An Ingress controller must be running; creating an Ingress alone does not implement one.

## 🛠️ Step 2: Request a Staging ACME Certificate

Use this step only after replacing the hostname in `demo.yaml` with your real DNS name and reapplying it. Point its public A/AAAA records to the controller, and confirm that the solver can receive external HTTP on port 80. Configure firewalls and any load balancer accordingly; cert-manager also performs a self-check from within the cluster. See the [HTTP-01 guide](https://cert-manager.io/docs/configuration/acme/http01/).

Save `staging-issuer.yaml`, replacing the email with your own contact address and `nginx` if your IngressClass differs:

```yaml filename="staging-issuer.yaml"
apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata:
  name: tls-demo-staging
spec:
  acme:
    email: you@example.com
    server: https://acme-staging-v02.api.letsencrypt.org/directory
    privateKeySecretRef:
      name: tls-demo-staging-account
    solvers:
      - http01:
          ingress:
            ingressClassName: nginx
```

```bash
kubectl apply -f staging-issuer.yaml
kubectl wait --for=condition=Ready clusterissuer/tls-demo-staging --timeout=120s
kubectl -n tls-demo patch certificate web-tls --type=merge \
  -p '{"spec":{"issuerRef":{"name":"tls-demo-staging","kind":"ClusterIssuer","group":"cert-manager.io"}}}'
kubectl -n tls-demo get certificaterequests,orders,challenges
kubectl -n tls-demo describe certificate web-tls
```

The changed `issuerRef` triggers reissuance; wait until the new request completes and inspect the certificate issuer, rather than relying on an immediate `Ready` check that might still describe the old certificate. Repeat the `get` and `describe` commands while reconciliation runs, then inspect the Secret using the OpenSSL command from Step 1. The issuer should be a Let's Encrypt **staging** issuer, not the self-signed certificate. Staging still requires real public domain validation, but its certificates are deliberately untrusted by normal clients. Never add its root to a general-purpose trust store. See [Let's Encrypt staging](https://letsencrypt.org/docs/staging-environment/).

If issuance stalls, run `kubectl -n tls-demo describe order` and `kubectl -n tls-demo describe challenge`, and inspect `kubectl -n tls-demo get ingress,svc,pods`. Check DNS, port 80, ingress class, load balancer rules, controller logs and the challenge's reported reason. Temporary solver resources are normal while a challenge is active.

## 🧪 Step 3: Switch to a Publicly Trusted Certificate

Only after staging succeeds, save `production-issuer.yaml` with your actual contact email and ingress class. This creates a separate ACME account Secret from staging:

```yaml filename="production-issuer.yaml"
apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata:
  name: tls-demo-production
spec:
  acme:
    email: you@example.com
    server: https://acme-v02.api.letsencrypt.org/directory
    privateKeySecretRef:
      name: tls-demo-production-account
    solvers:
      - http01:
          ingress:
            ingressClassName: nginx
```

```bash
kubectl apply -f production-issuer.yaml
kubectl wait --for=condition=Ready clusterissuer/tls-demo-production --timeout=120s
kubectl -n tls-demo patch certificate web-tls --type=merge \
  -p '{"spec":{"issuerRef":{"name":"tls-demo-production","kind":"ClusterIssuer","group":"cert-manager.io"}}}'
kubectl -n tls-demo get certificaterequests,orders,challenges
kubectl -n tls-demo describe certificate web-tls
```

Wait for the new CertificateRequest and Order to succeed and for the Secret's certificate issuer to change from staging to production. Then test from a machine outside the cluster, using your real hostname:

```bash
curl --fail --show-error --verbose https://demo.example.com/
```

The normal trust and hostname checks must pass and the response should contain the NGINX welcome page. A failed verification is a failure, not a reason to add `-k`. Check that the controller serves the new Secret and that DNS reaches the intended controller. Production issuance is subject to [rate limits](https://letsencrypt.org/docs/rate-limits/).

## 🛠️ Step 4: Operate and Clean Up

cert-manager schedules renewal and updates the Secret; keep DNS and HTTP-01 routing working for future renewals, and alert on expiry and failed issuance. Confirm your controller reloads Secret changes and monitor the certificate actually served to clients. Restrict Secret access with RBAC, enable encryption at rest where available, protect backups and ACME account keys, and avoid committing private keys. A cluster-scoped issuer can be referenced across namespaces, so apply appropriate authorization and issuance policies. For internal-only names, use a suitable private CA and distribute trust securely instead of expecting public ACME issuance.

Delete only the tutorial resources when finished. This removes the namespace and its Secret; the account Secrets live in cert-manager's cluster resource namespace, normally `cert-manager`. Delete them only if these names were created for this tutorial and are not shared. Removing a Secret or issuer does not revoke an already issued certificate.

```bash
kubectl delete namespace tls-demo
kubectl delete clusterissuer tls-demo-staging tls-demo-production --ignore-not-found
kubectl -n cert-manager delete secret tls-demo-staging-account tls-demo-production-account --ignore-not-found
```

Leave the shared cert-manager installation and Ingress controller in place. If their cluster resource namespace differs, locate the account Secrets there. Remove tutorial DNS records and load-balancer resources only if you created them exclusively for this exercise.

---

## 🏁 Conclusion

You used a self-signed certificate for a local test, then demonstrated ACME staging and production issuance for an Ingress. Public trust depends on real domain validation and correct serving configuration; ongoing renewal also depends on reachable challenge routing and operational monitoring.
