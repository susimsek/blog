---
title: 'Terraform’da Dinamik Bloklar ve İç İçe Yapılar'
publishedDate: '2026-12-01'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
summary: 'Türlenmiş girdiden iç içe Terraform blokları oluşturun ve AWS dinleyici kuralını yerel olarak sahte sağlayıcıyla test edin.'
thumbnail: '/images/terraform-dynamic-blocks-nested-structures-thumbnail.webp'
topics:
  - id: 'terraform'
    name: 'Terraform'
    color: 'green'
  - id: 'infrastructure-as-code'
    name: 'Kod Olarak Altyapı'
    color: 'brown'
---

İç içe blokları elle tekrarlamak, girdi büyüdükçe yapılandırmanın değiştirilmesini zorlaştırır. Terraform'un `dynamic` blokları, içeriklerini tek yerde tutarak koleksiyonlardan sağlayıcının tanımladığı blokları üretir.

## 🌟 Neler Oluşturacaksınız?

Bir dış `action` bloğu ve iç içe `target_group` bloklarıyla ağırlıklı bir AWS Application Load Balancer dinleyici kuralı tanımlayacaksınız. Sahte sağlayıcı yapılandırmayı yerel olarak test eder; örnek yük dengeleyici oluşturmaz veya trafik göndermez.

## 📋 Gereksinimler

- Terraform CLI 1.7 veya üzeri; örnek 1.15.8 ile kontrol edildi. Sağlayıcıyı taklit etmek için Terraform 1.7 veya üzeri gerekir.
- Sabitlenmiş `hashicorp/aws` sağlayıcısının `5.100.0` sürümünü `terraform init` ile indirmek için internet erişimi.
- Bir kabuk ve boş bir çalışma dizini. Sahte sağlayıcı testi için AWS hesabı veya kimlik bilgisi gerekmez.

## 🛠️ Adım 1: Yapılandırmayı Tanımlayın

Yeni bir dizin oluşturup içine girin ve aşağıdaki içeriği `main.tf` olarak kaydedin.

:::warning
Örnek ARN'ler sözdizimi geçerli yer tutuculardır, gerçek kaynak değildir. Bunlarla AWS üzerinde `terraform apply` çalıştırmayın.
:::

```hcl filename="main.tf"
terraform {
  required_version = ">= 1.7.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "= 5.100.0"
    }
  }
}

variable "routes" {
  type = map(object({
    targets = list(object({
      arn    = string
      weight = number
    }))
  }))

  default = {
    primary = {
      targets = [
        { arn = "arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/stable/1111111111111111", weight = 80 },
        { arn = "arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/canary/2222222222222222", weight = 20 }
      ]
    }
  }

  validation {
    condition = length(var.routes) == 1 && alltrue([
      for route in values(var.routes) : length(route.targets) >= 2 && length(route.targets) <= 5 && alltrue([
        for target in route.targets : target.weight >= 0 && target.weight <= 999 && floor(target.weight) == target.weight
      ])
    ])
    error_message = "Provide one route with two to five targets and integer weights from 0 to 999."
  }
}

resource "aws_lb_listener_rule" "example" {
  listener_arn = "arn:aws:elasticloadbalancing:us-east-1:123456789012:listener/app/demo/1111111111111111/2222222222222222"
  priority     = 100

  dynamic "action" {
    for_each = var.routes
    iterator = route
    content {
      type = "forward"

      forward {
        dynamic "target_group" {
          for_each = route.value.targets
          iterator = target
          content {
            arn    = target.value.arn
            weight = target.value.weight
          }
        }
      }
    }
  }

  condition {
    host_header {
      values = ["example.com"]
    }
  }
}

output "configured_weights" {
  value = flatten([
    for action in aws_lb_listener_rule.example.action : [
      for forward in action.forward : [
        for target in forward.target_group : target.weight
      ]
    ]
  ])
}
```

Dıştaki `route.value` bir rotayı, içteki `target.value` ise onun `targets` listesindeki bir öğeyi tutar. Açık yineleyici adları seviyelerin karışmasını önler. Örnek her zaman birer tane gerektirdiğinden sabit `forward` ve `condition` blokları doğrudan yazılmıştır. Girdi doğrulaması öğretici bir kısıttır; AWS kotalarının, ARN'lerin varlığının veya kullanılabilir trafik ağırlıklarının tam kontrolü değildir.

