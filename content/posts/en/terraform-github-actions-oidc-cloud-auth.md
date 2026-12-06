---
title: 'Terraform and GitHub Actions: Secretless Cloud Access with OIDC'
publishedDate: '2026-07-21'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Replace stored AWS access keys with GitHub Actions OIDC, narrowly scoped IAM trust, short-lived credentials, and an approval-gated Terraform apply.'
thumbnail: '/images/terraform-github-actions-oidc-cloud-auth-thumbnail.webp'
readingTime: '10 min read'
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

Terraform automation often relies on an AWS access key stored as a GitHub secret. OpenID Connect (OIDC) lets a workflow prove its identity to AWS and receive temporary credentials instead. This tutorial sets up that trust, a main-branch plan, and an approved production apply without giving pull requests cloud access.

## 🌟 Exchange Workflow Identity for Temporary Credentials

GitHub Actions requests a signed OIDC token for a job; AWS Security Token Service exchanges it for short-lived role credentials. A trust policy can restrict which workflow identity may assume each role, so no AWS key needs to live in GitHub. See GitHub’s [AWS OIDC guide](https://docs.github.com/en/actions/security-for-github-actions/security-hardening-your-deployments/configuring-openid-connect-in-amazon-web-services) and [OIDC security overview](https://docs.github.com/en/actions/security-for-github-actions/security-hardening-your-deployments/about-security-hardening-with-openid-connect).

Use two IAM roles: a plan role trusted only for `main`, and an apply role trusted only for a protected GitHub `production` environment. Give each only the state-backend and infrastructure permissions it needs. A reviewed plan can still become stale if state or cloud conditions change before apply.

## 📋 Prerequisites

- AWS access to create an IAM OIDC provider, roles, trust policies, and scoped permission policies.
- A repository with Terraform configuration in `infra/`, a committed `.terraform.lock.hcl`, and remote state.
- A `production` GitHub environment requiring reviewers and allowing deployments from `main` only; see [environment protection](https://docs.github.com/en/actions/deployment/targeting-different-environments/using-environments-for-deployment).
- Repository variables `TERRAFORM_VERSION`, `TF_PLAN_ROLE_ARN`, `TF_APPLY_ROLE_ARN`, and `AWS_REGION`. They are identifiers, not credentials.

## 🛠️ Step 1: Register GitHub as an AWS OIDC Provider

In IAM, add an OpenID Connect provider with URL `https://token.actions.githubusercontent.com` and audience `sts.amazonaws.com`. Its ARN has this form:

```text
arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com
```

Replace the account number with yours. AWS validates the issuer and audience before checking role trust. Keep the provider audience aligned with the credentials action’s default AWS audience.

## 🛠️ Step 2: Constrain Each Role’s Trust Policy

Create a plan role with this trust policy. Substitute the exact, case-sensitive organization and repository names.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "Federated": "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com"
      },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub": "repo:OWNER/REPOSITORY:ref:refs/heads/main"
        }
      }
    }
  ]
}
```

For the apply role, use the same provider, action, and audience, but set `sub` to `repo:OWNER/REPOSITORY:environment:production`. Since this subject names an environment, restrict that environment to `main` and require a reviewer. Keep both subjects exact; a wildcard broadens trust. If you rename the environment, update the subject too.

Attach separate permission policies based on the configuration’s AWS actions and resource ARNs; do not grant administrator access. Planning needs resource and state reads, plus narrowly scoped lock-object writes when using S3 state locking. Apply also needs only the mutations for resources this root module owns. State may contain sensitive values, so limit access to its bucket and key even for a read-only role.

## 🛠️ Step 3: Validate Pull Requests Without Cloud Credentials

Run pull-request checks in a separate workflow with no AWS credentials and no `id-token: write`. A proposed Terraform change or provider must not execute with cloud access. Use these steps with `contents: read`; backend-free initialization needs no AWS role:

```yaml
permissions:
  contents: read
steps:
  - run: terraform -chdir=infra fmt -check -recursive
  - run: terraform -chdir=infra init -backend=false -input=false -lockfile=readonly
  - run: terraform -chdir=infra validate
```

The checks should finish successfully without requesting an OIDC token.

## 🛠️ Step 4: Plan on Main and Gate Apply

Save this as `.github/workflows/terraform.yml`. Define the repository variables above. Before production, pin each action to a reviewed full commit SHA.

```yaml
name: Terraform
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
jobs:
  plan:
    if: github.event_name != 'pull_request' && github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: hashicorp/setup-terraform@v3
        with:
          terraform_version: ${{ vars.TERRAFORM_VERSION }}
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ vars.TF_PLAN_ROLE_ARN }}
          aws-region: ${{ vars.AWS_REGION }}
      - run: terraform -chdir=infra init -input=false -lockfile=readonly
      - run: terraform -chdir=infra plan -input=false -out=tfplan
      - uses: actions/upload-artifact@v4
        with:
          name: terraform-plan
          path: infra/tfplan
          retention-days: 1

  apply:
    needs: plan
    if: github.event_name != 'pull_request' && github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    environment: production
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: hashicorp/setup-terraform@v3
        with:
          terraform_version: ${{ vars.TERRAFORM_VERSION }}
      - uses: actions/download-artifact@v4
        with:
          name: terraform-plan
          path: infra
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ vars.TF_APPLY_ROLE_ARN }}
          aws-region: ${{ vars.AWS_REGION }}
      - run: terraform -chdir=infra init -input=false -lockfile=readonly
      - run: terraform -chdir=infra apply -input=false tfplan
```

`id-token: write` permits token requests, not AWS actions. The credentials action exchanges the token for temporary STS credentials, which the AWS provider reads from the environment. Plan and apply use different roles; apply waits for environment approval and consumes the saved plan. See Terraform’s [`plan`](https://developer.hashicorp.com/terraform/cli/commands/plan) and [`apply`](https://developer.hashicorp.com/terraform/cli/commands/apply) references.

Treat `tfplan` as sensitive because it can contain values marked sensitive. Limit artifact access, retain it briefly, and never upload it from an untrusted pull request. Both jobs check out the same event commit and initialize the same backend before using the plan.

## 🛠️ Step 5: Verify the Federation and Review the Plan

Open a pull request with a harmless change. The separate checks should format and validate it without OIDC. After review and merge to `main`, the plan job should assume the plan role and publish a one-day artifact. CloudTrail should show that role, not a user access key. For `AccessDenied`, distinguish a trust-subject mismatch from a missing resource permission.

Review the proposed changes, then approve the `production` deployment. Apply should assume its separate role and execute the saved plan. If state or configuration makes that plan stale, rerun planning and review the replacement. A run from another branch must not match the plan subject; the apply subject is constrained by the environment’s branch rule.

---

## 🏁 Conclusion

OIDC replaces a stored AWS key with short-lived credentials; exact subjects, separate roles, and environment approval control infrastructure changes. Before production, test both trust paths in a non-production account and audit action pins, resource permissions, and state access.
