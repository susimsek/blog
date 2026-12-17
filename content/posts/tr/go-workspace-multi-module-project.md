---
title: 'Go Workspace ile Çok Modüllü Proje Yönetimi'
publishedDate: '2026-11-26'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
summary: 'İki yerel Go modülünü birlikte geliştirin ve test edin; workspace kapatıldığında bağımlılığın nasıl çözüldüğünü inceleyin.'
thumbnail: '/images/go-workspace-multi-module-project-thumbnail.webp'
topics:
  - id: go
    name: Go
    color: brown
---

Bir uygulama ve kütüphane ayrı Go modüllerinde olduğunda ikisini birlikte geliştirmek geçici bağımlılık değişiklikleri gerektirebilir. Workspace, her modülün kendi `go.mod` dosyasını korurken Go komutunun yerel modülleri birlikte kullanmasını sağlar.

## 🌟 Neler Yapacağız?

Yan yana dizinlerde bir kütüphane ve komut satırı uygulaması oluşturacak, bunları `go.work` ile bağlayıp test edeceğiz. Örnek yalnızca standart kütüphaneyi kullanır; `example.com` yolları ve `v0.0.0` yayımlanmış bağımlılıklar değil, yer tutuculardır.

## 📋 Gereksinimler

- Go 1.27.3 ve POSIX uyumlu bir kabuk. Workspace desteği Go 1.18 ile geldi; aşağıdaki komutlar Go 1.27.3 ile doğrulandı.
- Yazılabilir bir deneme dizini; bu dizinde önceden `go.work` bulunmamalı. Workspace örneği üçüncü taraf paket veya ağ erişimi gerektirmez.
- Komutları belirtilen dizinden çalıştırın. Başka bir yapılandırmanın devralınmaması için mevcut workspace dışında yeni bir dizin kullanın.

## 🛠️ Adım 1: Modülleri Oluşturun

Yeni bir konumda dizinleri ve modül dosyalarını oluşturun:

```bash
mkdir go-workspace-demo
cd go-workspace-demo
mkdir greeting app
(cd greeting && go mod init example.com/greeting)
(cd app && go mod init example.com/app && go mod edit -require=example.com/greeting@v0.0.0)
```

Uygulama kütüphane bağımlılığını açıkça belirtir. Gerçek bir projeyi yayımlamadan önce örnek yolları ve yer tutucuyu kendi modül yollarınız ve yayımlanmış bir sürümle değiştirin.

`greeting/greeting.go` dosyasını oluşturun:

```go filename="greeting.go"
package greeting

func Hello(name string) string {
    if name == "" {
        return "Hello, world!"
    }
    return "Hello, " + name + "!"
}
```

`greeting/greeting_test.go` dosyasını oluşturun:

```go filename="greeting_test.go"
package greeting

import "testing"

func TestHello(t *testing.T) {
    if got := Hello(""); got != "Hello, world!" {
        t.Fatalf("Hello(\"\") = %q", got)
    }
    if got := Hello("Ada"); got != "Hello, Ada!" {
        t.Fatalf("Hello(\"Ada\") = %q", got)
    }
}
```

`app/main.go` dosyasını oluşturun. Program sıfır veya bir isim alır, fazla argümanları reddeder:

```go filename="main.go"
package main

import (
    "fmt"
    "os"

    "example.com/greeting"
)

func main() {
    if len(os.Args) > 2 {
        fmt.Fprintln(os.Stderr, "usage: app [name]")
        os.Exit(2)
    }
    name := ""
    if len(os.Args) == 2 {
        name = os.Args[1]
    }
    fmt.Println(greeting.Hello(name))
}
```

## 🛠️ Adım 2: Workspace Oluşturun

`go-workspace-demo` dizininden iki modülü kaydedin:

```bash
go work init ./greeting ./app
go env GOWORK
```

