---
title: 'Kubernetes İş Yüklerini Yapılandırma'
publishedDate: '2026-07-19'
category:
  id: programming
  name: Programlama
updatedDate: '2026-11-29'
summary: 'Sıradan ayarları kimlik bilgilerinden ayırın, Kubernetes kaynaklarını Namespace ile kapsamlandırın ve ortam değişkeni ile dosya güncellemelerini doğrulayın.'
thumbnail: '/images/kubernetes-configmap-secret-namespace-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'configuration'
    name: 'Yapılandırma'
    color: 'cyan'
  - id: 'security'
    name: 'Güvenlik'
    color: 'yellow'
---

Uygulamaların geliştirme ve üretim ortamlarında farklı ayarlara, kimlik bilgilerinin ise kaynak kodundan ayrı tutulmaya ihtiyacı vardır. Kubernetes; gizli olmayan yapılandırmalar için ConfigMap, hassas değerler için Secret ve kaynakları kapsamlandırmak için Namespace sunar. Bu öğreticide kaynakları oluşturup bir Pod'un bunları nasıl kullandığını ve güncellemeleri nasıl aldığını doğrulayacağız.

## 🌟 Neler Oluşturacağız

Bir `demo` Namespace oluşturacak, sıradan ayarları ConfigMap'te saklayacak ve depoya hiç konmayan geçici bir yerel dosyadan Secret üreteceksiniz. Bir Deployment, yapılandırmayı ortam değişkenlerinden ve bağlı dosyalardan okuyacak; Secret ise salt okunur bağlanacak.

## 📋 Gereksinimler

- Bu öğreticide kaynak oluşturma yetkiniz olan bir Kubernetes kümesi ve çalışan bir `kubectl` bağlamı.
- Kurulu ve kümeye erişecek şekilde yapılandırılmış `kubectl`.
- `mktemp`, `chmod` ve `read` komutlarını destekleyen bir terminal.
- Secret alıştırması için üretim dışı bir token; gerçek bir kimlik bilgisini paylaşılan veya deneme kümesinde kullanmayın.
- Kullanılmayan bir `demo` namespace'i. Zaten varsa başkasına ait kaynakları değiştirmek veya silmek yerine örneğin tamamında başka bir ad seçin.

## 🛠️ Adım 1: Namespace Oluşturun

Namespace, küme içindeki kapsamlı kaynakları gruplar. ConfigMap, Secret, Pod ve Deployment belirli bir Namespace'e aittir; bir Pod başka bir Namespace içindeki ConfigMap veya Secret'a doğrudan başvuramaz. Namespace'ler erişim politikalarını ve kotaları düzenlemeye yardımcı olur, ancak tek başlarına bir güvenlik sınırı oluşturmaz.

Ayrı bir Namespace oluşturup durumunu doğrulayın:

```bash
kubectl create namespace demo
kubectl get namespace demo
```

İkinci komutta `demo` için `Active` durumunu görmelisiniz. Sonraki komutlarda hedef Namespace'i açıkça belirtmek için `-n demo` kullanın; aksi halde `kubectl` geçerli bağlamın varsayılan Namespace'ini kullanır.

## 🛠️ Adım 2: Gizli Olmayan Ayarları ConfigMap'te Saklayın

ConfigMap, gizli olmayan anahtar-değer ayarlarını veya küçük yapılandırma dosyalarını tutar. Parola, token, özel anahtar ve diğer kimlik bilgilerini ConfigMap'e koymayın.

Aşağıdaki içeriği `config.yaml` adıyla kaydedin:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: app-settings
data:
  APP_MODE: 'development'
  LOG_LEVEL: 'info'
  app.properties: |
    feature.audit=true
    request.timeout-seconds=5
```

Kaynağı `demo` Namespace'ine uygulayıp nesnenin varlığını kontrol edin:

```bash
kubectl apply -n demo -f config.yaml
kubectl get configmap app-settings -n demo
```

Çıktıda ConfigMap'i görmelisiniz. İçindeki `data` değerleri yapılandırmadır; Secret saklamak için uygun değildir.

## 🛠️ Adım 3: Değeri Depoya Kaydetmeden Secret Oluşturun

Bu örnek, yazdıklarınızı ekrana yansıtmadan bir test token'ı okur, depodan ayrı geçici bir dizine yazar, dosyadan Secret oluşturur ve yerel kopyayı siler. Token komut geçmişine veya commit edilen bir manifest'e girmez.

Komutları Bash veya Zsh içinde çalıştırın:

```bash
secret_dir="$(mktemp -d)"
chmod 700 "$secret_dir"
printf 'Test API tokenı (giriş gizli): '
IFS= read -r -s APP_TOKEN
printf '\n'
printf '%s' "$APP_TOKEN" > "$secret_dir/api-token"
unset APP_TOKEN

kubectl create secret generic app-credentials \
  --from-file=api-token="$secret_dir/api-token" \
  --namespace=demo \
  --dry-run=client -o yaml | kubectl apply -f -

rm -f "$secret_dir/api-token"
rmdir "$secret_dir"
kubectl get secret app-credentials -n demo
```

Son komut Secret'ın adını ve türünü gösterir, değerini göstermez. Gerçek kimlik bilgilerini manifest'lere veya günlüklere yazmayın. Uygulama yalnızca ortam değişkeni kabul ediyorsa bir anahtara `secretKeyRef` ile başvurabilir; uygulama dosyadan kimlik bilgisi okuyabiliyorsa salt okunur Secret volume'ünü tercih edin ve test sırasında değeri yazdırmayın:

```yaml
env:
  - name: API_TOKEN
    valueFrom:
      secretKeyRef:
        name: app-credentials
        key: api-token
