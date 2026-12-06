---
title: 'Kubernetes ve Argo CD ile GitOps'
publishedDate: '2026-08-21'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-04'
summary: 'Argo CD ile Git tabanlı Kubernetes dağıtımı kurun; manuel ve otomatik sync’i karşılaştırın, prune ve self-heal davranışlarını sınayın, secret değerlerini Git dışında tutun.'
thumbnail: '/images/kubernetes-gitops-argocd-thumbnail.webp'
readingTime: '12 min read'
topics:
  - id: kubernetes
    name: Kubernetes
    color: blue
  - id: argocd
    name: Argo CD
    color: orange
  - id: gitops
    name: GitOps
    color: purple
---

Kubernetes manifestleri istenen durumu tanımlar; güvenilir bir dağıtım akışı için bu durumu incelenmiş bir kaynakla ilişkilendirmek de gerekir. Argo CD, Git deposunu izler, manifestleri kümedeki canlı durumla karşılaştırır ve farkları raporlar veya giderir. Bu öğreticide küçük bir web servisi dağıtacak, manuel ve otomatik sync akışlarını deneyecek, kurtarma sırasında kümeyi kaynak gerçek olarak kullanmamayı göreceksiniz.

## 🌟 Neler Kuracaksınız

Depoda bir uygulama dizini altında Deployment ve Service manifestleri, bu dizine işaret eden bir Argo CD `Application` kaynağı bulunacak. Otomatik sync ile başlayacak, bir değişiklik için manuel sync'e geçecek, ardından prune ve self-heal açık otomatik sync'i yeniden etkinleştireceksiniz. Örnek herkese açık bir NGINX imajı kullanır ve hiçbir kimlik bilgisi içermez.

