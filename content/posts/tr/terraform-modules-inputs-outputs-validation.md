---
title: 'Terraform Modülleri: Girdiler, Çıktılar ve Doğrulama'
publishedDate: '2026-11-23'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Türlenmiş girdiler, doğrulama ve çıktılar içeren providersız bir Terraform alt modülü kurun; kök modülden çağırıp arayüzünü güvenle doğrulayın.'
thumbnail: '/images/terraform-modules-inputs-outputs-validation-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: 'terraform'
    name: 'Terraform'
    color: 'green'
  - id: 'infrastructure-as-code'
    name: 'Kod Olarak Altyapı'
    color: 'brown'
---

Bir Terraform modülü, dosyaları yalnızca bir alt dizine taşımakla değil, tekrarlanan bir yapılandırmaya açık bir arayüz kazandırmakla fayda sağlar. Bu rehberde servis adı, ortam ve metin etiketleri alan; girdilerini doğrulayıp standart bir ad ve birleştirilmiş etiketler döndüren küçük bir alt modül oluşturacağız. Örnek provider veya bulut hesabı kullanmadığından, altyapı oluşturmadan modül sözleşmesini inceleyebilirsiniz.

## 🌟 Neler Öğreneceksiniz

Kök modül ile yerel alt modülü ayıracak, tür kısıtları ve doğrulama kuralları içeren girdi değişkenleri tanımlayacak, seçtiğiniz değerleri çıktılarla dışarı açacaksınız. Ayrıca geçerli bir plan çalıştırıp geçersiz bir ortam değeri vererek Terraform'un anlaşılır bir hatayla işlemi durdurduğunu göreceksiniz.

## 📋 Gereksinimler

- `terraform` komutunun kullanılabildiği bir Terraform CLI kurulumu; örnek, standart Terraform 1.x dil özelliklerini kullanır.
- POSIX uyumlu bir kabuğa sahip terminal.
- Bulut kimlik bilgisi veya provider eklentisi gerekmez. Yapılandırmada kaynak bulunmaz; yalnızca `apply` sırasında yerel bir durum dosyası yazılır.

## 🛠️ Adım 1: Kök ve Alt Modül Dizinlerini Oluşturun

Terraform komutlarını çalıştırdığınız dizin kök modüldür. Bu yapılandırmadaki `module` bloğu alt modülü çağırır. Daha sonra oluşacak yerel durum dosyasının başka bir projeyle karışmaması için yeni ve boş bir dizinde başlayın.

```bash
mkdir -p terraform-modules-lab/modules/service-labels
cd terraform-modules-lab
```

Dizin yapısı şöyle olacak:

```text
terraform-modules-lab/
├── main.tf
├── outputs.tf
├── variables.tf
└── modules/
    └── service-labels/
        ├── main.tf
        ├── outputs.tf
        └── variables.tf
```

Terraform, bir modül dizinindeki tüm `.tf` dosyalarını birlikte yükler. `main.tf` ve `variables.tf` gibi dosya adları zorunlu değildir; arayüzü bulmayı kolaylaştıran birer teamüldür.

## 🛠️ Adım 2: Alt Modülün Sözleşmesini Tanımlayın

Alt modül, girdi gereksinimlerinin sahibidir. Tür kısıtları yanlış biçimdeki değerleri reddeder; doğrulama blokları ise yalnızca türle anlatılamayan kuralları uygular. Aşağıdaki üç dosyayı `modules/service-labels/` dizinine kaydedin.

```hcl filename="variables.tf"
variable "service_name" {
  description = "Üretilen adda kullanılacak küçük harfli servis tanımlayıcısı."
  type        = string

  validation {
    condition = (
      length(var.service_name) >= 2 &&
      length(var.service_name) <= 32 &&
      can(regex("^[a-z][a-z0-9-]*[a-z0-9]$", var.service_name))
    )
    error_message = "service_name 2-32 karakter olmalı; küçük harf, rakam veya tire içermeli, harfle başlamalı ve harf ya da rakamla bitmelidir."
  }
}

variable "environment" {
  description = "Üretilen adda ve etiketlerde kullanılacak dağıtım ortamı."
  type        = string

  validation {
    condition     = contains(["dev", "staging", "prod"], var.environment)
    error_message = "environment şu değerlerden biri olmalıdır: dev, staging, prod."
  }
}

variable "tags" {
  description = "Standart servis etiketleriyle birleştirilecek ek metin etiketleri."
  type        = map(string)
  default     = {}
}
```

