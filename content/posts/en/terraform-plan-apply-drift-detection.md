---
title: 'Terraform Workflow: Plan, Apply, and Drift Detection'
publishedDate: '2026-07-16'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Build a local Terraform lab, run fmt through apply, detect an out-of-band file change with refresh-only mode, and add safer review gates to CI.'
thumbnail: '/images/terraform-plan-apply-drift-detection-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: 'terraform'
    name: 'Terraform'
    color: 'green'
  - id: 'infrastructure-as-code'
    name: 'Infrastructure as Code'
    color: 'brown'
  - id: 'testing'
    name: 'Testing'
    color: 'orange'
---

Terraform plans are useful only when the proposed changes are understood before they run. This tutorial builds a disposable local lab, follows the format-to-apply workflow, and simulates drift without creating cloud resources. You will also see what refresh-only operations change and how CI can make a plan reviewable without applying production changes automatically.

## 🌟 What You Will Learn

You will create one local file with Terraform, format and validate its configuration, review a saved plan, and apply that reviewed plan. Then you will edit the file outside Terraform, compare a normal plan with a refresh-only plan, and restore the declared configuration. The same review principles apply to cloud providers, but the example requires only the HashiCorp `local` provider.

## 📋 Prerequisites

- Terraform CLI 1.0 or later and a Bash-compatible shell.
- Network access for `terraform init` to download the `hashicorp/local` provider.
- A temporary directory in which Terraform can create its state and a `managed.txt` file.

The exercise writes only inside a fresh temporary directory. Do not point its commands at a repository, shared working directory, or production Terraform state.

## 🛠️ Step 1: Create an Isolated Terraform Configuration

Create a unique directory and use it for the entire tutorial. Keeping state and generated files here makes the cleanup target explicit.

```bash
LAB_DIR="$(mktemp -d "${TMPDIR:-/tmp}/terraform-workflow-lab.XXXXXX")"
cd "$LAB_DIR"
printf 'Lab directory: %s\n' "$PWD"
```

Save the following as `main.tf`. The local provider creates a small file on this machine; it does not contact a cloud API.

```hcl filename="main.tf"
terraform {
  required_version = ">= 1.0"

  required_providers {
    local = {
      source  = "hashicorp/local"
      version = "~> 2.5"
    }
  }
}

resource "local_file" "tutorial" {
  filename        = "${path.module}/managed.txt"
  content         = "Managed value: version one\n"
  file_permission = "0600"
}
```

Commit the generated `.terraform.lock.hcl` alongside configuration in a real project. It records the selected provider version and checksums so later initializations can use the same provider build.

## 🛠️ Step 2: Format, Initialize, and Validate

Run formatting before initializing providers, then install the provider and check that Terraform can parse and validate the configuration.

```bash
terraform fmt -check -recursive
terraform init -input=false
terraform validate
```

`fmt -check` exits successfully when no formatting changes are needed; otherwise run `terraform fmt -recursive`, inspect the diff, and repeat the check. `init` should install `hashicorp/local` and create `.terraform.lock.hcl`. `validate` should print `Success! The configuration is valid.` It checks configuration structure, not whether a real deployment is safe.

For the command roles and execution workflow, see HashiCorp's [Terraform CLI run documentation](https://developer.hashicorp.com/terraform/cli/run) and [`terraform plan` reference](https://developer.hashicorp.com/terraform/cli/commands/plan).

## 🛠️ Step 3: Create and Review a Plan

Save the proposed changes in a plan file rather than relying on a plan printed much earlier in a long-running workflow.

```bash
terraform plan -input=false -lock-timeout=5m -out=tfplan
terraform show -no-color tfplan
```

The first plan should show one resource to add: `local_file.tutorial`. Review the full output, including any replacement or destroy actions, before proceeding. For a change-free run, Terraform reports `No changes.` and the plan contains no infrastructure changes.

