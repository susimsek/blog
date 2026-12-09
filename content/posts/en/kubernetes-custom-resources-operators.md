---
title: 'Kubernetes CRDs and Operators: From Custom Resource to Controller'
publishedDate: '2026-07-22'
updatedDate: '2026-11-26'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Define a validated Kubernetes API with a CRD, create a custom resource, and see what a controller must reconcile.'
thumbnail: '/images/kubernetes-custom-resources-operators-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
---

A CustomResourceDefinition (CRD) lets you extend the Kubernetes API with a type that fits your platform. It gives the API server a schema and a place to store instances, but it does not make those instances perform work. This tutorial defines a small `CacheCluster` API, submits one resource, and separates that API layer from the controller an operator would need.

## 🌟 What You Will Learn

You will register a namespaced `CacheCluster` kind, constrain its `spec` with an OpenAPI schema, and verify that Kubernetes rejects an invalid value. You will also trace the boundary between a custom resource and reconciliation: the API server stores the requested state, while a controller must observe it and make the cluster match it. Kubernetes documents CRDs as an API extension mechanism, not as workload implementations ([custom resources](https://kubernetes.io/docs/concepts/extend-kubernetes/api-extension/custom-resources/)).

## 📋 Prerequisites

- A disposable Kubernetes cluster and a `kubectl` context with permission to create namespaces and cluster-scoped CustomResourceDefinitions.
- A Bash-compatible terminal and a `kubectl` version compatible with the cluster.
- No existing `cacheclusters.platform.example.com` CRD. The name is cluster-scoped; do not replace a definition owned by another application.

This lab adds a cluster-wide API type and a namespace. It does not install an operator or create cache workloads. Use a test cluster, and remove only the resources created for this lab.

## 🛠️ Step 1: Check the Cluster and Choose an Unused CRD Name

Confirm the target before creating cluster-scoped resources. If the CRD already exists, stop and choose another API group and matching names throughout both manifests rather than modifying an existing definition.

```bash
kubectl config current-context
kubectl get nodes
kubectl get crd cacheclusters.platform.example.com
```

The last command should report `NotFound`. If it prints an existing CRD, do not continue with this name. Create a namespace dedicated to this example:

```bash
kubectl create namespace crd-operator-lab
```

The expected result is `namespace/crd-operator-lab created`. If that namespace already exists, inspect it or select a different namespace and update the example manifest before continuing.

## 🛠️ Step 2: Define the Custom API and Its Validation Rules

Save the following as `cachecluster-crd.yaml`. The API group and plural resource name form the CRD name, `cacheclusters.platform.example.com`. The structural schema makes `spec` an object, requires both fields, restricts `engine` to two values, and limits `replicas` to 1–5. With `apiextensions.k8s.io/v1`, a structural OpenAPI schema is required; the API server uses it to validate custom objects on create and update ([CRD schema reference](https://kubernetes.io/docs/tasks/extend-kubernetes/custom-resources/custom-resource-definitions/)).

```yaml filename="cachecluster-crd.yaml"
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: cacheclusters.platform.example.com
spec:
  group: platform.example.com
  scope: Namespaced
  names:
    plural: cacheclusters
    singular: cachecluster
    kind: CacheCluster
    shortNames:
      - cc
  versions:
    - name: v1
      served: true
      storage: true
      schema:
        openAPIV3Schema:
          type: object
          required:
            - spec
          properties:
            spec:
              type: object
              required:
                - engine
                - replicas
              properties:
                engine:
                  type: string
                  enum:
                    - redis
                    - valkey
                replicas:
                  type: integer
                  minimum: 1
                  maximum: 5
```

Apply the definition and wait for the API server to publish it:

```bash
kubectl apply -f cachecluster-crd.yaml
kubectl wait --for=condition=Established --timeout=60s \
  crd/cacheclusters.platform.example.com
kubectl api-resources --api-group=platform.example.com
```

The wait should finish with `condition met`. API discovery should list `cacheclusters` with kind `CacheCluster`, namespaced scope, and API version `v1`. This means the API type is registered; it does not mean a controller is running.

## 🧪 Step 3: Create and Inspect a Custom Resource

Save this instance as `cachecluster.yaml`. It uses the API group, version, and kind declared in the CRD, and asks for three Valkey replicas in the lab namespace.

```yaml filename="cachecluster.yaml"
apiVersion: platform.example.com/v1
kind: CacheCluster
metadata:
  name: session-cache
  namespace: crd-operator-lab
spec:
  engine: valkey
  replicas: 3
```

Apply it and inspect the stored object:

```bash
kubectl apply -f cachecluster.yaml
kubectl get cacheclusters -n crd-operator-lab
kubectl get cachecluster session-cache -n crd-operator-lab -o yaml
```

Kubernetes should report that the resource was created, and the list should contain `session-cache`. The returned object should retain `engine: valkey` and `replicas: 3` under `spec`. The API server stores this desired state; it does not infer that it should create a StatefulSet or any Pods.

Now submit a value outside the schema using a server-side dry run. This command is expected to fail validation, so do not interpret its non-zero exit status as a lab setup failure:

```bash
kubectl apply --dry-run=server -f - <<'EOF'
apiVersion: platform.example.com/v1
kind: CacheCluster
metadata:
  name: invalid-cache
  namespace: crd-operator-lab
spec:
  engine: valkey
  replicas: 0
EOF
```

The API server should reject `replicas: 0` because it is below the schema's minimum of `1`. Since this is a dry run, no `invalid-cache` object should be stored. The schema checks shape and constraints; it does not prove that Valkey can run or that the requested capacity is available.

## 🛠️ Step 4: Follow the Controller Reconciliation Loop

A controller is a control loop that observes cluster state and makes changes to move actual state toward desired state ([controller concepts](https://kubernetes.io/docs/concepts/architecture/controller/)). For this example, an operator might watch `CacheCluster` objects and create or update a StatefulSet and Service so they match `spec.engine` and `spec.replicas`.

A practical reconcile cycle usually follows this sequence:

1. Watch events enqueue the affected object key; the controller reads the latest `CacheCluster` from the API rather than treating an event payload as authoritative.
2. It compares the requested values with the resources it manages, then creates or patches only what is needed.
3. It reports observed progress or failure in `status`, often including conditions and the `metadata.generation` it has processed.
4. It retries after relevant changes or transient failures until observed state converges, or until it surfaces a condition that needs intervention.

Reconciliation must be idempotent: running it repeatedly with the same desired state should converge on the same result, not create duplicate Services or continually rewrite unchanged resources. A real CRD commonly enables the `status` subresource so the controller can update status separately from user-owned `spec`; the schema must also describe any status fields. This tutorial intentionally omits that controller implementation and status schema.

An operator builds on controllers with domain-specific behavior, such as preparing dependent resources, handling upgrades, or coordinating cleanup. The CRD alone is not an operator. In this lab, no controller watches `CacheCluster`, so the namespace contains the custom resource but no cache Deployment or StatefulSet:

```bash
kubectl get deployments,statefulsets,pods -n crd-operator-lab
```

For this fresh namespace, Kubernetes should report no matching resources. That is the expected result, not a broken CRD. A controller must be installed and granted suitable RBAC before this custom API can cause those changes.

## 🛠️ Step 5: Understand Status and Finalizers Before Production

`spec` describes what a user wants; `status` records what a controller has observed and achieved. A controller should not report readiness just because it accepted an object. It should report meaningful conditions, identify which generation it processed, and preserve actionable reasons when dependencies are unavailable.

Finalizers handle cleanup that must happen before deletion completes. When an object with a finalizer is deleted, Kubernetes sets `metadata.deletionTimestamp` and keeps the object until its controller completes cleanup and removes its own finalizer ([finalizer behavior](https://kubernetes.io/docs/tasks/extend-kubernetes/custom-resources/custom-resource-definitions/#finalizers)). For example, an operator might delete an external cache it created before allowing the `CacheCluster` object to disappear. Finalizers need bounded, retryable cleanup and clear failure visibility; if the responsible controller never removes one, the object can remain in `Terminating`.

Before exposing a CRD to users, design version evolution, conversion/storage migration where needed, RBAC, resource quotas, status conditions, and deletion behavior. A permissive or incomplete schema can make future upgrades difficult, and deleting a CRD removes its API and the custom objects stored under it. Never delete a shared CRD as a casual cleanup step.

## 🛠️ Step 6: Remove the Lab Resources

:::warning
Delete the example object and its namespace first. Then remove the CRD only if this lab created it and no other namespace or application is using it:
:::

```bash
kubectl delete -f cachecluster.yaml
kubectl delete namespace crd-operator-lab
kubectl delete -f cachecluster-crd.yaml
```

The commands should report the `CacheCluster`, namespace, and CRD as deleted. Removing the CRD also removes the custom API type and any `CacheCluster` instances stored through it, so verify ownership before running the final command in a shared cluster.

---

## 🏁 Conclusion

A CRD registers a validated API type, a custom resource stores a request of that type, and a controller reconciles that request into real cluster state. The next production step is to implement and test a controller with least-privilege RBAC, explicit status conditions, idempotent updates, and retryable finalizer cleanup before relying on the API for workloads.
