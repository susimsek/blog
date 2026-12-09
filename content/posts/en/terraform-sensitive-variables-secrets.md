---
title: 'Terraform Sensitive Variables and Secrets'
publishedDate: '2026-10-22'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Mark Terraform inputs as sensitive, inspect what still reaches state and plans, and choose safer paths for secrets with ephemeral values.'
thumbnail: '/images/terraform-sensitive-variables-secrets-thumbnail.webp'
topics:
  - id: 'terraform'
    name: 'Terraform'
    color: 'green'
  - id: 'infrastructure-as-code'
    name: 'Infrastructure as Code'
    color: 'brown'
  - id: 'security'
    name: 'Security'
    color: 'yellow'
---

A password hidden in a Terraform plan is not necessarily absent from the files behind it. In this guide, we will use a disposable value to see the difference between redacting CLI output and keeping a value out of Terraform's persisted artifacts.

## 🌟 What Sensitive Means

Terraform propagates sensitivity through expressions and redacts sensitive values in normal plan and apply output.

:::warning
Sensitivity is a display safeguard, not encryption or an access-control boundary. Ordinary sensitive values can still be stored in state and saved plans. The receiving provider or remote service may retain or expose them too.
:::

We will deliberately store a fake secret in a local resource, check its presence without printing it, and discuss when ephemeral values and provider write-only arguments can reduce persistence. HashiCorp's [sensitive data guide](https://developer.hashicorp.com/terraform/language/manage-sensitive-data) describes these distinctions.

## 📋 Prerequisites

- Terraform CLI 1.11 or later and a POSIX-compatible shell. The local example was designed for the built-in `terraform_data` resource and `terraform test`; no cloud account or external provider is required.
- A new, empty directory on a private machine. Use only the explicitly fake value below: this exercise intentionally writes it to local state and a plan file.
- Basic familiarity with variables, plans, and state. Commands run from the lab directory; do not run cleanup commands in an existing Terraform project.

## 🛠️ Step 1: Define a Sensitive Input

Create an isolated directory and restrict newly created files to the current user where supported:

```bash
umask 077
mkdir terraform-secrets-lab
cd terraform-secrets-lab
```

Save the following complete configuration as `main.tf`. `terraform_data` is built into Terraform and stores its `input` in state; it does not create a cloud resource.

```hcl filename="main.tf"
terraform {
  required_version = ">= 1.11.0"
}

variable "demo_secret" {
  type      = string
  sensitive = true
  nullable  = false
}

resource "terraform_data" "demo" {
  input = var.demo_secret
}

output "demo_secret" {
  value     = terraform_data.demo.output
  sensitive = true
}
```

