---
title: 'Terraform Import Blocks ile Mevcut Kaynakları State’e Alma'
publishedDate: '2026-09-27'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Mevcut bir AWS S3 bucket’ını Terraform’da tanımlayıp import block ile state’e alın, planı inceleyin ve istemeden altyapı değişikliği yapmaktan kaçının.'
thumbnail: '/images/terraform-import-existing-resources-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: terraform
    name: Terraform
    color: green
  - id: infrastructure-as-code
    name: Kod Olarak Altyapı
    color: brown
  - id: testing
    name: Test
    color: orange
---

Bir konsoldan, başka bir ekipten veya eski bir araçtan oluşturulmuş altyapıyı da Terraform ile yönetebilirsiniz. Import block, mevcut bir nesneyi yapılandırmadaki kaynak adresine bağlar ve uygulanmadan önce `terraform plan` ile önerilen state değişikliğini görmenizi sağlar. Bu anlatım, zaten sahip olduğunuz bir S3 bucket’ını içe aktarır; import işlemi sırasında bucket oluşturmaz veya değiştirmez.

## 🌟 Neler Öğreneceksiniz?

Terraform hem kaynak yapılandırmasına hem de state girdisine ihtiyaç duyar. `import` block, mevcut provider nesnesinin hangi Terraform adresine ait olduğunu bildirir. İçe aktarma, nesnenin tüm ayarları için eksiksiz bir yapılandırma oluşturmaz. Bu nedenle sonraki değişiklikleri uygulamadan önce planı dikkatle inceleyip kaynak tanımını canlı ayarlarla eşleştirmek gerekir.

## 📋 Gereksinimler

- Yapılandırma tabanlı import block’ları destekleyen Terraform CLI.
- Bucket’ı inceleme ve Terraform state’ini yazma izni olan AWS CLI kimlik bilgileri veya yapılandırılmış başka bir AWS kimlik bilgisi kaynağı.
- İçe aktarma yetkinizin bulunduğu mevcut bir S3 bucket.
- Bu altyapı için onaylanmış backend veya yerel state konumu. State hassas metadata içerebilir; herkese açık bir depoya koymayın.

`terraform version` çalıştırıp ortamınız için onaylanmış yöntemle AWS kimliğinizi doğrulayın. Kimlik bilgilerini yapılandırma dosyasına yapıştırmayın.

## 🛠️ Adım 1: Mevcut Kaynağı Tanımlayın

Örnek bucket adını sahibi olduğunuz bir bucket ile değiştirin. Kaynak adı Terraform adres etiketidir; bucket adı ise provider nesnesi ve import kimliğidir.

```hcl filename="main.tf" {13-15,17-20}
terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

provider "aws" {
  region = "us-east-1"
}

resource "aws_s3_bucket" "logs" {
  bucket = "replace-with-an-existing-bucket-you-own"
}

import {
  to = aws_s3_bucket.logs
  id = "replace-with-an-existing-bucket-you-own"
}
```

AWS provider, `aws_s3_bucket` için import kimliği olarak bucket adını kullanır. İçe aktardığınız kaynak türünün [import dokümantasyonunu](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket#import) kontrol edin; diğer kaynaklarda ARN, sayısal ID veya birden fazla parçadan oluşan kimlik gerekebilir.

## 🛠️ Adım 2: Yapılandırmayı Başlatın ve Doğrulayın

Import planı oluşturmadan önce provider’ı başlatın ve Terraform’un yerel kontrollerini çalıştırın.

```bash
terraform init
terraform fmt -check
terraform validate
```

Beklenen sonuç: initialization AWS provider’ı seçer ve checksum değerlerini `.terraform.lock.hcl` dosyasına yazar; format ve validation hatasız tamamlanır. Gerçek bir projede ekip arkadaşlarının aynı provider build’ini kullanması için lock dosyasını commit edin.

## 🧪 Adım 3: Import Planını İnceleyin

State’i değiştirmeden önce kaydedilmiş bir plan oluşturup inceleyin. Yapılandırmadaki bucket adı ile import kimliği aynı mevcut bucket’ı göstermelidir.

```bash
terraform plan -out=import.tfplan
terraform show -no-color import.tfplan
```

Beklenen sonuç: plan `aws_s3_bucket.logs` adresinin import edileceğini belirtir. Yeni bucket oluşturma, mevcut bucket’ı değiştirme veya silme önerisi olmamalıdır. Terraform bir güncelleme, yeniden oluşturma ya da silme önerirse durun. Tekrar plan almadan önce provider’ın güncel kaynak şemasını kontrol edin ve gerçek bucket ayarlarını yansıtan yapılandırmayı ekleyin.

Korumalı bir ortamda kaydedilmiş planları özel erişimli ve kısa ömürlü tutun. Normal terminal çıktısında maskelense bile plan dosyaları hassas değerler içerebilir.

## ▶️ Adım 4: Import Edin ve State Adresini Doğrulayın

Yalnızca import işlemini içeren planı inceleyip onayladıktan sonra aynı planı uygulayın. Bu işlem mevcut nesneyi Terraform state’ine kaydeder; bucket oluşturmaz.

```bash
terraform apply import.tfplan
terraform state show aws_s3_bucket.logs
terraform plan
```

Beklenen sonuç: `terraform state show`, içe aktarılan bucket’ı `aws_s3_bucket.logs` adresinde gösterir. Yapılandırma yönetilen ayarları yansıtıyorsa yeni plan değişiklik olmadığını bildirmelidir. Terraform değişiklik önerirse herhangi bir şey uygulamadan önce değerleri canlı bucket ile karşılaştırın.

Import block, kaynağın yönetime nasıl alındığını belgelemek için yapılandırmada kalabilir. Nesne state’te bu adreste bulunduğunda sonraki planlar onu tekrar içe aktarmaz. Aynı uzak nesneyi değişiklik yapabilecek birden fazla Terraform adresine veya bağımsız state’e import etmeyin.

## 🛠️ Adım 5: Ayarları Eşleştirin ve State’i Koruyun

Yukarıdaki küçük kaynak bloğu bilerek bir başlangıç noktasıdır; tam bir güvenlik yapılandırması değildir. S3 versioning, şifreleme, lifecycle, public-access kontrolleri ve politikalar ayrı kaynaklar veya ilkelerle yönetilebilir. Canlı bucket’ı envanterleyin, bu Terraform modülünün hangi ayarlara sahip olacağına karar verin ve değişiklik planına izin vermeden önce eşleşen yapılandırmayı ekleyin.

Ekip ortamında erişim kontrollü, sürümlü veya kurtarılabilir ve destekleniyorsa kilitleme sağlayan bir remote backend kullanın. `apply` yetkisini gözden geçirin, state yedeklerini koruyun ve desteklenen gizli değer referansları varken secret’ları kaynak argümanlarına yazmayın. [Terraform import rehberi](https://developer.hashicorp.com/terraform/language/import), bildirimsel import ve kaynak adreslerini açıklar.

---

## 🏁 Sonuç

Import block, mevcut bir provider nesnesini incelenebilir bir plan üzerinden Terraform adresine bağlar. Import state’i günceller; sonraki planlar ise yapılandırmayı uzak ayarlarla uzlaştırır. Üretimde kullanmadan önce ekibin yöneteceği tüm ayarları envanterleyin, planda istenmeyen değişiklik olmadığını doğrulayın ve oluşan state’i korumalı, kurtarılabilir bir backend’de saklayın.
