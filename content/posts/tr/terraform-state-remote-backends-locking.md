---
title: 'Terraform State ve Remote Backend: Taşıma, Kilitleme ve Güvenlik'
publishedDate: '2026-11-24'
category:
  id: programming
  name: Programlama
updatedDate: '2026-11-30'
summary: 'Terraform state eşlemesini öğrenin; yerel state’i kilitlenen uzak backend’e taşıyıp doğrulayın, state dosyalarını ve backend kimlik bilgilerini ekip iş akışlarında koruyun.'
thumbnail: '/images/terraform-state-remote-backends-locking-thumbnail.webp'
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

Terraform state, yapılandırmadaki adresleri gerçek altyapı nesneleriyle eşleştirir. Yerel state dosyası tek başına yapılan bir deneme için kullanışlıdır; ancak aynı ortamda birden fazla kişi veya otomasyon çalıştığında güvenilir bir koordinasyon noktası olmaktan çıkar. Bu rehberde yerel state’i yedekleyecek, kilitleme destekli bir S3 backend’e taşıyacak ve altyapıda değişiklik yapmadan yeni konumun doğru çalıştığını kontrol edeceksiniz.

## 🌟 Remote State Neden Önemli?

State, Terraform’un yönettiği nesnelerin; kaynak adresleri, provider metaverileri ve provider’lardan dönen değerler dâhil, kaydıdır. Terraform bu kayıtla yapılandırmayı ve altyapıyı karşılaştırıp bir işlemin ne yapacağına karar verir. State’i kaybetmek veya başka bir state ile değiştirmek bulut kaynaklarını silmez, ancak Terraform’un onları güvenle yönetmesini engelleyebilir.

