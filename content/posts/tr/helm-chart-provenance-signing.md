---
title: 'Helm Chart İmzalama ve Doğrulama: Provenance ile Güvenilir Sürümleme'
publishedDate: '2026-12-01'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-04'
summary: 'OpenPGP imzalı Helm chart arşivleri oluşturup doğrulayın; provenance kayıtlarını klasik ve OCI depolarında yayımlayın, kurulumda doğrulamayı zorunlu tutun ve anahtarları güvenle yenileyin.'
thumbnail: '/images/helm-chart-provenance-signing-thumbnail.webp'
readingTime: '6 min read'
topics:
  - id: 'helm'
    name: 'Helm'
    color: 'purple'
  - id: 'security'
    name: 'Güvenlik'
    color: 'yellow'
  - id: 'containerization'
    name: 'Konteynerizasyon'
    color: 'orange'
---

Chart sürümü ve OCI digest’i indirdiğiniz içeriği tanımlamaya yardımcı olur; ancak dağıtım hattına hangi yayın anahtarına güvenmesi gerektiğini söylemez. Helm provenance, paketlenmiş chart’ın yanına OpenPGP imzalı bir kayıt koyarak tüketicilerin hem arşiv bütünlüğünü hem de imzalayanı denetlemesini sağlar. Bu rehberde bu akışı kuracak, klasik depoların, OCI kayıt depolarının ve Sigstore’un nerede ayrıldığını göreceğiz.

## 🌟 Helm Provenance Neyi Doğrular?

