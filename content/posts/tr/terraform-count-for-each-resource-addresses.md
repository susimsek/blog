---
title: 'Terraform count ve for_each: Kaynak Adresleri ve Güvenli Refactor'
publishedDate: '2026-07-11'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'Terraform’da count ve for_each ile örnek kimliğini karşılaştırın; sayısal indekslerden kararlı anahtarlara, state tarafından yönetilen nesneleri yeniden oluşturmadan geçin.'
thumbnail: '/images/terraform-count-for-each-resource-addresses-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'terraform'
    name: 'Terraform'
    color: 'green'
  - id: 'infrastructure-as-code'
    name: 'Kod Olarak Altyapı'
    color: 'brown'
---

`count` ile `for_each` arasında seçim yapmak yalnızca sözdizimi tercihi değildir; Terraform’un state içindeki her örneği nasıl adlandıracağını belirler. Bir liste değiştiğinde sayısal adresler, küçük bir düzenlemeyi birden çok nesnede güncelleme veya değiştirme işlemi gibi gösterebilir. Bu eğitimde yalnızca yerel state kullanan bir örnek kurup örnekleri kararlı, adlandırılmış anahtarlara güvenle taşıyacağız.

## 🌟 Neler Öğreneceksiniz

`count` tarafından üretilen adresleri inceleyecek, liste konumunun adlandırılmış nesneler için neden kırılgan bir kimlik olduğunu görecek ve aynı state’i nesneleri yok etmeden yeniden oluşturmadan `for_each` kullanımına taşıyacaksınız. Örnek, Terraform’un yerleşik `terraform_data` kaynağını kullanır; dolayısıyla bulut altyapısı oluşturmaz. HashiCorp, [`count`](https://developer.hashicorp.com/terraform/language/meta-arguments/count) ve [`for_each`](https://developer.hashicorp.com/terraform/language/meta-arguments/for_each) için örnek kurallarını belgeler; temel fark sayısal indeks ile map anahtarı ya da küme üyesidir.

## 📋 Gereksinimler

- Yerleşik `terraform_data` kaynağını içeren Terraform CLI 1.4 veya üzeri.
- Bash uyumlu bir terminal ve yeni, deneme amaçlı bir çalışma dizini.
- Sağlayıcı kimlik bilgisi gerekmez. Yine de planlamadan önce çalışma dizinini başlatmanız gerekir.

Bu laboratuvar yerel bir Terraform state dosyası oluşturduğu için deneme amaçlı bir dizin kullanın. State dosyasını kaynak kontrolüne kopyalamayın ve bu örneği yedek ile incelenmiş bir plan olmadan üretim state’ini düzenlemek için gerekçe saymayın.

## 🛠️ Adım 1: Deneme Amaçlı Bir Başlangıç Oluşturun

Bir dizin oluşturup içine geçin ve aşağıdaki içeriği `main.tf` olarak kaydedin:

```hcl
terraform {
  required_version = ">= 1.4.0"
}

variable "members" {
  type    = list(string)
  default = ["api", "worker"]
}

resource "terraform_data" "member" {
  count = length(var.members)

  input = var.members[count.index]
}
```

Terraform bu örnekleri `input` değerlerine göre değil liste konumlarına göre adresler: `terraform_data.member[0]` ve `terraform_data.member[1]`. `terraform_data`, harici bir servisi çağırmadan girdiyi state’te saklar.

Yapılandırmayı başlatıp doğrulayın:

```bash
terraform init
terraform fmt -check
terraform validate
terraform plan
```

Başlatma, harici bir sağlayıcı yüklemeden tamamlanmalıdır. Biçimlendirme ve doğrulama başarılı olmalıdır. Plan, her bir sayısal örnek adresi için birer tane olmak üzere iki oluşturma önermelidir. Bu aşamada planın gerçek altyapı üzerinde yan etkisi yoktur; sonraki adım yalnızca yerel Terraform state’ini kaydeder.

## 🧪 Adım 2: Uygulayın ve count Adreslerini İnceleyin

İncelediğiniz yerel planı uygulayın ve ardından state adreslerini listeleyin:

```bash
terraform apply
terraform state list
```

İstendiğinde planı onaylayın. State listesinde şu adresler bulunmalıdır:

```text
terraform_data.member[0]
terraform_data.member[1]
```

`members` listesinin başına bir ad eklendiğini düşünün: `api` 0’dan 1’e, `worker` ise 1’den 2’ye taşınır. Terraform kavramsal adları değil indeksleri izler. Sağlayıcı güncelleme kurallarına bağlı olarak plan, yalnızca yer değiştiren nesneleri güncelleyebilir veya yeniden oluşturabilir. Ortadaki bir öğeyi silmek de sonraki indeksleri kaydırır. Aşağıdaki geçiş için özgün listeyi ve state’i değiştirmeyin; eşlemeler `api` için 0, `worker` için 1 indeksini varsayar.

Bu davranış, kimliği sayısı olan ve birbirinin yerine geçebilen örneklerde uygundur; örneğin eşdeğer replikalarda. Ayrı adlandırılmış ortamlar, hesaplar, bucket’lar veya servisler için kırılgandır.

## 🛠️ Adım 3: Kararlı for_each Anahtarlarına Geçin

Kaynak bloğunu küme tabanlı `for_each` kullanacak şekilde değiştirin ve mevcut her örnek için birer sabit taşıma tanımı ekleyin:

```hcl {7-15}
resource "terraform_data" "member" {
  for_each = toset(var.members)

  input = each.key
}

moved {
  from = terraform_data.member[0]
  to   = terraform_data.member["api"]
}

moved {
  from = terraform_data.member[1]
  to   = terraform_data.member["worker"]
}
```

`members` değerleri artık anahtardır; adresler `terraform_data.member["api"]` ve `terraform_data.member["worker"]` olur. `toset` tekrar eden değerleri sessizce kaldırır ve sıralamayı kaybettirir. Özgün listede tekrar varsa farklı indeksli örneklerin tümü aynı küme anahtarına eşlenemez; benzersiz, kararlı map anahtarları seçin ve her örnek için ayrı bir taşıma tanımını gözden geçirin. Anahtardan ayrı örnek değerleri gerekiyorsa map kullanın. Terraform anahtarları plan sırasında bilmelidir. Yeni oluşturulan uzak kaynaklardan dönen değerleri anahtar yapmayın ve planlarda ya da state’te göründükleri için sır kullanmayın.

Moved blokları, Terraform’a nesnenin değil adresin değiştiğini bildirir; değiştirme talep etmez. `from` ve `to` ifadeler değil sabit adreslerdir, bu nedenle her eski örnek için bir taşıma tanımı ekleyin. HashiCorp’un [modül refactor rehberi](https://developer.hashicorp.com/terraform/language/modules/develop/refactoring) bu blokların nesneleri nasıl koruduğunu açıklar. Başka çalışma alanları veya modül kullanıcıları da geçiş yapacaksa blokları yapılandırmada tutun.

## 🧪 Adım 4: Refactor’u İnceleyin ve Uygulayın

Uygulamadan önce biçimlendirin ve geçişi inceleyin:

```bash
terraform fmt -check
terraform validate
terraform plan
```

Plan, iki indeksli adresin string anahtarlı adreslere taşındığını bildirmeli; oluşturma veya silme göstermemelidir. Yeniden oluşturma varsa durun ve eski girdileri hedef anahtarlarla ve yeni yapılandırmayla karşılaştırın. Eşleme doğru olmadan uygulamayın.

Taşıma bildirimlerini inceledikten ve istenmeyen işlem olmadığını doğruladıktan sonra `terraform apply` çalıştırın. Ardından adresleri ve kararlı durumu doğrulayın:

```bash
terraform state list
terraform plan
```

State listesi iki tırnaklı anahtarı göstermeli, ikinci plan ise değişiklik olmadığını bildirmelidir. `terraform destroy` yerel laboratuvarı temizler. Bilinmeyen veya üretim geçişlerinde `-auto-approve` kullanmayın; planları değişiklik kontrol sürecinize göre kaydedip inceleyin.

## 🛠️ Adım 5: Bilinçli Bir Alternatif Olarak state mv Kullanın

Bu yöntem, 3. ve 4. adımların geçişinden veya `terraform destroy` sonrasından devam etmez; onlara alternatiftir. 2. adımda oluşturulan indeksli state ile başlayın. Tek seferlik bir geçişte `moved` bloğu gönderilemiyorsa Terraform’un `state mv` CLI komutunu kullanın. Uzak nesneleri değiştirmez, yalnızca state adreslerini günceller. Backend prosedürünüze göre yedek alın, eşzamanlı çalışma alanı değişikliklerini önleyin, kaynağı 3. adımdaki `for_each` yapılandırmasıyla `moved` bloklarını eklemeden değiştirin ve adresleri tek tek taşıyın:

```bash
terraform state mv 'terraform_data.member[0]' 'terraform_data.member["api"]'
terraform state mv 'terraform_data.member[1]' 'terraform_data.member["worker"]'
terraform state list
terraform plan
```

Tırnaklar köşeli parantezleri ve iç çift tırnakları kabuktan korur. Son listede anahtarlı adresler görünmeli, plan ise nesneleri yeniden oluşturmamalıdır. Bir geçiş için commit edilmiş `moved` bloklarını veya elle state taşımasını seçin, ikisini birden değil. [`terraform state mv` başvurusu](https://developer.hashicorp.com/terraform/cli/commands/state/mv), özellikle ortak çalışma alanlarında kaynak ve hedef yapılandırmalarının eşgüdümünü vurgular.

---

## 🏁 Sonuç

Örnekler birbirinin yerine kullanılabiliyor ve gerçek kimlikleri sayılarıysa `count`; ekleme veya sıralama değişikliklerinde adlarını koruması gereken örnekler için `for_each` kullanın. Güvenli bir refactor, her eski indeksi doğru anahtara eşler ve istenmeyen oluşturma ya da silme olmadan taşımayı gösteren bir planla doğrulanır. Üretimi güçlendirmek için uzak state’i yedekleyin, eşlemeyi üretim dışı bir çalışma alanında deneyin ve uygulamadan önce kaydedilmiş geçiş planını bağımsız incelemeye tabi tutun. Takım üyeleri için seçilen anahtarları da belgeleyin; bu, sonraki planlarda adreslerin neden kararlı kaldığını açıklamayı kolaylaştırır. Bu kayıt, ekipteki başka birinin daha sonra aynı adres eşlemesini güvenle inceleyebilmesini sağlar.
