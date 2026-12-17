---
title: 'Helm Hook ile Upgrade Öncesi Veritabanı Migration’ı'
publishedDate: '2026-09-12'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Kurulum veya upgrade öncesinde veritabanı migration’ı çalıştıran bir Helm Job’u oluşturun; sıralama, yeniden deneme, temizlik ve hata incelemesini rollback sınırlarını göz önünde tutarak yapılandırın.'
thumbnail: '/images/helm-hooks-pre-upgrade-database-migrations-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: 'helm'
    name: 'Helm'
    color: 'purple'
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'database'
    name: 'Veritabanı'
    color: 'cyan'
---

Yeni bir uygulama sürümü, mevcut sürümün henüz oluşturmadığı bir veritabanı şemasını bekleyebilir. Helm hook’u, release yaşam döngüsünün doğru anında bir Kubernetes Job çalıştırarak normal uygulama kaynakları değişmeden önce migration’ı tamamlayabilir. Bu rehberde Job’u bir chart’a ekleyip veritabanı değişikliğinin geri alınabilir olduğunu varsaymadan hataları inceleyeceğiz.

## 🌟 Uygulama Değişmeden Önce Şemayı Güncelleyin

Helm’in `pre-upgrade` hook’u yeni chart render edildikten sonra, release’in normal kaynakları güncellenmeden önce çalışır. Böylece migration Job’u yeni uygulama image’ını kullanarak yeni Deployment başlamadan veritabanını hazırlar. Helm, hook olarak çalışan Job’un tamamlanmasını bekler; Job başarısız olursa release işlemi de başarısız olur. Ayrıntılar için [Helm chart hook kılavuzuna](https://helm.sh/docs/topics/charts_hooks/) bakın.

:::warning
Hook bir orkestrasyon noktasıdır, veritabanı transaction yöneticisi değildir. Job yeniden denenebilir, bir süreç değişikliği commit ettikten sonra bağlantısını kaybedebilir veya operatör upgrade’i tekrar çalıştırabilir. Migration’ları kaldığı yerden güvenle devam edebilecek biçimde tasarlayın; tam olarak bir kez çalışacaklarını varsaymayın. Helm rollback’i Kubernetes kaynaklarını eski sürüme döndürebilir ancak şema değişikliğini veya veri dönüşümünü kendiliğinden geri alamaz.
:::

## 📋 Gereksinimler

- Helm CLI kurulu ve `kubectl` geçici ya da üretim dışı bir Kubernetes namespace’ine bağlı olmalı. `helm version` ve `kubectl config current-context` komutları kurulu Helm sürümünü ve seçili cluster context’ini göstermelidir.
- Uygulama image’ı ve Deployment içeren bir Helm chart.
- Uygulama image’ında paketlenmiş bir migration komutu; örneğin `./web-app migrate up`. Aşağıdaki örneği uygulamanızın gerçekten desteklediği komutla değiştirin.
- Release namespace’inde `url` anahtarıyla veritabanı bağlantı adresi içeren bir Kubernetes Secret. Migration Job’u veritabanına bağlanıp gerekli şema değişikliklerini uygulama iznine sahip olmalı.
- Helm values, Kubernetes Job ve veritabanı şeması değişiklikleri hakkında temel bilgi.

## 🛠️ Adım 1: Rollback ile Uyumlu Bir Migration Stratejisi Seçin

Hook eklemeden önce eski ve yeni uygulama sürümlerinin şema değişikliği sırasında nasıl çalışacağını belirleyin. Genişlet-sonra-daralt yaklaşımını tercih edin: önce geriye uyumlu alan veya tablolar ekleyin, hem eski hem yeni şemayla çalışabilen kodu dağıtın, gerekiyorsa veriyi taşıyın ve eski kod artık çalışmadığında eski şemayı başka bir release’te kaldırın.

Örnek chart şu dosya düzenini kullanıyor:

```text
web-app/
  Chart.yaml
  values.yaml
  templates/
    deployment.yaml
    migration-job.yaml
```

`pre-upgrade` ilk kurulumu kapsamaz. Aşağıdaki Job, boş bir ortamın şemasını da başlatabilmek için `pre-install` ve `pre-upgrade` hook’larını birlikte kullanıyor. İlk veritabanı kurulumunu başka bir süreç yapıyorsa `pre-install` değerini kaldırıp yalnızca `pre-upgrade` bırakın.

## 🛠️ Adım 2: Bağlantı Bilgilerini Kubernetes Secret’ında Tutun

Migration ayarlarını `values.yaml` dosyasına ekleyin. Image etiketi Helm’in hem uygulama hem migration Job’u için render edeceği sürümdür; parola veya tam bağlantı adresini chart values içine koymayın.

```yaml filename="values.yaml"
image:
  repository: ghcr.io/example/web-app
  tag: '1.4.0'
migration:
  enabled: true
  backoffLimit: 3
  activeDeadlineSeconds: 300
database:
  existingSecret: web-app-database
```

Secret’ı mevcut secret yönetimi sürecinizle oluşturun veya sağlayın. Secret, Helm release ile aynı namespace’te `web-app-database` adıyla bulunmalı ve `url` anahtarını içermeli. Base64 ile kodlanmış olması Kubernetes Secret’ını kendiliğinden güvenli yapmaz; erişimi RBAC ile sınırlayın ve [Kubernetes Secret rehberini](https://kubernetes.io/docs/concepts/configuration/secret/) izleyin.

## 🛠️ Adım 3: Migration Job Hook’unu Ekleyin

`templates/migration-job.yaml` dosyasını oluşturun. Sabit Job adı, yeni çalıştırma başlamadan `before-hook-creation` ilkesinin önceki Job’u silmesini sağlar. Negatif hook ağırlığı, bu Job’u daha yüksek ağırlıklı hook’lardan önce çalıştırır; ağırlıklar küçükten büyüğe sıralanır. Özellikle chart’ta başka hook’lar varsa sıralamayı açıkça belirleyin.

```gotemplate filename="migration-job.yaml"
{{- if .Values.migration.enabled }}
apiVersion: batch/v1
kind: Job
metadata:
  name: {{ printf "%s-migrate" .Release.Name | trunc 63 | trimSuffix "-" | quote }}
  labels:
    app.kubernetes.io/instance: {{ .Release.Name | quote }}
    app.kubernetes.io/component: migration
  annotations:
    "helm.sh/hook": "pre-install,pre-upgrade"
    "helm.sh/hook-weight": "-5"
    "helm.sh/hook-delete-policy": "before-hook-creation"
spec:
  backoffLimit: {{ .Values.migration.backoffLimit }}
  activeDeadlineSeconds: {{ .Values.migration.activeDeadlineSeconds }}
  template:
    metadata:
      labels:
        app.kubernetes.io/instance: {{ .Release.Name | quote }}
        app.kubernetes.io/component: migration
    spec:
      automountServiceAccountToken: false
      restartPolicy: Never
      containers:
        - name: migrate
          image: "{{ .Values.image.repository }}:{{ .Values.image.tag }}"
          imagePullPolicy: IfNotPresent
          command: ["/app/web-app"]
          args: ["migrate", "up"]
          env:
            - name: DATABASE_URL
              valueFrom:
                secretKeyRef:
                  name: {{ required "database.existingSecret is required" .Values.database.existingSecret | quote }}
                  key: url
          resources:
            requests:
              cpu: 50m
              memory: 64Mi
            limits:
              cpu: 500m
              memory: 256Mi
{{- end }}
```

Komut ve image örnektir: image’ınızda bulunan ve tüm gerekli değişiklikler tamamlandığında yalnızca `0` çıkış kodu veren bir migration aracı kullanın. `backoffLimit`, Kubernetes’in başarısız Pod’ları yapılandırılan sınıra kadar yeniden denemesine izin verir; `activeDeadlineSeconds` ise Job’un toplam çalışma süresini sınırlar. Yeniden denemeler işi tekrarlayabileceğinden migration aracı ve script’ler daha önce uygulanmış bir değişiklikle güvenle devam edebilmelidir. CPU ve bellek değerlerini şema işleminizin boyutuna göre ayarlayın.

Annotation’ların görevleri birbirinden ayrıdır:

- `pre-install,pre-upgrade`, Job’u ilk kurulumda ve upgrade öncesinde çalıştırır. İlk şema kurulumunu başka bir süreç yapıyorsa yalnızca `pre-upgrade` kullanın.
- `helm.sh/hook-weight`, Job’u diğer hook’lara göre sıralar. Daha küçük ağırlıklar önce çalışır; `-5` örnektir, evrensel bir değer değildir.
- `before-hook-creation`, yeni Job oluşturulmadan önce önceki Job’u kaldırır. Başarılı Job sonraki kurulum/upgrade bu hook’u çalıştırana kadar incelenebilir. `hook-succeeded` eklerseniz başarıdan hemen sonra silinir; `hook-failed` hata kanıtlarını kaldırır, bu yüzden logları inceleyene kadar başarısız Job’ları tutun.

Helm, hook kaynaklarını normal release kaynakları gibi yönetmez; `helm uninstall` bunları mutlaka kaldırmaz. Temizlik seçenekleri için [hook silme ilkesi dokümantasyonuna](https://helm.sh/docs/topics/charts_hooks/#hook-deletion-policies/) bakın.

## 🧪 Adım 4: Hook’u Uygulamadan Önce Render Edip Kontrol Edin

Önce chart’ı lint edin, ardından örnek bir release adıyla render edin. Render işlemi lokalde gerçekleşir; Secret’ın cluster’da olup olmadığını veya veritabanının bağlantıyı kabul edip etmediğini kontrol etmez.

```bash
helm lint --strict ./web-app
helm template blog ./web-app \
  --namespace blog \
  --set image.tag=1.4.1
```

`helm lint` chart’ın geçtiğini bildirmelidir. Render çıktısında `pre-install,pre-upgrade` annotation’ı, `-5` ağırlığı, beklenen image etiketi ve yapılandırılmış retry/süre sınırlarıyla bir `batch/v1` Job bulunmalıdır. Veritabanı parolası çıktıda yer almamalıdır. Sonuç beklediğiniz gibi değilse cluster’a bağlanmadan önce chart’ı düzeltin.

Secret’ın ve anahtarın içeriğini ekrana yazdırmadan varlığını kontrol edin:

```bash
kubectl get secret web-app-database --namespace blog \
  -o jsonpath='{.data.url}' | grep -q . \
  && printf 'Database Secret key is present\n'
```

Komut `Database Secret key is present` yazmalıdır. Secret veya anahtar eksikse sıfırdan farklı çıkış koduyla bitmelidir; hata ayıklarken bağlantı adresini çözmeyin veya loglara yapıştırmayın.

## ▶️ Adım 5: Bir Kez Kurun, Ardından Gerçek Upgrade’i Deneyin

İlk kurulum komutunu önce geçici bir namespace’te çalıştırın. `--wait` chart’ın normal kaynaklarının hazır olmasını denetler; `--timeout` hook Job’ları gibi tekil işlemler için de zaman sınırı koyar. Helm, hook Job’unun bitmesini zaten bekler; `--wait-for-jobs` chart tarafından yönetilen normal Job’ların da tamamlanmasını bekler.

```bash
helm upgrade --install blog ./web-app \
  --namespace blog \
  --create-namespace \
  --set image.tag=1.4.0 \
  --wait \
  --wait-for-jobs \
  --timeout 8m
```

İlk komut, `pre-install` migration’ı başarıyla tamamlandıktan sonra release dağıtıldığında bitmelidir. Upgrade yolunu denemek için image etiketini değiştirip şu komutu çalıştırın:

```bash
helm upgrade blog ./web-app \
  --namespace blog \
  --set image.tag=1.4.1 \
  --wait \
  --wait-for-jobs \
  --timeout 8m
```

Helm, chart’ın normal kaynaklarını güncellemeden önce migration Job’unu başlatmalıdır. Job başarılı olursa upgrade devam eder; başarısızlık veya zaman aşımı, normal upgrade adımı ilerlemeden Helm komutunu hata ile bitirir. Bekleme ve zaman aşımı seçenekleri için [`helm upgrade` başvurusuna](https://helm.sh/docs/helm/helm_upgrade/) bakın. Release’i hazır kabul etmeden önce Job’un tamamlandığını doğrulayın.

## 🧪 Adım 6: Sonucu İnceleyin, Bilinçli Yeniden Deneyin ve Temizleyin

Job label’ı migration çalıştırmasını bulmayı kolaylaştırır. Başarısız upgrade’i tekrar denemeden önce durum ve logları inceleyin:

```bash
kubectl get jobs --namespace blog \
  -l 'app.kubernetes.io/instance=blog,app.kubernetes.io/component=migration'
kubectl describe job blog-migrate --namespace blog
kubectl logs job/blog-migrate --namespace blog
helm history blog --namespace blog
```

Başarılı işlemden sonra `kubectl get jobs` çıktısında `1/1` tamamlanma görünmelidir. İşlem başarısızsa `describe` Job koşullarını ve Pod event’lerini, `logs` ise migration komutunun çıktısını gösterir. Upgrade’i tekrar çalıştırmadan önce veritabanı bağlantısını, izinleri, image komutunu ve migration durumunu kontrol edin. Sonraki hook çalışması `before-hook-creation` nedeniyle sabit isimli önceki Job’u sileceğinden tanıları önceden alın.

Başarısız bir migration’ı yeniden denemek, yalnızca veritabanının gerçek durumundan devam edebiliyorsa güvenlidir. Idempotent olmayan SQL’i telafi etmek için retry sayısını artırmayın. Migration geçmişi tabloları ve transaction’lar yardımcı olur ancak sağladıkları güvence kullanılan araca ve veritabanına bağlıdır; Helm’i tam olarak bir kez çalıştırıcıya dönüştürmez.

Uygulamayı geri almanız gerekirse önce eski sürümün değişen şemayı desteklediğini doğrulayın. `helm rollback`, Helm’in yönettiği Kubernetes kaynaklarını değiştirir ve rollback hook’larını çalıştırabilir; SQL’i geri almaz veya dönüştürülmüş veriyi kurtarmaz. Yıkıcı temizliği, rollback penceresi kapandıktan sonraki bir release’e bırakın. Hook Job’ları `helm uninstall` sonrasında da kalabilir; ortamı kaldırırken açıkça silin:

```bash
kubectl delete jobs --namespace blog \
  -l 'app.kubernetes.io/instance=blog,app.kubernetes.io/component=migration' \
  --ignore-not-found
```

Komut silme işlemini bildirmeli veya eşleşen Job bulunmadığını söylemelidir. Üretimde Helm release geçmişine ek olarak veritabanı yedeği ve denenmiş bir kurtarma prosedürü kullanın; ayrıntılar için [`helm rollback` başvurusuna](https://helm.sh/docs/helm/helm_rollback/) bakın.

---

## 🏁 Sonuç

Helm migration hook’u release için açık bir geçiş kapısı sağlar: yeni image uygulama kaynakları güncellenmeden veritabanını hazırlar, başarısız Job ise upgrade’i durdurur. Güvenilir dağıtım yine de devam ettirilebilir migration’lara, şema uyumluluğuna ve planlı temizliğe bağlıdır. Üretime geçmeden önce başarısız migration’ı ve uygulama rollback’ini geçici bir veritabanı kopyasında prova edin.
