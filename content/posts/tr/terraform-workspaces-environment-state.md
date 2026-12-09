---
title: 'Terraform Workspace’leri mi Ortamlar için Ayrı State’ler mi?'
publishedDate: '2026-07-25'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'CLI workspace’lerinin Terraform state’ini nasıl ayırdığını öğrenin; staging ve production laboratuvarı kurun, apply öncesi hedefi doğrulayın ve ayrı root kullanımını değerlendirin.'
thumbnail: '/images/terraform-workspaces-environment-state-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'terraform'
    name: 'Terraform'
    color: 'green'
  - id: 'infrastructure-as-code'
    name: 'Kod Olarak Altyapı'
    color: 'brown'
  - id: 'configuration'
    name: 'Yapılandırma'
    color: 'cyan'
---

Terraform CLI workspace’leri, tek bir yapılandırmanın birden fazla ve birbirinden ayrı state örneğini yönetmesini sağlar. Bu özellik kısa ömürlü önizleme ortamları veya birbirine benzeyen dağıtımlar için kullanışlı olabilir; ancak bağımsız kimlik bilgileri ya da güçlü bir güvenlik sınırı oluşturmaz. Bu rehberde küçük bir yerel laboratuvar kuracak, seçili workspace’e göre state’in nasıl değiştiğini doğrulayacak ve gerçek ortamlar için doğru ayrımı seçeceksiniz.

## 🌟 CLI Workspace Ne Değiştirir?

CLI workspace, geçerli Terraform yapılandırması ve backend ile ilişkili adlandırılmış bir state örneğidir. Yeni workspace, diğer workspace’in izlediği state’i görmeden başlar; buna rağmen iki workspace de aynı yapılandırma dosyalarını kullanır. Workspace seçmek Terraform’un okuyup güncelleyeceği state’i değiştirir, yapılandırma dizinini veya kullanılacak bulut kimlik bilgilerini kendiliğinden değiştirmez.