`dynamic`, rastgele öznitelikler veya `lifecycle` gibi meta argümanlar değil, sağlayıcı şemasının desteklediği iç bloklar üretir. Kaynak seviyesindeki `for_each` ise ayrı kaynak örnekleri oluşturur. İsteğe bağlı tek bir iç blok için null olabilen bir nesneyle `var.setting[*]` sıfır veya bir blok üretir. [Dinamik bloklar](https://developer.hashicorp.com/terraform/language/expressions/dynamic-blocks) ve [splat ifadeleri](https://developer.hashicorp.com/terraform/language/expressions/splat) belgelerine bakın.

## 🧪 Adım 2: Blokları Yerel Olarak Test Edin

Bu testi aynı dizine `routes.tftest.hcl` adıyla kaydedin. Test, hem üretilen ağırlıkları hem de boş girdinin reddedildiğini kontrol eder. `mock_provider`, AWS çağrılarını yalnızca bu test çalışmaları için taklit eder.

```hcl filename="routes.tftest.hcl"
mock_provider "aws" {}

run "generates_targets" {
  command = plan

  assert {
    condition     = toset(output.configured_weights) == toset([80, 20]) && length(output.configured_weights) == 2
    error_message = "Expected two target groups with weights 80 and 20."
  }
}

run "rejects_empty_routes" {
  command = plan

  variables {
    routes = {}
  }

  expect_failures = [var.routes]
}
```

Her iki dosyanın bulunduğu dizinde şu komutları çalıştırın:

```bash
terraform init
terraform fmt -check
terraform validate
terraform test
```

`validate` başarılı olmalı ve `terraform test`, `2 passed, 0 failed` bildirmelidir. İlk test çıktı değerlerini kontrol eder; ikincisi yalnızca girdi doğrulaması boş haritayı reddettiğinde geçer. Başka bir geçerli girdiyi denemek için `routes` varsayılanını değiştirin veya bir teste `variables` bloğu ekleyin. Geçersiz ağırlık veya hedef sayısı doğrulamada başarısız olmalıdır. Başlatma başarısızsa ağ erişimini ve sağlayıcı kurulum ayarlarını kontrol edin; şema hataları genellikle yanlış yazılmış bir bloktan veya farklı bir sağlayıcı sürümünden kaynaklanır.

## 🛠️ Adım 3: Sınırları Anlayın ve Temizleyin

[AWS sağlayıcı başvurusu](https://registry.terraform.io/providers/hashicorp/aws/5.100.0/docs/resources/lb_listener_rule) gerçek kural şemasını açıklar. Sahte testler AWS izinlerini, dinleyici ve hedef grupların varlığını, kotaları, ağı, trafik dağılımını veya maliyetleri doğrulamaz. Gerçek dağıtım için mevcut ve uyumlu bir dinleyici ile hedef gruplar, gerçek ARN'ler, yapılandırılmış AWS sağlayıcısı, en az yetkili kimlik bilgileri, incelenmiş plan ve uygun bir durum arka ucu gerekir. Kimlik bilgilerini veya hassas değerleri örnek girdilere koymayın: Terraform durum ve plan dosyaları hassas veriler içerebilir.

Test yalıtılmış sahte durum kullanır ve `terraform destroy` gerektirmez. İşiniz bitince örnek dizininden çıkın; artık gerekmiyorsa `.terraform` ve `.terraform.lock.hcl` dahil bu dizini silin. Gerçek altyapıyı temizlemek için durum dosyasını silmeyin; bunun yerine incelenmiş bir yok etme süreci kullanın.

---

## 🏁 Sonuç

Dıştaki bir yineleyici, sağlayıcının yapısını tekrarlamadan iç içe dinamik bloklara değer sağlayabilir. Sahte test üretilen yapılandırmayı yerel olarak doğrular; dağıtımdan önce gerçek dinleyiciyi, izinleri ve yönlendirmeyi ayrıca kontrol edin.