```

## 🛠️ Adım 4: ConfigMap ve Secret'ı Kullanın

Aşağıdaki Deployment, ConfigMap'i iki yaygın biçimde kullanır: `envFrom` ortam değişkenlerini ayarlar, ConfigMap volume'ü ise özellik dosyasını sunar. Secret salt okunur bağlanır; böylece değeri terminale yazdırılmaz.

İçeriği `app.yaml` adıyla kaydedin:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: config-demo
spec:
  replicas: 1
  selector:
    matchLabels:
      app: config-demo
  template:
    metadata:
      labels:
        app: config-demo
    spec:
      containers:
        - name: nginx
          image: nginx:stable
          envFrom:
            - configMapRef:
                name: app-settings
          volumeMounts:
            - name: app-config
              mountPath: /etc/app-config
              readOnly: true
            - name: app-secret
              mountPath: /var/run/app-secrets
              readOnly: true
      volumes:
        - name: app-config
          configMap:
            name: app-settings
        - name: app-secret
          secret:
            secretName: app-credentials
```

Deployment'ı uygulayıp Pod'un hazır olmasını bekleyin:

```bash
kubectl apply -n demo -f app.yaml
kubectl rollout status deployment/config-demo -n demo
kubectl get pods -n demo
```

Dağıtım tamamlanmalı ve Pod `Running`, `1/1` hazır görünmelidir. Hassas olmayan ortam değişkeni ve ConfigMap dosyasını kontrol edin; Secret dosyasının yalnızca mevcut ve boş olmadığını doğrulayın:

```bash
kubectl exec -n demo deployment/config-demo -- printenv APP_MODE
kubectl exec -n demo deployment/config-demo -- cat /etc/app-config/app.properties
kubectl exec -n demo deployment/config-demo -- sh -c 'test -s /var/run/app-secrets/api-token && echo "Secret dosyası bağlandı"'
```

Beklenen sonuçlar `development`, iki özellik satırı ve `Secret dosyası bağlandı` mesajıdır. `nginx` bu alıştırmada yalnızca üzerinde inceleme yapılabilen çalışan bir Pod sağlar; gerçek uygulamanız bu yolları veya ortam değişkenlerini kendisi okumalıdır.

## 🛠️ Adım 5: Secret'ları Koruyun ve Güncellemeleri Anlayın

:::warning
Base64 bir kodlama biçimidir, şifreleme değildir. Secret değerleri bu Secret'ı okuyabilen kişilere açılabilir ve Kubernetes varsayılan olarak etcd içindeki Secret verisini şifrelemez. En az yetki ilkesiyle RBAC üzerinden `get`, `list` ve `watch` erişimini kısıtlayın, kümede bekleme sırasındaki şifrelemeyi etkinleştirin ve üretimde harici bir Secret yöneticisini değerlendirin. Secret volume'lerini salt okunur bağlayın; kimlik bilgilerinin günlüklerde, kabuk çıktısında veya uygulama tanılamalarında görünmesini önleyin.
:::

Değerlerin çalışan uygulamaya ulaşması, kaynağın nasıl tüketildiğine göre değişir:

- Ortam değişkenleri konteyner başlarken ayarlanır. ConfigMap veya Secret'ı düzenlemek çalışan sürecin ortamını değiştirmez; yeni değerler için Pod'ları yeniden oluşturun.
- ConfigMap ve Secret volume'leri Kubernetes tarafından zaman içinde güncellenir, ancak bu eşzamanlı gerçekleşmez. Uygulamanın dosyaları yeniden okuması veya yeniden yüklemesi gerekir. `subPath` ile bağlanan volume güncelleme almaz.
- Bağlı dosyaları yeniden yükleyemeyen uygulamalarda yapılandırma veya kimlik bilgisi rotasyonundan sonra kontrollü bir yeniden başlatma gerekir.

Örneğin, ortam değişkeni olarak kullanılan bir değeri değiştirdikten sonra Deployment'ı yeniden başlatın ve dağıtımın tamamlandığını doğrulayın:

```bash
kubectl rollout restart deployment/config-demo -n demo
kubectl rollout status deployment/config-demo -n demo
```

Yeni Pod güncel ConfigMap ve Secret değerlerini alır. Uygulamanın kendi güvenli sağlık kontrolüyle yapılandırmayı yeniden yüklediğini doğrulayın; Secret içeriğini yazdırarak test etmeyin.

### Resmi Belgeler

Bu Kubernetes kaynakları nesne kapsamını, veri aktarımını ve Secret güvenlik kontrollerini açıklar:

- [ConfigMap](https://kubernetes.io/docs/concepts/configuration/configmap/)
- [Secret](https://kubernetes.io/docs/concepts/configuration/secret/)
- [Namespace](https://kubernetes.io/docs/concepts/overview/working-with-objects/namespaces/)
- [Secret için güvenlik uygulamaları](https://kubernetes.io/docs/concepts/security/secrets-good-practices/)
- [Secret verisini bekleme sırasında şifreleme](https://kubernetes.io/docs/tasks/administer-cluster/encrypt-data/)
- [RBAC yetkilendirmesi](https://kubernetes.io/docs/reference/access-authn-authz/rbac/)

İşiniz bitince yalnızca bu örnek için oluşturduğunuz namespace'i silin. Örnek Deployment, ConfigMap ve Secret da kaldırılır:

```bash
kubectl delete namespace demo
```

---

## 🏁 Sonuç

Bu kurulum, sıradan ayarları kimlik bilgilerinden ayırır, ikisini de açık bir Namespace içinde sınırlar ve aktarım biçimlerini doğrulanabilir kılar. Üretime geçmeden önce Secret erişimini en az yetkili RBAC ile kısıtlayıp bekleme sırasında şifrelemeyi veya harici bir Secret sağlayıcısını yapılandırın.
