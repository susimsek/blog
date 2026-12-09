---
title: 'Terraform ile Hassas Değişkenler ve Sırlar'
publishedDate: '2026-10-22'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Terraform girdilerini hassas olarak işaretleyin, durum ve plan dosyalarında kalan değerleri inceleyin ve geçici değerlerle daha güvenli yollar seçin.'
thumbnail: '/images/terraform-sensitive-variables-secrets-thumbnail.webp'
topics:
  - id: 'terraform'
    name: 'Terraform'
    color: 'green'
  - id: 'infrastructure-as-code'
    name: 'Kod Olarak Altyapı'
    color: 'brown'
  - id: 'security'
    name: 'Güvenlik'
    color: 'yellow'
---

Terraform planında gizlenen bir parola, planın arkasındaki dosyalarda da yok demek değildir. Bu rehberde tek kullanımlık sahte bir değerle, komut çıktısını maskelemenin değeri Terraform'un kalıcı dosyalarından uzak tutmaktan nasıl ayrıldığını göreceğiz.

## 🌟 Hassas İşareti Ne Anlama Gelir?

Terraform hassaslık bilgisini ifadeler boyunca taşır ve normal plan ve apply çıktısında hassas değerleri maskeler.

:::warning
Hassaslık işareti bir görüntüleme önlemidir; şifreleme veya erişim kontrolü değildir. Normal hassas değerler yine de durum dosyasına ve kaydedilmiş planlara yazılabilir. Değeri alan provider veya uzak servis de onu saklayabilir ya da açığa çıkarabilir.
:::

