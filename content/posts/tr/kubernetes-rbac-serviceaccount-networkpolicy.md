---
title: 'Kubernetes İş Yüklerinde Erişim ve Ağ Güvenliği'
publishedDate: '2026-11-25'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-29'
summary: 'Ad alanı kapsamlı RBAC ile ayrı bir ServiceAccount oluşturun, gereksiz API kimlik bilgilerini bağlamayın ve DNS çıkışına izin veren bir NetworkPolicy ile trafiği sınırlayın.'
thumbnail: '/images/kubernetes-rbac-serviceaccount-networkpolicy-thumbnail.webp'
readingTime: '8 dk okuma'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'security'
    name: 'Güvenlik'
    color: 'yellow'
---

Bir Pod’un ServiceAccount’u Kubernetes API kimliğini belirler; NetworkPolicy ise seçilen Pod’ların ağ trafiğini denetler. Bu kontroller farklı ihtiyaçları karşılar: API erişimi dar kapsamlı olsa bile iş yükünün ağ sınırları ayrıca tanımlanmalıdır. Bu rehberde ikisini yalıtılmış bir ad alanında kurup izin verilen ve engellenen erişimleri doğrulayacağız.

## 🌟 Neler Oluşturacağız?

Yalnızca tek bir ad alanındaki, adı belirli bir ConfigMap’i okuyabilen `config-reader` ServiceAccount’u oluşturacağız. Kubernetes API’sini çağırmayan örnek web ve frontend Pod’ları için ayrı kimlikler kullanacağız; bu Pod’lara API kimlik bilgileri otomatik bağlanmayacak. Bir NetworkPolicy, frontend’den API’ye gelen trafiğe ve API Pod’undan DNS’e giden trafiğe izin verecek.

