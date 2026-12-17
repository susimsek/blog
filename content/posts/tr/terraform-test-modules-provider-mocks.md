---
title: 'Terraform Modüllerini terraform test ve Sahte Provider’larla Test Etme'
publishedDate: '2026-08-03'
category:
  id: programming
  name: Programlama
updatedDate: '2026-11-30'
summary: 'Terraform modüllerini fmt, validate, plan, terraform test ve sahte provider’larla sınayın; hızlı kontrolleri kimlik bilgili entegrasyonlardan ayırıp temizliği güvenceye alın.'
thumbnail: '/images/terraform-test-modules-provider-mocks-thumbnail.webp'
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

Terraform yapılandırmaları çalıştırılabilir altyapı planlarıdır; bu nedenle yalnızca sözdizimi kontrolü, bir modülün girdilerini doğru kullandığını kanıtlamaz. Bu rehberde küçük bir S3 bucket modülü oluşturup Terraform’un yerleşik test çatısı ve sahte AWS provider ile planını sınayacağız. Ayrıca biçimlendirme, doğrulama, plan ve gerçek provider entegrasyon testlerinin iş akışındaki yerini göstereceğiz.

## 🌟 Neleri Test Edeceğiz

Kimlik bilgileri veya bulut hesabı devreye girmeden önce modül davranışını hızlı ve tekrarlanabilir testlerle denetleyin. Davranış gerçek bir provider’a ya da servise bağlıysa ayrı bir entegrasyon aşaması ekleyin.

- `terraform fmt`, HCL biçimlendirmesinin tutarlı olup olmadığını denetler.
- `terraform validate`, başlatma sonrasında yapılandırmanın yapısını ve türlerini doğrular.
- `terraform test`, `.tftest.hcl` dosyalarındaki doğrulamaları çalıştırır.
- `mock_provider`, bulut API çağrısı yapmadan öngörülebilir provider davranışı sağlar.
- Gerçek `terraform plan` veya `apply` ise kimlik bilgisi gerektiren ayrı bir kontroldür.

Sahte testler AWS’nin bir kaynağı kabul ettiğini, izinlerin yeterli olduğunu veya API’nin beklendiği gibi davrandığını kanıtlamaz. Modülün riskine göre bu sınırlar için en az bir kontrollü entegrasyon testi bulundurun.

## 📋 Gereksinimler

Örnek, provider mocking özelliğinin eklendiği Terraform 1.7 veya üzerini gerektirir. Terraform’u kurun, bir kabuk kullanın ve AWS provider eklentisini indirmek için ağa erişiminiz olsun. Sahte testi çalıştırmak için AWS hesabına veya kimlik bilgilerine gerek yoktur.