Boş bir `tags` haritası kullanışlı bir varsayılandır; çağıran taraf isteğe bağlı üstveriyi atlayabilir. Alt modül doğrulanmış girdilerinden değerler türetir; herhangi bir kaynak oluşturmaz ve bu değerlerin bir bulut nesnesine uygulandığını iddia etmez.

```hcl filename="main.tf"
locals {
  resource_name = "${var.service_name}-${var.environment}"
  tags = merge(var.tags, {
    Service     = var.service_name
    Environment = var.environment
  })
}
```

```hcl filename="outputs.tf"
output "resource_name" {
  description = "Çağıranın yönettiği bir kaynak için standartlaştırılmış ad."
  value       = local.resource_name
}

output "tags" {
  description = "Çağıranın etiketleri ile standart servis etiketlerinin birleşimi."
  value       = local.tags
}
```

Çağıran taraf `Service` veya `Environment` anahtarı verirse, `merge` çağrısına sonradan eklenen haritadaki değer öncelikli olur. Böylece diğer çağıran etiketleri korunurken standart değerler sabit kalır.

## 🛠️ Adım 3: Alt Modülü Kök Modülden Çağırın

Varsayılanları kök modül belirler ve girdilerin nasıl bağlanacağını seçer. Modül kaynağı, göreli bir yol olan `./modules/service-labels` biçiminde yazılır. Yerel modül kaynaklarında `version` argümanı kullanılmaz. Aşağıdaki kök dosyaları `modules/` dizininin yanına kaydedin.

```hcl filename="variables.tf"
variable "service_name" {
  description = "Alt modüle aktarılacak servis tanımlayıcısı."
  type        = string
  default     = "orders-api"
}

variable "environment" {
  description = "Alt modüle aktarılacak dağıtım ortamı."
  type        = string
  default     = "staging"
}

variable "tags" {
  description = "Alt modüle aktarılacak ek üstveri."
  type        = map(string)
  default = {
    owner = "platform"
  }
}
```

```hcl filename="main.tf"
module "service_labels" {
  source = "./modules/service-labels"

  service_name = var.service_name
  environment  = var.environment
  tags         = var.tags
}
```

