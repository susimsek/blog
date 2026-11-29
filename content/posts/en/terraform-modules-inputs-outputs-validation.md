---
title: 'Terraform Modules: Inputs, Outputs, and Validation'
publishedDate: '2026-11-23'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Build a provider-free Terraform child module with typed inputs, validation, and outputs, then call it from a root module and verify its contract safely.'
thumbnail: '/images/terraform-modules-inputs-outputs-validation-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: 'terraform'
    name: 'Terraform'
    color: 'green'
  - id: 'infrastructure-as-code'
    name: 'Infrastructure as Code'
    color: 'brown'
---

A Terraform module is useful when it gives a repeated configuration a clear interface, not merely when files are moved into a subdirectory. This tutorial builds a small child module that accepts a service name, an environment, and string tags, validates those inputs, and returns a normalized name and merged tags. The example uses no provider or cloud account, so you can explore the module contract without creating infrastructure.

## 🌟 What You Will Learn

You will separate a root module from a local child module, define typed input variables with validation rules, and expose selected values through outputs. You will also run a valid plan and deliberately submit an invalid environment to see Terraform stop with a useful error.

## 📋 Prerequisites

- Terraform CLI installed and available as `terraform`; the example uses standard Terraform 1.x language features.
- A terminal with a POSIX-compatible shell.
- No cloud credentials or provider plugins are needed. The configuration has no resources and only writes a local state file when you apply it.

## 🛠️ Step 1: Create the Root and Child Module Layout

The directory where you run Terraform is the root module. A `module` block in that configuration calls the child module. Start in a new, empty directory so the later local state file cannot be confused with another project.

```bash
mkdir -p terraform-modules-lab/modules/service-labels
cd terraform-modules-lab
```

The layout will be:

```text
terraform-modules-lab/
├── main.tf
├── outputs.tf
├── variables.tf
└── modules/
    └── service-labels/
        ├── main.tf
        ├── outputs.tf
        └── variables.tf
```

Terraform loads all `.tf` files in a module directory together; filenames such as `main.tf` and `variables.tf` are conventions that make the interface easier to find.

## 🛠️ Step 2: Define the Child Module Contract

The child module owns its input requirements. Type constraints reject values of the wrong shape, while validation blocks enforce rules that a type alone cannot express. Save these three files under `modules/service-labels/`.

```hcl filename="variables.tf"
variable "service_name" {
  description = "Lowercase service identifier used in the generated name."
  type        = string

  validation {
    condition = (
      length(var.service_name) >= 2 &&
      length(var.service_name) <= 32 &&
      can(regex("^[a-z][a-z0-9-]*[a-z0-9]$", var.service_name))
    )
    error_message = "service_name must be 2-32 lowercase letters, digits, or hyphens, start with a letter, and end with a letter or digit."
  }
}

variable "environment" {
  description = "Deployment environment included in the generated name and tags."
  type        = string

  validation {
    condition     = contains(["dev", "staging", "prod"], var.environment)
    error_message = "environment must be one of: dev, staging, prod."
  }
}

variable "tags" {
  description = "Additional string tags to merge with the standard service tags."
  type        = map(string)
  default     = {}
}
```

An empty `tags` map is a useful default because callers can omit optional metadata. The child module derives its values from the validated inputs; it does not create a resource or claim that these values have been applied to a cloud object.

```hcl filename="main.tf"
locals {
  resource_name = "${var.service_name}-${var.environment}"
  tags = merge(var.tags, {
    Service     = var.service_name
    Environment = var.environment
  })
}
```

```hcl filename="outputs.tf"
output "resource_name" {
  description = "Normalized name for a resource managed by the caller."
  value       = local.resource_name
}

output "tags" {
  description = "Caller tags combined with the standard service tags."
  value       = local.tags
}
```

If a caller supplies a `Service` or `Environment` key, the later map passed to `merge` takes precedence. This makes the standard values authoritative while preserving unrelated caller tags.

## 🛠️ Step 3: Call the Module from the Root Module

The root module owns defaults and decides how to wire its inputs. The module source is a literal relative path: `./modules/service-labels`. Local module sources do not use a `version` argument. Save the following root files beside the `modules/` directory.

