---
title: 'Kubernetes Pod Güvenliği: SecurityContext ve Pod Security Admission'
publishedDate: '2026-11-25'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-25'
summary: 'Kubernetes iş yükünü root olmayan kullanıcı, salt okunur dosya sistemi, RuntimeDefault seccomp ve en az yetkili capabilities ile sıkılaştırıp ad alanında Pod Security Admission uygulayın.'
thumbnail: '/images/kubernetes-pod-security-context-pod-security-admission-thumbnail.webp'
readingTime: '7 dk okuma'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'security'
    name: 'Güvenlik'
    color: 'yellow'
---

Konteyner varsayılanları uygulamanın ihtiyaç duyduğundan daha geniş olabilir: süreç root olarak başlayabilir, imaj dosya sisteminin her yerine yazabilir veya hiç kullanmayacağı yeteneklerle çalışabilir. Bu rehberde küçük bir iş yükünü `SecurityContext` ile sıkılaştırıp Restricted Pod Security Standard’ını ihlal eden Pod’ların ad alana alınmasını engelleyeceğiz.

## 🌟 Neler Oluşturacağız?

`seccompProfile: RuntimeDefault` kullanan, root olmayan bir konteyner çalıştıracağız; Linux capabilities listesini boşaltacak, ayrıcalık yükseltmeyi kapatacak ve root dosya sistemini salt okunur yapacağız. Yalnızca `/work` konumuna bağlanan küçük bir `emptyDir` yazılabilir olacak; `fsGroup` bu volume’a erişimi sağlayacak. Pod Security Admission (PSA), ad alanında `restricted` politikasını uygulayacak.

