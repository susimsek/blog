---
title: 'Kubernetes Secret Management with External Secrets Operator and Vault'
publishedDate: '2026-11-23'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Connect External Secrets Operator to Vault with Kubernetes authentication, a least-privilege KV v2 policy, and a refreshable Kubernetes Secret.'
thumbnail: '/images/kubernetes-external-secrets-operator-vault-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'security'
    name: 'Security'
    color: 'yellow'
---

Kubernetes Secrets provide a standard way to deliver credentials to workloads, but they are not an external source of truth and are not encrypted at rest by default. External Secrets Operator (ESO) can reconcile selected values from HashiCorp Vault into a namespaced Kubernetes Secret. This tutorial connects those pieces without placing a Vault token or application password in a manifest.

## 🌟 What You Will Build

Vault will hold one KV v2 record, and a Vault Kubernetes-auth role will allow one ServiceAccount in one namespace to read only that record. ESO will use that identity through a `SecretStore`, then an `ExternalSecret` will map two Vault properties into a Kubernetes Secret. The Secret is refreshed on a schedule; ESO does not push an instantaneous change into the application.

The design follows the [ESO Vault provider](https://external-secrets.io/latest/provider/hashicorp-vault/) and [ExternalSecret API](https://external-secrets.io/latest/api/externalsecret/). A Kubernetes Secret is still stored in the cluster, so enable [encryption at rest](https://kubernetes.io/docs/tasks/administer-cluster/encrypt-data/) and apply [Secret security practices](https://kubernetes.io/docs/concepts/security/secrets-good-practices/) separately.

## 📋 Prerequisites

- A Kubernetes cluster, `kubectl`, and permission to create a namespace and namespaced resources.
- External Secrets Operator installed with its CRDs, following the [official installation guide](https://external-secrets.io/latest/introduction/getting-started/).
- The ESO controller must be allowed to create a `serviceaccounts/token` for `payments/eso-vault-reader`. If broad token-creation permission is disabled, delegate it to the controller for that ServiceAccount as described in [ESO's security guidance](https://external-secrets.io/latest/guides/security-best-practices/).
- A reachable Vault endpoint with the KV v2 engine enabled at the `secret/` mount.
- Vault's Kubernetes auth method enabled and configured for this cluster: Vault must reach the Kubernetes API, trust its CA, and have a TokenReview identity authorized to review service-account tokens. Keep the reviewer credential in Vault's deployment configuration, not in this repository.
- A Vault CLI session authorized to create a narrowly scoped policy and auth role. Use non-production test data for this walkthrough.
- An unused `payments` namespace and unused Vault policy `payments-read`, auth role `payments-reader`, and KV path `secret/payments/api`. The commands write to those Vault names and can overwrite existing data or configuration.

## 🛠️ Step 1: Create the Workload Identity

Use a namespaced `SecretStore` and a dedicated ServiceAccount for this integration. Vault will bind its role to both the account name and namespace, so another namespace cannot reuse the same identity accidentally.

```sh
kubectl create namespace payments
kubectl -n payments create serviceaccount eso-vault-reader
```

Vault's Kubernetes auth configuration must validate tokens through the cluster's TokenReview API. The identity Vault uses for TokenReview needs the `system:auth-delegator` permission; in common installations this is the Vault server's reviewer identity, not an application credential. Follow the [Vault Kubernetes auth configuration guide](https://developer.hashicorp.com/vault/docs/auth/kubernetes) for the cluster-specific API address, CA, and reviewer setup.

## 🛠️ Step 2: Limit Vault Access to One Record

Create a policy that grants read access to the KV v2 data endpoint for this application only. KV v2 uses `/data/` in its policy API path even though clients address the secret as `payments/api`.

Save this as `payments-read.hcl` outside the repository if your workflow stores operational files there:

```hcl
path "secret/data/payments/api" {
  capabilities = ["read"]
}
```

Write the policy and create a role bound to the ServiceAccount from Step 1:

```sh
vault policy write payments-read payments-read.hcl
vault write auth/kubernetes/role/payments-reader \
  bound_service_account_names=eso-vault-reader \
  bound_service_account_namespaces=payments \
  audience=vault \
  policies=payments-read \
  ttl=1h
```

This example uses the `vault` token audience. Keep the audience in the Vault role aligned with the audience requested in the ESO manifest, and check the compatibility notes for your Vault version in the [auth method documentation](https://developer.hashicorp.com/vault/docs/auth/kubernetes). Add no wildcard paths or broad policies. Put only dummy values in this walkthrough's sample record:

```sh
vault kv put secret/payments/api \
  username=demo-user \
  password=replace-with-a-test-value
```

For KV v2, the mount name is `secret`, and the secret path passed to `vault kv put` is `payments/api`. If the engine is mounted somewhere else, update the mount and policy path consistently.

## 🧪 Step 3: Configure the ESO SecretStore

The `SecretStore` is namespace-scoped, so only `ExternalSecret` resources in `payments` can refer to it. Its `serviceAccountRef` asks ESO to obtain a token for the account whose name and namespace are bound in Vault.

Save as `vault-store.yaml`, replacing the example host with your Vault HTTPS address:

```yaml
apiVersion: external-secrets.io/v1
kind: SecretStore
metadata:
  name: vault-backend
  namespace: payments
spec:
  provider:
    vault:
      server: 'https://vault.example.com:8200'
      path: secret
      version: v2
      auth:
        kubernetes:
          mountPath: kubernetes
          role: payments-reader
          serviceAccountRef:
            name: eso-vault-reader
            audiences:
              - vault
```

Apply it and inspect its status:

```sh
kubectl apply -f vault-store.yaml
kubectl describe secretstore vault-backend -n payments
```

The store should report `Ready=True`. If Vault uses a private certificate authority, configure the provider's CA trust as documented by ESO instead of disabling TLS verification. Do not switch to a long-lived root token as a shortcut.

A `ClusterSecretStore` can be referenced across namespaces, unlike this `SecretStore`. If you choose one, the ServiceAccount reference must identify its namespace, and you must deliberately constrain which namespaces can use the store. A cluster-scoped reference does not make Vault policy isolation unnecessary; keep the Vault role and policy limited to the intended trust boundary.

## 🛠️ Step 4: Map Vault Fields into a Kubernetes Secret

An `ExternalSecret` selects the store, target Secret, and source properties. `creationPolicy: Owner` makes the generated Secret lifecycle follow this `ExternalSecret`; `deletionPolicy: Retain` keeps the target data if the remote record is removed. Set these policies intentionally for your application's recovery requirements.

Save as `payments-external-secret.yaml`:

```yaml
apiVersion: external-secrets.io/v1
kind: ExternalSecret
metadata:
  name: payments-api
  namespace: payments
spec:
  refreshPolicy: Periodic
  refreshInterval: 1m
  secretStoreRef:
    name: vault-backend
    kind: SecretStore
  target:
    name: api-credentials
    creationPolicy: Owner
    deletionPolicy: Retain
  data:
    - secretKey: username
      remoteRef:
        key: payments/api
        property: username
    - secretKey: password
      remoteRef:
        key: payments/api
        property: password
```

Apply and check reconciliation:

```sh
kubectl apply -f payments-external-secret.yaml
kubectl get externalsecret payments-api -n payments
kubectl describe externalsecret payments-api -n payments
kubectl describe secret api-credentials -n payments
```

The `ExternalSecret` should become ready and the target Secret should list `username` and `password` data keys. `describe secret` shows key names and sizes, not values. Avoid printing or logging credential values while testing.

## 🧪 Step 5: Verify Secret Rotation

Change the test value in Vault, then wait for the configured refresh interval and the next ESO reconciliation:

```sh
vault kv put secret/payments/api \
  username=demo-user \
  password=rotated-test-value
kubectl get externalsecret payments-api -n payments
kubectl describe externalsecret payments-api -n payments
```

After a successful refresh, ESO updates the Kubernetes Secret. That does not guarantee the process has adopted the new value. A container reading a Secret as an environment variable needs a restart; a Secret volume is updated eventually, but the application must reread the file. A `subPath` mount does not receive Secret volume updates. Use a controlled rollout or an established reload mechanism, and coordinate the interval with your credential rotation window.

To verify this dummy value without printing it, compare the encoded Secret field with the expected test value after reconciliation:

```sh
ENCODED_PASSWORD=$(kubectl get secret api-credentials -n payments -o jsonpath='{.data.password}')
test "$ENCODED_PASSWORD" = "$(printf %s 'rotated-test-value' | base64 | tr -d '\n')" && echo 'Rotation verified'
unset ENCODED_PASSWORD
```

Run this only with the sample value, not real credentials. If it does not print `Rotation verified`, wait for reconciliation and check the `ExternalSecret` condition and refresh time. This verifies the Kubernetes Secret, not application reload; no application is deployed in this lab.

## 🧪 Step 6: Diagnose Reconciliation Failures

Start with `kubectl describe secretstore` and `kubectl describe externalsecret`; inspect condition messages and namespace events before changing permissions. A Vault connection error usually points to DNS, network policy, endpoint URL, or TLS CA trust. An authentication error calls for checking the auth mount path, role name, bound ServiceAccount and namespace, token audience, and Vault's TokenReview configuration.

If token creation is denied, check the ESO controller's scoped `serviceaccounts/token` permission. If authentication succeeds but the read is denied, compare the Vault policy path with the KV mount and confirm that KV v2 uses `secret/data/payments/api` in the policy. If ESO reports a missing property, check the spelling of `remoteRef.property` and the source record's field names. A target that appears stale may simply be waiting for `refreshInterval`; also check that the target Secret is not immutable. Do not solve any of these failures by granting `list` or wildcard access unless the application genuinely requires it.

When finished, delete the dedicated `payments` namespace only if it contains no other resources. This removes its `ExternalSecret` and owned Secret, but does not remove the Vault test record, role, or policy. Remove those separately under your Vault cleanup procedure after confirming they are not shared.

---

## 🏁 Conclusion

This integration keeps Vault as the credential source, uses Kubernetes auth to restrict ESO to a single ServiceAccount, and reconciles only selected KV v2 fields into a namespaced Secret. Before production, enable Kubernetes Secret encryption at rest, audit Secret-reading RBAC, and test a complete credential rotation—including how the application reloads the value—under your actual Vault and cluster policies.
