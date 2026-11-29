---
title: 'Kubernetes Job ve CronJob ile Tek Seferlik ve Zamanlanmış İşler'
publishedDate: '2026-11-26'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-29'
summary: 'Kubernetes Job ve CronJob oluşturup doğrulayın; yeniden deneme, eşzamanlılık ve kaçırılan zamanları yönetin, tamamlanan işleri temizleyin.'
thumbnail: '/images/kubernetes-jobs-cronjobs-thumbnail.webp'
readingTime: '8 dk okuma'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'kubernetes-batch-jobs'
    name: 'Kubernetes Toplu İşler'
    color: 'purple'
---

Rapor üretme, sınırlı veri taşıma ve bakım işleri genellikle sürekli çalışan bir iş yükü değil, tamamlanınca duran bir süreç gerektirir. Kubernetes Job bu süreci izler; CronJob ise belirli bir takvime göre Job oluşturur. Bu öğreticide ikisini de kurup yeniden deneme, çakışma ve kaçırılan çalıştırmaların doğruluğu nasıl etkilediğini inceleyeceğiz.

## 🌟 Neler Oluşturacağız

Dört iş birimli ve aynı anda en fazla iki Pod çalıştıran indeksli bir Job, ardından UTC'de her dakika küçük bir görev başlatan CronJob oluşturacaksınız. İkisi de `batch/v1` kullanacak. Durumlarını inceleyecek, zamanlamayı duraklatacak ve örnek kaynakları kaldıracaksınız.

Denetleyiciler Pod'ları yönetir, ancak uygulamanın yan etkilerinin doğruluğunu garanti etmez. Yeniden deneme işi tekrarlayabilir; bu nedenle görev birden fazla kez çağrılmaya dayanıklı olmalıdır.

## 📋 Gereksinimler

- Job, CronJob, Pod ve Namespace oluşturma yetkisi olan bir Kubernetes kümesi ve `kubectl` bağlamı.
- Aşağıda kullanılan ve Kubernetes v1.27'den beri kararlı olan CronJob `.spec.timeZone` alanı için v1.27 veya üzeri bir küme.
- Herkese açık `busybox:1.37.0` imajını çekme erişimi.
- `kubectl` komutlarını çalıştırabilen ve öğretici Namespace'ini inceleyip silebilen bir kabuk.

Devam etmeden önce seçili kümeyi doğrulayın:

```bash
kubectl version
kubectl config current-context
```

Sunucu sürümü v1.27 veya üzeri olmalı; bağlam da kullanmak istediğiniz üretim dışı kümeyi göstermelidir.

## 🛠️ Adım 1: Yalıtılmış Bir Namespace Oluşturun

Temizliğin ilgisiz iş yüklerini etkilememesi için alıştırma kaynaklarını bir arada tutun:

```bash
kubectl create namespace batch-lab
kubectl get namespace batch-lab
```

Namespace durumu `Active` olmalıdır. Aşağıdaki komutlar geçerli varsayılan Namespace'e güvenmek yerine hedefi açıkça belirtir.

## 🧪 Adım 2: Sınırlandırılmış Bir Job Tanımlayın

Aşağıdaki bildirimi `indexed-job.yaml` adıyla kaydedin. İndeksli tamamlama her Pod'a sabit bir iş birimi indeksi verir. Komut bu indeksi yazdırır; örneği uyarlarken gerçek ve sınırları belirli görevinizi kullanın.

```yaml
apiVersion: batch/v1
kind: Job
metadata:
  name: report-work
  namespace: batch-lab
spec:
  completionMode: Indexed
  completions: 4
  parallelism: 2
  backoffLimit: 2
  activeDeadlineSeconds: 120
  ttlSecondsAfterFinished: 600
  template:
    spec:
      restartPolicy: Never
      containers:
        - name: worker
          image: busybox:1.37.0
          command: ['sh', '-c']
          args:
            - echo "Processing work unit ${JOB_COMPLETION_INDEX}"; sleep 5
          env:
            - name: JOB_COMPLETION_INDEX
              valueFrom:
                fieldRef:
                  fieldPath: metadata.annotations['batch.kubernetes.io/job-completion-index']
```

