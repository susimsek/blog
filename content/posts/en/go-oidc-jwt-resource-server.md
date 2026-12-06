---
title: 'OIDC and JWT Validation in Go APIs'
publishedDate: '2026-08-17'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-04'
summary: 'Protect a Go API with trusted OIDC discovery, rotating JWKS keys, strict JWT claim checks, and scope-based authorization without parsing unverified claims.'
thumbnail: '/images/go-oidc-jwt-resource-server-thumbnail.webp'
readingTime: '14 min read'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'security'
    name: 'Security'
    color: 'yellow'
  - id: 'jwt'
    name: 'JWT'
    color: 'pink'
---

A Go API should accept only access tokens issued for that API, not any string that happens to decode as a JWT. This tutorial builds a small resource server that discovers keys from one configured OIDC issuer, verifies signatures and required claims, then checks scopes before returning a protected response.

## 🌟 What You'll Build

The service will trust one issuer configured at startup, obtain its `jwks_uri` through OIDC discovery, and keep the remote signing keys refreshed. Each request will be checked for a trusted signature, the expected issuer and audience, valid time claims, and the access-token type before its scope is used for authorization. No claim is read for an access decision until signature verification has succeeded.

## 📋 Prerequisites

- Go 1.27 or later and a terminal.
- An OAuth 2.0 authorization server with OIDC discovery that issues signed JWT access tokens following [RFC 9068](https://www.rfc-editor.org/rfc/rfc9068.html). The example allows `RS256` and expects the `at+jwt` or `application/at+jwt` type.
- The exact issuer URL and API audience configured for your resource server. `OIDC_ISSUER` must be a trusted deployment setting, not a value copied from a request or an unverified token.
- A token for the API with the `reports:read` scope, plus a second valid token for the same audience without that scope to test authorization.

OIDC discovery and JWT access tokens are related but not interchangeable concepts: providers can issue opaque access tokens, and an ID token is intended for a client sign-in flow rather than API authorization. If your provider does not issue RFC 9068-style JWT access tokens, use its documented access-token validation mechanism, often OAuth token introspection, instead of weakening these checks.

## 🛠️ Step 1: Create the module and configure dependencies

The example uses `go-oidc` to discover and validate provider metadata, `keyfunc` to maintain a remote JWKS, and `golang-jwt/jwt` to parse and validate the access token. The `go get` command records resolved module versions in `go.mod` and `go.sum`.

```bash
mkdir go-oidc-api
cd go-oidc-api
go mod init example.com/go-oidc-api
go get github.com/coreos/go-oidc/v3/oidc github.com/MicahParks/keyfunc/v3 github.com/golang-jwt/jwt/v5

export OIDC_ISSUER='https://id.example.com/tenant'
export OIDC_AUDIENCE='https://api.example.com'
```

Keep the issuer string exactly as published in the provider's metadata, including any path or trailing slash. The audience must be the identifier this API expects in the access token's `aud` claim, not the OAuth client ID unless your authorization server uses that value for the API audience.

## 🛠️ Step 2: Discover the issuer and verify access tokens

Create `auth.go`. `oidc.NewProvider` fetches the discovery document and checks that its issuer matches the configured URL. The code reads `jwks_uri` from that trusted metadata, requires HTTPS, and passes the URL to a refreshable key set. `Provider.Verifier` returns an ID-token verifier, so this resource-server example uses discovery metadata only and a JWT parser configured for access tokens; see the [`go-oidc` API](https://pkg.go.dev/github.com/coreos/go-oidc/v3/oidc).

```go filename="auth.go"
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/MicahParks/keyfunc/v3"
	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/golang-jwt/jwt/v5"
)

type discoveryMetadata struct {
	Issuer  string `json:"issuer"`
	JWKSURI string `json:"jwks_uri"`
}

type accessClaims struct {
	ClientID string `json:"client_id"`
	Scope    string `json:"scope"`
	jwt.RegisteredClaims
}

type claimsContextKey struct{}

type authenticator struct {
	keys     keyfunc.Keyfunc
	issuer   string
	audience string
}

func newAuthenticator(ctx context.Context, issuer, audience string) (*authenticator, error) {
	issuerURL, err := url.Parse(issuer)
	if err != nil || issuerURL.Scheme != "https" || issuerURL.Host == "" || issuerURL.User != nil || issuerURL.RawQuery != "" || issuerURL.Fragment != "" {
		return nil, errors.New("OIDC_ISSUER must be an HTTPS issuer URL without user info, query, or fragment")
	}
	if audience == "" {
		return nil, errors.New("OIDC_AUDIENCE is required")
	}

	discoveryCtx, cancelDiscovery := context.WithTimeout(ctx, 10*time.Second)
	defer cancelDiscovery()
	provider, err := oidc.NewProvider(oidc.ClientContext(discoveryCtx, &http.Client{Timeout: 5 * time.Second}), issuer)
	if err != nil {
		return nil, fmt.Errorf("discover OIDC issuer: %w", err)
	}

	var metadata discoveryMetadata
	if err := provider.Claims(&metadata); err != nil {
		return nil, fmt.Errorf("read OIDC discovery metadata: %w", err)
	}
	if metadata.Issuer != issuer {
		return nil, errors.New("discovery issuer does not match OIDC_ISSUER")
	}

	jwksURL, err := url.Parse(metadata.JWKSURI)
	if err != nil || jwksURL.Scheme != "https" || jwksURL.Host == "" || jwksURL.User != nil {
		return nil, errors.New("discovery jwks_uri must be an HTTPS URL")
	}

	ignoreFirstFetchError := false
	keys, err := keyfunc.NewDefaultOverrideCtx(ctx, []string{jwksURL.String()}, keyfunc.Override{
		HTTPTimeout:               5 * time.Second,
		NoErrorReturnFirstHTTPReq: &ignoreFirstFetchError,
		RefreshInterval:           15 * time.Minute,
		RefreshErrorHandlerFunc: func(jwksURL string) func(context.Context, error) {
			return func(ctx context.Context, err error) {
				slog.ErrorContext(ctx, "issuer JWKS refresh failed", "url", jwksURL, "error", err)
			}
		},
	})
	if err != nil {
		return nil, fmt.Errorf("initialize issuer JWKS: %w", err)
	}

	return &authenticator{keys: keys, issuer: issuer, audience: audience}, nil
}

func (a *authenticator) verify(raw string) (*accessClaims, error) {
	claims := &accessClaims{}
	token, err := jwt.ParseWithClaims(
		raw,
		claims,
		a.keys.Keyfunc,
		jwt.WithValidMethods([]string{"RS256"}),
		jwt.WithIssuer(a.issuer),
		jwt.WithAudience(a.audience),
		jwt.WithExpirationRequired(),
		jwt.WithIssuedAt(),
		jwt.WithLeeway(30*time.Second),
	)
	if err != nil {
		return nil, err
	}
	if token == nil || !token.Valid {
		return nil, errors.New("token is not valid")
	}

	tokenType, _ := token.Header["typ"].(string)
	if tokenType != "at+jwt" && tokenType != "application/at+jwt" {
		return nil, errors.New("token is not an RFC 9068 access token")
	}
	verifiedClaims, ok := token.Claims.(*accessClaims)
	if !ok || verifiedClaims.Subject == "" || verifiedClaims.ClientID == "" || verifiedClaims.ID == "" || verifiedClaims.IssuedAt == nil {
		return nil, errors.New("required access-token claims are missing")
	}

	return verifiedClaims, nil
}

func (a *authenticator) middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		parts := strings.Fields(r.Header.Get("Authorization"))
		if len(parts) == 0 {
			w.Header().Set("WWW-Authenticate", `Bearer realm="reports"`)
			http.Error(w, "authentication required", http.StatusUnauthorized)
			return
		}
		if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
			w.Header().Set("WWW-Authenticate", `Bearer error="invalid_request"`)
			http.Error(w, "expected one Bearer token", http.StatusBadRequest)
			return
		}

		claims, err := a.verify(parts[1])
		if err != nil {
			w.Header().Set("WWW-Authenticate", `Bearer error="invalid_token"`)
			http.Error(w, "invalid access token", http.StatusUnauthorized)
			return
		}

		ctx := context.WithValue(r.Context(), claimsContextKey{}, claims)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func requireScopes(required ...string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			claims, ok := r.Context().Value(claimsContextKey{}).(*accessClaims)
			if !ok {
				http.Error(w, "authentication required", http.StatusUnauthorized)
				return
			}
			if !hasAllScopes(claims.Scope, required) {
				challenge := fmt.Sprintf(`Bearer error="insufficient_scope", scope=%q`, strings.Join(required, " "))
				w.Header().Set("WWW-Authenticate", challenge)
				http.Error(w, "insufficient scope", http.StatusForbidden)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func hasAllScopes(scopeClaim string, required []string) bool {
	granted := make(map[string]struct{})
	for _, scope := range strings.Fields(scopeClaim) {
		granted[scope] = struct{}{}
	}
	for _, scope := range required {
		if _, ok := granted[scope]; !ok {
			return false
		}
	}
	return true
}
```

`jwt.ParseWithClaims` verifies the signature using the key selected by `kid`, then validates the configured algorithm, issuer, audience, and time claims. `exp` is mandatory; `nbf` is checked when present; `iat` is checked for future values and is also required by the explicit claim check. The RFC 9068 `sub`, `client_id`, and `jti` claims are required before the verified claims leave the verifier. These options are documented in [`golang-jwt/jwt/v5`](https://pkg.go.dev/github.com/golang-jwt/jwt/v5).

The `scope` string is not consulted until `ParseWithClaims` has returned a valid token. The [keyfunc package](https://pkg.go.dev/github.com/MicahParks/keyfunc/v3) refreshes remote JWKS data, including when a token references an unknown `kid`; its context also stops the refresh goroutine when the server shuts down. The initial JWKS fetch is required here, so the process fails at startup rather than accepting requests without a usable trusted key set.

## 🛠️ Step 3: Protect a route and start the server

Create `main.go`. The route composes authentication first and authorization second. The handler receives a subject and client identifier only from claims that have already passed verification.

```go filename="main.go"
package main

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

type reportsResponse struct {
	Subject  string   `json:"subject"`
	ClientID string   `json:"client_id"`
	Reports  []string `json:"reports"`
}

func main() {
	if err := run(); err != nil {
		slog.Error("server stopped", "error", err)
		os.Exit(1)
	}
}

func run() error {
	issuer := os.Getenv("OIDC_ISSUER")
	audience := os.Getenv("OIDC_AUDIENCE")
	if issuer == "" || audience == "" {
		return errors.New("OIDC_ISSUER and OIDC_AUDIENCE are required")
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	auth, err := newAuthenticator(ctx, issuer, audience)
	if err != nil {
		return err
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})

	reports := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		claims, ok := r.Context().Value(claimsContextKey{}).(*accessClaims)
		if !ok {
			http.Error(w, "authentication required", http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		response := reportsResponse{
			Subject:  claims.Subject,
			ClientID: claims.ClientID,
			Reports:  []string{"monthly"},
		}
		if err := json.NewEncoder(w).Encode(response); err != nil {
			slog.ErrorContext(r.Context(), "write reports response", "error", err)
		}
	})
	mux.Handle("GET /v1/reports", auth.middleware(requireScopes("reports:read")(reports)))

	server := &http.Server{
		Addr:              ":8080",
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	serveErr := make(chan error, 1)
	go func() {
		serveErr <- server.ListenAndServe()
	}()

	select {
	case err := <-serveErr:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	case <-ctx.Done():
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return server.Shutdown(shutdownCtx)
}
```

The middleware returns `400` for a malformed bearer request, `401` for a missing or invalid token, and `403` when a valid token lacks the route's required scope. This follows the bearer-token error distinction in [RFC 6750](https://www.rfc-editor.org/rfc/rfc6750.html). Error bodies stay generic; do not send parser errors, key details, or token contents to the caller.

## ▶️ Step 4: Run the API

The process performs discovery and retrieves the initial JWKS before listening on port `8080`. A discovery or initial key-fetch failure is a startup error; later refresh failures are logged, while verification still uses only keys already obtained from the configured issuer.

```bash
go run .
```

In another terminal, a healthy process returns `204 No Content` from the public health endpoint:

```bash
curl -i http://localhost:8080/healthz
```

Expected status:

```text
HTTP/1.1 204 No Content
```

## 🧪 Step 5: Verify authentication and scope behavior

Obtain `ACCESS_TOKEN` and `LIMITED_TOKEN` from your authorization server using its documented flow. Both tokens must be signed access tokens for `OIDC_AUDIENCE`; the first must include `reports:read`, while the second must not. Do not paste production tokens into source files or shell history.

```bash
export ACCESS_TOKEN='paste-a-short-lived-token-with-reports-read'
export LIMITED_TOKEN='paste-a-valid-token-without-reports-read'

curl -i -H "Authorization: Bearer ${ACCESS_TOKEN}" http://localhost:8080/v1/reports
curl -i -H "Authorization: Bearer ${LIMITED_TOKEN}" http://localhost:8080/v1/reports
curl -i http://localhost:8080/v1/reports
curl -i -H "Authorization: Bearer not-a-jwt" http://localhost:8080/v1/reports
```

The first request returns `200` with the verified subject and client ID. The limited token returns `403` with `error="insufficient_scope"`; no token and an invalid token return `401`, with the invalid-token challenge on the latter. The exact subject and client values depend on your provider.

```text
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{"subject":"user-123","client_id":"web-client","reports":["monthly"]}

HTTP/1.1 403 Forbidden
WWW-Authenticate: Bearer error="insufficient_scope", scope="reports:read"

HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer realm="reports"

HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer error="invalid_token"
```

Run the local compiler and static checks as well:

```bash
go test ./...
go vet ./...
```

Both commands should exit successfully. The example has no separate test files, so `go test` confirms that the module and handlers compile; the `curl` requests exercise the configured issuer's actual token contract.

## 🛠️ Step 6: Handle rotation, outages, and deployment boundaries

The key set refreshes every 15 minutes and also attempts a refresh when a token presents an unknown `kid`; the library rate-limits those on-demand refreshes. During key rotation, publish the new public key before signing with it and retain the old key until all tokens signed with it have expired. Do not reuse a `kid` for different key material. The [`keyfunc` documentation](https://pkg.go.dev/github.com/MicahParks/keyfunc/v3) describes its remote refresh behavior.

Discovery is a trust bootstrap, not a way to choose an issuer per request. Keep the issuer and audience in deployment configuration, require TLS, and do not follow a `jku` URL or a URL embedded in an unverified token. Pin allowed signing algorithms in code or trusted configuration; never select one from the token's `alg` header. These checks align with the access-token validation guidance in [RFC 9068](https://www.rfc-editor.org/rfc/rfc9068.html) and the JWT best-current-practice guidance in [RFC 8725](https://www.rfc-editor.org/rfc/rfc8725.html).

JWT verification is local, so a token can remain usable after revocation at the issuer. This example's 30-second clock-skew allowance permits acceptance until `exp` plus 30 seconds and similarly allows `iat` and `nbf` up to 30 seconds ahead. Retain an old signing key through the same allowance after its last token expires. Use short access-token lifetimes, and use introspection or another online policy check for operations that need immediate revocation. If you serve multiple issuers, select from a strict issuer allowlist and bind each issuer to its own audience and key set; never trust an issuer merely because its discovery endpoint responds.

---

## 🏁 Conclusion

This resource server accepts only a signed access token from its configured OIDC issuer, for its configured audience, with valid time and identity claims; scope authorization happens only after those checks pass. The next production step is to add automated tests with a local JWKS fixture for invalid signatures, wrong issuer/audience, expiry, missing scopes, and key rotation, then monitor refresh failures without logging bearer tokens.
