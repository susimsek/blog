---
title: 'Docker Ağ İletişimi: Bridge, Port Eşleme ve Container DNS'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Container’ları kullanıcı tanımlı bridge ağına bağlayın, container adıyla servis çözümleyin ve yalnızca ana makineye ulaşması gereken portları yayınlayın.'
thumbnail: '/images/docker-networking-bridge-port-mapping-dns-thumbnail.webp'
topics:
  - id: 'docker'
    name: 'Docker'
    color: 'blue'
  - id: 'containerization'
    name: 'Konteynerizasyon'
    color: 'orange'
---

Container’lar her servisi ana makineye açmadan Docker ağı üzerinden haberleşebilir. Buradaki önemli ayrım, ağ içinde kullanılan container portu ile ana makineye yayınlanan port arasındadır. Bu rehberde kullanıcı tanımlı bir bridge oluşturacak, adla DNS çözümlemesini kontrol edecek ve yalnızca tek bir portu yerel makineye açacağız.

## 🌟 Ne Oluşturacaksınız?

İki container özel bir bridge ağını paylaşacak: bir PostgreSQL container’ı ve bir Nginx container’ı. Docker’ın gömülü DNS’i aynı ağdaki container’ların birbirine adla ulaşmasını sağlar; port yayınlama ise ana makine adresi ve portunu container portuna eşler. Kullanıcı tanımlı bridge ağları bu ad çözümlemesini sunar; eski varsayılan bridge aynı davranışı sağlamaz. Ayrıntılar için Docker’ın [bridge ağları belgesine](https://docs.docker.com/engine/network/drivers/bridge/) bakın.

## 📋 Gereksinimler

- Ağ oluşturma ve imaj indirme izni bulunan, çalışan Docker Desktop veya Docker Engine.
- Terminal ve `curl`.
- Kullanılabilir `5433` ve `8080` yerel portları.

## 🛠️ Adım 1: Kullanıcı Tanımlı Bridge Oluşturun

Container’lar için özel bir ağ açın. Böylece bu uygulama grubu, ilgisiz ağlardaki container’lardan ayrılır.

```bash
docker network create app-net
docker network inspect app-net
```

Container başlatılmadan önce inspect çıktısında bridge sürücüsü ve boş bir container listesi görünmelidir.

## 🛠️ Adım 2: PostgreSQL’i Ağa Bağlayın

Veritabanını bridge ağına ekleyin. Aşağıdaki isteğe bağlı ana makine eşlemesi, PostgreSQL’i yerel bir veritabanı istemcisine loopback üzerinden açar; `app-net` içindeki container’lar yine iç port `5432` üzerinden bağlanır.

```bash
docker run --detach \\
  --name app-db \\
  --network app-net \\
  --env POSTGRES_DB=app \\
  --env POSTGRES_PASSWORD=dev-only-change-me \\
  --publish 127.0.0.1:5433:5432 \\
  postgres:19-alpine
```

Bu parola yalnızca silinebilir yerel örnek içindir. Gerçek kimlik bilgilerini shell geçmişinde saklamayın veya veritabanı portunu herkese açık bir arayüze yayınlamayın.

## 🧪 Adım 3: Container DNS’ini ve Bağlantıyı Doğrulayın

Aynı ağda geçici bir PostgreSQL istemcisi çalıştırın. İstemci `app-db` adını Docker DNS üzerinden çözer ve veritabanının bağlantı kabul ettiğini kontrol eder.

Resmi imaj başlangıçta veritabanını hazırlarken birkaç saniye harcayabilir. İlk kontrol henüz yanıt olmadığını bildirirse birkaç saniye bekleyip yeniden çalıştırın.

```bash
docker run --rm --network app-net postgres:19-alpine \\
  pg_isready -h app-db -p 5432 -U postgres
```

Beklenen çıktının sonunda `accepting connections` yazmalıdır. Ana makineden isteğe bağlı eşleme `127.0.0.1:5433` adresindedir. Başka bir container’dan ise `app-db:5432` kullanın; `localhost` istemci container’ın kendisini gösterir.

## 🛠️ Adım 4: Uygulama Portunu Ana Makineye Yayınlayın

Küçük bir web container’ı başlatıp HTTP portunu loopback adresine bağlayın. Bu eşleme web servisini tüm ağ arayüzlerine açmadan ana makineden erişilebilir kılar.

```bash
docker run --detach \\
  --name app-web \\
  --network app-net \\
  --publish 127.0.0.1:8080:80 \\
  nginx:alpine
curl -I http://127.0.0.1:8080
```

İstek başarılı bir HTTP yanıtı döndürmelidir. İmaj içindeki `EXPOSE` portu belgeler; portu yayınlamaz. Ana makine ile container arasında eşlemeyi `--publish` oluşturur.

## 🛠️ Adım 5: Ağı İnceleyip Temizleyin

Bağlı iki container’ı görmek için ağı inceleyin ve işiniz bittiğinde örnek kaynakları kaldırın.

```bash
docker network inspect app-net
docker rm --force app-web app-db
docker network rm app-net
```

Ağı başka bir container hâlâ kullanıyorsa Docker kaldırma işlemini reddeder. İlgisiz iş yüklerini zorla kaldırmak yerine önce o container’ı ağdan ayırın veya kaldırın.

---

## 🏁 Sonuç

Kullanıcı tanımlı bridge, özel container iletişimi ve adla keşif sağlar; ana makineye port yayınlamak ayrı bir karardır. Üretim öncesinde yalnızca gerekli uygulama portlarını yayınlayın, veritabanlarını genel arayüzlerden uzak tutun, kimlik bilgilerini secret manager’a taşıyın ve ağları yalnızca haberleşmesi gereken servislerle sınırlandırın.
