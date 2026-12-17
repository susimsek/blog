---
title: 'Test Terraform Modules with terraform test and Mock Providers'
publishedDate: '2026-08-03'
category:
  id: programming
  name: Programming
updatedDate: '2026-11-30'
summary: 'Test Terraform modules with fmt, validate, plan, terraform test, and mock providers; keep fast checks separate from credentialed integration tests and clean up safely.'
thumbnail: '/images/terraform-test-modules-provider-mocks-thumbnail.webp'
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

Terraform configurations are executable infrastructure plans, so a syntax check alone cannot prove that a module uses its inputs correctly. This tutorial builds a small S3 bucket module and tests its planned configuration with Terraform's native test framework and a mocked AWS provider. The same workflow also shows where formatting, validation, planning, and real-provider integration tests belong.

## 🌟 What You Will Test

Use fast, deterministic tests to check module behavior before credentials or cloud accounts enter the picture. Then add a separate integration stage only when the behavior depends on a real provider or service.

- `terraform fmt` checks consistent HCL formatting.
- `terraform validate` checks configuration structure and types after initialization.
- `terraform test` runs assertions from `.tftest.hcl` files.
- `mock_provider` supplies predictable provider behavior without making cloud API calls.
- A real `terraform plan` or `apply` remains a separate, credentialed check.

Mocked tests do not prove that AWS accepts a resource, that permissions are sufficient, or that an API behaves as expected. Keep at least one controlled integration test for those boundaries when the module's risk justifies it.

## 📋 Prerequisites

The sample targets Terraform 1.7 or later because that release introduced provider mocking. Install Terraform, use a shell, and have network access to download the AWS provider plugin. No AWS account or AWS credentials are needed for the mocked test.

You should be comfortable with a Terraform root module, resources, variables, and outputs. For the exact test language, see [Terraform tests](https://developer.hashicorp.com/terraform/language/tests); for provider doubles and generated values, see [Mock providers](https://developer.hashicorp.com/terraform/language/tests/mocking).

## 🛠️ Step 1: Create a Small Module to Test

Start with a resource whose input-to-configuration relationship is easy to assert. Create `main.tf` in an empty directory:

```hcl
terraform {
  required_version = ">= 1.7.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = "us-east-1"
}

variable "bucket_name" {
  type        = string
  description = "Name assigned to the example S3 bucket."
}

resource "aws_s3_bucket" "example" {
  bucket = var.bucket_name

  tags = {
    ManagedBy = "Terraform"
  }
}

output "bucket_name" {
  value = aws_s3_bucket.example.bucket
}
```

The example pins the AWS provider to the 5.x minor-compatible range; `terraform init` records the selected version in `.terraform.lock.hcl`. Commit that lock file so local and CI runs use the same provider build. In a real module, choose the provider range that matches the versions you support.

## 🛠️ Step 2: Write a Test with a Mock Provider

Place the test under `tests/bucket.tftest.hcl`. Terraform discovers `.tftest.hcl` files in the root and its default `tests` directory. `mock_provider "aws" {}` prevents the run from configuring a live AWS provider, while the assertion verifies a value that comes directly from the module's planned resource.

```hcl filename="bucket.tftest.hcl" {1,4,11}
mock_provider "aws" {}

run "uses_the_requested_bucket_name" {
  command = plan

  variables {
    bucket_name = "example-test-bucket"
  }

  assert {
    condition     = aws_s3_bucket.example.bucket == "example-test-bucket"
    error_message = "The bucket must use the configured bucket_name."
  }
}
```

This is deliberately a plan test: it checks the configuration without creating infrastructure. Mock providers can also generate fake computed attributes or accept overrides, but those values are test fixtures, not evidence that a real AWS API will return the same result.

## 🧪 Step 3: Run the Test and Check Both Outcomes

Initialize without contacting a configured remote backend, then validate and run the test:

```sh
terraform init -backend=false
terraform validate
terraform test
```

Initialization downloads the provider plugin; validation should report that the configuration is valid. The test should finish with one passing run and no failures. Output wording can differ by Terraform version, but the run name should appear as successful.

To verify the failure path, temporarily change the expected bucket name in the assertion to `not-the-configured-name` and run `terraform test` again. Terraform should mark the run failed, print the custom `error_message`, and exit with a non-zero status. Restore the original expected value afterward. A test that has never failed under a deliberately broken expectation may not be wired into the command you think CI runs.

## 🧪 Step 4: Add Static Checks and a Plan Gate

Formatting and validation catch different classes of mistakes from test assertions. Run the formatting check recursively, initialize, and validate before any plan:

```sh
terraform fmt -check -recursive
terraform init -backend=false -input=false
terraform validate
terraform test
```

`terraform fmt -check` exits non-zero when files need formatting; it does not rewrite them. `terraform validate` checks syntax, references, and types, but it does not contact remote services or confirm that a deployment will succeed. `terraform test` runs the assertions, including the mocked plan above.

For a module whose plan needs provider credentials or reads remote data, add a separate plan job with short-lived credentials and a reviewed variable set. Replace the sample with a valid, globally unique bucket name; the test-only variable above does not supply a value to this separate plan:

```sh
terraform init -input=false
terraform plan -input=false -var='bucket_name=replace-with-a-unique-bucket-name' -out=tfplan
```

Treat this as a credentialed environment check, not a unit test. A plan can read from a provider and may expose sensitive values in logs or saved plan artifacts, so restrict access and retention. Do not make untrusted pull-request code inherit deployment credentials.

## ▶️ Step 5: Separate Real-Provider Integration Tests

Mocking answers whether your configuration expresses the expected intent. It cannot verify real permissions, provider API compatibility, or service-side constraints. For those questions, use a dedicated test account or isolated project, tightly scoped credentials, disposable names, and explicit spending limits.

:::warning
Terraform's test framework can run real apply operations. By default, a `run` block uses `command = apply`; after a test file completes, Terraform attempts to destroy the resources it created. Cleanup can fail, so inspect the output and retain a manual cleanup procedure. Do not run apply-based tests against a production account or a shared state file.
:::

Keep mocked unit-style tests and real-provider tests distinct in CI. Run the mocked suite on ordinary changes; run integration tests only in a protected job with the required credentials and cleanup monitoring. This keeps routine feedback fast while preserving a place to test real provider behavior.

---

## 🏁 Conclusion

`terraform fmt`, `terraform validate`, plan-based `terraform test`, and provider mocks give module changes a repeatable fast-feedback loop. Add real-provider tests only for behavior mocks cannot establish, and isolate their credentials, state, costs, and cleanup. Before production use, exercise the module in a disposable account and confirm that both creation and teardown succeed.
