---
title: 'Spring AI’ı MCP Server’lara Bağlama: Uygulamalı MCP Client'
publishedDate: '2026-12-05'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Spring AI uygulamasını Streamable HTTP üzerinden bir MCP server’a bağlayın, araçlarını ChatClient’a açın ve gerçek bir araç çağrısını uçtan uca doğrulayın.'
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

Bir MCP server, araçlarını belirli bir model sağlayıcısına bağlamadan sunabilir. Bu rehber ayrı çalışan bir MCP server’ı Spring AI uygulamasına bağlar, modelin uzak bir aracı kullanmasını sağlar ve isteğin gerçekten protokol sınırını geçtiğini doğrular.

## 🌟 Genel Bakış

İki küçük Spring Boot uygulaması çalıştıracağız. Server, Streamable HTTP üzerinden `add-numbers` aracını yayımlar; client aracı keşfeder ve `ChatClient` üzerinden kullanılabilir kılar. `19 + 23` hesabı isteyen bir istek, server metodunu çalıştırıp model yanıtında `42` döndürmelidir.

MCP, bir host’un araç ve diğer yetenekleri sunan server’lara client’lar üzerinden nasıl bağlanacağını standartlaştırır. [MCP belirtimi](https://modelcontextprotocol.io/specification/2026-07-28) protokolü tanımlar; Spring AI ise Boot starter’ları ve `ToolCallback` entegrasyonunu sağlar. Aşağıdaki örnekler, yazım tarihi itibarıyla erişilebilen Spring AI 2.1.0 başvurusunu hedefler. [MCP client kılavuzu](https://docs.spring.io/spring-ai/reference/api/mcp/mcp-client-boot-starter-docs.html) starter’ı ve güncel bağlantı özelliklerini listeler.

## 📋 Gereksinimler

- Spring AI 2.1.x için Java 17+, Maven ve Spring Boot 4.2.x; ayrıca her projede Maven Wrapper ([proje kurulum kılavuzu](https://docs.spring.io/spring-ai/reference/2.1-SNAPSHOT/get-started/project-setup.html)).
- Mevcut bir Spring Boot projesi veya iki yeni proje: biri MCP server, diğeri client için.
- Bu örnekte model çağrısı için OpenAI API anahtarı. Spring AI başka model sağlayıcılarını da destekler; MCP bağlantısını koruyup yalnızca model starter’ını ve ayarlarını değiştirin.
- Yerelde boş iki port: client için `8080`, örnek server için `8081`.

Spring AI BOM’u Spring AI bileşenlerinin sürümünü yönetir; Spring Boot sürümünü yönetmez. Aşağıdaki POM parçaları BOM’u `2.1.0` sürümüne sabitler. Boot parent sürümünün seçtiğiniz Spring AI sürümüyle uyumlu olduğundan emin olun. [Spring AI bağımlılık kılavuzu](https://docs.spring.io/spring-ai/reference/2.1-SNAPSHOT/get-started/project-setup.html) bu ayrımı açıklar.

## 🛠️ Adım 1: Client Bağımlılıklarını Ekleyin

Client projesinin oluşturulmuş `pom.xml` dosyasına Spring AI BOM’unu ekleyip web, model ve MCP client starter’larını tanımlayın. Projede web ve model bağımlılıkları zaten varsa onları koruyup yalnızca MCP client starter’ını ekleyin. Burada kullanılan model starter’ı [OpenAI Chat başvuru kılavuzunda](https://docs.spring.io/spring-ai/reference/api/chat/openai-chat.html) açıklanır.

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

Model starter’ı `ChatModel` ile otomatik yapılandırılan `ChatClient.Builder` bileşenini sağlar; MCP starter’ı aşağıda tanımlanan taşıma özelliklerinden client’ları kurar. BOM’un sürümleri aynı hizada tutması için tek tek Spring AI bağımlılıklarına sürüm yazmayın. Spring AI, üretim HTTP iş yükleri için WebFlux client starter’ını önerir; bu rehber kısa bir örnek olması için standart senkron starter’ı kullanır.

## 🛠️ Adım 2: Küçük Bir MCP Server Başlatın

Tekrarlanabilir bir yerel test için ikinci bir Spring Boot uygulaması oluşturun. POM’una aynı Spring AI BOM’unu ekleyip aşağıdaki server starter’ını kullanın; starter, açıklama eklenmiş Spring bean’lerini bulup araç olarak yayımlar. Gerçek entegrasyonda bu uygulama, güvendiğiniz ve erişebildiğiniz herhangi bir MCP server olabilir.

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

Metot, harici bir servise ihtiyaç duymayan belirleyici bir toplam döndürür. Log satırı aracın çalıştığına dair bağımsız kanıt sağlar. Spring AI [MCP server kılavuzu](https://docs.spring.io/spring-ai/reference/api/mcp/mcp-server-boot-starter-docs.html), `@McpTool` keşfini ve `STREAMABLE` server ayarını açıklar.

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

Server’ın portunu ve taşıma biçimini ayarlayın. Spring AI Streamable HTTP endpoint’i varsayılan olarak `/mcp` yolunu kullanır; bu nedenle client tam yol yerine temel URL’yi kullanabilir.

```yaml filename="application.yml"
server:
  port: 8081
spring:
  ai:
    mcp:
      server:
        protocol: STREAMABLE
```

Server’ı kendi proje dizininden başlatın. Client’ı çalıştırmadan önce Spring’in uygulamanın başladığını bildirmesini bekleyin.

```bash
./mvnw spring-boot:run
```

## 🛠️ Adım 3: Client Bağlantısını Yapılandırın

Client projesinin `application.yml` dosyasında modeli ve isimlendirilmiş Streamable HTTP bağlantısını tanımlayın. `calculator` adı yapılandırmadaki bağlantıyı belirtir, araç adını değil. Spring AI client başvuru kılavuzundaki örnek de `url` ile isteğe bağlı endpoint biçimini kullanır; varsayılan endpoint eki `/mcp` olur.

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

Kimlik bilgilerini kaynak koduna değil, ortam değişkenlerine veya bir secret yöneticisine koyun. Aşağıdaki normal istek/yanıt controller’ıyla uyumlu olması için senkron client kullanıyoruz. Spring AI, bir uygulamadaki tüm MCP client’ların aynı türde olmasını ister; `SYNC` ve `ASYNC` bağlantıları karıştırmayın.

`protocol` belirtilmediği için Spring AI, 2025 dönemi server’larını hedefleyen `LEGACY` modunu kullanır. MCP 2026-07-28 server’ı için `protocol: MODERN` ayarını yalnızca server destekliyorsa ve Spring AI yığınınız MCP Java SDK 2.2.0 veya üstünü çözümlüyorsa kullanın; ayrıntılar [client başvurusunda](https://docs.spring.io/spring-ai/reference/api/mcp/mcp-client-boot-starter-docs.html) yer alır.

## 🛠️ Adım 4: MCP Araçlarını ChatClient’a Verin

Spring AI `SyncMcpToolCallbackProvider` bileşenini enjekte edip builder’a açıkça iletin. MCP araçlarının her `ChatClient` üzerinde kendiliğinden görüneceğini varsaymayın. Spring AI, client kurulurken her MCP server’a ağ isteği gönderilmesini önlemek için araç listesini önceden yüklemez. [Araç entegrasyonu kılavuzunda](https://docs.spring.io/spring-ai/reference/api/tools.html) anlatıldığı üzere provider, callback’leri gerektiğinde keşfeder.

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

Bu controller, keyfi bir araç endpoint’i açmak yerine bir soru kabul eder. Model kayıtlı callback’lerden birini seçebilir; sunucu ise girdileri doğrulamaktan ve kendi yetkilendirme kurallarını uygulamaktan sorumludur. Farklı rotaların farklı yeteneklere ihtiyacı varsa araçları tüm istekler için varsayılan yapmak yerine tek bir prompt’a `.tools(mcpTools)` ile verin.

## 🧪 Adım 5: Aracı Çalıştırıp Doğrulayın

Client’ı başlatmadan önce API anahtarını terminal oturumunda ayarlayın. Callback’i kullanan ilk prompt, araç keşfini ve model isteğini tetikler; böylece yalnızca başlangıçta çalışan ayrı bir kontrol gerekmez.

```bash
export OPENAI_API_KEY="your-api-key"
./mvnw spring-boot:run
```

Modelden aracı açıkça kullanmasını isteyen bir istek gönderin:

```bash
curl -s http://localhost:8080/api/assistant \
  -H 'Content-Type: application/json' \
  -d '{"question":"Use the add-numbers tool to calculate 19 plus 23. Return the result."}'
```

Yanıtın sözcükleri değişebilir, ancak `answer` alanında `42` bulunmalıdır. Daha önemlisi, server konsolunda `MCP add-numbers called with left=19 right=23` satırı görünmelidir. Client hata döndürürse server’ın `8081` portunda çalıştığını, endpoint’in `/mcp` olduğunu ve model kimlik bilgilerinin ve araç çağırma desteğinin geçerli olduğunu kontrol edin. Model kullanılabilir bir aracı seçmeyebilir; istekte açıkça belirtmek testi iyileştirir ama bir yetkilendirme kontrolü değildir.

## 🛠️ Adım 6: Entegrasyonu Güçlendirin

Her uzak aracı zararsız bir prompt metni değil, bir yetenek olarak değerlendirin. MCP araçları verilere erişebilir veya işlem yapabilir; [resmi belirtimin güvenlik bölümü](https://modelcontextprotocol.io/specification/2026-07-28) kullanıcı onayının, erişim denetiminin ve araç davranışının dikkatle ele alınmasının önemini vurgular. Yalnızca uygulamanın ihtiyaç duyduğu araçları açın, girdileri server tarafında doğrulayın ve silme ya da finansal işlem gibi etkili eylemlerden önce açık onay isteyin.

Örnek endpoint kimlik doğrulaması yapmaz ve yalnızca yerel test için uygundur. Spring AI HTTP MCP server starter’ı da tek başına kimlik doğrulama sağlamaz; ağdan erişilebilen bir server’ın önüne kimliği doğrulanmış bir güvenlik katmanı veya güvenilir bir ağ geçidi koyun. Ürünün açıkça ihtiyaç duymadığı ve kullanıcının paylaşmaya yetkili olmadığı sırları MCP server’a ya da modele göndermeyin.

Paylaşılan bir client oturumunun kimlik modelinize uyup uymadığını da kararlaştırın. Spring AI tarafından otomatik yapılandırılan senkron client, istekler arasında paylaşılan uygulama kapsamlı bir bean’dir; protokol oturumu kullanıcı veya tenant sınırı değildir. Çok kullanıcılı bir server’da bağlantının çağıranları birbirinden ayırdığını varsaymak yerine kimlik ve yetkilendirme tasarımını açıkça kurun. İstek zaman aşımı belirleyin, hataları izleyin ve server’ın sunduğu yetenekler gerekenden fazlaysa keşfedilen araçları gözden geçirilmiş bir izin listesiyle filtreleyin.

---

## 🏁 Sonuç

MCP starter’ı taşıma ve keşfi yönetirken `SyncMcpToolCallbackProvider`, uzak araçları Spring AI `ChatClient`’ına bağlar. İki süreçli örnek, server tarafında görülebilen çağrıyla tüm yolu doğrular. Üretime geçmeden önce yerel örneği kimlik doğrulamalı bir server’la değiştirin; kullandığınız Spring AI ve MCP sürümlerinde araç izinlerini, kullanıcı kimliğini, zaman aşımlarını ve hata davranışını sınayın.
