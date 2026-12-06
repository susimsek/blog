---
title: 'cert-manager ile Kubernetes TLS Sertifika Yönetimi'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'Yerel bir kendinden imzalı sertifika oluşturun, ardından cert-manager ve ACME HTTP-01 ile bir Ingress sertifikası alıp doğrulayın.'
thumbnail: '/images/kubernetes-cert-manager-tls-thumbnail.webp'
readingTime: '10 min read'
topics:
  - id: kubernetes
    name: Kubernetes
    color: blue
  - id: security
    name: Güvenlik
    color: yellow
---

TLS sertifikalarının süresi dolar ve bunları kümede elle değiştirmek kolayca gözden kaçabilir. cert-manager, sertifika isteklerini ve yenilemelerini Kubernetes kaynakları olarak takip eder. Bu yazıda önce kendinden imzalı bir yerel test yapacak, ardından aynı Ingress'i ACME HTTP-01 kullanarak Let's Encrypt'e geçireceksiniz.

## 🌟 Ne Oluşturacaksınız?

Namespace kapsamındaki bir `Issuer`, Kubernetes Secret içinde saklanan bir test sertifikasını imzalar. Bir Ingress, bu Secret ile TLS bağlantısını sonlandırır ve HTTP trafiğini NGINX Service'e yönlendirir. Ardından issuer referansını bir staging `ClusterIssuer` ile değiştirecek, alan adı doğrulamasını kontrol edecek ve isterseniz herkese açık olarak güvenilen bir sertifika için ayrı bir production issuer kullanacaksınız. Sertifika ve Secret'ı cert-manager yönetir; sertifikayı Ingress controller sunar ve değişiklikleri yeniden yükleyebilmelidir. Controller ile örnek Service arasındaki trafik HTTP olarak kalır.

## 📋 Gereksinimler

