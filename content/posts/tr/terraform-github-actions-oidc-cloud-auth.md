---
title: 'Terraform ve GitHub Actions: OIDC ile Secretsız Bulut Erişimi'
publishedDate: '2026-07-21'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'GitHub Actions OIDC, dar kapsamlı IAM güveni, kısa ömürlü kimlik bilgileri ve onay kapılı Terraform apply ile kalıcı AWS anahtarlarını kaldırın.'
thumbnail: '/images/terraform-github-actions-oidc-cloud-auth-thumbnail.webp'
readingTime: '10 dk okuma'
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

Terraform otomasyonu genellikle GitHub secret’ında saklanan bir AWS erişim anahtarına dayanır. OpenID Connect (OIDC), iş akışının AWS’ye kimliğini kanıtlayıp bunun yerine geçici kimlik bilgileri almasını sağlar. Bu rehberde güveni, ana dal planını ve onaylı production apply akışını kurarken pull request’lere bulut erişimi vermeyeceğiz.

## 🌟 İş Akışı Kimliğini Geçici Kimlik Bilgileriyle Değiştirin

GitHub Actions job için imzalı OIDC token’ı ister; AWS Security Token Service bunu kısa ömürlü rol kimlik bilgileriyle değiştirir. Güven politikası, hangi iş akışı kimliğinin rolü üstlenebileceğini sınırlar; GitHub’da AWS anahtarı saklamak gerekmez. Ayrıntılar için GitHub’ın [AWS OIDC rehberine](https://docs.github.com/en/actions/security-for-github-actions/security-hardening-your-deployments/configuring-openid-connect-in-amazon-web-services) ve [OIDC güvenlik özetine](https://docs.github.com/en/actions/security-for-github-actions/security-hardening-your-deployments/about-security-hardening-with-openid-connect) bakın.

İki IAM rolü kullanın: yalnızca `main` dalına güvenen bir plan rolü ve korumalı GitHub `production` ortamına güvenen bir apply rolü. Her birine state backend’i ve altyapı için gereken en az izni verin. State veya bulut koşulları değişirse incelenmiş plan apply öncesinde güncelliğini yitirebilir.

## 📋 Gereksinimler

- OIDC sağlayıcısı, roller ve kapsamlı izin politikaları oluşturma yetkisi olan AWS hesabı.
- `infra/` altında Terraform, kaydedilmiş `.terraform.lock.hcl` ve uzak state içeren GitHub deposu.
- İnceleyici onayı isteyen ve yalnızca `main` dağıtımına izin veren `production` ortamı; bkz. [ortam koruma belgeleri](https://docs.github.com/en/actions/deployment/targeting-different-environments/using-environments-for-deployment).
- Kimlik bilgisi olmayan `TERRAFORM_VERSION`, `TF_PLAN_ROLE_ARN`, `TF_APPLY_ROLE_ARN` ve `AWS_REGION` depo değişkenleri.

## 🛠️ Adım 1: GitHub’ı AWS OIDC Sağlayıcısı Olarak Kaydedin

IAM’de `https://token.actions.githubusercontent.com` URL’si ve `sts.amazonaws.com` audience değeriyle bir OpenID Connect sağlayıcısı ekleyin. ARN şu biçimdedir:

```text
arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com
```

Hesap numarasını sizinkiyle değiştirin. AWS, rol güvenini değerlendirmeden önce issuer ve audience değerlerini doğrular. Sağlayıcının audience değeri, kimlik bilgileri eyleminin varsayılan AWS audience değeriyle aynı olmalıdır.

## 🛠️ Adım 2: Her Rolün Güven Politikasını Sınırlandırın

Aşağıdaki güven politikasıyla plan rolünü oluşturun. Kuruluş ve depo adlarını büyük/küçük harfe duyarlı biçimde değiştirin.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "Federated": "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com"
      },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub": "repo:OWNER/REPOSITORY:ref:refs/heads/main"
        }
      }
    }
  ]
}
```

Apply rolünde aynı sağlayıcıyı, eylemi ve audience koşulunu kullanın; `sub` değerini `repo:OWNER/REPOSITORY:environment:production` yapın. Subject ortamı adlandırdığı için ortamı `main` ile sınırlandırıp onay isteyin. Subject değerlerini joker karakterle genişletmeyin; ortam adını değiştirirseniz subject’i de güncelleyin.

Rollere ayrı politikalar ekleyin; yapılandırmanın gerektirdiği AWS eylemlerini ve kaynak ARN’lerini kullanın, yönetici izni vermeyin. Plan rolü kaynakları ve state’i okuyabilmeli, S3 kilit dosyası kullanılıyorsa kilit nesnesini yazıp silebilmelidir. Apply rolü ayrıca yalnızca yönettiği kaynakları değiştirebilmeli. State hassas değerler barındırabileceğinden bucket ve anahtara erişimi sınırlayın.

## 🛠️ Adım 3: Pull Request’leri Bulut Kimlik Bilgisi Olmadan Doğrulayın

Pull request kontrollerini ayrı bir iş akışında, AWS kimlik bilgisi ve `id-token: write` izni olmadan çalıştırın. Önerilen Terraform veya provider kodu bulut erişimiyle çalışmamalıdır. `contents: read` izniyle aşağıdaki adımlar yeterlidir; backend olmadan başlatma AWS istemez:

```yaml
permissions:
  contents: read
