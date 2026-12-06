---
title: 'Connect Spring AI to MCP Servers: A Practical MCP Client'
publishedDate: '2026-08-31'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Connect a Spring AI application to an MCP server over Streamable HTTP, expose its tools to ChatClient, and verify a real tool call end to end.'
thumbnail: '/images/spring-ai-mcp-client-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'spring-ai'
    name: 'Spring AI'
    color: 'orange'
  - id: 'mcp'
    name: 'MCP'
    color: 'cyan'
---

An MCP server can expose tools without tying them to a particular model provider. This tutorial connects a Spring AI application to a separate MCP server, gives the model access to one remote tool, and checks that the request actually crossed the protocol boundary.

## 🌟 Overview

You will run two small Spring Boot applications. The server publishes an `add-numbers` tool over Streamable HTTP; the client discovers it and makes it available to `ChatClient`. A request asking for `19 + 23` should cause the server to run its method and return `42` through the model response.

MCP standardizes how a host connects clients to servers that provide tools and other capabilities. The [MCP specification](https://modelcontextprotocol.io/specification/2026-07-28) defines the protocol, while Spring AI supplies Boot starters and a `ToolCallback` integration. The examples below target the Spring AI 2.1.0 reference available on the publication date. Its [MCP client guide](https://docs.spring.io/spring-ai/reference/api/mcp/mcp-client-boot-starter-docs.html) lists the starter and current connection properties.

## 📋 Prerequisites

- Java 17+, Maven, and Spring Boot 4.2.x for Spring AI 2.1.x, plus a Maven Wrapper in each project ([project setup guide](https://docs.spring.io/spring-ai/reference/2.1-SNAPSHOT/get-started/project-setup.html)).
- An existing Spring Boot project, or two new projects: one for the MCP server and one for the client.
- An OpenAI API key for this example's model-backed request. Spring AI supports other model providers; keep the MCP wiring and replace only the model starter and its settings.
- Two free local ports, `8080` for the client and `8081` for the demo server.

The Spring AI BOM manages Spring AI artifact versions, not the Spring Boot version. The POM fragments below pin the BOM to `2.1.0`; keep the Boot parent compatible rather than assuming the BOM chooses it. The [Spring AI dependency guide](https://docs.spring.io/spring-ai/reference/2.1-SNAPSHOT/get-started/project-setup.html) documents this separation.

## 🛠️ Step 1: Add the Client Dependencies

In the client project's generated `pom.xml`, import the Spring AI BOM and add the web, model, and MCP client starters. If your project already has web and model dependencies, retain them and add only the MCP client starter. The [OpenAI chat reference](https://docs.spring.io/spring-ai/reference/api/chat/openai-chat.html) documents the model starter used here.

```xml filename="pom.xml"
<dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>org.springframework.ai</groupId>
      <artifactId>spring-ai-bom</artifactId>
      <version>2.1.0</version>
      <type>pom</type>
      <scope>import</scope>
    </dependency>
  </dependencies>
</dependencyManagement>

<dependencies>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-webmvc</artifactId>
  </dependency>
  <dependency>
    <groupId>org.springframework.ai</groupId>
    <artifactId>spring-ai-starter-model-openai</artifactId>
  </dependency>
  <dependency>
    <groupId>org.springframework.ai</groupId>
    <artifactId>spring-ai-starter-mcp-client</artifactId>
  </dependency>
</dependencies>
```

The model starter auto-configures a `ChatModel` and `ChatClient.Builder`; the MCP starter builds clients from the transport properties below. Omit versions on individual Spring AI dependencies so the BOM keeps them aligned. For production HTTP workloads, Spring AI recommends its WebFlux client starter; this tutorial keeps the standard synchronous starter for a compact example.

## 🛠️ Step 2: Start a Small MCP Server

For a repeatable local test, create a second Spring Boot application. Add the same Spring AI BOM to its POM and use the server starter below; the starter discovers annotated Spring beans and publishes their tools. In a real integration, this can be any MCP server you trust and can reach.

```xml filename="pom.xml"
<dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>org.springframework.ai</groupId>
      <artifactId>spring-ai-bom</artifactId>
      <version>2.1.0</version>
      <type>pom</type>
      <scope>import</scope>
    </dependency>
  </dependencies>
</dependencyManagement>

<dependencies>
  <dependency>
    <groupId>org.springframework.ai</groupId>
    <artifactId>spring-ai-starter-mcp-server-webmvc</artifactId>
  </dependency>
</dependencies>
```

The method returns a deterministic sum rather than relying on an external service. Its log entry gives you independent evidence that the tool ran. Spring AI's [MCP server guide](https://docs.spring.io/spring-ai/reference/api/mcp/mcp-server-boot-starter-docs.html) documents `@McpTool` discovery and the `STREAMABLE` server setting.

```java filename="CalculatorTools.java"
package com.example.mcpserver;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.ai.mcp.annotation.McpTool;
import org.springframework.ai.mcp.annotation.McpToolParam;
import org.springframework.stereotype.Component;

@Component
public class CalculatorTools {
  private static final Logger log = LoggerFactory.getLogger(CalculatorTools.class);

  @McpTool(name = "add-numbers", description = "Add two integers and return the sum.")
  public int add(
      @McpToolParam(description = "First integer", required = true) int left,
      @McpToolParam(description = "Second integer", required = true) int right) {
    log.info("MCP add-numbers called with left={} right={}", left, right);
    return left + right;
  }
}
```

Set the server's port and transport. Spring AI's Streamable HTTP endpoint defaults to `/mcp`, so the client can use the base URL without adding a path.

```yaml filename="application.yml"
server:
  port: 8081
spring:
  ai:
    mcp:
      server:
        protocol: STREAMABLE
```

Run the server from its project directory. Wait until Spring reports that the application started before launching the client.

```bash
./mvnw spring-boot:run
```

## 🛠️ Step 3: Configure the Client Connection

In the client project's `application.yml`, configure the model and a named Streamable HTTP connection. The `calculator` name identifies this connection in configuration; it is not the tool name. Spring AI's client reference uses the same `url` plus optional endpoint pattern and defaults the endpoint suffix to `/mcp`.

```yaml filename="application.yml"
server:
  port: 8080
spring:
  ai:
    openai:
      api-key: ${OPENAI_API_KEY}
      chat:
        model: gpt-4o-mini
    mcp:
      client:
        type: SYNC
        streamable-http:
          connections:
            calculator:
              url: http://localhost:8081
```

Keep credentials in the environment or a secret manager, not in source control. The example uses a synchronous client to match the ordinary request/response controller below. Spring AI requires all configured MCP clients in one application to use the same client type; do not mix `SYNC` and `ASYNC` connections.

Because `protocol` is omitted, Spring AI uses `LEGACY`, which targets 2025-era servers. For an MCP 2026-07-28 server, set `protocol: MODERN` only when the server supports it and your Spring AI stack resolves MCP Java SDK 2.2.0 or later; see the [client reference](https://docs.spring.io/spring-ai/reference/api/mcp/mcp-client-boot-starter-docs.html).

## 🛠️ Step 4: Give ChatClient the MCP Tools

Inject Spring AI's `SyncMcpToolCallbackProvider` and pass it explicitly to the builder. Do not expect MCP tools to appear automatically on every `ChatClient`: Spring AI avoids eager tool listing because that would make a network request to each MCP server during client setup. The provider discovers callbacks when needed, as described in the [tool integration reference](https://docs.spring.io/spring-ai/reference/api/tools.html).

```java filename="AssistantController.java"
package com.example.client;

import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.mcp.SyncMcpToolCallbackProvider;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/assistant")
public class AssistantController {
  private final ChatClient chatClient;

  public AssistantController(
      ChatClient.Builder builder, SyncMcpToolCallbackProvider mcpTools) {
    this.chatClient = builder.defaultTools(mcpTools).build();
  }

  @PostMapping
  public Answer ask(@RequestBody Question request) {
    String answer = chatClient.prompt()
        .user(request.question())
        .call()
        .content();
    return new Answer(answer);
  }

  public record Question(String question) {}

  public record Answer(String answer) {}
}
```

This controller deliberately accepts a question rather than exposing an arbitrary tool endpoint. The model can select the registered callback, while the server remains responsible for validating inputs and enforcing its own authorization rules. If different routes should have different capabilities, pass tools to an individual prompt with `.tools(mcpTools)` instead of making them defaults for every request.

## 🧪 Step 5: Run and Verify a Tool Call

Set the API key in the client shell, then start the client. The first prompt that uses the callback triggers tool discovery and the model request; this avoids a separate startup-only probe.

```bash
export OPENAI_API_KEY="your-api-key"
./mvnw spring-boot:run
```

Send a request that clearly asks the model to use the tool:

```bash
curl -s http://localhost:8080/api/assistant \
  -H 'Content-Type: application/json' \
  -d '{"question":"Use the add-numbers tool to calculate 19 plus 23. Return the result."}'
```

The response wording can vary, but its `answer` should contain `42`. More importantly, the server console should show `MCP add-numbers called with left=19 right=23`. If the client returns an error instead, check that the server is still listening on `8081`, its endpoint is `/mcp`, and the model credentials and tool-calling capability are valid. A model may decide not to call an available tool; asking explicitly improves this test but is not an authorization control.

## 🛠️ Step 6: Harden the Integration

Treat each remote tool as a capability: it may read data or cause side effects. The [MCP specification](https://modelcontextprotocol.io/specification/2026-07-28) calls for consent and access control. Expose only needed tools, validate inputs server-side, and require approval for destructive or financial actions.

The demo endpoint has no authentication; keep it local. Spring AI's HTTP server starter does not add authentication, so protect reachable servers with a security layer or trusted gateway. Forward a user's secrets only when the product needs them and the user is authorized.

Also decide whether a shared client session matches your identity model. Spring AI's auto-configured synchronous client is an application-scoped bean shared by requests; a protocol session is not a per-user or per-tenant boundary. For a multi-user server, use an explicit identity and authorization design rather than assuming the MCP connection isolates callers. Set a request timeout, monitor failures, and filter the discovered tools to a reviewed allowlist when the server offers more capabilities than the client needs.

---

## 🏁 Conclusion

`SyncMcpToolCallbackProvider` connects remote MCP tools to `ChatClient`; the local pair verifies discovery and execution. Before production, secure the server and test permissions, identity, timeouts, and failures against the exact Spring AI and MCP versions you deploy.