- [cert-manager tarafından desteklenen](https://cert-manager.io/docs/installation/supported-releases/) ve bu çalışma için ayrılmış bir küme, `kubectl`, Helm 3+, `curl` ve OpenSSL. İşleme başlamadan önce `kubectl config current-context` ile bağlamı kontrol edin.
- `nginx` adlı bir `IngressClass` kullanan, Service üzerinden erişilebilir bir Ingress controller ve namespace, workload, Ingress, Issuer, Certificate ve ClusterIssuer oluşturma yetkisi. Kullanılabilir sınıfları `kubectl get ingressclass` ile görebilirsiniz. Sınıfınızın adı farklıysa aşağıdaki üç `ingressClassName` değerinin tamamını değiştirin.
- Yalnızca ACME için: Controller'ın herkese açık adresine yönlenen, kontrolünüzdeki gerçek bir DNS adı; gelen TCP 80 ve 443 erişimi; çalışan herkese açık DNS ve kümeden Let's Encrypt'e giden bağlantı. HTTP-01 doğrulaması 80 numaralı port üzerinden solver'a ulaşmalıdır; hosts dosyasındaki kayıt veya yalnızca localhost yeterli değildir. Hatalı AAAA kaydını da düzeltin veya kaldırın. Wildcard sertifikalar DNS-01 gibi farklı bir doğrulama gerektirir.
- CRD'leriyle birlikte kümeye bir kez kurulmuş cert-manager v1.21.3. Kurulu değilse ve cluster-admin yetkiniz varsa [resmî Helm kurulum kılavuzunu](https://cert-manager.io/docs/installation/helm/) ve chart imzasını doğrulama adımlarını kullanın:

```bash
helm install cert-manager oci://quay.io/jetstack/charts/cert-manager \
  --version v1.21.3 --namespace cert-manager --create-namespace \
  --set crds.enabled=true
```

Devam etmeden önce kurulumu kontrol edin:

```bash
kubectl -n cert-manager rollout status deployment/cert-manager
kubectl -n cert-manager rollout status deployment/cert-manager-webhook
kubectl -n cert-manager rollout status deployment/cert-manager-cainjector
kubectl get crd certificates.cert-manager.io
```

Deployment'lar kullanılabilir duruma gelmeli ve CRD bulunmalıdır. Paylaşılan bir kümeye ikinci bir kopya kurmayın.

## 🛠️ Adım 1: Kendinden İmzalı Yerel Örneği Oluşturun

Yeni bir çalışma dizininde aşağıdaki içeriği `demo.yaml` olarak kaydedin. Her `demo.example.com` değerini aynı DNS adıyla değiştirin. Yerel testte bu ad uydurma olabilir; ACME için kontrolünüzdeki gerçek, herkese açık bir ad **olmalıdır**. Namespace adı bu örneğe ayrılmıştır; mevcut bir namespace'i kullanmayın.

```yaml filename="demo.yaml"
apiVersion: v1
kind: Namespace
metadata:
  name: tls-demo
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: tls-demo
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
      containers:
        - name: web
          image: nginx:1.27.5-alpine
          ports:
            - containerPort: 80
---
apiVersion: v1
kind: Service
metadata:
  name: web
  namespace: tls-demo
spec:
  selector:
    app: web
  ports:
    - port: 80
      targetPort: 80
---
apiVersion: cert-manager.io/v1
kind: Issuer
metadata:
  name: local-selfsigned
  namespace: tls-demo
spec:
  selfSigned: {}
---
apiVersion: cert-manager.io/v1
kind: Certificate
metadata:
  name: web-tls
  namespace: tls-demo
spec:
  secretName: web-tls
  dnsNames:
    - demo.example.com
  privateKey:
    rotationPolicy: Always
  issuerRef:
    name: local-selfsigned
    kind: Issuer
    group: cert-manager.io
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: web
  namespace: tls-demo
spec:
  ingressClassName: nginx
  tls:
    - hosts:
        - demo.example.com
      secretName: web-tls
  rules:
    - host: demo.example.com
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: web
                port:
                  number: 80
```

```bash
kubectl apply -f demo.yaml
kubectl -n tls-demo rollout status deployment/web
kubectl -n tls-demo wait --for=condition=Ready certificate/web-tls --timeout=120s
kubectl -n tls-demo get certificate,ingress,secret
kubectl -n tls-demo get secret web-tls -o jsonpath='{.data.tls\.crt}' | openssl base64 -d -A | openssl x509 -noout -subject -issuer -dates -ext subjectAltName
```

Certificate `Ready` durumuna geçmeli, Secret oluşmalı ve gösterilen SAN içinde seçtiğiniz ad bulunmalıdır. Bu sertifika kendinden imzalıdır; **herkese açık olarak güvenilen** bir kimlik sağlamaz. Production TLS için kullanmayın veya gerçek istemcilerde doğrulamayı kapatmayın. Bkz. [self-signed issuer](https://cert-manager.io/docs/configuration/selfsigned/) ve [Certificate kaynakları](https://cert-manager.io/docs/usage/certificate/).

Yerel Ingress'i denemek için controller'ın namespace ve Service adını `kubectl get svc -A` ile bulun. Ayrı bir terminalde aşağıdaki `CONTROLLER_NAMESPACE` ve `CONTROLLER_SERVICE` değerlerini bunlarla değiştirin; Service'in HTTPS portunu yönlendirin (bu örnekte 443):

```bash
kubectl -n CONTROLLER_NAMESPACE port-forward svc/CONTROLLER_SERVICE 8443:443
```

Yönlendirme çalışırken aşağıdaki adı iki yerde de değiştirin. `--resolve`, hostname ve SNI değerini koruyarak bağlantıyı localhost'a gönderir. `-k`, sertifika doğrulamasını **yalnızca bu yerel kendinden imzalı test için** atlar:

```bash
curl -k --resolve demo.example.com:8443:127.0.0.1 https://demo.example.com:8443/
```

NGINX karşılama sayfasını görmelisiniz. Port yönlendirmesini Ctrl+C ile durdurun. Bir Ingress controller çalışmalıdır; yalnızca Ingress oluşturmak controller sağlamaz.

## 🛠️ Adım 2: Staging ACME Sertifikası İsteyin

Bu adıma ancak `demo.yaml` içindeki hostname'i gerçek DNS adınızla değiştirip dosyayı yeniden uyguladıktan sonra geçin. Herkese açık A/AAAA kayıtlarını controller'a yönlendirin ve solver'ın dışarıdan 80 numaralı portta HTTP alabileceğini doğrulayın. Güvenlik duvarlarını ve varsa load balancer'ı buna göre yapılandırın; cert-manager küme içinden de bir self-check yapar. Bkz. [HTTP-01 kılavuzu](https://cert-manager.io/docs/configuration/acme/http01/).

`staging-issuer.yaml` dosyasını kaydedin; e-posta adresini kendi iletişim adresinizle, IngressClass farklıysa `nginx` değerini kendi sınıfınızla değiştirin:

```yaml filename="staging-issuer.yaml"
apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata:
  name: tls-demo-staging
spec:
  acme:
    email: you@example.com
    server: https://acme-staging-v02.api.letsencrypt.org/directory
    privateKeySecretRef:
      name: tls-demo-staging-account
    solvers:
      - http01:
          ingress:
            ingressClassName: nginx
```

```bash
kubectl apply -f staging-issuer.yaml
kubectl wait --for=condition=Ready clusterissuer/tls-demo-staging --timeout=120s
kubectl -n tls-demo patch certificate web-tls --type=merge \
  -p '{"spec":{"issuerRef":{"name":"tls-demo-staging","kind":"ClusterIssuer","group":"cert-manager.io"}}}'
kubectl -n tls-demo get certificaterequests,orders,challenges
kubectl -n tls-demo describe certificate web-tls
```

Değişen `issuerRef` yeniden sertifika oluşturulmasını tetikler; eski sertifikanın durumunu hâlâ gösteriyor olabilecek anlık bir `Ready` kontrolüne güvenmek yerine yeni isteğin tamamlanmasını bekleyin ve sertifika issuer'ını inceleyin. Uzlaştırma sürerken `get` ve `describe` komutlarını tekrarlayın, ardından 1. adımdaki OpenSSL komutuyla Secret'ı inceleyin. Issuer kendinden imzalı sertifika değil, Let's Encrypt **staging** issuer'ı olmalıdır. Staging de gerçek ve herkese açık alan adı doğrulaması gerektirir, ancak sertifikalarına normal istemciler bilerek güvenmez. Staging kök sertifikasını genel amaçlı bir güven deposuna eklemeyin. Bkz. [Let's Encrypt staging](https://letsencrypt.org/docs/staging-environment/).

İşlem takılırsa `kubectl -n tls-demo describe order` ve `kubectl -n tls-demo describe challenge` çalıştırın; `kubectl -n tls-demo get ingress,svc,pods` çıktısını inceleyin. DNS, 80 numaralı port, ingress sınıfı, load balancer kuralları, controller logları ve challenge'ın bildirdiği nedeni kontrol edin. Challenge devam ederken geçici solver kaynakları normaldir.

## 🧪 Adım 3: Herkese Açık Güvenilen Sertifikaya Geçin

Yalnızca staging başarılı olduktan sonra `production-issuer.yaml` dosyasını gerçek iletişim e-postanız ve ingress sınıfınızla kaydedin. Bu kaynak staging'den ayrı bir ACME hesap Secret'ı oluşturur:

```yaml filename="production-issuer.yaml"
apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata:
  name: tls-demo-production
spec:
  acme:
    email: you@example.com
    server: https://acme-v02.api.letsencrypt.org/directory
    privateKeySecretRef:
      name: tls-demo-production-account
    solvers:
      - http01:
          ingress:
            ingressClassName: nginx
```

```bash
kubectl apply -f production-issuer.yaml
kubectl wait --for=condition=Ready clusterissuer/tls-demo-production --timeout=120s
kubectl -n tls-demo patch certificate web-tls --type=merge \
  -p '{"spec":{"issuerRef":{"name":"tls-demo-production","kind":"ClusterIssuer","group":"cert-manager.io"}}}'
kubectl -n tls-demo get certificaterequests,orders,challenges
kubectl -n tls-demo describe certificate web-tls
```

Yeni CertificateRequest ve Order başarılı olana ve Secret içindeki sertifikanın issuer'ı staging'den production'a değişene kadar bekleyin. Ardından küme dışındaki bir makineden gerçek hostname'inizle test edin:

```bash
curl --fail --show-error --verbose https://demo.example.com/
```

Normal güven ve hostname kontrolleri geçmeli, yanıt NGINX karşılama sayfasını içermelidir. Doğrulamanın başarısız olması hata demektir; `-k` eklemek için gerekçe değildir. Controller'ın yeni Secret'ı sunduğunu ve DNS'in doğru controller'a ulaştığını kontrol edin. Production sertifika oluşturma işlemi [hız sınırlarına](https://letsencrypt.org/docs/rate-limits/) tabidir.

## 🛠️ Adım 4: İşletim ve Temizlik

cert-manager yenilemeyi zamanlar ve Secret'ı günceller; sonraki yenilemeler için DNS ve HTTP-01 yönlendirmesini çalışır durumda tutun, son kullanma tarihi ve başarısız istekler için alarm kurun. Controller'ın Secret değişikliklerini yeniden yüklediğini doğrulayın ve istemcilere gerçekten sunulan sertifikayı izleyin. Secret erişimini RBAC ile sınırlayın, mümkünse bekleyen veriyi şifreleyin, yedekleri ve ACME hesap anahtarlarını koruyun, özel anahtarları Git'e eklemeyin. Küme kapsamlı issuer farklı namespace'lerden kullanılabileceği için uygun yetkilendirme ve sertifika verme politikaları uygulayın. Yalnızca iç ağda kullanılan adlar için herkese açık ACME beklemek yerine uygun bir özel CA kullanın ve güveni güvenli biçimde dağıtın.

İşiniz bitince yalnızca bu örneğin kaynaklarını silin. Bu işlem namespace'i ve içindeki Secret'ı kaldırır; hesap Secret'ları cert-manager'ın küme kaynakları namespace'inde, normalde `cert-manager` içinde bulunur. Bunları yalnızca adlar bu örnek için oluşturulduysa ve paylaşılmıyorsa silin. Secret veya issuer silmek daha önce verilmiş bir sertifikayı iptal etmez.

```bash
kubectl delete namespace tls-demo
kubectl delete clusterissuer tls-demo-staging tls-demo-production --ignore-not-found
kubectl -n cert-manager delete secret tls-demo-staging-account tls-demo-production-account --ignore-not-found
```

Paylaşılan cert-manager kurulumunu ve Ingress controller'ı bırakın. Küme kaynakları namespace'i farklıysa hesap Secret'larını orada bulun. Örnek DNS kayıtlarını ve load balancer kaynaklarını yalnızca bu çalışma için oluşturduysanız kaldırın.

---

## 🏁 Sonuç

Yerel test için kendinden imzalı bir sertifika kullandınız, ardından bir Ingress için ACME staging ve production sertifikası oluşturma akışını gördünüz. Herkese açık güven, gerçek alan adı doğrulamasına ve doğru sunum yapılandırmasına bağlıdır; sürekli yenileme de erişilebilir challenge yönlendirmesi ve operasyonel izleme gerektirir.
