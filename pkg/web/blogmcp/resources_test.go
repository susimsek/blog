package blogmcp

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"suaybsimsek.com/blog-api/internal/domain"
)

func TestResourceTemplatesAndReads(t *testing.T) {
	ctx := context.Background()
	user := &domain.AdminUser{ID: "editor"}
	readers := resourceReaders{
		post: func(_ context.Context, got *domain.AdminUser, locale, id string) (*domain.AdminContentPostRecord, error) {
			if got != user || locale != "en" || id != "example" {
				t.Fatalf("unexpected post arguments: %v %q %q", got, locale, id)
			}
			return &domain.AdminContentPostRecord{ID: id, Content: "# Draft", Status: "draft"}, nil
		},
		topics: func(_ context.Context, got *domain.AdminUser, locale, query string) ([]domain.AdminContentTopicRecord, error) {
			if got != user || locale != "tr" || query != "" {
				t.Fatalf("unexpected topic arguments: %v %q %q", got, locale, query)
			}
			return []domain.AdminContentTopicRecord{{ID: "go"}}, nil
		},
		categories: func(_ context.Context, got *domain.AdminUser, locale string) ([]domain.AdminContentCategoryRecord, error) {
			if got != user || locale != "en" {
				t.Fatalf("unexpected category arguments: %v %q", got, locale)
			}
			return []domain.AdminContentCategoryRecord{{ID: "tech"}}, nil
		},
	}
	server := mcp.NewServer(&mcp.Implementation{Name: "test", Version: "1"}, nil)
	registerResourceReaders(server, user, readers)
	serverTransport, clientTransport := mcp.NewInMemoryTransports()
	serverSession, err := server.Connect(ctx, serverTransport, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer serverSession.Close()
	client := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil)
	session, err := client.Connect(ctx, clientTransport, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer session.Close()
	list, err := session.ListResourceTemplates(ctx, nil)
	if err != nil || len(list.ResourceTemplates) != 3 {
		t.Fatalf("templates: %v, %v", list, err)
	}
	for _, tc := range []struct{ uri, want string }{
		{"blog://posts/en/example", `"Content":"# Draft"`},
		{"blog://topics/tr", `"ID":"go"`},
		{"blog://categories/en", `"ID":"tech"`},
	} {
		t.Run(tc.uri, func(t *testing.T) {
			result, err := session.ReadResource(ctx, &mcp.ReadResourceParams{URI: tc.uri})
			if err != nil {
				t.Fatal(err)
			}
			if len(result.Contents) != 1 || result.Contents[0].URI != tc.uri || result.Contents[0].MIMEType != "application/json" || !strings.Contains(result.Contents[0].Text, tc.want) {
				t.Fatalf("unexpected result: %#v", result.Contents)
			}
		})
	}
}

func TestResourceHandlerErrors(t *testing.T) {
	want := errors.New("service unavailable")
	handler := resourceHandler(nil, resourceReaders{post: func(context.Context, *domain.AdminUser, string, string) (*domain.AdminContentPostRecord, error) {
		return nil, want
	}})
	for _, uri := range []string{"blog://posts/fr/id", "blog://posts/en/", "blog://posts/en/id?x=y", "blog://topics/en/extra", "blog://posts/en/a%2Fb"} {
		_, err := handler(context.Background(), &mcp.ReadResourceRequest{Params: &mcp.ReadResourceParams{URI: uri}})
		if err == nil {
			t.Errorf("expected error for %q", uri)
		}
	}
	_, err := handler(context.Background(), &mcp.ReadResourceRequest{Params: &mcp.ReadResourceParams{URI: "blog://posts/en/id"}})
	if !errors.Is(err, want) {
		t.Fatalf("got %v, want %v", err, want)
	}
}
