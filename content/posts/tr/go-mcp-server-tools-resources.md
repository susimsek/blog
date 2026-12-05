---
title: 'Go ile MCP Server Geliştirme: Tool, Resource ve Streamable HTTP'
publishedDate: '2026-12-05'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Tipli bir Go MCP sunucusu kurun; doğrulanan bir tool, okunabilir bir resource ve Streamable HTTP uç noktasını MCP Inspector ile sınayın.'
thumbnail: '/images/go-mcp-server-tools-resources-thumbnail.webp'
readingTime: '12 dk okuma'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'mcp'
    name: 'MCP'
    color: 'cyan'
  - id: 'beginner-guide'
    name: 'Başlangıç Rehberi'
    color: 'pink'
---

Bir MCP sunucusu, uygulamanın seçilmiş yeteneklerini ortak bir protokol üzerinden uyumlu yapay zekâ istemcilerine açar. Go’nun resmi SDK’sı, tipli fonksiyonlardan tool şemaları üretebilir; çağrılabilir tool’ları ve okunabilir resource’ları Streamable HTTP üzerinden sunabilir. Bu rehberde küçük bir destek masası sunucusu geliştirecek ve davranışını baştan sona inceleyeceğiz.

## 🌟 Bu Sunucunun Sunduğu Yetenekler

