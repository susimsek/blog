---
title: 'Kubernetes Ağ Sorunlarını Pod’dan Service’e Giderme'
publishedDate: '2026-10-24'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
summary: 'İstemci Pod’dan DNS ve Service üzerinden endpoint’lere erişimi izleyin; selector, port, readiness ve NetworkPolicy sorunlarını teşhis edin.'
thumbnail: '/images/kubernetes-network-troubleshooting-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'containerization'
    name: 'Konteynerizasyon'
    color: 'orange'
---

Bilgisayarınızdan çalışan bir istek, Pod’lar arasında başarısız olabilir. DNS, Service ve NetworkPolicy ayarlarını aynı anda değiştirmek yerine her aşamayı gerçek istemciden sınayıp sonuçları karşılaştırın.

## 🌟 Neyi İzleyeceğiz?

Yalıtılmış bir ad alanında HTTP sunucusu ve istemci çalıştırıp doğrudan Pod IP’si, Service ClusterIP’si ve DNS üzerinden yapılan istekleri karşılaştıracağız. Service selector’ını bilerek bozacak, ingress trafiğini sınırlayacak ve ikisini de geri alacağız; sonuçları EndpointSlice ve readiness bilgileriyle yorumlayacağız. Kontroller, Kubernetes’in [Service hata ayıklama](https://kubernetes.io/docs/tasks/debug/debug-application/debug-service/), [DNS](https://kubernetes.io/docs/tasks/administer-cluster/dns-debugging-resolution/) ve [NetworkPolicy](https://kubernetes.io/docs/concepts/services-networking/network-policies/) rehberlerini izler.

```mermaid
flowchart LR
  accTitle: Kubernetes ağ yolları
  accDescr: İstemci Pod, Service adresini cluster DNS üzerinden çözer ve HTTP trafiğini Service üzerinden web Pod'a gönderir; web Pod'a doğrudan da ulaşabilir.
    Client[İstemci Pod] -->|DNS sorgusu| DNS[Küme DNS'i]
    DNS -->|Service ClusterIP| Client
    Client -->|HTTP :8080| Service[Service]
    Service -->|HTTP :80| Backend[Web Pod]
    Client -->|Doğrudan HTTP :80| Backend
```

## 📋 Gereksinimler

- DNS ve çalışan bir Pod ağı bulunan, geçici kullanıma uygun bir Kubernetes kümesi ve doğru kümeye ayarlanmış `kubectl`. Örnekler `apps/v1`, `discovery.k8s.io/v1` ve `networking.k8s.io/v1` API’lerini kullanır; desteklenen bir Kubernetes sürümü ve uyumlu `kubectl` önerilir.
- Ad alanı, Deployment, Pod, Service ve NetworkPolicy oluşturma ve silme; Pod içinde komut çalıştırma ve EndpointSlice okuma izni. `kube-system` içindeki küme DNS’ini incelemek ek okuma izni gerektirebilir.
- `nginx:1.27` ve `busybox:1.36` imajlarını çekebilme erişimi. Geçici örnek HTTP ve değişebilir imaj etiketleri kullanır; gerçek iş yüklerinde onaylı, digest ile sabitlenmiş imajlar, en az yetki ve uygun yerlerde TLS kullanın.
- Policy deneyi için Kubernetes NetworkPolicy kurallarını uygulayan bir ağ eklentisi. Böyle bir eklenti yoksa API policy’yi kabul etse bile trafik serbest kalabilir.

Shell komutlarını kendi bilgisayarınızda çalıştırın; `kubectl exec ... --` sonrasındaki komutlar istemci konteynerinde çalışır. Üretim ad alanı kullanmayın. `network-lab` zaten varsa durun ve örneğin tamamında başka bir ad seçin: temizlik adımı ad alanının tümünü siler.

## 🛠️ Adım 1: İstemci ve Sunucuyu Başlatın

Ad alanını oluşturun ve aşağıdaki eksiksiz manifesti `network-lab.yaml` olarak kaydedin. Sunucu konteynerin 80 numaralı portunda dinler. ClusterIP Service 8080 portunu açar ve istekleri `http` adlı konteyner portuna yönlendirir.

```sh
kubectl create namespace network-lab
```

```yaml filename="network-lab.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: network-lab
spec:
  replicas: 1
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      automountServiceAccountToken: false
      containers:
        - name: web
          image: nginx:1.27
          ports:
            - name: http
              containerPort: 80
          readinessProbe:
            httpGet:
              path: /
              port: http
            periodSeconds: 5
---
apiVersion: v1
kind: Service
metadata:
  name: web
  namespace: network-lab
spec:
  selector:
    app: web
  ports:
    - name: http
      port: 8080
      targetPort: http
---
apiVersion: v1
kind: Pod
metadata:
  name: client
  namespace: network-lab
  labels:
    role: client
spec:
  automountServiceAccountToken: false
  containers:
    - name: client
      image: busybox:1.36
      command: ['sh', '-c', 'sleep 36000']
```

Manifesti uygulayın ve iki iş yükünün hazır olmasını bekleyin:

```sh
kubectl apply -f network-lab.yaml
kubectl -n network-lab rollout status deployment/web --timeout=120s
kubectl -n network-lab wait --for=condition=Ready pod/client --timeout=120s
kubectl -n network-lab get pods -o wide --show-labels
```

Bir hazır `web` Pod’u ve hazır bir `client` görmelisiniz. Hazır değillerse ağ sorunlarını araştırmadan önce zamanlama, imaj çekme ve probe olayları için `kubectl -n network-lab describe pod client` ve `kubectl -n network-lab describe pods -l app=web` çıktılarını inceleyin. Örnekte bilerek tek sunucu vardır; Pod silinir veya yeniden oluşturulursa IP’si değişir.

## 🧪 Adım 2: Her Aşamayı Karşılaştırın

Güncel adresleri alıp istemciden sınayın. Sunucu Pod’u yeniden oluşturulursa değişkenleri tekrar atayın. Bu örnek tek yığınlı IPv4 kümesi varsayar; IPv6 HTTP URL’lerinde adres köşeli parantez içine alınmalıdır.

```sh
POD_IP=$(kubectl -n network-lab get pod -l app=web -o jsonpath='{.items[0].status.podIP}')
SERVICE_IP=$(kubectl -n network-lab get service web -o jsonpath='{.spec.clusterIP}')
printf 'Pod IP: %s\nService IP: %s\n' "$POD_IP" "$SERVICE_IP"
kubectl -n network-lab exec client -- wget -T 3 -qO- "http://${POD_IP}:80/"
kubectl -n network-lab exec client -- wget -T 3 -qO- "http://${SERVICE_IP}:8080/"
kubectl -n network-lab exec client -- nslookup web.network-lab
kubectl -n network-lab exec client -- wget -T 3 -qO- http://web.network-lab:8080/
```

Üç HTTP isteği de NGINX karşılama sayfasını göstermelidir. DNS yanıtında Service ClusterIP’si bulunmalıdır; `nslookup` DNS sunucusunun adresini de gösterir, karşılaştırılacak yanıt bu adres değildir. `web` kısa adı istemcinin ad alanında çözülür; `web.network-lab` ise Service ad alanını da içerir. Tam ad `web.network-lab.svc.<cluster-domain>` biçimindedir. Birçok küme `cluster.local` kullanır, ancak bu son eki her kümede varsaymayın.

Yalnızca başarılı veya başarısız olmasına değil, sonuçlar arasındaki farka bakın:

| Gözlem                                       | Sonraki inceleme noktası                                                                                                     |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Pod IP’si başarısız                          | Uygulamanın dinlediği adres ve port, loglar, Pod readiness durumu, kaynak ve hedef policy’ler ile Pod’lar arası yönlendirme. |
| Pod IP’si çalışıyor ama ClusterIP çalışmıyor | Service selector’ı, EndpointSlice koşulları, `port`/`targetPort`, protokol ve kümenin Service veri düzlemi.                  |
| ClusterIP çalışıyor ama ad çözülmüyor        | DNS sorgusu, istemcinin `/etc/resolv.conf` dosyası, DNS Service ve endpoint’leri ile DNS trafik policy’leri.                 |
| HTTP hata yanıtı dönüyor                     | Ağ yolu bir HTTP sunucusuna ulaşmıştır; uygulama yönlendirmesini, Host başlığını ve sunucu loglarını inceleyin.              |

HTTP yanıtı, isteği amaçlanan sunucunun işlediğini kanıtlamaz. Benzer şekilde zaman aşımının birden fazla nedeni olabilir; bağlantının reddedilmesi genellikle hedefin bağlantıyı aktif olarak reddettiği veya dinleyen bir sürecin bağlantıyı kabul etmediği anlamına gelir. Bu belirtileri tek başlarına kesin teşhis saymak yerine kanıtla doğrulayın.

## 🧪 Adım 3: Service Seçimini ve Readiness Durumunu İnceleyin

```sh
kubectl -n network-lab describe service web
kubectl -n network-lab get pods -l app=web --show-labels
kubectl -n network-lab get endpointslices -l kubernetes.io/service-name=web
kubectl -n network-lab describe endpointslices -l kubernetes.io/service-name=web
```

Service selector’ı Pod etiketiyle eşleşmelidir. EndpointSlice, sunucu Pod’unun IP’sini ve 80 portunu, ayrıca `ready` koşulu true olan bir endpoint’i içermelidir. Bir endpoint slice içinde görünse bile hazır olmayabilir; yalnızca adresin görünmesi yeterli değildir. Normalde hazır olmayan endpoint’lere Service trafiği yönlendirilmez; `publishNotReadyAddresses` readiness davranışını değiştirir. Service portu 8080 ile sunucu portu 80’i de ayırın: `containerPort` amaçlanan portu belgeler ve burada kullanılan adı sağlar, ancak kendisi soket açmaz.

Selector uyumsuzluğu oluşturun, sonucu gözlemleyin ve ayarı geri alın:

```sh
kubectl -n network-lab patch service web --type=merge -p '{"spec":{"selector":{"app":"missing"}}}'
kubectl -n network-lab get endpointslices -l kubernetes.io/service-name=web
```

Sunucu adresi kaybolana kadar ikinci komutu tekrarlayın, ardından sınayıp selector’ı geri alın:

```sh
kubectl -n network-lab exec client -- wget -T 3 -qO- "http://${SERVICE_IP}:8080/"
kubectl -n network-lab patch service web --type=merge -p '{"spec":{"selector":{"app":"web"}}}'
```

Başarısız isteğin sıfır olmayan kodla çıkması beklenir; hata mesajı veri düzlemine göre değişir. EndpointSlice güncellemesi asenkrondur: geri alma sonrasında hazır endpoint dönene kadar kontrolü tekrarlayın. Ardından Service isteğini tekrarladığınızda karşılama sayfası dönmelidir. Selector yanlışken doğrudan Pod IP’sine istek hâlâ çalışabilir.

Gerçek bir olayda `kubectl -n network-lab logs deployment/web` ve `kubectl -n network-lab describe pod -l app=web` çıktılarını da inceleyin. Hazır endpoint olmasına rağmen Service çalışmıyorsa dinleme adresini ve hedef portu, protokolü, veri düzleminin durumunu ve node’lar arası bağlantıyı doğrulayın. Yalnızca loopback adresine bağlı bir süreç, Pod IP’sine gönderilen istekleri kabul edemez. Başarısız bir readiness probe’un tek başına Service veya DNS hatası olduğunu varsaymayın.

## 🧪 Adım 4: NetworkPolicy’yi Sınayın

Bu policy’yi `network-policy.yaml` olarak kaydedin. `app: web` etiketli Pod’ların ingress trafiğini yalıtır ve TCP 80 portuna yalnızca aynı ad alanında `role: client` etiketli Pod’lardan erişime izin verir. İstemcinin egress trafiğini seçmez veya kısıtlamaz.

```yaml filename="network-policy.yaml"
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: web-ingress
  namespace: network-lab
spec:
  podSelector:
    matchLabels:
      app: web
  policyTypes:
    - Ingress
  ingress:
    - from:
        - podSelector:
            matchLabels:
              role: client
      ports:
        - protocol: TCP
          port: 80
```

```sh
kubectl apply -f network-policy.yaml
kubectl -n network-lab exec client -- wget -T 3 -qO- http://web.network-lab:8080/
kubectl -n network-lab label pod client role=blocked --overwrite
kubectl -n network-lab exec client -- wget -T 3 -qO- http://web.network-lab:8080/
kubectl -n network-lab label pod client role=client --overwrite
```

Policy uygulanan bir kümede ve kural yayıldıktan sonra ilk istek başarılı, ikinci istek ise zaman aşımı veya başka bir hatayla başarısız olmalıdır; etiketi geri aldıktan sonra başarılı olana kadar yeniden deneyin. Yalnızca ingress seçen bu policy DNS’i kısıtlamaz. Engellenmesi gereken istek başarılıysa yayılma için bekleyin, sonra eklenti desteğini ve sunucuyu seçen tüm policy’leri kontrol edin. Policy izinleri birleşir: başka bir eşleşen ingress policy bağlantıya izin verebilir. Mevcut kaynak egress policy’leri de trafiği engelleyebilir; Pod’lar arası bağlantıda geçerli kaynak egress ve hedef ingress kurallarının ikisi de izin vermelidir. Service adres dönüşümü çevresindeki gerçek davranış ağ uygulamasına bağlı olabilir.

Gerçek bir kümede egress kısıtlarken gerektiği şekilde hem UDP hem TCP 53 üzerinden DNS’e izin verin ve node-local DNS önbelleği dâhil gerçek çözümleyici yolunu doğrulayın. Yalnızca testi geçirmek için her şeye izin veren genel bir kural eklemeyin.

## 🧪 Adım 5: DNS’i Araştırın ve Temizleyin

IP istekleri çalışıyor ama ad çözülmüyorsa istemcinin çözümleyici ayarlarını ve küme DNS Service’i ile endpoint’lerini inceleyin:

```sh
kubectl -n network-lab exec client -- cat /etc/resolv.conf
kubectl -n kube-system get service kube-dns
kubectl -n kube-system get endpointslices -l kubernetes.io/service-name=kube-dns
```

Yapılandırılmış nameserver ve arama alanları kümenizin DNS düzeniyle uyuşmalıdır; node-local DNS farklı bir nameserver adresi kullanabilir. DNS endpoint’leri eksik veya hazır değilse gerekli erişime sahip bir operatörle DNS Pod’larını ve loglarını inceleyin. Ad çözülüyor ama HTTP başarısız oluyorsa Service ve sunucu kontrolleriyle devam edin. `kubectl port-forward` bir süreci incelemek için yararlıdır, ancak farklı bir yol kullandığından Pod’dan Service’e erişimin çalıştığını kanıtlamaz.

İşiniz bittiğinde yalnızca bu örnek için oluşturduğunuz ad alanını silin. Bu işlem policy dâhil içindeki her şeyi kaldırır:

```sh
kubectl delete namespace network-lab
```

---

## 🏁 Sonuç

Aynı istek artık Pod, ClusterIP, DNS, EndpointSlice ve policy katmanlarında kontrol noktaları sunuyor. Sorun yaşayan istemcinin gerçek yolundan başlayın, çalışan adımları kaydedin ve ilk farkla araştırmayı daraltın; bu örnek dış ingress’i veya CNI’ye özgü tüm veri düzlemlerini kapsamaz.
