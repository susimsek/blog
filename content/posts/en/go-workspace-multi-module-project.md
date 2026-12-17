---
title: 'Manage Multi-Module Projects with Go Workspaces'
publishedDate: '2026-11-26'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
summary: 'Build and test two local Go modules together, then check what changes when the workspace is disabled.'
thumbnail: '/images/go-workspace-multi-module-project-thumbnail.webp'
topics:
  - id: go
    name: Go
    color: brown
---

When an application and a library live in separate Go modules, developing both at once can otherwise require temporary dependency changes. A workspace lets the Go command use local modules together while keeping their individual `go.mod` files.

## 🌟 What You Will Build

Create a library and a command-line application in sibling directories, link them with `go.work`, and test the result. The example uses only the standard library; `example.com` paths and `v0.0.0` are placeholders, not published dependencies.

## 📋 Prerequisites

- Go 1.27.3 and a POSIX-compatible shell. Workspaces were introduced in Go 1.18; the commands below were verified with Go 1.27.3.
- A writable scratch directory, no existing `go.work` in it, and no third-party packages or network access required for the workspace example.
- Run the commands from the indicated directory. Use a fresh directory outside an existing workspace to avoid inheriting unrelated configuration.

## 🛠️ Step 1: Create the Modules

Create the directories and module manifests in a fresh location:

```bash
mkdir go-workspace-demo
cd go-workspace-demo
mkdir greeting app
(cd greeting && go mod init example.com/greeting)
(cd app && go mod init example.com/app && go mod edit -require=example.com/greeting@v0.0.0)
```

The application declares the library dependency explicitly. In a real project, replace the example paths and placeholder with your own module paths and a published version before releasing.

Create `greeting/greeting.go`:

```go filename="greeting.go"
package greeting

func Hello(name string) string {
    if name == "" {
        return "Hello, world!"
    }
    return "Hello, " + name + "!"
}
```

Create `greeting/greeting_test.go`:

```go filename="greeting_test.go"
package greeting

import "testing"

func TestHello(t *testing.T) {
    if got := Hello(""); got != "Hello, world!" {
        t.Fatalf("Hello(\"\") = %q", got)
    }
    if got := Hello("Ada"); got != "Hello, Ada!" {
        t.Fatalf("Hello(\"Ada\") = %q", got)
    }
}
```

Create `app/main.go`. It accepts zero or one name argument and rejects additional arguments:

```go filename="main.go"
package main

import (
    "fmt"
    "os"

    "example.com/greeting"
)

func main() {
    if len(os.Args) > 2 {
        fmt.Fprintln(os.Stderr, "usage: app [name]")
        os.Exit(2)
    }
    name := ""
    if len(os.Args) == 2 {
        name = os.Args[1]
    }
    fmt.Println(greeting.Hello(name))
}
```

## 🛠️ Step 2: Create the Workspace

From `go-workspace-demo`, register both module directories:

```bash
go work init ./greeting ./app
go env GOWORK
```

The second command prints the absolute path to the new `go.work`. Its `use` entries make both modules workspace main modules, so the application resolves `example.com/greeting` to the local directory. To add another existing module later, run `go work use ./path-to-module`. Run `go env GOWORK` when diagnosing an unexpected workspace; `GOWORK=off` disables workspace mode for a command.

## 🧪 Step 3: Run and Test

From the workspace root, run each module explicitly. A root-level `go test ./...` does not automatically traverse sibling modules when the root is not itself a module.

```bash
go test ./greeting/... ./app/...
go run ./app Ada
go run ./app
```

The tests pass; the application prints `Hello, Ada!` and `Hello, world!` respectively. Check the argument error path:

```bash
go run ./app Ada Grace
```

It prints `usage: app [name]` to standard error and exits unsuccessfully. The program exits with status 2; `go run` reports that child status and itself exits nonzero.

## 🧪 Step 4: Check Outside the Workspace

The workspace does not publish modules or change the application's required version. From the root, run the application module alone with the proxy disabled:

```bash
(cd app && GOWORK=off GOPROXY=off go test ./...)
```

This fails because `example.com/greeting v0.0.0` is not available as a standalone dependency. The exact diagnostic depends on the module cache and toolchain. `go mod tidy` also works on one module at a time and may try to resolve dependencies independently of workspace members; do not use this placeholder as a release dependency.

For a real release, publish the library under a module path you control, require a real version in the application, and run `go mod tidy` and `GOWORK=off go test ./...` inside each module in CI. Commit the resulting `go.mod` and `go.sum` files as appropriate. Decide whether to commit `go.work` for your team: a checked-in workspace can cause CI to test local modules instead of the versions downstream users receive. See the [Go workspace tutorial](https://go.dev/doc/tutorial/workspaces) and [module reference](https://go.dev/ref/mod#workspaces).

Workspace membership trusts local source code; it is not a dependency sandbox. Review local changes and third-party dependencies before running them, keep credentials out of the example, and use your organization's proxy and private-module policies for real dependencies. This example does not configure private repositories or authentication.

## 🛠️ Step 5: Clean Up

From inside `go-workspace-demo`, return to its parent and remove only this disposable directory:

> [!WARNING]
> Check your current directory and the target before running the removal command. This does not clear Go's shared module or build caches.

```bash
cd ..
rm -rf go-workspace-demo
```

---

## 🏁 Conclusion

You created and tested two modules together with a workspace, then exposed why an unpublished dependency cannot stand alone. A real release still needs published versions and independent module checks.