Modül çağrısı, çağıran ifadeleri alt modül değişkenlerine bağlar. Bu açık eşleme modülün girdi sınırıdır; alt modül kök modülde tanımlanan değişkenleri kendiliğinden devralmaz. Modül yapısı ve kaynak kuralları için [HashiCorp modül genel bakışına](https://developer.hashicorp.com/terraform/language/modules) ve [module bloğu başvurusuna](https://developer.hashicorp.com/terraform/language/block/module) bakın.

```hcl filename="outputs.tf"
output "resource_name" {
  description = "service_labels alt modülünün hesapladığı ad."
  value       = module.service_labels.resource_name
}

output "effective_tags" {
  description = "service_labels alt modülünün hesapladığı etiketler."
  value       = module.service_labels.tags
}
```

Alt modül çıktısına `module.<blok etiketi>.<çıktı adı>` biçiminde erişilir. Çağıran modül kendi çıktısını tanımlamadıkça veya değeri başka bir ifadede kullanmadıkça bu değerler onun dışına açılmaz.

## 🧪 Adım 4: Biçimlendirin, Doğrulayın ve Planı İnceleyin

Kontrolleri kök modül dizininde çalıştırın. Başlatma, yerel modül bağımlılığını kaydeder; `-backend=false` bu deneyi yapılandırılmış bir uzak backend'den bağımsız tutar. Örnekte provider veya kaynak bulunmadığından Terraform'un indireceği ya da oluşturacağı bir şey yoktur.

```bash
terraform fmt -recursive
terraform init -backend=false
terraform validate
terraform plan -input=false
```

Biçimlendirme, HCL'yi başka şekilde değiştirmeden tamamlanmalı; başlatma başarıyla bitmeli ve doğrulama yapılandırmanın geçerli olduğunu söylemelidir. Planda kaynak ekleme, güncelleme veya silme olmamalıdır. Hesaplanan çıktı değerleri gösterilebilir; kaynak bloğu bulunmadığından bulut altyapısı oluşturma önerisi çıkmamalıdır.

Çıktıları laboratuvarın yerel durumuna kaydetmek için kaynak oluşturmayan yapılandırmayı uygulayın, ardından değerleri inceleyin:

```bash
terraform apply -input=false -auto-approve
terraform output
```

Uygulama özeti `0 added, 0 changed, 0 destroyed` göstermelidir. Çıktıda `resource_name = "orders-api-staging"` ve `owner = "platform"`, `Service = "orders-api"`, `Environment = "staging"` değerlerini içeren bir `effective_tags` haritası görmelisiniz.

## 🧪 Adım 5: Doğrulamayı Deneyin ve Arayüzü Yeniden Kullanın

Geçersiz girdinin altyapı değişikliğinden önce reddedilmesi, modül sözleşmesini korumayı kolaylaştırır. Alt modülün ortam kuralını denemek için kök değeri geçersiz bir değerle değiştirin:

```bash
terraform plan -input=false -var='environment=qa'
```

Terraform sıfırdan farklı bir kodla çıkmalı ve alt modülden `environment` değerinin `dev`, `staging` veya `prod` olması gerektiğini belirten mesajı göstermelidir. Plan durum dosyasını değiştirmez. `-var='environment=prod'` ile yeniden çalıştırarak geçerli değeri kullanabilir veya kök modülün varsayılanına dönmek için `-var` seçeneğini kaldırabilirsiniz.

Adlandırma sınırını da deneyin:

```bash
terraform plan -input=false -var='service_name=Orders API'
```

Alt modülün doğrulaması boşluk ve büyük harfleri reddetmelidir. `orders-api` gibi bir değer geçerlidir. Tür kısıtları ve doğrulama blokları için [HashiCorp girdi değişkenleri kılavuzuna](https://developer.hashicorp.com/terraform/language/values/variables) bakabilirsiniz.

Arayüz büyürken yalnızca çağıran tarafın kontrol etmesi gereken davranışlar için girdi ekleyin; varsayılanları ve kısıtları belgeleyin, çıktıları ise çağıranların gerçekten kullandığı kararlı değerlerle sınırlı tutun. Yerel yol yerine Registry modülü kullanırken incelenmiş bir modül sürümü seçin ve bilinçli bir sürüm kısıtı belirtin. `source` veya kısıtı değiştirdikten sonra kurulu modülü güncellemek için `terraform init` çalıştırın. Kaynak ve sürüm davranışı [module bloğu başvurusunda](https://developer.hashicorp.com/terraform/language/block/module) açıklanır.

Bu laboratuvar altyapı oluşturmaz; ancak `terraform apply` yerel bir durum dosyası yazar. İşiniz bittiğinde yalnızca laboratuvar dizinindeyken bu dosyayı kaldırın:

```bash
rm -f terraform.tfstate terraform.tfstate.backup
```

---

## 🏁 Sonuç

Alt modül artık küçük ve açık bir API'ye sahip: türü belirlenmiş ve doğrulanmış girdiler modül bloğundan gelir; adlandırılmış çıktılar ise kök modülün dışarı açabileceği değerleri döndürür. Bu ayrım, hesaplamanın nasıl yapıldığını gizlemeden yeniden kullanımı ve incelemeyi kolaylaştırır. Paylaşılan bir modülü yayımlamadan önce geçerli ve geçersiz girdiler için otomatik testler ekleyin, uyumluluk beklentilerini belgeleyin ve provider'a özgü kaynakları yalıtılmış bir ortamda değerlendirin.
