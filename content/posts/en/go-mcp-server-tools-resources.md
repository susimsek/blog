---
title: 'Build an MCP Server in Go: Tools, Resources, and Streamable HTTP'
publishedDate: '2026-12-05'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Build a typed Go MCP server with a validated tool, a readable resource, Streamable HTTP, and repeatable checks using MCP Inspector.'
thumbnail: '/images/go-mcp-server-tools-resources-thumbnail.webp'
readingTime: '12 min read'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'mcp'
    name: 'MCP'
    color: 'cyan'
  - id: 'beginner-guide'
    name: 'Beginner Guide'
    color: 'pink'
---

An MCP server makes selected application capabilities available to compatible AI clients through a shared protocol. In Go, the official SDK can derive tool schemas from typed functions and expose both callable tools and readable resources over Streamable HTTP. We will build a small support-desk server and inspect its behavior end to end.

## 🌟 What This Server Exposes

The example has two deliberately different interfaces. The `lookup_status` tool performs an action-like lookup using a ticket ID and returns structured data. The `docs://support-desk/runbook` resource exposes stable reference text for a client to read. A tool is a request to do something; a resource is a URI-addressed piece of context. The [MCP concepts guide](https://modelcontextprotocol.io/docs/learn/server-concepts) and the [official Go SDK server guide](https://github.com/modelcontextprotocol/go-sdk/blob/main/docs/server.md) describe these roles and their server APIs.

The server uses the official Go SDK and a stateless Streamable HTTP handler. That is a useful starting point when calls do not depend on server-held conversation sessions. The transport still follows MCP's request and response rules; it is not a REST endpoint that happens to return JSON. The [Streamable HTTP specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports) is the source of truth for its HTTP behavior.

## 📋 Prerequisites

- Go 1.26 or later. The current official Go SDK module declares Go 1.26.0; check its [`go.mod`](https://github.com/modelcontextprotocol/go-sdk/blob/main/go.mod) if your installed SDK release changes.
- A terminal with network access so Go can download the SDK and MCP Inspector can run through `npx`.
- Basic familiarity with Go structs, functions, JSON, and HTTP handlers.
- No API credentials are needed: the tool reads from a small in-memory example dataset.

The version range is important. A project using an older Go toolchain may need an older compatible SDK release; do not assume `@latest` is compatible with every installed Go version. For reproducible builds, review the selected version and commit the generated `go.mod` and `go.sum` in your own project.

## 🛠️ Step 1: Initialize a Go module and add the SDK

Create a directory, initialize a module, and add the official SDK's MCP package. `@latest` resolves the latest version available when you run the command; Go records the selected version in your module files. For a team build, choose and review a specific release instead of letting dependency resolution change between machines.

```bash filename="setup.sh"
mkdir go-mcp-server
cd go-mcp-server
go mod init example.com/go-mcp-server
go get github.com/modelcontextprotocol/go-sdk/mcp@latest
```

Expected result: the directory contains `go.mod` and `go.sum`, and `go get` completes without a toolchain error. The module path is an example; replace it with your repository path if you plan to publish this server. The SDK is maintained at [modelcontextprotocol/go-sdk](https://github.com/modelcontextprotocol/go-sdk), and its server guide is more reliable than copying an example written for a different SDK or an older release.

## 🛠️ Step 2: Register one typed tool and one resource

Save the following as `main.go`. `mcp.AddTool` uses the input and output structs to infer JSON schemas, decode and validate arguments, and encode the returned output. The handler returns an ordinary Go error for an unknown ticket; the SDK turns handler errors into an MCP tool error response. This keeps protocol encoding out of the business function.

The sample records are intentionally fixed so the result is repeatable. In a real service, replace the map lookup with a repository or service call, add a deadline through the request context, and authorize the caller before exposing customer data. A schema validates shape, not whether a caller is permitted to read a particular ticket.

```go filename="main.go"
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const runbookURI = "docs://support-desk/runbook"

const runbookText = `# Support desk runbook

1. Confirm the ticket ID with the requester.
2. Check the current status before changing a ticket.
3. Escalate access or billing issues to the on-call team.
`

type statusInput struct {
	TicketID string `json:"ticket_id"`
}

type statusOutput struct {
	TicketID string `json:"ticket_id"`
	Status   string `json:"status"`
	Updated  string `json:"updated_at"`
}

func lookupStatus(_ context.Context, _ *mcp.CallToolRequest, input statusInput) (*mcp.CallToolResult, statusOutput, error) {
	statuses := map[string]statusOutput{
		"TCK-1042": {TicketID: "TCK-1042", Status: "in_progress", Updated: "2026-12-05T10:30:00Z"},
		"TCK-1043": {TicketID: "TCK-1043", Status: "waiting_for_customer", Updated: "2026-12-05T09:15:00Z"},
	}

	result, ok := statuses[input.TicketID]
	if !ok {
		return nil, statusOutput{}, fmt.Errorf("ticket %q was not found", input.TicketID)
	}
	return nil, result, nil
}

func readRunbook(_ context.Context, request *mcp.ReadResourceRequest) (*mcp.ReadResourceResult, error) {
	if request.Params.URI != runbookURI {
		return nil, mcp.ResourceNotFoundError(request.Params.URI)
	}
	return &mcp.ReadResourceResult{
		Contents: []*mcp.ResourceContents{{URI: runbookURI, Text: runbookText}},
	}, nil
}

func newServer() *mcp.Server {
	server := mcp.NewServer(&mcp.Implementation{
		Name:    "support-desk",
		Version: "1.0.0",
	}, nil)

	mcp.AddTool(server, &mcp.Tool{
		Name:        "lookup_status",
		Description: "Look up the status of a support ticket by its ID.",
	}, lookupStatus)

	server.AddResource(&mcp.Resource{
		URI:  runbookURI,
		Name: "Support desk runbook",
	}, readRunbook)

	return server
}

func main() {
	server := newServer()
	mux := http.NewServeMux()
	mux.Handle("/mcp", mcp.NewStreamableHTTPHandler(
		func(*http.Request) *mcp.Server { return server },
		&mcp.StreamableHTTPOptions{
			Stateless:    true,
			JSONResponse: true,
		},
	))

	httpServer := &http.Server{
		Addr:              "127.0.0.1:8080",
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}
	log.Printf("MCP server listening at http://%s/mcp", httpServer.Addr)
	if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
```

The resource handler returns a `ResourceContents` value whose URI matches the registered resource. Returning `ResourceNotFoundError` for a different URI is useful if the handler is later shared with a URI template; it avoids returning unrelated content by accident. The SDK discovers the `tools` and `resources` capabilities from the registrations made before a client connects. See the SDK's sections on [tools and resources](https://github.com/modelcontextprotocol/go-sdk/blob/main/docs/server.md#tools) for details.

## 🛠️ Step 3: Serve MCP over Streamable HTTP

The HTTP handler is mounted at the exact `/mcp` path. `Stateless: true` makes this example suitable for independent requests that do not need server-retained session state. `JSONResponse: true` asks the SDK to use JSON responses instead of server-sent events where the protocol permits it. The handler continues to implement MCP initialization and message validation; do not replace it with a hand-written JSON-RPC endpoint.

The example binds only to `127.0.0.1`, which is appropriate for local inspection. Keep the SDK's localhost protection enabled. A remote deployment needs an explicit authentication and authorization boundary, TLS at the serving edge, appropriate origin controls, request limits, and operational logging. A tool that can modify data should also validate each argument at the business boundary and should not trust a model-generated request merely because it passed JSON Schema validation. The [MCP security best practices](https://modelcontextprotocol.io/specification/2026-07-28/basic/security_best_practices) cover risks such as confused-deputy behavior and unsafe tool execution.

## ▶️ Step 4: Run the server and confirm it starts

Run the module from the project directory:

```bash filename="run.sh"
go run .
```

Expected log line:

```text filename="server.log"
MCP server listening at http://127.0.0.1:8080/mcp
```

The process stays in the foreground because it is serving HTTP. Keep this terminal open while testing. If startup reports `address already in use`, choose another local port in `httpServer.Addr` and use that same port for the Inspector. A running process alone is not a successful MCP check; the next step exercises discovery and invocation through a protocol client.

## 🧪 Step 5: List and call capabilities with MCP Inspector

In a second terminal, use the official [MCP Inspector](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector) CLI to list tools, call the sample tool, and list resources. The URL selects the Streamable HTTP endpoint; `--transport http` makes that choice explicit.

```bash filename="validate.sh"
npx -y @modelcontextprotocol/inspector --cli --transport http http://127.0.0.1:8080/mcp --method tools/list
npx -y @modelcontextprotocol/inspector --cli --transport http http://127.0.0.1:8080/mcp --method tools/call --tool-name lookup_status --tool-arg ticket_id=TCK-1042
npx -y @modelcontextprotocol/inspector --cli --transport http http://127.0.0.1:8080/mcp --method resources/list
```

The first command should list `lookup_status` and its `ticket_id` input. The second should return `TCK-1042`, status `in_progress`, and the fixed update timestamp as structured output. The resource list should include `docs://support-desk/runbook`. In the Inspector web interface, read that URI and confirm the three runbook steps appear as text. If the tool name is absent, verify registration happens before the server is passed to the HTTP handler; if connection fails, check that the process is still running and that both commands use the same port.

Try a second ticket, then a missing ID such as `TCK-9999`. The first should return `waiting_for_customer`; the missing ID should appear as a tool-level error rather than an HTTP server crash. This distinction matters: a domain lookup failure is part of the tool result, while an unavailable endpoint or invalid HTTP request is a transport problem. Do not assert the exact Inspector presentation wrapper across releases; inspect the returned structured fields and MCP error state.

---

## 🏁 Conclusion

This server keeps application behavior in typed Go functions, publishes the lookup as a tool, exposes stable guidance as a resource, and delegates protocol handling to the official Streamable HTTP transport. The practical next step is to replace the example map with an authorized service call, add integration tests for success and denial paths, and pin a reviewed SDK release before deploying beyond localhost.
