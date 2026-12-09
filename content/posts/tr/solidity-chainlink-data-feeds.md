---
title: Solidity ile Chainlink Data Feed Verisini Güvenli Okuma
publishedDate: '2026-09-22'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
summary: >-
  Pozitif yanıtı ve güncelliği denetleyen, feed ondalık hassasiyetini okuyan ve
  ağ adreslerini sabitlemeyen bir Solidity fiyat okuyucusu oluşturup test edin.
thumbnail: /images/solidity-chainlink-data-feeds-thumbnail.webp
topics:
  - id: solidity
    name: Solidity
    color: purple
  - id: ethereum
    name: Ethereum
    color: red
---

Bir oracle'ın döndürdüğü fiyatı uygulamada doğrudan kullanmak her zaman güvenli değildir. Bu eğitimde Chainlink Data Feed verisini proxy üzerinden okuyacak, yanıtı ve zaman damgasını kontrol edecek, feed'in ondalık hassasiyetini koruyacağız.

## 🌟 Ne Oluşturacaksınız?

Okuyucu, dağıtım sırasında feed proxy adresini ve izin verilen maksimum yaşı alır; ardından ham yanıtı, ondalık basamak sayısını ve güncellenme zamanını döndürür. Feed adresleri ve desteklenen pariteler ağa göre değiştiği için örnekte adres sabitlenmez. Chainlink, proxy üzerinden okumayı ve güncellik için `updatedAt` değerini denetlemeyi önerir. Ayrıntılar için [Data Feeds rehberini](https://docs.chain.link/data-feeds/using-data-feeds) ve [API başvurusunu](https://docs.chain.link/data-feeds/api-reference) inceleyin.

## 📋 Gereksinimler

- `forge` ve `cast` dahil Foundry kurulumu.
- Chainlink bağımlılığı için Node.js ve npm.
- Solidity ve EVM hakkında temel bilgi.
- Yalnızca herkese açık test ağına dağıtım yapacaksanız RPC endpoint'i ve fonlanmış test hesabı.

Yerel testler küçük bir mock feed kullanır; cüzdan, RPC kimliği veya test ağı bakiyesi gerektirmez.

## 🛠️ Adım 1: Foundry Projesi Oluşturun ve Arayüz Paketini Ekleyin

Proje oluşturup güncel Chainlink contracts paketini yükleyin. Solidity import'unun çözülebilmesi için npm paket dizinini Foundry kütüphane yoluna ekleyin.

```bash
forge init chainlink-price-reader --no-git
cd chainlink-price-reader
npm install @chainlink/contracts
```

`foundry.toml` dosyasına aşağıdaki ayarları ekleyin. Dosyada zaten `[profile.default]` bölümü varsa yeni bir tane eklemek yerine kütüphane ve remapping değerlerini mevcut bölüme birleştirin.

```toml filename="foundry.toml"
[profile.default]
src = "src"
out = "out"
libs = ["lib", "node_modules"]
remappings = ["@chainlink/contracts/=node_modules/@chainlink/contracts/"]
```

Arayüz import'u paketin güncel ortak yolunu kullanır. İlgisiz bir derleyici sürümünü kopyalamak yerine kurulu paketin pragma'sı ile proje yapılandırmasının uyumlu bir Solidity derleyicisi seçmesini sağlayın.

## 🛠️ Adım 2: Güncellik Kontrolü Yapan Okuyucuyu Yazın

`src/EthUsdReader.sol` dosyasını oluşturun. Okuyucu yapılandırmayı bir kez doğrular, ardından her okumada geçersiz ya da eski değerleri reddeder. `latestRoundData()` bir `int256` yanıt ve `updatedAt` zaman damgası döndürür; `decimals()` yanıtın ölçeğini açıklar.

```solidity filename="EthUsdReader.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AggregatorV3Interface} from "@chainlink/contracts/src/v0.8/shared/interfaces/AggregatorV3Interface.sol";

contract EthUsdReader {
    AggregatorV3Interface private immutable dataFeed;
    uint256 private immutable maxAge;

    error InvalidFeedAddress();
    error InvalidMaxAge();
    error InvalidPrice();
    error InvalidTimestamp();
    error StalePrice();

    constructor(address feedAddress, uint256 maxAgeSeconds) {
        if (feedAddress == address(0) || feedAddress.code.length == 0) {
            revert InvalidFeedAddress();
        }
        if (maxAgeSeconds == 0) revert InvalidMaxAge();

        dataFeed = AggregatorV3Interface(feedAddress);
        maxAge = maxAgeSeconds;
    }

    function readPrice()
        external
        view
        returns (int256 answer, uint8 feedDecimals, uint256 updatedAt)
    {
        (
            ,
            answer,
            ,
            updatedAt,

        ) = dataFeed.latestRoundData();

        if (answer <= 0) revert InvalidPrice();
        if (updatedAt == 0 || updatedAt > block.timestamp) {
            revert InvalidTimestamp();
        }
        if (block.timestamp - updatedAt > maxAge) revert StalePrice();

        feedDecimals = dataFeed.decimals();
    }
}
```

İşlev sabit bir ölçek varsaymak yerine ham yanıtı döndürür. Örneğin 8 ondalık basamaklı `250000000000` yanıtı `2500.00000000` değerini ifade eder; negatif yanıtları unsigned türe çevirmeyin ve her feed'in 8 basamak kullandığını varsaymayın. `answeredInRound` güncel arayüzde artık kullanılmamalıdır; güncellik kontrolünde bu alanı kullanmıyoruz.

## 🧪 Adım 3: Güncel ve Eski Yanıtları Yerelde Test Edin

Yalnızca testlerde kullanılan bu contract'lar okuyucunun ihtiyaç duyduğu iki arayüz işlevini taklit eder. Böylece canlı oracle'a bağlanmadan kontrolleri Forge ile sınayabilirsiniz.

```solidity filename="MockFeed.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract MockFeed {
    int256 private immutable answer;
    uint256 private immutable updatedAt;

    constructor(int256 initialAnswer, uint256 timestamp) {
        answer = initialAnswer;
        updatedAt = timestamp;
    }

    function decimals() external pure returns (uint8) {
        return 8;
    }

    function latestRoundData()
        external
        view
        returns (
            uint80 roundId,
            int256 currentAnswer,
            uint256 startedAt,
            uint256 lastUpdatedAt,
            uint80 answeredInRound
        )
    {
        return (1, answer, updatedAt, updatedAt, 1);
    }
}
```

Mock sözleşmesini `test/MockFeed.sol`, aşağıdaki testi ise `test/EthUsdReader.t.sol` konumuna yerleştirin. İlk test yanıt ile ölçeği doğrular. İkinci test, mock zamanını okuyucunun bir saatlik politikasını aşacak kadar geçmişe alır.

```solidity filename="EthUsdReader.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {EthUsdReader} from "../src/EthUsdReader.sol";
import {MockFeed} from "./MockFeed.sol";

contract EthUsdReaderTest is Test {
    function testReadPriceReturnsAnswerAndDecimals() public {
        vm.warp(10_000);
        MockFeed mock = new MockFeed(250_000_000_000, block.timestamp);
        EthUsdReader reader = new EthUsdReader(address(mock), 3_600);

        (int256 answer, uint8 feedDecimals, uint256 updatedAt) = reader.readPrice();

        assertEq(answer, int256(250_000_000_000));
        assertEq(feedDecimals, uint8(8));
        assertEq(updatedAt, uint256(10_000));
    }

    function testRejectsStaleAnswer() public {
        vm.warp(10_000);
        MockFeed mock = new MockFeed(250_000_000_000, 2_800);
        EthUsdReader reader = new EthUsdReader(address(mock), 3_600);

        vm.expectRevert(EthUsdReader.StalePrice.selector);
        reader.readPrice();
    }

    function testAcceptsAnswerAtMaxAge() public {
        vm.warp(10_000);
        MockFeed mock = new MockFeed(1, 6_400);
        EthUsdReader reader = new EthUsdReader(address(mock), 3_600);
        reader.readPrice();
    }

    function testRejectsNonPositiveAnswer() public {
        vm.warp(10_000);
        MockFeed mock = new MockFeed(0, block.timestamp);
        EthUsdReader reader = new EthUsdReader(address(mock), 3_600);
        vm.expectRevert(EthUsdReader.InvalidPrice.selector);
        reader.readPrice();
    }

    function testRejectsInvalidTimestamps() public {
        vm.warp(10_000);
        MockFeed missing = new MockFeed(1, 0);
        MockFeed future = new MockFeed(1, 10_001);
        EthUsdReader missingReader = new EthUsdReader(address(missing), 3_600);
        EthUsdReader futureReader = new EthUsdReader(address(future), 3_600);
        vm.expectRevert(EthUsdReader.InvalidTimestamp.selector);
        missingReader.readPrice();
        vm.expectRevert(EthUsdReader.InvalidTimestamp.selector);
        futureReader.readPrice();
    }
}
```

Derlemeyi ve testleri çalıştırın:

```bash
forge build
forge test
```

Derleme Chainlink arayüz import'unu çözmeli ve okuyucuya ait beş test de geçmelidir. Tam maksimum yaştaki yanıt kabul edilir; daha eski yanıt reddedilir. Eski yanıt testi beklenmedik biçimde başarılı olursa mock zaman damgası ile `maxAgeSeconds` arasındaki farkın sınırı aştığını doğrulayın. Bu mock'lar canlı feed'i, piyasa verisini veya ağ erişilebilirliğini doğrulamaz.

## ▶️ Adım 4: Doğru Ağ Feed'ini Seçip Okuyun

Dağıtımdan önce Chainlink'in [Price Feed Addresses](https://docs.chain.link/data-feeds/price-feeds/addresses) dizininden hedef ağ ve parite için doğru proxy adresini bulun. Constructor beklenen arayüze sahip herhangi bir contract adresini kabul eder, pariteyi doğrulamaz; bu nedenle proxy'yi ve açıklamasını ayrıca teyit edin. Adres ile RPC URL'sini güvenilir yapılandırmadan alın; başka bir ağın adresini kullanmayın ve örnek adresi tüm ağlar için geçerli saymayın.

`deployer` adında Foundry keystore hesabı oluşturduktan sonra Sepolia gibi bir test ağına dağıtabilirsiniz:

```bash
forge create src/EthUsdReader.sol:EthUsdReader \
  --rpc-url "$SEPOLIA_RPC_URL" \
  --account deployer \
  --broadcast \
  --constructor-args "$ETH_USD_FEED_PROXY" 3600
```

`--broadcast` olmadan `forge create` yalnızca deneme çalıştırması yapar ve sözleşmeyi dağıtmaz. İşlem onaylandıktan sonra `READER_ADDRESS` değişkenine dağıtılan adresi yazın ve salt okunur çağrı yapın:

```bash
cast call "$READER_ADDRESS" \
  "readPrice()(int256,uint8,uint256)" \
  --rpc-url "$SEPOLIA_RPC_URL"
```

Sonuç ham yanıtı, feed ondalık basamaklarını ve güncellenme zamanını içermelidir. Bunları birlikte yorumlayın; tek başına ham tamsayı insan tarafından okunabilir bir USD değeri değildir. Örnekteki bir saatlik eşik evrensel Chainlink ayarı değil, uygulama politikasıdır. Feed'in heartbeat ve sapma davranışına, ayrıca kullanım riskine göre bir sınır seçin.

:::warning
Bu örnek L2 Sequencer Uptime kontrolü içermez. Fiyatı okumadan önce ağın Sequencer Uptime Feed'ini ve toparlanma bekleme süresini doğrulamadan, riske duyarlı L2 kararlarında kullanmayın. Gereken yerlerde uygulamaya özel alt ve üst fiyat sınırları ekleyin; hata durumlarını fork üzerinde veya uygun mock'larla sınayın.
:::

---

## 🏁 Sonuç

Okuyucu artık feed proxy kullanıyor, ondalık ölçeği koruyor ve pozitif olmayan, geçersiz zamanlı ya da eski yanıtları reddediyor. Üretime almadan önce ağ ve pariteyi doğrulayın, güncellik ve fiyat sınırlarını ürün riskine göre ayarlayın, gerektiğinde L2 sequencer kontrolü ekleyin ve contract'ı bağımsız güvenlik incelemesinden geçirin.