```hcl filename="variables.tf"
variable "service_name" {
  description = "Service identifier passed to the child module."
  type        = string
  default     = "orders-api"
}

variable "environment" {
  description = "Deployment environment passed to the child module."
  type        = string
  default     = "staging"
}

variable "tags" {
  description = "Additional metadata passed to the child module."
  type        = map(string)
  default = {
    owner = "platform"
  }
}
```

```hcl filename="main.tf"
module "service_labels" {
  source = "./modules/service-labels"

  service_name = var.service_name
  environment  = var.environment
  tags         = var.tags
}
```

The module call maps caller expressions to child-module variables. This explicit mapping is the module's input boundary; the child does not automatically inherit variables declared by the root. Read [HashiCorp's module overview](https://developer.hashicorp.com/terraform/language/modules) and [module block reference](https://developer.hashicorp.com/terraform/language/block/module) for module structure and source rules.

```hcl filename="outputs.tf"
output "resource_name" {
  description = "Name calculated by the service_labels child module."
  value       = module.service_labels.resource_name
}

output "effective_tags" {
  description = "Tags calculated by the service_labels child module."
  value       = module.service_labels.tags
}
```

Child outputs are addressed as `module.<block label>.<output name>`. They are only visible to the caller when that caller declares its own output or uses the value in another expression.

## 🧪 Step 4: Format, Validate, and Inspect the Plan

Run the checks from the root module directory. Initialization records the local module dependency; `-backend=false` keeps this lab independent from any configured remote backend. Since the example declares no providers or resources, Terraform has nothing to download or provision.

```bash
terraform fmt -recursive
terraform init -backend=false
terraform validate
terraform plan -input=false
```

Formatting should complete without changing the HCL further, initialization should report success, and validation should say the configuration is valid. The plan should contain no resource additions, updates, or destructions. It may show calculated output values; it must not propose cloud infrastructure because the configuration has no resource blocks.

Apply the no-resource configuration to persist its outputs in the lab's local state, then inspect them:

```bash
terraform apply -input=false -auto-approve
terraform output
```

The apply summary should report `0 added, 0 changed, 0 destroyed`. The output should include `resource_name = "orders-api-staging"` and an `effective_tags` map containing `owner = "platform"`, `Service = "orders-api"`, and `Environment = "staging"`.

## 🧪 Step 5: Exercise Validation and Reuse the Interface

A module contract is easier to maintain when invalid input fails before infrastructure changes. Override the root value to test the child module's environment rule:

```bash
terraform plan -input=false -var='environment=qa'
```

Terraform should exit with a non-zero status and show the child module's message that `environment` must be `dev`, `staging`, or `prod`. The plan does not modify state. Restore a valid input by rerunning the command with `-var='environment=prod'`, or omit `-var` to use the root default.

Try the naming boundary as well:

```bash
terraform plan -input=false -var='service_name=Orders API'
```

The child validation should reject spaces and uppercase characters. A value such as `orders-api` passes. Type constraints and validation blocks are documented in [HashiCorp's input variable guide](https://developer.hashicorp.com/terraform/language/values/variables).

As this interface grows, add an input only when callers need to control that behavior, document defaults and constraints, and keep outputs limited to stable values that callers actually consume. When using a registry module instead of a local path, select a reviewed module version and use a deliberate version constraint; after changing `source` or the constraint, run `terraform init` to update the installed module. The [module block reference](https://developer.hashicorp.com/terraform/language/block/module) describes source and version behavior.

This lab creates no infrastructure, but `terraform apply` writes a local state file. From the lab directory, remove that lab-only state when you are finished:

```bash
rm -f terraform.tfstate terraform.tfstate.backup
```

---

## 🏁 Conclusion

The child module now has a small, explicit API: typed and validated inputs enter through the module block, and named outputs return values the root module can choose to expose. This separation makes reuse and review easier without hiding how a value is calculated. Before publishing a shared module, add automated tests for valid and invalid inputs, document compatibility expectations, and review any provider-specific resources in a disposable environment.
