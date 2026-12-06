---
title: 'Terraform Provider Alias ile Birden Fazla Hesap ve Bölgeyi Yönetme'
publishedDate: '2026-09-26'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Farklı AWS hesapları ve bölgeleri için provider alias yapılandırın, hedef role geçin ve salt okunur Terraform data source’larıyla kimlikleri doğrulayın.'
thumbnail: '/images/terraform-provider-alias-multiple-accounts-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: terraform
    name: Terraform
    color: green
  - id: infrastructure-as-code
    name: Kod Olarak Altyapı
    color: brown
  - id: security
    name: Güvenlik
    color: yellow
---

Tek bir Terraform yapılandırması birden fazla AWS bölgesindeki veya hesabındaki kaynakları yönetebilir. Provider alias’ları her hedefi açık hale getirir; ancak alias tek başına kimliği değiştirmez: hesabı kimlik bilgileri ve role geçişi, bölgesel endpoint’i ise provider’ın `region` ayarı belirler. Bu öğreticide ikinci bir hesap ve bölge yapılandırıp kaynak oluşturmadan iki kimliği de doğrulayacaksınız.

## 🌟 Neler Oluşturacaksınız?

Varsayılan `aws` provider, normal AWS kimlik bilgisi zincirinizde sağlanan kimliği kullanır. Alias verilen provider farklı bir bölgeye yönelir ve hedef hesapta bir role geçer. İki `aws_caller_identity` data source’u, her yapılandırmanın hangi hesaba eriştiğini gösterir. Bu salt okunur kontrol, çok hesaplı bir modüle kaynak eklemeden önce yararlı bir güvenlik adımıdır.

## 📋 Gereksinimler

- Terraform CLI ve çalışma dizininde başlatılmış AWS provider.
- Onaylanmış bir role veya kısa ömürlü CLI oturumu gibi kaynak hesap için yapılandırılmış AWS kimliği.
- Hedef hesap ID’si ve kaynak kimliğin assume edebildiği IAM role ARN’i. Hedef role trust policy’si de kaynak principal’a güvenmelidir.
- Her iki bağlamda da AWS STS `GetCallerIdentity` çağrısı yapma izni.

Access key’leri Terraform dosyalarına koymayın. Kurumunuzun onayladığı kimlik bilgisi zincirini kullanın ve plan almadan önce shell’inizin hangi AWS kimliğini kullandığını doğrulayın.

## 🛠️ Adım 1: Varsayılan ve Alias Provider’ları Yapılandırın

Varsayılan provider, yapılandırılmış kaynak kimlik bilgileriyle `us-east-1` bölgesine gider. `eu_secondary` alias’ı başka bir hesaptaki role geçer ve `eu-west-1` bölgesini hedefler. Hesap ID’si ve role adı secret değil, girdi değerleridir; kimlik doğrulama yine kaynak kimlik bilgisi zincirinden yapılır.

```hcl filename="main.tf"
terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

variable "secondary_account_id" {
  type        = string
  description = "AWS account ID that hosts the secondary environment."
}

variable "terraform_role_name" {
  type        = string
  description = "IAM role name that the source identity can assume."
  default     = "TerraformDeployment"
}

provider "aws" {
  region = "us-east-1"
}

provider "aws" {
  alias  = "eu_secondary"
  region = "eu-west-1"

  assume_role {
    role_arn     = "arn:aws:iam::${var.secondary_account_id}:role/${var.terraform_role_name}"
    session_name = "terraform-eu-secondary"
  }
}

data "aws_caller_identity" "primary" {}

data "aws_caller_identity" "secondary" {
  provider = aws.eu_secondary
}

output "primary_account_id" {
  value = data.aws_caller_identity.primary.account_id
}

output "secondary_account_id" {
  value = data.aws_caller_identity.secondary.account_id
}
```

Hesap ID’sini yerel, takip edilmeyen bir değişken dosyasından veya ekibinizin onayladığı Terraform değişken mekanizmasından verin:

```hcl filename="terraform.tfvars"
secondary_account_id = "222222222222"
```

