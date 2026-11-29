---
title: 'Package and Publish Helm Charts to an OCI Registry'
publishedDate: '2026-11-27'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Package a versioned Helm chart, validate and render it, authenticate safely, publish it to an OCI registry, then pull and verify the exact chart version.'
thumbnail: '/images/helm-package-publish-oci-registry-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'helm'
    name: 'Helm'
    color: 'purple'
  - id: 'containerization'
    name: 'Containerization'
    color: 'orange'
---

A Helm chart is useful beyond the cluster where it was developed: teams can validate it, package a versioned archive, and distribute that artifact through an OCI-compatible registry. This tutorial takes a small chart from local checks to a registry reference, then pulls the same version back for inspection. The commands use placeholders for registry access and do not perform a live upload.

## 🌟 How Helm Charts Fit an OCI Registry

An OCI registry stores Helm chart artifacts alongside other OCI-compatible content. Helm derives the artifact name from `name` in `Chart.yaml` and its tag from the chart's semantic `version`. That is why the `helm push` destination is the registry and namespace path only: Helm appends the chart name and version itself. For downloads and inspection, include the chart name in the OCI reference and select its version with `--version`.

Treat a chart version as a release artifact. Changing a chart template or its default values changes the chart package, so increment `version` before packaging a new release. `appVersion` describes the application version and is informational; it does not set the OCI tag. See the [Helm OCI registry guide](https://helm.sh/docs/topics/registries/) and [chart structure reference](https://helm.sh/docs/topics/charts/) for the full rules.

## 📋 Prerequisites

- Helm 3.8 or later, where OCI support is enabled by default. Check with `helm version`.
- A shell, Git, and basic familiarity with Helm charts and Kubernetes manifests.
- Access to an OCI registry that supports Helm artifacts, plus a token with permission to push and pull from the target namespace. No Kubernetes cluster is needed for the packaging and rendering steps.
- A secure way to inject the registry token into your environment, such as a CI secret store or a password manager. Do not put a real token in a chart, shell script, source file, or command-line argument.

## 🛠️ Step 1: Create a Chart with a Release Version

Generate a starter chart and move into its directory:

```bash
helm create web-api
cd web-api
```

Open `Chart.yaml` and set stable chart identity and version metadata. For this walkthrough, the relevant fields are:

```yaml
apiVersion: v2
name: web-api
description: A Helm chart for a small web API
type: application
version: 0.1.0
appVersion: '1.8.0'
```

Keep `name` aligned with the chart directory and use a valid semantic chart version. Increment `version` whenever the packaged chart changes, even when the application image version does not. Update `appVersion` when the application release changes; it is not a substitute for the chart version. The [Helm chart guide](https://helm.sh/docs/topics/charts/) describes these fields and the files that can be included in a chart.

## 🧪 Step 2: Lint, Render, and Package Locally

Run the chart checks before creating a distributable archive:

```bash
helm lint .
helm template web-api-preview . --namespace preview > ../rendered.yaml
```

`helm lint` should finish with a chart-passed message and no errors. `helm template` renders the Kubernetes manifests locally; it does not contact a cluster or create resources. Review `../rendered.yaml` for the expected image, ports, labels, resource settings, and namespace. The generated starter chart can contain example configuration, so remove or adjust anything the application does not use before publishing. See the official references for [`helm lint`](https://helm.sh/docs/helm/helm_lint/) and [`helm template`](https://helm.sh/docs/helm/helm_template/).

Move back to the parent directory, create an artifact directory, and package the chart:

```bash
cd ..
mkdir -p dist
helm package ./web-api --destination ./dist
helm show chart ./dist/web-api-0.1.0.tgz
```

The package command should report that it saved `dist/web-api-0.1.0.tgz`. `helm show chart` should display the chart name `web-api`, chart version `0.1.0`, and application version `1.8.0`. The archive name follows the chart name and `version` in `Chart.yaml`; the OCI version tag will use that same chart version. Read the [`helm package` reference](https://helm.sh/docs/helm/helm_package/) if you need to exclude files or use packaging options.

## 🛠️ Step 3: Configure Registry Access Without Exposing a Token

Set non-secret registry coordinates and username for the shell session. Replace the sample host and namespace with values for your registry; create the namespace in the registry first if that provider requires it.

```bash
export HELM_REGISTRY_HOST='ghcr.io'
export HELM_REGISTRY_NAMESPACE='OWNER/helm-charts'
export HELM_REGISTRY_USER='REGISTRY_USERNAME'
```

Inject `HELM_REGISTRY_TOKEN` from your CI secret store or another secure credential provider. Avoid typing the token into a command, saving it in shell history, or committing it to a `.env` file. Helm supports reading the token from standard input:

```bash
printf '%s' "$HELM_REGISTRY_TOKEN" |
  helm registry login "$HELM_REGISTRY_HOST" \
    --username "$HELM_REGISTRY_USER" \
    --password-stdin
```

On success, Helm reports that it logged in to the registry. The login argument is the registry host, not an `oci://` URL or a chart path. Use a token scoped to the required repository actions, protect the local Helm credential configuration, and log out when a shared runner or workstation no longer needs the session. The [registry guide](https://helm.sh/docs/topics/registries/#authenticating-to-a-registry) documents the supported login flow.

## ▶️ Step 4: Push the Packaged Chart

Push the `.tgz` archive to the OCI namespace. Do not append `/web-api` or `:0.1.0` to this push target:

```bash
helm push ./dist/web-api-0.1.0.tgz \
  "oci://$HELM_REGISTRY_HOST/$HELM_REGISTRY_NAMESPACE"
```

Helm reads the chart name and semantic version from the package and should print a reference similar to:

```text
Pushed: ghcr.io/OWNER/helm-charts/web-api:0.1.0
Digest: sha256:<registry-manifest-digest>
```

The exact host, path, and digest depend on the registry. Record the returned digest with the release evidence. The digest identifies the pushed OCI manifest; it is not the same value as a checksum of the local `.tgz` file. OCI tag mutability depends on registry policy, so configure the registry to prevent replacement of release tags where supported and never reuse a chart version for changed content. For any change to the chart package, increment `version`, package it again, and publish a new version. See the official [`helm push` instructions](https://helm.sh/docs/topics/registries/#the-push-subcommand).

## 🧪 Step 5: Pull and Verify the Published Version

Download the chart by its full OCI name and the exact version. Unlike the push destination, a pull reference includes the chart basename:

```bash
mkdir -p downloaded
helm pull \
  "oci://$HELM_REGISTRY_HOST/$HELM_REGISTRY_NAMESPACE/web-api" \
  --version 0.1.0 \
  --destination ./downloaded
```

Helm should report the pulled chart and a digest. Confirm the local archive is present, then inspect both its metadata and rendered manifests:

```bash
helm show chart ./downloaded/web-api-0.1.0.tgz
helm template web-api-preview ./downloaded/web-api-0.1.0.tgz \
  --namespace preview > ./downloaded/rendered.yaml
```

The chart metadata should still show `web-api` at version `0.1.0`, and rendering should produce the same Kubernetes resource kinds and configuration you reviewed before packaging. For a direct registry inspection, these commands accept the same chart reference and version:

```bash
helm show chart \
  "oci://$HELM_REGISTRY_HOST/$HELM_REGISTRY_NAMESPACE/web-api" \
  --version 0.1.0

helm template web-api-preview \
  "oci://$HELM_REGISTRY_HOST/$HELM_REGISTRY_NAMESPACE/web-api" \
  --version 0.1.0 \
  --namespace preview
```

The direct commands should display the chart metadata and render manifests without installing anything into a cluster. In a deployment pipeline, keep the selected version and the registry digest together in the promotion record, and verify the artifact again after copying it between registries. Do not rebuild the chart separately for each environment.

## 🛠️ Step 6: Promote Deliberately and Clean Up

Promote the validated artifact through your registry's supported copy or replication workflow. Preserve its version and verify the destination digest; do not silently rebuild or overwrite the same release tag. Consumers should request an explicit chart version rather than whichever tag happens to be latest. Registry retention and tag-immutability settings should match the organization's rollback and audit requirements.

This walkthrough creates no Kubernetes resources, so there is no cluster cleanup step. Remove only the local files created for the exercise when you no longer need them, then clear the Helm registry login from a shared environment:

```bash
rm -f ./dist/web-api-0.1.0.tgz ./downloaded/web-api-0.1.0.tgz \
  ./downloaded/rendered.yaml ./rendered.yaml
helm registry logout "$HELM_REGISTRY_HOST"
```

Deleting the local archive does not remove the chart from the registry. Use the registry's retention or deletion controls only according to its release policy.

---

## 🏁 Conclusion

The chart's `Chart.yaml` version controls its package filename and OCI tag, while the registry digest identifies the published manifest. Validate and render the chart before packaging, authenticate through standard input, push to the namespace path, and pull an explicit version to verify what consumers will receive. Before using this flow in production, enforce registry tag and retention policies and add the same checks to CI.