İki durumu birbirinden ayırmak önemlidir: `Synced`, canlı kaynakların Git’ten üretilen durumla eşleştiğini; `Healthy` ise Argo CD’nin bu kaynaklardan çıkardığı sağlık durumunu belirtir. Bir uygulama sync edilmiş ama sağlıksız olabilir veya sağlıklı görünürken hâlâ Git ile eşleşmiyor olabilir. Bu durumlardan hiçbiri her kullanıcı isteğinin ya da iş işleminin başarılı olduğunu tek başına kanıtlamaz. Ayrıntılar için resmi [Argo CD health modeline](https://argo-cd.readthedocs.io/en/stable/operator-manual/health/) bakın.

## 📋 Gereksinimler

- Erişilebilir bir Kubernetes kümesi ve yapılandırılmış `kubectl` bağlamı.
- Kümede kurulu Argo CD, API erişimi ve kimlik doğrulaması yapılmış CLI oturumu (`argocd login`). Resmi [kurulum kılavuzuna](https://argo-cd.readthedocs.io/en/stable/getting_started/) bakın.
- Argo CD’nin okuyabildiği bir Git deposu. Örnek herkese açık HTTPS deposu kullanır; özel depo kimlik bilgileri uygulama dosyalarına eklenmemeli, Argo CD’de yapılandırılmalıdır.
- Hedef kümede namespace, Deployment ve Service oluşturma yetkisi.
- Küme node’larının NGINX imajını çekebilmesi için Git ve ağ erişimi.

Kaynak uygulamadan önce geçerli bağlamı doğrulayın:

```bash
kubectl config current-context
kubectl get nodes
kubectl get namespace argocd
argocd version --client
```

Bağlam hedeflediğiniz kümeyi göstermeli, node’lar `Ready` olmalı ve `argocd` namespace’i bulunmalıdır. Açıkça hedefiniz değilse production bağlamında devam etmeyin.

## 🛠️ Adım 1: Git Deposunu Hazırlayın

Her uygulamanın kaynak manifestlerini birlikte tutun. Argo CD, `Application` kaynağında belirtilen dizini üretir; depo için tek bir zorunlu yerleşim yoktur.

```text
repository-root/
├── apps/
│   └── gitops-demo/
│       ├── deployment.yaml
│       └── service.yaml
└── argocd/
    └── applications/
        └── gitops-demo-application.yaml
```

Örnekte iş yükü kaynakları ayrı bir dizinde, bootstrap `Application` manifesti ise başka bir yerde durur. Daha büyük kurulumlarda platform ekibinin yönettiği bir root application veya başka bir bootstrap süreci uygulama tanımlarını yönetebilir. `Application` kaynağını ilgisiz ortamları ya da kimlik bilgilerini yanlışlıkla kapsayan bir üst dizine yönlendirmeyin.

## 🛠️ Adım 2: İş Yükünü Tanımlayın

İki replikalı bir NGINX Deployment ve küme içi ClusterIP Service oluşturun. Readiness probe, HTTP uç noktası yanıt verene kadar Pod’u Service endpoint’lerine ekletmez; kaynak istekleri de scheduler’ın Pod’ları yerleştirmesine yardımcı olur. Kubernetes bu davranışları [Deployment](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/), [Service](https://kubernetes.io/docs/concepts/services-networking/service/) ve [probe](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/) kılavuzlarında açıklar.

Bunu `apps/gitops-demo` altındaki `deployment.yaml` dosyasına kaydedin:

```yaml filename="deployment.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: gitops-demo
  namespace: gitops-demo
  labels:
    app.kubernetes.io/name: gitops-demo
spec:
  replicas: 2
  selector:
    matchLabels:
      app.kubernetes.io/name: gitops-demo
  template:
    metadata:
      labels:
        app.kubernetes.io/name: gitops-demo
    spec:
      containers:
        - name: web
          image: nginx:1.27.5-alpine
          ports:
            - name: http
              containerPort: 80
              protocol: TCP
          resources:
            requests:
              cpu: 50m
              memory: 64Mi
            limits:
              cpu: 250m
              memory: 128Mi
          readinessProbe:
            httpGet:
              path: /
              port: http
            periodSeconds: 5
            timeoutSeconds: 2
            failureThreshold: 3
```

Aynı dizindeki `service.yaml` dosyasına da şunu kaydedin:

```yaml filename="service.yaml"
apiVersion: v1
kind: Service
metadata:
  name: gitops-demo
  namespace: gitops-demo
  labels:
    app.kubernetes.io/name: gitops-demo
spec:
  type: ClusterIP
  selector:
    app.kubernetes.io/name: gitops-demo
  ports:
    - name: http
      port: 80
      targetPort: http
      protocol: TCP
```

Service selector’ü Pod şablonundaki label’larla birebir eşleşmelidir. Production’da imaj kaynağını inceleyip imajı digest ile sabitleyin; sürüm etiketi öğreticide okumayı kolaylaştırır, ancak değişmez bir dağıtım referansı kadar güçlü değildir.

## 🛠️ Adım 3: Argo CD’yi Uygulamaya Yönlendirin

Argo CD `Application`, Kubernetes custom resource’udur. Depoyu, revision’ı, üretilecek manifestlerin yolunu ve hedef küme ile namespace’i tanımlar. Depoda gerçekten bulunan repo URL’si ve branch ile değiştirin. Argo CD’nin çalıştığı kümeye dağıtım yapıyorsanız `server` için küme içi API URL’sini kullanın. Resmi [Application specification](https://argo-cd.readthedocs.io/en/stable/user-guide/application-specification/) belgesi alanları açıklar.

Bunu `argocd/applications` altındaki `gitops-demo-application.yaml` dosyasına kaydedin:

```yaml filename="gitops-demo-application.yaml"
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: gitops-demo
  namespace: argocd
spec:
  project: default
  source:
    repoURL: https://github.com/ORG/REPOSITORY.git
    targetRevision: main
    path: apps/gitops-demo
  destination:
    server: https://kubernetes.default.svc
    namespace: gitops-demo
  syncPolicy:
    automated:
      enabled: true
      prune: true
      selfHeal: true
      allowEmpty: false
    syncOptions:
      - CreateNamespace=true
```

`CreateNamespace=true`, hedef namespace yoksa Argo CD’nin oluşturmasını sağlar. Manifest prune ve self-heal’i açarken boş uygulama güvenlik korumasını açıkça muhafaza eder. Namespace oluşturma ve diğer sync davranışları için resmi [sync options başvurusuna](https://argo-cd.readthedocs.io/en/stable/user-guide/sync-options/) bakabilirsiniz.

Önce uygulama dizinini ve `Application` manifestini commit edip push edin. Ardından bootstrap kaynağını oluşturun:

```bash
git add apps/gitops-demo argocd/applications/gitops-demo-application.yaml
git commit -m "feat: add Argo CD GitOps demo"
git push origin main
kubectl apply -f argocd/applications/gitops-demo-application.yaml
```

Repo URL’si, branch ve yol Argo CD repo server tarafından çözülebilmelidir. Depo erişimi başarısızsa `Application` koşullarını inceleyin ve repo kimlik bilgilerini onaylı secret yönetimi sürecinizle Argo CD’de yapılandırın; token veya private key’i bu depoya eklemeyin.

## ▶️ Adım 4: İlk Reconciliation’ı İnceleyin

Argo CD’nin depoyu yenileyip yeni kaynağı eşitlemesi zaman alabilir. Önce Application durumuna bakın, sonra sync ve health durumlarını bekleyin:

```bash
argocd app get gitops-demo
argocd app wait gitops-demo --sync --health --timeout 180
kubectl get deployment,service -n gitops-demo
kubectl get pods -n gitops-demo -o wide
```

Beklenen sonuç: Application `Synced` ve `Healthy` bildirir; Deployment `2/2` hazır replikaya ulaşır; Service `gitops-demo` namespace’inde bulunur. Application `OutOfSync` ise `argocd app diff gitops-demo` ile farkları inceleyin. `Degraded` görünüyorsa veya bekleme zaman aşımına uğrarsa manifestleri değiştirmeden önce `kubectl describe deployment gitops-demo -n gitops-demo` ve Pod event’lerini inceleyin.

Service’i dışarı açmadan HTTP uç noktasını sınayın. Bir terminalde port-forward başlatın, diğerinde istek gönderin:

```bash
kubectl port-forward -n gitops-demo service/gitops-demo 8080:80
```

```bash
curl --fail --silent --show-error http://127.0.0.1:8080/
```

İstek HTTP 200 ve NGINX karşılama sayfasını döndürmelidir. Kontrol tamamlanınca port-forward sürecini `Ctrl+C` ile durdurun. Production servisinde bu öğretici Service’i doğrudan dışarı açmak yerine ortama uygun Ingress veya Gateway yapılandırın.

## 🧪 Adım 5: Manuel ve Otomatik Sync’i Karşılaştırın

Başarılı bir Git değişikliği ayrı bir pipeline kimlik bilgisinin Argo CD API’sini çağırmasını gerektirmemeliyse otomatik sync kullanışlıdır. Otomatik sync açıkken CI işi manifestleri doğrulayıp push eder; dağıtımı küme içindeki Argo CD yapar. Otomatik sync, Application `OutOfSync` olduğunda çalışır; her başarısız işlem için genel amaçlı bir retry döngüsü değildir. Güncel [automated sync davranışlarını](https://argo-cd.readthedocs.io/en/stable/user-guide/auto_sync/) inceleyin.

Manuel sync akışı için `syncPolicy` içindeki `automated` bloğunu kaldırın, izlenen manifesti commit edip push edin ve canlı `Application` kaynağını güncellemek için manifesti uygulayın. Bu bootstrap kaynağı iş yükü yolunun dışındadır; dolayısıyla demo Application kendi sync politikasını reconcile etmez. Ayrı bir root Application bu manifesti yönetiyorsa onun sync edilmesi gerekir. Argo CD’nin namespace’i oluşturmasını istiyorsanız `CreateNamespace=true` seçeneğini bırakın:

```bash
git add argocd/applications/gitops-demo-application.yaml
git commit -m "chore: switch GitOps demo to manual sync"
git push origin main
kubectl apply -f argocd/applications/gitops-demo-application.yaml
```

Şimdi `apps/gitops-demo/deployment.yaml` içindeki `replicas` değerini `2`'den `3`'e çıkarıp değişikliği commit ve push edin. Uygulamadan önce farkı inceleyin:

```bash
git add apps/gitops-demo/deployment.yaml
git commit -m "feat: scale GitOps demo to three replicas"
git push origin main
argocd app diff gitops-demo --hard-refresh
```

Diff replica değişikliğini göstermeli ve fark bulunduğunda `1` çıkış kodu vermelidir. İnceledikten sonra çalıştırın:

```bash
argocd app sync gitops-demo
argocd app wait gitops-demo --sync --health --timeout 180
```

Beklenen sonuç: diff Git’te bekleyen değişiklikleri gösterir, `app sync` bunları uygular ve bekleme komutu Application’ın sync edilmiş ve sağlıklı olduğunu bildirir. Operatörün yayını onaylaması gereken yerlerde manuel sync uygundur; ancak operatörün değişecek kaynakları diff üzerinden incelemesi yine gerekir.

Otomatik sync’i yeniden denemek için izlenen manifestteki `automated` ayarlarını geri yükleyin, commit edip push edin ve canlı `Application` kaynağında otomasyonu açmak için manifesti uygulayın. `deployment.yaml` içindeki `replicas` değerini `3`'ten `4`'e çıkarıp ayrıca commit ve push edin. Argo CD kaynağı yeniledikten sonra `argocd app sync` çalıştırmadan canlı Deployment dört replikaya ulaşmalıdır:

```bash
git add argocd/applications/gitops-demo-application.yaml
git commit -m "chore: enable automated sync for GitOps demo"
git push origin main
kubectl apply -f argocd/applications/gitops-demo-application.yaml
git add apps/gitops-demo/deployment.yaml
git commit -m "feat: scale GitOps demo to four replicas"
git push origin main
argocd app get gitops-demo --hard-refresh
argocd app wait gitops-demo --sync --health --timeout 180
kubectl get deployment gitops-demo -n gitops-demo
```

`READY` sütunu `4/4` olmalıdır. Depo yenileme ve reconciliation aralıklı çalışır; `git push` sonrasındaki kısa gecikmeyi tek başına dağıtım hatası saymayın, Application koşullarını ve yapılandırılmış yenileme davranışını inceleyin.

## 🧪 Adım 6: Prune, Self-Heal ve Health’i Doğrulayın

Prune ve self-heal farklı sorunları çözer. `prune: true` ile Git’teki render edilmiş kaynaktan çıkarılan bir kaynak, otomatik sync sırasında kümeden silinebilir. `selfHeal: true` ise canlı kümede Git’ten farklı bir değişiklik olduğunda istenen duruma geri reconciliation yapılmasını sağlayabilir. Bu ayarlar Git’i otorite haline getirir; silme diff’lerini inceleyin ve izlenen branch’i değiştirebilecek kişileri sınırlandırın.

Production dışı bir kümede replica sayısını doğrudan değiştirerek self-heal’i deneyin:

```bash
kubectl scale deployment/gitops-demo -n gitops-demo --replicas=1
kubectl get deployment gitops-demo -n gitops-demo
argocd app get gitops-demo
```

Deployment kısa süreliğine bir replica gösterebilir; ardından Argo CD Git’te tanımlanan dört replica değerini geri yüklemelidir. `Synced`, Git ile karşılaştırmayı; `Healthy` ise sağlık değerlendirmesini gösterir. Pod’ları hazır olmayan bir uygulama yine de `Synced` olabilir. Prune denemesi için geçici bir branch'i izleyen ayrı bir geçici Application kullanın; bu branch'te `service.yaml` dosyasını kaldırıp push edin ve Service'in prune edildiğini doğrulayın. Yukarıdaki örnek `main` izlediğinden yalnızca başka bir branch'teki değişiklik onu etkilemez. Sonra dosyayı hemen geri yükleyin. Bu yıkıcı denemeyi paylaşılan veya production kaynaklarında yapmayın.

`allowEmpty: false`, üretilen uygulama beklenmedik biçimde hiç kaynak içermediğinde otomatik prune’a karşı koruma sağlar. Kaynakları olan bir uygulamadan tek bir kaynağın bilinçli olarak silinmesini engellemez. Stateful kaynaklarda prune açmadan önce silme davranışını ve yedekleri ayrıca değerlendirin.

## 🛠️ Adım 7: Kaynak Gerçek Üzerinden Rollback Yapın

Otomatik sync açıkken Argo CD’nin application rollback işlemi kullanılamaz. GitOps kurtarma yolu hatalı commit’i revert edip push etmek ve Argo CD’nin incelenmiş bu durumu eşitlemesini beklemektir:

```bash
BAD_COMMIT_SHA=REPLACE_WITH_BAD_COMMIT_SHA
git revert "$BAD_COMMIT_SHA"
git push origin main
argocd app wait gitops-demo --sync --health --timeout 180
```

`BAD_COMMIT_SHA` değerini hatalı istenen durumu getiren commit ile değiştirin. Beklenen sonuç: Git’te yeni bir revert commit oluşur, Argo CD bu revision’ı sync eder ve Application önceki tanımlı yapılandırmasına döner. Böylece Git ile küme yeniden eşleşir ve kurtarma denetlenebilir bir kayıt olarak kalır.

Otomatik sync kapalı bir Application için Argo CD, geçmişte tutulmuş bir kaynağa rollback yapabilir:

```bash
argocd app history gitops-demo
HISTORY_ID=REPLACE_WITH_HISTORY_ID
argocd app rollback gitops-demo "$HISTORY_ID"
```

`HISTORY_ID` değerini geçmiş çıktısındaki istenen ID ile değiştirin. Bu işlem Git branch’ini değil, dağıtılmış revision’ı değiştirir. Branch daha yeni sürümü tanımlamaya devam ediyorsa sonraki bir sync o sürümü yeniden uygulayabilir. Acil rollback sonrasında istenen kurtarma durumunun Git ile eşleşmesi için Git’i revert veya düzeltin. Kısıtlar için Argo CD’nin resmi [rollback komut belgesine](https://argo-cd.readthedocs.io/en/stable/user-guide/commands/argocd_app_rollback/) bakın.

## 🛠️ Adım 8: Secret Değerlerini Git Dışında Tutun

Plaintext kimlik bilgilerini, private key’leri, token’ları veya production `.env` dosyalarını asla commit etmeyin. Base64 kodlu `data` içeren bir Kubernetes `Secret` manifesti şifreleme değildir; dosyayı okuyabilen herkes değeri çözebilir. Kubernetes ayrıca Secret erişimini sınırlandırmayı ve uygun olduğunda at-rest şifrelemeyi yapılandırmayı önerir; [Secret güvenlik önerileri](https://kubernetes.io/docs/concepts/security/secrets-good-practices/) ayrıntıları içerir.

Argo CD, kendi değerlerini üretip yönetmesi yerine secret’ların hedef kümede oluşturulmasını güçlü biçimde önerir. External Secrets Operator, Sealed Secrets veya Secrets Store CSI Driver gibi bir sistem kullanın. Git’te dış secret adı ya da store referansı bulunabilir; ancak gerçek değer harici sağlayıcıda kalmalı ve commit edilmiş bir manifeste render edilmemelidir. Argo CD’nin [secret yönetimi rehberini](https://argo-cd.readthedocs.io/en/stable/operator-manual/secret-management/) izleyin.

Bir kimlik bilgisi yanlışlıkla commit edilirse hemen iptal edin veya yenileyin. Sonraki commit’te dosyayı silmek, geçmişteki, klonlardaki, build log’larındaki veya cache’lerdeki kopyaları kaldırmaz. Argo CD projelerini ve depo kimlik bilgilerini de dar kapsamlı tutun: yukarıdaki `default` proje demo için uygundur, çok ekipli production sınırı olarak değil.

---

## 🏁 Sonuç

Bu kurulumda Git, incelenmiş istenen durumun kaynağıdır; Argo CD ise sync durumunu, kaynak sağlığını, prune’u ve drift düzeltmesini görünür kılar. Production’a geçmeden önce `default` yerine kısıtlı bir `AppProject` kullanın, dağıtım branch’ini inceleme kontrolleriyle koruyun, imajları digest ile sabitleyin ve secret’ları hedef küme tarafındaki bir secret yöneticisinde tutun.
