---
title: 'Kubernetes Kustomize Bases and Environment Overlays'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Build a shared Kubernetes base and development and production overlays, then render, test, and deploy their environment-specific resources.'
thumbnail: '/images/kubernetes-kustomize-environments-thumbnail.webp'
topics:
  - id: kubernetes
    name: Kubernetes
    color: blue
  - id: configuration
    name: Configuration
    color: cyan
---

Duplicating a Deployment for every environment makes small changes easy to miss. Kustomize lets us keep shared Kubernetes resources in a base and describe each environment's differences in an overlay. We will render both variants locally before applying either one.

## 🌟 What You Will Build

The base contains an NGINX Deployment, a ClusterIP Service, and a generated ConfigMap. The `dev` and `prod` overlays select a namespace and image tag, merge a non-sensitive setting, and patch the replica count. NGINX is only a convenient workload here: it does not use the example `APP_ENV` variable to change its behavior.

Kustomize transforms Kubernetes YAML; it is not a template language or a deployment controller. `kubectl kustomize` renders manifests locally, while `kubectl apply -k` renders and sends them to the API server. See the [official Kustomize guide](https://kubernetes.io/docs/tasks/manage-kubernetes-objects/kustomization/) and [generator reference](https://github.com/kubernetes-sigs/kustomize/blob/master/site/content/en/docs/Tasks/configmap_generator.md).

## 📋 Prerequisites

- A shell, `kubectl` with Kustomize support, Python 3, and PyYAML for the offline assertions. The example was checked with kubectl 1.29.7's embedded Kustomize; embedded versions vary by kubectl release. Use a compatible kubectl and server within the [supported version skew](https://kubernetes.io/releases/version-skew-policy/).
- For the optional live exercise, a disposable Kubernetes cluster with permission to create namespaces, Deployments, Services, and ConfigMaps, enough capacity for four NGINX Pods, and access to Docker Hub. This is a demonstration, not a production configuration.
- The namespace names `kustomize-demo-dev` and `kustomize-demo-prod` must be unused. Never run the create or cleanup commands against a shared or production cluster.

From an empty working directory, create the directories and the test dependency:

```bash
mkdir -p base overlays/dev overlays/prod
python3 -m venv .venv
.venv/bin/python -m pip install 'PyYAML==6.0.2'
```

All paths and commands below are relative to this directory. There are no application source files or imports: the example uses the public NGINX image and Kubernetes manifests.

## 🛠️ Step 1: Define the Shared Base

Create `base/deployment.yaml`. The selector and Pod labels must agree; keep them stable across overlays because a Deployment selector is immutable after creation.

```yaml filename="deployment.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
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
          image: nginx:1.27.4
          ports:
            - name: http
              containerPort: 80
          envFrom:
            - configMapRef:
                name: web-settings
          readinessProbe:
            httpGet:
              path: /
              port: http
```

Create `base/service.yaml`. It selects the same Pod label and exposes port 80 inside the cluster.

```yaml filename="service.yaml"
apiVersion: v1
kind: Service
metadata:
  name: web
spec:
  selector:
    app: web
  ports:
    - name: http
      port: 80
      targetPort: http
```

Create `base/kustomization.yaml`. The generator produces a ConfigMap from ordinary, non-secret values.

```yaml filename="kustomization.yaml"
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - deployment.yaml
  - service.yaml
configMapGenerator:
  - name: web-settings
    literals:
      - APP_ENV=base
      - LOG_LEVEL=info
```

By default, Kustomize adds a content hash to the generated ConfigMap's name and updates the Deployment's known reference. When its content changes, the reference in the Pod template changes too, triggering a rollout on apply. Older generated ConfigMaps are not automatically removed by a normal `kubectl apply`; plan their cleanup separately after checking they are unused.

## 🛠️ Step 2: Add the Development Overlay

Create `overlays/dev/kustomization.yaml`:

```yaml filename="kustomization.yaml"
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: kustomize-demo-dev
resources:
  - ../../base
images:
  - name: nginx
    newTag: 1.27.5
configMapGenerator:
  - name: web-settings
    behavior: merge
    literals:
      - APP_ENV=development
patches:
  - path: replicas.yaml
```

Create `overlays/dev/replicas.yaml`:

```yaml filename="replicas.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 1
```

`resources` includes the base; `images` replaces the tag of the matching image, and the strategic merge patch matches the Deployment by API version, kind, and name. The patch keeps the rest of the Deployment. Here the dev replica count happens to match the base, but making it explicit documents the intended environment. For built-in resources, strategic merge can merge named container lists; custom resources may need different patch handling and schema support.

## 🛠️ Step 3: Add the Production Overlay

Create `overlays/prod/kustomization.yaml`:

```yaml filename="kustomization.yaml"
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: kustomize-demo-prod
resources:
  - ../../base
images:
  - name: nginx
    newTag: 1.27.5
configMapGenerator:
  - name: web-settings
    behavior: merge
    literals:
      - APP_ENV=production
patches:
  - path: replicas.yaml
```

Create `overlays/prod/replicas.yaml`:

```yaml filename="replicas.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 3
```

The generator's `merge` updates `APP_ENV` while retaining `LOG_LEVEL`. Both generator entries intentionally omit their own namespace: the base and overlay generator identities must match before the overlay's namespace transformer runs. Setting `namespace` on an overlay does not create that namespace.

The image tags make the transformation visible, but tags can move. For real deployments, use a reviewed image digest, scan and update it, and give production its own resource limits, security context, availability policy, and access controls. Do not store credentials in ConfigMaps, literals, Git, or rendered manifests; use an appropriate secret management workflow and least-privilege access. Namespaces organize resources but are not a complete security boundary.

## 🧪 Step 4: Render and Test Both Variants

Render without a cluster:

```bash
kubectl kustomize overlays/dev
kubectl kustomize overlays/prod
```

Each output contains one Deployment, one Service, and one ConfigMap. The Deployment's ConfigMap reference should exactly match the generated name, including its hash. Dev has one replica and `APP_ENV=development`; prod has three and `APP_ENV=production`. Both retain `LOG_LEVEL=info` and use `nginx:1.27.5`.

Create `test_render.py` to verify those invariants against the actual rendered YAML:

```python filename="test_render.py"
import subprocess
import yaml


def check(environment, replicas, app_env):
    output = subprocess.check_output(
        ["kubectl", "kustomize", f"overlays/{environment}"], text=True
    )
    documents = list(yaml.safe_load_all(output))
    assert len(documents) == 3
    resources = {document["kind"]: document for document in documents}
    assert set(resources) == {"Deployment", "Service", "ConfigMap"}
    deployment = resources["Deployment"]
    service = resources["Service"]
    config = resources["ConfigMap"]
    namespace = f"kustomize-demo-{environment}"
    assert all(item["metadata"]["namespace"] == namespace for item in documents)
    assert deployment["spec"]["replicas"] == replicas
    pod = deployment["spec"]["template"]
    container = pod["spec"]["containers"][0]
    assert container["image"] == "nginx:1.27.5"
    assert config["metadata"]["name"].startswith("web-settings-")
    assert container["envFrom"][0]["configMapRef"]["name"] == config["metadata"]["name"]
    assert config["data"] == {"APP_ENV": app_env, "LOG_LEVEL": "info"}
    assert service["spec"]["selector"] == pod["metadata"]["labels"]
    print(f"{environment}: OK")


check("dev", 1, "development")
check("prod", 3, "production")
```

Run the checks:

```bash
.venv/bin/python test_render.py
```

Expected output:

```text
dev: OK
prod: OK
```

Rendering checks transformations, not API admission, image availability, scheduling, or application health. Run the same pinned tooling in CI, validate against the target Kubernetes version, and review the rendered diff before promotion.

## ▶️ Step 5: Apply, Verify, and Clean Up

Only on a disposable cluster, first inspect the context and confirm both namespace names are absent:

```bash
kubectl config current-context
kubectl get namespaces
```

Stop if the context or names are unexpected. Create the namespaces, then apply the overlays:

```bash
kubectl create namespace kustomize-demo-dev
kubectl create namespace kustomize-demo-prod
kubectl apply -k overlays/dev
kubectl apply -k overlays/prod
kubectl rollout status deployment/web -n kustomize-demo-dev --timeout=120s
kubectl rollout status deployment/web -n kustomize-demo-prod --timeout=120s
kubectl get deployments,services,configmaps -n kustomize-demo-dev
kubectl get deployments,services,configmaps -n kustomize-demo-prod
kubectl exec -n kustomize-demo-dev deployment/web -- printenv APP_ENV
kubectl exec -n kustomize-demo-prod deployment/web -- printenv APP_ENV
```

Both rollouts should succeed, with `1/1` and `3/3` ready replicas respectively. The final commands print `development` and `production`. If a rollout times out, inspect Pod events and image pull access before proceeding. For a real change, use `kubectl diff -k overlays/prod` against the intended context first; `diff` exits with status 1 when differences are found.

After the exercise, delete only the namespaces created for it. Namespace deletion removes all namespaced resources inside them, including any that another user added in the meantime:

```bash
kubectl delete namespace kustomize-demo-dev kustomize-demo-prod
```

---

## 🏁 Conclusion

The base now owns the shared workload, while each overlay records a small, reviewable set of environment differences. Rendering and assertions catch configuration drift before deployment, but a real release still needs cluster-side validation, controlled image provenance, and an explicit promotion and cleanup process.