:::warning
A saved plan is not just a harmless summary. It can contain configuration values, planned values, and sensitive data in cleartext, even when normal CLI output marks some values as sensitive. Restrict access to `tfplan`, avoid uploading it to public artifacts or logs, set a short retention period, and delete it after the run. Treat `terraform show` output with the same care. HashiCorp documents the saved-plan workflow in its [CLI plan tutorial](https://developer.hashicorp.com/terraform/tutorials/cli/plan).
:::

## ▶️ Step 4: Apply the Reviewed Plan and Verify the Result

After the review or required approval, apply the exact plan file and inspect the file Terraform manages.

```bash
terraform apply tfplan
cat managed.txt
```

Terraform should report one resource added, and the file should contain `Managed value: version one`. Applying a saved plan does not prompt for another approval; it executes that plan immediately. In this local exercise, you have just inspected it. In a team pipeline, put an explicit reviewer or protected-environment approval between plan creation and apply. Never rely on `-auto-approve` as a substitute for reviewing a production plan.

To check the result with a fresh plan, run `terraform plan`. It should report `No changes.` Terraform refreshes managed objects during planning, compares that observation with state and configuration, and proposes the actions needed to reconcile them.

## 🧪 Step 5: Detect Drift and Choose How to Reconcile It

Change the managed file outside Terraform to simulate an operator or another tool changing a resource. A normal plan detects the difference and proposes returning the file to its declared content.

```bash
printf 'Changed outside Terraform\n' > managed.txt
terraform plan
```

The `local` provider identifies this managed file by its content hash. After the edit, it treats the original resource as missing, so the normal plan proposes creating `local_file.tutorial` again. Do not apply it yet: first decide whether the external change is accidental or should become the new desired configuration.

Use refresh-only mode to inspect the change without asking Terraform to restore the configured value:

```bash
terraform plan -refresh-only -out=drift.tfplan
terraform show -no-color drift.tfplan
```

The refresh-only plan reports that `local_file.tutorial` was deleted, even though the edited file remains on disk. For this provider and resource, the proposed state change removes the old resource entry; it does not adopt the new file content or change the file. No state change is written until the plan is applied. Other providers may report changed attributes instead of a missing resource.

For this lab, accept the observation once to see the distinction, then restore the configuration's declared content:

```bash
terraform apply drift.tfplan
terraform state list
cat managed.txt
terraform plan -out=restore.tfplan
terraform show -no-color restore.tfplan
terraform apply restore.tfplan
cat managed.txt
```

The refresh-only apply reports no infrastructure resources added, changed, or destroyed. `terraform state list` is now empty, while `cat` still shows `Changed outside Terraform`. The subsequent normal plan proposes creating the resource again; applying it overwrites the file with `Managed value: version one`. If the external change is intentional, update the Terraform configuration before the next normal apply. Never accept a missing-resource refresh blindly in a real environment: an incorrect provider configuration can also make an existing resource appear missing. See HashiCorp's [resource drift tutorial](https://developer.hashicorp.com/terraform/tutorials/state/resource-drift) for remote-resource examples.

## 🛠️ Step 6: Handle Plan Results in CI Without Auto-Applying

CI can fail on invalid configuration and distinguish a clean plan from one that needs human review. `-detailed-exitcode` returns `0` when there are no changes, `1` for an error, and `2` when changes are present. Because `2` is not an error, handle it explicitly instead of allowing a shell's default error handling to misclassify it.

```bash
set +e
terraform plan -input=false -lock-timeout=5m -detailed-exitcode -out=tfplan
plan_status=$?
set -e

case "$plan_status" in
  0) echo "No changes." ;;
  2) echo "Changes are ready for review; do not apply before approval." ;;
  *) exit "$plan_status" ;;
esac
```

Make a status-`2` plan available only to authorized reviewers, then require a protected approval before a separate apply job consumes it. Keep plan artifacts private and short-lived because they may expose secrets. Pin provider versions with the lock file, use a backend that supports state locking for shared state, and never let concurrent production jobs apply independently.

State locking protects against conflicting Terraform operations only when the selected backend supports it. It does not block a person or another system from changing the infrastructure after planning. A saved plan is a snapshot, not a transaction or a guarantee that the remote objects will remain unchanged until apply. Keep the plan-to-apply interval short; if Terraform reports stale state or the environment changes, generate and review a new plan.

## 🛠️ Step 7: Destroy the Lab and Remove Its Files

Destroy the managed file through Terraform first. Review the proposed deletion and confirm it; this command targets only the isolated configuration.

```bash
terraform destroy
```

Then leave the directory and remove only the generated lab path. Check the path before deletion so the command cannot target an arbitrary directory.

```bash
case "$LAB_DIR" in
  "${TMPDIR:-/tmp}"/terraform-workflow-lab.*)
    cd "${TMPDIR:-/tmp}"
    rm -rf -- "$LAB_DIR"
    ;;
  *)
    printf 'Unexpected lab path; not deleting: %s\n' "$LAB_DIR" >&2
    exit 1
    ;;
esac
```

---

## 🏁 Conclusion

`fmt`, `init`, and `validate` establish a reproducible configuration; `plan` makes intended actions reviewable; and `apply` performs the approved change. Refresh-only mode records observed drift in state without changing the managed object, while a normal plan reconciles that object with configuration. For production, use locked shared state, protect plan artifacts, require human approval, and re-plan whenever the state or infrastructure may have changed.
