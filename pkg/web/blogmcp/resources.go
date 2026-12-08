package blogmcp

import (
	"context"
	"encoding/json"
	"net/url"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"suaybsimsek.com/blog-api/internal/domain"
	"suaybsimsek.com/blog-api/internal/service"
)

type resourceReaders struct {
	post       func(context.Context, *domain.AdminUser, string, string) (*domain.AdminContentPostRecord, error)
	topics     func(context.Context, *domain.AdminUser, string, string) ([]domain.AdminContentTopicRecord, error)
	categories func(context.Context, *domain.AdminUser, string) ([]domain.AdminContentCategoryRecord, error)
}

func registerResources(server *mcp.Server, user *domain.AdminUser) {
	registerResourceReaders(server, user, resourceReaders{
		post: service.GetAdminContentPost, topics: service.ListAdminContentTopics, categories: service.ListAdminContentCategories,
	})
}

func registerResourceReaders(server *mcp.Server, user *domain.AdminUser, readers resourceReaders) {
	for _, definition := range []struct{ uri, name, description string }{
		{"blog://posts/{locale}/{id}", "post", "An article and its complete Markdown content, including drafts."},
		{"blog://topics/{locale}", "topics", "Topic metadata for a locale."},
		{"blog://categories/{locale}", "categories", "Category metadata for a locale."},
	} {
		server.AddResourceTemplate(&mcp.ResourceTemplate{URITemplate: definition.uri, Name: definition.name, Description: definition.description, MIMEType: "application/json"}, resourceHandler(user, readers))
	}
}

func resourceHandler(user *domain.AdminUser, readers resourceReaders) mcp.ResourceHandler {
	return func(ctx context.Context, request *mcp.ReadResourceRequest) (*mcp.ReadResourceResult, error) {
		uri := request.Params.URI
		parsed, err := url.Parse(uri)
		if err != nil || parsed.Scheme != "blog" || parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" || parsed.RawPath != "" {
			return nil, mcp.ResourceNotFoundError(uri)
		}
		parts := strings.Split(strings.TrimPrefix(parsed.Path, "/"), "/")
		if len(parts) == 0 || (parts[0] != "en" && parts[0] != "tr") {
			return nil, mcp.ResourceNotFoundError(uri)
		}
		var value any
		switch {
		case parsed.Host == "posts" && len(parts) == 2 && parts[1] != "":
			value, err = readers.post(ctx, user, parts[0], parts[1])
		case parsed.Host == "topics" && len(parts) == 1:
			value, err = readers.topics(ctx, user, parts[0], "")
		case parsed.Host == "categories" && len(parts) == 1:
			value, err = readers.categories(ctx, user, parts[0])
		default:
			return nil, mcp.ResourceNotFoundError(uri)
		}
		if err != nil {
			return nil, err
		}
		content, err := json.Marshal(value)
		if err != nil {
			return nil, err
		}
		return &mcp.ReadResourceResult{Contents: []*mcp.ResourceContents{{URI: uri, MIMEType: "application/json", Text: string(content)}}}, nil
	}
}