Remote backend, state’i bir geliştiricinin bilgisayarı yerine ortak bir hizmette saklar. Kilitleme destekleyen backend’ler aynı state’e eşzamanlı yazılmasını da önleyebilir. İlgili yapılandırmada değerler `sensitive` olarak işaretlenmiş olsa bile state; parola, token veya başka hassas veriler içerebilir. Bu nedenle uzak depolama için erişim denetimi, şifreleme ve kurtarma planı gerekir. Ayrıntılar için [Terraform state belgelerine](https://developer.hashicorp.com/terraform/language/state) ve [backend genel bakışına](https://developer.hashicorp.com/terraform/language/backend) bakın.

## 📋 Gereksinimler

- Terraform ve beklenen provider sürümleriyle başlatılmış bir proje.
- Mevcut bir yerel state ve seçili doğru Terraform workspace’i.
- State için hedeflenen hesap ve bölgede oluşturulmuş bir S3 bucket. Bu bucket’ı, sakladığı state’in yönettiği kaynaklardan ayrı tutun.
- Bir profil, ortam değişkeni veya iş yükü kimliği üzerinden sağlanan AWS kimlik bilgileri. Kimliğin state nesnesine, kilitleme açıksa kilit nesnesine erişebilmesi gerekir.
- Aşağıdaki doğrulama komutları için AWS CLI ve `jq`.

Kimlik bilgilerini backend bloğuna, repoya eklenen bir `.tfvars` dosyasına veya shell geçmişinde saklanacak bir komuta yazmayın. S3 backend, standart AWS kimlik bilgisi zincirini kullanabilir. Gerekli izinleri ve ayarları [resmi S3 backend belgesi](https://developer.hashicorp.com/terraform/language/backend/s3) açıklar.

## 🛠️ Adım 1: Workspace’i Doğrulayın ve State’i Yedekleyin

Komutları root module dizininde çalıştırın. Workspace ve state listesi, yanlışlıkla başka bir ortamı taşımadığınızı kontrol etmenize yardımcı olur.

```sh
terraform workspace show
terraform state list
```

Çıktıyı taşımak istediğiniz ortamla karşılaştırın. Yedek almadan önce taşınacak her workspace için diğer tüm yazma işlemlerini durdurun; taşıma ve doğrulama tamamlanana kadar durdurulmuş tutun. Ardından korumalı bir yedeği repo dışına yazın. State gizli bilgi içerebileceğinden dosyayı bir kayda yazdırmayın veya commit etmeyin.

`terraform state pull` yalnızca o anda seçili workspace’in yedeğini alır. Yapılandırmada birden fazla workspace varsa her birini ayrıca yedekleyin ve workspace adını kaydedin; `terraform init -migrate-state` birden fazla workspace state’ini taşımak için onay isteyebilir.

```sh
umask 077
backup="$HOME/terraform-state-backup-$(date +%Y%m%d%H%M%S).json"
if terraform state pull > "$backup" && jq -e '(.version | type == "number") and (.lineage | type == "string")' "$backup" > /dev/null; then
  printf 'State yedeği kaydedildi: %s\n' "$backup"
else
  printf 'State yedeği alınamadı; taşımayı durdurun.\n' >&2
fi
```

Başarı mesajı yalnızca dosyanın yolunu gösterir, state içeriğini açığa çıkarmaz. Çekme veya JSON kontrolü başarısızsa durun; devam etmeden yedeği ve kurtarma prosedürünü doğrulayın. Bu kontrol yalnızca JSON içindeki beklenen metadata alanlarını doğrular, kurtarmanın başarılı olacağını kanıtlamaz. Bu dosyayı taşıma süresince erişimi denetlenen bir yerde saklayın; uzak kopyayı ve kurtarma sürecini doğruladıktan sonra kurumunuzun saklama politikasına göre kaldırın. State komutlarının ayrıntıları için [Terraform CLI başvurusuna](https://developer.hashicorp.com/terraform/cli/commands/state) bakın.

## 🛠️ Adım 2: S3 Backend’i Hazırlayın

Terraform yapılandırmasını değiştirmeden önce bucket’ı oluşturup güvenli hâle getirin. Önceki bir state nesnesini kurtarabilmek için sürümlemeyi açın, herkese açık erişimi engelleyin ve kurumunuzun şifreleme gereksinimlerini uygulayın. Mevcut bir bucket için aşağıdaki AWS CLI komutları sürümlemeyi ve public-access engelini etkinleştirir; bucket adını değiştirin:

```sh
export STATE_BUCKET='company-terraform-state-example'

aws s3api put-bucket-versioning \
  --bucket "$STATE_BUCKET" \
  --versioning-configuration Status=Enabled

aws s3api put-public-access-block \
  --bucket "$STATE_BUCKET" \
  --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true

aws sts get-caller-identity
```

Kimlik komutu state’e erişecek AWS hesabını ve principal’ı döndürmelidir. Bucket şifreleme, yaşam döngüsü ve denetim ayarlarını ayrıca doğrulayın; kesin politika hesabınızın kontrollerine bağlıdır. S3 backend belgesinde açıklandığı gibi gerekli bucket listeleme, state nesnesi ve kilit nesnesi izinlerini, gerektiğinde workspace yollarını da kapsayacak şekilde verin. Günlük Terraform kullanıcılarına geniş bucket yönetim yetkileri vermeyin.

Root module’e backend tanımını ekleyin; mevcut backend bloğu varsa değiştirin ve sürüm kısıtını mevcut `required_version` ile uyumlu hâle getirin. Bu örnek, Terraform 1.10 ve sonrasında kullanılabilen yerel S3 kilit dosyalarını etkinleştirir. Örnek bucket, key ve region değerlerini hedefinize göre değiştirin; bunlar kimlik bilgisi değil, tanımlayıcıdır.

```hcl
terraform {
  required_version = ">= 1.10.0"

  backend "s3" {
    bucket       = "company-terraform-state-example"
    key          = "platform/production/terraform.tfstate"
    region       = "eu-west-1"
    encrypt      = true
    use_lockfile = true
  }
}
```

Backend blokları normal Terraform input değişkenlerini desteklemez. Ortama bağlı değerleri incelenmiş backend yapılandırmasında veya ayrı root module’lerde tutun; kimlik bilgilerini AWS zinciriyle sağlayın. Varsayılan workspace yapılandırılan `key` yolunu, diğer workspace’ler ise varsayılan olarak `env:/<workspace>/<key>` yolunu kullanır; izinlerde ve taşıma kontrollerinde bu yolları hesaba katın. S3 backend’inde `use_lockfile` isteğe bağlıdır. Güncel belgelerde DynamoDB tabanlı S3 kilitlemesi kullanımdan kaldırılmış olarak belirtiliyor; yeni kurulumlarda varsayılan çözüm olarak eklemeyin.

## 🛠️ Adım 3: State’i Remote Backend’e Taşıyın

Yapılandırmayı kaydedip yedeği doğruladıktan sonra dizini taşıma seçeneğiyle başlatın:

```sh
terraform init -migrate-state
```

Terraform backend değişikliğini algılar ve mevcut workspace state’ini kopyalamak isteyip istemediğinizi sorabilir. İstemde gösterilen kaynak ve hedef bu taşımayla eşleşiyorsa onaylayın. Burada `-reconfigure` kullanmayın; mevcut backend ilişkisini taşımadan sıfırlar. Elle yapılan bir taşımada onay istemlerini bastırdığı için `-force-copy` kullanmaktan kaçının. Bu seçeneklerin ayrıntıları [init komut başvurusunda](https://developer.hashicorp.com/terraform/cli/commands/init) yer alır.

Başlatma başarısız olursa durup yeniden denemeden önce hatayı inceleyin. Bucket adını, bölgeyi, AWS kimliğini, izinleri ve backend yapılandırmasını kontrol edin. Hatanın üstesinden gelmek için boş veya beklenmeyen bir state üzerinde `apply` çalıştırmayın.

## 🧪 Adım 4: State’i ve Planlanan Değişiklikleri Doğrulayın

Önce Terraform’un seçili workspace’i ve kaynak adreslerini yeni backend’den okuyabildiğini doğrulayın:

```sh
terraform workspace show
terraform state list
terraform state pull | jq '{version, terraform_version, serial, lineage}'
```

Workspace taşıdığınız workspace olmalı, kaynak adresleri de taşıma öncesindeki listeyle eşleşmelidir. Son komut kaynak değerlerini değil, state metaverisini gösterir. Ardından değişiklikleri uygulamadan planı inceleyin:

```sh
terraform plan -lock-timeout=5m
```

Yapılandırma ile gerçek altyapı uyumluysa `No changes` beklenir. Terraform beklenmeyen oluşturma, güncelleme veya silme işlemleri önerirse durun. Doğru workspace ve backend key’in seçildiğini kontrol edin; devam etmeden önce kaynak listesini yedekle karşılaştırın. Değişiklik içeren plan gerçek sapmadan kaynaklanabilir, ancak Terraform’un farklı bir state okuduğunu da gösterebilir.

## 🛠️ Adım 5: Kilitlemeyi Kullanın ve Kurtarma Yolunu Koruyun

Backend kilitlemeyi destekliyorsa Terraform state’i yazabilecek işlemler sırasında kilit alır. Böylece eşzamanlı yazan işlemler birbirlerinin güncellemesini sessizce ezmek yerine bekler veya başarısız olur. `-lock-timeout=5m`, başka bir işlem kilidi tuttuğunda Terraform’dan beş dakikaya kadar beklemesini ister; eski bir kilidi kaldırmayı güvenli hâle getirmez. Ekip iş akışlarında normal seçenek olarak `-lock=false` kullanmayın.

Bir işlem kilit uyarısı verirse kilidi hangi süreç veya CI işinin tuttuğunu ve hâlâ çalışıp çalışmadığını belirleyin. Kilit nesnesini elle silmeyin. `terraform force-unlock` komutunu yalnızca kilidi tutan işlemin durduğunu ve kilit kimliğinin bu state’e ait olduğunu doğruladığınızda kullanın; aksi hâlde eşzamanlı bir işlem koordinasyonu bozabilir. Ayrıntılar [Terraform state kilitleme belgesinde](https://developer.hashicorp.com/terraform/language/state/locking) bulunur.

Kurtarma için bucket sürümlemesini ve korumalı yedeği ayrı kontroller olarak tutun. Kurtarma gerektiğinde tüm yazan işlemleri durdurun; doğru state sürümünü ve workspace’i belirleyin, mevcut uzak nesneyi koruyun, sonra incelenmiş bir geri yükleme prosedürü izleyip herhangi bir `apply` öncesinde planı değerlendirin. State ve kaydedilmiş plan dosyalarına erişimi sınırlandırın: bir output veya değişkeni `sensitive` olarak işaretlemek, CLI’deki olağan gösterimi gizler ancak değerin state’te veya plan dosyasında bulunmadığını garanti etmez.

---

## 🏁 Sonuç

Remote backend ekibe ortak bir state konumu sağlar; backend’in desteklediği kilitleme yazan işlemleri koordine eder, sürümleme ise kurtarmaya yardımcı olur. Doğru workspace’i yedekleyin, `terraform init -migrate-state` ile taşıyın ve yeni backend’e güvenmeden önce kaynak adreslerini ve değişikliksiz planı doğrulayın. Üretim ortamına almadan bucket politikasını, şifreleme anahtarı erişimini, denetim kaydını, saklama süresini ve denenmiş kurtarma prosedürünü altyapı sahipleriyle gözden geçirin.
