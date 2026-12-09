---
title: 'Terraform ile S3 Üzerinde Statik Site Yayınlama'
publishedDate: '2026-11-05'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'Terraform ile herkese açık S3 sitesi oluşturun, ana ve hata sayfalarını yükleyin, adresi doğrulayın ve deneme kaynaklarını silin.'
thumbnail: '/images/terraform-s3-static-site-thumbnail.webp'
topics:
  - id: 'terraform'
    name: 'Terraform'
    color: 'green'
  - id: 'infrastructure-as-code'
    name: 'Kod Olarak Altyapı'
    color: 'brown'
---

S3, bir web sunucusu çalıştırmadan statik site sunabilir; Terraform ise altyapıyı ve içerik yüklemelerini tekrarlanabilir hale getirir. Bu uygulamada S3 website endpoint kullanarak küçük bir herkese açık site oluşturup ardından kaynakları sileceksiniz.

## 🌟 Neler Oluşturacaksınız?

Siteye özel bir bucket oluşturacak, ana sayfa ve hata belgelerini yapılandıracak, iki HTML dosyası yayınlayıp sonucu test edeceksiniz.

:::warning
Bucket politikası bu bucket içindeki bütün nesneleri herkesin okumasına izin verir; bu nedenle yalnızca özellikle herkese açacağınız dosyaları kullanın. Örnek yalnızca HTTP kullanan bir öğrenme uygulamasıdır, güvenli bir üretim mimarisi değildir.
:::

HTTPS ve özel bir bucket için CloudFront origin access control (OAC) ve website endpoint yerine S3 REST endpoint kullanın. Bu tercih website endpoint'e özgü ana sayfa ve hata davranışını değiştirir ve ek yapılandırma gerektirir. [AWS güvenli statik site rehberine](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/getting-started-secure-static-website.html) bakın.

## 📋 Gereksinimler

- Terraform CLI 1.5 veya üstü, AWS CLI v2, Bash uyumlu bir kabuk, `curl` ve sağlayıcı kayıt sistemine ve AWS'e ağ erişimi.
- AWS CLI profiliyle kimlik doğrulaması yapılmış, silinmeye uygun bir AWS hesabı veya onaylı bir sandbox. Bucket, website yapılandırması, public-access ayarları, bucket politikaları ve nesneleri oluşturma, okuma, güncelleme ve silme izinleri gerekir. Kimlik bilgilerini Terraform dosyalarına yazmayın.
- Herkese açık bucket kullanımı için yönetici onayı. Hesap veya organizasyon düzeyindeki Block Public Access ayarları ve politikalar uygulamayı engelleyebilir; örneği çalıştırmak için ortak güvenlik kontrollerini gevşetmeyin. Bkz. [AWS erişim ayarları](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html).
- AWS partition genelinde benzersiz bir general-purpose bucket adı ve S3 website hosting destekleyen bir bölge. Depolama, istekler ve veri aktarımı ücret oluşturabilir.

## 🛠️ Adım 1: Site Dosyalarını Oluşturun

Mevcut Terraform state dosyalarından ayrı, yeni ve boş bir dizinde çalışın:

```bash
mkdir terraform-s3-site
cd terraform-s3-site
mkdir site
```

`site/index.html` dosyasını oluşturun:

```html filename="index.html"
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Terraform S3 lab</title>
  </head>
  <body>
    <h1>Hello from S3</h1>
    <p>Published with Terraform.</p>
  </body>
</html>
```

`site/error.html` dosyasını oluşturun:

```html filename="error.html"
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Not found</title>
  </head>
  <body>
    <h1>Page not found</h1>
  </body>
</html>
```

## 🛠️ Adım 2: Altyapıyı Tanımlayın

Uygulama dizininde `main.tf` oluşturun. İki ACL kontrolü açık kalır; bu bucket için yalnızca herkese açık bucket politikalarını engelleyen iki kontrol kapatılır. Açık bağımlılık, public-access ayarlarının herkese açık politikadan önce uygulanmasını sağlar.

```hcl filename="main.tf"
terraform {
  required_version = ">= 1.5.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

variable "bucket_name" {
  description = "Globally unique name for this disposable public bucket"
  type        = string
}

variable "aws_region" {
  description = "AWS region for the website bucket"
  type        = string
  default     = "us-east-1"
}

provider "aws" {
  region = var.aws_region
}

resource "aws_s3_bucket" "site" {
  bucket = var.bucket_name
}

resource "aws_s3_bucket_public_access_block" "site" {
  bucket = aws_s3_bucket.site.id

  block_public_acls       = true
  ignore_public_acls      = true
  block_public_policy     = false
  restrict_public_buckets = false
}

resource "aws_s3_bucket_website_configuration" "site" {
  bucket = aws_s3_bucket.site.id

  index_document {
    suffix = "index.html"
  }

  error_document {
    key = "error.html"
  }
}

resource "aws_s3_bucket_policy" "public_read" {
  bucket = aws_s3_bucket.site.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "PublicRead"
      Effect    = "Allow"
      Principal = "*"
      Action    = "s3:GetObject"
      Resource  = "${aws_s3_bucket.site.arn}/*"
    }]
  })

  depends_on = [aws_s3_bucket_public_access_block.site]
}

resource "aws_s3_object" "pages" {
  for_each = toset(["index.html", "error.html"])

  bucket       = aws_s3_bucket.site.id
  key          = each.value
  source       = "${path.module}/site/${each.value}"
  source_hash  = filemd5("${path.module}/site/${each.value}")
  content_type = "text/html; charset=utf-8"
}

output "website_url" {
  value = "http://${aws_s3_bucket_website_configuration.site.website_endpoint}"
}
```

