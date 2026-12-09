---
title: 'Import Existing Infrastructure with Terraform Import Blocks'
publishedDate: '2026-09-27'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Declare an existing AWS S3 bucket in Terraform, import it into state with an import block, review the plan, and avoid accidental infrastructure changes.'
thumbnail: '/images/terraform-import-existing-resources-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: terraform
    name: Terraform
    color: green
  - id: infrastructure-as-code
    name: Infrastructure as Code
    color: brown
  - id: testing
    name: Testing
    color: orange
---

Infrastructure created by a console, another team, or an older tool can still be managed with Terraform. An import block connects an existing object to a resource address in configuration and lets `terraform plan` show the proposed state change before it is applied. This walkthrough imports an S3 bucket you already own; it does not create or modify a bucket during the import itself.

## 🌟 What You Will Learn

Terraform needs both a resource configuration and a state entry. The `import` block declares which existing provider object belongs at a particular Terraform address. Importing does not automatically produce a complete configuration for every setting on that object, so the plan review remains essential: reconcile the resource configuration with the live settings before applying any follow-up changes.

## 📋 Prerequisites

- Terraform CLI with support for configuration-driven import blocks.
- AWS CLI credentials or another configured AWS credential source with permission to inspect the bucket and write Terraform state.
- An existing S3 bucket that your organization authorizes you to import.
- A backend or local state location approved for this infrastructure. State can contain sensitive metadata; do not place it in a public repository.

Run `terraform version` and verify your AWS identity using the method approved for your environment. Do not paste credentials into the configuration.

## 🛠️ Step 1: Declare the Existing Resource

Replace the example bucket name with a bucket you own. The resource name is Terraform's address label; the bucket name is the provider object and import identifier.

```hcl filename="main.tf" {13-15,17-20}
terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

provider "aws" {
  region = "us-east-1"
}

resource "aws_s3_bucket" "logs" {
  bucket = "replace-with-an-existing-bucket-you-own"
}

import {
  to = aws_s3_bucket.logs
  id = "replace-with-an-existing-bucket-you-own"
}
```

The AWS provider uses the bucket name as the import identity for `aws_s3_bucket`. Check the [resource import documentation](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket#import) for the resource type you are importing; other resources may use an ARN, numeric ID, or composite identifier.

## 🛠️ Step 2: Initialize and Validate the Configuration

Initialize the provider and run Terraform's local checks before planning an import.

```bash
terraform init
terraform fmt -check
terraform validate
```

Expected result: initialization selects the AWS provider and records its checksums in `.terraform.lock.hcl`; formatting and validation complete without errors. Commit the lock file in a real project so collaborators use the same provider build.

## 🧪 Step 3: Review the Import Plan

Create a saved plan and inspect it before changing state. The bucket name in the configuration and the import identity must both refer to the same existing bucket.

```bash
terraform plan -out=import.tfplan
terraform show -no-color import.tfplan
```

Expected result: the plan identifies `aws_s3_bucket.logs` for import. It should not propose creating a new bucket or changing or destroying the existing one. If Terraform proposes an update, replacement, or deletion, stop. Check the provider's current resource schema and add configuration that reflects the actual bucket settings before planning again.

For a protected environment, keep saved plans private and short-lived. Plan files can contain sensitive values even when normal terminal output masks them.

## ▶️ Step 4: Import and Confirm the State Address

After reviewing and approving the import-only plan, apply that exact plan. This records the existing object in Terraform state; it does not create the bucket.

```bash
terraform apply import.tfplan
terraform state show aws_s3_bucket.logs
terraform plan
```

Expected result: `terraform state show` displays the imported bucket under the address `aws_s3_bucket.logs`. The fresh plan should report no changes if the configuration represents the managed settings. If it proposes changes, compare those values with the live bucket before applying anything.

An import block can remain in configuration as a record of how the resource entered management. Once the object exists at that address in state, later plans do not import it again. Do not import the same remote object to multiple Terraform addresses or multiple independent states that can both modify it.

## 🛠️ Step 5: Reconcile Settings and Protect State

The small resource block above is intentionally a starting point, not a full security configuration. S3 versioning, encryption, lifecycle, public-access controls, and policies may be managed by separate resources or policies. Inventory the live bucket, decide which settings this Terraform module owns, and add matching configuration before permitting a change plan.

In a team environment, use a remote backend with access control, versioning or recovery, and locking where supported. Review who can run `apply`, keep state backups protected, and avoid writing secrets into resource arguments when a supported secret reference is available. The [Terraform import guide](https://developer.hashicorp.com/terraform/language/import) describes declarative imports and resource addressing.

---

## 🏁 Conclusion

An import block binds an existing provider object to a configured Terraform address through a reviewable plan. The import updates state, while later plans reconcile configuration with the remote settings. Before production use, inventory every setting the team intends to manage, verify the plan contains no unintended mutation, and store the resulting state in a protected, recoverable backend.