Sahte bir sırrı bilerek yerel bir kaynakta saklayacak, değeri yazdırmadan dosyalardaki varlığını kontrol edecek ve geçici değerler ile provider'ın yalnızca yazılabilir argümanlarının kalıcılığı ne zaman azaltabileceğini inceleyeceğiz. HashiCorp'un [hassas veri rehberi](https://developer.hashicorp.com/terraform/language/manage-sensitive-data) bu ayrımları açıklar.

## 📋 Gereksinimler

- Terraform CLI 1.11 veya üzeri ve POSIX uyumlu bir kabuk. Yerel örnek yerleşik `terraform_data` kaynağını ve `terraform test` komutunu kullanır; bulut hesabı veya harici provider gerekmez.
- Kişisel erişimle sınırlı bir makinede yeni ve boş bir dizin. Yalnızca aşağıdaki sahte değeri kullanın: bu deney değeri bilerek yerel durum ve plan dosyalarına yazar.
- Değişkenler, planlar ve durum dosyaları hakkında temel bilgi. Komutları laboratuvar dizininde çalıştırın; temizleme komutlarını mevcut bir Terraform projesinde çalıştırmayın.

## 🛠️ Adım 1: Hassas Bir Girdi Tanımlayın

Yalıtılmış bir dizin oluşturun ve desteklenen sistemlerde yeni dosyaların erişimini mevcut kullanıcıyla sınırlayın:

```bash
umask 077
mkdir terraform-secrets-lab
cd terraform-secrets-lab
```

Aşağıdaki tam yapılandırmayı `main.tf` olarak kaydedin. Terraform'a yerleşik `terraform_data`, `input` değerini durumda saklar; bir bulut kaynağı oluşturmaz.

```hcl filename="main.tf"
terraform {
  required_version = ">= 1.11.0"
}

variable "demo_secret" {
  type      = string
  sensitive = true
  nullable  = false
}

resource "terraform_data" "demo" {
  input = var.demo_secret
}

output "demo_secret" {
  value     = terraform_data.demo.output
  sensitive = true
}
```

Terraform, hassas bir değerden türetilen kök çıktının açıkça hassas olarak işaretlenmesini ister. Bu bildirim, yaygın çıktılarda yanlışlıkla görüntülenmeyi önler; ancak normal bir çıktıyı geçici hale getirmez veya değerini şifrelemez. Bkz. [hassas çıktılar](https://developer.hashicorp.com/terraform/language/block/output#sensitive).

## ▶️ Adım 2: Sahte Sırla Planlayın ve Uygulayın

Sır olmayan bu işaretleyiciyi ortam değişkeniyle aktarın; ardından başlatın, doğrulayın ve kaydedilmiş bir plan oluşturun:

```bash
export TF_VAR_demo_secret='demo-only-not-a-password'
terraform init -backend=false
terraform fmt -check
terraform validate
terraform plan -input=false -out=demo.plan
terraform apply -input=false demo.plan
terraform output
```

Başlatma ve doğrulama başarılı olmalıdır. Plan bir `terraform_data.demo` kaynağı önermeli, apply ise bir kaynak eklendiğini bildirmelidir. Plan kök çıktıyı `(sensitive value)` olarak maskeler; apply ve `terraform output` işaretleyici yerine `<sensitive>` gösterir. Kaydedilmiş plan, yeniden planlama yapılmadan uygulanır. Terminal çıktısı maskelenmiş olsa bile plan dosyasını gizli kabul edin.

`TF_VAR_demo_secret`, sırrı komut argümanına veya takip edilen bir değişken dosyasına yazmayı önler; ancak ortam değişkenleri bir sır kasası değildir. Alt süreçler, yerel inceleme, CI ayarları veya tanılama araçları bunları açığa çıkarabilir. Gerçek iş yüklerinde kısa ömürlü değerleri kontrollü bir sır yöneticisinden güvenilir bir çalıştırıcıya aktarın. Sabit kodlanmış varsayılanlardan, depoya eklenen `.tfvars` dosyalarından, kabuk geçmişinden, kabuk izlemesinden ve loglardan kaçının. Daha yüksek öncelikli bir kaynak ortam değerini geçersiz kılabilir; [değişken atama kurallarını](https://developer.hashicorp.com/terraform/language/values/variables#assign-values-to-variables) kontrol edin.

## 🧪 Adım 3: Maskelemenin Depolama Koruması Olmadığını Doğrulayın

Aşağıdaki kontroller bu sahte işaretleyici için yalnızca var/yok sonucu yazdırır. Apply sonrasında laboratuvar dizininde çalıştırın:

```bash
if grep -Fq "$TF_VAR_demo_secret" terraform.tfstate; then
  printf '%s\n' 'Marker found in local state'
else
  printf '%s\n' 'Marker not found in local state'
fi

if terraform show -json demo.plan | grep -Fq "$TF_VAR_demo_secret"; then
  printf '%s\n' 'Marker found in saved plan JSON'
else
  printf '%s\n' 'Marker not found in saved plan JSON'
fi
```

Her iki kontrol de `found` bildirmelidir. Plan dosyası JSON değil, Terraform'a özgü opak bir dosyadır; `terraform show -json` onu JSON olarak gösterir. Gerçek bir planın JSON çıktısını terminal loguna, CI çıktısına, iş kaydına veya güvenilmeyen bir sürece göndermeyin. `terraform output demo_secret` ile belirli bir çıktıyı sorgulamak veya `terraform output -raw demo_secret` / `terraform output -json` kullanmak hassas değerleri açık metin olarak gösterebilir. Bu komutları gerçek sırlarla kayıt alınan oturumlarda çalıştırmayın. Bkz. [`terraform show`](https://developer.hashicorp.com/terraform/cli/commands/show) ve [`terraform output`](https://developer.hashicorp.com/terraform/cli/commands/output).

### Otomatik sözleşme testi ekleyin

Bu testi aynı dizine `secrets.tftest.hcl` olarak kaydedin. Test değeri bilerek herkese açık seçilmiştir; gerçek bir kimlik bilgisiyle değiştirilmemelidir.

```hcl filename="secrets.tftest.hcl"
run "sensitive_output_matches_input" {
  command = apply

  variables {
    demo_secret = "demo-only-not-a-password"
  }

  assert {
    condition     = nonsensitive(output.demo_secret) == "demo-only-not-a-password"
    error_message = "The stored demo value did not match the input."
  }
}
```

```bash
terraform test
```

Bir testin başarılı olmasını bekleyin. Terraform testleri ayrı bir bellek içi test durumu kullanır ve testin oluşturduğu kaynakları temizlemeye çalışır; önceki manuel apply işleminin yerel durumu ayrıdır. Test, `nonsensitive` işlevini yalnızca bilinen sahte değeri karşılaştırmak için kullanır; bu işlev gerçek bir sırrı güvenceye almaz. Bu doğrulama değer sözleşmesini sınar, verinin durumda bulunmadığını kanıtlamaz.

## 🛠️ Adım 4: Mümkün Olduğunda Sırları Durumdan Uzak Tutun

Terraform 1.10 geçici girdi değişkenlerini ve alt modül çıktılarını, 1.11 ise provider tarafından tanımlanan yalnızca yazılabilir yönetilen kaynak argümanlarını desteklemeye başladı. Geçici bir değişken Terraform'un durum ve plan dosyalarına yazılmaz; `sensitive = true` ise ayrıca maskeleme ister. Aşağıdaki bağımsız bildirim başka bir yapılandırmaya uyarlanmalıdır; yukarıdaki laboratuvar kaynağı için ek bir girdi değildir:

```hcl filename="variables.tf"
variable "api_token" {
  type      = string
  sensitive = true
  ephemeral = true
  nullable  = false
}
```

Geçici değerler yalnızca izin verilen geçici bağlamlara aktarılabilir: örneğin provider yapılandırmasına, başka bir geçici değişkene, geçici alt modül çıktısına veya provider'ın yalnızca yazılabilir kaynak argümanına. Laboratuvardaki normal `terraform_data.demo.input` alanına veya normal bir kök çıktıya atanamazlar; Terraform bu akışı reddeder. Geçici bir değerden türetilen yerel değer de aynı kısıtlara tabidir. Yalnızca yazılabilir argüman, seçilen kaynak ve provider sürümünde gerçekten desteklenmelidir; normal bir argümanı yeniden adlandırmak onu yalnızca yazılabilir yapmaz. Bkz. [geçici değerler ve desteklenen bağlamlar](https://developer.hashicorp.com/terraform/language/manage-sensitive-data) ve [yalnızca yazılabilir argümanlar](https://developer.hashicorp.com/terraform/language/manage-sensitive-data/write-only).

Kaydedilmiş bir planı uygularken gerekli geçici girdileri apply işlemine yeniden sağlayın; plan bunları geri getirmez. Rotasyon için provider'ın belgelediği yalnızca yazılabilir sürüm veya tetikleme mekanizmasını kullanın; çünkü Terraform önceki yalnızca yazılabilir değeri saklayıp karşılaştıramaz. Hedef API'nin ve provider'ın değerle ne yaptığını doğrulayın: Terraform dosyalarına yazılmaması, servisin, logların, yedeklerin veya başka alanların sırrı saklamasını önlemez. Normal bir sır yöneticisi veri kaynağı veya normal parola argümanı sonucunu yine duruma yazabilir; yalnızca sır yöneticisi kullanmak Terraform'un kalıcılık davranışını değiştirmez.

## 🛠️ Adım 5: Dosyaları Koruyun ve Temizleyin

Ekip çalışmasında uygun erişim kontrolleri, aktarımda ve depolamada şifreleme, denetlenebilirlik, destekleniyorsa kilitleme, sürümleme ve test edilmiş kurtarma politikası sunan bir uzak backend seçin. Durumu okuyabilenleri sırları da okuyabilir kabul edin; uzak durum tüketicileri yalnızca çıktıları kullansalar bile çoğu zaman durumun tamamına erişebilir. Kaydedilmiş planları ve JSON dışa aktarımlarını da durum kadar dikkatle koruyun; CI çıktıları, loglar, yedekler, eski nesne sürümleri ve saklama politikalarını hesaba katın. Backend kimlik bilgilerini, yerel backend üstverisine veya planlara kaydedilebilecek yapılandırma ya da `-backend-config` değerlerine koymayın; bunun yerine backend'in desteklediği kimlik doğrulama yöntemini kullanın. Bkz. [uzak durum güvenliği](https://developer.hashicorp.com/terraform/language/state/sensitive-data) ve [backend genel bakışı](https://developer.hashicorp.com/terraform/language/backend).

İşiniz bittiğinde yalnızca laboratuvar dizinindeyken test kaynağını ve yerel dosyaları kaldırın:

```bash
terraform destroy -input=false -auto-approve
unset TF_VAR_demo_secret
rm -f demo.plan terraform.tfstate terraform.tfstate.backup
```

Destroy bir kaynağın kaldırıldığını bildirmelidir. Terraform 1.15.8 ile denediğimizde, girdi ve kök çıktı hassas olarak işaretlenmesine rağmen destroy planı sahte işaretleyiciyi `terraform_data.demo.output` alanında gösterdi. Kaynak alanları ve provider davranışı, kök çıktının hassaslık işaretinden bağımsız olarak değeri açığa çıkarabilir; bu nedenle laboratuvarda asla gerçek sır kullanmayın. Destroy geçmiş yedeklerin, plan kopyalarının, uzak sürümlerin, logların veya harici sistemlerdeki sırların silindiğini garanti etmez. Laboratuvar kopyalarını saklama kurallarınıza göre kaldırın. Gerçek bir kimlik bilgisi açığa çıktıysa yalnızca silmeye güvenmeyin; bilgiyi iptal edin veya değiştirin ve tüm kopyaları araştırın.

---

## 🏁 Sonuç

Laboratuvar, hassas işaretinin yanlışlıkla görüntülenmeyi azalttığını, aynı değerin ise durum ve kaydedilmiş planda bulunabildiğini gösteriyor. Veri akışının tamamı izin verdiğinde geçici girdileri ve desteklenen yalnızca yazılabilir argümanları kullanın; kalan tüm dosyaları gizli kabul edin.
