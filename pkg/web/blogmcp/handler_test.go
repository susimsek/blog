package blogmcp

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"suaybsimsek.com/blog-api/internal/domain"
	"suaybsimsek.com/blog-api/internal/service"
)

func TestHandlerRejectsUnauthenticatedAndBrowserRequests(t *testing.T) {
	for _, test := range []struct {
		origin, authorization string
		want                  int
	}{
		{"", "", http.StatusUnauthorized},
		{"https://evil.example", "", http.StatusForbidden},
		{"https://evil.example", "Bearer token", http.StatusForbidden},
		{"", "Basic token", http.StatusUnauthorized},
		{"", "Bearer invalid", http.StatusUnauthorized},
	} {
		request := httptest.NewRequest(http.MethodPost, "/api/mcp", nil)
		request.Header.Set("Origin", test.origin)
		request.Header.Set("Authorization", test.authorization)
		response := httptest.NewRecorder()
		Handler(response, request)
		if response.Code != test.want {
			t.Errorf("origin=%q authorization=%q: got %d, want %d", test.origin, test.authorization, response.Code, test.want)
		}
	}
}

func TestToolPermissionsThroughMCPClient(t *testing.T) {
	for _, write := range []bool{false, true} {
		t.Run(map[bool]string{false: "read-only", true: "read-write"}[write], func(t *testing.T) {
			ctx := context.Background()
			serverTransport, clientTransport := mcp.NewInMemoryTransports()
			server := newServer(&domain.AdminUser{ID: "test-admin"}, write)
			serverSession, err := server.Connect(ctx, serverTransport, nil)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = serverSession.Close() }()
			client := mcp.NewClient(&mcp.Implementation{Name: "test-client", Version: "1"}, nil)
			clientSession, err := client.Connect(ctx, clientTransport, nil)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = clientSession.Close() }()
			result, err := clientSession.ListTools(ctx, nil)
			if err != nil {
				t.Fatal(err)
			}
			templates, err := clientSession.ListResourceTemplates(ctx, nil)
			if err != nil || len(templates.ResourceTemplates) != 3 {
				t.Fatalf("resource templates unavailable: %v", err)
			}
			found := make(map[string]bool)
			for _, tool := range result.Tools {
				found[tool.Name] = true
				if tool.Name == "update_article_content" || tool.Name == "update_article_metadata" {
					schema, err := json.Marshal(tool.InputSchema)
					if err != nil || strings.Contains(string(schema), "expectedEditVersion") {
						t.Errorf("unexpected edit version in %s schema: %s (%v)", tool.Name, schema, err)
					}
				}
			}
			for _, name := range []string{"list_posts", "get_post", "list_article_revisions", "prepare_publication", "list_topics", "list_categories", "article_idea_context"} {
				if !found[name] {
					t.Errorf("missing %s", name)
				}
			}
			for _, name := range []string{"create_article_draft", "update_article_content", "update_article_metadata"} {
				if found[name] != write {
					t.Errorf("%s present=%v, write=%v", name, found[name], write)
				}
			}
			prompt, err := clientSession.GetPrompt(ctx, &mcp.GetPromptParams{Name: "suggest_articles", Arguments: map[string]string{"topic": "Go", "locale": "tr"}})
			if err != nil || len(prompt.Messages) != 1 {
				t.Fatalf("article suggestion prompt unavailable: %v", err)
			}
			invalid, err := clientSession.CallTool(ctx, &mcp.CallToolParams{Name: "get_post", Arguments: map[string]any{"locale": "invalid", "id": "example"}})
			if err != nil || !invalid.IsError {
				t.Fatalf("invalid request must return a tool error: %v", err)
			}
		})
	}
}

type tokenTransport struct{ base http.RoundTripper }

func (t tokenTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	clone := request.Clone(request.Context())
	clone.Header.Set("Authorization", "Bearer test-token")
	return t.base.RoundTrip(clone)
}

func TestStreamableHTTPReauthenticatesEachRequest(t *testing.T) {
	var revoked atomic.Bool
	var authCalls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		handle(w, r, func(_ context.Context, secret string) (*domain.AdminUser, *domain.AdminPersonalAccessToken, error) {
			authCalls.Add(1)
			if secret != "test-token" || revoked.Load() {
				return nil, nil, nil
			}
			return &domain.AdminUser{ID: "admin"}, &domain.AdminPersonalAccessToken{Scopes: []string{service.PersonalAccessTokenRead}}, nil
		})
	}))
	defer server.Close()
	client := mcp.NewClient(&mcp.Implementation{Name: "test-client", Version: "1"}, nil)
	transport := &mcp.StreamableClientTransport{Endpoint: server.URL, HTTPClient: &http.Client{Transport: tokenTransport{base: http.DefaultTransport}}, DisableStandaloneSSE: true}
	session, err := client.Connect(context.Background(), transport, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = session.Close() }()
	if _, err := session.ListTools(context.Background(), nil); err != nil {
		t.Fatal(err)
	}
	if authCalls.Load() < 2 {
		t.Fatal("each request must be authenticated")
	}
	revoked.Store(true)
	if _, err := session.ListTools(context.Background(), nil); err == nil {
		t.Fatal("revoked token was accepted")
	}
}
