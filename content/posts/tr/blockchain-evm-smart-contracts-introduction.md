---
title: 'Blockchain ve EVM’e Giriş: Akıllı Sözleşmeler Nasıl Çalışır?'
publishedDate: '2026-08-16'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'Blok, işlem, hesap, EVM, bytecode, ABI ve gas kavramlarının ilişkisini öğrenin; ardından küçük bir Solidity sözleşmesini Remix’te güvenle derleyip çalıştırın.'
thumbnail: '/images/blockchain-evm-smart-contracts-introduction-thumbnail.webp'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'ethereum'
    name: 'Ethereum'
    color: 'red'
  - id: 'evm'
    name: 'EVM'
    color: 'cyan'
---

Akıllı sözleşme, yürütülmesi ve kalıcı verisi blokzincir ağı tarafından yönetilen programdır. Bu rehber işlemlerin paylaşılan durumu nasıl değiştirdiğini, Ethereum Virtual Machine’in (EVM) ne çalıştırdığını ve cüzdanın rolünü anlatır; ardından gerçek varlık kullanmadan küçük bir sözleşme çalıştırır.

## 🌟 Genel Bakış

Akıllı sözleşme geliştirme açısından Ethereum’u çoğaltılmış bir durum makinesi olarak düşünün. Durum; hesapları, bakiyeleri, nonce değerlerini, kodu ve sözleşme depolamasını içerir. Geçerli işlemlerin bloktaki sırayla uygulanması durumu ilerletir. Bloklar işlemleri ve state root gibi verilere kriptografik taahhütleri gruplar; her hesabın güncel verilerinin okunabilir kopyası değildir.

