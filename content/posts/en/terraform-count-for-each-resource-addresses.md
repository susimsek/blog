---
title: 'Terraform count vs for_each: Resource Addresses and Safe Refactoring'
publishedDate: '2026-07-11'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Compare Terraform instance identity with count and for_each, then migrate a local example from numeric indexes to stable keys without recreating state-managed objects.'
thumbnail: '/images/terraform-count-for-each-resource-addresses-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'terraform'
    name: 'Terraform'
    color: 'green'
  - id: 'infrastructure-as-code'
    name: 'Infrastructure as Code'
    color: 'brown'
---

Choosing between `count` and `for_each` is not just a syntax preference: it determines how Terraform names each instance in state. If a list changes, numeric addresses can make an otherwise small edit look like updates or replacements to several objects. This tutorial builds a local-only example and safely moves its instances to stable, named keys.

## 🌟 What You Will Learn

You will inspect the addresses produced by `count`, see why list position is a fragile identity for named objects, and migrate the same state to `for_each` without destroying and recreating the instances. The example uses Terraform's built-in `terraform_data` resource, so the lab does not create cloud infrastructure. HashiCorp documents the instance rules for [`count`](https://developer.hashicorp.com/terraform/language/meta-arguments/count) and [`for_each`](https://developer.hashicorp.com/terraform/language/meta-arguments/for_each); the key distinction is numeric index versus map key or set member.

## 📋 Prerequisites

- Terraform CLI 1.4 or later, which includes the built-in `terraform_data` resource.
- A terminal with a Bash-compatible shell and a new, disposable working directory.
- No provider credentials are required. Terraform still needs to initialize the working directory before planning.

Use a disposable directory because this lab creates a local Terraform state file. Do not copy the state file into source control or use this demonstration as a reason to edit a production state without a backup and a reviewed plan.

## 🛠️ Step 1: Create a Disposable Baseline

Create a directory, enter it, and save the following as `main.tf`:

```hcl
terraform {
  required_version = ">= 1.4.0"
}

variable "members" {
  type    = list(string)
  default = ["api", "worker"]
}

resource "terraform_data" "member" {
  count = length(var.members)

  input = var.members[count.index]
}
```

Terraform addresses these instances by list position, not their `input` values: `terraform_data.member[0]` and `terraform_data.member[1]`. `terraform_data` stores input in state without calling an external service.

Initialize and validate the configuration:

```bash
terraform init
terraform fmt -check
terraform validate
terraform plan
```

Initialization should complete without installing an external provider. Formatting and validation should pass. The plan should propose two creates, one for each numeric instance address. At this point the plan has no real infrastructure side effects; the next step records only local Terraform state.

## 🧪 Step 2: Apply and Inspect Count Addresses

Apply the reviewed local plan, then list the state addresses:

```bash
terraform apply
terraform state list
```

Approve the plan when prompted. The state list should contain:

```text
terraform_data.member[0]
terraform_data.member[1]
```

Consider inserting a name at the beginning of `members`: `api` would move from index `0` to `1`, and `worker` from `1` to `2`. Terraform tracks indexes, not conceptual names. Depending on provider update rules, the plan may update or replace objects shifted by the edit. Removing a middle item similarly shifts every later index. Leave the original list and state unchanged for the migration below; its mappings assume `api` at index `0` and `worker` at index `1`.

That is acceptable for interchangeable instances where quantity is the identity, such as equivalent replicas. It is fragile for separately named environments, accounts, buckets, or services.

## 🛠️ Step 3: Migrate to Stable for_each Keys

Replace the resource block with a set-based `for_each` and add one literal move for each existing instance:

```hcl {7-15}
resource "terraform_data" "member" {
  for_each = toset(var.members)

  input = each.key
}

moved {
  from = terraform_data.member[0]
  to   = terraform_data.member["api"]
}

moved {
  from = terraform_data.member[1]
  to   = terraform_data.member["worker"]
}
```

The values in `members` are now keys, producing `terraform_data.member["api"]` and `terraform_data.member["worker"]`. `toset` silently removes duplicate values and discards ordering. If the original list contains duplicates, distinct indexed instances cannot all map to the same set key; choose unique stable map keys and review a separate move for each instance. Use a map when each key needs a separate value. Terraform must know keys during planning. Do not derive them from newly created remote-resource values or use secrets, since addresses appear in plans and state.

Moved blocks tell Terraform that an address changed; they do not request replacement. `from` and `to` are literal addresses, not expressions, so add one move per old instance. HashiCorp's [module refactoring guide](https://developer.hashicorp.com/terraform/language/modules/develop/refactoring) explains how these blocks preserve objects. Keep them when other workspaces or module users may still need the migration.

## 🧪 Step 4: Review and Apply the Refactor

Format and inspect the migration before applying it:

```bash
terraform fmt -check
terraform validate
terraform plan
```

The plan should report moves from the two indexed addresses to string-keyed addresses, with no create or destroy actions. If it shows replacements, stop and compare each old input with its destination key and new configuration; apply only after confirming the mapping.

After reviewing the move messages and confirming there are no unintended actions, run `terraform apply`. Then verify the addresses and steady state:

```bash
terraform state list
terraform plan
```

The state list should show both quoted keys, and the second plan should report no changes. `terraform destroy` cleans up the local lab. Avoid `-auto-approve` for unfamiliar or production migrations; follow your change-control process for saving and reviewing plans.

## 🛠️ Step 5: Use state mv as a Deliberate Alternative

This is an alternative to Steps 3 and 4, not a continuation after their migration or `terraform destroy`. Start from the indexed state created in Step 2. If a one-off migration cannot ship a `moved` block, use Terraform's `state mv` CLI command. It changes state addresses, not remote objects. Back up state using your backend procedure, prevent concurrent workspace changes, replace the resource with the `for_each` configuration from Step 3 without adding the `moved` blocks, then move each address:

```bash
terraform state mv 'terraform_data.member[0]' 'terraform_data.member["api"]'
terraform state mv 'terraform_data.member[1]' 'terraform_data.member["worker"]'
terraform state list
terraform plan
```

Quoting protects the brackets and inner quotes from the shell. The final list should contain keyed addresses, and the plan should not recreate objects. Use either committed `moved` blocks or manual state moves for a transition, never both. The [`terraform state mv` reference](https://developer.hashicorp.com/terraform/cli/commands/state/mv) notes that source and destination configuration must stay coordinated, especially in shared workspaces.

---

## 🏁 Conclusion

Use `count` when instances are interchangeable and a numeric quantity is their real identity; use `for_each` when instances have stable names that should survive insertions or reordering. A safe refactor maps every old index to the intended key and proves the result with a plan that contains moves but no unintended create or destroy actions. For production hardening, back up remote state, test the mapping in a non-production workspace, and require an independent review of the saved migration plan before applying it.
