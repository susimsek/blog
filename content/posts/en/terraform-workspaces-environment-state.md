---
title: 'Terraform Workspaces vs Separate State for Environments'
publishedDate: '2026-11-26'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Learn how CLI workspaces isolate Terraform state, build a staging and production lab, verify the target before applying, and decide when separate roots are safer.'
thumbnail: '/images/terraform-workspaces-environment-state-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'terraform'
    name: 'Terraform'
    color: 'green'
  - id: 'infrastructure-as-code'
    name: 'Infrastructure as Code'
    color: 'brown'
  - id: 'configuration'
    name: 'Configuration'
    color: 'cyan'
---

Terraform CLI workspaces let one configuration maintain multiple, separate state instances. That can be useful for short-lived previews or several similar deployments, but it does not create independent credentials or a strong security boundary. This tutorial builds a small local lab, verifies how state changes with the selected workspace, and gives a decision framework for real environments.

## 🌟 What a CLI Workspace Changes

A CLI workspace is a named state instance associated with the current Terraform configuration and backend. A new workspace starts without the state tracked by another workspace, even though both use the same configuration files. Selecting a workspace changes which state Terraform reads and updates; it does not change the configuration directory or automatically choose different cloud credentials.

The `default` workspace exists from the start and cannot be deleted. These CLI workspaces are not the same feature as HCP Terraform workspaces. Most importantly, workspaces in one working directory share a backend and its access controls, so a workspace name is not an environment security boundary. See the [Terraform CLI workspace guide](https://developer.hashicorp.com/terraform/cli/workspaces) for the official use cases and limitations.

## 📋 Prerequisites

- Terraform CLI 1.4 or later. The lab uses the built-in `terraform_data` resource, which does not need a cloud provider.
- A terminal with a POSIX-compatible shell for the guarded command in Step 4.
- A new, empty working directory. The example creates state locally and does not need cloud credentials.
- Basic familiarity with Terraform configuration, plans, and state.

## 🛠️ Step 1: Create a Cloud-Free Configuration

Create a `main.tf` file in the empty directory. The `terraform_data` resource records the currently selected workspace in state; it does not create an external resource.

```hcl filename="main.tf"
terraform {
  required_version = ">= 1.4.0"
}

resource "terraform_data" "environment" {
  input = {
    workspace = terraform.workspace
  }
}

output "active_workspace" {
  value = terraform.workspace
}

output "recorded_workspace" {
  value = terraform_data.environment.output.workspace
}
```

The two outputs make the selected workspace visible and show the value stored by that workspace's resource. The built-in [`terraform_data` resource](https://developer.hashicorp.com/terraform/language/resources/terraform-data) is available without configuring a cloud provider. Because this example has no `backend` block, Terraform uses its local backend. If you adapt it for an existing project, do not replace or reinitialize that project's backend just to follow the lab.

## 🧪 Step 2: Initialize and Create Two Workspaces

Initialize the directory, check the configuration, and create two named state instances:

```bash
terraform init
terraform fmt -check
terraform validate
terraform workspace show
terraform workspace new staging
terraform workspace new production
terraform workspace list
```

Initialization and validation should succeed. The first `workspace show` prints `default`. After the two `new` commands, the list contains `default`, `staging`, and `production`; the asterisk marks `production` as selected. Creating a workspace switches to it, while `terraform workspace select NAME` switches to one that already exists. The [workspace command reference](https://developer.hashicorp.com/terraform/cli/commands/workspace) documents these operations.

## ▶️ Step 3: Apply the Same Configuration to Separate State

Select `staging`, review its plan, and apply it interactively:

```bash
terraform workspace select staging
terraform plan
terraform apply
terraform output
terraform state list
```

On its first plan, Terraform should propose adding one `terraform_data.environment` resource. After you approve the apply, the outputs should report `staging`, and the state list should contain `terraform_data.environment`.

Now repeat in `production`:

```bash
terraform workspace select production
terraform plan
terraform apply
terraform output
terraform state list
```

The production plan should also propose one new resource instead of reporting the staging resource as already managed. After approval, its outputs report `production`. Each workspace has its own state for this configuration, while both runs use the same `main.tf`. This separation is state isolation only: resources created in a cloud account would still exist independently, and the backend credentials and configuration would still be shared.

## 🛠️ Step 4: Guard Commands Against the Wrong Target

Step 3 left `production` selected. Switch back to `staging` for this example, then check the selection against the intended environment. The guard stops before planning when the selection is unexpected:

```bash
terraform workspace select staging
```

```bash
expected_workspace=staging
actual_workspace="$(terraform workspace show)"

if [ "$actual_workspace" != "$expected_workspace" ]; then
  printf 'Refusing to continue: expected %s, selected %s\n' \
    "$expected_workspace" "$actual_workspace" >&2
  exit 1
fi

terraform plan -out=staging.tfplan
terraform show staging.tfplan
```

With `staging` selected, the guard continues and the plan should show no changes after Step 3. With `production` selected, it exits before running `plan` and prints both workspace names. Use the expected name supplied by a trusted deployment job rather than copying a value from an unreviewed shell session.

Review the plan before applying it. If a reviewed saved plan is used, apply that exact file with `terraform apply staging.tfplan`; do not silently generate a different plan between review and apply. Plan files can contain sensitive values, so keep them out of Git and store them only in access-controlled, short-lived CI artifacts. A workspace check helps prevent operator mistakes but cannot enforce authorization or isolate credentials.

## 🛠️ Step 5: Choose Workspaces or Separate Environment Roots

CLI workspaces fit deployments that use the same configuration and backend credentials, differ only in a small set of inputs, and need independent state. Examples include temporary preview instances or several similar test stacks with a controlled lifecycle. Use explicit environment values in the configuration, and make names unique where the provider requires globally unique resource names.

Prefer separate root configurations and backends when environments need different cloud accounts, credentials, access policies, regions, owners, or approval paths. A production operator should not be able to reach production merely by selecting `production` in a development directory. Separate roots can share child modules while keeping backend setup and credentials distinct:

```text
environments/
  development/
    main.tf
    backend.tf
  production/
    main.tf
    backend.tf
modules/
  application/
```

Each root is initialized against its intended backend and receives only the credentials allowed for that environment. Keep production credentials and state access restricted, use separate CI identities, and review plans in the environment's own pipeline. The [Terraform state workspace documentation](https://developer.hashicorp.com/terraform/language/state/workspaces) and [backend configuration guide](https://developer.hashicorp.com/terraform/language/backend) explain why workspaces are not intended for deployments that need distinct credentials or access controls.

## 🧪 Step 6: Clean Up the Lab

The lab's `terraform_data` resource has no cloud-side effects, but remove each state entry before deleting its workspace. Destroy one workspace at a time and confirm the prompt:

```bash
terraform workspace select production
terraform destroy
terraform workspace select staging
terraform destroy
terraform state list
```

Each destroy should report one resource removed. The final state list should be empty. Switch to `default`, then delete the now-empty named workspaces:

```bash
terraform workspace select default
terraform workspace delete production
terraform workspace delete staging
terraform workspace list
```

The remaining list should contain only `default`. Deleting a workspace is not a substitute for destroying infrastructure: Terraform refuses to delete a workspace that still tracks resources unless forced, and forcing deletion can orphan resources and lose their state. In a real environment, follow its approved decommission procedure and verify external resources before removing state.

## 🛠️ Further Reading

- [Terraform CLI workspaces](https://developer.hashicorp.com/terraform/cli/workspaces)
- [Terraform workspace commands](https://developer.hashicorp.com/terraform/cli/commands/workspace)
- [Workspaces in Terraform state](https://developer.hashicorp.com/terraform/language/state/workspaces)
- [Terraform backend configuration](https://developer.hashicorp.com/terraform/language/backend)
- [Organize configuration with workspaces](https://developer.hashicorp.com/terraform/tutorials/modules/organize-configuration)

---

---

## 🏁 Conclusion

CLI workspaces give one configuration separate state instances, which is convenient when deployments share a backend, credentials, and lifecycle. For environments that need independent access, blast-radius controls, or approvals, use separate root configurations and backends that share reviewed modules. Before production hardening, test that each pipeline identity can access only its intended backend and account.
