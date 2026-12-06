---
title: 'Go Modules in Practice: Build, Version, and Maintain Dependencies'
publishedDate: '2026-11-23'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Create a Go module, add and pin dependencies, understand go.mod and go.sum, update versions deliberately, and validate builds with practical commands.'
thumbnail: '/images/go-modules-dependency-management-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'go-modules'
    name: 'Go Modules'
    color: 'green'
  - id: 'dependency-management'
    name: 'Dependency Management'
    color: 'orange'
---

A Go dependency is part of your build contract: its module path, selected version, and checksum need to make sense on a teammate’s machine and in CI. This walkthrough starts with a small module, adds a pinned library, then shows how to review updates and validate the resulting dependency graph.

## 🌟 What a Go module gives you

A module is a versioned collection of Go packages. Its `go.mod` file names the module and records requirements; the Go command resolves the dependency graph from those requirements, while `go.sum` stores hashes used to verify downloaded module content. Keeping both files in version control gives contributors the same declared dependency inputs without checking a module cache into the repository. The [Go Modules Reference](https://go.dev/ref/mod) describes the module model and file directives in detail.

The practical goal is not to freeze every transitive package by hand. It is to make intentional changes reviewable: know which module version your code requires, let the Go command maintain the graph, and test before merging an update.

## 📋 Prerequisites

- Go 1.21 or later, installed using the [official installation guide](https://go.dev/doc/install) and available as `go` in your terminal. Check with `go version`. The module's `go` directive and its dependencies determine which toolchain versions can use it.
- A terminal in a project directory and Git for reviewing changes.
- Network access to a Go module proxy or the dependency's source repository for the initial download.

## 🛠️ Step 1: Give the module a stable identity

Create a project directory and initialize its module from the directory that will be the source root:

```bash
mkdir ledger
cd ledger
go mod init example.com/acme/ledger
```

Use your repository's canonical path when the project will be published or imported by other modules. For a private or not-yet-published application, choose a prefix you control; avoid generic paths that could collide with another module. The argument to `go mod init` becomes the prefix for packages in this module, so changing it later also means changing internal import paths. See the Go guide to [enabling dependency tracking and naming a module](https://go.dev/doc/modules/managing-dependencies).

The command creates `go.mod` at the module root. It records the module path and a `go` directive. Keep that directive aligned with the project's supported toolchains: it affects language and module behavior, and newer requirements can prevent older Go toolchains from using the module.

## 🛠️ Step 2: Add a dependency through the Go command

Write code that imports a package, then ask Go to add a specific published version. This example uses the `rsc.io/quote` package from the Go documentation:

```go filename="main.go"
package main

import (
	"fmt"
	"rsc.io/quote"
)

func main() {
	fmt.Println(quote.Go())
}
```

From the module root, add the known release and run the program:

```bash
go get rsc.io/quote@v1.5.2
go mod tidy
go run .
```

`go get` updates module requirements and downloads code as needed; it is not a command for installing a standalone executable. Using an explicit version makes the requested change clear in a review. The official [dependency-management guide](https://go.dev/doc/modules/managing-dependencies) covers adding a dependency and requesting a specific version.

`go mod tidy` reconciles the requirements with the imports, including marking `rsc.io/quote` as a direct dependency. The program prints:

```text
Don't communicate by sharing memory, share memory by communicating.
```

## 🛠️ Step 3: Read `go.mod` and `go.sum` as a pair

After adding the package, inspect the files Go created or changed. The following is an excerpt of `go.mod`, not a complete file; the exact `go` directive and indirect requirements depend on the toolchain and resolved graph:

```go filename="go.mod"
module example.com/acme/ledger

require rsc.io/quote v1.5.2
```

The actual file also contains a `go` directive written by your toolchain; preserve it unless you are deliberately changing the minimum Go version and module semantics. A `require` version is a minimum requirement in the module graph, not a promise that no other module can raise the selected version.

`go.sum` contains cryptographic hashes for module content and, where needed, module metadata. Go checks these hashes when retrieving module data. Commit both `go.mod` and `go.sum`; do not edit checksum lines manually or remove the file to silence a mismatch. `go.sum` is not a hand-maintained list of direct imports. The reference documents the [checksum database and `go.sum` behavior](https://go.dev/ref/mod#go-sum-files).

## 🛠️ Step 4: Inspect and change versions deliberately

Before upgrading, ask Go which modules are selected and which have newer releases available:

```bash
go list -m all
go list -m -u all
```

The first command shows the module build list; the second reports available updates. If you have reviewed the latest release and intend to move this module to it, request it explicitly:

```bash
go get rsc.io/quote@latest
```

`@latest` is resolved when the command runs, so use it for a deliberate interactive update, not as a repeatable CI input. Go records the resulting concrete version in `go.mod`; review the full `go.mod` and `go.sum` diff and run the checks below before committing. If you need a particular reviewed release, use `go get rsc.io/quote@vX.Y.Z` with that release's actual version. Go uses minimal version selection, which picks the highest version required for a module in the graph rather than automatically choosing the newest version available. For the dependency workflow and update commands, see [Managing dependencies](https://go.dev/doc/modules/managing-dependencies); the selection rules are in the [module reference](https://go.dev/ref/mod#minimal-version-selection).

For modules at major version 2 or later, the major version is part of the module and import path, such as `example.com/library/v2`. A `v2` tag alone does not replace the `/v2` path. Treat a major-version migration as an API change: update imports and review the new major version's compatibility notes.

## 🛠️ Step 5: Use replacements only for a deliberate reason

A `replace` directive can point a required module at a local checkout or a fork while keeping the original import path in source code. The following illustrative fragment is separate from the `ledger` example; it assumes an existing requirement on `example.com/acme/shared`:

```go filename="go.mod"
replace example.com/acme/shared => ../shared
```

The module still needs a `require` directive, and `../shared` must be a module with its own `go.mod`. A relative replacement is tied to that directory layout, so it can break in CI or on another developer's checkout. Replacements are instructions for the main module; they are not inherited by modules that later depend on yours. Go also notes that replaced external modules are not authenticated in the same way as ordinary downloads, so review the source and reason for a replacement carefully. See the [`replace` directive reference](https://go.dev/ref/mod#go-mod-file-replace).

Use a replacement to test a local fix or a reviewed fork, not as a quiet substitute for an upstream release. Before publishing a reusable module, remove machine-specific local paths or document and test the intended replacement workflow.

## 🧪 Step 6: Tidy, verify, and test the dependency change

After imports or requirements change, synchronize module metadata and run the project's checks from the module root:

```bash
go mod tidy
go mod verify
go test ./...
go vet ./...
go build ./...
```

`go mod tidy` adds requirements needed by imported packages and removes requirements that are no longer needed. It may update both module files, so inspect and commit the resulting diff. `go mod verify` checks that cached module downloads have not been modified; it does not review package behavior or scan for vulnerabilities. Tests, vetting, and building cover different failure modes, so a checksum verification alone is not a substitute for them.

Expected result: `tidy` may update files on its first run, but a second run with the same toolchain should leave no unexplained changes. Verification, tests, vetting, and building should all finish successfully before the dependency update is merged.

For projects that need a checked-in dependency copy, generate and review the `vendor/` tree and `vendor/modules.txt`:

```bash
go mod vendor
```

Commit them together with the module-file changes. CI can then validate that mode explicitly:

```bash
go test -mod=vendor ./...
go build -mod=vendor ./...
```

Vendoring is optional. With a `go` directive of 1.14 or newer and a consistent `vendor/modules.txt`, Go may select vendor mode automatically; the explicit flag makes the CI choice clear. Regenerate the vendor tree after dependency changes rather than editing its contents by hand.

---

## 🏁 Conclusion

A maintainable Go dependency workflow keeps module identity stable, records intentional version requirements, and treats `go.mod` and `go.sum` as reviewed source files. For production hardening, add dependency-update automation that opens reviewable pull requests and runs this validation suite before upgrades merge.
