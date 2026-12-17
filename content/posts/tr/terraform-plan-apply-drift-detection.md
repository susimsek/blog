---
title: 'Terraform İş Akışı: Plan, Apply ve Drift Tespiti'
publishedDate: '2026-07-16'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'Yerel bir Terraform laboratuvarında fmt–apply akışını kurun, dışarıdan değiştirilen dosyada drift’i refresh-only ile inceleyin ve CI’da güvenli onay kapıları ekleyin.'
thumbnail: '/images/terraform-plan-apply-drift-detection-thumbnail.webp'
readingTime: '9 dk okuma'
topics:
  - id: 'terraform'
    name: 'Terraform'
    color: 'green'
  - id: 'infrastructure-as-code'
    name: 'Kod Olarak Altyapı'
    color: 'brown'
  - id: 'testing'
    name: 'Test'
    color: 'orange'
---

Terraform plan’leri ancak çalıştırmadan önce önerilen değişiklikler anlaşıldığında işe yarar. Bu rehberde geçici ve yerel bir laboratuvar kuracak, biçimlendirmeden apply aşamasına kadar iş akışını izleyecek ve bulut kaynağı oluşturmadan drift’i canlandıracağız. Ayrıca refresh-only işlemlerinin neyi değiştirdiğini ve CI’ın üretim değişikliklerini otomatik uygulamadan plan incelemesini nasıl güvenli hâle getirebileceğini göreceksiniz.

## 🌟 Neler Öğreneceksiniz?

Terraform ile tek bir yerel dosya oluşturacak, yapılandırmayı biçimlendirip doğrulayacak, kaydedilmiş bir planı inceleyip uygulayacaksınız. Ardından dosyayı Terraform dışında değiştirerek normal plan ile refresh-only plan arasındaki farkı görecek ve yapılandırmada tanımlanan içeriği geri yükleyeceksiniz. Örnek yalnızca HashiCorp `local` provider’ını gerektirir; aynı inceleme ilkeleri bulut provider’ları için de geçerlidir.

## 📋 Gereksinimler

- Terraform CLI 1.0 veya üzeri ve Bash uyumlu bir shell.
- `terraform init` komutunun `hashicorp/local` provider’ını indirmesi için ağ erişimi.
- Terraform’un state dosyasını ve `managed.txt` dosyasını oluşturabileceği geçici bir dizin.

Alıştırmadaki yazma işlemleri yeni oluşturulan geçici dizinle sınırlıdır. Komutları bir repository, paylaşılan çalışma dizini veya üretim Terraform state’i üzerinde çalıştırmayın.

## 🛠️ Adım 1: İzole Bir Terraform Yapılandırması Oluşturun

Benzersiz bir dizin oluşturun ve rehber boyunca aynı dizini kullanın. State ve üretilen dosyaları burada tutmak, temizleme hedefini açık hâle getirir.

```bash
LAB_DIR="$(mktemp -d "${TMPDIR:-/tmp}/terraform-workflow-lab.XXXXXX")"
cd "$LAB_DIR"
printf 'Lab dizini: %s\n' "$PWD"
```

Aşağıdaki içeriği `main.tf` olarak kaydedin. `local` provider bu makinede küçük bir dosya oluşturur; bulut API’sine bağlanmaz.

```hcl filename="main.tf"
terraform {
  required_version = ">= 1.0"

  required_providers {
    local = {
      source  = "hashicorp/local"
      version = "~> 2.5"
    }
  }
}

resource "local_file" "tutorial" {
  filename        = "${path.module}/managed.txt"
  content         = "Managed value: version one\n"
  file_permission = "0600"
}
```

Gerçek bir projede oluşturulan `.terraform.lock.hcl` dosyasını yapılandırmayla birlikte commit edin. Bu dosya seçilen provider sürümünü ve checksum değerlerini kaydeder; sonraki başlatmalarda aynı provider derlemesinin kullanılmasına yardımcı olur.

## 🛠️ Adım 2: Biçimlendirin, Başlatın ve Doğrulayın

Önce biçimlendirmeyi denetleyin, ardından provider’ı indirip Terraform’un yapılandırmayı ayrıştırabildiğini ve doğrulayabildiğini kontrol edin.

```bash
terraform fmt -check -recursive
terraform init -input=false
terraform validate
```

Dosyalar doğru biçimlendirilmişse `fmt -check` başarılı olur; değilse `terraform fmt -recursive` çalıştırın, diff’i inceleyin ve kontrolü yineleyin. `init`, `hashicorp/local` provider’ını indirmeli ve `.terraform.lock.hcl` dosyasını oluşturmalıdır. `validate` komutu `Success! The configuration is valid.` sonucunu vermelidir. Bu kontrol yapılandırmanın biçimini doğrular; gerçek bir dağıtımın güvenli olduğunu kanıtlamaz.

