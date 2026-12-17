---
title: 'Kubernetes’te Headless Service ve Pod DNS'
publishedDate: '2026-11-13'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Headless Service ve StatefulSet ile Pod’ları DNS üzerinden tek tek bulun; EndpointSlice, hazır olma durumu ve önbellek davranışını inceleyin.'
thumbnail: '/images/kubernetes-headless-service-pod-dns-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'kubernetes-networking'
    name: 'Kubernetes Ağ İletişimi'
    color: 'cyan'
---

Bazı uygulamaların her bağlantıyı ortak bir Service adresine göndermek yerine belirli bir eş düğümü bulması gerekir. Headless Service uç nokta adreslerini DNS üzerinden sunar; StatefulSet ise her kopyaya kararlı bir ad verir. Bu öğreticide ikisini kurup oluşan kayıtları küme içinden kontrol edeceğiz.

## 🌟 Bu Öğreticide Neler Oluşturacaksınız

İki kopyalı bir StatefulSet varsayılan NGINX sayfasını sunacak. Headless Service bu Pod'ları seçecek; geçici bir BusyBox Pod'u ise Service ve her Pod için DNS sorgusu yapacak. Örnekte kalıcı depolama veya eş düğümler arası protokol yoktur.

Normal bir ClusterIP Service adı sanal Service IP adresine çözülür. `clusterIP: None` ile headless Service'in sanal IP adresi olmaz: DNS bunun yerine uygun uç noktaların adreslerini döndürür. İstemci bir adres seçip doğrudan bağlanır; DNS tek başına eşit dağılım, yeniden deneme veya uygulama düzeyinde üyelik garantisi vermez.

## 📋 Gereksinimler

- Küme DNS'i çalışan bir Kubernetes kümesi ve Namespace, Service, StatefulSet ve Pod oluşturma ile EndpointSlice okuma yetkilerine sahip bir `kubectl` bağlamı.
- Kullanılmayan `dns-demo` adlı bir Namespace. Temizlik tüm Namespace'i siler; başka kaynaklar içeren bir Namespace kullanmayın.
- `nginx:1.27` ve `busybox:1.36` imajlarını çekebilen düğümler. İstemci imajında `nslookup` ve `wget` bulunur; yerel DNS araçları gerekmez.
- Örnekler IPv4 destekli bir küme ve yaygın `cluster.local` alan adını varsayar. Kümenizde farklı bir alan adı varsa tüm tam DNS adlarında `cluster.local` yerine onu kullanın. Yalnızca IPv6 kullanan kümelerde AAAA kayıtlarını ve IPv6 adreslerini inceleyin.

## 🛠️ Adım 1: Namespace ve İş Yükünü Oluşturun

Ayrılmış Namespace'i oluşturun:

```bash
kubectl create namespace dns-demo
```

Aşağıdaki dosyayı çalışma dizininizde `headless.yaml` adıyla kaydedin. Service seçicisi Pod etiketleriyle eşleşir ve StatefulSet'in `serviceName` alanı bu Service'i gösterir. HTTP readiness probe, hazır olmayan bir Pod'un varsayılan olarak yayımlanmasını engeller.

```yaml filename="headless.yaml" {6,20}
apiVersion: v1
kind: Service
metadata:
  name: peers
spec:
  clusterIP: None
  selector:
    app: dns-web
  ports:
    - name: http
      port: 80
      targetPort: http
      protocol: TCP
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: web
spec:
  serviceName: peers
  replicas: 2
  selector:
    matchLabels:
      app: dns-web
  template:
    metadata:
      labels:
        app: dns-web
    spec:
      automountServiceAccountToken: false
      containers:
        - name: nginx
          image: nginx:1.27
          ports:
            - name: http
              containerPort: 80
          readinessProbe:
            httpGet:
              path: /
              port: http
            periodSeconds: 5
```

Dosyayı uygulayın ve iki kopyanın da hazır olmasını bekleyin:

```bash
kubectl apply -n dns-demo -f headless.yaml
kubectl rollout status -n dns-demo statefulset/web --timeout=180s
kubectl get pods -n dns-demo -l app=dns-web -o wide
```

`web-0` ve `web-1` Pod'larının Ready durumunda ve ayrı Pod IP adreslerine sahip olması beklenir. İmaj çekme, zamanlama ve DNS yayılımı zaman alabilir. StatefulSet normalde kopyaları sıra numarasına göre oluşturur; `web-0` başarısızsa `web-1` gecikebilir.

## 🧪 Adım 2: Service Uç Noktalarını İnceleyin

```bash
kubectl get service -n dns-demo peers
kubectl get endpointslices -n dns-demo -l kubernetes.io/service-name=peers -o yaml
```

Service için `CLUSTER-IP` değeri `None` olur. EndpointSlice çıktısında iki Pod'un adreslerini ve `conditions.ready` değerlerini bulun. IP adresleri kümeye göre değişir; çift yığınlı kümelerde IPv4 ve IPv6 için ayrı EndpointSlice nesneleri bulunabilir. İsimlendirilmiş Service portu ayrıca `_http._tcp.peers.dns-demo.svc.cluster.local` için, her arka uç Pod'un hedef adını ve portunu içeren bir SRV kaydı oluşturur.

## 🧪 Adım 3: Pod Adlarını Çözümleyin ve Pod'lara Bağlanın

Geçici bir istemci başlatın ve hazır olmasını bekleyin:

```bash
kubectl run dns-client -n dns-demo --image=busybox:1.36 --restart=Never --command -- sleep 3600
kubectl wait -n dns-demo --for=condition=Ready pod/dns-client --timeout=180s
```

