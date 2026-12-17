---
title: 'Docker Image Security: SBOMs, Signing, and Verification in CI'
publishedDate: '2026-09-09'
updatedDate: '2026-12-05'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Generate an SPDX SBOM and provenance for a Docker image, sign its immutable digest with GitHub OIDC, and verify the expected workflow identity before deployment.'
thumbnail: '/images/docker-image-security-sbom-signing-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: 'docker'
    name: 'Docker'
    color: 'blue'
  - id: 'containerization'
    name: 'Containerization'
    color: 'orange'
  - id: 'security'
    name: 'Security'
    color: 'yellow'
---

A container tag tells you where an image can be found, but not what went into it or who published it. A useful CI security gate records the image inventory, signs the exact artifact, and checks the signer before deployment. This tutorial uses Docker Buildx, GitHub Actions, and Sigstore Cosign to connect those checks to one immutable digest.

## 🌟 Build an Image You Can Inspect and Authenticate

An SBOM (software bill of materials) is an inventory of software components. BuildKit can attach an SPDX SBOM and build provenance to an image; Cosign can sign the image digest with GitHub's OIDC identity. These controls answer different questions: the SBOM describes contents, provenance describes the build, and a verified signature establishes that a trusted workflow signed this particular digest. None proves that the software is vulnerability-free. See Docker's [SBOM attestation guide](https://docs.docker.com/build/metadata/attestations/sbom/) and Sigstore's [container signing guide](https://docs.sigstore.dev/cosign/signing/signing_with_containers/).

The flow below builds once, pushes to GitHub Container Registry (GHCR), signs the digest returned by the build action, then verifies that digest against an exact workflow identity and issuer. Deployment systems should consume that same digest rather than resolving a tag again.

```mermaid
flowchart LR
  accTitle: Container image signing workflow
  accDescr: Build and push an image, sign its digest, verify the signer identity and issuer, then deploy the verified digest.
  Build[Build and push] --> Digest[Image digest]
  Digest --> Sign[Sign digest]
  Sign --> Verify[Verify identity and issuer]
  Verify --> Deploy[Deploy verified digest]
```

## 📋 Prerequisites

- A Dockerfile and build context that produce the image you intend to publish. Review its base-image references, package installation, and build stages before automating the release.
- A GitHub repository with Actions enabled, and a GHCR package that the repository's `GITHUB_TOKEN` can publish to. Replace `ghcr.io/acme/payments-api` in the example with your lowercase package name.
- A workflow saved as `.github/workflows/image-security.yml`, triggered only from the protected `main` branch. Use branch protection and review rules appropriate to your repository.
- A runner with Docker Buildx and `jq` for the local SBOM check. The workflow installs Cosign with the official Sigstore installer action; pin every third-party action to a reviewed full commit SHA in production.
- Permission to configure `contents: read`, `packages: write`, and `id-token: write` for this publishing job. The OIDC permission enables token requests; it is not itself a registry or cloud permission.

## 🛠️ Step 1: Generate and Validate an SBOM

BuildKit creates attestations during the image build. For a local validation, use the local exporter: it writes the image filesystem and SBOM to a directory instead of loading the image into Docker's default image store. Docker documents this workflow and notes that the default image store does not preserve attestations; a registry push or containerd image store is needed when you want to retain them with an image. See [BuildKit SBOM attestations](https://docs.docker.com/build/metadata/attestations/sbom/) and the [`buildx build` reference](https://docs.docker.com/reference/cli/docker/buildx/build/).

Run this from the directory containing your Dockerfile. The check expects the generated document to be present and to have SPDX package data; adapt the package assertion if you intentionally build a minimal image with no packages.

```bash
SBOM_DIR="$(mktemp -d)"
docker buildx build \
  --sbom=true \
  --output "type=local,dest=${SBOM_DIR}" \
  .

test -s "${SBOM_DIR}/sbom.spdx.json"
jq -e '.spdxVersion != null and (.packages | type == "array" and length > 0)' \
  "${SBOM_DIR}/sbom.spdx.json" >/dev/null
```

The build should exit successfully, create `sbom.spdx.json`, and let `jq` return status zero. If the file is missing, check that the active builder supports BuildKit attestations and that the local exporter is being used. Keep the generated file as a validation artifact if useful, but do not treat it as a signed claim until you verify who produced it.

## 🛠️ Step 2: Publish the Image with Attestations

The workflow below publishes only on pushes to `main`. Buildx pushes the image directly to GHCR and returns the manifest digest as a step output. `sbom: true` enables the SBOM attestation, while `provenance: mode=max` requests detailed build provenance. Docker's [GitHub Actions attestation guide](https://docs.docker.com/build/ci/github-actions/attestations/) documents these action inputs and the registry requirement.

Save this as `.github/workflows/image-security.yml`. Set `IMAGE` to your package, make sure that package permits writes from the repository, and keep the workflow filename and branch aligned with the identity used in the verification step. The action major versions shown are the release lines checked for this tutorial ([Checkout](https://github.com/actions/checkout/releases), [Buildx](https://github.com/docker/setup-buildx-action/releases), [login](https://github.com/docker/login-action/releases), [build-push](https://github.com/docker/build-push-action/releases), [Cosign installer](https://github.com/sigstore/cosign-installer/releases)); tags can move, so production workflows should pin reviewed full commit SHAs.

```yaml filename="image-security.yml"
name: image-security
on:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  publish:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write
      id-token: write
    env:
      IMAGE: ghcr.io/acme/payments-api
    steps:
      - uses: actions/checkout@v7
      - uses: docker/setup-buildx-action@v4
      - uses: docker/login-action@v4
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - id: build
        uses: docker/build-push-action@v7
        with:
          context: .
          push: true
          tags: ${{ env.IMAGE }}:${{ github.sha }}
          sbom: true
          provenance: mode=max
      - uses: sigstore/cosign-installer@v4
      - name: Sign image digest
        env:
          DIGEST: ${{ steps.build.outputs.digest }}
        run: cosign sign --yes "${IMAGE}@${DIGEST}"
      - name: Verify image signature
        env:
          DIGEST: ${{ steps.build.outputs.digest }}
          CERTIFICATE_IDENTITY: https://github.com/${{ github.repository }}/.github/workflows/image-security.yml@refs/heads/main
        run: |
          cosign verify "${IMAGE}@${DIGEST}" \
            --certificate-identity="${CERTIFICATE_IDENTITY}" \
            --certificate-oidc-issuer="https://token.actions.githubusercontent.com"
```

The job needs `id-token: write` because Cosign requests a GitHub OIDC token for keyless signing; GitHub's [OIDC reference](https://docs.github.com/en/actions/reference/security/oidc) documents this permission and the token claims. The issuer and identity passed to verification limit acceptance to certificates issued for this repository's named workflow on `main`. A successful run means Cosign verified a signature for the exact digest and matched those identity constraints; it does not mean a human reviewed the source or that every dependency is safe. Keep pull-request validation separate and without signing permissions, so untrusted code cannot request a signing identity.

## 🧪 Step 3: Inspect the SBOM and Understand Its Scope

After the workflow succeeds, inspect the registry image by digest rather than by a tag that could later point elsewhere. Docker Scout can display an image SBOM with [`docker scout sbom`](https://docs.docker.com/reference/cli/docker/scout/sbom/); Scout uses an attached SBOM when available or can generate one by analyzing the image. Install and authenticate the Docker Scout CLI if you use this check.

```bash
IMAGE_REF="ghcr.io/acme/payments-api@sha256:REPLACE_WITH_BUILD_DIGEST"
docker scout sbom "$IMAGE_REF"
```

Expect an inventory of detected components, not a pass/fail vulnerability verdict. Compare it with your dependency lockfiles and the packages you knowingly install. In a multi-stage Dockerfile, BuildKit's default scan focuses on the final stage; build-only dependencies can be absent from that final SBOM. If those stages matter to your policy, configure `BUILDKIT_SBOM_SCAN_STAGE` or `BUILDKIT_SBOM_SCAN_CONTEXT` as described in Docker's [SBOM scope documentation](https://docs.docker.com/build/metadata/attestations/sbom/). Also remember that scanners may not identify every language ecosystem, copied binary, or dynamically downloaded component.

Use a separate vulnerability scanner and an explicit severity policy if the release must be blocked on known issues. The SBOM makes the inventory available for that decision; it is not a substitute for the scanner, an exception process, or review of newly disclosed vulnerabilities.

## 🧪 Step 4: Verify the Signature Outside the Build Step

For a deployment gate or a clean verification environment, use the digest recorded by the build job. Replace the placeholder with its `sha256:` value, and keep the identity exact: it includes the GitHub owner, repository, workflow path, and branch. The expected OIDC issuer for GitHub Actions is `https://token.actions.githubusercontent.com`. Sigstore requires identity and issuer constraints for keyless verification; consult its [verification guide](https://docs.sigstore.dev/cosign/verifying/verify/).

```bash
IMAGE_REF="ghcr.io/acme/payments-api@sha256:REPLACE_WITH_BUILD_DIGEST"
cosign verify "$IMAGE_REF" \
  --certificate-identity="https://github.com/OWNER/REPOSITORY/.github/workflows/image-security.yml@refs/heads/main" \
  --certificate-oidc-issuer="https://token.actions.githubusercontent.com"
```

On success, Cosign prints verified signature payloads and exits zero. A missing signature, altered digest, wrong issuer, or certificate identity that does not match the expected workflow should fail verification. Do not replace these constraints with `.*`: that would accept signatures from identities broader than the one your release policy trusts. For an image with multiple platform manifests, make sure your build, registry, verifier, and deployment agree on which digest is being signed and consumed.

GitHub's OIDC claims can vary with repository creation date and configuration. If the certificate identity does not match the example, inspect the certificate and token claims, then update the expected identity deliberately rather than broadening the match; GitHub documents the current [OIDC claims and subject formats](https://docs.github.com/en/actions/reference/security/oidc).

## 🧪 Step 5: Make Verification a Release Requirement

Pass the verified digest to the deployment system as an immutable reference, for example `ghcr.io/acme/payments-api@sha256:...`. Do not verify `:main` and then deploy `:main` in a later step; a tag can move between those operations. The image used by the runtime must be the one whose signature passed the identity check.

Test the gate with both a valid digest and a deliberately incorrect identity in a non-production workflow. The first should pass, and the second should return nonzero and block deployment. Also test the unsigned-image case. Preserve the build digest and workflow run URL in release metadata so an operator can trace a running image back to its publishing run. If the package is private, grant the deployment verifier read access without reusing the publisher's write token.

---

## 🏁 Conclusion

BuildKit's SBOM and provenance, a Cosign signature over the pushed digest, and identity-constrained verification form a traceable release check. Before relying on it in production, pin Actions by SHA, protect the publishing branch, test failure cases, define a separate vulnerability policy, and ensure deployment consumes only the digest that passed verification.