Örnekler, Kubernetes’in [RBAC en az yetki ilkesi](https://kubernetes.io/docs/concepts/security/rbac-good-practices/), [ServiceAccount](https://kubernetes.io/docs/concepts/security/service-accounts/) ve [NetworkPolicy](https://kubernetes.io/docs/concepts/services-networking/network-policies/) belgeleriyle uyumludur. NetworkPolicy’nin uygulanması kümenin ağ eklentisine bağlıdır; nesneyi oluşturmak tek başına trafiğin filtrelendiğini garanti etmez.

## 📋 Gereksinimler

- Çalışan bir Kubernetes kümesi ve kümeye bağlı bir `kubectl` context’i.
- Ad alanı, ad alanı kapsamlı RBAC nesneleri, Deployment, Service ve NetworkPolicy oluşturma izni. RBAC taklit kontrolleri için sınanan ServiceAccount’u taklit etme izni de gerekir.
- Kubernetes NetworkPolicy kurallarını uygulayan bir CNI/ağ eklentisi ve Pod ile ad alanı etiketlerini inceleme izni.
- Örnek `nginx` ve `busybox` imajlarını çekebilme erişimi.

Geçici iş yükü imajları trafik testlerini bağımsız kılar. Gerçek bir dağıtımda bunları onaylı ve sabitlenmiş imajlarla değiştirin.

## 🛠️ Adım 1: Ad Alanı ve Sınırlı Bir Kimlik Oluşturun

Yeni ve yalıtılmış bir ad alanı, ConfigMap ve bu ConfigMap’i gerçekten okuması gereken bir bileşen için özel bir kimlikle başlayın. Ad alanı zaten varsa durun ve örneğin tamamında farklı bir ad kullanın; temizlik adımı ad alanının tümünü siler. Role yalnızca adı belirtilen nesne üzerinde `get` izni verir; listeleme, Secret okuma veya küme genelinde yetki vermez. Örnekte joker (`*`) izinleri ya da `cluster-admin` yetkisi kullanılmaz; RoleBinding yalnızca bu ad alanındaki Role’ü yine aynı ad alanındaki ServiceAccount’a bağlar.

```sh
kubectl create namespace rbac-netpol-demo
kubectl label namespace rbac-netpol-demo purpose=security-tutorial
```

Ad alanı kapsamındaki nesneleri oluşturun:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: app-settings
  namespace: rbac-netpol-demo
data:
  LOG_LEVEL: info
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: config-reader
  namespace: rbac-netpol-demo
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: read-app-settings
  namespace: rbac-netpol-demo
rules:
  - apiGroups: ['']
    resources: ['configmaps']
    resourceNames: ['app-settings']
    verbs: ['get']
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: config-reader-settings
  namespace: rbac-netpol-demo
subjects:
  - kind: ServiceAccount
    name: config-reader
    namespace: rbac-netpol-demo
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: read-app-settings
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: web
  namespace: rbac-netpol-demo
automountServiceAccountToken: false
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: frontend
  namespace: rbac-netpol-demo
automountServiceAccountToken: false
```

YAML’ı `security-identity.yaml` adıyla kaydedip uygulayın:

```sh
kubectl apply -f security-identity.yaml
```

API’yi çağıran bir Pod, sınırlı kimliği `spec.serviceAccountName: config-reader` ile seçer; çağıranın API kimlik bilgilerine ihtiyacı olduğu için otomatik bağlama varsayılan değerinde bırakılmıştır. Örnek web ve frontend konteynerleri Kubernetes API’sini kullanmadığından ayrı ServiceAccount’lara atanır; bu hesaplarda kimlik bilgilerinin otomatik bağlanması kapalıdır ve RoleBinding bulunmaz. Genel olarak API’yi çağırmayan bir iş yüküne API kimlik bilgisi bağlamayın. Kubernetes bu seçeneği [ServiceAccount ve Pod ayarları](https://kubernetes.io/docs/tasks/configure-pod-container/configure-service-account/) üzerinden sunar; Pod üzerindeki `automountServiceAccountToken` değeri, ServiceAccount’taki değere üstün gelir.

API’yi çağıran iş yüklerinde ayrı bir ServiceAccount kullanın ve yalnızca gereken fiil ve kaynaklara izin verin. Kubernetes v1.22 ve sonrasında otomatik bağlanan kimlik bilgileri kısa ömürlü, döndürülen projected token’lardır; daha eski sürümlerde uzun ömürlü Secret tabanlı token’lar kullanılabilir. [ServiceAccount sürüm ayrıntılarını](https://kubernetes.io/docs/concepts/security/service-accounts/) inceleyin; bir entegrasyon özellikle gerektirmedikçe eski tip uzun ömürlü token oluşturmayın.

## 🧪 Adım 2: RBAC Sınırını Doğrulayın

Hem beklenen izni hem de yakındaki ret durumlarını kontrol etmek için ServiceAccount kimliğiyle `kubectl auth can-i` kullanın. Bu komutlar yetkilendirme sorgusudur; hesabın token’ıyla bir süreç başlatmayı gerektirmez.

```sh
kubectl auth can-i get configmap/app-settings \
  --as=system:serviceaccount:rbac-netpol-demo:config-reader \
  -n rbac-netpol-demo
kubectl auth can-i list configmaps \
  --as=system:serviceaccount:rbac-netpol-demo:config-reader \
  -n rbac-netpol-demo
kubectl auth can-i get secrets \
  --as=system:serviceaccount:rbac-netpol-demo:config-reader \
  -n rbac-netpol-demo
kubectl auth can-i get configmap/app-settings \
  --as=system:serviceaccount:rbac-netpol-demo:config-reader \
  -n default
```

İlk sonuç `yes`, kalan üç sonuç `no` olmalıdır. Komutlar bu yanıtları vermek yerine yetki hatası döndürürse, mevcut kullanıcı ServiceAccount’u taklit etme iznine sahip olmayabilir. Devam etmeden önce `kubectl get role,rolebinding -n rbac-netpol-demo` ile rolü ve bağlamayı inceleyin.

## ▶️ Adım 3: Örnek İş Yüklerini Başlatın

API Deployment’ı bir Service arkasında NGINX çalıştırır; küçük bir BusyBox Pod’u frontend istemcisi olur. Her ikisi de yukarıda oluşturulan, Kubernetes API’sinden bağımsız hesapları kullanır; bu nedenle Pod tanımlarına API kimlik bilgileri otomatik olarak bağlanmaz.

Bu manifesti `security-workloads.yaml` adıyla kaydedip uygulayın:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  namespace: rbac-netpol-demo
spec:
  replicas: 1
  selector:
    matchLabels:
      app: api
  template:
    metadata:
      labels:
        app: api
    spec:
      serviceAccountName: web
      containers:
        - name: nginx
          image: nginx:stable-alpine
          ports:
            - name: http
              containerPort: 80
              protocol: TCP
---
apiVersion: v1
kind: Service
metadata:
  name: api
  namespace: rbac-netpol-demo
spec:
  selector:
    app: api
  ports:
    - name: http
      port: 80
      targetPort: 80
      protocol: TCP
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: frontend
  namespace: rbac-netpol-demo
spec:
  replicas: 1
  selector:
    matchLabels:
      app: frontend
  template:
    metadata:
      labels:
        app: frontend
    spec:
      serviceAccountName: frontend
      containers:
        - name: client
          image: busybox:1.36.1
          command: ['sh', '-c', 'sleep 3600']
```

```sh
kubectl apply -f security-workloads.yaml
kubectl rollout status deployment/api -n rbac-netpol-demo
kubectl rollout status deployment/frontend -n rbac-netpol-demo
kubectl get pods -n rbac-netpol-demo --show-labels
```

İki rollout da tamamlanmalı; Pod’larda `app=api` ve `app=frontend` etiketleri görünmelidir. Politika bu etiketleri kullanır. Kendi iş yükünüzde etiketler farklıysa seçicileri canlı etiketlerle eşleşecek şekilde değiştirin.

## 🛠️ Adım 4: Yalnızca Gerekli Ağ Yollarına İzin Verin

Politikayı uygulamadan önce kümenin DNS ad alanını ve Pod etiketlerini inceleyin. Aşağıdaki örnek yaygın olan `kube-system` ad alanı ile `k8s-app=kube-dns` Pod etiketini kullanır. Dağıtımlar DNS Pod’larını farklı etiketleyebilir; eşleştiğini varsaymak yerine iki seçiciyi de kümenizde doğrulayın ve gerekirse düzenleyin.

```sh
kubectl get namespace kube-system --show-labels
kubectl get pods -n kube-system --show-labels
```

Yalnızca `app=api` Pod’larını seçen, aynı ad alanındaki `app=frontend` Pod’larından HTTP girişine ve seçilen DNS Pod’larına UDP ve TCP 53 numaralı porttan çıkışa izin veren politikayı uygulayın:

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: api-ingress-and-dns-egress
  namespace: rbac-netpol-demo
spec:
  podSelector:
    matchLabels:
      app: api
  policyTypes:
    - Ingress
    - Egress
  ingress:
    - from:
        - podSelector:
            matchLabels:
              app: frontend
      ports:
        - protocol: TCP
          port: 80
  egress:
    - to:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: kube-system
          podSelector:
            matchLabels:
              k8s-app: kube-dns
      ports:
        - protocol: UDP
          port: 53
        - protocol: TCP
          port: 53
```

Dosyayı `api-network-policy.yaml` adıyla kaydedip uygulayın ve inceleyin:

```sh
kubectl apply -f api-network-policy.yaml
kubectl describe networkpolicy api-ingress-and-dns-egress -n rbac-netpol-demo
```

DNS eşindeki iki seçici birlikte değerlendirilir: trafik, seçilen ad alanında seçilen etikete sahip Pod’lara gitmelidir. `namespaceSelector` içermeyen frontend `podSelector` da yalnızca politikanın kendi ad alanında eşleşir. Birden fazla politikanın giriş ve çıkış izinleri toplanır; etkin kuralları değerlendirirken bu Pod’ları seçen tüm politikaları inceleyin.

## 🧪 Adım 5: Trafiği Sınayın ve Örneği Temizleyin

Önce izin verilen HTTP yolunu ve seçilen API Pod’undan DNS sorgusunu deneyin:

```sh
kubectl exec -n rbac-netpol-demo deployment/frontend -- \
  wget -qO- -T 3 http://api/
kubectl exec -n rbac-netpol-demo deployment/api -- \
  nslookup kubernetes.default.svc.cluster.local
```

HTTP isteği NGINX karşılama sayfasını, DNS sorgusu ise küme içi bir DNS yanıtını döndürmelidir. Şimdi giriş kuralının seçmediği bir istemci başlatın:

```sh
kubectl run untrusted \
  --namespace rbac-netpol-demo \
  --image=busybox:1.36.1 \
  --restart=Never \
  --labels=app=untrusted \
  --command -- sleep 3600
kubectl wait --for=condition=Ready pod/untrusted -n rbac-netpol-demo --timeout=90s
kubectl exec -n rbac-netpol-demo untrusted -- wget -qO- -T 3 http://api/
```

Son isteğin hata vermesi veya zaman aşımına uğraması beklenir. Başarılı olursa CNI eklentisinin NetworkPolicy uyguladığını, politikanın API Pod’unu seçtiğini ve frontend ile DNS seçicilerinin canlı etiketlerle eşleştiğini kontrol edin. Kuralı uygulayan bir ağ eklentisi olmadan NetworkPolicy nesnesi trafiği filtrelemez.

Test istemcisini silin, ardından bu rehberde oluşturulan tüm kaynakları kaldırmak için ad alanını silin:

```sh
kubectl delete pod untrusted -n rbac-netpol-demo --ignore-not-found
kubectl delete namespace rbac-netpol-demo
```

---

## 🏁 Sonuç

Bu kurulum, API yetkilendirmesini ad alanıyla sınırlar; ConfigMap okuması gereken kimliği API kimlik bilgisine ihtiyaç duymayan iş yüklerinden ayırır ve API Pod’unun ağ yollarını frontend HTTP trafiği ile DNS’e indirger. Üretime taşımadan önce etkin RBAC izinlerini ve canlı etiketleri doğrulayın, CNI ile NetworkPolicy uygulamasını sınayın ve örnek imajları onaylı, değişmez imaj referanslarıyla değiştirin.