Politika herkese açık listeleme veya yazma değil, `s3:GetObject` izni verir; bir nesneyi okumak için anahtarını bilmek yeterlidir. Bu bucket'a asla gizli bilgi veya özel dosya koymayın. `source_hash`, sonraki planda yerel sayfa değişikliklerini algılar ve Terraform state içinde saklanır. Sağlayıcının [website yapılandırması](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket_website_configuration) ve [S3 nesnesi](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_object) belgelerine bakın.

Bu örnek bütün bir build dizinini değil, yalnızca adı belirtilen iki dosyayı yönetir. Daha büyük bir site için üretilen her varlığı ve doğru içerik türünü hesaba katın; S3 sunucu tarafı uygulama kodunu çalıştırmaz.

## ▶️ Adım 3: Başlatın ve Yayınlayın

Onaylı profilinizi seçin ve size ait, henüz alınmamış bir bucket adı belirleyin. Küçük harf, rakam ve tire kullanın; örnek adı değiştirmeniz gerekir. Uygulama boyunca aynı değişkenleri ve yerel state'i kullanın.

```bash
export AWS_PROFILE=your-sandbox-profile
export TF_VAR_bucket_name=replace-with-your-unique-site-bucket
export TF_VAR_aws_region=us-east-1
aws sts get-caller-identity
terraform fmt -check
terraform init
terraform validate
terraform plan -out=tfplan
terraform show tfplan
```

AWS hesabını ve planı kontrol edin: bucket, access block, website yapılandırması, politika ve iki nesne eklenmelidir. Hesap, ad, bölge veya önerilen değişiklikler yanlışsa durun. Ad çakışmasında başka bir ad seçin. `validate`, AWS izinlerini veya herkese açık erişimi değil, yapılandırmayı kontrol eder. Terraform burada state ve kaydedilmiş planları yerel olarak saklar; her ikisine erişimi kısıtlayın ve bunları veya kimlik bilgilerini commit etmeyin. Ekip ortamında uygun şekilde güvenceye alınmış uzak bir state backend'i kullanın ve sağlayıcı kilit dosyasını commit edin.

Yalnızca kaydedilmiş planı inceledikten sonra uygulayın:

```bash
terraform apply tfplan
terraform output -raw website_url
```

Kaydedilmiş planın uygulanması ek onay istemeden çalışır. AWS politikayı reddederse hesap ve organizasyon kısıtlamalarını bir yöneticiyle inceleyin; bunları gelişigüzel kapatmayın. Örnek, üst düzey kontrolleri değiştirmez.

## 🧪 Adım 4: Doğrulayın ve Güncelleyin

S3 REST endpoint yerine website URL'sini kullanın. Bu istekler özellikle HTTP kullandığından kimlik bilgisi veya hassas veri göndermeyin.

```bash
SITE_URL="$(terraform output -raw website_url)"
curl -i "$SITE_URL/"
curl -i "$SITE_URL/does-not-exist.html"
```

İlk yanıt `200` ve `Hello from S3`, ikinci yanıt ise `404` ve özel hata sayfasını içermelidir. AWS, erişilemeyen mevcut bir nesnenin `403` döndürebileceğini ve bunun bir anahtarın varlığını açığa çıkarabileceğini belirtir. Beklenmeyen `403` yanıtlarında URL'yi, politikayı, tüm seviyelerdeki access-block ayarlarını, nesne sahipliğini ve şifrelemesini, ayrıca açık organizasyon yasaklarını kontrol edin. Bkz. [AWS website izinleri](https://docs.aws.amazon.com/AmazonS3/latest/userguide/WebsiteAccessPermissionsReqd.html).

`site/index.html` dosyasını düzenleyin, `terraform plan` çalıştırıp nesne güncellemesini inceleyin ve yayınlamak için `terraform apply` çalıştırın. Terraform dışındaki değişiklikler drift oluşturabilir; incelemek için yeni bir plan çalıştırın. S3 website endpoint HTTPS desteklemez; yalnızca özel alan adı eklemek bunu değiştirmez. Bkz. [S3 website endpoint'leri](https://docs.aws.amazon.com/AmazonS3/latest/userguide/WebsiteEndpoints.html).

## 🛠️ Adım 5: Temizleyin

Aynı dizin, profil ve ortam değişkenleriyle silme planını inceleyin ve uygulama kaynaklarını silin:

```bash
terraform plan -destroy -out=destroy.tfplan
terraform show destroy.tfplan
terraform apply destroy.tfplan
```

AWS konsolunda veya CLI ile bucket'ın silindiğini doğrulayın ve kalan ücretleri kontrol edin. Terraform bucket'ı silmeden önce yönetilen iki nesneyi siler. Yönetilmeyen nesneler, nesne sürümleri veya saklama kuralları silmeyi engelleyebilir; bunları inceleyin ve yalnızca silinebilir olduklarını doğruladıktan sonra kaldırın. Silme başarılı olmadan state dosyasını kaldırmayın. Başarıyı doğruladıktan sonra state ve plan dosyaları dahil yerel uygulama dizinini veri işleme politikanıza uygun biçimde silin.

---

## 🏁 Sonuç

Terraform ve S3 kullanarak iki sayfalı statik bir site yayınlayıp test ettiniz ve ardından kaynakları sildiniz. Gerçek bir herkese açık site için özel bir S3 origin, CloudFront OAC, HTTPS, uygun hata davranışı ve tüm varlıklarınıza uygun bir dağıtım süreciyle başlayın.
