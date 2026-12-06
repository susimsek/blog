---
title: 'Go API’lerinde OIDC ve JWT Doğrulama'
publishedDate: '2026-11-30'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-04'
summary: 'Go API’nizi güvenilir OIDC discovery, yenilenen JWKS anahtarları, sıkı JWT claim kontrolleri ve scope tabanlı yetkilendirmeyle koruyun.'
thumbnail: '/images/go-oidc-jwt-resource-server-thumbnail.webp'
readingTime: '15 dk okuma'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'security'
    name: 'Güvenlik'
    color: 'yellow'
  - id: 'jwt'
    name: 'JWT'
    color: 'pink'
---

Bir Go API yalnızca JWT olarak çözümlenebilen herhangi bir metni değil, sadece o API için verilmiş access token’ları kabul etmelidir. Bu eğitimde başlangıçta güvenilen tek bir OIDC issuer’dan anahtarları keşfeden, imzaları ve gerekli claim’leri doğrulayan, ardından korumalı yanıtı döndürmeden önce scope denetimi yapan küçük bir resource server kuracağız.

## 🌟 Neler Oluşturacağız?

Servis başlangıçta yapılandırılmış tek bir issuer’a güvenecek, OIDC discovery üzerinden `jwks_uri` adresini alacak ve uzaktaki imzalama anahtarlarını yenileyecek. Her istek; güvenilir imza, beklenen issuer ve audience, geçerli zaman claim’leri ve access token türü açısından denetlendikten sonra scope ile yetkilendirilecek. İmza doğrulaması başarılı olmadan hiçbir claim erişim kararı için okunmayacak.

## 📋 Gereksinimler