Helm imzalı bir chart paketlerken arşivi ve ona karşılık gelen bir `.prov` dosyasını üretir. Provenance kaydı chart metaverisini ve arşivin özetini içerir; ardından bir OpenPGP anahtarıyla imzalanır. Doğrulama, imzayı önceden güvendiğiniz açık anahtarla kontrol eder ve indirilen arşivin kayıtlı özetle eşleştiğini doğrular. Ayrıntılar için [Helm Provenance ve Bütünlük](https://helm.sh/docs/topics/provenance/) sayfasına bakın.

Bu kontrol, paketin güvenilen bir anahtarla imzalanmış kayıtla eşleştiğini kanıtlar. Chart’ın güvenli olduğunu, kaynak kodunun incelendiğini, belirli bir CI derlemesinden çıktığını veya anahtar sahibinin güvenilir olduğunu tek başına kanıtlamaz. Açık anahtarın parmak izine ayrı ve kimliği doğrulanmış bir kanaldan güven oluşturun; sırf chart’ın yanında geldi diye bir anahtarı güvenilir saymayın.

Örnekler Helm 4 CLI’ını hedefliyor. Üretilen komut başvurularında şu anda 4.3.1 sürümü belirtiliyor. Helm’in provenance konu sayfasında içeriğin Helm 4 için tamamen güncellenmediği uyarısı hâlâ yer alıyor; bu nedenle rehber ilgili sürüm farkını ayrıca açıklıyor ve bayraklar için üretilen komut başvurularını kullanıyor. Özellikle Helm 4.3.0 ve sonrasındaki sürümler doğrulama için GnuPG keybox dosyalarını okuyabilir; imzalama ise dışa aktarılmış bir özel anahtar dosyası gerektirir. Aşağıdaki dışa aktarılmış keyring dosyaları yerel `pubring.kbx` dosyasına bağlı kalmaktan daha fazla Helm sürümüyle uyumludur.

## 📋 Gereksinimler

- Kurulu bir Helm 4. `helm version` ile kullanmayı düşündüğünüz sürümü kontrol edin. Bayrakları CI imajında standartlaştırmadan önce `helm package --help`, `helm verify --help` ve `helm pull --help` çıktısına bakın.
- GnuPG 2.x. İmzalama örneği yalnızca yayın imzası için ayrı bir RSA anahtarı oluşturur; özel anahtar dosyasını chart deposunun dışında tutun.
- Geçerli bir `Chart.yaml` içeren chart dizini. Örnek, `helm create` ile oluşturulan başlangıç chart’ını kullanır.
- Depodan kurulum için test Kubernetes bağlamı ve namespace ile workload oluşturma izni gerekir. Yayımlama için ayrıca depo veya kayıt deposuna yazma erişimi gereklidir.

Bayrakların ayrıntıları için [Helm 4.3.1 `package`](https://helm.sh/docs/helm/helm_package/), [`verify`](https://helm.sh/docs/helm/helm_verify/), [`install`](https://helm.sh/docs/helm/helm_install/) ve [`pull`](https://helm.sh/docs/helm/helm_pull/) başvurularına bakın.

## 🛠️ Adım 1: Chart ve Ayrı Bir İmzalama Anahtarı Oluşturun

`Chart.yaml` içinde sürümü belirli olan bir chart ile başlayın. `helm create`, `payments` adında ve `0.1.0` sürümlü chart üretir. Paket, yayımlamayı planladığınız chart’ı temsil etsin diye imzalamadan önce lint kontrolü yapın.

```bash
helm version --short
gpg --version
helm create payments
helm lint ./payments
```

Lint komutu hatasız tamamlanmalıdır. Bir geliştiricinin günlük kullandığı kimlik yerine yayın imzaları için ayrı bir anahtar oluşturun. GnuPG onay ve parola soracaktır; oluşturma tamamlandıktan sonra gösterilen tam parmak izini kaydedin ve kurumunuzun anahtar yönetimi sürecinde doğrulayın.

```bash
gpg --quick-generate-key "Helm Chart Release Signing <helm-signing@example.invalid>" rsa3072 sign 2y
gpg --list-secret-keys --keyid-format long helm-signing@example.invalid
gpg --fingerprint helm-signing@example.invalid
```

Örnekteki `.invalid` alan adı ayrılmıştır ve yalnızca yer tutucu olarak kullanılır. Ekibinizin kontrol ettiği bir yayın kimliği kullanın. Parmak izi GnuPG dışa aktarımında anahtarı seçer; `helm package --key` ise anahtarın kullanıcı kimliğini bekler. Bu nedenle aşağıdaki komutlarda e-posta bölümünü kullanıyoruz.

## 🛠️ Adım 2: Anahtarları Dışa Aktarıp Paketi İmzalayın

Helm’in provenance oluşturması için özel anahtar içeren bir keyring dosyası gerekir. GnuPG 2.x gizli anahtarları eski `secring.gpg` dosyasında değil, kendi anahtar deposunda tutar; bu yüzden yalnızca seçtiğiniz anahtarı izinleri kısıtlı bir konuma aktarın. Dışa aktarılan dosya, anahtar parolalı olsa bile hassas veridir: Git’e, chart yapıtına, container imajına veya herkese açık CI günlüğüne koymayın. GnuPG, [GPG kılavuzunda](https://gnupg.org/documentation/manuals/gnupg26/gpg.1.html) gizli anahtar dışa aktarımının risklerini açıklar.

Adım 1’de gördüğünüz tam parmak iziyle aşağıdaki yer tutucuyu değiştirin. Dizin izinleri ve `umask`, dosyalar yazılmadan önce erişimi sınırlar.

```bash
export SIGNING_UID='helm-signing@example.invalid'
export SIGNING_FINGERPRINT='REPLACE_WITH_FULL_FINGERPRINT'
export SIGNING_DIR="$HOME/.local/share/helm-signing"
export PRIVATE_KEYRING="$SIGNING_DIR/private.gpg"
export PUBLIC_KEYRING="$SIGNING_DIR/trusted.gpg"

install -d -m 700 "$SIGNING_DIR"
umask 077
gpg --export-secret-keys "$SIGNING_FINGERPRINT" > "$PRIVATE_KEYRING"
gpg --export "$SIGNING_FINGERPRINT" > "$PUBLIC_KEYRING"
chmod 600 "$PRIVATE_KEYRING" "$PUBLIC_KEYRING"
test -s "$PRIVATE_KEYRING" && test -s "$PUBLIC_KEYRING"
```

Şimdi chart’ı bir kez paketleyip imzalayın. Helm, `dist/` içinde hem `payments-0.1.0.tgz` hem de `payments-0.1.0.tgz.prov` üretmelidir. Bu adımdan sonra arşivi düzenlemeyin veya yeniden paketlemeyin: zararsız görünen bir paketleme farkı bile özeti değiştirip provenance kaydını geçersiz kılar.

```bash
mkdir -p ./dist
helm package ./payments --destination ./dist --sign --key "$SIGNING_UID" --keyring "$PRIVATE_KEYRING"
ls -l ./dist/payments-0.1.0.tgz ./dist/payments-0.1.0.tgz.prov
```

İmzalama anahtarı şifreliyse Helm etkileşimli oturumda parolayı sorar. Mevcut `helm package` başvurusu `--passphrase-file` seçeneğini de belgeliyor; CI’da bu dosyayı izinleri kısıtlı ve güvenli bir secret mount üzerinden sağlayın, parolayı yazdırmayın veya build yapıtlarıyla saklamayın.

## 🧪 Adım 3: İmzayı ve Bilerek Oluşturulan Hata Durumunu Doğrulayın

Tüketicilere açık anahtarı ayrı ve kimliği doğrulanmış bir kanaldan verin. Burada dışa aktarılan `trusted.gpg` yalnızca yayın anahtarını içeriyor; birden fazla onaylı yayın anahtarı olan ekipler tüm açık anahtarları tek bir keyring dosyasına aktarabilir. Yayımlamadan önce yerel doğrulama yapın:

```bash
helm verify --keyring "$PUBLIC_KEYRING" ./dist/payments-0.1.0.tgz
```

Başarılı sonuç, Helm’in yanındaki `.prov` kaydını bulduğunu, güvenilir bir imzalayanı tanıdığını ve arşiv özetini doğruladığını gösterir. Başarı metni Helm sürümüne göre değişebilir; komutun sıfır çıkış kodunu ve bildirdiği imzalayan ayrıntılarını esas alın.

Değiştirilmiş arşivin reddedildiğini de doğrulayın. Özgün pakete dokunmayın; Helm’in eşleşen provenance dosyasını bulabilmesi için iki dosyayı aynı temel adla ayrı bir dizine kopyalayın:

```bash
mkdir -p ./tampered
cp ./dist/payments-0.1.0.tgz ./tampered/payments-0.1.0.tgz
cp ./dist/payments-0.1.0.tgz.prov ./tampered/payments-0.1.0.tgz.prov
printf 'tampered' >> ./tampered/payments-0.1.0.tgz

if helm verify --keyring "$PUBLIC_KEYRING" ./tampered/payments-0.1.0.tgz; then
  echo 'ERROR: modified chart was accepted'
  exit 1
else
  echo 'Expected: verification rejected the modified chart'
fi
```

Değiştirilmiş arşiv doğrulamadan geçmemelidir. Eksik `.prov` dosyası, bilinmeyen imzalama anahtarı, bozuk imza veya eşleşmeyen özetin tümü yayını durdurmalıdır; bu hataları uyarıya ya da imzasız chart’a geri dönüşe çevirmeyin.

## 🛠️ Adım 4: Klasik Bir Chart Deposunda Yayımlayın

Klasik HTTP chart deposu `index.yaml` dosyasına, paket arşivine ve `.prov` dosyasına ihtiyaç duyar. Provenance URL’si, chart URL’sinin sonuna `.prov` eklenmiş biçimde olmalıdır: arşiv `/payments-0.1.0.tgz` yolunda sunuluyorsa kayıt `/payments-0.1.0.tgz.prov` adresinden erişilebilir olmalıdır. Sidecar’ı hariç tutan veya URL’sini yeniden yazan statik sunucu, CDN ya da nesne deposu ilkesi doğrulamayı bozar.

İmzalı paketin bulunduğu dizinden depo indeksini üretin; sonra `index.yaml`, `.tgz` ve `.prov` dosyalarını indeksin belirttiği adreslerde yayımlayın:

```bash
mkdir -p ./repo
cp ./dist/payments-0.1.0.tgz ./repo/
cp ./dist/payments-0.1.0.tgz.prov ./repo/
helm repo index ./repo --url https://charts.example.com
```

Yükleme sonrasında üç dosyanın da alınabildiğini kontrol edin. Aşağıdaki GET istekleri yanıt gövdelerini atar, ancak HTTP hatasında başarısız olur:

```bash
curl -fsS -o /dev/null https://charts.example.com/index.yaml
curl -fsS -o /dev/null https://charts.example.com/payments-0.1.0.tgz
curl -fsS -o /dev/null https://charts.example.com/payments-0.1.0.tgz.prov
```

Dağıtım işi için güvenilen açık keyring hazır olduğunda `helm install --verify` paketi kullanmadan önce denetler. Test namespace’i ve değiştirmeye yetkili olduğunuz bir cluster kullanın:

```bash
helm repo add trusted-charts https://charts.example.com
helm repo update
helm install --verify --keyring "$PUBLIC_KEYRING" payments trusted-charts/payments --version 0.1.0 --namespace provenance-demo --create-namespace
```

Kurulum yalnızca `.prov` URL’si çözümlenebiliyor ve imzalayan verilen keyring’de bulunuyorsa tamamlanmalıdır. Doğrulama başarısız olursa Helm chart’ı render etmeden veya kurmadan işlemi durdurur. [Provenance rehberi](https://helm.sh/docs/topics/provenance/) sidecar adresi gereksinimini açıklar; sayfada yukarıda belirtilen Helm 4 güncelleme uyarısı da bulunur.

## ▶️ Adım 5: OCI Kayıt Deposunda Yayımlayıp Doğrulayın

Helm imzalı arşivi bir OCI kayıt deposuna gönderebilir. `.prov` dosyası `helm push` çalıştığında `.tgz` dosyasının yanındaysa Helm’in registry belgelerine göre chart manifestine ek bir katman olarak yüklenir. Push hedefi kayıt deposu namespace’ini içerir, fakat chart adını veya sürümünü içermez; Helm bunları `Chart.yaml` dosyasından çıkarır. Bazı kayıt depolarında namespace’in önceden oluşturulması gerekir.

```bash
helm registry login registry.example.com --username "$REGISTRY_USER"
helm push ./dist/payments-0.1.0.tgz oci://registry.example.com/team/charts

mkdir -p ./oci-pulled
helm pull --verify --keyring "$PUBLIC_KEYRING" oci://registry.example.com/team/charts/payments --version 0.1.0 --destination ./oci-pulled
```

Giriş sırasında kayıt deposu parolası sorulur. Başarılı push, Helm’in çıkardığı chart adresini ve manifest digest’ini; başarılı pull ise indirilen sürümü bildirir. `--verify` seçeneği ayrıca provenance katmanını bulup güvenilen açık keyring ile denetlemelidir. Helm’in [OCI kayıt deposu rehberinde](https://helm.sh/docs/topics/registries/) de Helm 4 için güncelleme uyarısı bulunuyor; bu nedenle üretimde kullanacağınız kayıt deposu sağlayıcısı ve Helm binary’siyle aynı akışı test edin.

Helm provenance ile Sigstore tabanlı chart imzaları, chart OCI üzerinden dağıtılsa bile ayrı mekanizmalardır. `.prov`, Helm’in keyring ile doğruladığı OpenPGP imzalı bir Helm kaydıdır. [`helm-sigstore` eklentisi](https://github.com/sigstore/helm-sigstore), Helm chart’larını Sigstore ve Rekor ile bütünleştirir; belgelenen akışta ayrı `helm sigstore upload` ve `helm sigstore verify` komutları kullanılır. `.prov` katmanını push etmek Sigstore imzası veya Rekor kaydı oluşturmaz; Helm’in `--verify` seçeneği de eklentinin `verify` komutunun yerine geçmez. OCI manifest digest’i, yüklenen `.prov` katmanı ve Sigstore şeffaflık günlüğü kaydı farklı kanıtlardır. Dağıtım politikanızın zorunlu kıldığı güven mekanizmasını seçin; birinin diğerlerini otomatik doğruladığını varsaymayın.

## 🛠️ Adım 6: CI Doğrulamasını Zorunlu Tutup Anahtarları Yenileyin

İmzalamayı test ve chart lint adımlarından sonra, imzalama anahtarına erişimi olan fakat anahtarı yapıt olarak yayımlamayan kısıtlı bir işe koyun. Beklenen açık anahtar parmak izini korumalı dağıtım yapılandırmasında sabitleyin ve kurulumdan önce doğrulamayı zorunlu tutun. `.prov` alınamaması, imzalayanın güvenilmemesi veya özet/imza uyuşmazlığı bir yayın hatasıdır; doğrulamadan vazgeçerek yeniden deneme durumu değildir.

| Hata                          | Olası neden                                                                  | CI yanıtı                                                                                   |
| ----------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| İmzalama anahtarı bulunamıyor | Yanlış dışa aktarılmış keyring veya `--key` kimliği                          | Durdurun; GnuPG kullanıcı kimliğini ve yapılandırılmış keyring’i karşılaştırın.             |
| Provenance eksik              | `.prov` arşivin yanında veya OCI provenance katmanı olarak yüklenmedi        | Durdurun; yayımlamayı düzeltin ve doğrulamayı devre dışı bırakmayın.                        |
| Özet ya da imza uyuşmuyor     | Arşiv imzadan sonra değişti, yanlış sürüm indirildi veya içerik değiştirildi | Yapıtı karantinaya alın ve inceleyin; sessizce yeniden paketlemeyin.                        |
| OCI push reddedildi           | Yanlış hedef, oluşturulmamış namespace veya başarısız kayıt deposu girişi    | Registry yolunu ve kimlik bilgilerini denetleyin; push yoluna chart adı ve sürümü eklenmez. |

Rutin yenilemede eski ve yeni anahtarları kısa bir geçiş süresi boyunca birlikte güvenilir tutun. Yeni imzalayıcıyı oluşturup koruyun, her iki onaylı açık anahtarı içeren keyring’i dağıtın, tüketicilerin bu keyring’i aldığını doğrulayın ve ancak sonra yeni anahtarla imzalanan chart’ları yayımlayın. Saklama politikasına göre tutulan eski sürümleri doğrulayabilmek için eski açık anahtarı saklayın; eski özel anahtarla imzalamayı bırakın. Ele geçirilme şüphesi varsa bu rutin geçiş değil, olay müdahalesidir: ele geçirilmiş anahtarı güvenden çıkarın veya iptal edin, etkilenen yayınları durdurun ve mevcut yapıtların yenilenmesi gerekip gerekmediğine karar verin.

```bash
export OLD_FINGERPRINT='REPLACE_WITH_OLD_FINGERPRINT'
export NEW_FINGERPRINT='REPLACE_WITH_NEW_FINGERPRINT'
export NEXT_PUBLIC_KEYRING="$SIGNING_DIR/trusted-next.gpg"

gpg --export "$OLD_FINGERPRINT" "$NEW_FINGERPRINT" > "$NEXT_PUBLIC_KEYRING"
chmod 600 "$NEXT_PUBLIC_KEYRING"
```

Yeni keyring’i etkinleştirmeden önce her iki anahtarla imzalanmış birer pakette deneyin. Eski sürümlerin saklama süresi dolduğunda veya saklama politikanız artık doğrulama gerektirmediğinde emekli anahtarı etkin güven listesinden çıkarın. Böylece süresi geçmiş imzalama yetkisinin belirsiz biçimde güvenilir kalmasını önlersiniz.

---

## 🏁 Sonuç

Bu akış, son chart arşivini imzalayıp `.prov` kaydını paketle birlikte dağıtarak ve doğrulama sırasında güvenilen açık anahtarı zorunlu tutarak denetlenebilir Helm sürümleri sağlar. Üretime geçmeden önce anahtar rotasyonunu otomatikleştirin ve depo/OCI doğrulamasını dağıtım kapısı yapın; politikanız OCI kimliği veya şeffaflık kanıtı da istiyorsa Sigstore’u ayrıca ekleyin.
