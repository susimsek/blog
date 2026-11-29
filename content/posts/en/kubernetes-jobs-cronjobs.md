---
title: 'Kubernetes Jobs and CronJobs for One-Off and Scheduled Tasks'
publishedDate: '2026-11-26'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-29'
summary: 'Build and verify a Kubernetes Job and CronJob, tune retries and concurrency, handle missed schedules safely, and clean up completed work.'
thumbnail: '/images/kubernetes-jobs-cronjobs-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'kubernetes-batch-jobs'
    name: 'Kubernetes Batch Jobs'
    color: 'purple'
---

Reports, bounded data migrations, and maintenance tasks often need to run to completion without becoming long-lived workloads. Kubernetes Jobs track that work, while CronJobs create Jobs on a schedule. This tutorial builds both and shows how retries, overlap, and missed runs affect correctness.

## 🌟 What You Will Build

You will run an indexed Job with four work units and at most two Pods in parallel, then create a CronJob that starts a small task every minute in UTC. Both use `batch/v1`. You will inspect their status, pause the schedule, and remove the example resources.

The controllers manage Pods, not the correctness of application side effects. A retry can repeat work, so the task must tolerate being invoked more than once.

## 📋 Prerequisites

- A Kubernetes cluster and a `kubectl` context that can create Jobs, CronJobs, Pods, and a Namespace.
- Kubernetes v1.27 or later for the stable CronJob `.spec.timeZone` field used below.
- Access to pull the public `busybox:1.37.0` image.
- A shell with `kubectl` and permission to inspect and delete the tutorial Namespace.

Check the selected cluster before continuing:

```bash
kubectl version
kubectl config current-context
```

The server version should be v1.27 or newer, and the context should identify the intended non-production cluster.

## 🛠️ Step 1: Create an Isolated Namespace

Keep the exercise's resources together so cleanup cannot affect unrelated workloads:

```bash
kubectl create namespace batch-lab
kubectl get namespace batch-lab
```

The Namespace should report `Active`. The commands below name it explicitly rather than relying on the current default Namespace.

## 🧪 Step 2: Define a Bounded Job

Save this manifest as `indexed-job.yaml`. Indexed completion assigns each Pod a stable work-unit index. The command prints that index so the four units are easy to distinguish; replace it with your actual bounded task when adapting the example.

```yaml
apiVersion: batch/v1
kind: Job
metadata:
  name: report-work
  namespace: batch-lab
spec:
  completionMode: Indexed
  completions: 4
  parallelism: 2
  backoffLimit: 2
  activeDeadlineSeconds: 120
  ttlSecondsAfterFinished: 600
  template:
    spec:
      restartPolicy: Never
      containers:
        - name: worker
          image: busybox:1.37.0
          command: ['sh', '-c']
          args:
            - echo "Processing work unit ${JOB_COMPLETION_INDEX}"; sleep 5
          env:
            - name: JOB_COMPLETION_INDEX
              valueFrom:
                fieldRef:
                  fieldPath: metadata.annotations['batch.kubernetes.io/job-completion-index']
```

Create it and wait for its success condition:

```bash
kubectl apply -f indexed-job.yaml
kubectl wait -n batch-lab --for=condition=Complete job/report-work --timeout=180s
kubectl get job report-work -n batch-lab
kubectl get pods -n batch-lab -l batch.kubernetes.io/job-name=report-work
```

The Job should show `4/4` completions, and its four Pods should finish with `Succeeded`. No more than two are intended to run at once; scheduling constraints can make the actual concurrency lower. Indexed mode ensures each index from 0 through 3 completes, while an ordinary non-indexed Job counts any four successful Pods as equivalent completions.

## 🛠️ Step 3: Set Retry, Deadline, and Cleanup Behavior

When a Pod fails, the Job controller can create a replacement. `backoffLimit` bounds retries; if omitted, the documented default is 6. With `restartPolicy: Never`, failed Pods count toward that limit. Retry delays grow exponentially, starting at about 10 seconds and capped at 10 minutes. This example sets the limit to 2 to avoid unbounded retrying.

`activeDeadlineSeconds` limits the Job's total active duration, not each Pod's duration. When it expires, Kubernetes terminates running Pods and marks the Job failed with `DeadlineExceeded`. This deadline takes precedence over `backoffLimit`, so a Job stops retrying when its time budget is exhausted even if retries remain.

`completions` is the number of successful work units; `parallelism` is the maximum number the controller tries to run at the same time. Raising parallelism can shorten a batch but also increases resource use and concurrent access to shared systems. Kubernetes does not provide exactly-once execution: even a one-completion Job can start the same program more than once during failure handling. Treat retryable side effects as at-least-once attempts, and make writes idempotent or protect them with a durable deduplication key, such as the work-unit index plus the business operation being performed.

After a Job reaches `Complete` or `Failed`, `ttlSecondsAfterFinished` asks the TTL-after-finished controller to delete the Job and its dependent Pods after the configured delay. Here the delay is 600 seconds. Until then, inspect the completed object with `kubectl describe job report-work -n batch-lab`; do not rely on it as long-term run history.

## ▶️ Step 4: Schedule the Same Kind of Work with a CronJob

Save this as `daily-summary.yaml`. The name is illustrative: the schedule runs every minute to make verification practical. For production, choose a cadence that matches the task and its expected duration.

