---
title: 'Docker İmaj Güvenliği: SBOM, İmzalama ve CI’da Doğrulama'
publishedDate: '2026-09-09'
updatedDate: '2026-12-05'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'Docker imajı için SPDX SBOM ve provenance üretin, değişmez digest’i GitHub OIDC ile imzalayın ve dağıtımdan önce beklenen iş akışı kimliğini doğrulayın.'
thumbnail: '/images/docker-image-security-sbom-signing-thumbnail.webp'
readingTime: '9 dk okuma'
topics:
  - id: 'docker'
    name: 'Docker'
    color: 'blue'
  - id: 'containerization'
    name: 'Konteynerizasyon'
    color: 'orange'
  - id: 'security'
    name: 'Güvenlik'
    color: 'yellow'
---

Bir konteyner etiketi imajın nerede bulunacağını söyler; içine nelerin girdiğini veya onu kimin yayımladığını söylemez. Kullanışlı bir CI güvenlik kapısı imaj envanterini kaydeder, tam artifact’i imzalar ve dağıtımdan önce imzalayanı denetler. Bu rehberde Docker Buildx, GitHub Actions ve Sigstore Cosign ile bu kontrolleri tek bir değişmez digest’e bağlayacağız.

## 🌟 İncelenebilir ve Kimliği Doğrulanabilir Bir İmaj Oluşturun