Örnekte birbirinden farklı iki arayüz bulunuyor. `lookup_status` tool’u bir bilet kimliğini kullanarak sorgu yapar ve yapılandırılmış veri döndürür. `docs://support-desk/runbook` resource’u ise istemcinin okuyabileceği, sabit bir referans metni sunar. Tool bir işlemin yapılmasını ister; resource, URI ile adreslenen bir bağlam parçasıdır. [MCP kavramları rehberi](https://modelcontextprotocol.io/docs/learn/server-concepts) bu rolleri, [resmi Go SDK sunucu rehberi](https://github.com/modelcontextprotocol/go-sdk/blob/main/docs/server.md) ise sunucu API’lerini açıklar.

Sunucu resmi Go SDK’sını ve durumsuz bir Streamable HTTP handler’ını kullanır. Sunucu tarafında saklanan oturum durumuna bağlı olmayan çağrılar için iyi bir başlangıçtır. Taşıma katmanı yine MCP’nin istek ve yanıt kurallarına uyar; JSON döndüren sıradan bir REST uç noktası değildir. HTTP davranışının temel başvuru kaynağı [Streamable HTTP belirtimidir](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports).

## 📋 Gereksinimler

- Go 1.26 veya üzeri. Resmi Go SDK’nın güncel modülü Go 1.26.0 gerektiriyor; kullandığınız SDK sürümü değişirse [`go.mod`](https://github.com/modelcontextprotocol/go-sdk/blob/main/go.mod) dosyasını yeniden kontrol edin.
- SDK’yı indirmek ve MCP Inspector’ı `npx` ile çalıştırmak için ağ erişimi olan bir terminal.
- Go struct’ları, fonksiyonlar, JSON ve HTTP handler’ları hakkında temel bilgi.
- API kimlik bilgisi gerekmiyor; tool küçük bir bellek içi örnek veri kümesinden okuma yapıyor.

Go sürümü aralığı önemlidir. Daha eski bir araç zinciri kullanıyorsanız eski SDK sürümlerinden biri gerekebilir; `@latest` sürümünün her Go kurulumu ile uyumlu olduğunu varsaymayın. Tekrarlanabilir derlemeler için kendi projenizde seçilen sürümü inceleyin ve oluşan `go.mod` ile `go.sum` dosyalarını sürüm kontrolüne alın.

## 🛠️ Adım 1: Go modülünü başlatın ve SDK’yı ekleyin

Bir dizin oluşturun, modülü başlatın ve resmi SDK’nın MCP paketini ekleyin. `@latest` komutu çalıştırdığınız andaki en güncel sürümü seçer; Go da seçilen sürümü modül dosyalarına yazar. Ekip derlemelerinde çözümlemenin makineler arasında değişmemesi için belirli bir sürümü inceleyip kullanın.

```bash filename="setup.sh"
mkdir go-mcp-server
cd go-mcp-server
go mod init example.com/go-mcp-server
go get github.com/modelcontextprotocol/go-sdk/mcp@latest
```

Beklenen sonuç: dizinde `go.mod` ve `go.sum` bulunur; `go get` araç zinciri hatası vermeden tamamlanır. Modül yolu örnektir; sunucuyu yayımlayacaksanız kontrol ettiğiniz depo yoluyla değiştirin. SDK [modelcontextprotocol/go-sdk](https://github.com/modelcontextprotocol/go-sdk) deposunda geliştiriliyor. Başka bir SDK ya da eski bir sürüm için yazılmış örnekleri kopyalamak yerine sunucu API’lerini bu depodaki [rehberden](https://github.com/modelcontextprotocol/go-sdk/blob/main/docs/server.md) doğrulayın.

## 🛠️ Adım 2: Tipli bir tool ve bir resource kaydedin

Aşağıdaki kodu `main.go` adıyla kaydedin. `mcp.AddTool`, giriş ve çıkış struct’larından JSON şemaları çıkarır; argümanları çözümler ve doğrular, dönen çıktıyı da kodlar. Handler bilinmeyen bilet için normal bir Go hatası döndürür; SDK bunu MCP tool hata yanıtına dönüştürür. Böylece protokol kodlamasını iş mantığından ayrı tutabilirsiniz.

Örnek kayıtlar sabittir; bu, test sonuçlarının tekrarlanabilmesini sağlar. Gerçek bir serviste map aramasını repository veya servis çağrısıyla değiştirin, istek bağlamı üzerinden zaman aşımı uygulayın ve müşteri verisini açmadan önce çağıranı yetkilendirin. Şema girdinin biçimini doğrular; bir çağıranın belirli bir bileti okuma izni olup olmadığını doğrulamaz.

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

Resource handler’ı, URI’si kayıtlı resource ile eşleşen bir `ResourceContents` değeri döndürür. Handler ileride bir URI şablonuyla ortak kullanılacaksa başka URI için `ResourceNotFoundError` döndürmek, yanlışlıkla ilgisiz içerik vermeyi önler. İstemci bağlanmadan önce yapılan kayıtlar SDK’nın `tools` ve `resources` yeteneklerini keşfetmesini sağlar. Ayrıntılar için SDK rehberindeki [tool ve resource bölümlerine](https://github.com/modelcontextprotocol/go-sdk/blob/main/docs/server.md#tools) bakın.

## 🛠️ Adım 3: MCP’yi Streamable HTTP üzerinden sunun

HTTP handler’ı tam olarak `/mcp` yoluna bağlanır. `Stateless: true`, sunucuda saklanan oturum durumuna ihtiyaç duymayan bağımsız istekleri bu örnek için uygun hâle getirir. `JSONResponse: true`, protokolün izin verdiği durumlarda SDK’dan sunucu tarafından gönderilen olaylar yerine JSON yanıtı kullanmasını ister. Handler MCP başlatma ve mesaj doğrulama kurallarını uygulamaya devam eder; elle yazılmış bir JSON-RPC uç noktasıyla değiştirmeyin.

Örnek yalnızca yerel inceleme için uygun olan `127.0.0.1` adresine bağlanır. SDK’nın yerel makine korumasını açık tutun. Uzak bir dağıtımda kimlik doğrulama ve yetkilendirme sınırı, sunum katmanında TLS, uygun origin denetimi, istek sınırları ve operasyonel loglama gerekir. Veriyi değiştirebilen bir tool, her argümanı iş mantığı sınırında da doğrulamalı; JSON Schema’dan geçmiş bir model isteğine tek başına güvenmemelidir. [MCP güvenlik önerileri](https://modelcontextprotocol.io/specification/2026-07-28/basic/security_best_practices), yetkinin yanlış temsil edilmesi ve güvenli olmayan tool çalıştırma gibi riskleri ele alır.

## ▶️ Adım 4: Sunucuyu çalıştırın ve başladığını doğrulayın

Modül dizininden çalıştırın:

```bash filename="run.sh"
go run .
```

Beklenen log satırı:

```text filename="server.log"
MCP server listening at http://127.0.0.1:8080/mcp
```

HTTP sunulduğu için süreç terminalde çalışmaya devam eder. Test ederken bu terminali açık bırakın. Başlangıçta `address already in use` hatası alırsanız `httpServer.Addr` içindeki yerel portu değiştirin ve Inspector’ı da aynı portla çalıştırın. Sürecin çalışıyor olması tek başına başarılı bir MCP testi değildir; sonraki adım, protokol istemcisi üzerinden yetenekleri keşfeder ve çağırır.

## 🧪 Adım 5: MCP Inspector ile yetenekleri listeleyip çağırın

İkinci bir terminalde tool’ları listelemek, örnek tool’u çağırmak ve resource’ları görmek için resmi [MCP Inspector](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector) CLI’ını kullanın. URL Streamable HTTP uç noktasını seçer; `--transport http` seçimi açıkça belirtir.

```bash filename="validate.sh"
npx -y @modelcontextprotocol/inspector --cli --transport http http://127.0.0.1:8080/mcp --method tools/list
npx -y @modelcontextprotocol/inspector --cli --transport http http://127.0.0.1:8080/mcp --method tools/call --tool-name lookup_status --tool-arg ticket_id=TCK-1042
npx -y @modelcontextprotocol/inspector --cli --transport http http://127.0.0.1:8080/mcp --method resources/list
```

İlk komut `lookup_status` adını ve `ticket_id` girdisini göstermelidir. İkinci komut `TCK-1042`, `in_progress` durumu ve sabit güncelleme zamanını yapılandırılmış çıktı olarak döndürmelidir. Resource listesinde `docs://support-desk/runbook` görünmelidir. Inspector’ın web arayüzünde bu URI’yi okuyup üç runbook adımının metin olarak geldiğini doğrulayın. Tool görünmüyorsa kaydın sunucu HTTP handler’ına verilmeden önce yapıldığını kontrol edin; bağlantı kurulamıyorsa sürecin açık ve iki komuttaki portun aynı olduğundan emin olun.

İkinci bileti ve ardından `TCK-9999` gibi bulunmayan bir kimliği deneyin. İlk çağrı `waiting_for_customer` döndürmeli; bulunmayan kimlik ise HTTP sunucusunu çökertmek yerine tool düzeyinde hata olarak görünmelidir. Bu ayrım önemlidir: iş alanındaki arama hatası tool yanıtının parçasıdır; erişilemeyen uç nokta veya geçersiz HTTP isteği taşıma katmanı sorunudur. Inspector’ın farklı sürümlerde aynı sarmalayıcı çıktıyı üreteceğini varsaymayın; dönen yapılandırılmış alanları ve MCP hata durumunu inceleyin.

---

## 🏁 Sonuç

Bu sunucuda iş mantığı tipli Go fonksiyonlarında kalır, sorgu bir tool olarak, sabit rehber ise resource olarak yayımlanır; protokol işlemlerini de resmi Streamable HTTP taşıması yürütür. Üretime geçmeden önce örnek map’i yetkilendirilmiş bir servis çağrısıyla değiştirin, başarılı ve reddedilen çağrılar için entegrasyon testleri ekleyin ve localhost dışına açmadan önce incelediğiniz bir SDK sürümünü sabitleyin.
