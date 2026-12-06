---
title: 'Go Servislerinde OpenTelemetry: Dağıtık Trace ve Metrikler'
publishedDate: '2026-11-26'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'Bir Go HTTP servisini OpenTelemetry trace ve metrikleriyle enstrümante edin; W3C trace context bilgisini taşıyın, OTLP ile aktarın ve tamponlanan verileri kaybetmeden sağlayıcıları kapatın.'
thumbnail: '/images/go-opentelemetry-http-service-tracing-metrics-thumbnail.webp'
readingTime: '9 dk okuma'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'monitoring'
    name: 'İzleme'
    color: 'cyan'
---

Bir istek birkaç handler veya servisten geçtiğinde tek bir log satırı, sürenin nerede harcandığını ya da hangi işlemin başarısız olduğunu çoğu zaman göstermez. OpenTelemetry, Go servislerinin trace ve ölçümler üretmesi için ortak bir yöntem sunar; uygulama kodunu tek bir gözlemlenebilirlik sağlayıcısına bağlamadan veriyi Collector'a aktarabilirsiniz. Bu eğitimde küçük bir HTTP API'yi enstrümante edip iki sinyali de yerel ortamda doğrulayacağız.

## 🌟 Neler Kuracağız?

Servis; `otelhttp` ile bir HTTP sunucu span'i oluşturacak, uygulama işlemi için bunun altında bir span açacak, istek sayacı ve süre histogramı kaydedecek, ardından OTLP'yi gRPC üzerinden kullanarak veriyi aktaracak. Gelen istekteki W3C `traceparent` başlığı context aktarımını gösterecek; kısa bir istemci örneği aynı context'in başka bir servise nasıl taşınacağını anlatacak. OpenTelemetry'nin [Go enstrümantasyon kılavuzu](https://opentelemetry.io/docs/languages/go/instrumentation/) sağlayıcıları ve elle enstrümantasyonu, [OTLP dışa aktarıcı kılavuzu](https://opentelemetry.io/docs/languages/go/exporters/) ise verinin OpenTelemetry Collector'a gönderilmesini açıklar.

Trace, tek bir işlemin sistem içinde hangi yollardan geçtiğini gösterir. Metrikler istekler boyunca ölçümleri toplar; bu nedenle her istek için ayrı zaman serisi oluşturmadan hız ve gecikme dağılımlarını izlemeye uygundur. SDK iki sinyali de üretir, ancak farklı veri modelleri oldukları için her biri uygun gözlemlenebilirlik arka ucunda sorgulanmalıdır.

## 📋 Gereksinimler

- Çözümlenen OpenTelemetry modüllerinin belirttiği asgari sürümü karşılayan bir Go kurulumu, terminal ve `curl`. Örnek ayrıca Go 1.20'den beri standart kütüphanede bulunan `errors.Join` fonksiyonunu kullanır.
- Yerel Collector için Docker Compose veya `localhost:4317` adresinde erişilebilir bir OTLP/gRPC uç noktası.
- Go HTTP handler'ları ve ortama göre yapılandırma hakkında temel bilgi. Örnek yalnızca yerel OTLP bağlantısında şifreleme kullanmaz; uzak Collector için TLS ve kimlik doğrulama yapılandırın.

## 🛠️ Adım 1: Modülü ve Yerel Collector'ı Oluşturun

Bir modül oluşturup OpenTelemetry API, SDK, OTLP dışa aktarıcıları ve HTTP enstrümantasyon paketinin bağımlılıklarını ekleyin. `go get`, seçilen modül sürümlerini `go.mod` ve `go.sum` dosyalarına kaydeder; gerçek uygulamada aynı bağımlılık grafiğini kullanmak için bu dosyaları commit edin.

```bash
mkdir otel-http-demo
cd otel-http-demo
go mod init example.com/otel-http-demo
go get go.opentelemetry.io/otel go.opentelemetry.io/otel/sdk \
  go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracegrpc \
  go.opentelemetry.io/otel/exporters/otlp/otlpmetric/otlpmetricgrpc \
  go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp
```

`otel-collector.yaml` dosyasına aşağıdaki içeriği ekleyin. Yapılandırma standart yerel portta OTLP/gRPC dinler ve gelen trace ile metrik kayıtlarını Collector'ın kendi loguna yazar. Collector imajını sürekli değişen `latest` etiketi yerine ortamınızda onaylanan bir sürüme sabitleyin.

```yaml
receivers:
  otlp:
    protocols:
      grpc:
        endpoint: 0.0.0.0:4317
exporters:
  debug:
    verbosity: detailed
service:
  pipelines:
    traces:
      receivers: [otlp]
      exporters: [debug]
    metrics:
      receivers: [otlp]
      exporters: [debug]
```

`compose.yaml` dosyasını oluşturup ekibinizin test ettiği Collector sürümünü kullanın:

```yaml
services:
  otel-collector:
    image: otel/opentelemetry-collector-contrib:0.120.0
    command: ['--config=/etc/otelcol-contrib/config.yaml']
    volumes:
      - ./otel-collector.yaml:/etc/otelcol-contrib/config.yaml:ro
    ports:
      - '4317:4317'
```

Uygulamadan önce Collector'ı başlatın:

```bash
docker compose up -d
```

Collector çalışır durumda kalmalı ve `4317` portunu dinlemelidir. Port kullanımda ise host tarafındaki eşlemeyi değiştirin ve Go dışa aktarıcılarında aynı adresi kullanın.

## 🛠️ Adım 2: Trace ve Metrik Enstrümantasyonu Ekleyin

`main.go` dosyasını oluşturun. Kurulum işlevi sabit servis kimliği atar, her iki sağlayıcıyı global olarak kaydeder ve W3C Trace Context ile Baggage aktarımını seçer. İstek middleware'i gelen trace context bilgisini okur; alt span ve ölçümler handler'a verilen context'i kullanır.

```go
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/exporters/otlp/otlpmetric/otlpmetricgrpc"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracegrpc"
	"go.opentelemetry.io/otel/metric"
	"go.opentelemetry.io/otel/propagation"
	sdkmetric "go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"
)

func setupTelemetry(ctx context.Context) (func(context.Context) error, error) {
	res, err := resource.New(ctx, resource.WithAttributes(
		attribute.String("service.name", "catalog-api"),
		attribute.String("service.version", "1.0.0"),
	))
	if err != nil {
		return nil, fmt.Errorf("create telemetry resource: %w", err)
	}

	traceExporter, err := otlptracegrpc.New(ctx,
		otlptracegrpc.WithEndpoint("localhost:4317"),
		otlptracegrpc.WithInsecure(),
	)
	if err != nil {
		return nil, fmt.Errorf("create OTLP trace exporter: %w", err)
	}
	metricExporter, err := otlpmetricgrpc.New(ctx,
		otlpmetricgrpc.WithEndpoint("localhost:4317"),
		otlpmetricgrpc.WithInsecure(),
	)
	if err != nil {
		_ = traceExporter.Shutdown(ctx)
		return nil, fmt.Errorf("create OTLP metric exporter: %w", err)
	}

	tracerProvider := sdktrace.NewTracerProvider(
		sdktrace.WithResource(res),
		sdktrace.WithBatcher(traceExporter),
		sdktrace.WithSampler(sdktrace.ParentBased(sdktrace.TraceIDRatioBased(0.1))),
	)
	meterProvider := sdkmetric.NewMeterProvider(
		sdkmetric.WithResource(res),
		sdkmetric.WithReader(sdkmetric.NewPeriodicReader(
			metricExporter,
			sdkmetric.WithInterval(10*time.Second),
		)),
	)
	otel.SetTracerProvider(tracerProvider)
	otel.SetMeterProvider(meterProvider)
	otel.SetTextMapPropagator(propagation.NewCompositeTextMapPropagator(
		propagation.TraceContext{},
		propagation.Baggage{},
	))

	return func(ctx context.Context) error {
		return errors.Join(meterProvider.Shutdown(ctx), tracerProvider.Shutdown(ctx))
	}, nil
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	shutdownTelemetry, err := setupTelemetry(ctx)
	if err != nil {
		log.Fatal(err)
	}

	meter := otel.Meter("catalog-api")
	requestCount, err := meter.Int64Counter("app.http.server.requests",
		metric.WithDescription("Number of requests handled by the hello route"))
	if err != nil {
		log.Fatal(err)
	}
	requestDuration, err := meter.Float64Histogram("app.http.server.duration",
		metric.WithUnit("s"), metric.WithDescription("Time spent handling hello requests"))
	if err != nil {
		log.Fatal(err)
	}
	tracer := otel.Tracer("catalog-api")

	mux := http.NewServeMux()
	mux.Handle("/hello", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		started := time.Now()
		status := http.StatusOK
		ctx, span := tracer.Start(r.Context(), "catalog.lookup")
		defer func() {
			attrs := metric.WithAttributes(
				attribute.String("http.route", "/hello"),
				attribute.String("http.request.method", r.Method),
				attribute.Int("http.response.status_code", status),
			)
			requestCount.Add(ctx, 1, attrs)
			requestDuration.Record(ctx, time.Since(started).Seconds(), attrs)
			span.End()
		}()
		span.SetAttributes(attribute.String("catalog.operation", "lookup"))
		if r.URL.Query().Get("fail") == "1" {
			status = http.StatusInternalServerError
			err := errors.New("simulated lookup failure")
			span.RecordError(err)
			span.SetStatus(codes.Error, "lookup failed")
			http.Error(w, "lookup failed", status)
			return
		}
		_, _ = fmt.Fprintln(w, "hello from catalog-api")
	}))
	mux.HandleFunc("/dependency", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = fmt.Fprintln(w, "dependency ok")
	})

	server := &http.Server{
		Addr: ":8080", Handler: otelhttp.NewHandler(mux, "catalog-api"),
		ReadHeaderTimeout: 5 * time.Second,
	}
	serverErr := make(chan error, 1)
	go func() { serverErr <- server.ListenAndServe() }()
	log.Println("listening on :8080")

	select {
	case <-ctx.Done():
	case err := <-serverErr:
		if !errors.Is(err, http.ErrServerClosed) {
			log.Printf("HTTP server stopped: %v", err)
		}
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	if err := server.Shutdown(shutdownCtx); err != nil {
		log.Printf("HTTP shutdown: %v", err)
	}
	cancel()
	flushCtx, cancelFlush := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancelFlush()
	if err := shutdownTelemetry(flushCtx); err != nil {
		log.Printf("telemetry shutdown: %v", err)
	}
}
```

Kodu biçimlendirip servisi çalıştırın:

```bash
gofmt -w main.go
go mod tidy
go run .
```

Sunucu `listening on :8080` mesajını yazar. `otelhttp.NewHandler` sunucu tarafındaki span'i oluşturup seçilen propagator'ları kullanır. Handler alt span olarak `catalog.lookup` ekler, hataları error durumuyla kaydeder ve sayaç ile süre histogramı üretir. `http.route` etiketi ham URL yolu değil, sabit bir route şablonudur.

## 🧪 Adım 3: Giden HTTP İsteğinde Context Aktarın

Otomatik sunucu enstrümantasyonu gelen istekleri ele alır. Giden çağrılarda istemci taşıyıcısını sarmalayın ve isteği mevcut context ile oluşturun. Böylece istemci span'i etkin işlemin altına eklenir ve propagator trace başlıklarını enjekte eder:

```go
client := &http.Client{Transport: otelhttp.NewTransport(http.DefaultTransport)}
req, err := http.NewRequestWithContext(ctx, http.MethodGet, dependencyURL, nil)
if err != nil {
	return err
}
resp, err := client.Do(req)
if err != nil {
	return err
}
defer resp.Body.Close()
```

Bağlantının havuza dönebilmesi için yanıt gövdesini okuyun veya tüketin. İstek alan servis de OpenTelemetry HTTP enstrümantasyonu kullanıyorsa sunucu span'i aynı trace'i sürdürmelidir. [otelhttp paket belgeleri](https://pkg.go.dev/go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp) handler ve transport sarmalayıcılarını açıklar. Baggage içine kimlik bilgisi veya kişisel veri koymayın; bu bilgi servis sınırlarını aşarak aktarılır.

## 🧪 Adım 4: İki Sinyali de Üretip İnceleyin

Sunucu çalışırken normal bir istek ve örneklenmiş W3C parent taşıyan bir istek gönderin:

```bash
curl -i http://localhost:8080/hello
curl -i -H 'traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01' \
  http://localhost:8080/hello
curl -i 'http://localhost:8080/hello?fail=1'
docker compose logs -f otel-collector
```

İlk iki çağrı `hello from catalog-api` döndürür; üçüncü istek `lookup failed` gövdesiyle HTTP 500 yanıtı verir. Collector çıktısında `service.name: catalog-api` gibi kaynak niteliklerini, sunucu ve `catalog.lookup` span'lerini, ayrıca periyodik aktarım aralığından sonra sayaç ve histogramı görmelisiniz. Verilen `traceparent` içindeki örnekleme biti açıktır; parent tabanlı sampler bu trace'i tutar. Örneklenmiş bir parent yoksa yapılandırılmış kök oranı yaklaşık her on trace'ten birini saklar. Metriklerin örneklenmesi trace sampling'den bağımsızdır.

Bir metrik aktarımı göründükten sonra Go sürecini Ctrl+C ile durdurun. Sinyal işleyicisi önce HTTP isteklerini tamamlar, sonra iki sağlayıcıyı da zaman sınırıyla kapatır. Batch span processor ve periyodik metrik okuyucu kapanış sırasında bekleyen veriyi aktarır; sağlayıcıları kapatmadan çıkan süreç tamponlanmış telemetriyi kaybedebilir. Collector'ın `debug` dışa aktarıcısı bu yerel doğrulama içindir; kalıcı saklama veya üretim alarm sistemi değildir.

## 🛠️ Adım 5: Örnekleme ve Metrik Kardinalitesini Bilinçli Yönetin

`TraceIDRatioBased(0.1)` içindeki oran örnektir; her sistem için doğru hedef değildir. Parent tabanlı örnekleyici yukarı akışta verilen trace kararına uyar ve örneklenmiş dağıtık trace'lerin servisler arasında bağlı kalmasını sağlar. Kök örnekleme politikasını trafik hacmi, depolama sınırları ve teşhis için gereken izlere göre seçin; oranı düşürmeden önce arka ucunuzun örneklenmemiş trace'leri nasıl ele aldığını kontrol edin. Trace örnekleme metrik miktarını azaltmaz.

Metrik nitelikleri zaman serisi boyutlarını belirler. Örnekte sınırlı sayıda değer alabilen route, method ve durum kodu kullanılır. Ham URL yolunu; kimlik, kullanıcı veya oturum bilgisi, sorgu parametresi ya da serbest biçimli hata metni içeren metrik etiketine dönüştürmeyin: her farklı değer yeni bir seri oluşturabilir. İsteğe özgü ayrıntıları trace'lerde tutun, hassas değerleri ayıklayın ve SDK'nın kardinalite sınırı davranışıyla arka ucunuzun seri bütçesini inceleyin. OpenTelemetry [trace örneklemesini](https://opentelemetry.io/docs/specs/otel/trace/sdk/#sampling) ve [metrik kardinalite sınırlarını](https://opentelemetry.io/docs/specs/otel/metrics/sdk/#cardinality-limits) farklı maliyetleri yönettikleri için ayrı ayrı belgeler.

---

## 🏁 Sonuç

Bu servis; gelen context'i, sunucu ve uygulama span'lerini, sınırlı istek metriklerini, OTLP aktarımını ve zaman sınırı olan kapanışı küçük bir Go sürecinde bir araya getiriyor. Üretime geçmeden önce Collector bağlantısını güvenli hale getirin, seçtiğiniz trace ve metrik arka uçlarına aktarımı yapılandırın, ardından kuyruk kapasitesini, örneklemeyi ve kapanış davranışını gerçekçi yük altında test edin.