Job'ı oluşturup başarı koşulunu bekleyin:

```bash
kubectl apply -f indexed-job.yaml
kubectl wait -n batch-lab --for=condition=Complete job/report-work --timeout=180s
kubectl get job report-work -n batch-lab
kubectl get pods -n batch-lab -l batch.kubernetes.io/job-name=report-work
```

Job `4/4` tamamlanma göstermeli, dört Pod da `Succeeded` durumuna geçmelidir. Amaç aynı anda ikiden fazla Pod çalıştırmamaktır; zamanlayıcı kısıtları fiilî eşzamanlılığı azaltabilir. İndeksli mod, 0 ile 3 arasındaki her indeksin tamamlanmasını ister. İndeksli olmayan sıradan bir Job ise herhangi dört başarılı Pod'u eşdeğer tamamlanma olarak sayar.

## 🛠️ Adım 3: Yeniden Deneme, Zaman Sınırı ve Temizleme Davranışını Ayarlayın

Bir Pod başarısız olduğunda Job denetleyicisi yerine yenisini oluşturabilir. `backoffLimit`, yeniden denemeleri sınırlar; belirtilmezse belgelenen varsayılan değer 6'dır. `restartPolicy: Never` kullanıldığında başarısız Pod'lar bu sınıra sayılır. Bekleme aralıkları yaklaşık 10 saniyeden başlayarak üstel biçimde artar ve 10 dakikada sınırlanır. Örnek, sınırsız yeniden denemeyi önlemek için sınırı 2 yapar.

`activeDeadlineSeconds`, her Pod'un süresini değil Job'ın toplam etkin süresini sınırlar. Süre dolunca Kubernetes çalışan Pod'ları sonlandırır ve Job'ı `DeadlineExceeded` nedeniyle başarısız işaretler. Bu zaman sınırı `backoffLimit` değerine üstün gelir; dolayısıyla deneme hakkı kalsa bile süre bütçesi bitince yeniden deneme durur.

`completions` başarılı iş birimlerinin sayısıdır; `parallelism` ise denetleyicinin aynı anda çalıştırmaya uğraştığı iş birimi sayısının üst sınırıdır. Paralelliği artırmak toplu işi hızlandırabilir, ancak kaynak kullanımını ve paylaşılan sistemlere eşzamanlı erişimi de artırır. Kubernetes tam olarak bir kez çalıştırma garantisi vermez: tek tamamlanmalı bir Job bile hata yönetimi sırasında aynı programı birden fazla kez başlatabilir. Yeniden denenebilir yan etkileri en az bir kez gerçekleşebilecekmiş gibi ele alın; yazma işlemlerini idempotent tasarlayın veya iş birimi indeksi ile yapılan işin kimliği gibi kalıcı bir tekilleştirme anahtarı kullanın.

Job `Complete` ya da `Failed` durumuna geçtiğinde `ttlSecondsAfterFinished`, TTL-after-finished denetleyicisinden Job'ı ve bağlı Pod'larını belirtilen gecikme sonunda silmesini ister. Buradaki süre 600 saniyedir. Bu arada tamamlanan nesneyi `kubectl describe job report-work -n batch-lab` ile inceleyin; uzun süreli çalıştırma geçmişi olarak kullanmayın.

## ▶️ Adım 4: Aynı Tür İşi CronJob ile Zamanlayın

Bildirimi `daily-summary.yaml` olarak kaydedin. Adı yalnızca örnektir; doğrulamayı kolaylaştırmak için zamanlama her dakika çalışır. Üretimde görevin süresine ve ihtiyacına uygun bir aralık seçin.