steps:
  - run: terraform -chdir=infra fmt -check -recursive
  - run: terraform -chdir=infra init -backend=false -input=false -lockfile=readonly
  - run: terraform -chdir=infra validate
```

Kontroller OIDC token’ı istemeden başarılı olmalıdır.

## 🛠️ Adım 4: Main Dalında Planlayın ve Apply İşlemini Onaya Bağlayın

Bunu `.github/workflows/terraform.yml` olarak kaydedin ve yukarıdaki depo değişkenlerini tanımlayın. Production’da eylemleri gözden geçirilmiş tam commit SHA değerlerine sabitleyin.

```yaml
name: Terraform
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
jobs:
  plan:
    if: github.event_name != 'pull_request' && github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: hashicorp/setup-terraform@v3
        with:
          terraform_version: ${{ vars.TERRAFORM_VERSION }}
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ vars.TF_PLAN_ROLE_ARN }}
          aws-region: ${{ vars.AWS_REGION }}
      - run: terraform -chdir=infra init -input=false -lockfile=readonly
      - run: terraform -chdir=infra plan -input=false -out=tfplan
      - uses: actions/upload-artifact@v4
        with:
          name: terraform-plan
          path: infra/tfplan
          retention-days: 1

  apply:
    needs: plan
    if: github.event_name != 'pull_request' && github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    environment: production
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: hashicorp/setup-terraform@v3
        with:
          terraform_version: ${{ vars.TERRAFORM_VERSION }}
      - uses: actions/download-artifact@v4
        with:
          name: terraform-plan
          path: infra
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ vars.TF_APPLY_ROLE_ARN }}
          aws-region: ${{ vars.AWS_REGION }}
      - run: terraform -chdir=infra init -input=false -lockfile=readonly
      - run: terraform -chdir=infra apply -input=false tfplan
```

`id-token: write` token isteme iznidir; AWS yetkisi değildir. Kimlik bilgileri eylemi geçici STS bilgileri sağlar ve AWS provider bunları ortamdan okur. Plan ve apply ayrı roller kullanır; apply onay bekleyip kaydedilmiş planı çalıştırır. Ayrıntılar için Terraform’un [`plan`](https://developer.hashicorp.com/terraform/cli/commands/plan) ve [`apply`](https://developer.hashicorp.com/terraform/cli/commands/apply) belgelerine bakın.

`tfplan` hassas işaretli değerleri içerebilir. Artifact erişimini sınırlayın, kısa süre saklayın ve güvenilmeyen pull request’ten yüklemeyin. İki job aynı olaydaki commit’i checkout edip aynı backend’i başlatır.

## 🛠️ Adım 5: Federasyonu ve Planı Doğrulayın

Zararsız bir değişiklikle pull request açın. Ayrı kontroller biçimlendirme ve doğrulamayı OIDC olmadan tamamlamalıdır. İnceleyip `main` ile birleştirdikten sonra plan job’ı plan rolünü üstlenip bir günlük artifact üretir. CloudTrail’da kullanıcı anahtarı yerine bu rol görünmelidir. `AccessDenied` durumunda subject uyuşmazlığını eksik kaynak izninden ayırın.

STS rolü üstlenme adımında hata veriyorsa Terraform kaynak izinlerine geçilmemiştir; önce sağlayıcı ARN’sini, `aud` değerini ve token’daki `sub` değerinin IAM koşuluyla tam eşleşmesini denetleyin. Kimlik bilgisi alındıktan sonra `init` sırasında hata varsa S3 bucket, state anahtarı veya kilit nesnesi izinlerine; `plan` sırasında hata varsa okunan AWS kaynaklarına bakın. CloudTrail’daki `AssumeRoleWithWebIdentity` olayını GitHub job günlüğündeki rolle ve çalıştırılan dal ya da ortamla karşılaştırın.

Planı inceleyip `production` dağıtımını onaylayın. Apply ayrı rolü üstlenerek kaydedilmiş planı çalıştırmalıdır. Plan güncel değilse iş akışını yeniden çalıştırıp yeni planı inceleyin. Başka bir dal plan subject’iyle eşleşmemeli; apply ayrıca ortam dal kuralıyla sınırlandırılır.

Komuttaki `tfplan` dosya adı önemlidir: Terraform yeni bir plan hesaplamak yerine incelenmiş dosyadaki işlemleri uygular ve bu kullanımda ayrıca etkileşimli onay istemez. Dosya bulunamazsa veya backend ile uyuşmazsa job başarısız olmalı; bu durumda artifact yolunu ya da state yapılandırmasını düzeltip planı yeniden üretin, onaysız yeni bir apply’a geçmeyin.

---

## 🏁 Sonuç

OIDC, kalıcı AWS anahtarını kısa ömürlü kimlik bilgileriyle değiştirir; tam subject değerleri, ayrı roller ve ortam onayı altyapı değişikliklerini sınırlar. Production öncesinde iki güven yolunu sınayın, eylemleri SHA ile sabitleyin ve kaynak izinleriyle state erişimini denetleyin. GitHub’ın subject biçimi değişirse IAM güven koşullarını ve workflow doğrulamalarını aynı değişiklikte güncelleyin. Ayrıca plan artifact’ını yalnızca üretildiği commit ve güvenilir job’larla ilişkilendirerek onay aşamasındaki belirsizliği azaltın.
