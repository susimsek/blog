---
title: 'Configuring Kubernetes Workloads'
publishedDate: '2026-07-19'
category:
  id: programming
  name: Programming
updatedDate: '2026-11-29'
summary: 'Separate ordinary settings from credentials, scope Kubernetes resources with namespaces, and verify how environment variables and mounted files receive updates.'
thumbnail: '/images/kubernetes-configmap-secret-namespace-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'configuration'
    name: 'Configuration'
    color: 'cyan'
  - id: 'security'
    name: 'Security'
    color: 'yellow'
---

Applications need different settings in development and production, while credentials must stay out of source control. Kubernetes provides ConfigMaps for non-confidential configuration, Secrets for sensitive values, and Namespaces to scope namespaced objects. This tutorial creates each resource and checks how a Pod consumes and refreshes them.

## 🌟 What You Will Build

You will create a `demo` Namespace, store regular settings in a ConfigMap, and create a Secret from a temporary local file that is never placed in the repository. A Deployment will read configuration from environment variables and mounted files, while the Secret is mounted read-only.

## 📋 Prerequisites

- A Kubernetes cluster you can administer for this tutorial and a working `kubectl` context.
- `kubectl` installed and configured to reach that cluster.
- A terminal with `mktemp`, `chmod`, and `read` available.
- A non-production token for the Secret exercise; do not use a real credential in a shared or demonstration cluster.
- An unused `demo` namespace. If it already exists, choose another name throughout the example rather than changing or deleting someone else's resources.

## 🛠️ Step 1: Create a Namespace

Namespaces group namespaced resources within a cluster. ConfigMaps, Secrets, Pods, and Deployments belong to one Namespace; a Pod cannot directly reference a ConfigMap or Secret from another Namespace. Namespaces help organize access policies and quotas, but a Namespace alone is not a security boundary.

Create a dedicated Namespace and confirm it exists:

```bash
kubectl create namespace demo
kubectl get namespace demo
```

The second command should show `demo` with the `Active` status. Use `-n demo` on subsequent commands so the target Namespace is explicit; without it, `kubectl` uses the current context's default Namespace.

## 🛠️ Step 2: Store Non-Sensitive Settings in a ConfigMap

A ConfigMap holds non-confidential key-value settings or small configuration files. Keep passwords, tokens, private keys, and other credentials out of it.

Save the following as `config.yaml`:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: app-settings
data:
  APP_MODE: 'development'
  LOG_LEVEL: 'info'
  app.properties: |
    feature.audit=true
    request.timeout-seconds=5
```

Apply it to the `demo` Namespace and check the object metadata:

```bash
kubectl apply -n demo -f config.yaml
kubectl get configmap app-settings -n demo
```

The ConfigMap should appear in the output. Its `data` values are configuration, not an appropriate place for secrets.

## 🛠️ Step 3: Create a Secret Without Saving Its Value in the Repository

This example reads a test token without echoing it, writes it to a temporary directory outside the repository, creates a Secret from the file, and removes the local copy. The token is not included in the command history or a committed manifest.

Run these commands in Bash or Zsh:

```bash
secret_dir="$(mktemp -d)"
chmod 700 "$secret_dir"
printf 'Test API token (input hidden): '
IFS= read -r -s APP_TOKEN
printf '\n'
printf '%s' "$APP_TOKEN" > "$secret_dir/api-token"
unset APP_TOKEN

kubectl create secret generic app-credentials \
  --from-file=api-token="$secret_dir/api-token" \
  --namespace=demo \
  --dry-run=client -o yaml | kubectl apply -f -

rm -f "$secret_dir/api-token"
rmdir "$secret_dir"
kubectl get secret app-credentials -n demo
```

The final command should show the Secret's name and type, not its value. Keep real credentials out of manifests and logs. If the application only accepts environment variables, a container can reference one key with `secretKeyRef`; prefer a read-only Secret volume when the application supports file-based credentials, and never print the value while testing:

```yaml
env:
  - name: API_TOKEN
    valueFrom:
      secretKeyRef:
        name: app-credentials
        key: api-token
