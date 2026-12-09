---
title: 'Solidity Temelleri: Tipler ve Fonksiyonlar'
publishedDate: '2026-08-14'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'Remix’te küçük bir sözleşme dağıtarak Solidity değer tiplerini, state ve yerel değişkenleri, fonksiyon görünürlüğü ve değiştirilebilirliğini, ayrıca storage, memory ve calldata’yı öğrenin.'
thumbnail: '/images/solidity-types-variables-functions-thumbnail.webp'
readingTime: '7 dk okuma'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'beginner-guide'
    name: 'Başlangıç Rehberi'
    color: 'pink'
---

Solidity sözleşmeleri sıradan programlara benzer; ancak state değerleri blokzincirde kalıcı olabilir ve fonksiyonlar başka hesaplar tarafından çağrılabilir. Bu rehberde küçük bir sözleşmeyi okuyabilmek için gereken tipleri ve fonksiyon kurallarını öğrenecek, ardından davranışını Remix’in yerel sanal makinesinde doğrulayacaksınız.

## 🌟 Neler Öğreneceksiniz?

Kalıcı state ile geçici yerel değerleri ayırt edecek; `uint256`, `bool`, `address` ve `string` kullanacak; görünürlük ile değiştirilebilirlik belirleyicilerinin ne yaptığını anlayacaksınız. Ayrıca referans tiplerinde veri konumunun neden gerektiğini göreceksiniz. Örnekte yetkilendirmeyi göstermek için kısa bir sahip kontrolü var; çünkü bir fonksiyonun veya değişkenin `public` olması tek başına onu korumaz.