İkinci komut yeni `go.work` dosyasının mutlak yolunu yazdırır. Dosyadaki `use` girdileri her iki modülü workspace'in ana modülleri yapar; böylece uygulama `example.com/greeting` için yerel dizini kullanır. Daha sonra var olan başka bir modülü eklemek için `go work use ./modul-yolu` komutunu kullanın. Beklenmeyen bir workspace'i araştırırken `go env GOWORK` çıktısını kontrol edin; `GOWORK=off` ilgili komut için workspace modunu kapatır.

## 🧪 Adım 3: Çalıştırın ve Test Edin

Workspace kökünden her modülü açıkça belirtin. Kök dizin bir modül değilse kökteki `go test ./...` yan yana modülleri otomatik olarak taramaz.

```bash
go test ./greeting/... ./app/...
go run ./app Ada
go run ./app
```

Testler başarılı olur; uygulama sırasıyla `Hello, Ada!` ve `Hello, world!` yazdırır. Argüman hata yolunu da kontrol edin:

```bash
go run ./app Ada Grace
```

Komut standart hata akışına `usage: app [name]` yazar ve başarısız olur. Program 2 durum koduyla çıkar; `go run` alt sürecin durumunu bildirir ve kendisi sıfırdan farklı bir kodla çıkar.

## 🧪 Adım 4: Workspace Dışında Kontrol Edin

Workspace modülleri yayımlamaz veya uygulamanın istediği sürümü değiştirmez. Kök dizinden, proxy'yi kapatarak uygulama modülünü tek başına test edin:

```bash
(cd app && GOWORK=off GOPROXY=off go test ./...)
```

`example.com/greeting v0.0.0` bağımsız bir bağımlılık olarak bulunamadığından komut başarısız olur. Hata metni modül önbelleğine ve araç zincirine göre değişebilir. `go mod tidy` de her seferinde tek modül üzerinde çalışır ve bağımlılıkları workspace üyelerinden bağımsız çözmeye çalışabilir; bu yer tutucuyu sürüm bağımlılığı olarak kullanmayın.

Gerçek bir sürüm için kütüphaneyi kontrol ettiğiniz bir modül yolunda yayımlayın, uygulamada gerçek bir sürüm belirtin ve CI ortamında her modülün içinde `go mod tidy` ile `GOWORK=off go test ./...` çalıştırın. Oluşan `go.mod` ve `go.sum` dosyalarını uygun şekilde sürüm kontrolüne alın. `go.work` dosyasını ekibiniz için sürüm kontrolüne alıp almayacağınıza karar verin: Bu dosya CI'ın, kullanıcıların alacağı sürümler yerine yerel modülleri test etmesine neden olabilir. Bkz. [Go workspace öğreticisi](https://go.dev/doc/tutorial/workspaces) ve [modül referansı](https://go.dev/ref/mod#workspaces).

Workspace üyeliği yerel kaynak koduna güvenir; bağımlılıkları yalıtan bir güvenlik ortamı değildir. Çalıştırmadan önce yerel değişiklikleri ve üçüncü taraf bağımlılıkları inceleyin, kimlik bilgilerini örneğe koymayın ve gerçek bağımlılıklarda kurumunuzun proxy ve özel modül politikalarını uygulayın. Bu örnek özel depoları veya kimlik doğrulamayı yapılandırmaz.

## 🛠️ Adım 5: Temizlik

`go-workspace-demo` içindeyken üst dizine dönüp yalnızca bu geçici dizini silin:

> [!WARNING]
> Silme komutundan önce bulunduğunuz dizini ve hedefi kontrol edin. Bu işlem Go'nun paylaşılan modül veya derleme önbelleğini temizlemez.

```bash
cd ..
rm -rf go-workspace-demo
```

---

## 🏁 Sonuç

İki modülü workspace ile birlikte oluşturup test ettiniz ve yayımlanmamış bir bağımlılığın neden tek başına çözülemediğini gördünüz. Gerçek bir sürüm için yayımlanmış sürümler ve bağımsız modül kontrolleri hâlâ gereklidir.
