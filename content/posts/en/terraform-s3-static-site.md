---
title: 'Publish a Static Site on S3 with Terraform'
publishedDate: '2026-11-05'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Create a public S3 website with Terraform, upload an index and error page, verify the endpoint, and remove the lab resources.'
thumbnail: '/images/terraform-s3-static-site-thumbnail.webp'
topics:
  - id: 'terraform'
    name: 'Terraform'
    color: 'green'
  - id: 'infrastructure-as-code'
    name: 'Infrastructure as Code'
    color: 'brown'
---

S3 can serve a static site without a web server, while Terraform keeps its infrastructure and content uploads reproducible. This lab builds a small public website using the S3 website endpoint and then removes it.

## 🌟 What You Will Build

You will create a dedicated bucket, configure its index and error documents, publish two HTML files, and test the result.

:::warning
The bucket policy allows anyone to read every object in this bucket, so use it only for intentionally public files. This is an HTTP-only learning example, not a secure production architecture.
:::

For HTTPS and a private bucket, use CloudFront with origin access control (OAC) and the S3 REST endpoint, not the website endpoint. That changes website-specific index and error handling and requires additional configuration. See [AWS's secure static website guidance](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/getting-started-secure-static-website.html).

## 📋 Prerequisites

- Terraform CLI 1.5 or later, AWS CLI v2, a Bash-compatible shell, `curl`, and network access to the provider registry and AWS.
- A disposable AWS account or approved sandbox, with an authenticated AWS CLI profile and permissions to create, read, update, and delete S3 buckets, website configuration, public-access settings, bucket policies, and objects. Do not embed credentials in Terraform files.
- Permission from your administrator to use a public bucket. Account- or organization-level Block Public Access and policies can prevent this lab; do not weaken shared controls to make it work. See [AWS access settings](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html).
- A globally unique general-purpose bucket name in the AWS partition and a region that supports S3 website hosting. Storage, requests, and data transfer may incur charges.

## 🛠️ Step 1: Create the Site Files

Work in a new empty directory, separate from existing Terraform state:

```bash
mkdir terraform-s3-site
cd terraform-s3-site
mkdir site
```

Create `site/index.html`:

```html filename="index.html"
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Terraform S3 lab</title>
  </head>
  <body>
    <h1>Hello from S3</h1>
    <p>Published with Terraform.</p>
  </body>
</html>
```

Create `site/error.html`:

```html filename="error.html"
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Not found</title>
  </head>
  <body>
    <h1>Page not found</h1>
  </body>
</html>
```

## 🛠️ Step 2: Define the Infrastructure

Create `main.tf` in the lab directory. The two ACL controls remain enabled; only the two controls that prevent public bucket policies are disabled for this bucket. The explicit dependency ensures the access-block settings are applied before the public policy.

```hcl filename="main.tf"
terraform {
  required_version = ">= 1.5.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

variable "bucket_name" {
  description = "Globally unique name for this disposable public bucket"
  type        = string
}

variable "aws_region" {
  description = "AWS region for the website bucket"
  type        = string
  default     = "us-east-1"
}

provider "aws" {
  region = var.aws_region
}

resource "aws_s3_bucket" "site" {
  bucket = var.bucket_name
}

resource "aws_s3_bucket_public_access_block" "site" {
  bucket = aws_s3_bucket.site.id

  block_public_acls       = true
  ignore_public_acls      = true
  block_public_policy     = false
  restrict_public_buckets = false
}

resource "aws_s3_bucket_website_configuration" "site" {
  bucket = aws_s3_bucket.site.id

  index_document {
    suffix = "index.html"
  }

  error_document {
    key = "error.html"
  }
}

resource "aws_s3_bucket_policy" "public_read" {
  bucket = aws_s3_bucket.site.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "PublicRead"
      Effect    = "Allow"
      Principal = "*"
      Action    = "s3:GetObject"
      Resource  = "${aws_s3_bucket.site.arn}/*"
    }]
  })

  depends_on = [aws_s3_bucket_public_access_block.site]
}

resource "aws_s3_object" "pages" {
  for_each = toset(["index.html", "error.html"])

  bucket       = aws_s3_bucket.site.id
  key          = each.value
  source       = "${path.module}/site/${each.value}"
  source_hash  = filemd5("${path.module}/site/${each.value}")
  content_type = "text/html; charset=utf-8"
}

output "website_url" {
  value = "http://${aws_s3_bucket_website_configuration.site.website_endpoint}"
}
```

The policy grants `s3:GetObject`, not public listing or writing; knowing an object key is enough to read it. Never put secrets or private files in this bucket. `source_hash` detects local page changes on the next plan; it is stored in Terraform state. See the provider references for [website configuration](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket_website_configuration) and [S3 objects](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_object).

This example manages only the two named files, not an entire build directory. For a larger site, account for every generated asset and its correct content type; S3 does not execute server-side application code.

## ▶️ Step 3: Initialize and Deploy

Select your approved profile and choose a bucket name that you own and that is not already taken. Use lowercase letters, digits, and hyphens; the example name must be replaced. Keep the same variables and local state for the whole lab.

```bash
export AWS_PROFILE=your-sandbox-profile
export TF_VAR_bucket_name=replace-with-your-unique-site-bucket
export TF_VAR_aws_region=us-east-1
aws sts get-caller-identity
terraform fmt -check
terraform init
terraform validate
terraform plan -out=tfplan
terraform show tfplan
```

Check the AWS account and review the plan: it should add the bucket, access block, website configuration, policy, and two objects. Stop if the account, name, region, or proposed changes are wrong. A name collision requires another name. `validate` checks configuration, not AWS permissions or public reachability. Terraform stores state and saved plans locally here; restrict access to both and do not commit them or credentials. In a team, use an appropriately secured remote state backend and commit the provider lock file.

Apply only after reviewing the saved plan:

```bash
terraform apply tfplan
terraform output -raw website_url
```

The saved-plan apply executes without an additional approval prompt. If AWS rejects the policy, inspect account and organization restrictions with an administrator; do not disable them blindly. The example does not change those higher-level controls.

## 🧪 Step 4: Verify and Update

Use the website URL, not the S3 REST endpoint. These requests are deliberately HTTP, so do not transmit credentials or sensitive data.

```bash
SITE_URL="$(terraform output -raw website_url)"
curl -i "$SITE_URL/"
curl -i "$SITE_URL/does-not-exist.html"
```

The first response should be `200` with `Hello from S3`; the second should be `404` with the custom error page. AWS documents that an inaccessible existing object can instead return `403`, revealing whether a key exists. For unexpected `403` responses, check the URL, policy, access-block settings at all levels, object ownership and encryption, and explicit organizational denies. See [AWS website permissions](https://docs.aws.amazon.com/AmazonS3/latest/userguide/WebsiteAccessPermissionsReqd.html).

Edit `site/index.html`, run `terraform plan`, review the object update, and run `terraform apply` to publish it. Changes outside Terraform may cause drift; run a fresh plan to inspect it. S3 website endpoints do not support HTTPS; adding a custom domain alone does not change that. See [S3 website endpoints](https://docs.aws.amazon.com/AmazonS3/latest/userguide/WebsiteEndpoints.html).

## 🛠️ Step 5: Clean Up

From the same directory, profile, and environment, review the destroy plan and then destroy the lab:

```bash
terraform plan -destroy -out=destroy.tfplan
terraform show destroy.tfplan
terraform apply destroy.tfplan
```

Confirm the bucket is gone in the AWS console or CLI and check for remaining charges. Terraform deletes the two managed objects before deleting the bucket. Unmanaged objects, object versions, or retention rules can prevent deletion; inspect them and remove them only after confirming they are disposable. Do not remove state until destruction succeeds. Once confirmed, delete the local lab directory, including state and plan files, according to your data-handling policy.

---

## 🏁 Conclusion

You published and tested a two-page static site using Terraform and S3, then removed the resources. For a real public site, start with a private S3 origin and CloudFront OAC, HTTPS, appropriate error handling, and a deployment process suited to all of your assets.