```

## 🛠️ Step 4: Consume the ConfigMap and Secret

The following Deployment demonstrates both common ConfigMap delivery modes: `envFrom` sets environment variables, and a ConfigMap volume exposes the properties file. The Secret is mounted read-only so its value is not printed in the terminal.

Save this as `app.yaml`:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: config-demo
spec:
  replicas: 1
  selector:
    matchLabels:
      app: config-demo
  template:
    metadata:
      labels:
        app: config-demo
    spec:
      containers:
        - name: nginx
          image: nginx:stable
          envFrom:
            - configMapRef:
                name: app-settings
          volumeMounts:
            - name: app-config
              mountPath: /etc/app-config
              readOnly: true
            - name: app-secret
              mountPath: /var/run/app-secrets
              readOnly: true
      volumes:
        - name: app-config
          configMap:
            name: app-settings
        - name: app-secret
          secret:
            secretName: app-credentials
```

Apply the Deployment and wait for its Pod:

```bash
kubectl apply -n demo -f app.yaml
kubectl rollout status deployment/config-demo -n demo
kubectl get pods -n demo
```

The rollout should complete and the Pod should be `Running` and `1/1` ready. Check the non-sensitive environment value and ConfigMap file, then test only that the Secret file exists and is non-empty:

```bash
kubectl exec -n demo deployment/config-demo -- printenv APP_MODE
kubectl exec -n demo deployment/config-demo -- cat /etc/app-config/app.properties
kubectl exec -n demo deployment/config-demo -- sh -c 'test -s /var/run/app-secrets/api-token && echo "Secret file mounted"'
```

Expect `development`, the two properties, and `Secret file mounted`. The `nginx` container is only a convenient running Pod for this exercise; a real application must read these paths or environment variables itself.

## 🛠️ Step 5: Protect Secrets and Understand Updates

:::warning
Base64 is an encoding format, not encryption. A Secret's values may be exposed to anyone who can read that Secret, and Kubernetes does not encrypt Secret data in etcd by default. Restrict `get`, `list`, and `watch` access with least-privilege RBAC, enable encryption at rest on the cluster, and consider an external secret manager for production. Mount Secret volumes read-only and avoid exposing credential values through logs, shell output, or application diagnostics.
:::

Updates reach a running application differently depending on how it consumes the value:

- Environment variables are set when a container starts. Editing a ConfigMap or Secret does not change the environment of an existing process; recreate the Pods to load new values.
- ConfigMap and Secret volumes are refreshed eventually by Kubernetes, but not synchronously. The application must reread or reload the files. A volume mounted with `subPath` does not receive updates.
- Applications that cannot reload mounted files need a controlled restart after a configuration or credential rotation.

For example, after changing an environment-based value, restart the Deployment and check that the rollout finishes:

```bash
kubectl rollout restart deployment/config-demo -n demo
kubectl rollout status deployment/config-demo -n demo
```

The new Pod receives the current ConfigMap and Secret values. Use your application's own safe health check to confirm it reloaded configuration; do not validate a Secret by printing its contents.

### Official Documentation

These Kubernetes references describe the resource scope, data delivery, and Secret security controls:

- [ConfigMaps](https://kubernetes.io/docs/concepts/configuration/configmap/)
- [Secrets](https://kubernetes.io/docs/concepts/configuration/secret/)
- [Namespaces](https://kubernetes.io/docs/concepts/overview/working-with-objects/namespaces/)
- [Secret good practices](https://kubernetes.io/docs/concepts/security/secrets-good-practices/)
- [Encrypting Secret data at rest](https://kubernetes.io/docs/tasks/administer-cluster/encrypt-data/)
- [RBAC authorization](https://kubernetes.io/docs/reference/access-authn-authz/rbac/)

When finished, remove the namespace only if you created it for this exercise. This also deletes the sample Deployment, ConfigMap, and Secret:

```bash
kubectl delete namespace demo
```

---

## 🏁 Conclusion

This setup separates ordinary settings from credentials, scopes both to an explicit Namespace, and makes their delivery paths testable. Before production, restrict Secret access with least-privilege RBAC and configure encryption at rest or an external secret provider.