Başlangıçta silinemeyen `default` workspace’i bulunur. Bu CLI workspace’leri, HCP Terraform workspace özelliğiyle aynı şey değildir. Resmi kullanım alanları ve sınırlamalar için [Terraform CLI workspace kılavuzuna](https://developer.hashicorp.com/terraform/cli/workspaces) bakın.

:::warning
Aynı çalışma dizinindeki workspace’ler backend’i ve onun erişim denetimlerini paylaşır. Dolayısıyla workspace adı, ortamlar arasında güvenlik sınırı değildir.
:::

## 📋 Gereksinimler

- Terraform CLI 1.4 veya üzeri. Laboratuvar, bulut sağlayıcısı gerektirmeyen yerleşik `terraform_data` kaynağını kullanır.
- 4. Adımdaki korumalı komutu çalıştırmak için POSIX uyumlu kabuğu olan bir terminal.
- Yeni ve boş bir çalışma dizini. Örnek state’i yerel backend’de tutar, bulut kimlik bilgilerine ihtiyaç duymaz.
- Terraform yapılandırması, planlar ve state hakkında temel bilgi.

## 🛠️ Adım 1: Bulut Kaynağı Oluşturmayan Bir Yapılandırma Kurun

Boş dizinde `main.tf` adında bir dosya oluşturun. `terraform_data` kaynağı, seçili workspace’i state içine kaydeder; dışarıda bir altyapı kaynağı oluşturmaz.

```hcl filename="main.tf"
terraform {
  required_version = ">= 1.4.0"
}

resource "terraform_data" "environment" {
  input = {
    workspace = terraform.workspace
  }
}

output "active_workspace" {
  value = terraform.workspace
}

output "recorded_workspace" {
  value = terraform_data.environment.output.workspace
}
```

İki çıktı, seçili workspace’i görünür kılar ve o workspace’in kaynağında tutulan değeri gösterir. Yerleşik [`terraform_data` kaynağı](https://developer.hashicorp.com/terraform/language/resources/terraform-data), bir bulut sağlayıcısı yapılandırmadan kullanılabilir. Örnekte `backend` bloğu bulunmadığı için Terraform yerel backend’i kullanır. Mevcut bir projeye uyarlarken yalnızca bu laboratuvarı izlemek için projenin backend’ini değiştirmeyin veya yeniden başlatmayın.

## 🧪 Adım 2: Başlatın ve İki Workspace Oluşturun

Dizini başlatın, yapılandırmayı denetleyin ve adlandırılmış iki state örneği oluşturun:

```bash
terraform init
terraform fmt -check
terraform validate
terraform workspace show
terraform workspace new staging
terraform workspace new production
terraform workspace list
```

Başlatma ve doğrulama başarılı olmalıdır. İlk `workspace show` komutu `default` yazar. İki `new` komutundan sonra listede `default`, `staging` ve `production` görünür; yıldız seçili olan `production` workspace’ini belirtir. Workspace oluşturmak aynı zamanda o workspace’e geçer. Var olan bir workspace’e geçmek için `terraform workspace select NAME` komutunu kullanın. Bu işlemlerin ayrıntıları [workspace komutları referansında](https://developer.hashicorp.com/terraform/cli/commands/workspace) yer alır.

## ▶️ Adım 3: Aynı Yapılandırmayı Ayrı State’lere Uygulayın

`staging` workspace’ini seçin, planını inceleyin ve onay isteyecek şekilde uygulayın:

```bash
terraform workspace select staging
terraform plan
terraform apply
terraform output
terraform state list
```

İlk plan, bir `terraform_data.environment` kaynağının eklenmesini önermelidir. Apply işlemini onayladıktan sonra çıktılarda `staging`, state listesinde ise `terraform_data.environment` görünmelidir.

Şimdi `production` için tekrarlayın:

```bash
terraform workspace select production
terraform plan
terraform apply
terraform output
terraform state list
```

Production planı, staging kaynağının zaten yönetildiğini bildirmek yerine yeni bir kaynak eklemeyi önermelidir. Onaydan sonra çıktılarda `production` görünür. Her workspace bu yapılandırma için kendi state’ine sahiptir; iki çalıştırma da aynı `main.tf` dosyasını kullanır. Bu yalnızca state ayrımıdır. Bulut hesabında oluşturulan kaynaklar fiziksel olarak varlığını sürdürür; backend yapılandırması ve kimlik bilgileri de paylaşılır.

## 🛠️ Adım 4: Yanlış Hedefe Komut Gönderilmesini Önleyin

Adım 3 sonunda `production` seçili kaldı. Bu örnek için önce `staging` workspace'ine dönün, ardından seçimi hedeflenen ortamla karşılaştırın. Kontrol, seçim beklenenden farklıysa plan çalıştırılmadan durur:

```bash
terraform workspace select staging
```

```bash
expected_workspace=staging
actual_workspace="$(terraform workspace show)"

if [ "$actual_workspace" != "$expected_workspace" ]; then
  printf 'Devam edilmiyor: beklenen %s, seçili %s\n' \
    "$expected_workspace" "$actual_workspace" >&2
  exit 1
fi

terraform plan -out=staging.tfplan
terraform show staging.tfplan
```

`staging` seçiliyken kontrol devam eder ve 3. Adım sonrasında planda değişiklik görünmemelidir. `production` seçiliyken kontrol, `plan` komutunu çalıştırmadan çıkar ve iki workspace adını yazar. Beklenen adı, incelenmemiş bir kabuk oturumundan kopyalamak yerine güvenilir dağıtım işinden alın.

Apply öncesinde planı inceleyin. İncelenmiş bir kayıtlı plan kullanıyorsanız `terraform apply staging.tfplan` ile tam olarak o dosyayı uygulayın; inceleme ile uygulama arasında sessizce yeni plan üretmeyin. Plan dosyaları hassas değerler içerebilir. Bunları Git’e eklemeyin; yalnızca erişimi kısıtlı, kısa ömürlü CI çıktılarında saklayın. Workspace kontrolü operatör hatalarını azaltır, fakat yetkilendirme uygulayamaz ve kimlik bilgilerini birbirinden ayıramaz.

## 🛠️ Adım 5: Workspace mi, Ortamlar için Ayrı Root’lar mı?

CLI workspace’leri aynı yapılandırmayı ve backend kimlik bilgilerini kullanan, küçük girdi farkları bulunan ve state’leri bağımsız tutulması gereken dağıtımlar için uygundur. Kısa ömürlü önizleme ortamları veya yaşam döngüsü kontrollü, birbirine benzeyen test kümeleri buna örnek olabilir. Yapılandırmada ortam değerlerini açıkça kullanın; sağlayıcının istediği yerlerde kaynak adlarını benzersiz üretin.

Ortamlar farklı bulut hesapları, kimlik bilgileri, erişim politikaları, bölgeler, sahipler veya onay akışları gerektiriyorsa ayrı root yapılandırmaları ve backend’ler tercih edin. Bir operatörün geliştirme dizininde yalnızca `production` seçerek üretim ortamına erişebilmesi kabul edilebilir bir sınır değildir. Ayrı root’lar ortak child module’leri kullanabilir, backend kurulumunu ve kimlik bilgilerini ise ayrı tutabilir:

```text
environments/
  development/
    main.tf
    backend.tf
  production/
    main.tf
    backend.tf
modules/
  application/
```

Her root, hedeflediği backend’de başlatılır ve yalnızca ilgili ortama yetki veren kimlik bilgilerini alır. Üretim kimlik bilgilerini ve state erişimini kısıtlayın, CI için ayrı kimlikler kullanın ve planları ilgili ortamın pipeline’ında inceleyin. Terraform’un workspace’leri neden farklı kimlik bilgileri veya erişim denetimleri isteyen dağıtımlar için önermediğini [state workspace belgeleri](https://developer.hashicorp.com/terraform/language/state/workspaces) ve [backend yapılandırma kılavuzu](https://developer.hashicorp.com/terraform/language/backend) açıklar.

## 🧪 Adım 6: Laboratuvarı Temizleyin

Laboratuvardaki `terraform_data` kaynağının bulut üzerinde etkisi yoktur; yine de workspace’i silmeden önce state girdisini kaldırın. Workspace’leri sırayla seçip yok edin ve onay istemini doğrulayın:

```bash
terraform workspace select production
terraform destroy
terraform workspace select staging
terraform destroy
terraform state list
```

Her destroy işlemi bir kaynağın kaldırıldığını bildirmelidir. Son state listesi boş olmalıdır. `default` workspace’ine geçin ve artık boş olan adlandırılmış workspace’leri silin:

```bash
terraform workspace select default
terraform workspace delete production
terraform workspace delete staging
terraform workspace list
```

Son listede yalnızca `default` kalmalıdır. Workspace silmek altyapıyı yok etmenin alternatifi değildir. State içinde kaynak izleyen bir workspace, `-force` kullanılmadıkça silinemez; zorla silmek kaynakları sahipsiz bırakıp state’i kaybettirebilir. Gerçek bir ortamda onaylı devreden çıkarma sürecini uygulayın ve state’i kaldırmadan önce dış kaynakları doğrulayın.

## 🛠️ İleri Okuma

- [Terraform CLI workspace’leri](https://developer.hashicorp.com/terraform/cli/workspaces)
- [Terraform workspace komutları](https://developer.hashicorp.com/terraform/cli/commands/workspace)
- [Terraform state içinde workspace’ler](https://developer.hashicorp.com/terraform/language/state/workspaces)
- [Terraform backend yapılandırması](https://developer.hashicorp.com/terraform/language/backend)
- [Workspace’lerle yapılandırmayı düzenleme](https://developer.hashicorp.com/terraform/tutorials/modules/organize-configuration)

---

---

## 🏁 Sonuç

CLI workspace’leri tek yapılandırmaya ait ayrı state örnekleri sağlar; backend, kimlik bilgileri ve yaşam döngüsü aynı olduğunda kullanışlıdır. Ortamların farklı erişim, etki alanı veya onay gereksinimleri varsa ortak modülleri kullanıp ayrı root yapılandırmaları ve backend’ler oluşturun. Üretime geçmeden önce her pipeline kimliğinin yalnızca kendisine ayrılan backend ve hesaba erişebildiğini test edin.