Solidity’de tipler değer ve referans tipleri olarak sınıflandırılır. Tamsayılar, boolean değerler ve adresler değer tipidir; atama sırasında değerleri kopyalanır. String’ler, diziler ve struct’lar referans tipidir ve fonksiyon içinde tanımlandıklarında bir veri konumu gerektirir. Tip sistemi ve konumlar için [Solidity tip başvurusuna](https://docs.soliditylang.org/en/latest/types.html) bakabilirsiniz.

## 📋 Gereksinimler

- Erişebildiğiniz bir tarayıcı ve [Remix](https://remix.ethereum.org/); cüzdan, bakiye veya yerel derleyici gerekmez.
- Bir programlama dilindeki değişken ve fonksiyon kavramlarına temel aşinalık.
- Bu alıştırmada Remix VM kullanın. Bu, Ethereum ana ağı veya herkese açık bir test ağı değil, yerel bir simülasyondur.

## 🛠️ Adım 1: Temel Tipleri Tanıyın

`uint256`, negatif değer alamayan işaretsiz 256 bitlik bir tamsayıdır; `uint` bunun takma adıdır. Solidity 0.8 ve sonrası taşmayı kontrol eder, sonuç tipe sığmıyorsa işlemi geri alır. `bool`, `true` veya `false` tutar. `address`, bir hesap ya da sözleşmenin 20 baytlık adresidir; `address payable` türü `transfer` ve `send` üyelerini sunar, düşük seviyeli `call{value: ...}` ile de Ether gönderilebilir. `string` metni temsil eder, ancak doğrudan karakter indeksleme veya çalışma zamanında UTF-8 doğrulaması sağlamaz. Bayt düzeyinde işlemler için `bytes` tipine dönüştürün.

State değişkenleri sözleşme gövdesinde tanımlanır ve sözleşme state’inde kalıcıdır. Yerel değişken bir fonksiyon içinde tanımlanır ve yalnızca o çağrı yürütülürken bulunur. Yerel değer tipleri çağrı sona erdikten sonra kalıcı olmaz. Referans tiplerinde ise kurallar, verinin kalıcı depolamada mı yoksa geçici çağrı verisinde mi bulunduğuna göre değişir; bunu sonraki adımda göreceğiz.

## 🛠️ Adım 2: Görünürlük, Değiştirilebilirlik ve Veri Konumu Seçin

Görünürlük, üyeye nereden erişilebildiğini belirtir; kimin çağırmaya yetkili olduğunu değil. `public` fonksiyonlar dışarıdan ve içeriden çağrılabilir; `public` state değişkeni otomatik bir okuma fonksiyonu oluşturur. `external` dış çağrılar içindir. `internal` üyeler sözleşmede ve türetilmiş sözleşmelerde, `private` üyeler yalnızca tanımlandıkları sözleşmede kullanılabilir. Bu anahtarlar zincir verisini gizlemez; herkese açık zincirde parola veya özel anahtar saklamayın. Solidity’nin [görünürlük ve getter belgeleri](https://docs.soliditylang.org/en/latest/contracts.html#visibility-and-getters) ayrıntıları açıklar.

Değiştirilebilirlik, fonksiyonun state ile etkileşimini açıklar. `view` kalıcı state’i okur ama değiştiremez; `pure` state’i ne okur ne değiştirir. `payable` Ether alabilir; anahtar yazılmayan fonksiyon varsayılan olarak alamaz. Bunların hiçbiri çağırana izin vermez. Veri konumları farklı bir soruyu yanıtlar:

- `storage`, kalıcı sözleşme state’ini ifade eder. Storage değerindeki değişiklik kalıcı olur.
- `memory`, bir çağrı boyunca geçici ve değiştirilebilir bir alandır. String döndürürken dönüş konumu olarak `memory` kullanılır.
- `calldata`, geçici ve salt okunur girdi verisidir. Harici fonksiyonlardaki string veya dizi parametreleri için uygundur; fonksiyonun girdiyi değiştirmesini engeller.

Bu konumlar `uint256` veya `bool` değil, string, dizi ve struct gibi referans tiplerine uygulanır. `calldata` string’ini state’e atamak içeriği storage’a kopyalar. Ayrıntılar resmi [veri konumu rehberindedir](https://docs.soliditylang.org/en/latest/types.html#data-location).

## 🛠️ Adım 3: Küçük Bir Sözleşme Yazın

Remix’te `SolidityBasics.sol` dosyası oluşturup aşağıdaki eksiksiz örneği yapıştırın. Sözleşme bir mesaj ve sayaç saklar. Sahip kontrolü yalnızca mesaj güncellemelerini korur; sayaç artırma işlemi bilerek herkese açıktır.

```solidity filename="SolidityBasics.sol" {18}
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract SolidityBasics {
    uint256 public count;
    bool public isActive = true;
    address public owner;
    string private message;

    event MessageChanged(address indexed caller, string newMessage);

    constructor(string memory initialMessage) {
        owner = msg.sender;
        message = initialMessage;
    }

    function updateMessage(string calldata nextMessage) external {
        require(msg.sender == owner, "Not owner");
        message = nextMessage;
        emit MessageChanged(msg.sender, nextMessage);
    }

    function readMessage() external view returns (string memory) {
        return message;
    }

    function incrementBy(uint256 amount) external returns (uint256) {
        uint256 nextCount = count + amount;
        count = nextCount;
        return nextCount;
    }

    function previewIncrement(uint256 amount) external view returns (uint256) {
        return count + amount;
    }
}
```

`count`, `isActive`, `owner` ve `message` state; `nextCount` yerel değişkendir. Constructor memory string alır; `updateMessage` salt okunur calldata alıp storage’a kopyalar. `readMessage` state’ten memory kopyası döndürür. Sayaç fonksiyonları state değiştiren dönüşü ve salt okunur `view` çağrısını gösterir. Herkes `incrementBy` çağırabilir; `updateMessage` önce `msg.sender` değerini denetler.

## 🛠️ Adım 4: Remix’te Derleyip Dağıtın

Gerekirse editörün yanında [Remix’in oluşturma ve dağıtma rehberini](https://remix-ide.readthedocs.io/en/latest/create_deploy.html) açın.

1. `^0.8.24` ile uyumlu bir Solidity derleyici sürümü seçip `SolidityBasics.sol` dosyasını derleyin. Başarılı derlemede `SolidityBasics` hata olmadan listelenmelidir.
2. Deploy & Run panelini açın, `Remix VM` ortamlarından birini seçin ve sözleşme olarak `SolidityBasics`’i belirleyin.
3. Constructor’ın string argümanına `Hello, Solidity!` yazıp Deploy’a tıklayın. Dağıtılan sözleşme panelde görünmelidir.

Remix VM tarayıcıda çalışan, silinebilir bir blokzincir simülasyonudur. Bu ders boyunca ortamı Remix VM’de bırakın; cüzdan bağlamayın veya herkese açık bir zincire işlem göndermeyin. Remix’in [Deploy & Run belgeleri](https://remix-ide.readthedocs.io/en/latest/run.html) ortamı ve sözleşmeyle etkileşim kontrollerini açıklar.

## 🧪 Adım 5: Çağrıları, Dönüşleri ve Yetkilendirmeyi Doğrulayın

Dağıtılan sözleşme örneğini genişletin ve sonuçları şu sırayla kontrol edin:

1. `owner` dağıtım hesabını, otomatik `count` getter’ı `0` değerini, `isActive` `true` değerini, `readMessage` ise `Hello, Solidity!` metnini döndürmelidir.
2. `incrementBy` alanına `3` gönderin. Remix `3` göstermeli ve `count` çağrısı da `3` dönmelidir.
3. `previewIncrement` fonksiyonunu `2` ile çağırın. `count` değişmeden `5` dönmelidir. Remix bu `view` çağrısını state değiştiren işlem olmadan değerlendirebilir.
4. Dağıtım hesabıyla `updateMessage` fonksiyonuna `Variables are state` gönderin ve sonucu `readMessage` ile doğrulayın. Remix VM hesabını değiştirip tekrar deneyin: çağrı `Not owner` hatasıyla geri alınmalı, mesaj değişmemelidir.

Görünürlük erişim kontrolü değildir: `public` getter’ı açar ama `count` değerine doğrudan atama izni vermez; `external` fonksiyonu dışarı açar ama çağıranları sınırlamaz. Yetkilendirme için açık kontrol gerekir. Üretimde [OpenZeppelin Contracts erişim kontrolünü](https://docs.openzeppelin.com/contracts/5.x/access-control) değerlendirin ve ayrıcalıklı akışları test edin.

---

## 🏁 Sonuç

Tek bir dağıtılabilir örnekte değer tiplerini, kalıcı state’i, yerel değişkenleri, fonksiyon görünürlüğü ve değiştirilebilirliğini, ayrıca `storage`/`memory`/`calldata` ayrımını kullandınız. Sözleşmeyi genişletmeden önce yetkili ve yetkisiz çağrılar için test ekleyin; gizlilik için `private` anahtarına güvenmeyin ve gerçek varlıkları yöneten kodu güvenlik incelemesinden geçirin.
