---
title: 'Go ile Üretime Hazır gRPC Servisi: Protobuf, Deadline, Interceptor ve Health Check'
publishedDate: '2026-11-30'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-04'
summary: 'Üretilen Protobuf kodu, aktarılan deadline, unary log interceptor’ı, standart health check, graceful shutdown ve testlerle küçük bir Go gRPC servisi kurun.'
thumbnail: '/images/go-grpc-production-service-thumbnail.webp'
readingTime: '14 min read'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'grpc'
    name: 'gRPC'
    color: 'cyan'
  - id: 'reliability'
    name: 'Güvenilirlik'
    color: 'green'
---

Bir gRPC sunucusunu başlatmak kolaydır; onu işletmek ise farklı sorunlar getirir: çağrılar sonsuza kadar bekleyebilir, istemcinin bağlantısı kesildikten sonra iş devam edebilir ve dağıtım sırasında devam eden istekler yarıda kalabilir. Bu yazıda üretilen Protobuf koduyla küçük bir Go servisi kurup gerçek bir servis için sağlam bir başlangıç oluşturan yaşam döngüsü kontrollerini ekleyeceğiz.

## 🌟 Neler Oluşturacağız?

Servis tek bir unary `Greet` RPC sunacak. Üretilen istemci bu metodu deadline ile çağıracak; sunucu interceptor’ı istek içeriğini kaydetmeden metodu, süreyi ve gRPC durum kodunu loglayacak. Sunucu ayrıca standart gRPC health API’sini sunacak, işletim sistemi kapanış sinyallerini dinleyecek ve çıkmadan önce aktif çağrıların tamamlanmasını bekleyecek. `bufconn` testi, TCP portu açmadan hem health durumunu hem iptal bilgisinin iletilmesini doğrulayacak.

Örnek yalnızca yerel geliştirme için loopback adresine bağlanır ve güvensiz taşıma kimlik bilgileri kullanır. Servisi başka bir makineye veya ağa açmadan önce TLS ya da karşılıklı TLS kurun ve çağrıları doğrulayın.

## 📋 Gereksinimler

- Go 1.27 veya uyumlu güncel bir Go sürümü ve `protoc` 3.
- Go Protobuf ve gRPC kod üretim eklentileri; kurulum dizini `PATH` içinde olmalı.
- Sunucu ve istemciyi çalıştırmak için iki terminal oturumu.

