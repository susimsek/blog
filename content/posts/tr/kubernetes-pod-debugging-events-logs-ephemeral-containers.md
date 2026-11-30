---
title: 'Kubernetes’te Pod Sorunlarını Giderme: Events, Logs ve Ephemeral Containers'
publishedDate: '2026-11-24'
updatedDate: '2026-11-24'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'Pod durumunu, Events kayıtlarını ve güncel ya da önceki container loglarını inceleyin; distroless imajlarda yetkileri gözeterek ephemeral container kullanın.'
thumbnail: '/images/kubernetes-pod-debugging-events-logs-ephemeral-containers-thumbnail.webp'
readingTime: '7 dk okuma'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'monitoring'
    name: 'İzleme'
    color: 'cyan'
  - id: 'containerization'
    name: 'Konteynerizasyon'
    color: 'orange'
---

Bir Pod sağlıksız olduğunda, kanıtları toplamadan manifesti değiştirmek sorunun kaynağını gizleyebilir. Güvenilir bir ilk inceleme; Pod durumunu ve Events kayıtlarını görmek, güncel container loglarını önceki çalıştırmanın loglarıyla karşılaştırmak ve imajda gerekli araçlar yoksa ancak o zaman bir debug container eklemektir. Bu rehberde uygulamanızı değiştirmeden bu sırayı deneyebileceğiniz, kasıtlı olarak hata veren bir Pod kullanacağız.

## 🌟 Kanıtları Koruyan İnceleme Sırası

