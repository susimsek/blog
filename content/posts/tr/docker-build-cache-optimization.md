---
title: 'Docker Build Cache ile Daha Hızlı İmaj Oluşturma'
publishedDate: '2026-12-02'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Dockerfile katmanlarını sıralayın ve BuildKit önbellek bağlamasıyla küçük bir Node.js uygulamasının yeniden derlenmesinde gereksiz indirmeleri azaltın.'
thumbnail: '/images/docker-build-cache-optimization-thumbnail.webp'
topics:
  - id: 'docker'
    name: 'Docker'
    color: 'blue'
  - id: 'containerization'
    name: 'Konteynerizasyon'
    color: 'orange'
---

Yalnızca uygulama kodu değiştiğinde bağımlılıkları her imaj derlemesinde yeniden yüklemek zaman kaybettirir. Docker derleme önbelleği, değişen kaynak katmanını yeniden oluştururken bağımlılık yükleme katmanını tekrar kullanabilir.

## 🌟 Ne Oluşturacaksınız?

Küçük bir Node.js imajı oluşturacak, önbellek kullanımını gözlemleyecek ve bağımlılıkları yeniden yüklemeden kaynak kodunu değiştireceksiniz. Ayrı bir BuildKit önbellek bağlaması, yükleme katmanı yeniden çalıştığında indirilmiş paketlerin tekrar kullanılmasına yardımcı olabilir. Docker'ın [önbellek optimizasyonu](https://docs.docker.com/build/cache/optimize/) ve [önbellek geçersizleştirme kurallarına](https://docs.docker.com/build/cache/invalidation/) bakabilirsiniz.

## 📋 Gereksinimler

- Buildx eklentisi ve çalışan daemon ile Docker Desktop veya Docker Engine; `docker version` ve `docker buildx version` ile kontrol edin.
- Kilit dosyasını oluşturmak için yerel makinede Node.js 22 ve npm 10; konteynerde `node:22.16.0-bookworm-slim` ve `is-number` sürüm `7.0.0` kullanılır.
- POSIX uyumlu bir kabuk, Docker Hub ve npm kayıt sunucusuna ağ erişimi ve imaj çekme izni. Aşağıdaki komutları yerel makinede yeni ve boş bir dizinde çalıştırın.

## 🛠️ Adım 1: Uygulamayı ve Kilit Dosyasını Oluşturun

Geçici bir dizin oluşturup içine girin:

```bash
mkdir docker-cache-demo
cd docker-cache-demo
```

`package.json` dosyasını oluşturun:

```json filename="package.json"
{
  "name": "docker-cache-demo",
  "version": "1.0.0",
  "private": true,
  "dependencies": {
    "is-number": "7.0.0"
  }
}
```

`app.js` dosyasını oluşturun:

```javascript filename="app.js"
const isNumber = require('is-number');

console.log(`42 is a number: ${isNumber('42')}`);
```

Derlemeden önce `package-lock.json` dosyasını oluşturun. Gerçek bir projede kilit dosyasını `package.json` ile birlikte saklayın; `npm ci` uyumlu bir kilit dosyası gerektirir.

```bash
npm install --package-lock-only --ignore-scripts
```

Komut başarısız olursa kayıt sunucusu erişimini ve npm yapılandırmasını kontrol edin. Manifest daha sonra değişirse derlemeden önce kilit dosyasını yeniden oluşturup inceleyin; uyumsuzluk `npm ci` komutunun başarısız olmasına neden olur.

## 🛠️ Adım 2: Derleme Bağlamını Sınırlayın

Aynı dizinde `.dockerignore` dosyasını oluşturun:

```text filename=".dockerignore"
node_modules
.git
.env
.env.*
*.log
```