Örnekler Kubernetes’in [konteyner güvenlik bağlamı](https://kubernetes.io/docs/tasks/configure-pod-container/security-context/), [Pod Security Standards](https://kubernetes.io/docs/concepts/security/pod-security-standards/) ve [Pod Security Admission](https://kubernetes.io/docs/concepts/security/pod-security-admission/) belgelerini izler. PSA, Pod tanımlarını API’ye kabul edilirken denetler; Kubernetes API erişimini yöneten RBAC’ın veya seçili ağ trafiğini yöneten NetworkPolicy’nin yerine geçmez.

## 📋 Gereksinimler

- Çalışan bir Kubernetes kümesi, doğru kümeye bağlı bir `kubectl` context’i ve ad alanı ile Deployment oluşturma izni.
- Kümenin API sunucusunda Pod Security Admission etkin olmalı. Admission eklentisi yoksa veya küme yapılandırması ad alanını muaf tutuyorsa etiketler kural uygulamaz.
- Örnek ad alanındaki Pod durumunu ve loglarını okuma izni.

Örnek, shell ve `sleep` komutu için `busybox:1.36.1` imajını kullanır. Gerçek dağıtımda onaylı, değişmez bir digest’e sabitlenmiş imaj kullanın ve imajın seçilen root olmayan UID ile başladığını doğrulayın.

## 🛠️ Adım 1: Restricted Bir Ad Alanı Oluşturun

Yeni ve ayrılmış bir eğitim ad alanında Restricted politikasını enforcement, uyarı ve audit kiplerinde etkinleştirin. `latest`, kümenin sunduğu politika sürümünü izler; yükseltmelerde politika değişikliklerinin açıkça yönetilmesini istiyorsanız etiketleri kümenin Kubernetes minor sürümüne sabitleyin.

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: pod-security-demo
  labels:
    pod-security.kubernetes.io/enforce: restricted
    pod-security.kubernetes.io/enforce-version: latest
    pod-security.kubernetes.io/warn: restricted
    pod-security.kubernetes.io/warn-version: latest
    pod-security.kubernetes.io/audit: restricted
    pod-security.kubernetes.io/audit-version: latest
```

Bu içeriği `namespace.yaml` adıyla kaydedip ad alanını oluşturun ve etiketleri görüntüleyin. Ad alanı zaten varsa mevcut ad alanının politikasını değiştirmek yerine durun ve örneğin tamamında farklı bir ad kullanın:

```sh
kubectl create -f namespace.yaml
kubectl get namespace pod-security-demo --show-labels
```

Enforcement hemen devreye girer. Mevcut bir ad alanında önce istenen seviyede `warn` ve `audit` etiketlerini ekleyin, uyarıları ve audit kayıtlarını inceleyin, etkilenen iş yüklerini düzeltin; ardından `enforce` uygulayın. Aksi hâlde uyumsuz Pod’ları yenilemeye çalışan bir rollout reddedilebilir.

## 🛠️ Adım 2: Pod Güvenlik Bağlamını Tanımlayın

Bu Deployment, konteyner için geçerli Restricted gereksinimlerini karşılar. Süreç UID ve GID `10001` ile çalışır; `fsGroup: 20001`, bağlanan çalışma volume’una grup erişimi sağlar. İmaj dosya sistemi salt okunur kalırken `emptyDir` yalnızca belirlediğimiz dizini yazılabilir yapar.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: hardened-app
  namespace: pod-security-demo
spec:
  replicas: 1
  selector:
    matchLabels:
      app: hardened-app
  template:
    metadata:
      labels:
        app: hardened-app
    spec:
      automountServiceAccountToken: false
      securityContext:
        runAsNonRoot: true
        runAsUser: 10001
        runAsGroup: 10001
        fsGroup: 20001
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: app
          image: busybox:1.36.1
          command: ['sh', '-c']
          args:
            - 'id; printf "ready\n" > /work/ready; sleep 3600'
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ['ALL']
          volumeMounts:
            - name: work
              mountPath: /work
      volumes:
        - name: work
          emptyDir: {}
```

Dosyayı `deployment.yaml` olarak kaydedip iş yükünü başlatın:

```sh
kubectl apply -f deployment.yaml
kubectl rollout status deployment/hardened-app -n pod-security-demo --timeout=120s
```

Rollout tamamlandığında kullanılabilir bir replika görmelisiniz. `runAsNonRoot`, imaj UID 0 olarak çalışmaya kalkarsa kubelet’in konteyneri başlatmamasını sağlar; açık UID de beklenen kimliği netleştirir. `allowPrivilegeEscalation: false`, set-user-ID benzeri mekanizmalarla ayrıcalık kazanılmasını engeller. `ALL` değerini düşürmek varsayılan capabilities’i kaldırır; yalnızca uygulama gereksinimi gösterildiyse bir tanesini geri ekleyin. Düşük bir porta bağlanma ihtiyacı varsa mümkünse 1023 üzerindeki portu kullanın; Restricted standardı eklenecek tek capability olarak `NET_BIND_SERVICE`’a izin verir.

`readOnlyRootFilesystem`, Restricted politikasının zorunlu kıldığı bir alan değil, ek bir sıkılaştırmadır. Uygulama geçici veya üretilen dosyalar yazacaksa tüm imaj dosya sistemini yazılabilir yapmak yerine yalnızca gereken konumlara özel volume bağlayın. `fsGroup` yalnızca sürecin desteklenen bir volume’a grup erişimi gerektiğinde yararlıdır. Büyük kalıcı volume’larda sahiplik değişiklikleri başlangıcı yavaşlatabilir; desteklenen volume türlerinde `fsGroupChangePolicy: OnRootMismatch` yardımcı olabilir ancak `emptyDir`, Secret veya ConfigMap volume’larında etkisi yoktur. CSI sürücüsü mount grubu yönetiyorsa sahiplik işini kendisi yapabilir.

## 🧪 Adım 3: Süreç Kimliğini ve Yazma Sınırını Doğrulayın

Sürecin kimliğini ve bağlanan volume’a yazdığı dosyayı kontrol edin. Ardından imaj dosya sistemine yazmayı deneyin; ikinci komut salt okunur dosya sistemi nedeniyle başarısız olmalıdır.

```sh
kubectl exec -n pod-security-demo deploy/hardened-app -- sh -c 'id; cat /work/ready'
kubectl exec -n pod-security-demo deploy/hardened-app -- sh -c 'touch /tmp/should-fail'
```

İlk komut UID `10001`, GID `10001`, ek grup `20001` ve `ready` çıktısını göstermelidir. İkincisi salt okunur dosya sistemi hatası ve sıfırdan farklı bir çıkış kodu döndürmelidir. İlk komut başarısızsa güvenlik ayarlarını topluca gevşetmek yerine imajın kullanıcı desteğini, volume bağlamasını ve Pod event’lerini inceleyin.

## 🧪 Adım 4: Admission’ın Ayrıcalıklı Pod’u Reddettiğini Doğrulayın

Ad alanı politikasını ihlal eden bir Pod’u sunucu tarafında dry-run ile gönderin; böylece nesne kalıcı olarak kaydedilmez. API sunucusu bu isteği bir Pod Security ihlaliyle reddetmelidir.

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: privileged-probe
  namespace: pod-security-demo
spec:
  containers:
    - name: probe
      image: busybox:1.36.1
      command: ['sh', '-c', 'sleep 1']
      securityContext:
        privileged: true
```

İçeriği `privileged-probe.yaml` adıyla kaydedip çalıştırın:

```sh
kubectl apply --dry-run=server -f privileged-probe.yaml
```

Sıfırdan farklı çıkış kodu ve Pod’un `restricted` politikasını ihlal ettiğini belirten bir mesaj bekleyin. İstek kabul edilirse ad alanı etiketlerini doğrulayın; ayrıca kümenin bu ad alanını muaf tutmadığını ve PSA enforcement’ı devre dışı bırakmadığını kontrol edin. Probu `--dry-run=server` olmadan uygulamayın.

İşiniz bitince yalnızca bu laboratuvar için oluşturduğunuz ad alanını silin; Deployment ve Pod'lar da kaldırılır:

```sh
kubectl delete namespace pod-security-demo
```

---

## 🏁 Sonuç

Bu iş yükü root olmayan kimliği, RuntimeDefault seccomp profilini, kaldırılmış capabilities listesini, kapalı ayrıcalık yükseltmesini ve salt okunur root dosya sistemini bir araya getirir; `fsGroup` yalnızca bağlanan çalışma dizinine erişim verir. Ad alanı düzeyindeki PSA, Restricted standardını admission sınırında uygular. Mevcut iş yüklerinde enforcement öncesi ihlalleri gözlemleyin; dosya yazan yolları ve Linux capability bağımlılıklarını her uygulama için sınayın.