Kubernetes belirtileri farklı katmanlarda raporlar: Pod koşulları zamanlama ve hazır olma durumunu, Events son eylem ve hataları, container logları ise sürecin çıktısını gösterir. Bunların hiçbiri tek başına olayların tam geçmişi değildir. Bir koşul veya event’i ayrıntılı incelemek gerektiğinde [resmi Pod hata ayıklama rehberi](https://kubernetes.io/docs/tasks/debug/debug-application/debug-running-pod/) ve [Pod yaşam döngüsü başvurusu](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/) yardımcı olur.

## 📋 Gereksinimler

- Test amaçlı bir Kubernetes kümesi ve bu kümeye bağlı bir `kubectl` context’i.
- Bir ad alanı ve Pod oluşturma; bu ad alanındaki Pod, log ve Events kayıtlarını okuma izni.
- Örnek BusyBox imajı için onaylı bir registry yolu. Ortamınız izin vermiyorsa örnek imajı kurumunuzun onayladığı imajla değiştirin.
- Ephemeral container bölümü için `pods/ephemeralcontainers` alt kaynağını güncelleme izni ve onaylı bir debug imajı.

## 🛠️ Adım 1: Tekrarlanabilir Bir CrashLoop Oluşturun

Bu Pod iki satır çıktı yazar ve `1` çıkış koduyla kapanır. Bir Pod’un varsayılan restart politikası nedeniyle Kubernetes container’ı yeniden başlatır; tekrarlanan hatalardan sonra container `CrashLoopBackOff` durumunda görünür. Bu durum kök nedeni değil, yeniden deneme ve bekleme davranışını belirtir.

Yalıtılmış bir ad alanı oluşturun:

```sh
kubectl create namespace pod-debug-demo --dry-run=client -o yaml | kubectl apply -f -
```

Aşağıdaki içeriği `crash-demo.yaml` adıyla kaydedip uygulayın:

```yaml filename="crash-demo.yaml"
apiVersion: v1
kind: Pod
metadata:
  name: crash-demo
  namespace: pod-debug-demo
  labels:
    app: crash-demo
spec:
  containers:
    - name: app
      image: busybox:1.36.1
      command: ['sh', '-c']
      args:
        - |
          echo "starting"
          echo "simulated failure" >&2
          exit 1
```

```sh
kubectl apply -f crash-demo.yaml
kubectl get pod crash-demo -n pod-debug-demo -w
```

Restart sayısının artmasını ve container’ın `CrashLoopBackOff` durumuna geçmesini bekleyin; ardından izlemeyi `Ctrl-C` ile durdurun. Container tekrar tekrar başlasa da Pod’un kendisi `Running` olabilir. Pod phase bilgisini tüm durumun özeti saymayın; container durumunu da inceleyin.

## 🧪 Adım 2: Pod Durumunu ve Events Kayıtlarını Okuyun

Önce doğru Pod ve ad alanını belirleyin. `describe`; koşulları, container durumunu, restart sayısını, imaj bilgilerini ve son Events kayıtlarını tek çıktıda toplar:

```sh
NS=pod-debug-demo
POD=crash-demo
CONTAINER=app

kubectl get pod "$POD" -n "$NS" -o wide
kubectl describe pod "$POD" -n "$NS"
```

Container durum alanlarını ayrıca inceleyebilirsiniz:

```sh
kubectl get pod "$POD" -n "$NS" \
  -o jsonpath='{range .status.containerStatuses[*]}{.name}{" restarts="}{.restartCount}{" waiting="}{.state.waiting.reason}{" last="}{.lastState.terminated.reason}{" exitCode="}{.lastState.terminated.exitCode}{"\n"}{end}'
```

Bu örnekte restart sayısının artmasını, denemeler arasındaki beklemede `CrashLoopBackOff` nedenini ve sonlandırılan container örneğinde `1` çıkış kodunu görmelisiniz. Diğer yaygın ipuçları arasında yerleştirilemeyen Pod için `FailedScheduling`, volume sorunu için `FailedMount`, imaj indirme sorunu için `ErrImagePull` veya `ImagePullBackOff` bulunur. Yalnızca nedeni değil event mesajını ve etkilenen nesneyi de okuyun; tek başına bir status çoğu zaman hangi değişikliğin gerektiğini söylemez.

Yalnızca bu Pod’a ait son Events kayıtlarına bakın:

```sh
kubectl get events -n "$NS" \
  --field-selector "involvedObject.name=$POD" \
  --sort-by=.metadata.creationTimestamp
```

Events kayıtları kısa ömürlü ipuçlarıdır; birleştirilebilir veya zamanla silinebilir. Uygulama loglarının ya da merkezi olay ve log sisteminin yerini tutmazlar. Çıktı boşsa hiçbir şey olmadığını varsaymadan önce `describe` çıktısını ve ad alanı ile Pod adını kontrol edin.

## 🛠️ Adım 3: Güncel ve Önceki Container Loglarını Karşılaştırın

Önce container’ın güncel çalıştırmasını, ardından sonlandırılmış önceki çalıştırmayı okuyun:

```sh
kubectl logs "$POD" -n "$NS" -c "$CONTAINER" --timestamps --tail=100
kubectl logs "$POD" -n "$NS" -c "$CONTAINER" --previous --timestamps --tail=100
```

İkinci komut `starting` ve `simulated failure` satırlarını içermelidir. `--previous`, bu Pod’daki container’ın sonlandırılmış en son örneğinin loglarını ister; istenen herhangi bir tarihî çalıştırmayı getirmez. Container henüz yeniden başlamadıysa önceki bir örnek yoktur. Pod değiştirilmişse veya node seviyesindeki loglar döndürülüp silinmişse çıktı artık mevcut olmayabilir. Birden fazla container varsa `-c` ile her birini açıkça seçin; böylece sidecar çıktısını uygulamanın loglarıyla karıştırmazsınız.

Kanıtları birlikte değerlendirin. Sıfırdan farklı çıkış kodu süreci veya başlangıç yapılandırmasını; imaj çekme eventi registry adresini ya da kimlik bilgilerini; zamanlama eventi ise yerleşim koşullarını veya kullanılabilir kapasiteyi işaret eder. Loglar boşsa sürecin standart çıktıya ve hataya yazıp yazmadığını, başlayıp başlamadığını ve doğru container’ı seçip seçmediğinizi kontrol edin. Bu akış, kanıta dayanmadan probe veya kaynak limitlerini değiştirmek için değil, hatanın hangi katmanda olduğunu bulmak içindir.

## 🛠️ Adım 4: İmajda Shell Yoksa Ephemeral Container Ekleyin

Minimal ve distroless imajlarda shell ve hata ayıklama araçları bilerek bulunmaz; bu nedenle `kubectl exec` kullanılamayabilir. Ephemeral container, mevcut Pod’a ayrı bir debug imajı ekler. `--target` ile Kubernetes’ten debug container’ın hedef container’ın process namespace’ini incelemesine izin vermesini istersiniz; bunun için container runtime desteği gerekir. Kullanım ve sınırlar için [ephemeral container rehberine](https://kubernetes.io/docs/concepts/workloads/pods/ephemeral-containers/) bakın.

Eklemeyi denemeden önce erişim iznini kontrol edin:

```sh
kubectl auth can-i patch pods/ephemeralcontainers -n "$NS"
kubectl auth can-i update pods/ephemeralcontainers -n "$NS"
```

`kubectl debug` için kümenin API ve yetkilendirme yapılandırmasının gerektirdiği fiile izin verilmelidir; çoğu kurulumda `patch`, bazılarında `update` de gerekebilir. Kontrollerden biri reddedilirse yöneticiden yalnızca gereken fiili hedef ad alanındaki bu alt kaynakla sınırlı olarak vermesini isteyin. Ardından mevcut Pod’a onaylı bir debug imajı bağlayın:

```sh
kubectl debug -it "$POD" -n "$NS" \
  --image=busybox:1.36.1 \
  --target="$CONTAINER"
```

Debug shell içinde, hedeflenen process namespace üzerinden görünür süreçleri inceleyin:

```sh
ps
```

Distroless bir uygulamada `POD` ve `CONTAINER` değerlerini mevcut Pod ve container adlarıyla değiştirin; kurumunuzun onayladığı debug imajını kullanın. Ephemeral container kendi shell ve araçlarını sağlayabilir, ancak çökmüş süreci yeniden oluşturmaz veya belleğini kurtarmaz. Hızlı bir CrashLoop sırasında uygulama, inceleme anında iki yeniden başlatma denemesi arasında olabilir. Sonlandırılmış denemenin logları için `--previous` kullanın; debug container’ı ise Pod hâlâ mevcutken gözlemlenebilen durumlar için kullanın. Runtime process namespace hedeflemesini desteklemiyorsa `ps` yalnızca debug container’ı gösterebilir. Debug imajının dosya sistemi ayrıdır; uygulama container’ının dosyalarını okuyabildiğini varsaymayın.

Ephemeral container normal Pod patch izninden ayrı olarak `pods/ephemeralcontainers` alt kaynağı üzerinden eklenir. Tek başına silinemez veya yeniden başlatılamaz; debug container’ın kaldırılması gerekiyorsa Pod’u sahibi olan controller üzerinden silip yeniden oluşturun. Pod Security Admission ephemeral container’ları Pod’un güvenlik standartlarına göre değerlendirir; admission politikaları da bu alt kaynağı denetlemelidir. Üretimde yalnızca gereken ad alanı kapsamlı izni verin, incelenmiş bir imaj kullanın, shell açmak için güvenlik kontrollerini gevşetmeyin ve denetim/olay müdahale süreçlerini izleyin. Ayrıntılar için Kubernetes’in [ephemeral container erişim denetimi rehberine](https://kubernetes.io/docs/concepts/workloads/pods/ephemeral-containers/#access-control) bakın.

## ▶️ Adım 5: Deneme İş Yükünü Kaldırın

Yalnızca bu rehber için oluşturduğunuz geçici ad alanını silin:

```sh
kubectl delete namespace "$NS"
```

Ad alanı ve içindeki Pod silinmelidir. Bu komutu üretim ad alanlarında kullanmayın; controller tarafından yönetilen üretim Pod’unu değiştirmeyi, ilgili Deployment veya başka bir workload controller üzerinden planlayın.

---

## 🏁 Sonuç

Durum ve Events kayıtlarını güncel ve önceki loglardan önce incelemek; zamanlama, başlatma, imaj çekme veya sürecin kendisinden kaynaklanan hataları ayırmaya yarayan kanıtları korur. Ephemeral container minimal bir imajda gerekli araçları sağlar, ancak sonlanmış süreci geri getiremez ve dikkatli erişim, admission ve temizleme denetimleri gerektirir. Üretimde uygulamadan önce debug imajını ve ad alanı kapsamlı izinleri kümenin güvenlik sorumlusuyla doğrulayın; olay müdahale ekibinin erişebileceği log ve Events saklama düzeni bulunduğundan emin olun.