Komutların görevleri ve çalıştırma akışı için HashiCorp’un [Terraform CLI run belgelerine](https://developer.hashicorp.com/terraform/cli/run) ve [`terraform plan` başvuru sayfasına](https://developer.hashicorp.com/terraform/cli/commands/plan) bakabilirsiniz.

## 🛠️ Adım 3: Plan Oluşturun ve İnceleyin

Uzun süren bir iş akışında daha önce ekrana yazdırılmış bir plana güvenmek yerine, önerilen değişiklikleri bir plan dosyasına kaydedin.

```bash
terraform plan -input=false -lock-timeout=5m -out=tfplan
terraform show -no-color tfplan
```

İlk plan tek bir kaynak eklemeyi önermelidir: `local_file.tutorial`. Devam etmeden önce replacement veya destroy işlemleri dâhil tüm çıktıyı inceleyin. Değişiklik yoksa Terraform `No changes.` bildirir ve planda uygulanacak altyapı değişikliği bulunmaz.

:::warning
Kaydedilmiş plan yalnızca zararsız bir özet değildir. CLI normal çıktıda hassas olarak işaretlese bile yapılandırma değerlerini, planlanan değerleri ve gizli verileri açık metin olarak içerebilir. `tfplan` erişimini kısıtlayın, herkese açık artifact’lere veya log’lara yüklemeyin, saklama süresini kısa tutun ve çalıştırma sonrasında silin. `terraform show` çıktısını da aynı hassasiyetle ele alın. Kaydedilmiş plan iş akışı HashiCorp’un [CLI plan eğitiminde](https://developer.hashicorp.com/terraform/tutorials/cli/plan) açıklanır.
:::

## ▶️ Adım 4: İncelenen Planı Uygulayın ve Sonucu Doğrulayın

İnceleme veya gerekli onay tamamlandıktan sonra aynı plan dosyasını uygulayın ve Terraform’un yönettiği dosyayı kontrol edin.

```bash
terraform apply tfplan
cat managed.txt
```

Terraform bir kaynağın eklendiğini bildirmeli; dosyada `Managed value: version one` görünmelidir. Kaydedilmiş bir planı apply etmek yeniden onay istemez; planı hemen çalıştırır. Bu yerel alıştırmada planı az önce incelediniz. Ekip pipeline’ında plan oluşturma ile apply arasında açık bir reviewer veya korumalı ortam onayı kullanın. Üretim planını incelemek yerine `-auto-approve` seçeneğine güvenmeyin.

Sonucu yeni bir planla kontrol etmek için `terraform plan` çalıştırın. `No changes.` beklenir. Terraform planlama sırasında yönetilen nesneleri yeniler; gözlemini state ve yapılandırmayla karşılaştırıp uzlaştırma için gereken işlemleri önerir.

## 🧪 Adım 5: Drift’i Tespit Edin ve Nasıl Uzlaştıracağınıza Karar Verin

Bir operatörün veya başka bir aracın kaynağı değiştirmesini canlandırmak için yönetilen dosyayı Terraform dışında düzenleyin. Normal plan farkı tespit eder ve dosyayı tanımlı içeriğe döndürmeyi önerir.

```bash
printf 'Changed outside Terraform\n' > managed.txt
terraform plan
```

`local` sağlayıcısı bu dosyayı içerik hash'iyle tanır. Düzenlemeden sonra eski kaynağı eksik kabul eder; normal plan `local_file.tutorial` kaynağını yeniden oluşturmayı önerir. Henüz apply etmeyin: önce dış değişikliğin yanlışlıkla mı yapıldığına, yoksa yeni istenen yapılandırmanın parçası mı olması gerektiğine karar verin.

Terraform’dan tanımlı değeri geri yüklemesini istemeden değişikliği incelemek için refresh-only kipini kullanın:

```bash
terraform plan -refresh-only -out=drift.tfplan
terraform show -no-color drift.tfplan
```

Refresh-only planı, düzenlenmiş dosya diskte durmasına rağmen `local_file.tutorial` kaynağını silinmiş olarak bildirir. Bu sağlayıcı ve kaynak için önerilen state değişikliği eski kaynak kaydını kaldırır; yeni dosya içeriğini sahiplenmez veya dosyayı değiştirmez. Plan uygulanana kadar state'e yazılmaz. Başka sağlayıcılar eksik kaynak yerine değişen alanları bildirebilir.

Bu laboratuvarda farkı görmek için gözlemi bir kez kabul edin, ardından yapılandırmada tanımlanan içeriği geri yükleyin:

```bash
terraform apply drift.tfplan
terraform state list
cat managed.txt
terraform plan -out=restore.tfplan
terraform show -no-color restore.tfplan
terraform apply restore.tfplan
cat managed.txt
```

Refresh-only apply altyapıda kaynak eklenmediğini, değiştirilmediğini veya silinmediğini bildirir. `terraform state list` artık boştur; `cat` çıktısı hâlâ `Changed outside Terraform` gösterir. Sonraki normal plan kaynağı yeniden oluşturmayı önerir; uygulandığında dosyanın üzerine `Managed value: version one` yazılır. Dış değişiklik kasıtlıysa sonraki normal apply'dan önce Terraform yapılandırmasını güncelleyin. Gerçek bir ortamda eksik kaynak bildirimini körü körüne kabul etmeyin: hatalı sağlayıcı yapılandırması da mevcut kaynağı eksik gösterebilir. Uzak kaynak örnekleri için HashiCorp'un [resource drift eğitimini](https://developer.hashicorp.com/terraform/tutorials/state/resource-drift) inceleyin.

## 🛠️ Adım 6: Plan Sonuçlarını CI’da Otomatik Apply Etmeden Yönetin

CI geçersiz yapılandırmayı reddedebilir ve temiz planı insan incelemesi gerektiren plandan ayırabilir. `-detailed-exitcode`, değişiklik olmadığında `0`, hata oluştuğunda `1`, değişiklik bulunduğunda `2` döndürür. `2` hata olmadığı için shell’in varsayılan hata davranışına bırakmayın; sonucu açıkça ele alın.

```bash
set +e
terraform plan -input=false -lock-timeout=5m -detailed-exitcode -out=tfplan
plan_status=$?
set -e

case "$plan_status" in
  0) echo "No changes." ;;
  2) echo "Changes are ready for review; do not apply before approval." ;;
  *) exit "$plan_status" ;;
esac
```

Durum `2` olan planı yalnızca yetkili reviewer’ların erişimine açın; ayrı apply job’ının bu planı kullanmasından önce korumalı bir onay şartı koyun. Plan artifact’lerini gizli tutun ve kısa süre saklayın; çünkü secret içerebilirler. Lock file ile provider sürümlerini sabitleyin, paylaşılan state için kilitlemeyi destekleyen bir backend kullanın ve üretimde eşzamanlı job’ların birbirinden bağımsız apply yapmasına izin vermeyin.

State kilidi yalnızca seçilen backend destekliyorsa eşzamanlı Terraform işlemlerini önler. Plan oluşturulduktan sonra bir kişinin veya başka bir sistemin altyapıyı değiştirmesini engellemez. Kaydedilmiş plan bir anlık görüntüdür; transaction değildir ve apply’a kadar uzak nesnelerin değişmeyeceği garantisini vermez. Plan ile apply arasındaki süreyi kısa tutun. Terraform state’in güncelliğini yitirdiğini bildirirse veya ortam değişirse yeni plan oluşturup tekrar inceleyin.

## 🛠️ Adım 7: Lab Kaynağını Silin ve Dosyaları Temizleyin

Önce yönetilen dosyayı Terraform ile silin. Önerilen silme işlemini inceleyip onaylayın; bu komut yalnızca izole yapılandırmayı hedefler.

```bash
terraform destroy
```

Ardından dizinden çıkıp yalnızca bu lab için oluşturulan yolu silin. Komutun rastgele bir dizini hedeflememesi için silmeden önce yolu kontrol edin.

```bash
case "$LAB_DIR" in
  "${TMPDIR:-/tmp}"/terraform-workflow-lab.*)
    cd "${TMPDIR:-/tmp}"
    rm -rf -- "$LAB_DIR"
    ;;
  *)
    printf 'Beklenmeyen lab yolu; silinmedi: %s\n' "$LAB_DIR" >&2
    exit 1
    ;;
esac
```

---

## 🏁 Sonuç

`fmt`, `init` ve `validate` tekrar üretilebilir bir yapılandırma sağlar; `plan` önerilen işlemleri incelemeye açar; `apply` ise onaylanan değişikliği gerçekleştirir. Refresh-only modu gözlemlenen drift’i yönetilen nesneyi değiştirmeden state’e işler; normal plan da nesneyi yapılandırmayla uzlaştırır. Üretimde kilitli paylaşılan state kullanın, plan artifact’lerini koruyun, insan onayı isteyin ve state veya altyapının değişmiş olabileceği durumlarda yeni plan oluşturun.
