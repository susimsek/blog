---
title: 'External Secrets Operator ve Vault ile Kubernetes Secret Yönetimi'
publishedDate: '2026-07-02'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'External Secrets Operator’ı Kubernetes kimlik doğrulaması, en az yetkili KV v2 politikası ve yenilenen bir Kubernetes Secret ile Vault’a bağlayın.'
thumbnail: '/images/kubernetes-external-secrets-operator-vault-thumbnail.webp'
readingTime: '9 dk okuma'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'security'
    name: 'Güvenlik'
    color: 'yellow'
---

Kubernetes Secret’ları kimlik bilgilerini iş yüklerine aktarmak için standart bir yol sunar; ancak harici bir gerçek kaynağı değildir ve varsayılan olarak diskte şifrelenmez. External Secrets Operator (ESO), HashiCorp Vault’tan seçilen değerleri ad alanı kapsamındaki bir Kubernetes Secret’a eşitleyebilir. Bu öğreticide Vault token’ı veya uygulama parolasını manifest içine koymadan parçaları birbirine bağlayacağız.

## 🌟 Neler Oluşturacağız?

Vault’ta KV v2 biçiminde tek bir kayıt tutacağız. Kubernetes kimlik doğrulaması kullanan bir Vault rolü, yalnızca bir ad alanındaki tek bir ServiceAccount’a yalnızca bu kaydı okuma izni verecek. ESO, `SecretStore` üzerinden bu kimliği kullanacak; bir `ExternalSecret` de Vault özelliklerini Kubernetes Secret’a aktaracak. Secret belirli aralıklarla yenilenir; ESO uygulamaya anında değişiklik göndermez.