```yaml
apiVersion: batch/v1
kind: CronJob
metadata:
  name: daily-summary
  namespace: batch-lab
spec:
  schedule: '*/1 * * * *'
  timeZone: Etc/UTC
  concurrencyPolicy: Forbid
  startingDeadlineSeconds: 120
  successfulJobsHistoryLimit: 2
  failedJobsHistoryLimit: 2
  jobTemplate:
    spec:
      backoffLimit: 1
      activeDeadlineSeconds: 60
      ttlSecondsAfterFinished: 900
      template:
        spec:
          restartPolicy: Never
          containers:
            - name: summary
              image: busybox:1.37.0
              command: ['sh', '-c']
              args:
                - echo 'Scheduled summary started'; date -u; sleep 5
```

Uygulayıp oluşturduğu Job'ları izleyin:

```bash
kubectl apply -f daily-summary.yaml
kubectl get cronjob daily-summary -n batch-lab
kubectl get jobs -n batch-lab --watch
```

CronJob, `*/1 * * * *` zamanlamasıyla görünmelidir. Sonraki UTC dakikasındaki planlı çalıştırmada sonuna zaman damgası eklenmiş bir Job oluşmalı ve `1/1` tamamlanmaya ulaşmalıdır. Başarılı çalıştırmayı gördükten sonra izlemeyi Ctrl-C ile durdurun. `kubectl get cronjob` son zamanlamayı gösterir; Job oluşmazsa son olayları görmek için `kubectl describe cronjob daily-summary -n batch-lab` çalıştırın.

CronJob Job oluşturur; Pod'larını ise bu Job yönetir. İç içe Job ayarları bir yeniden deneme, 60 saniyelik etkin süre sınırı ve 900 saniyelik TTL kullanır. CronJob geçmiş sınırları en fazla iki başarılı ve iki başarısız tamamlanmış Job tutar. Geçmiş sınırları tamamlanmış Job'ları sayıya, TTL ise tamamlanma sonrasındaki geçen süreye göre siler. Bu örnekte her dakika çalışan işlerde iki öğelik geçmiş sınırı eski Job'ları normalde TTL'den önce kaldırır; 900 saniyelik TTL bağımsız bir temizlik güvencesidir. İki ayarı birlikte seçin.

## 🧪 Adım 5: Çakışmayı, Gecikmeleri ve Kaçırılan Çalıştırmaları Yönetin

`concurrencyPolicy`, bu CronJob'ın oluşturduğu Job'lar için geçerlidir:

- `Allow` çakışmaya izin verir ve varsayılan değerdir.
- `Forbid`, önceki Job etkin durumdayken yeni çalıştırmayı atlar. Bu zamanlama kaçırılmış sayılır.
- `Replace`, etkin Job'ı sonlandırıp yenisini başlatır; yalnızca çalışan görevin yarıda kesilmesi kabul edilebiliyorsa kullanın.

Bu politikalar, aynı uygulamayı çalıştıran farklı CronJob'lar arasında eşgüdüm sağlamaz. Örnek `Forbid` kullanır; böylece uzun süren bir özet işi sonraki çalıştırmayla çakışmaz.

`.spec.timeZone`, cron ifadesine tanımlı bir saat dilimi verir. CronJob saat dilimi desteği Kubernetes v1.27'den beri kararlıdır. Alan belirtilmezse denetleyici yöneticisinin yerel saat dilimi kullanılır; bu ayar kümeden kümeye değişebilir. `schedule` içine `TZ` veya `CRON_TZ` yazmak yerine `timeZone` alanını kullanın.