Service'i ve her kararlı Pod adını sorgulayın:

```bash
kubectl exec -n dns-demo dns-client -- nslookup peers.dns-demo.svc.cluster.local
kubectl exec -n dns-demo dns-client -- nslookup web-0.peers.dns-demo.svc.cluster.local
kubectl exec -n dns-demo dns-client -- nslookup web-1.peers.dns-demo.svc.cluster.local
kubectl exec -n dns-demo dns-client -- nslookup -type=SRV _http._tcp.peers.dns-demo.svc.cluster.local
```

Service sorgusu hazır durumdaki iki Pod'un IP adresini, her Pod sorgusu ise ilgili Pod'un IP adresini döndürmelidir. Bunları `kubectl get pods -o wide` ve EndpointSlice çıktısıyla karşılaştırın. SRV yanıtında iki Pod hedefi ve `80` portu bulunmalıdır; yanıt sırası ve gösterim DNS sunucusuna ve istemciye göre değişebilir. Çift yığınlı bir küme hem A hem AAAA yanıtları döndürebilir.

Her Pod'a adıyla bağlanın:

```bash
kubectl exec -n dns-demo dns-client -- wget -qO- http://web-0.peers.dns-demo.svc.cluster.local/
kubectl exec -n dns-demo dns-client -- wget -qO- http://web-1.peers.dns-demo.svc.cluster.local/
```

Her iki yanıtta da NGINX karşılama sayfası bulunmalıdır. İçeriğin aynı olması tek başına hangi Pod'un yanıt verdiğini kanıtlamaz; adres eşleşmesini DNS ve EndpointSlice kontrolleri gösterir. Ana bilgisayar adı biçimi `<statefulset>-<ordinal>.<service>.<namespace>.svc.<cluster-domain>` şeklindedir.

## 🧪 Adım 4: Kararlı Adları Gözlemleyin ve Hataları Giderin

Bir kopyayı silin ve StatefulSet'in onu yeniden oluşturmasını bekleyin:

```bash
kubectl delete pod -n dns-demo web-1
kubectl rollout status -n dns-demo statefulset/web --timeout=180s
kubectl get pods -n dns-demo -l app=dns-web -o wide
kubectl exec -n dns-demo dns-client -- nslookup web-1.peers.dns-demo.svc.cluster.local
```

Yeni Pod'un adı yine `web-1` olur; IP adresi değişebilir, ancak değişmesi garanti değildir. Mevcut bağlantılar kopabilir ve DNS yanıtları önbellekte kalabilir. Önceki başarısız bir sorgu da Pod hazır olduktan sonra negatif önbellekte kalabilir. DNS önbelleğinin süresi dolunca yeniden deneyin; hızlı güncelleme gerektiren uygulamalar, uygun kapsamlı yetkilerle Kubernetes API'sini izleyebilir.

Sorgu başarısızsa `kubectl describe pod -n dns-demo web-1` ile Pod'un hazır olma durumunu ve olaylarını kontrol edin; ardından Service seçicilerini, EndpointSlice nesnelerini, küme alan adını ve küme DNS'ini doğrulayın. DNS çalışıyor ama HTTP başarısızsa ağ politikalarını ve bağlantıyı inceleyin. Varsayılan olarak hazır olmayan Pod'lar DNS yanıtlarına dahil edilmez. `publishNotReadyAddresses: true`, eş düğümlerin hazır olmayan Pod'ları da bulabilmesi için uç nokta yayımını değiştirir; bu, kümelenmiş bir uygulamanın başlangıcına yardımcı olabilir ama henüz trafik sunamayan uç noktaları da görünür kılar. Yalnızca istemciler bu durumu yönetiyorsa kullanın; burada etkin değildir.

## 🛠️ Adım 5: Temizlik

İhtiyacınız olan kaynakları içermediğini doğruladıktan sonra yalnızca ayrılmış Namespace'i silin:

```bash
kubectl delete namespace dns-demo
```

Bu işlem istemciyi, Service'i, StatefulSet'i ve Pod'ları da siler. Artık gerekmiyorsa yerel `headless.yaml` dosyasını da kaldırın.

## 🌟 Güvenlik ve Kaynaklar

Bu örnek yalıtılmış bir HTTP gösterimidir; üretim dağıtımı değildir. Headless Service bir erişim kontrolü sınırı oluşturmaz; TLS, uygulama kimlik doğrulaması, en az ayrıcalıklı RBAC ve ağ eklentinizin uyguladığı uygun NetworkPolicy kuralları kullanın. Güvenilir imajları digest ile sabitleyin, kaynak sınırları ve uyumlu bir güvenlik bağlamı uygulayın ve dağıtımdan önce kümenin kabul politikalarını değerlendirin. Örnekte web Pod'ları için ServiceAccount token'ının otomatik bağlanması kapalıdır; ortamınızdaki tanılama Pod'larına da eşdeğer kontroller uygulayın.

Resmi ayrıntılar için [Service ve Pod DNS](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/), [Headless Service](https://kubernetes.io/docs/concepts/services-networking/service/#headless-services) ve [StatefulSet](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/) belgelerine bakın.

---

## 🏁 Sonuç

Headless Service hazır uç noktaların adreslerini sunarken StatefulSet kararlı Pod DNS adları sağlar. İstemcilerin yine de hazır olma durumunu, değişen IP adreslerini, önbellekteki yanıtları ve güvenli eş bağlantılarını yönetmesi gerekir.
