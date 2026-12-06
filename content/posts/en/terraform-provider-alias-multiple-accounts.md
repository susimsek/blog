---
title: 'Use Terraform Provider Aliases Across AWS Accounts and Regions'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Configure distinct AWS provider aliases for separate regions and accounts, assume a target role, and verify each identity with read-only Terraform data sources.'
thumbnail: '/images/terraform-provider-alias-multiple-accounts-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: terraform
    name: Terraform
    color: green
  - id: infrastructure-as-code
    name: Infrastructure as Code
    color: brown
  - id: security
    name: Security
    color: yellow
---

A single Terraform configuration can manage resources in more than one AWS region or account. Provider aliases make each target explicit, but an alias alone does not change identity: credentials and role assumption determine the account, while the provider's `region` determines the regional endpoint. This tutorial configures a second account and region, then verifies both identities without creating infrastructure.

## 🌟 What You Will Build

The default `aws` provider uses the credentials supplied by your normal AWS credential chain. An aliased provider uses a different region and assumes a role in a target account. Two `aws_caller_identity` data sources then show which account each configuration reaches. This read-only check is a useful guard before adding resources to a multi-account module.

## 📋 Prerequisites

- Terraform CLI and the AWS provider initialized in a working directory.
- A configured AWS identity for the source account, such as an approved role or short-lived CLI session.
- A target account ID and an IAM role ARN that the source identity is allowed to assume. The target role's trust policy must also trust the source principal.
- Permission to call AWS STS `GetCallerIdentity` in both contexts.

Do not put access keys in Terraform files. Use your organization's approved credential chain, and confirm which AWS identity your shell currently uses before planning.

## 🛠️ Step 1: Configure the Default and Aliased Providers

The default provider targets `us-east-1` using the configured source credentials. The `eu_secondary` alias assumes a role in another account and targets `eu-west-1`. Account ID and role name are input values, not secrets; authentication still comes from the source credential chain.

```hcl filename="main.tf"
terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

variable "secondary_account_id" {
  type        = string
  description = "AWS account ID that hosts the secondary environment."
}

variable "terraform_role_name" {
  type        = string
  description = "IAM role name that the source identity can assume."
  default     = "TerraformDeployment"
}

provider "aws" {
  region = "us-east-1"
}

provider "aws" {
  alias  = "eu_secondary"
  region = "eu-west-1"

  assume_role {
    role_arn     = "arn:aws:iam::${var.secondary_account_id}:role/${var.terraform_role_name}"
    session_name = "terraform-eu-secondary"
  }
}

data "aws_caller_identity" "primary" {}

data "aws_caller_identity" "secondary" {
  provider = aws.eu_secondary
}

output "primary_account_id" {
  value = data.aws_caller_identity.primary.account_id
}

output "secondary_account_id" {
  value = data.aws_caller_identity.secondary.account_id
}
```

Provide the account ID through a local, untracked variable file or your team's approved Terraform variable mechanism:

```hcl filename="terraform.tfvars"
secondary_account_id = "222222222222"
```

Do not commit environment-specific values if your repository policy forbids them. The AWS provider's [assume-role configuration](https://registry.terraform.io/providers/hashicorp/aws/latest/docs#assume-role-configuration) documents the role ARN and optional session settings.

## 🧪 Step 2: Verify Both Provider Identities

Initialize and validate the provider configuration, then run a plan. The data sources make read-only identity calls; they do not create or change AWS resources.

```bash
terraform init
terraform fmt -check
terraform validate
terraform plan
terraform apply
terraform output primary_account_id
terraform output secondary_account_id
```

Expected result: the plan reads both caller identities and proposes no managed resources. Applying this data-only configuration stores the outputs in Terraform state without creating or changing AWS resources. The primary output should match the source account, and the secondary output should match `secondary_account_id`. The regions are configured separately in `main.tf`; the account identity check does not prove regional service availability.

If Terraform cannot assume the role, check that the source credentials are valid, the caller has permission for `sts:AssumeRole`, the target role trust policy allows that caller, and the account ID and role name are correct. Avoid broadening the role policy simply to make the test pass.

## 🛠️ Step 3: Route a Resource or Child Module to the Alias

When you add an AWS resource to the root module, select the alias explicitly. This example shows the provider assignment; use a globally unique bucket name and review the plan before creating anything.

```hcl filename="secondary-resource.tf"
resource "aws_s3_bucket" "secondary_logs" {
  provider = aws.eu_secondary
  bucket   = "replace-with-a-globally-unique-name"
}
```

For a child module that should use the aliased configuration as its default AWS provider, pass it explicitly:

```hcl filename="module.tf"
module "eu_storage" {
  source = "./modules/storage"

  providers = {
    aws = aws.eu_secondary
  }
}
```

Provider configurations are not automatically inherited by a child module through an alias. The child module should declare its required provider source, while the calling module maps the child's `aws` provider to `aws.eu_secondary`. HashiCorp's [provider configuration documentation](https://developer.hashicorp.com/terraform/language/modules/develop/providers) explains provider inheritance and aliases.

## 🛠️ Step 4: Keep Account Boundaries Explicit

Use a distinct alias for each account-and-region combination that needs an independent provider configuration. Give the aliases descriptive names such as `prod_eu` or `shared_services`; avoid relying on whichever provider happens to be the default.

For production, use short-lived credentials and least-privilege roles, keep target account IDs visible in review, and make the plan show which provider each resource uses. A provider alias is routing configuration, not an authorization boundary by itself: IAM policies, trust relationships, state access, and review controls still determine what the run can do.

---

## 🏁 Conclusion

Provider aliases make multi-account and multi-region targets explicit in configuration. The default provider and an alias can use different regions, and `assume_role` can select a target account when the source credentials and trust policy permit it. Before adding production resources, verify each identity with read-only data sources, pin provider versions through the lock file, and require a reviewed plan for every target account.
