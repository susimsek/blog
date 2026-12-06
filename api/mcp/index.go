package blogmcp

import (
	"net/http"

	mcphandler "suaybsimsek.com/blog-api/pkg/web/blogmcp"
)

func Handler(w http.ResponseWriter, r *http.Request) { mcphandler.Handler(w, r) }