Depo politikanız ortam değerlerinin commit edilmesini yasaklıyorsa bunları commit etmeyin. AWS provider’ın [assume-role yapılandırması](https://registry.terraform.io/providers/hashicorp/aws/latest/docs#assume-role-configuration), role ARN’i ve isteğe bağlı oturum ayarlarını açıklar.

## 🧪 Adım 2: Her İki Provider Kimliğini Doğrulayın

Provider yapılandırmasını başlatıp doğrulayın, ardından plan alın. Data source’lar salt okunur kimlik çağrıları yapar; AWS kaynağı oluşturmaz veya değiştirmez.

```bash
terraform init
terraform fmt -check
terraform validate
terraform plan
terraform apply
terraform output primary_account_id
terraform output secondary_account_id
```

Beklenen sonuç: plan iki caller identity değerini okur ve yönetilen kaynak değişikliği önermez. Yalnızca data source içeren bu yapılandırmayı apply etmek AWS kaynağı oluşturup değiştirmeden çıktıları Terraform state’ine kaydeder. Primary çıktısı kaynak hesapla, secondary çıktısı ise `secondary_account_id` ile eşleşmelidir. `main.tf` içinde bölgeler ayrı yapılandırılır; hesap kimliği kontrolü bölgedeki servis kullanılabilirliğini kanıtlamaz.

Terraform role geçemiyorsa kaynak kimlik bilgilerinin geçerli olduğunu, çağıranın `sts:AssumeRole` izni bulunduğunu, hedef role trust policy’sinin çağırana izin verdiğini ve hesap ID’si ile role adının doğru olduğunu kontrol edin. Test geçsin diye role politikasını gereksiz yere genişletmeyin.

## 🛠️ Adım 3: Kaynağı veya Child Module’ü Alias’a Yönlendirin

Root module’e AWS kaynağı eklerken alias’ı açıkça seçin. Bu örnek provider atamasını gösterir; globally unique bir bucket adı kullanın ve herhangi bir kaynak oluşturmadan önce planı inceleyin.

```hcl filename="secondary-resource.tf"
resource "aws_s3_bucket" "secondary_logs" {
  provider = aws.eu_secondary
  bucket   = "replace-with-a-globally-unique-name"
}
```

Bir child module’ün varsayılan AWS provider olarak alias’ı kullanmasını istiyorsanız açıkça aktarın:

```hcl filename="module.tf"
module "eu_storage" {
  source = "./modules/storage"

  providers = {
    aws = aws.eu_secondary
  }
}
```

Provider yapılandırmaları alias aracılığıyla child module’e otomatik aktarılmaz. Child module gerekli provider kaynağını tanımlamalı, çağıran module ise child’ın `aws` provider’ını `aws.eu_secondary` ile eşlemelidir. HashiCorp’un [provider yapılandırması dokümantasyonu](https://developer.hashicorp.com/terraform/language/modules/develop/providers), provider kalıtımını ve alias’ları açıklar.

## 🛠️ Adım 4: Hesap Sınırlarını Açık Tutun

Bağımsız provider yapılandırması gereken her hesap-bölge kombinasyonu için ayrı alias kullanın. `prod_eu` veya `shared_services` gibi açıklayıcı adlar seçin; hangi provider’ın varsayılan olduğuna güvenmeyin.

Üretimde kısa ömürlü kimlik bilgileri ve en az yetkili roller kullanın, hedef hesap ID’lerini incelemede görünür tutun ve plan çıktısında her kaynağın hangi provider’ı kullandığını denetleyin. Provider alias bir yetkilendirme sınırı değildir: çalıştırmanın neler yapabileceğini IAM politikaları, trust ilişkileri, state erişimi ve inceleme kontrolleri belirler.

---

## 🏁 Sonuç

Provider alias’ları çok hesaplı ve çok bölgeli hedefleri yapılandırmada açık hale getirir. Varsayılan provider ve alias farklı bölgeleri kullanabilir; kaynak kimlik bilgileri ve trust policy izin verdiğinde `assume_role` hedef hesapta rol seçebilir. Üretim kaynakları eklemeden önce salt okunur data source’larla her kimliği doğrulayın, provider sürümlerini lock dosyasıyla sabitleyin ve her hedef hesap için plan incelemesi zorunlu olsun.