Tasarım, [ESO Vault sağlayıcısı](https://external-secrets.io/latest/provider/hashicorp-vault/) ve [ExternalSecret API](https://external-secrets.io/latest/api/externalsecret/) belgelerini izler. Kubernetes Secret yine kümede saklanır; bu nedenle ayrıca [diskte şifrelemeyi etkinleştirin](https://kubernetes.io/docs/tasks/administer-cluster/encrypt-data/) ve [Secret güvenlik önerilerini](https://kubernetes.io/docs/concepts/security/secrets-good-practices/) uygulayın.

## 📋 Gereksinimler

- Bir Kubernetes kümesi, `kubectl` ve ad alanı ile ad alanı kapsamındaki kaynakları oluşturma izni.
- CRD’leriyle birlikte kurulmuş External Secrets Operator; kurulum için [resmî kılavuzu](https://external-secrets.io/latest/introduction/getting-started/) izleyin.
- ESO controller'ın `payments/eso-vault-reader` için `serviceaccounts/token` oluşturma yetkisi olmalı. Geniş kapsamlı token oluşturma izni kapalıysa [ESO güvenlik rehberindeki](https://external-secrets.io/latest/guides/security-best-practices/) gibi controller'a yalnızca bu ServiceAccount için yetki verin.
- `secret/` bağlama noktasında KV v2 motoru etkin ve erişilebilir bir Vault adresi.
- Bu küme için etkinleştirilmiş ve yapılandırılmış Vault Kubernetes auth yöntemi. Vault’un Kubernetes API’ye erişmesi, CA sertifikasına güvenmesi ve ServiceAccount token’larını inceleme yetkisi olan bir TokenReview kimliği bulunması gerekir. İnceleme kimlik bilgisini bu depoya değil, Vault dağıtım yapılandırmasına koyun.
- Dar kapsamlı bir politika ve auth rolü oluşturma yetkisi olan bir Vault CLI oturumu. Bu öğreticide üretim dışı deneme değerleri kullanın.
- Kullanılmayan bir `payments` ad alanı ve kullanılmayan Vault politikası `payments-read`, auth rolü `payments-reader` ve KV yolu `secret/payments/api`. Komutlar bu Vault adlarına yazar ve mevcut veri veya yapılandırmanın üzerine yazabilir.

## 🛠️ Adım 1: İş Yükü Kimliğini Oluşturun

Bu entegrasyon için ad alanı kapsamındaki bir `SecretStore` ve özel bir ServiceAccount kullanın. Vault rolü hem hesap adına hem de ad alanına bağlanacak; böylece başka bir ad alanı aynı kimliği yanlışlıkla kullanamayacak.

```sh
kubectl create namespace payments
kubectl -n payments create serviceaccount eso-vault-reader
```

Vault’un Kubernetes auth yapılandırması, token’ları kümenin TokenReview API’si üzerinden doğrulamalıdır. Vault’un TokenReview için kullandığı kimliğe `system:auth-delegator` izni gerekir; yaygın kurulumlarda bu, uygulama kimlik bilgisi değil Vault sunucusunun inceleme kimliğidir. Kümenize özel API adresi, CA ve inceleyici kurulumu için [Vault Kubernetes auth yapılandırma kılavuzunu](https://developer.hashicorp.com/vault/docs/auth/kubernetes) izleyin.

## 🛠️ Adım 2: Vault Erişimini Tek Bir Kayıtla Sınırlayın

Yalnızca bu uygulamanın KV v2 veri uç noktasını okumaya izin veren bir politika oluşturun. KV v2, istemciler Secret’a `payments/api` yoluyla erişse de politika API yolunda `/data/` kullanır.

Bu içeriği `payments-read.hcl` olarak kaydedin. İş akışınız operasyon dosyalarını depoda tutuyorsa bu dosyayı depo dışına koyun:

```hcl
path "secret/data/payments/api" {
  capabilities = ["read"]
}
```

Politikayı yazın ve ilk adımdaki ServiceAccount’a bağlı rolü oluşturun:

```sh
vault policy write payments-read payments-read.hcl
vault write auth/kubernetes/role/payments-reader \
  bound_service_account_names=eso-vault-reader \
  bound_service_account_namespaces=payments \
  audience=vault \
  policies=payments-read \
  ttl=1h
```

Bu örnekte token audience değeri `vault` olarak kullanılır. Vault rolündeki audience değerini ESO manifestinde istenecek audience ile aynı tutun ve [auth yöntemi belgelerindeki](https://developer.hashicorp.com/vault/docs/auth/kubernetes) Vault sürümü uyumluluk notlarını kontrol edin. Joker yol veya geniş kapsamlı politika eklemeyin. Örnek kayda yalnızca sahte değerler yazın:

```sh
vault kv put secret/payments/api \
  username=demo-user \
  password=replace-with-a-test-value
```

KV v2 için motorun bağlama noktası `secret`, `vault kv put` komutuna verilen Secret yolu ise `payments/api` olur. Motor başka bir noktaya bağlandıysa bağlama noktasını ve politika yolunu tutarlı biçimde değiştirin.

## 🧪 Adım 3: ESO SecretStore’u Yapılandırın

`SecretStore` ad alanı kapsamındadır; bu nedenle yalnızca `payments` içindeki `ExternalSecret` kaynakları ona başvurabilir. `serviceAccountRef`, ESO’nun Vault’a bağlanan ad ve ad alanı için token almasını sağlar.

`vault-store.yaml` adıyla kaydedin ve örnek ana bilgisayar adını Vault HTTPS adresinizle değiştirin:

```yaml
apiVersion: external-secrets.io/v1
kind: SecretStore
metadata:
  name: vault-backend
  namespace: payments
spec:
  provider:
    vault:
      server: 'https://vault.example.com:8200'
      path: secret
      version: v2
      auth:
        kubernetes:
          mountPath: kubernetes
          role: payments-reader
          serviceAccountRef:
            name: eso-vault-reader
            audiences:
              - vault
```

Uygulayıp durumunu inceleyin:

```sh
kubectl apply -f vault-store.yaml
kubectl describe secretstore vault-backend -n payments
```

Store durumu `Ready=True` olmalıdır. Vault özel bir sertifika otoritesi kullanıyorsa TLS doğrulamasını kapatmak yerine ESO belgelerinde anlatılan CA güvenini yapılandırın. Kolaylık olsun diye uzun ömürlü bir root token’a geçmeyin.

`ClusterSecretStore`, bu `SecretStore`’un aksine farklı ad alanlarından başvurulabilir. Bunu seçerseniz ServiceAccount başvurusunda ad alanı da belirtilmeli ve hangi ad alanlarının store’u kullanabileceği bilinçli biçimde sınırlandırılmalıdır. Küme kapsamlı başvuru, Vault politika yalıtımını gereksiz kılmaz; Vault rolünü ve politikasını amaçlanan güven sınırına göre dar tutun.

## 🛠️ Adım 4: Vault Alanlarını Kubernetes Secret’a Eşleyin

Bir `ExternalSecret`; store’u, hedef Secret’ı ve kaynak özelliklerini seçer. `creationPolicy: Owner`, üretilen Secret’ın yaşam döngüsünü bu `ExternalSecret` kaynağına bağlar; `deletionPolicy: Retain` ise uzaktaki kayıt silindiğinde hedef veriyi tutar. Kurtarma gereksiniminiz için bu ilkeleri bilinçli biçimde seçin.

`payments-external-secret.yaml` adıyla kaydedin:

```yaml
apiVersion: external-secrets.io/v1
kind: ExternalSecret
metadata:
  name: payments-api
  namespace: payments
spec:
  refreshPolicy: Periodic
  refreshInterval: 1m
  secretStoreRef:
    name: vault-backend
    kind: SecretStore
  target:
    name: api-credentials
    creationPolicy: Owner
    deletionPolicy: Retain
  data:
    - secretKey: username
      remoteRef:
        key: payments/api
        property: username
    - secretKey: password
      remoteRef:
        key: payments/api
        property: password
```

Uygulayın ve eşitlemeyi kontrol edin:

```sh
kubectl apply -f payments-external-secret.yaml
kubectl get externalsecret payments-api -n payments
kubectl describe externalsecret payments-api -n payments
kubectl describe secret api-credentials -n payments
```

`ExternalSecret` hazır duruma geçmeli; hedef Secret’ın veri anahtarlarında `username` ve `password` görünmelidir. `describe secret` anahtar adlarını ve boyutları gösterir, değerleri göstermez. Test sırasında kimlik bilgilerini yazdırmaktan veya günlüklere düşürmekten kaçının.

## 🧪 Adım 5: Secret Döndürmeyi Doğrulayın

Vault’taki deneme değerini değiştirin; ardından yapılandırılmış yenileme aralığının ve ESO eşitlemesinin tamamlanmasını bekleyin:

```sh
vault kv put secret/payments/api \
  username=demo-user \
  password=rotated-test-value
kubectl get externalsecret payments-api -n payments
kubectl describe externalsecret payments-api -n payments
```

Başarılı yenilemeden sonra ESO, Kubernetes Secret’ı günceller. Bu, sürecin yeni değeri kullandığını garanti etmez. Secret’ı ortam değişkeni olarak okuyan konteynerin yeniden başlatılması gerekir; Secret volume’u zaman içinde güncellenir ancak uygulama dosyayı yeniden okumalıdır. `subPath` bağlaması Secret volume güncellemelerini almaz. Denetimli bir rollout veya yerleşik bir yeniden yükleme mekanizması kullanın ve aralığı kimlik bilgisi döndürme süreciyle uyumlu seçin.

Bu sahte değeri yazdırmadan doğrulamak için eşitlemeden sonra Secret alanının kodlanmış hâlini beklenen test değeriyle karşılaştırın:

```sh
ENCODED_PASSWORD=$(kubectl get secret api-credentials -n payments -o jsonpath='{.data.password}')
test "$ENCODED_PASSWORD" = "$(printf %s 'rotated-test-value' | base64 | tr -d '\n')" && echo 'Rotation verified'
unset ENCODED_PASSWORD
```

Bu kontrolü gerçek kimlik bilgileriyle değil, yalnızca örnek değerle çalıştırın. `Rotation verified` yazmazsa eşitlemeyi bekleyin ve `ExternalSecret` koşulunu ve yenileme zamanını kontrol edin. Bu kontrol Kubernetes Secret'ını doğrular, uygulamanın yeniden yüklemesini doğrulamaz; laboratuvarda uygulama dağıtılmamıştır.

## 🧪 Adım 6: Eşitleme Hatalarını Tanılayın

İzinleri değiştirmeden önce `kubectl describe secretstore` ve `kubectl describe externalsecret` çıktılarındaki koşul mesajlarını ve ad alanı olaylarını inceleyin. Vault bağlantı hatası genellikle DNS, ağ politikası, uç nokta adresi veya TLS CA güveniyle ilgilidir. Kimlik doğrulama hatasında auth bağlama yolu, rol adı, bağlı ServiceAccount ve ad alanı, token audience ve Vault’un TokenReview yapılandırmasını kontrol edin.

Token oluşturma reddediliyorsa ESO controller'ın kapsamı daraltılmış `serviceaccounts/token` iznini kontrol edin. Kimlik doğrulama başarılı ancak okuma reddediliyorsa Vault politika yolunu KV motoruyla karşılaştırın; KV v2 için politikada `secret/data/payments/api` kullanıldığını doğrulayın. ESO eksik bir özellik bildiriyorsa `remoteRef.property` yazımını ve kaynak kaydın alan adlarını kontrol edin. Hedef eski görünüyorsa `refreshInterval` süresi henüz dolmamış olabilir; Secret’ın değişmez (`immutable`) olmadığını da doğrulayın. Bu sorunları çözmek için gerçekten gerekmiyorsa `list` veya joker erişim vermeyin.

İşiniz bittiğinde ayrılmış `payments` ad alanını yalnızca başka kaynak içermediğinden emin olarak silin. Bu işlem `ExternalSecret` ve sahip olduğu Secret'ı kaldırır, ancak Vault deneme kaydını, rolünü veya politikasını kaldırmaz. Bunların paylaşılmadığını doğruladıktan sonra Vault temizlik prosedürünüzle ayrı olarak kaldırın.

---

## 🏁 Sonuç

Bu entegrasyonda kimlik bilgisi kaynağı Vault olarak kalır; Kubernetes auth ESO’yu tek bir ServiceAccount ile sınırlar ve KV v2 alanlarını ad alanı kapsamındaki Secret’a eşitler. Üretime almadan önce Kubernetes Secret’ları için diskte şifrelemeyi etkinleştirin, Secret okuma RBAC izinlerini denetleyin ve gerçek Vault-küme politikalarınızla uygulamanın değeri nasıl yeniden yüklediğini de kapsayan uçtan uca bir döndürme testi yapın.
