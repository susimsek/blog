---
title: 'Kubernetes Cost Monitoring with OpenCost: Namespace and Workload Analysis'
publishedDate: '2026-12-05'
updatedDate: '2026-12-05'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Install OpenCost with Prometheus, compare Kubernetes namespace and controller allocations, and validate idle-cost and pricing assumptions.'
thumbnail: '/images/kubernetes-opencost-cost-monitoring-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'opencost'
    name: 'OpenCost'
    color: 'red'
  - id: 'monitoring'
    name: 'Monitoring'
    color: 'cyan'
---

Kubernetes gives teams a clear view of CPU and memory, but usage metrics alone do not answer which namespace or application is consuming the cluster budget. OpenCost turns cluster resource allocation and configured pricing into cost views you can inspect by namespace and workload. This tutorial installs it against an existing Prometheus and validates the resulting API data.

## 🌟 From Cluster Spend to Team-Level Allocations

OpenCost collects Kubernetes and node metrics through Prometheus, applies pricing information, and attributes costs to Kubernetes allocations. Aggregating by namespace helps compare teams or environments; aggregating by controller and workload helps locate the deployments behind a change. The API supports historical windows and multiple aggregation dimensions, so the same data can feed a dashboard or a scheduled report. See the official [OpenCost Helm guide](https://opencost.io/docs/installation/helm/) and [Allocation API reference](https://opencost.io/docs/integrations/api/).

Treat an allocation as an operational estimate, not automatically as an invoice. Results depend on the pricing model, scraped metrics, resource requests, and how idle or shared costs are handled. OpenCost can use provider pricing and cloud-cost integrations, but invoice reconciliation requires the appropriate provider configuration and matching scope. The [OpenCost specification](https://opencost.io/docs/specification/) explains how workload, idle, and overhead costs relate.

## 📋 Prerequisites

- A reachable Kubernetes cluster and a working `kubectl` context with permission to create resources in a dedicated namespace.
- Helm 3, `curl`, and `jq` installed on the workstation used for the commands below.
- Prometheus already running and scraping Kubernetes and node metrics. Know its namespace and Service name; OpenCost's Helm chart expects an existing Prometheus installation.
- A cluster pricing configuration suitable for your environment. For managed cloud pricing or invoice comparisons, follow the provider-specific OpenCost configuration before treating results as chargeback data.

## 🛠️ Step 1: Locate Prometheus and Prepare OpenCost Values

Find the Prometheus Service rather than guessing its DNS name. Chart releases often give it a longer name than `prometheus`; the namespace and exact Service name are both needed. If Prometheus uses a ServiceMonitor-based setup, also confirm that the OpenCost chart's metrics ServiceMonitor is enabled and selected by your Prometheus release labels. The official chart guide describes the existing-Prometheus assumption and the `opencost.prometheus.internal` settings.

Save the following as `opencost-values.yaml`, replacing the two example values with the Service details from your cluster. This connects the OpenCost cost model to Prometheus; it does not install or reconfigure Prometheus.

```yaml filename="opencost-values.yaml"
opencost:
  prometheus:
    internal:
      namespaceName: monitoring
      serviceName: prometheus-kube-prometheus-prometheus
```

Before installing, verify the target exists with `kubectl get service -n monitoring prometheus-kube-prometheus-prometheus`. A successful lookup confirms Kubernetes can resolve the endpoint name, but it does not prove Prometheus contains the metrics OpenCost needs. If you use a different Prometheus distribution, copy its actual namespace and Service name and confirm the Service port is the Prometheus HTTP endpoint.

## 🛠️ Step 2: Install OpenCost with Helm

Add the community chart repository and install OpenCost in its own namespace. The chart name here matches the alias added by `helm repo add`; `--upgrade --install` also makes the command repeatable when you adjust the values file.

```bash filename="install-opencost.sh"
helm repo add opencost-charts https://opencost.github.io/opencost-helm-chart
helm repo update
helm upgrade --install opencost opencost-charts/opencost \
  --namespace opencost \
  --create-namespace \
  --values opencost-values.yaml
```

The command should finish with a deployed release. Check it before proceeding:

```bash filename="verify-opencost.sh"
helm status opencost --namespace opencost
kubectl get deployments,services,pods --namespace opencost
kubectl rollout status deployment/opencost --namespace opencost --timeout=180s
```

Expected outcome: Helm reports the `opencost` release as deployed and the OpenCost deployment reaches its available state. If it does not, inspect `kubectl describe pod` and the pod logs in the same namespace. A Prometheus connection error usually points to the configured Service name, namespace, or network policy; a missing-metrics symptom instead calls for checking Prometheus targets and scrape configuration.

## 🧪 Step 3: Open the UI and Check the API

Forward the OpenCost Service ports to your workstation. Keep this command running in one terminal, then open the UI at `http://localhost:9090`. The API listens locally on port `9003`; the OpenCost [installation guide](https://opencost.io/docs/installation/install/) documents these access ports.

```bash filename="port-forward-opencost.sh"
kubectl port-forward --namespace opencost service/opencost 9003 9090
```

In a second terminal, request a short window first. A successful response should be valid JSON with a successful response code and an allocation data set. A short window is useful for checking connectivity, but it may be too short to show every workload or smooth out short-lived activity.

```bash filename="check-opencost-api.sh"
curl -fsS -G 'http://localhost:9003/allocation' \
  --data-urlencode 'window=60m' \
  --data-urlencode 'aggregate=namespace' \
  --data-urlencode 'resolution=1m' \
  | jq '{code, allocationGroups: (.data[0] | keys)}'
```

Expect `code` to be `200` and `allocationGroups` to contain namespace keys when metrics and pricing are available. An empty or all-zero result is not proof that the API is broken: check whether Prometheus is scraping node and Kubernetes metrics, whether the selected time window covers running workloads, and whether pricing is configured. OpenCost's [API examples](https://opencost.io/docs/integrations/api-examples/) show the same `window`, `aggregate`, and `resolution` parameters.

## 🛠️ Step 4: Compare Costs by Namespace

For team or environment showback, use a longer window such as seven days and aggregate at namespace level. Include the idle allocation in this first view so you can see whether some cluster cost has not been attributed to active workloads. `includeIdle=true` returns the idle allocation separately; it does not spread that cost among namespaces.

```bash filename="namespace-costs.sh"
curl -fsS -G 'http://localhost:9003/allocation' \
  --data-urlencode 'window=7d' \
  --data-urlencode 'aggregate=namespace' \
  --data-urlencode 'resolution=1m' \
  --data-urlencode 'includeIdle=true' \
  | jq '.data[0]'
```

Read the values as a comparison, not just a ranking. A namespace with higher allocation may have more replicas, larger CPU or memory requests, persistent-volume cost, or a larger share of idle resources. Check the same window across namespaces, and compare CPU and memory cost fields as well as `totalCost` when the API response includes them. If you need idle cost assigned to active workloads, query with `shareIdle=true` instead; OpenCost distributes it proportionally. Do not add the separately reported idle allocation to a response where idle has already been shared, or you will count it twice. The API reference documents both options and their defaults.

## 🛠️ Step 5: Drill Down to Controllers and Workloads

Once a namespace stands out, aggregate by namespace, controller kind, and controller. This groups owned pods under controllers such as Deployments or StatefulSets, making it easier to connect an allocation change to a deployable unit. The official API supports comma-separated aggregation fields; its [examples](https://opencost.io/docs/integrations/api-examples/) demonstrate namespace queries and historical windows.

```bash filename="workload-costs.sh"
curl -fsS -G 'http://localhost:9003/allocation' \
  --data-urlencode 'window=7d' \
  --data-urlencode 'aggregate=namespace,controllerKind,controller' \
  --data-urlencode 'resolution=1m' \
  --data-urlencode 'includeIdle=true' \
  | jq '.data[0]'
```

The result should contain allocation keys that distinguish namespace and controller. If a standalone pod is not represented under a controller, rerun the query with `aggregate=namespace,pod` to inspect pod-level allocations. Compare the workload’s cost with replica count and resource requests before changing limits or scaling. A higher requested amount can affect allocation even when measured CPU usage is low; use the usage and allocation fields together rather than reading `totalCost` as a direct utilization metric.

To investigate a sudden increase, keep the date window and resolution consistent, then compare adjacent periods with `step=1d`. Smaller Prometheus resolution can improve fidelity for short-lived workloads but increases query work; the API reference notes this accuracy/performance trade-off. Long windows with fine resolution can be expensive, so start with a useful coarse interval and narrow it only when investigating a specific change.

## 🧪 Step 6: Validate the Numbers Before Sharing Them

Check three things before exporting a report. First, verify the allocation groups and time range are the ones you intended; a pod that ran briefly may not appear in a week-long daily view at coarse resolution. Second, confirm whether idle and shared costs are separate or distributed and state that choice alongside any showback report. Third, compare the cluster-level totals with your configured price source and the scope covered by that source. OpenCost's Kubernetes allocation view and cloud provider invoice data are not automatically identical: discounts, taxes, support, and unallocated cloud services may sit outside the allocation query.

If the API returns HTTP errors, verify the port-forward is still running and inspect OpenCost logs. If the endpoint returns successfully but values remain zero, check Prometheus targets, OpenCost's Prometheus configuration, node pricing, and whether the queried workloads existed during the window. Make one change at a time, rerun the same query, and retain the query parameters with the result so another operator can reproduce the comparison.

---

## 🏁 Conclusion

With Prometheus connected, OpenCost provides a repeatable path from namespace totals to controller-level allocations, while explicit idle handling makes comparisons easier to interpret. Before using these figures for production chargeback, pin and review the chart version, validate provider pricing against a known billing period, and document how shared and idle costs are distributed.