Terraform requires a root output derived from a sensitive value to be explicitly marked sensitive. That declaration prevents accidental display in common output, but it does not make an ordinary output ephemeral or encrypt its value. See [sensitive outputs](https://developer.hashicorp.com/terraform/language/block/output#sensitive).

## ▶️ Step 2: Plan and Apply With a Fake Secret

Pass this non-secret marker through the environment, then initialize, validate, and create a saved plan:

```bash
export TF_VAR_demo_secret='demo-only-not-a-password'
terraform init -backend=false
terraform fmt -check
terraform validate
terraform plan -input=false -out=demo.plan
terraform apply -input=false demo.plan
terraform output
```

Initialization and validation should succeed. The plan should propose one `terraform_data.demo` resource, and the apply should report one added resource. The plan redacts the root output as `(sensitive value)`; apply and `terraform output` show `<sensitive>` rather than the marker. A saved plan is applied without a new planning step. Treat it as confidential even though its terminal display is redacted.

`TF_VAR_demo_secret` avoids a literal secret in command arguments and a tracked variable file, but environment variables are not a secret vault: child processes, local inspection, CI settings, or diagnostic tooling may expose them. For real workloads, inject short-lived values from a controlled secret manager into a trusted runner. Avoid hard-coded defaults, committed `.tfvars`, shell history, shell tracing, and logs. Input variable precedence can cause a higher-priority source to override an environment value; check the [variable assignment rules](https://developer.hashicorp.com/terraform/language/values/variables#assign-values-to-variables).

## 🧪 Step 3: Verify Redaction Is Not Storage Protection

The following checks print only a yes/no result for this fake marker. Run them in the lab directory after the apply:

```bash
if grep -Fq "$TF_VAR_demo_secret" terraform.tfstate; then
  printf '%s\n' 'Marker found in local state'
else
  printf '%s\n' 'Marker not found in local state'
fi

if terraform show -json demo.plan | grep -Fq "$TF_VAR_demo_secret"; then
  printf '%s\n' 'Marker found in saved plan JSON'
else
  printf '%s\n' 'Marker not found in saved plan JSON'
fi
```

Both checks should report `found`. The plan file is an opaque Terraform artifact, not a JSON file; `terraform show -json` renders it as JSON. For a real plan, do not send that JSON to a terminal log, CI artifact, ticket, or an untrusted process. A specific `terraform output demo_secret`, or `terraform output -raw demo_secret` / `terraform output -json`, can reveal sensitive values in plaintext. Do not run those commands with real secrets in logged sessions. See [`terraform show`](https://developer.hashicorp.com/terraform/cli/commands/show) and [`terraform output`](https://developer.hashicorp.com/terraform/cli/commands/output).

### Add an automated contract test

Save this test as `secrets.tftest.hcl` in the same directory. Its fixture is intentionally public and must never be replaced with a real credential.

```hcl filename="secrets.tftest.hcl"
run "sensitive_output_matches_input" {
  command = apply

  variables {
    demo_secret = "demo-only-not-a-password"
  }

  assert {
    condition     = nonsensitive(output.demo_secret) == "demo-only-not-a-password"
    error_message = "The stored demo value did not match the input."
  }
}
```

```bash
terraform test
```

Expect one passing test. Terraform tests use separate in-memory test state and attempt to clean up resources created by the test; the earlier manual apply's local state is separate. The test uses `nonsensitive` only to compare a known fake fixture; it is not a way to secure a real secret. This assertion tests the value contract, not the absence of data from state.

## 🛠️ Step 4: Keep Secrets Out of State Where Possible

Terraform 1.10 introduced ephemeral input variables and child-module outputs; 1.11 added support for provider-defined write-only managed-resource arguments. An ephemeral variable is omitted from Terraform's state and plan files, and `sensitive = true` separately requests redaction. This is a standalone declaration to adapt in a different configuration, not an additional input to the lab resource above:

```hcl filename="variables.tf"
variable "api_token" {
  type      = string
  sensitive = true
  ephemeral = true
  nullable  = false
}
```

Ephemeral values can flow only into permitted ephemeral contexts, such as provider configuration, another ephemeral variable, an ephemeral child-module output, or a provider's write-only resource argument. They cannot be assigned to the lab's ordinary `terraform_data.demo.input` or a normal root output: Terraform rejects that flow. A local derived from an ephemeral value remains subject to these restrictions. A write-only argument must actually be supported by the selected resource and provider version; renaming a normal argument does not make it write-only. See [ephemeral values and supported contexts](https://developer.hashicorp.com/terraform/language/manage-sensitive-data) and [write-only arguments](https://developer.hashicorp.com/terraform/language/manage-sensitive-data/write-only).

For an apply of a saved plan, supply required ephemeral inputs again to the apply operation; they are not recovered from the plan. For rotation, follow the provider's documented write-only version or trigger mechanism, because Terraform cannot compare a previously stored write-only value. Verify what the destination API and provider do with the value: omission from Terraform artifacts does not prevent service-side storage, logs, backups, or other attributes from retaining a secret. An ordinary secret-manager data source or a regular password argument can still put its result in state; a secret manager alone does not change Terraform's persistence semantics.

## 🛠️ Step 5: Protect Artifacts and Clean Up

For team use, choose a remote backend with suitable access controls, encryption in transit and at rest, auditability, locking where supported, versioning, and a tested recovery policy. State readers should be treated as secret readers; remote-state consumers can often access the full state snapshot even if they use only outputs. Restrict saved plans and JSON exports as carefully as state, including CI artifacts, logs, backups, old object versions, and retention policies. Avoid putting backend credentials into configuration or `-backend-config` values that may be persisted in local backend metadata or plans; use the backend's supported credential mechanism instead. See [remote state security](https://developer.hashicorp.com/terraform/language/state/sensitive-data) and the [backend overview](https://developer.hashicorp.com/terraform/language/backend).

When finished, from the lab directory only, remove the test resource and local artifacts:

```bash
terraform destroy -input=false -auto-approve
unset TF_VAR_demo_secret
rm -f demo.plan terraform.tfstate terraform.tfstate.backup
```

Destroy should report one resource removed. With Terraform 1.15.8, its destroy plan also displayed the fake marker in `terraform_data.demo.output`, even though the input and root output were marked sensitive. Resource attributes and provider behavior can expose a value independently of the root output's sensitivity, so never use a real secret in this lab. Destroy does not guarantee removal of historical backups, plan copies, remote versions, logs, or secrets from external systems. Remove lab copies according to your retention rules. If a real credential was exposed, revoke or rotate it and investigate every copy rather than relying on deletion alone.

---

## 🏁 Conclusion

The lab shows that sensitive marking reduces accidental display while the same value remains available in state and the saved plan. Use ephemeral inputs and supported write-only arguments when the complete data path allows them, and protect every remaining artifact as confidential.
