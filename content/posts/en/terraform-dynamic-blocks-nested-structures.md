---
title: 'Terraform Dynamic Blocks and Nested Structures'
publishedDate: '2026-12-01'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
summary: 'Generate nested Terraform blocks from typed input and test an AWS listener rule locally with a mock provider.'
thumbnail: '/images/terraform-dynamic-blocks-nested-structures-thumbnail.webp'
topics:
  - id: 'terraform'
    name: 'Terraform'
    color: 'green'
  - id: 'infrastructure-as-code'
    name: 'Infrastructure as Code'
    color: 'brown'
---

Repeating nested blocks by hand makes a configuration harder to change as input grows. Terraform's `dynamic` blocks generate provider-defined blocks from collections while keeping their contents in one place.

## 🌟 What You Will Build

You will describe a weighted AWS Application Load Balancer listener rule with an outer `action` block and nested `target_group` blocks. A mock provider tests the configuration locally; the example does not create a load balancer or send traffic.

## 📋 Prerequisites

- Terraform CLI 1.7 or later; the example was checked with 1.15.8. Provider mocking requires Terraform 1.7 or later.
- Internet access for `terraform init` to download the pinned `hashicorp/aws` provider, version `5.100.0`.
- A shell and an empty working directory. No AWS account or credentials are needed for the mock test.

## 🛠️ Step 1: Define the Configuration

Create a new directory, enter it, and save the following as `main.tf`.

:::warning
The sample ARNs are syntactically valid placeholders, not real resources. Do not run `terraform apply` against AWS with them.
:::

```hcl filename="main.tf"
terraform {
  required_version = ">= 1.7.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "= 5.100.0"
    }
  }
}

variable "routes" {
  type = map(object({
    targets = list(object({
      arn    = string
      weight = number
    }))
  }))

  default = {
    primary = {
      targets = [
        { arn = "arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/stable/1111111111111111", weight = 80 },
        { arn = "arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/canary/2222222222222222", weight = 20 }
      ]
    }
  }

  validation {
    condition = length(var.routes) == 1 && alltrue([
      for route in values(var.routes) : length(route.targets) >= 2 && length(route.targets) <= 5 && alltrue([
        for target in route.targets : target.weight >= 0 && target.weight <= 999 && floor(target.weight) == target.weight
      ])
    ])
    error_message = "Provide one route with two to five targets and integer weights from 0 to 999."
  }
}

resource "aws_lb_listener_rule" "example" {
  listener_arn = "arn:aws:elasticloadbalancing:us-east-1:123456789012:listener/app/demo/1111111111111111/2222222222222222"
  priority     = 100

  dynamic "action" {
    for_each = var.routes
    iterator = route
    content {
      type = "forward"

      forward {
        dynamic "target_group" {
          for_each = route.value.targets
          iterator = target
          content {
            arn    = target.value.arn
            weight = target.value.weight
          }
        }
      }
    }
  }

  condition {
    host_header {
      values = ["example.com"]
    }
  }
}

output "configured_weights" {
  value = flatten([
    for action in aws_lb_listener_rule.example.action : [
      for forward in action.forward : [
        for target in forward.target_group : target.weight
      ]
    ]
  ])
}
```

The outer `route.value` holds one route; the inner `target.value` holds one item in its `targets` list. The explicit iterator names prevent confusion between levels. The fixed `forward` and `condition` blocks are written literally because this example always needs exactly one of each. The input validation is a teaching constraint, not a complete check of AWS quotas, ARN existence, or usable traffic weights.

`dynamic` generates nested blocks supported by the provider schema, not arbitrary attributes or meta-arguments such as `lifecycle`. Resource-level `for_each` instead creates separate resource instances. For an optional single nested block, a nullable object with `var.setting[*]` yields zero or one block. See the [dynamic block reference](https://developer.hashicorp.com/terraform/language/expressions/dynamic-blocks) and [splat expressions](https://developer.hashicorp.com/terraform/language/expressions/splat).

## 🧪 Step 2: Test the Blocks Locally

Save this test as `routes.tftest.hcl` in the same directory. It checks both the generated weights and a rejected empty input. `mock_provider` replaces AWS calls for these test runs only.

```hcl filename="routes.tftest.hcl"
mock_provider "aws" {}

run "generates_targets" {
  command = plan

  assert {
    condition     = toset(output.configured_weights) == toset([80, 20]) && length(output.configured_weights) == 2
    error_message = "Expected two target groups with weights 80 and 20."
  }
}

run "rejects_empty_routes" {
  command = plan

  variables {
    routes = {}
  }

  expect_failures = [var.routes]
}
```

Run these commands from the directory containing both files:

```bash
terraform init
terraform fmt -check
terraform validate
terraform test
```

`validate` should report success, and `terraform test` should report `2 passed, 0 failed`. The first test checks the output values; the second passes only when the input validation rejects an empty map. To experiment with another valid input, change the `routes` default or add a `variables` block in a test. An invalid weight or target count should fail validation. If initialization fails, check network access and provider installation settings; schema errors usually indicate a mistyped block or a different provider version.

## 🛠️ Step 3: Understand the Boundary and Clean Up

The [AWS provider reference](https://registry.terraform.io/providers/hashicorp/aws/5.100.0/docs/resources/lb_listener_rule) documents the actual rule schema. Mock tests do not verify AWS permissions, listener and target-group existence, quotas, networking, traffic distribution, or costs. A real deployment needs an existing compatible listener and target groups, real ARNs, a configured AWS provider, least-privilege credentials, a reviewed plan, and an appropriate state backend. Never put credentials or sensitive values in example inputs: Terraform state and plan files can contain sensitive data.

The test uses isolated mock state and does not need `terraform destroy`. When finished, leave the example directory and delete that directory, including `.terraform` and `.terraform.lock.hcl`, only if you no longer need it. Never delete state for real infrastructure as a cleanup substitute; use a reviewed destroy workflow instead.

---

## 🏁 Conclusion

An outer iterator can supply values to nested dynamic blocks without duplicating the provider's structure. The mock test verifies the generated configuration locally; validate a real listener, permissions, and routing separately before deployment.