EVM, sözleşme bytecode’unun durumu nasıl değiştireceğini tanımlar. Aynı işlemi aynı önceki duruma ve kurallara göre uygulayan düğümlerin aynı sonuca ulaşması, bağımsız katılımcıların uzlaşmasını sağlar. Ayrıntılar için Ethereum’un [blok](https://ethereum.org/developers/docs/blocks/), [işlem](https://ethereum.org/developers/docs/transactions/) ve [EVM](https://ethereum.org/developers/docs/evm/) belgelerine bakın.

Solidity, EVM programlarını yüksek seviyeli ifadelerle yazmayı sağlar. Derleyici, dağıtılabilir EVM bytecode’u ve çağrı argümanlarını kodlayıp çözmeye yarayan ABI’yi üretir. Solidity EVM uyumlu ağlarda kullanılır; her blokzincirin yerel dili değildir.

## 📋 Gereksinimler

- Remix’i kullanmak için güncel bir tarayıcı ve internet erişimi: [remix.ethereum.org](https://remix.ethereum.org/).
- Bu alıştırma için cüzdan, kripto para, komut satırı aracı veya ücretli ağ erişimi gerekmez.
- Değişken ve fonksiyon bilgisi yararlıdır, ancak şart değildir.

:::warning
Remix’in yerleşik JavaScript VM ortamı tarayıcıdaki yerel geliştirme ağıdır, Ethereum mainnet değildir. Kurtarma kelimelerinizi veya özel anahtarınızı tanımadığınız bir siteye girmeyin.
:::

## 🛠️ Adım 1: Blok, İşlem ve Durum Modelini Kurun

Ortak durumunda `0` yazan bir sayaç düşünün. Ethereum’da bunu `1` yapmak için bir işlem imzalanıp düğüme gönderilir, ağ kurallarına göre denetlenir ve bloğa alınıp çalıştırılır. Yeni durum katılımcılara iletilir ve doğrulanır.

İşlem sırası önemlidir: geçişler bakiyeleri, nonce değerlerini ve sözleşme depolamasını değiştirebilir. Bloklar bu sırayı ve sonucu doğrulamaya yarayan kriptografik taahhütleri kaydeder. Hash bağlantıları ve konsensüs geçmişi değiştirmeyi zorlaştırır, imkânsız kılmaz: yakın tarihli bloklar yeniden düzenlenebilir ve protokol güncellemeleri kuralları değiştirebilir. Uygulamalar yeni eklenen işlemi anında geri döndürülemez saymamalı, uygun onayları beklemelidir.

## 🛠️ Adım 2: Hesap, Cüzdan, RPC ve Ağ Kavramlarını Ayırın

Geleneksel hesap modelinde harici olarak sahip olunan hesap (EOA) özel anahtarla kontrol edilir ve işlem imzalar. Sözleşme hesabının adresinde kod ve kalıcı depolama vardır; başka bir hesap çağırdığında kodu çalışır. Sözleşme kendi başına işlem gönderemez.

Cüzdan anahtarları kullanmaya, istekleri incelemeye ve işlem imzalamaya yarar; sözleşmeyi ağ adına çalıştırmaz. RPC uç noktası, zincir verisi okumak veya imzalı işlem göndermek için düğümün/sağlayıcının sunduğu API’dir. Ağ, durum değişikliklerini doğrulayıp yürüten düğümler ve kurallardır. Özetle cüzdan imzalar, RPC isteği taşır, ağ işlemi yürütür.

Yazma işlemi sözleşme adresini ve kodlanmış çağrı verisini taşır. Okuma ise bir düğümde seçili durum üzerinden simüle edilebilir; işlem olarak yayımlanmaz ve durumu değiştirmez.

## 🛠️ Adım 3: Solidity’nin Neye Derlendiğini Görün

EVM, Solidity kaynak kodunu çalıştırmaz. Derleyici oluşturma bytecode’u, çalışma zamanı bytecode’u ve ABI gibi derleme bilgileri üretir. Dağıtımda oluşturma kodu çalışır ve yeni adreste saklanacak runtime kodunu döndürür; sonraki çağrılar bu kodu yürütür.

Application Binary Interface (ABI), çağrı ve sonuçları kodlama/çözme şemasıdır. `setNumber(42)` bir fonksiyon seçicisi ve kodlanmış argümana dönüşür. ABI istemcilerin çağrı oluşturup yorumlamasını sağlar; çalıştırılabilir kod değildir. Solidity’nin [akıllı sözleşme girişini](https://docs.soliditylang.org/en/latest/introduction-to-smart-contracts.html) ve [ABI tanımını](https://docs.soliditylang.org/en/latest/abi-spec.html) inceleyin.

## 🛠️ Adım 4: Küçük Bir Solidity Sözleşmesi Yazın

Remix’te `Counter.sol` oluşturun. Sözleşme bir sayı saklar, otomatik getter sunar ve yazma işleminden sonra event yayımlar.

```solidity filename="Counter.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract Counter {
    uint256 public number;

    event NumberChanged(uint256 newNumber, address indexed changedBy);

    function setNumber(uint256 newNumber) external {
        number = newNumber;
        emit NumberChanged(newNumber, msg.sender);
    }

    function increment() external {
        number += 1;
        emit NumberChanged(number, msg.sender);
    }
}
```

`uint256`, işaretsiz 256 bitlik tam sayıdır. `public` değişken için otomatik `number` getter’ı üretilir; iki `external` fonksiyon da dışarıdan çağrılabilir. `msg.sender` çağıranın adresidir. Erişim kontrolü olmadığı için herkes sayacı değiştirebilir; bu kod yalnızca demo içindir.

## 🧪 Adım 5: Remix’te Derleyin, Dağıtın ve Doğrulayın

Solidity Compiler panelinde `^0.8.20` ile uyumlu derleyici seçip `Counter.sol` dosyasını derleyin. Başarılı olunca Deploy & Run panelinde Remix VM’i ve `Counter`’ı seçip Deploy’a basın. Bu işlem mainnet’e gitmez ve gerçek ETH kullanmaz. Ayrıntılar için [Deploy & Run belgesine](https://remix-ide.readthedocs.io/en/latest/run.html) bakın.

`number` getter’ı önce `0` döndürmelidir. `increment` başarılı olunca değer `1`; `setNumber` fonksiyonuna `42` verince değer `42` olur. İşlem kaydında `NumberChanged` event’leri görünür. Derleme başarısızsa derleyici sürümünü ve dosya içeriğini kontrol edin.

## 🛠️ Adım 6: Örneği Gas ve Okuma Çağrılarıyla İlişkilendirin

`increment` ve `setNumber` kalıcı depolamayı değiştirir; herkese açık ağda işlem olarak zincire alınır ve gas tüketir. Gas, EVM işini ölçer. Gönderen kullanılan gas ve ağ ücret kurallarına göre ödeme yapar, ayrıca gas limitini belirler. Dağıtım da kod oluşturup sakladığı için gas harcar.

`number` getter’ını okumak işlem oluşturmaz ve zincir üstü işlem ücreti almaz; RPC sağlayıcısı yine de istekleri sınırlayabilir. Yazma işlemi revert ederse sözleşme değişiklikleri geri alınır, ancak bloğa alınmış başarısız işlem gas tüketebilir. Ayrıntılar Ethereum’un [gas](https://ethereum.org/developers/docs/gas/) ve [sözleşmelerle etkileşim](https://ethereum.org/developers/docs/smart-contracts/interacting/) belgelerinde.

---

## 🏁 Sonuç

Bloklar işlemleri sıralar, işlemler durumu değiştirir, EVM bytecode’u yürütür. Solidity ve ABI geliştirme/çağrı katmanlarını; cüzdan ve RPC ise imzalama ve iletimi sağlar. Değerli varlıkları yöneten sözleşmelere geçmeden önce yetkisiz değişikliği engelleyen testler ekleyin.
