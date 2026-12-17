---
title: 'Kubernetes Metrics and Alerting with Prometheus'
publishedDate: '2026-07-31'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-27'
summary: 'Separate Kubernetes resource metrics from Prometheus time series, configure an HPA, add an actionable alert, and verify both data paths.'
thumbnail: '/images/kubernetes-observability-metrics-prometheus-alerts-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'monitoring'
    name: 'Monitoring'
    color: 'cyan'
---

Kubernetes resource metrics and a monitoring system solve different problems. This tutorial checks the Metrics API, connects CPU metrics to a HorizontalPodAutoscaler, then defines and verifies a Prometheus alert. Prometheus is an additional component: a Kubernetes cluster does not provide a Prometheus server by default.

## 🌟 What Each Metrics Path Is For

Metrics Server collects recent CPU and memory usage from kubelets and makes it available through the Kubernetes Metrics API. Commands such as `kubectl top` and resource-based HPA scaling use that API. It is a short-lived resource signal, not a historical monitoring database.

Prometheus scrapes configured targets and stores timestamped samples for queries, graphs, and alert rules. It can observe application metrics and cluster exporters over time, but it does not automatically become an HPA metrics source. The Kubernetes [observability guide](https://kubernetes.io/docs/concepts/cluster-administration/observability/) and [resource metrics pipeline](https://kubernetes.io/docs/tasks/debug/debug-cluster/resource-metrics-pipeline/) describe the built-in metrics path and its limits.

```mermaid
flowchart LR
  accTitle: Kubernetes metrics and alerts
  accDescr: Kubelet metrics pass through Metrics Server and the Metrics API to HPA and kubectl top. Prometheus separately collects configured targets for queries and alert rules.
    Kubelet[Kubelets] --> Metrics[Metrics Server]
    Metrics --> API[Metrics API]
    API --> HPA[Resource-based HPA]
    API --> Top[kubectl top]
    Targets[Configured targets] --> Prometheus[Prometheus]
    Prometheus --> Rules[Queries and alert rules]
```

## 📋 Prerequisites

- A reachable Kubernetes cluster and `kubectl` configured for the intended context.
- Permission to create a disposable namespace, Deployment, and HorizontalPodAutoscaler.
- Metrics Server installed in the cluster for the Metrics API steps. Some distributions install it as an add-on; verify rather than assume it is present.
- For the alert steps, a separately installed Prometheus setup that scrapes kube-state-metrics, plus Prometheus Operator and its `PrometheusRule` CRD.

## 🛠️ Step 1: Deploy a Workload with Resource Requests

HPA CPU utilization is calculated against the containers' CPU requests. Create a new namespace for the lab; if it already exists, stop and choose a different name throughout the example.

```bash
kubectl create namespace metrics-lab
```

Create a small Deployment with explicit requests and limits; replace the image with an organization-supported image if required by your environment.

Save this manifest as `web.yaml`:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: metrics-lab
  labels:
    app: web
spec:
  replicas: 2
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: nginx
          image: nginx:stable
          ports:
            - name: http
              containerPort: 80
          resources:
            requests:
              cpu: 100m
              memory: 128Mi
            limits:
              cpu: 500m
              memory: 256Mi
```

Apply it and wait for both replicas to become ready:

```bash
kubectl apply -f web.yaml
kubectl rollout status deployment/web -n metrics-lab
kubectl get pods -n metrics-lab -l app=web
```

The rollout should complete and show two ready Pods. The CPU request is the denominator used for the HPA utilization target in the next step.

## 🧪 Step 2: Check Resource Metrics and Configure HPA

First check whether the aggregated Metrics API is registered and returning data:

```bash
kubectl get apiservice | grep metrics.k8s.io
kubectl top nodes
kubectl top pods -n metrics-lab -l app=web
```

The APIService list should include a `metrics.k8s.io` entry, and `kubectl top` should return recent CPU and memory values. If the API is absent or the command reports that metrics are unavailable, inspect the cluster's Metrics Server deployment and kubelet connectivity. Do not install a second copy before checking how your cluster manages add-ons.

Create `web-hpa.yaml`:

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: web
  namespace: metrics-lab
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: web
  minReplicas: 2
  maxReplicas: 6
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 60
```

Apply it and inspect the controller's view:

```bash
kubectl apply -f web-hpa.yaml
kubectl get hpa web -n metrics-lab
kubectl describe hpa web -n metrics-lab
```

Once metrics arrive, the current CPU column should contain a value instead of `<unknown>`, and the HPA should report a valid target. The idle sample workload may stay at two replicas; scaling occurs only when measured average CPU reaches the configured target. The [HPA documentation](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/) covers resource requests and scaling behavior.

## 🛠️ Step 3: Trace the Prometheus Scrape Path

Prometheus must be installed and configured independently, either by your platform team or with a supported distribution of the Prometheus Operator stack. Confirm that the intended Prometheus instance is running and has targets configured before writing alert rules:

```bash
kubectl get pods -A | grep -i prometheus
# Operator-based installations only; skip if these CRDs are not installed.
kubectl get servicemonitors,podmonitors -A
```

Those custom resources exist only when the Prometheus Operator CRDs are installed; installations that use scrape configuration directly may not have them. In the Prometheus UI, query `up` to see whether configured targets are being scraped. Application metrics require an instrumented endpoint and a matching scrape configuration (or a selected `ServiceMonitor`/`PodMonitor`); Kubernetes does not expose every application metric automatically.

This is a separate path from `kubectl top`: a working Metrics API does not prove that Prometheus is scraping targets, and a Prometheus dashboard does not by itself satisfy the Metrics API used by a resource-based HPA. For history and alerting, use Prometheus's [overview](https://prometheus.io/docs/introduction/overview/) and verify the targets and series your own cluster actually exposes.

## 🧪 Step 4: Define and Verify an Actionable Alert

The following rule detects a burst of container restarts, groups the result by namespace and Pod, and provides enough context to start an investigation. It depends on `kube-state-metrics` being scraped so that `kube_pod_container_status_restarts_total` exists.

Save it as `pod-restart-alert.yaml`:

```yaml
apiVersion: monitoring.coreos.com/v1
kind: PrometheusRule
metadata:
  name: pod-restart-burst
  namespace: monitoring
  labels:
    role: alert-rules
    prometheus: platform
spec:
  groups:
    - name: kubernetes.pod.rules
      rules:
        - alert: PodRestartBurst
          expr: sum by (namespace, pod) (increase(kube_pod_container_status_restarts_total[10m])) >= 3
          for: 5m
          labels:
            severity: warning
            team: platform
          annotations:
            summary: 'Pod {{ $labels.namespace }}/{{ $labels.pod }} is restarting'
            description: 'The Pod recorded at least three container restarts in a rolling 10-minute window for five minutes. Check its events and previous container logs.'
```

`PrometheusRule` is a Prometheus Operator custom resource, not a built-in Kubernetes kind. Install the Operator and CRD first. The `prometheus: platform` and `role: alert-rules` labels are examples: change them to match the target Prometheus resource's `spec.ruleSelector`. The rule's namespace must also be allowed by `spec.ruleNamespaceSelector`; by default, rule discovery is namespace-scoped. The Operator's [alerting guide](https://prometheus-operator.dev/docs/developer/alerting/) documents these selectors.

Create the rule and verify that it was accepted. Use a new name if `pod-restart-burst` already exists in the target namespace; do not overwrite another team's rule:

```bash
kubectl apply --dry-run=server -f pod-restart-alert.yaml
kubectl create -f pod-restart-alert.yaml
kubectl -n monitoring get prometheusrule pod-restart-burst
```

Server-side validation confirms that the API recognizes the custom resource, not that Prometheus selected or evaluated it. In the Prometheus UI, confirm that `PodRestartBurst` appears under the loaded rules and query `ALERTS{alertname="PodRestartBurst"}` when the condition is pending or firing. Check the Prometheus target list for kube-state-metrics and verify the source series before treating a missing alert as a rule failure. Alert delivery also requires a configured Alertmanager and a route for the rule's labels.

When finished, remove only the rule and namespace created for this lab. The namespace deletion also removes its Deployment and HPA:

```bash
kubectl delete -f pod-restart-alert.yaml
kubectl delete namespace metrics-lab
```

---

## 🏁 Conclusion

Metrics Server supplies recent resource usage for `kubectl top` and resource-based HPA decisions; Prometheus supplies a separately configured time-series, query, and alerting path. For production, pin and review monitoring components, align rule selectors deliberately, and attach an owned runbook and notification route to each alert that can page someone.