Güncel derleyici ve eklenti kurulum adımları için resmi [gRPC-Go hızlı başlangıç](https://grpc.io/docs/languages/go/quickstart/) sayfasına bakın. Aşağıdaki kod, resmi kod üretim akışını ve API’leri kullanır; tekrar üretilebilir derlemeler için derleyici ve eklenti sürümlerini build pipeline’ınızda sabitleyin.

## 🛠️ Adım 1: Modülü ve Servis Sözleşmesini Oluşturun

Bir Go modülüyle başlayın ve sürümlenmiş bir Protobuf paketi kullanın. `.proto` paketini sabit tutmak önemlidir; bu ad, RPC metodunun tam adının bir parçası olur.

```bash
mkdir go-grpc-production-service
cd go-grpc-production-service
go mod init example.com/greeter
mkdir -p proto/greeter/v1 internal/greeter cmd/server cmd/client
```

Wire sözleşmesini `greeter.proto` içinde tanımlayın. Alan numaraları serileştirilmiş biçimin parçasıdır; yayımlanmış bir alan numarasını farklı bir anlam için yeniden kullanmayın.

```proto filename="greeter.proto"
syntax = "proto3";

package greeter.v1;

option go_package = "example.com/greeter/proto/greeter/v1;greeterv1";

service Greeter {
  rpc Greet(GreetRequest) returns (GreetResponse);
}

message GreetRequest {
  string name = 1;
}

message GreetResponse {
  string message = 1;
}
```

`go_package` içindeki import yolu, modül ve dizin yapısıyla eşleşir. Sürümlenmiş paket adı, ilerideki uyumsuz sözleşme değişiklikleri için `greeter.v1` adını sessizce değiştirmeden yeni bir alan sağlar.

## 🛠️ Adım 2: Go Stub’larını Üretin

Resmi iki Go eklentisini kurun. `protoc-gen-go` mesaj tiplerini; `protoc-gen-go-grpc` ise istemci ve sunucu arayüzlerini üretir.

```bash
go install google.golang.org/protobuf/cmd/protoc-gen-go@latest
go install google.golang.org/grpc/cmd/protoc-gen-go-grpc@latest
export PATH="$PATH:$(go env GOPATH)/bin"
protoc --version
```

Modülün kök dizininden, kaynakla aynı konuma dosya üretecek komutu çalıştırıp runtime modüllerini ekleyin:

```bash
protoc \
  --go_out=. --go_opt=paths=source_relative \
  --go-grpc_out=. --go-grpc_opt=paths=source_relative \
  proto/greeter/v1/greeter.proto
go get google.golang.org/grpc google.golang.org/protobuf
go mod tidy
```

Üretim sonucunda sözleşmenin yanında `greeter.pb.go` ve `greeter_grpc.pb.go` oluşur. İlk dosyada Protobuf mesajları, ikincide RPC istemci ve sunucu API’leri bulunur. Gerçek bir projede `go.mod` ve `go.sum` dosyalarını commit edin; CI’da aynı sabitlenmiş generator sürümlerini çalıştırın. Resmi [Go generated-code başvurusu](https://grpc.io/docs/languages/go/generated-code/) daha fazla ayrıntı içerir.

## 🛠️ Adım 3: İptali İzleyen Servisi Yazın

Handler girişi doğrular, işi gelen context ile devreder ve hataları kararlı gRPC durum kodlarına dönüştürür. Lookup işlevi veritabanı veya başka bir RPC yerine geçer; iptalin işi durdurabilmesi için `context.Context` alır.

```go filename="server.go"
package greeter

import (
	"context"
	"strings"

	greeterv1 "example.com/greeter/proto/greeter/v1"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type LookupFunc func(context.Context, string) (string, error)

type Server struct {
	greeterv1.UnimplementedGreeterServer
	lookup LookupFunc
}

func NewServer(lookup LookupFunc) *Server {
	return &Server{lookup: lookup}
}

func (s *Server) Greet(ctx context.Context, req *greeterv1.GreetRequest) (*greeterv1.GreetResponse, error) {
	name := strings.TrimSpace(req.GetName())
	if name == "" {
		return nil, status.Error(codes.InvalidArgument, "name is required")
	}
	if s.lookup == nil {
		return nil, status.Error(codes.Unavailable, "greeting lookup is not configured")
	}

	message, err := s.lookup(ctx, name)
	if err != nil {
		if ctx.Err() != nil {
			return nil, status.FromContextError(ctx.Err()).Err()
		}
		return nil, status.Error(codes.Internal, "greeting lookup failed")
	}

	return &greeterv1.GreetResponse{Message: message}, nil
}
```

Genel bir internal hata döndürmek, veritabanı veya bağımlılık ayrıntılarının çağırana sızmasını önler; tanılama bilgilerini dahili telemetry’ye yazın. Go’da handler’dan gelen `ctx` değerini alt gRPC çağrılarına ve context destekli depolama metotlarına aktarın. gRPC-Go, giden RPC’lerde kalan deadline süresini iletir; böylece her bağımlılık yeni bir timeout yerine çağıranın gerçek kalan bütçesini alır. Ayrıntılar için [deadline](https://grpc.io/docs/guides/deadlines/) ve [iptal](https://grpc.io/docs/guides/cancellation/) kılavuzlarına bakın.

## 🛠️ Adım 4: Loglama, Health ve Graceful Shutdown Ekleyin

Unary interceptor yalnızca operasyonel alanları loglar. Health servisi hem sunucunun genel durumunu hem de tam nitelikli servis adını raporlar. `SIGINT` veya `SIGTERM` geldiğinde süreç önce `NOT_SERVING` durumuna geçer, sonra aktif RPC’lerin tamamlanması için on saniye bekler ve gerekirse sunucuyu zorla durdurur.

```go filename="main.go"
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"os/signal"
	"syscall"
	"time"

	"example.com/greeter/internal/greeter"
	greeterv1 "example.com/greeter/proto/greeter/v1"
	"google.golang.org/grpc"
	"google.golang.org/grpc/health"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
	"google.golang.org/grpc/status"
)

const serviceName = "greeter.v1.Greeter"

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	listener, err := net.Listen("tcp", "127.0.0.1:50051")
	if err != nil {
		return fmt.Errorf("listen: %w", err)
	}

	grpcServer := grpc.NewServer(grpc.UnaryInterceptor(loggingInterceptor))
	greeterv1.RegisterGreeterServer(grpcServer, greeter.NewServer(lookupGreeting))

	healthServer := health.NewServer()
	healthpb.RegisterHealthServer(grpcServer, healthServer)
	healthServer.SetServingStatus("", healthpb.HealthCheckResponse_SERVING)
	healthServer.SetServingStatus(serviceName, healthpb.HealthCheckResponse_SERVING)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	serveErr := make(chan error, 1)
	go func() {
		serveErr <- grpcServer.Serve(listener)
	}()
	log.Printf("gRPC server listening on %s", listener.Addr())

	select {
	case err := <-serveErr:
		if err != nil && !errors.Is(err, grpc.ErrServerStopped) {
			return fmt.Errorf("serve: %w", err)
		}
		return nil
	case <-ctx.Done():
	}

	healthServer.SetServingStatus("", healthpb.HealthCheckResponse_NOT_SERVING)
	healthServer.SetServingStatus(serviceName, healthpb.HealthCheckResponse_NOT_SERVING)
	log.Print("draining gRPC requests")

	gracefulDone := make(chan struct{})
	go func() {
		grpcServer.GracefulStop()
		close(gracefulDone)
	}()

	shutdownTimer := time.NewTimer(10 * time.Second)
	defer shutdownTimer.Stop()
	select {
	case <-gracefulDone:
		log.Print("gRPC server stopped gracefully")
	case <-shutdownTimer.C:
		log.Print("graceful shutdown timed out; forcing stop")
		grpcServer.Stop()
		<-gracefulDone
	}

	return nil
}

func loggingInterceptor(ctx context.Context, req any, info *grpc.UnaryServerInfo, handler grpc.UnaryHandler) (any, error) {
	started := time.Now()
	response, err := handler(ctx, req)
	log.Printf("rpc method=%s code=%s duration=%s", info.FullMethod, status.Code(err), time.Since(started))
	return response, err
}

func lookupGreeting(ctx context.Context, name string) (string, error) {
	// This delay stands in for context-aware I/O such as a database query.
	timer := time.NewTimer(25 * time.Millisecond)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return "", ctx.Err()
	case <-timer.C:
		return "Hello, " + name, nil
	}
}
```

`GracefulStop`, devam eden RPC’lerin bitmesini bekler; bu nedenle timer gereklidir. `Stop` geri dönüşü olmadan takılan bir handler sürecin kapanmasını sonsuza kadar geciktirebilir. Health durumu uygulamanın sorumluluğundadır; yalnızca listener başlatıldığında değil, gerekli bağımlılıklar kullanılamaz olduğunda da güncelleyin. Health API, [health-checking kılavuzunda](https://grpc.io/docs/guides/health-checking/) anlatıldığı üzere unary `Check` çağrılarını ve akışlı `Watch` güncellemelerini destekler. Üretimde yerel güvensiz listener’ı TLS kimlik bilgileriyle, timer kullanan lookup’ı da `ctx` alan gerçek bir bağımlılık çağrısıyla değiştirin. [Interceptor](https://grpc.io/docs/guides/interceptors/) ve [graceful shutdown](https://grpc.io/docs/guides/server-graceful-stop/) kılavuzlarına da bakabilirsiniz.

## 🛠️ Adım 5: Deadline Sınırlı Bir İstemci Yazın

`grpc.NewClient` yönetilen bir istemci bağlantısı oluşturur; RPC çağrısının kendisini senkron hale getirmez. Her RPC için gerçekçi bir deadline verin ve kaynakları serbest bırakmak üzere dönen iptal işlevini mutlaka çağırın.

```go filename="main.go"
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"time"

	greeterv1 "example.com/greeter/proto/greeter/v1"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
	"google.golang.org/grpc/status"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	name := flag.String("name", "world", "name to greet")
	timeout := flag.Duration("timeout", time.Second, "maximum time for the Greet RPC")
	flag.Parse()

	conn, err := grpc.NewClient(
		"127.0.0.1:50051",
		grpc.WithTransportCredentials(insecure.NewCredentials()),
	)
	if err != nil {
		return fmt.Errorf("create gRPC client: %w", err)
	}
	defer conn.Close()

	healthCtx, cancelHealth := context.WithTimeout(context.Background(), time.Second)
	healthReply, err := healthpb.NewHealthClient(conn).Check(healthCtx, &healthpb.HealthCheckRequest{
		Service: "greeter.v1.Greeter",
	})
	cancelHealth()
	if err != nil {
		return fmt.Errorf("health check: %w", err)
	}
	if healthReply.GetStatus() != healthpb.HealthCheckResponse_SERVING {
		return fmt.Errorf("service is not serving: %s", healthReply.GetStatus())
	}
	fmt.Printf("health=%s\n", healthReply.GetStatus())

	ctx, cancel := context.WithTimeout(context.Background(), *timeout)
	defer cancel()
	response, err := greeterv1.NewGreeterClient(conn).Greet(ctx, &greeterv1.GreetRequest{Name: *name})
	if err != nil {
		if status.Code(err) == codes.DeadlineExceeded {
			return fmt.Errorf("greet RPC exceeded its deadline: %w", err)
		}
		return fmt.Errorf("greet RPC: %w", err)
	}

	fmt.Println(response.GetMessage())
	return nil
}
```

Güvensiz taşıma kimlik bilgileri burada yalnızca sunucu loopback’e bağlandığı için uygundur. Bunları uzaktan erişilebilen bir serviste kullanmayın. Kısa istemci deadline’ı ağ ve sunucu işi dahil RPC’nin tamamını sınırlar; işlem yan etki oluşturduktan sonra geri alınacağını garanti etmez.

## 🧪 Adım 6: RPC, Health ve Deadline Davranışını Test Edin

`bufconn`, gerçek gRPC sunucusu ve üretilmiş istemciyle bellekte bir listener çalıştırır. Timeout testi, çağıranın deadline’ı dolmadan önce handler’ın başladığını bekler ve sonra iptal bilgisinin servis callback’ine ulaştığını doğrular.

```go filename="server_test.go"
package greeter

import (
	"context"
	"net"
	"testing"
	"time"

	greeterv1 "example.com/greeter/proto/greeter/v1"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/health"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
	"google.golang.org/grpc/status"
	"google.golang.org/grpc/test/bufconn"
)

const testServiceName = "greeter.v1.Greeter"

func startTestClients(t *testing.T, lookup LookupFunc) (greeterv1.GreeterClient, healthpb.HealthClient) {
	t.Helper()

	listener := bufconn.Listen(1024 * 1024)
	grpcServer := grpc.NewServer()
	greeterv1.RegisterGreeterServer(grpcServer, NewServer(lookup))
	healthServer := health.NewServer()
	healthServer.SetServingStatus("", healthpb.HealthCheckResponse_SERVING)
	healthServer.SetServingStatus(testServiceName, healthpb.HealthCheckResponse_SERVING)
	healthpb.RegisterHealthServer(grpcServer, healthServer)

	go func() {
		_ = grpcServer.Serve(listener)
	}()

	conn, err := grpc.NewClient(
		"passthrough:///bufnet",
		grpc.WithContextDialer(func(ctx context.Context, _ string) (net.Conn, error) {
			return listener.DialContext(ctx)
		}),
		grpc.WithTransportCredentials(insecure.NewCredentials()),
	)
	if err != nil {
		grpcServer.Stop()
		_ = listener.Close()
		t.Fatalf("create in-memory gRPC client: %v", err)
	}

	t.Cleanup(func() {
		_ = conn.Close()
		grpcServer.Stop()
		_ = listener.Close()
	})

	return greeterv1.NewGreeterClient(conn), healthpb.NewHealthClient(conn)
}

func TestGreet(t *testing.T) {
	client, _ := startTestClients(t, func(_ context.Context, name string) (string, error) {
		return "Hello, " + name, nil
	})

	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	response, err := client.Greet(ctx, &greeterv1.GreetRequest{Name: "Ada"})
	if err != nil {
		t.Fatalf("Greet() error = %v", err)
	}
	if got, want := response.GetMessage(), "Hello, Ada"; got != want {
		t.Fatalf("Greet() message = %q, want %q", got, want)
	}
}

func TestHealthCheck(t *testing.T) {
	_, client := startTestClients(t, func(_ context.Context, name string) (string, error) {
		return "Hello, " + name, nil
	})

	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	response, err := client.Check(ctx, &healthpb.HealthCheckRequest{Service: testServiceName})
	if err != nil {
		t.Fatalf("Health Check() error = %v", err)
	}
	if got := response.GetStatus(); got != healthpb.HealthCheckResponse_SERVING {
		t.Fatalf("health status = %s, want SERVING", got)
	}
}

func TestDeadlineCancelsLookup(t *testing.T) {
	started := make(chan struct{})
	cancelled := make(chan struct{})
	client, _ := startTestClients(t, func(ctx context.Context, _ string) (string, error) {
		close(started)
		<-ctx.Done()
		close(cancelled)
		return "", ctx.Err()
	})

	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	result := make(chan error, 1)
	go func() {
		_, err := client.Greet(ctx, &greeterv1.GreetRequest{Name: "Ada"})
		result <- err
	}()

	select {
	case <-started:
	case <-time.After(time.Second):
		t.Fatal("server handler did not start")
	}

	select {
	case err := <-result:
		if got := status.Code(err); got != codes.DeadlineExceeded {
			t.Fatalf("Greet() status = %s, want %s (err: %v)", got, codes.DeadlineExceeded, err)
		}
	case <-time.After(time.Second):
		t.Fatal("Greet() did not return after the deadline")
	}

	select {
	case <-cancelled:
	case <-time.After(time.Second):
		t.Fatal("deadline cancellation did not reach the lookup")
	}
}
```

Testleri ve race detector’ı çalıştırın:

```bash
go test ./...
go test -race ./...
```

Beklenen sonuç: servis ve health testleri geçer; deadline testi `DeadlineExceeded` alırken devam eden lookup `ctx.Done()` sinyalini görür. `bufconn`, kararsız port ayırma ihtiyacını ortadan kaldırır ve ağ istemcisinin kullandığı aynı üretilmiş RPC yolunu çalıştırır. Ayrıntılar için [`bufconn` paketi](https://pkg.go.dev/google.golang.org/grpc/test/bufconn) ve [gRPC status paketi](https://pkg.go.dev/google.golang.org/grpc/status) belgelerine bakın.

## ▶️ Adım 7: Servisi Uçtan Uca Çalıştırın

İlk terminalde sunucuyu başlatın. Loopback adresini loglar ve kapanış sinyali gelene kadar çalışır.

```bash
go run ./cmd/server
```

İkinci terminalde istemciyi çalıştırın:

```bash
go run ./cmd/client -name=Ada -timeout=1s
```

Beklenen çıktı:

```text
health=SERVING
Hello, Ada
```

Örnek lookup, iptal edilebilir I/O’yu modellemek için 25 milisaniye bekler. Bundan kısa deadline `DeadlineExceeded` durumuyla başarısız olmalıdır:

```bash
go run ./cmd/client -name=Ada -timeout=5ms
```

Sunucuyu `Ctrl+C` ile durdurun. Önce health durumunu `NOT_SERVING` yapar, yeni RPC’leri kabul etmeyi bırakır ve aktif handler’ların tamamlanmasını bekler. Bir handler tamamlanmazsa on saniyelik sınır kapanışı zorlar.

---

## 🏁 Sonuç

Bu servis, üretilmiş Protobuf sözleşmesini açık istemci deadline’ları, context kullanan sunucu işi, sade unary interceptor, standart health raporlama, graceful shutdown ve bellek içi RPC testleriyle birleştirir. Üretime almadan önce simüle lookup’ı gerçek bir bağımlılıkla değiştirin, TLS ve çağıran doğrulamasını etkinleştirin, kod üretim araçlarını sabitleyin ve health durumunu gerçek bağımlılıklara bağlayın.