`startingDeadlineSeconds: 120`, kaçırılmış bir çalıştırmanın başlatılabileceği en uzun gecikmeyi belirler. Daha eski zamanlamalar atlanır, sonraki planlı çalışmalar devam eder. Denetleyicinin sayım aralığında 100'den fazla zamanlama kaçırılırsa denetleyici bir telafi Job'ı başlatmaz ve "Too many missed start times" hatasını kaydeder. Bu durum sonraki planlı çalıştırmaları durdurmaz. `startingDeadlineSeconds` tanımlıysa denetleyici bu pencere içindeki kaçırılmış zamanlamaları sayar; tanımlı değilse son zamanlamadan itibaren sayım yapar. CronJob yaklaşık bir zamanlayıcıdır: denetleyici gecikmeleri veya hataları nedeniyle planlanan bir görev hiç çalışmayabilir ya da birden fazla çalışabilir. Görevi yinelenmeye dayanıklı tutun ve tekrarlanan yan etkilerin önemli olduğu durumlarda uygulama düzeyinde çalıştırma anahtarı kaydedin.

Çalışan Job'ı sonlandırmadan sonraki başlatmaları duraklatın:

```bash
kubectl patch cronjob daily-summary -n batch-lab \
  --type=merge -p '{"spec":{"suspend":true}}'
kubectl get cronjob daily-summary -n batch-lab \
  -o jsonpath='{.spec.suspend}{"\n"}'
```

İkinci komut `true` yazmalıdır; duraklatma sırasında yeni zamanlanmış Job oluşmamalıdır. Mevcut Job'lar çalışmaya devam eder. Zamanlamayı yeniden başlatmak için:

```bash
kubectl patch cronjob daily-summary -n batch-lab \
  --type=merge -p '{"spec":{"suspend":false}}'
```

Duraklatılmış zamanlar kaçırılmış sayılır. Başlangıç süresi sınırı olmadan devam edildiğinde Kubernetes en son kaçırılan çalıştırmayı hemen başlatabilir, ancak önceki tüm çalıştırmaları başlatmaz. Örnekteki 120 saniyelik sınırla daha eski kaçırılmış zamanlar pencerenin dışında kalır ve atlanır. Geçmiş sınırları yalnızca tamamlanmış Job'lara uygulanır; etkin bir çalıştırmayı durdurmaz.

### Resmi Belgeler

Bu birincil kaynaklar, öğreticide kullanılan denetleyici davranışlarını ve API alanlarını açıklar.

- [Kubernetes Job kaynakları](https://kubernetes.io/docs/concepts/workloads/controllers/job/)
- [Kubernetes CronJob kaynakları](https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/)
- [Job API başvurusu](https://kubernetes.io/docs/reference/kubernetes-api/batch/job-v1/)
- [CronJob API başvurusu](https://kubernetes.io/docs/reference/kubernetes-api/batch/cron-job-v1/)

## 🛠️ Adım 6: Öğretici Kaynaklarını Kaldırın

İhtiyacınız olan çıktıları inceledikten sonra ayrılmış Namespace'i silin:

```bash
kubectl delete namespace batch-lab
kubectl get namespace batch-lab
```

Silme komutu Namespace'in silinmek üzere olduğunu bildirmeli; Kubernetes kapsamdaki kaynakları kaldırdıktan sonra son sorgu `NotFound` döndürür. Namespace silme işlemi CronJob'ı durdurur ve Job ile Pod'larını da kaldırır; bu Namespace'i ilgisiz iş yükleri için kullanmayın.

---

## 🏁 Sonuç

Job sonlu bir işi tamamlanana kadar izler; CronJob ise bu Job'ları takvime göre oluşturur. Yeniden deneme sınırları, zaman aşımı, çakışma politikaları ve saklama süreleri denetleyici davranışını belirler; yinelenen çalıştırmaların yan etkilerini önlemek uygulama düzeyinde idempotent işlem tasarımına bağlıdır. Üretime geçmeden önce gerçek bağımlı sistem üzerinde yinelenen ve geciken çalıştırmaları deneyin; kaynak isteklerini, alarmları ve saklama süresini kurtarma gereksinimlerine göre belirleyin.