Terraform root modülü, kaynaklar, değişkenler ve çıktılar konusunda temel bilgi beklenir. Test dilinin ayrıntıları için [Terraform testleri](https://developer.hashicorp.com/terraform/language/tests), sahte provider ve üretilen değerler için [Mock provider’lar](https://developer.hashicorp.com/terraform/language/tests/mocking) belgelerine bakın.

## 🛠️ Adım 1: Test Edilecek Küçük Bir Modül Oluşturun

Girdiden yapılandırmaya giden ilişkiyi kolayca doğrulayabileceğiniz bir kaynakla başlayın. Boş bir dizinde `main.tf` dosyasını oluşturun:

```hcl
terraform {
  required_version = ">= 1.7.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = "us-east-1"
}

variable "bucket_name" {
  type        = string
  description = "Örnek S3 bucket'a verilecek ad."
}

resource "aws_s3_bucket" "example" {
  bucket = var.bucket_name

  tags = {
    ManagedBy = "Terraform"
  }
}

output "bucket_name" {
  value = aws_s3_bucket.example.bucket
}
```

Örnek, AWS provider’ı 5.x uyumlu aralığa sabitler; `terraform init` seçilen sürümü `.terraform.lock.hcl` dosyasına kaydeder. Yerel ve CI çalıştırmalarının aynı provider sürümünü kullanması için bu kilit dosyasını commit edin. Gerçek bir modülde desteklediğiniz sürümlere uygun aralığı seçin.

## 🛠️ Adım 2: Sahte Provider ile Test Yazın

Testi `tests/bucket.tftest.hcl` yoluna koyun. Terraform, root dizindeki ve varsayılan `tests` dizinindeki `.tftest.hcl` dosyalarını bulur. `mock_provider "aws" {}` çalıştırmanın canlı bir AWS provider’ı yapılandırmasını önler; doğrulama ise planlanan kaynaktan gelen değeri kontrol eder.

```hcl filename="bucket.tftest.hcl" {1,4,11}
mock_provider "aws" {}

run "istenen_bucket_adini_kullanir" {
  command = plan

  variables {
    bucket_name = "example-test-bucket"
  }

  assert {
    condition     = aws_s3_bucket.example.bucket == "example-test-bucket"
    error_message = "Bucket, yapılandırılan bucket_name değerini kullanmalı."
  }
}
```

Bu test bilerek plan tabanlıdır: altyapı oluşturmadan yapılandırmayı denetler. Sahte provider’lar hesaplanan alanlar için örnek değerler üretebilir veya değerleri geçersiz kılabilir; ancak bu değerler test fikstürüdür, gerçek AWS API’sinin aynı yanıtı vereceğinin kanıtı değildir.

## 🧪 Adım 3: Testi Çalıştırın ve İki Sonucu da Kontrol Edin

Uzak bir backend’i başlatmadan modülü initialize edin; sonra doğrulama ve testi çalıştırın:

```sh
terraform init -backend=false
terraform validate
terraform test
```

Initialize adımı provider eklentisini indirir; doğrulama yapılandırmanın geçerli olduğunu bildirmelidir. Test bir başarılı çalıştırma ve sıfır hata ile tamamlanır. Çıktı metni Terraform sürümüne göre değişebilir, ancak çalıştırma adı başarılı görünmelidir.

Hata yolunu görmek için doğrulamadaki beklenen bucket adını geçici olarak `not-the-configured-name` yapıp `terraform test` komutunu yeniden çalıştırın. Terraform çalıştırmayı başarısız işaretlemeli, kendi `error_message` metnini göstermeli ve sıfırdan farklı çıkış kodu vermelidir. Ardından beklenen değeri geri alın. Bilerek bozuk bir beklentiyle hiç başarısız olmayan bir test, CI’ın gerçekten çalıştırdığını sandığınız komuta bağlı olmayabilir.

## 🧪 Adım 4: Statik Kontroller ve Plan Aşaması Ekleyin

Biçimlendirme ve doğrulama, test iddialarından farklı hata türlerini yakalar. Plan almadan önce biçimi yinelemeli olarak denetleyin, modülü başlatın ve doğrulayın:

```sh
terraform fmt -check -recursive
terraform init -backend=false -input=false
terraform validate
terraform test
```

Dosyalar biçimlendirme gerektiriyorsa `terraform fmt -check` sıfırdan farklı çıkar; dosyaları kendisi değiştirmez. `terraform validate` sözdizimini, referansları ve türleri denetler; ancak uzak servislere bağlanmaz ve dağıtımın başarılı olacağını doğrulamaz. `terraform test`, yukarıdaki sahte plan dahil test doğrulamalarını çalıştırır.

Planı provider kimlik bilgisi gerektiren veya uzaktaki verileri okuyan bir modüle ayrı bir iş olarak ekleyin. Kısa ömürlü kimlik bilgileri ve gözden geçirilmiş değişkenlerle çalıştırın. Örnek adı geçerli ve küresel olarak benzersiz bir bucket adıyla değiştirin; yukarıdaki test değişkeni bu ayrı plana değer sağlamaz:

```sh
terraform init -input=false
terraform plan -input=false -var='bucket_name=replace-with-a-unique-bucket-name' -out=tfplan
```

Bu aşamayı birim testi değil, kimlik bilgisi kullanan ortam kontrolü olarak değerlendirin. Plan provider’dan veri okuyabilir; hassas değerler loglara veya saklanan plan dosyalarına girebilir. Erişimi ve saklama süresini kısıtlayın; güvenilmeyen pull request kodlarına dağıtım kimlik bilgilerini vermeyin.

## ▶️ Adım 5: Gerçek Provider Entegrasyon Testlerini Ayırın

Mocking, yapılandırmanızın beklenen niyeti ifade edip etmediğini yanıtlar. Gerçek izinleri, provider API uyumluluğunu veya servis tarafındaki kısıtları doğrulayamaz. Bu sınırlar için özel bir test hesabı ya da izole proje, kapsamı sınırlı kimlik bilgileri, geçici kaynak adları ve açık harcama limitleri kullanın.

:::warning
Terraform test çatısı gerçek `apply` işlemleri çalıştırabilir. Varsayılan olarak `run` bloğu `command = apply` kullanır; test dosyası tamamlandıktan sonra Terraform oluşturduğu kaynakları silmeye çalışır. Temizlik başarısız olabilir; çıktıyı inceleyin ve elle temizlik prosedürünü hazır tutun. Apply tabanlı testleri üretim hesabında veya paylaşılan state dosyasında çalıştırmayın.
:::

Sahte birim tarzı testlerle gerçek provider testlerini CI’da birbirinden ayırın. Sahte testleri olağan değişikliklerde, entegrasyon testlerini ise gerekli kimlik bilgilerine ve temizlik takibine sahip korumalı bir işte çalıştırın. Böylece rutin geri bildirim hızlı kalırken gerçek provider davranışını sınayacak bir aşama da korunur.

---

## 🏁 Sonuç

`terraform fmt`, `terraform validate`, plan tabanlı `terraform test` ve sahte provider’lar modül değişiklikleri için tekrarlanabilir, hızlı bir geri bildirim döngüsü sağlar. Mock’ların kanıtlayamadığı davranışlar için gerçek provider testleri ekleyin; kimlik bilgilerini, state’i, maliyeti ve temizliği yalıtın. Üretim öncesinde modülü geçici bir hesapta çalıştırıp hem kaynakların oluştuğunu hem de silindiğini doğrulayın.