```yaml
apiVersion: batch/v1
kind: CronJob
metadata:
  name: daily-summary
  namespace: batch-lab
spec:
  schedule: '*/1 * * * *'
  timeZone: Etc/UTC
  concurrencyPolicy: Forbid
  startingDeadlineSeconds: 120
  successfulJobsHistoryLimit: 2
  failedJobsHistoryLimit: 2
  jobTemplate:
    spec:
      backoffLimit: 1
      activeDeadlineSeconds: 60
      ttlSecondsAfterFinished: 900
      template:
        spec:
          restartPolicy: Never
          containers:
            - name: summary
              image: busybox:1.37.0
              command: ['sh', '-c']
              args:
                - echo 'Scheduled summary started'; date -u; sleep 5
```

Apply it and watch the Jobs it creates:

```bash
kubectl apply -f daily-summary.yaml
kubectl get cronjob daily-summary -n batch-lab
kubectl get jobs -n batch-lab --watch
```

The CronJob should appear with schedule `*/1 * * * *`. Within the next scheduled UTC minute, a Job named with a timestamp suffix should appear and reach `1/1` completions. Stop the watch with Ctrl-C after observing a successful run. `kubectl get cronjob` reports the latest schedule time; `kubectl describe cronjob daily-summary -n batch-lab` shows recent events if no Job appears.

The CronJob creates Jobs; each Job then manages its Pods. The nested Job settings use one retry, a 60-second active deadline, and a 900-second TTL. The CronJob history limits retain up to two successful and two failed finished Jobs. History limits remove finished Jobs by count, while TTL removes them after a wall-clock delay. In this example, the two-job history limit will normally remove older minute-by-minute Jobs first; the 900-second TTL remains an independent cleanup backstop. Choose both settings deliberately.

## 🧪 Step 5: Control Overlap, Delays, and Missed Runs

`concurrencyPolicy` applies to Jobs created by this CronJob:

- `Allow` permits overlap and is the default.
- `Forbid` skips a scheduled start while an earlier Job from this CronJob is active. That time counts as missed.
- `Replace` terminates the active Job and starts a replacement; use it only when interrupting the current task is acceptable.

These policies do not coordinate separate CronJobs that happen to run the same application. The sample uses `Forbid` so a slow summary does not overlap its next run.

The `.spec.timeZone` value gives the cron expression a defined clock. CronJob time zones have been stable since Kubernetes v1.27. If omitted, the controller manager's local time zone is used, which can vary by cluster. Use the `timeZone` field rather than putting `TZ` or `CRON_TZ` inside `schedule`.

`startingDeadlineSeconds: 120` is the latest allowed delay for starting a missed occurrence. Older missed occurrences are skipped; future scheduled runs continue. If more than 100 schedules are missed in the controller's counting window, the controller does not start a catch-up Job and logs a "Too many missed start times" error. This does not stop future scheduled Jobs. When `startingDeadlineSeconds` is set, the controller counts missed schedules within that window; otherwise it counts from the last schedule time. A CronJob is an approximate scheduler: controller delays or failures can result in a scheduled task running zero or more than once. Keep the task idempotent and record an application-level run key when duplicate effects would matter.

Pause future starts without terminating a Job already running:

```bash
kubectl patch cronjob daily-summary -n batch-lab \
  --type=merge -p '{"spec":{"suspend":true}}'
kubectl get cronjob daily-summary -n batch-lab \
  -o jsonpath='{.spec.suspend}{"\n"}'
```

The second command should print `true`; no new scheduled Jobs should be created while suspended. Existing Jobs continue. Resume future scheduling with:

```bash
kubectl patch cronjob daily-summary -n batch-lab \
  --type=merge -p '{"spec":{"suspend":false}}'
```

Suspended times count as missed. When resuming without a starting deadline, Kubernetes may start the most recent missed occurrence immediately, but not all earlier ones. With the sample's 120-second deadline, older missed starts are instead outside the allowed window and are skipped. The history limits apply only to finished Jobs; they do not cancel an active run.

### Official Documentation

These primary references describe the controller behavior and API fields used in this tutorial.

- [Kubernetes Jobs](https://kubernetes.io/docs/concepts/workloads/controllers/job/)
- [Kubernetes CronJobs](https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/)
- [Job API reference](https://kubernetes.io/docs/reference/kubernetes-api/batch/job-v1/)
- [CronJob API reference](https://kubernetes.io/docs/reference/kubernetes-api/batch/cron-job-v1/)

## 🛠️ Step 6: Remove the Tutorial Resources

Delete the dedicated Namespace after inspecting any output you need:

```bash
kubectl delete namespace batch-lab
kubectl get namespace batch-lab
```

The delete request should report that the Namespace is deleted; the final lookup eventually returns `NotFound` after Kubernetes removes its namespaced resources. Namespace deletion also stops the CronJob and removes its Jobs and Pods, so do not reuse this Namespace for unrelated workloads.

---

## 🏁 Conclusion

A Job tracks finite work through completion, while a CronJob creates those Jobs on a schedule. Retry limits, deadlines, concurrency rules, and retention shape controller behavior, but application-level idempotency is what protects side effects from repeated execution. Before production, test duplicate and delayed runs against the real downstream system and set resource requests, alerts, and retention to match its recovery needs.
