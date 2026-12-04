---
title: 'Solidity’ye İlk Adım: Remix ile İlk Akıllı Sözleşmeni Yaz'
publishedDate: '2026-11-30'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Küçük bir Solidity sayaç sözleşmesi yazın, Remix’te derleyip Remix VM’ye dağıtın; okuma çağrılarıyla durum değiştiren işlemlerin farkını görün.'
thumbnail: '/images/solidity-remix-first-smart-contract-thumbnail.webp'
readingTime: '5 dk okuma'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'remix'
    name: 'Remix'
    color: 'orange'
  - id: 'beginner-guide'
    name: 'Başlangıç Rehberi'
    color: 'pink'
---

İlk akıllı sözleşmenizi yazmak için bilgisayarınıza derleyici kurmanız veya cüzdan bağlamanız gerekmez. Bu rehberde tarayıcıdaki Remix ile bir sayaç oluşturacak, derleyip simüle edilmiş bir blokzincire dağıtacak ve durumunun nasıl değiştiğini gözlemleyeceksiniz.

## 🌟 Genel Bakış

Sözleşmede `count` adında bir `uint256` durum değişkeni ve `increment` adında bir fonksiyon bulunuyor. Solidity, başlangıç değeri atanmamış tamsayı durum değişkenlerini sıfırla başlatır. `count` değişkeni `public` olduğu için Solidity otomatik bir getter oluşturur; dolayısıyla değeri okumak için ayrıca fonksiyon yazmanız gerekmez. `increment` saklanan durumu değiştirdiğinden VM’de işlem olarak çalışır. [Solidity akıllı sözleşmelere giriş belgesi](https://docs.soliditylang.org/en/latest/introduction-to-smart-contracts.html) durum değişkenleri ve getter kavramlarını açıklar.

Amacımız üretimde kullanılacak bir sayaç geliştirmek değil, ilk akıllı sözleşme akışını anlamak. Remix’in [sözleşme oluşturma ve dağıtma rehberi](https://remix-ide.readthedocs.io/en/latest/create_deploy.html) de kaynak dosyasından VM’deki sözleşme örneğine uzanan bu süreci izler.

## 📋 Gereksinimler

- İnternet erişimi olan güncel bir tarayıcı. [Remix IDE’yi](https://remix.ethereum.org/) açın; bilgisayarınıza Solidity kurmanız gerekmez.
- Remix kaynak kodu düzenleyicisi içerdiği için ayrı bir metin düzenleyici isteğe bağlıdır.
- Kod dosyaları, fonksiyonlar ve sayılar hakkında temel bilgi yararlıdır. Bu çalışma için cüzdan, test ağı token’ı veya blokzincir hesabı gerekmez.

## 🛠️ Adım 1: Solidity Dosyası Oluşturun

Remix’te File Explorer’ı kullanarak `Counter.sol` adında bir dosya oluşturun. Remix’in panel adları ve yerleşimi zamanla değişebilir; bu akış için File Explorer, Solidity Compiler ve Deploy & Run Transactions araçları yeterlidir. Derlemeden önce `Counter.sol` dosyasının düzenleyicide etkin olduğundan emin olun.

## 🛠️ Adım 2: Sayaç Sözleşmesini Yazın

Aşağıdaki sözleşmenin tamamını `Counter.sol` dosyasına yapıştırın:

```solidity filename="Counter.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract Counter {
    uint256 public count;

    function increment() external {
        count += 1;
    }
}
```

SPDX satırı kaynak dosyanın lisansını belirtir; tek başına kullanım izni vermez. `pragma`, kaynak kodun kabul ettiği derleyici sürümlerini bildirir. Buradaki `^0.8.24`, Solidity 0.8.24 ve onunla uyumlu sonraki 0.8.x sürümlerine izin verir; 0.9.0 ve sonrasını kapsamaz. Derleyiciyi kurmaz veya seçmez. [Solidity sürüm pragma belgesi](https://docs.soliditylang.org/en/latest/layout-of-source-files.html#version-pragma) bu uyumluluk denetimini açıklar.

`uint256`, işaretsiz 256 bitlik bir tamsayıdır. `public`, `count` için otomatik bir okuma fonksiyonu oluşturur. Bu örnekte `external`, `increment` fonksiyonunun sözleşme dışından çağrıldığını belirtir. Fonksiyon, sözleşmenin kalıcı durumuna bir ekler. Solidity 0.8 ve sonrasında aritmetik taşma sessizce başa dönmek yerine varsayılan olarak işlemi geri alır.

## 🛠️ Adım 3: Uyumlu Derleyiciyi Seçip Derleyin

Remix’in Solidity Compiler aracını açın. Derleyici sürümü listesinden 0.8.24’ü veya pragma’nın kabul ettiği başka bir 0.8.x sürümünü seçin. Sonuçları tekrarlanabilir kılmak için seçtiğiniz tam sürümü not edin; kesin sürüm tekrarlanabilirliğinin önemli olduğu projelerde pragma belirli bir sürüme sabitlenebilir. Remix bir sözleşme seçmenizi isterse `Counter`’ı seçin ve derlemeyi başlatın. [Remix derleyici belgesi](https://remix-ide.readthedocs.io/en/latest/compile.html) sürüm seçicisini ve derleme akışını açıklar.

Başarılı derleme, dağıtım için gereken sözleşme arayüzünü ve bytecode’u üretir. Derleyicide hata olmadığını ve seçilen sözleşmenin `Counter` olduğunu kontrol edin. Uyarı, her zaman derlemenin başarısız olduğu anlamına gelmez; yine de mesajı okuyun. Sürüm uyuşmazlığında genellikle seçilen derleyici kaynak dosyasındaki `pragma` koşulunu karşılamıyordur.

## 🛠️ Adım 4: Remix VM’ye Dağıtın

Deploy & Run Transactions aracını açın ve adı `Remix VM` ile başlayan bir ortam seçin. Bu ortam, Ethereum mainnet’i, herkese açık bir test ağı veya başka bir zincir değil, Remix’in yerel EVM simülasyonudur. Cüzdan ya da gerçek fon gerektirmeden işlemleri deneyebilmeniz için test hesapları ve simüle edilmiş bakiyeler sağlar. Ortamlar hakkında daha fazla bilgi için [Remix Deploy & Run belgesine](https://remix-ide.readthedocs.io/en/latest/run.html) bakın.

`Counter`’ın seçili olduğundan emin olun ve dağıtın; bu sözleşmenin constructor parametresi yoktur. Dağıtım, VM’de sözleşme örneği oluşturan bir işlemdir. Tamamlandığında örneği dağıtılmış sözleşmeler bölümünde bulun. İlk `count` değeri `0` olmalıdır; çünkü Solidity bu tamsayı durum değişkenini varsayılan değeriyle başlatır.

## 🛠️ Adım 5: Değeri Okuyun, Değiştirin ve Sonucu İnceleyin

Dağıtılan sözleşme örneğindeki otomatik `count` kontrolünü kullanarak mevcut değeri okuyun. Sonuç `0` olmalıdır. Getter durumu değiştirmediğinden Remix bu çağrıyı, durum değiştiren bir işlem göndermeden çalıştırabilir.

Şimdi `increment` fonksiyonunu çağırın. Sözleşme depolamasına yazdığı için Remix VM’ye bir işlem gönderir. İşlemin başarılı olduğunu görene kadar bekleyin, ardından `count` değerini yeniden okuyun. Beklenen sonuç `1`’dir. `increment` fonksiyonunu bir kez daha çağırıp değerin `2` olduğunu doğrulayın. İşlem sonucu, başarılı bir durum değişikliğini yalnızca veri döndüren bir okumadan ayırt etmenizi sağlar.

Çağrı başarısız olursa önce sözleşmenin derlendiğini, doğru dağıtılmış örneğin seçili olduğunu ve ortamın hâlâ Remix VM olduğunu kontrol edin. İkinci bir örnek dağıtırsanız onun sayacı birbirinden bağımsız olarak sıfırdan başlar. Simüle edilmiş ortamı sıfırlamak veya değiştirmek de yerel hesapları, dağıtımları ve durumu silebilir.

---

## 🏁 Sonuç

Tarayıcıdan ayrılmadan bir Solidity sözleşmesi oluşturdunuz, derlediniz, dağıttınız, okudunuz ve güncellediniz. Remix VM, öğrenme için yalıtılmış bir ortamdır: adresi ve işlemleri herkese açık bir blokzincirde yayımlanmaz, oradaki durum da gerçek zincire taşınmaz. Gerçek bir ağa dağıtımdan veya fon kullanmaktan önce test ve güvenlik pratiklerini öğrenin; zinciri, cüzdanı, kaynak kodunu ve derleyici ayarlarını dikkatle doğrulayın.
