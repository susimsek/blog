---
title: 'BuildKit ile Çok Aşamalı Dockerfile: Küçük ve Tekrarlanabilir İmajlar'
publishedDate: '2026-10-01'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Go servisini BuildKit cache mount ile derleyin, yalnızca ikili dosyayı root olmayan çalışma imajına kopyalayın ve build araçlarının dışarıda kaldığını doğrulayın.'
thumbnail: '/images/docker-buildkit-multistage-images-thumbnail.webp'
topics:
  - id: 'docker'
    name: 'Docker'
    color: 'blue'
  - id: 'containerization'
    name: 'Konteynerizasyon'
    color: 'orange'
---

Tek aşamalı bir imaj, servis çalışırken gerekmediği hâlde derleyicileri, paket önbelleklerini ve kaynak kodunu production ortamına taşıyabilir. BuildKit ve çok aşamalı Dockerfile derleme ile çalıştırma ortamlarını ayırır. Bu rehberde Go servisini derleyip bağımlılık ve derleyici önbelleklerini yeniden kullanacak, ardından yalnızca ikili dosyayı root olmayan daha küçük bir imaja kopyalayacağız.

## 🌟 Ne Oluşturacaksınız?

Derleme aşamasında Go ve kaynak ağacı bulunur; çalışma aşamasında ise Alpine, CA sertifikaları ve derlenmiş çalıştırılabilir dosya yer alır. BuildKit cache mount’ları sonraki derlemeleri hızlandırır, ancak bu önbellekler son imajın parçası olmaz. Bu yaklaşım Docker’ın [çok aşamalı derleme](https://docs.docker.com/build/building/multi-stage/) ve [önbellek iyileştirme](https://docs.docker.com/build/cache/optimize/) yönergeleriyle uyumludur.

## 📋 Gereksinimler

- Buildx kullanılabilen Docker Desktop veya Docker Engine.
- `go.mod`, `go.sum` ve `./cmd/server` konumunda bir main paketi bulunan Go projesi.
- Terminal ve kullanılabilir `8080` yerel portu.
- Örnek Go ve Alpine imaj etiketlerini projenizin desteklediği sürümlerle değiştirin.

## 🛠️ Adım 1: Yerel ve Gizli Dosyaları Hariç Tutun

Kimlik bilgileri, Git geçmişi ve oluşturulmuş çıktılar build context’e girmesin diye `.dockerignore` oluşturun. Daha küçük context daha hızlı aktarılır ve gizli bir bilginin imaj katmanına kopyalanma riskini azaltır.

```text filename=".dockerignore"
.git
.env
.env.*
coverage
*.log
```

Uygulama derleme sırasında gizli olmayan bir örnek yapılandırmaya ihtiyaç duyuyorsa onu hariç tutulan kalıpların dışında bırakın.

## 🛠️ Adım 2: Çok Aşamalı Dockerfile Oluşturun

İlk aşama modülleri indirip uygulamayı derler; son aşama yalnızca çalıştırılabilir dosyayı alır. Main paketiniz başka yerdeyse `./cmd/server` yolunu değiştirin. Bu örnek, Alpine çalışma aşamasında çalışabilmesi için statik Go ikili dosyası üretir.

```text filename="Dockerfile" {5-6,9-11,13,17-18}
# syntax=docker/dockerfile:1
FROM golang:1.27-alpine AS build
WORKDIR /src

COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download

COPY . .
RUN --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=linux go build -trimpath \
      -ldflags="-s -w" -o /out/app ./cmd/server

FROM alpine:3.22 AS runtime
RUN apk add --no-cache ca-certificates \
    && addgroup -S app \
    && adduser -S -G app app
COPY --from=build --chown=app:app /out/app /usr/local/bin/app
USER app
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/app"]
```

`--mount=type=cache` dizinleri aynı builder’daki BuildKit derlemeleri arasında korunur, ancak çalışma aşamasına kopyalanmaz. `CGO_ENABLED=0` yalnızca uygulama ve bağımlılıkları cgo gerektirmiyorsa uygundur.

## ▶️ Adım 3: BuildKit ile İmajı Oluşturun

Buildx, BuildKit kullanır. `--load`, tek platformlu sonucu yerel Docker imaj deposuna aktarır; böylece `docker run` imajı bulabilir.

```bash
docker buildx build --load --tag demo-api:local .
```

Sonraki derlemede değişmemiş modül indirme ve derleme adımları önbellekten gelebilir. Kaynak değiştiğinde her önceki katman geçersiz olmak yerine yalnızca etkilenen adımlar yeniden çalışmalıdır.

## 🧪 Adım 4: Çalışma İmajını Kontrol Edin

Yapılandırılmış kullanıcıyı inceleyin ve son aşamada Go derleyicisinin bulunmadığını doğrulayın. İmaj `app` kullanıcısını göstermeli, kontrol de `Go toolchain absent` yazmalıdır.

```bash
docker image inspect --format='{{.Config.User}}' demo-api:local
docker run --rm --entrypoint /bin/sh demo-api:local \
  -c 'if command -v go >/dev/null; then exit 1; else echo "Go toolchain absent"; fi'
```

İmaj başlatılamıyorsa derleme çıktı yolunun main paketiyle eşleştiğini ve uygulamanın container içinde yalnızca loopback’te değil `0.0.0.0:8080` adresinde dinlediğini kontrol edin.

## 🛠️ Adım 5: İmajı Çalıştırıp Gözden Geçirin

Servisi başlatın ve varsa sağlık endpoint’ini çağırın. Uygulama yayınlanan porttan yanıt vermeli; çalışma imajı ise derleyici ve kaynak ağacından bağımsız kalmalıdır.

```bash
docker run --rm --name demo-api \
  --publish 127.0.0.1:8080:8080 \
  demo-api:local
```

Başka bir terminalden servisin health adresine istek gönderin. Ön plandaki container’ı `Ctrl+C` ile durdurun; inceleme için durmuş container’ı korumanız gerekiyorsa `--rm` seçeneğini kaldırın.

---

## 🏁 Sonuç

BuildKit cache mount’ları yeniden derlemeleri hızlandırırken çok aşamalı kopyalama build araçlarını çalışma imajının dışında tutar. Üretim öncesinde temel imajları digest ile sabitleyin, gönderilen imajı tarayıp attest edin, root olmayan sürecin gerçek dosya izinleriyle çalıştığını test edin ve cgo ya da runtime sertifikalarının gerekip gerekmediğini belgeleyin.