- Go 1.27 veya üzeri ve bir terminal.
- OIDC discovery sunan ve [RFC 9068](https://www.rfc-editor.org/rfc/rfc9068.html) biçiminde imzalı JWT access token’ları üreten bir OAuth 2.0 authorization server. Örnek yalnızca `RS256` algoritmasını kabul eder ve `at+jwt` veya `application/at+jwt` türünü bekler.
- Resource server için yapılandırılmış tam issuer URL’si ve API audience değeri. `OIDC_ISSUER`, güvenilir dağıtım yapılandırmasından gelmelidir; istekten veya doğrulanmamış bir token’dan alınmamalıdır.
- API için `reports:read` scope’una sahip bir token ve yetkilendirmeyi denemek için aynı audience’a sahip, bu scope’u içermeyen ikinci bir geçerli token.

OIDC discovery ile JWT access token’lar birbiriyle ilişkili olsa da aynı şey değildir: sağlayıcılar opak access token verebilir ve ID token API yetkilendirmesi için değil, bir istemcinin oturum açma akışı için tasarlanmıştır. Sağlayıcınız RFC 9068 biçiminde JWT access token vermiyorsa bu kontrolleri gevşetmek yerine belgelenmiş doğrulama yöntemini, çoğu zaman OAuth token introspection’ı kullanın.

## 🛠️ Adım 1: Modülü oluşturun ve bağımlılıkları yapılandırın

Örnekte sağlayıcı metadata’sını keşfetmek ve doğrulamak için `go-oidc`, uzaktaki JWKS’i güncel tutmak için `keyfunc`, access token’ı ayrıştırıp denetlemek için `golang-jwt/jwt` kullanılıyor. `go get` komutu çözümlenen modül sürümlerini `go.mod` ve `go.sum` dosyalarına kaydeder.

```bash
mkdir go-oidc-api
cd go-oidc-api
go mod init example.com/go-oidc-api
go get github.com/coreos/go-oidc/v3/oidc github.com/MicahParks/keyfunc/v3 github.com/golang-jwt/jwt/v5

export OIDC_ISSUER='https://id.example.com/tenant'
export OIDC_AUDIENCE='https://api.example.com'
```

Issuer metnini sağlayıcının metadata’sında yayımlandığı biçimiyle; path ve sondaki slash dahil, aynen kullanın. Audience, access token’ın `aud` claim’inde API’nin beklediği tanımlayıcı olmalıdır. Authorization server bu değeri API audience’ı olarak kullanmıyorsa OAuth istemci ID’si aynı şey değildir.

## 🛠️ Adım 2: Issuer’ı keşfedin ve access token’ları doğrulayın

`auth.go` dosyasını oluşturun. `oidc.NewProvider`, discovery belgesini alır ve belgedeki issuer’ın yapılandırılmış URL ile eşleştiğini kontrol eder. Kod, `jwks_uri` değerini bu güvenilir metadata’dan okur, HTTPS olmasını zorunlu kılar ve URL’yi yenilenebilir bir key set’e verir. `Provider.Verifier`, ID token’lara yönelik bir doğrulayıcı döndürdüğünden bu resource server örneği yalnızca discovery metadata’sını kullanıp access token’lar için yapılandırılmış bir JWT parser’ı kullanır; ayrıntılar [`go-oidc` API belgelerinde](https://pkg.go.dev/github.com/coreos/go-oidc/v3/oidc) yer alır.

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

`jwt.ParseWithClaims`, imzayı `kid` ile seçilen anahtarla doğrular; ardından yapılandırılmış algoritmayı, issuer’ı, audience’ı ve zaman claim’lerini denetler. `exp` zorunludur; varsa `nbf` kontrol edilir; `iat` gelecekte olamaz ve ayrıca açık claim kontrolüyle zorunlu tutulur. RFC 9068’in `sub`, `client_id` ve `jti` claim’leri de doğrulanmış claim’ler doğrulayıcıdan çıkmadan önce zorunlu tutulur. Bu seçenekler [`golang-jwt/jwt/v5` belgelerinde](https://pkg.go.dev/github.com/golang-jwt/jwt/v5) açıklanıyor.

`scope` metni, `ParseWithClaims` geçerli bir token döndürmeden kullanılmaz. [keyfunc paketi](https://pkg.go.dev/github.com/MicahParks/keyfunc/v3) uzak JWKS verisini, token bilinmeyen bir `kid` taşıdığında da yeniler; bağlamı sunucu kapanırken yenileme goroutine’ini durdurur. Başlangıçtaki ilk JWKS isteğinin hatası burada gizlenmez; servis, elinde kullanılabilir ve güvenilir bir anahtar kümesi olmadan istek kabul etmek yerine açılışta hata verir.

## 🛠️ Adım 3: Bir rotayı koruyun ve sunucuyu başlatın

`main.go` dosyasını oluşturun. Rota önce kimlik doğrulamayı, ardından yetkilendirmeyi uygular. Handler’a yalnızca doğrulamadan geçmiş claim’lerdeki subject ve client tanımlayıcısı ulaşır.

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

Middleware sırası önce kimlik doğrulamadır. Hatalı bearer isteğine `400`, eksik ya da geçersiz token’a `401`, geçerli olduğu halde gereken scope’u taşımayan token’a `403` döner. Bu ayrım [RFC 6750](https://www.rfc-editor.org/rfc/rfc6750.html) ile uyumludur. Yanıt gövdeleri genel tutulur; parser hatalarını, anahtar ayrıntılarını veya token içeriğini istemciye göndermeyin.

## ▶️ Adım 4: API’yi çalıştırın

Süreç `8080` portunda dinlemeye başlamadan önce discovery yapar ve ilk JWKS’i alır. Discovery veya ilk anahtar isteği başarısız olursa açılış tamamlanmaz. Sonraki yenileme hataları loglanır; doğrulama yalnızca yapılandırılmış issuer’dan daha önce alınmış anahtarlarla sürer.

```bash
go run .
```

Başka bir terminalde çalışan servis, herkese açık sağlık rotasından `204 No Content` döndürür:

```bash
curl -i http://localhost:8080/healthz
```

Beklenen durum:

```text
HTTP/1.1 204 No Content
```

## 🧪 Adım 5: Kimlik doğrulama ve scope davranışını denetleyin

Authorization server’ınızın belgelenmiş akışını kullanarak `ACCESS_TOKEN` ve `LIMITED_TOKEN` alın. Her iki token da `OIDC_AUDIENCE` için imzalanmış access token olmalıdır. İlk token `reports:read` scope’unu içermeli, ikincisi içermemelidir. Üretim token’larını kaynak dosyalarına veya shell geçmişine yapıştırmayın.

```bash
export ACCESS_TOKEN='paste-a-short-lived-token-with-reports-read'
export LIMITED_TOKEN='paste-a-valid-token-without-reports-read'

curl -i -H "Authorization: Bearer ${ACCESS_TOKEN}" http://localhost:8080/v1/reports
curl -i -H "Authorization: Bearer ${LIMITED_TOKEN}" http://localhost:8080/v1/reports
curl -i http://localhost:8080/v1/reports
curl -i -H "Authorization: Bearer not-a-jwt" http://localhost:8080/v1/reports
```

İlk istek, doğrulanmış subject ve client ID ile `200` döndürür. Kısıtlı token `error="insufficient_scope"` ile `403` alır. Token gönderilmemesi ve geçersiz token kullanılması `401` döndürür; ikincisinde geçersiz token challenge’ı bulunur. Subject ve client değerleri sağlayıcınıza bağlıdır.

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

Yerel derleme ve statik kontrolleri de çalıştırın:

```bash
go test ./...
go vet ./...
```

İki komut da başarıyla çıkmalıdır. Örnekte ayrı test dosyası bulunmadığından `go test`, modülün ve handler’ların derlendiğini doğrular; `curl` istekleri yapılandırılmış issuer’ın gerçek token sözleşmesini sınar.

## 🛠️ Adım 6: Anahtar rotasyonunu, kesintileri ve dağıtım sınırlarını yönetin

Key set her 15 dakikada bir yenilenir ve token bilinmeyen `kid` taşıdığında da yenilemeyi dener; kütüphane bu tür anlık yenilemeleri hız sınırına tabi tutar. Anahtar rotasyonunda yeni public key’i imzalamaya başlamadan önce yayımlayın; eski anahtarla imzalanmış token’ların süresi dolana kadar anahtarı tutmaya devam edin. Farklı key material için aynı `kid` değerini yeniden kullanmayın. Uzak JWKS yenilemesinin davranışı [`keyfunc` belgelerinde](https://pkg.go.dev/github.com/MicahParks/keyfunc/v3) anlatılıyor.

Discovery, bir istekte issuer seçme yöntemi değil, güveni başlatma adımıdır. Issuer ve audience değerlerini dağıtım yapılandırmasında tutun, TLS kullanın ve `jku` adresini ya da doğrulanmamış token içine gömülü bir URL’yi izlemeyin. İzin verilen imzalama algoritmalarını kodda veya güvenilir yapılandırmada sabitleyin; token’ın `alg` başlığına göre seçim yapmayın. Bu kontroller, [RFC 9068](https://www.rfc-editor.org/rfc/rfc9068.html) access token doğrulama rehberi ve [RFC 8725](https://www.rfc-editor.org/rfc/rfc8725.html) JWT güvenlik uygulamalarıyla uyumludur.

JWT doğrulaması yerel yapıldığı için token, issuer’da iptal edilse bile kullanılmaya devam edebilir. Bu örnekteki 30 saniyelik saat farkı toleransı, `exp` zamanından sonra 30 saniyeye kadar kabul edilmesine ve `iat` ile `nbf` değerlerinin de 30 saniyeye kadar gelecekte olmasına izin verir. Eski imzalama anahtarını son token'ın süresi dolduktan sonra bu tolerans boyunca da saklayın. Kısa ömürlü access token’lar tercih edin; anında iptal gereken işlemlerde introspection veya çevrimiçi başka bir politika denetimi kullanın. Birden fazla issuer destekliyorsanız katı bir issuer allowlist’i kullanıp her issuer’ı kendi audience ve key set’ine bağlayın. Sırf discovery endpoint’i yanıt verdi diye bir issuer’a güvenmeyin.

---

## 🏁 Sonuç

Bu resource server yalnızca yapılandırılmış OIDC issuer’ından gelen imzalı, doğru audience’a yönelik ve geçerli zaman/kimlik claim’leri taşıyan access token’ları kabul eder; scope yetkilendirmesi bu kontrollerden sonra yapılır. Üretime geçişte sıradaki adım, hatalı imza, yanlış issuer/audience, süre aşımı, eksik scope ve anahtar rotasyonu için yerel JWKS fixture’ı kullanan otomatik testler eklemek; yenileme hatalarını bearer token’ları loglamadan izlemektir.