Bu dosya yerel bağımlılıkları, Git geçmişini ve yaygın ortam dosyalarını derleme bağlamından çıkarır. Ancak tüm gizli bilgileri filtrelemez: kimlik bilgilerini ve diğer hassas dosyaları dizinin dışında tutun veya açıkça hariç bırakın. Gizli bilgileri `ARG` ya da `COPY` ile aktarmayın; derleme sırasında gerekiyorsa [BuildKit secret mount](https://docs.docker.com/build/building/secrets/) kullanın. Secret mount, derleme komutunun içeriği yazdırmasını veya kopyalamasını engellemez; komutları ve günlükleri de inceleyin.

## 🛠️ Adım 3: Dockerfile Katmanlarını Sıralayın

Diğer dosyaların yanında `Dockerfile` oluşturun:

```text filename="Dockerfile" {5-7}
# syntax=docker/dockerfile:1
FROM node:22.16.0-bookworm-slim
WORKDIR /app

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts
COPY app.js ./

USER node
CMD ["node", "app.js"]
```

Bağımlılık dosyaları kaynak kodundan önce kopyalandığı için `app.js` değişikliği `npm ci` katmanını geçersiz kılmaz. Manifest, kilit dosyası, temel imaj veya önceki komutlar değişirse bu katman geçersizleşebilir. `--ignore-scripts` bu bağımlılık için uygundur; yükleme betiği gerektiren uygulamalarda bayrağı kaldırmadan önce betikleri değerlendirin. Önbellek bağlaması builder'a özeldir ve son imaja dahil edilmez; boş olabilir veya temizlenebilir, bu nedenle derleme boş önbellekle de çalışmalıdır. Uygulama ve `node_modules` ise bu tek aşamalı imajda bulunur.

## ▶️ Adım 4: İmajı Oluşturun ve Çalıştırın

Düz ilerleme çıktısıyla derleyin, ardından yerel imajı çalıştırın:

```bash
docker buildx build --load --progress=plain -t docker-cache-demo:local .
docker run --rm docker-cache-demo:local
```

Konteyner şu çıktıyı verir:

```text
42 is a number: true
```

`--load` tek platformlu imajı yerel imaj deposuna aktarır. Temel imaj çekilemiyor veya npm'e ulaşılamıyorsa ağ erişimini ve kayıt sunucusu kimlik bilgilerini kontrol edin. Buildx veya daemon kullanılamıyorsa Docker'ı başlatın ve seçili builder'ı `docker buildx inspect --bootstrap` ile doğrulayın.

## 🧪 Adım 5: Önbelleğin Kullanımını Gözlemleyin

Dosyaları değiştirmeden derlemeyi tekrarlayın:

```bash
docker buildx build --load --progress=plain -t docker-cache-demo:local .
```

İlerleme çıktısında değişmeyen `COPY` ve `RUN` adımları için `CACHED` görülmelidir. Şimdi kaynak dosyaya zararsız bir değişiklik ekleyip yeniden derleyin:

```bash
printf '\nconsole.log("source changed");\n' >> app.js
docker buildx build --load --progress=plain -t docker-cache-demo:local .
docker run --rm docker-cache-demo:local
```

Bağımlılık yüklemesi `CACHED` kalmalı, sonraki kaynak kopyalama adımı yeniden çalışmalıdır. Konteyner önceki satırın ardından `source changed` yazdırır. Yeni bir builder, değişmiş temel imaj veya önbelleğin temizlenmesi önbellek kaybına yol açabilir; sabit bir hızlanma varsaymak yerine ilerleme çıktısını karşılaştırın. Bağımlılık dosyaları değiştiğinde `npm ci` yeniden çalışır, ancak aynı builder üzerindeki npm önbellek bağlaması önceden indirilmiş paketleri kullanabilir. Uzak katman önbelleği dışa aktarımı, önbellek bağlaması içeriğini otomatik olarak korumaz.

## 🛠️ Adım 6: Temizlik

`docker-cache-demo` dizinindeyken demo imajını, ardından demo dizinini silin:

```bash
docker image rm docker-cache-demo:local
cd ..
rm -r docker-cache-demo
```

Builder önbelleğe alınmış verileri tutabilir. Paylaşılan bir builder'ın önbelleğini yalnızca bu demo için temizlemeyin; diğer derlemeler de onu kullanabilir. Önbellekteki paketler ve ara katmanlar hassas bilgi içerebilir; güvenilir builder kullanın ve paylaşılan veya dışa aktarılan önbelleğe erişimi kısıtlayın. İmaj etiketleri değişebilir: üretimde incelenmiş temel imaj digest'lerini sabitleyin ve bağımlılıkları denetleyin. Önbellekten kullanılan `RUN` komutları kaynak güncellemelerini otomatik almaz; bağımlılıkları veya temel imajları güncellerken bilinçli olarak yenileyip yeniden derleyin.

---

## 🏁 Sonuç

Bağımlılık manifestlerini kaynak kodundan önce kopyalamak, yalnızca kaynak değiştiğinde `npm ci` komutunun tekrar çalışmasını önler. Önbellek bağlaması ise yükleme yeniden gerektiğinde indirmeleri azaltabilir. Önbellek kullanımını kendi builder'ınızda kontrol edin ve performansı projenizin gerçek bağımlılıklarıyla ölçün.