SBOM (yazılım malzeme listesi), yazılım bileşenlerinin envanteridir. BuildKit, SPDX SBOM’ını ve build provenance bilgisini imaja ekleyebilir; Cosign ise GitHub’ın OIDC kimliğiyle imaj digest’ini imzalayabilir. Bu kontroller farklı soruları yanıtlar: SBOM içeriği, provenance build sürecini açıklar, doğrulanmış imza da güvenilen bir iş akışının bu digest’i imzaladığını kanıtlar. Bunların hiçbiri yazılımın güvenlik açığı içermediğini kanıtlamaz. Ayrıntılar için Docker’ın [SBOM attestation rehberine](https://docs.docker.com/build/metadata/attestations/sbom/) ve Sigstore’un [konteyner imzalama rehberine](https://docs.sigstore.dev/cosign/signing/signing_with_containers/) bakın.

Aşağıdaki akış imajı bir kez build eder, GitHub Container Registry’ye (GHCR) gönderir, build eyleminin döndürdüğü digest’i imzalar ve ardından bu digest’i tam iş akışı kimliğiyle ve issuer değeriyle doğrular. Dağıtım sistemi etiketi yeniden çözmek yerine aynı digest’i kullanmalıdır.

```mermaid
flowchart LR
  accTitle: Konteyner imajı imzalama akışı
  accDescr: İmajı oluşturup gönderin, digest değerini imzalayın, imzalayan kimliği ve issuer bilgisini doğrulayın, ardından doğrulanan digest değerini dağıtın.
  Build[Build ve yayınlama] --> Digest[İmaj digest'i]
  Digest --> Sign[Digest'i imzala]
  Sign --> Verify[Kimlik ve issuer doğrula]
  Verify --> Deploy[Doğrulanmış digest'i dağıt]
```

## 📋 Gereksinimler

- Dağıtmayı planladığınız imajı üreten bir Dockerfile ve build bağlamı. Otomasyona geçmeden önce temel imaj referanslarını, paket kurulumlarını ve build aşamalarını gözden geçirin.
- Actions’ın etkin olduğu bir GitHub deposu ve deponun `GITHUB_TOKEN` ile yayımlayabildiği bir GHCR paketi. Örnekteki `ghcr.io/acme/payments-api` değerini küçük harfli paket adınızla değiştirin.
- Yalnızca korumalı `main` dalındaki gönderimlerle tetiklenen `.github/workflows/image-security.yml` adlı bir iş akışı. Depo için uygun dal koruması ve inceleme kuralları kullanın.
- Yerel SBOM kontrolü için Docker Buildx ve `jq` içeren bir runner. İş akışı Cosign’i resmi Sigstore installer eylemiyle kurar; production’da üçüncü taraf eylemleri gözden geçirilmiş tam commit SHA değerlerine sabitleyin.
- Yayımlama job’ı için `contents: read`, `packages: write` ve `id-token: write` izinlerini ayarlama yetkisi. OIDC izni token isteklerini sağlar; tek başına registry veya bulut yetkisi vermez.

## 🛠️ Adım 1: SBOM Üretin ve Doğrulayın

BuildKit, imaj build edilirken attestation üretir. Yerel doğrulama için local exporter kullanın: imaj dosya sistemini ve SBOM’ı Docker’ın varsayılan imaj deposuna yüklemek yerine bir dizine yazar. Docker bu yöntemi belgeler ve varsayılan imaj deposunun attestation’ları korumadığını belirtir; imajla birlikte saklamak için registry’ye gönderin veya containerd imaj deposunu kullanın. Bkz. [BuildKit SBOM attestation belgeleri](https://docs.docker.com/build/metadata/attestations/sbom/) ve [`buildx build` başvuru sayfası](https://docs.docker.com/reference/cli/docker/buildx/build/).

Bu komutu Dockerfile’ın bulunduğu dizinde çalıştırın. Kontrol, belgenin oluşmasını ve SPDX paket verisi içermesini bekler. Bilerek paketsiz, minimal bir imaj üretiyorsanız paket kontrolünü politikanıza göre uyarlayın.

```bash
SBOM_DIR="$(mktemp -d)"
docker buildx build \
  --sbom=true \
  --output "type=local,dest=${SBOM_DIR}" \
  .

test -s "${SBOM_DIR}/sbom.spdx.json"
jq -e '.spdxVersion != null and (.packages | type == "array" and length > 0)' \
  "${SBOM_DIR}/sbom.spdx.json" >/dev/null
```

Build başarılı biçimde tamamlanmalı, `sbom.spdx.json` dosyasını oluşturmalı ve `jq` sıfır durum koduyla bitmelidir. Dosya yoksa etkin builder’ın BuildKit attestation desteğini ve local exporter kullandığınızı kontrol edin. Üretilen dosyayı doğrulama artifact’i olarak saklayabilirsiniz; ancak kimin ürettiğini doğrulamadan imzalı bir iddia olarak değerlendirmeyin.

## 🛠️ Adım 2: Attestation’larla İmajı Yayımlayın

Aşağıdaki iş akışı yalnızca `main` dalına gönderimlerde yayımlar. Buildx imajı doğrudan GHCR’ye iter ve manifest digest’ini adım çıktısı olarak döndürür. `sbom: true` SBOM attestation’ını, `provenance: mode=max` ise ayrıntılı build provenance üretimini etkinleştirir. Docker’ın [GitHub Actions attestation rehberi](https://docs.docker.com/build/ci/github-actions/attestations/) bu eylem girdilerini ve registry gereksinimini açıklar.

Bunu `.github/workflows/image-security.yml` olarak kaydedin. `IMAGE` değerini paketinize göre ayarlayın, paketin depo tarafından yazılabildiğinden emin olun ve iş akışı dosya adıyla dalın doğrulama adımındaki kimlikle eşleşmesini sağlayın. Gösterilen eylem ana sürümleri bu rehber için kontrol edilen sürüm çizgileridir ([Checkout](https://github.com/actions/checkout/releases), [Buildx](https://github.com/docker/setup-buildx-action/releases), [login](https://github.com/docker/login-action/releases), [build-push](https://github.com/docker/build-push-action/releases), [Cosign installer](https://github.com/sigstore/cosign-installer/releases)); etiketler değişebilir, production iş akışlarında gözden geçirilmiş tam commit SHA değerlerini kullanın.

```yaml filename="image-security.yml"
name: image-security
on:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  publish:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write
      id-token: write
    env:
      IMAGE: ghcr.io/acme/payments-api
    steps:
      - uses: actions/checkout@v7
      - uses: docker/setup-buildx-action@v4
      - uses: docker/login-action@v4
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - id: build
        uses: docker/build-push-action@v7
        with:
          context: .
          push: true
          tags: ${{ env.IMAGE }}:${{ github.sha }}
          sbom: true
          provenance: mode=max
      - uses: sigstore/cosign-installer@v4
      - name: Sign image digest
        env:
          DIGEST: ${{ steps.build.outputs.digest }}
        run: cosign sign --yes "${IMAGE}@${DIGEST}"
      - name: Verify image signature
        env:
          DIGEST: ${{ steps.build.outputs.digest }}
          CERTIFICATE_IDENTITY: https://github.com/${{ github.repository }}/.github/workflows/image-security.yml@refs/heads/main
        run: |
          cosign verify "${IMAGE}@${DIGEST}" \
            --certificate-identity="${CERTIFICATE_IDENTITY}" \
            --certificate-oidc-issuer="https://token.actions.githubusercontent.com"
```

Cosign’in anahtarsız imzalama için GitHub OIDC token’ı istemesi gerektiğinden job’da `id-token: write` bulunur; GitHub’ın [OIDC başvuru sayfası](https://docs.github.com/en/actions/reference/security/oidc) bu izni ve token claim’lerini açıklar. Doğrulamadaki issuer ve kimlik, kabulü bu deponun `main` dalındaki belirtilen iş akışına ait sertifikalarla sınırlar. Başarılı bir çalıştırma, Cosign’in tam digest için imzayı doğruladığı ve bu kimlik koşullarını eşleştirdiği anlamına gelir; kaynak kodun bir kişi tarafından incelendiğini veya tüm bağımlılıkların güvenli olduğunu göstermez. Güvenilmeyen kodun imzalama kimliği isteyememesi için pull request kontrollerini imzalama izni olmayan ayrı bir akışta çalıştırın.

## 🧪 Adım 3: SBOM’ı İnceleyin ve Kapsamını Anlayın

İş akışı başarılı olduktan sonra registry imajını, sonradan başka bir yere yönlendirilebilecek etiket yerine digest ile inceleyin. Docker Scout’un [`docker scout sbom` komutuyla](https://docs.docker.com/reference/cli/docker/scout/sbom/) imaj SBOM’ını görüntüleyebilirsiniz. Scout, varsa iliştirilmiş SBOM’ı kullanır; yoksa imajı inceleyerek SBOM üretebilir. Bu kontrolü kullanacaksanız Docker Scout CLI’ını kurup kimlik doğrulayın.

```bash
IMAGE_REF="ghcr.io/acme/payments-api@sha256:REPLACE_WITH_BUILD_DIGEST"
docker scout sbom "$IMAGE_REF"
```

Beklenen çıktı, güvenlik açığı geçer/kalır sonucu değil, tespit edilen bileşenlerin envanteridir. Bunu bağımlılık kilit dosyalarınızla ve bilerek kurduğunuz paketlerle karşılaştırın. Çok aşamalı Dockerfile’da BuildKit’in varsayılan taraması son aşamaya odaklanır; yalnızca build sırasında kullanılan bağımlılıklar son imajın SBOM’ında yer almayabilir. Bu aşamalar politikanız için önemliyse Docker’ın [SBOM kapsamı belgelerinde](https://docs.docker.com/build/metadata/attestations/sbom/) açıklandığı üzere `BUILDKIT_SBOM_SCAN_STAGE` veya `BUILDKIT_SBOM_SCAN_CONTEXT` ayarlarını kullanın. Tarayıcıların her dil ekosistemini, kopyalanmış ikili dosyayı veya çalışma anında indirilen bileşeni tanıyamayabileceğini de hesaba katın.

Yayımlamayı bilinen güvenlik açıklarına göre engellemeniz gerekiyorsa ayrı bir tarayıcı ve açık bir önem politikası kullanın. SBOM bu karar için envanter sağlar; tarayıcının, istisna sürecinin veya yeni açıklanan güvenlik açıklarının incelenmesinin yerini tutmaz.

## 🧪 Adım 4: İmzayı Build Adımının Dışında Doğrulayın

Dağıtım kapısında veya temiz bir doğrulama ortamında build job’ının kaydettiği digest’i kullanın. Yer tutucuyu `sha256:` değeriyle değiştirin ve kimliği tam biçimde koruyun: GitHub sahibi, depo, iş akışı yolu ve dalı içerir. GitHub Actions için beklenen OIDC issuer değeri `https://token.actions.githubusercontent.com` şeklindedir. Cosign, anahtarsız doğrulamada kimlik ve issuer kısıtlarını zorunlu tutar; ayrıntılar için Sigstore’un [doğrulama rehberine](https://docs.sigstore.dev/cosign/verifying/verify/) bakın.

```bash
IMAGE_REF="ghcr.io/acme/payments-api@sha256:REPLACE_WITH_BUILD_DIGEST"
cosign verify "$IMAGE_REF" \
  --certificate-identity="https://github.com/OWNER/REPOSITORY/.github/workflows/image-security.yml@refs/heads/main" \
  --certificate-oidc-issuer="https://token.actions.githubusercontent.com"
```

Başarı durumunda Cosign doğrulanmış imza yüklerini yazdırır ve sıfır durum koduyla çıkar. İmzanın olmaması, digest’in değişmesi, issuer’ın yanlış olması veya sertifika kimliğinin beklenen iş akışıyla eşleşmemesi doğrulamayı başarısız kılmalıdır. Bu kısıtları `.*` ile değiştirmeyin; bu, yayın politikanızın güvendiğinden daha geniş kimliklerin imzalarını kabul eder. Bir imajda birden fazla platform manifest’i varsa build, registry, doğrulayıcı ve dağıtımın hangi digest’in imzalanacağı ve kullanılacağı konusunda aynı fikirde olduğundan emin olun.

GitHub OIDC claim’leri deponun oluşturulma tarihine ve yapılandırmasına göre değişebilir. Sertifika kimliği örnekle eşleşmiyorsa sertifikayı ve token claim’lerini inceleyip beklenen kimliği bilinçli biçimde güncelleyin; eşleşmeyi genişletmeyin. GitHub güncel [OIDC claim’lerini ve subject biçimlerini](https://docs.github.com/en/actions/reference/security/oidc) belgeliyor.

## 🧪 Adım 5: Doğrulamayı Yayın Koşulu Yapın

Doğrulanan digest’i dağıtım sistemine değişmez referans olarak aktarın; örneğin `ghcr.io/acme/payments-api@sha256:...`. `:main` etiketini doğrulayıp daha sonraki bir adımda yine `:main` dağıtmayın; bu iki işlem arasında etiket başka bir imaja yönlenebilir. Çalışma anındaki imaj, kimlik denetiminden geçen imaj olmalıdır.

Production dışı bir iş akışında kapıyı hem geçerli bir digest hem de bilerek yanlış bir kimlikle sınayın. İlki geçmeli, ikincisi sıfırdan farklı kodla çıkıp dağıtımı durdurmalıdır. İmzasız imaj durumunu da test edin. Operatörlerin çalışan imajı yayımlama çalıştırmasına bağlayabilmesi için build digest’ini ve iş akışı çalıştırma URL’sini yayın metadata’sında tutun. Paket özelse, dağıtım doğrulayıcısına yayımlayıcının yazma token’ını yeniden kullanmak yerine okuma erişimi verin.

---

## 🏁 Sonuç

BuildKit’in SBOM ve provenance verileri, gönderilmiş digest üzerinde Cosign imzası ve kimlik kısıtlı doğrulama izlenebilir bir yayın kontrolü oluşturur. Production’da kullanmadan önce Actions eylemlerini SHA ile sabitleyin, yayımlama dalını koruyun, hata durumlarını sınayın, ayrı bir güvenlik açığı politikası belirleyin ve dağıtımın yalnızca doğrulamadan geçen digest’i kullandığını garanti edin.
