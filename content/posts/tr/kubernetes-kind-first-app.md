---
title: "Kubernetes'e İlk Adım: Yerel Kümede İlk Uygulamanı Yayına Al"
publishedDate: '2026-11-23'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-29'
summary: 'kind ile yerel küme oluşturun; Deployment ve ClusterIP Service kullanarak NGINX dağıtın, port-forward ile test edin ve kaynakları temizleyin.'
thumbnail: '/images/kubernetes-kind-first-app-thumbnail.webp'
readingTime: '5 dk okuma'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'containerization'
    name: 'Konteynerizasyon'
    color: 'orange'
  - id: 'beginner-guide'
    name: 'Başlangıç Rehberi'
    color: 'pink'
---

Yerel bir Kubernetes kümesi, bulutta kaynak oluşturmadan iş yüklerinin ve ağ iletişiminin nasıl çalıştığını öğrenmek için elverişli bir ortamdır. Bu rehberde kind üzerinde küçük bir NGINX uygulaması çalıştıracak, uygulama Pod'larına küme içinden erişim sağlayan bir ClusterIP Service tanımlayacak ve bilgisayarından port yönlendirmeyle istek göndereceksin. İşin bittiğinde kümeyi de kaldıracaksın.

---

## 🌟 Neler Oluşturacaksın?

Deployment iki NGINX Pod'unun çalışır durumda kalmasını sağlar; Service ise bu Pod'lara trafik göndermek için sabit bir adres sunar. ClusterIP Service'e doğrudan bilgisayarından değil, küme içinden erişilir. `kubectl port-forward` test sırasında bilgisayarın ile servis arasında geçici bir bağlantı kurar.

## 📋 Gereksinimler

- Docker veya Podman gibi kind tarafından desteklenen, kurulmuş ve çalışır durumda bir konteyner çalışma zamanı.
- Terminalden çalıştırılabilen `kind` ve `kubectl` komut satırı araçları.
- HTTP kontrolü için `curl`.

kind; Docker, Podman veya nerdctl çalışma zamanını otomatik algılayabilir. Rootless Podman için ek kurulum gerekir; kind'in [rootless kılavuzuna](https://kind.sigs.k8s.io/docs/user/rootless/) bak.

## ▶️ Adım 1: Yerel Küme Oluştur

Adlandırılmış bir küme oluştur ve kontrol düzleminin hazır olması için en fazla 60 saniye bekle:

```bash
kind create cluster --name first-app --wait 60s
```

kind, `kind-first-app` adlı bir `kubectl` context'i yapılandırır. Bu context'in yeni kümeyi gösterdiğini ve düğümün hazır olduğunu doğrula:

```bash
kubectl cluster-info --context kind-first-app
kubectl get nodes --context kind-first-app
```

İlk komut kontrol düzlemi bilgilerini göstermeli, düğümün durumu da sonunda `Ready` olmalıdır. Düğüm hâlâ başlatılıyorsa biraz bekleyip `kubectl get nodes --context kind-first-app` komutunu yeniden çalıştır. Kalan komutlar geçerli context'i kullanır; bu nedenle kaynakları uygulamadan önce yeni kümeyi açıkça seç:

```bash
kubectl config use-context kind-first-app
```

Bu komut sonraki `kubectl` işlemlerinin geçerli context'ini değiştirir. Gerekirse laboratuvar sonrasında önceki context'e geri dön.

## 🛠️ Adım 2: Deployment ve Service Tanımla

Aşağıdaki içeriği `app.yaml` adıyla kaydet. Deployment seçicisi, Pod şablonundaki etiketlerle eşleşmelidir; Service de trafik göndereceği Pod'ları bulmak için aynı etiketi kullanır.

```yaml filename="app.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: hello-nginx
spec:
  replicas: 2
  selector:
    matchLabels:
      app: hello-nginx
  template:
    metadata:
      labels:
        app: hello-nginx
    spec:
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
  name: hello-nginx
spec:
  type: ClusterIP
  selector:
    app: hello-nginx
  ports:
    - name: http
      protocol: TCP
      port: 80
      targetPort: http
```

Service'in `targetPort` alanı, konteyner portunun adına başvurur. Service'teki `port`, istemcilerin Service üzerinde kullandığı porttur; bu örnekte hem Service hem de NGINX konteyneri 80 numaralı portu dinler.

## ▶️ Adım 3: Manifesti Uygula ve İş Yükünü Kontrol Et

İki kaynağı da oluştur ve Deployment dağıtımının tamamlanmasını bekle:

```bash
kubectl apply -f app.yaml
kubectl rollout status deployment/hello-nginx --timeout=120s
```

Deployment, Pod'lar ve Service durumunu incele:

```bash
kubectl get deployment hello-nginx
kubectl get pods -l app=hello-nginx
kubectl get service hello-nginx
```

Deployment iki kullanılabilir kopya göstermeli, seçilen iki Pod da `Running` durumuna geçmeli ve Service bir ClusterIP almalıdır. Pod'lar hazır olmazsa olayları ve konteyner çıktısını `kubectl describe pod <pod-name>` ve `kubectl logs <pod-name>` komutlarıyla incele.

## 🧪 Adım 4: Yerel Porta Yönlendir ve HTTP'yi Test Et

Yerel 8080 portundan Service'in 80 numaralı portuna geçici bir tünel başlat:

```bash
kubectl port-forward service/hello-nginx 8080:80
```

Bu komut çalışmaya devam ederken ikinci bir terminal aç ve NGINX karşılama sayfasını iste:

```bash
curl --fail --silent --show-error http://127.0.0.1:8080/ | grep -F 'Welcome to nginx!'
```

Komut, `Welcome to nginx!` ifadesini içeren bir satır yazdırmalıdır. Kontrol bitince port yönlendirme komutunu Ctrl+C ile durdur. Bu geçici tünel, Service'in ClusterIP türünü değiştirmez.

## 🛠️ Adım 5: Kaynakları Temizle ve Devam Et

Kümeyi koruyup yalnızca iki Kubernetes kaynağını silmek için `kubectl delete -f app.yaml` komutunu çalıştır. Bu rehber için oluşturduğun yerel kümenin tamamını kaldırmak istiyorsan port yönlendirme komutunu durdur ve şunu çalıştır:

```bash
kind delete cluster --name first-app
```

kind, `first-app` kümesinin silinmekte olduğunu bildirmelidir. Bu işlem kümeyi ve içindeki iş yüklerini yerel konteyner çalışma zamanından kaldırır.

### İleri Okuma

Bu resmi kaynaklar küme yaşam döngüsünü ve rehberde kullandığımız Kubernetes kaynaklarını ayrıntılı açıklar.

- [kind Hızlı Başlangıç](https://kind.sigs.k8s.io/docs/user/quick-start/)
- [kind ve Rootless Podman](https://kind.sigs.k8s.io/docs/user/rootless/)
- [Kubernetes İş Yükleri](https://kubernetes.io/docs/concepts/workloads/)
- [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)
- [Services](https://kubernetes.io/docs/concepts/services-networking/service/)
- [`kubectl port-forward` başvurusu](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_port-forward/)

---

## 🏁 Sonuç

İki Pod'lu bir iş yükü dağıttın, ClusterIP Service üzerinden ona trafik gönderdin ve herkese açık bir uç nokta oluşturmadan yanıtı doğruladın. Bu yaklaşımı üretime uyarlamadan önce uygulamana uygun readiness ve liveness probe'ları ekle; kaynak isteklerini ve limitlerini de ölçülen kullanıma göre belirle.
