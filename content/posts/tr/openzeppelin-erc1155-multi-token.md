---
title: 'OpenZeppelin ile ERC-1155 Çoklu Token Sözleşmesi'
publishedDate: '2026-10-16'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'Tekli ve toplu transfer, operatör izinleri, alıcı kontrolleri ve token metadatası içeren, sahibi tarafından mint edilen bir ERC-1155 sözleşmesi geliştirin ve test edin.'
thumbnail: '/images/openzeppelin-erc1155-multi-token-thumbnail.webp'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'openzeppelin'
    name: 'OpenZeppelin'
    color: 'green'
  - id: 'ethereum'
    name: 'Ethereum'
    color: 'red'
  - id: 'testing'
    name: 'Test'
    color: 'orange'
---

Oyun eşyaları ve koleksiyon ürünleri için her zaman her türü ayrı bir sözleşmede tutmak gerekmez. ERC-1155, birden fazla token ID'sinin bakiyesini tek sözleşmede tutar ve birden fazla türün tek işlemde transfer edilmesini destekler. Bu yazıda sahibi tarafından mint edilen bir envanter oluşturup izinleri, transferleri ve hata durumlarını yerelde test edeceğiz.

## 🌟 Envanter Nasıl Çalışır?

Her ID bir token türünü belirtir ve her adres o türden belirli miktarda tutabilir. ID `1` birbirinin yerine geçebilen iksirleri, ID `2` ise bir koleksiyon ürününü temsil edebilir. ERC-1155, ID `2` için kendiliğinden benzersizlik sağlamaz: bunun için arzı sınırlayan bir üretim politikası gerekir. Örneğimizde böyle bir sınır yoktur ve sahip herhangi bir ID için tekrar tekrar mint işlemi yapabilir.

OpenZeppelin standart bakiye, transfer, izin ve alıcı kontrollerini sağlar. Biz de yalnızca sahibin çağırabildiği iki mint metodu ekleyeceğiz. [ERC-1155 standardı](https://eips.ethereum.org/EIPS/eip-1155) arayüzleri, [OpenZeppelin ERC-1155 rehberi](https://docs.openzeppelin.com/contracts/5.x/erc1155) ise uygulamayı açıklar.

## 📋 Gereksinimler

- `forge` içeren Foundry ve Git kurulu olmalı; `forge --version` ve `git --version` ile doğrulayın.
- Solidity, adresler ve terminal hakkında temel bilgi. Bağımlılıkları ve derleyiciyi indirmek için internet bağlantısı gerekir.
- Örnekte Solidity `0.8.31` ve OpenZeppelin Contracts `5.6.0` kullanılır. Testler yerel EVM üzerinde çalışır; cüzdan, bakiye, RPC adresi veya herkese açık ağa dağıtım gerekmez.

## 🛠️ Adım 1: Foundry Projesini Hazırlayın

Ayrı bir proje oluşturun ve OpenZeppelin'in sabitlenmiş sürümünü kurun. `forge init`, test tabanını ve cheatcode'ları sağlayan `forge-std` bağımlılığını da kurar.

```bash
forge init erc1155-inventory
cd erc1155-inventory
forge install OpenZeppelin/openzeppelin-contracts@v5.6.0
```

`foundry.toml` içinde derleyiciyi ve import eşlemelerini ayarlayın; oluşturulan diğer ayarları koruyun:

```toml filename="foundry.toml"
[profile.default]
src = "src"
test = "test"
libs = ["lib"]
solc_version = "0.8.31"
remappings = [
  "forge-std/=lib/forge-std/src/",
  "@openzeppelin/contracts/=lib/openzeppelin-contracts/contracts/"
]
```

Artık `src/`, `test/`, `lib/forge-std/` ve `lib/openzeppelin-contracts/` dizinleri bulunmalıdır. İlk derleme sırasında derleyici indirilebilir.

## 🛠️ Adım 2: Sözleşmeyi Oluşturun

`src/IremItems.sol` dosyasını oluşturun:

```solidity filename="IremItems.sol"
// SPDX-License-Identifier: MIT
pragma solidity 0.8.31;

import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract IremItems is ERC1155, Ownable {
    uint256 public constant POTION = 1;
    uint256 public constant RELIC = 2;

    constructor(string memory metadataURI) ERC1155(metadataURI) Ownable(msg.sender) {}

    function mint(address to, uint256 id, uint256 amount) external onlyOwner {
        _mint(to, id, amount, "");
    }

    function mintBatch(address to, uint256[] calldata ids, uint256[] calldata amounts)
        external
        onlyOwner
    {
        _mintBatch(to, ids, amounts, "");
    }
}
```

Sözleşmeyi dağıtan adres ilk sahip olur. Her iki metot da herhangi bir ID ve miktarı kabul eder; `POTION` ve `RELIC` kolaylık sağlayan isimlerdir, izin verilen ID listesi değildir. Toplu işlem dizilerinin uzunlukları eşit olmalıdır. Kalıtılan metotlar sıfır alıcı adresini reddeder ve alıcı bir sözleşmeyse ERC-1155 token'larını kabul edip etmediğini kontrol eder. Tekli ve toplu işlemler standart transfer olaylarını üretir; ayrıntılar için [ERC-1155 API dokümantasyonuna](https://docs.openzeppelin.com/contracts/5.x/api/token/erc1155) bakın.

:::warning
Sahip, yetkisini `Ownable` üzerinden devredebilir veya sahiplikten vazgeçebilir. Tasarım değiştirilmedikçe sahiplikten vazgeçmek yalnızca sahibin çağırabildiği mint metotlarını kalıcı olarak devre dışı bırakır; ele geçirilen bir sahip hesabı ise sınırsız miktarda token üretebilir. Gerçek bir dağıtım için uygun bir çoklu imza veya yönetişim modeli seçin, üretim sınırlarını belirleyin ve sözleşmeyi bağımsız olarak inceletin.
:::

## 🛠️ Adım 3: Metadatayı Anlayın

Yer tutucu CID'yi değiştirdikten sonra constructor'a `ipfs://YOUR_METADATA_DIRECTORY_CID/{id}.json` gibi bir URI şablonu verin. `uri(id)` henüz mint edilmemiş ID'ler için bile aynı şablonu döndürür; metadata dosyasının varlığını kontrol etmez. İstemciler `{id}` yerine ID'nin `0x` içermeyen, küçük harfli ve soldan sıfırlarla 64 karaktere tamamlanmış onaltılık karşılığını koyar. Dolayısıyla ID `1`, metadata dizinindeki `0000000000000000000000000000000000000000000000000000000000000001.json` dosyasına karşılık gelir.

Aşağıda ID `1` için örnek bir dosya bulunuyor. Görsel CID'sini kontrol ettiğiniz bir CID ile değiştirin; JSON ve görseli ayrı olarak yayımlayın. Testlerdeki örnek CID'ler yer tutucudur, erişilebilir varlıklar değildir.

```json filename="0000000000000000000000000000000000000000000000000000000000000001.json"
{
  "name": "Irem Potion",
  "description": "A sample inventory item.",
  "image": "ipfs://YOUR_IMAGE_CID/potion.webp"
}
```

Sözleşme metadatayı yüklemez veya doğrulamaz. Dosyaları saklayıp pinleyin, ağ geçitlerinin ve cüzdanların IPFS desteğini kontrol edin ve CID'leri saklayın. İçerik adresli URI, erişilemeyen içeriği tek başına erişilebilir hale getirmez.

## 🧪 Adım 4: Bakiyeleri ve İzinleri Test Edin

`test/IremItems.t.sol` dosyasını oluşturun. Her test yeni bir sözleşme dağıtır; test sözleşmesi onun sahibidir. Boş alıcı sözleşmesi, gerekli ERC-1155 geri çağrılarını bilerek içermez.

```solidity filename="IremItems.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity 0.8.31;

import {Test} from "forge-std/Test.sol";
import {IremItems} from "../src/IremItems.sol";

contract NonReceiver {}

contract IremItemsTest is Test {
    string private constant URI = "ipfs://example/{id}.json";
    address private alice = makeAddr("alice");
    address private bob = makeAddr("bob");
    address private operator = makeAddr("operator");
    IremItems private items;

    function setUp() public {
        items = new IremItems(URI);
    }

    function testMintAndUri() public {
        items.mint(alice, items.POTION(), 10);
        assertEq(items.balanceOf(alice, items.POTION()), 10);
        assertEq(items.uri(items.POTION()), URI);
    }

    function testBatchMintAndTransfer() public {
        uint256[] memory ids = new uint256[](2);
        ids[0] = items.POTION();
        ids[1] = items.RELIC();
        uint256[] memory amounts = new uint256[](2);
        amounts[0] = 5;
        amounts[1] = 1;
        items.mintBatch(alice, ids, amounts);

        vm.prank(alice);
        items.safeBatchTransferFrom(alice, bob, ids, amounts, "");
        assertEq(items.balanceOf(alice, ids[0]), 0);
        assertEq(items.balanceOf(alice, ids[1]), 0);
        assertEq(items.balanceOf(bob, ids[0]), 5);
        assertEq(items.balanceOf(bob, ids[1]), 1);
    }

    function testNonOwnerCannotMint() public {
        vm.prank(alice);
        vm.expectRevert();
        items.mint(alice, 1, 1);
    }

    function testOperatorApprovalAndRevocation() public {
        items.mint(alice, items.POTION(), 3);
        vm.prank(alice);
        items.setApprovalForAll(operator, true);
        vm.prank(operator);
        items.safeTransferFrom(alice, bob, 1, 2, "");
        assertEq(items.balanceOf(bob, items.POTION()), 2);
        assertEq(items.balanceOf(alice, items.POTION()), 1);

        vm.prank(alice);
        items.setApprovalForAll(operator, false);
        vm.prank(operator);
        vm.expectRevert();
        items.safeTransferFrom(alice, bob, 1, 1, "");
        assertEq(items.balanceOf(alice, items.POTION()), 1);
    }

    function testInsufficientBalanceReverts() public {
        items.mint(alice, items.POTION(), 1);
        vm.prank(alice);
        vm.expectRevert();
        items.safeTransferFrom(alice, bob, 1, 2, "");
        assertEq(items.balanceOf(alice, items.POTION()), 1);
    }

    function testBatchLengthMismatchReverts() public {
        uint256[] memory ids = new uint256[](2);
        uint256[] memory amounts = new uint256[](1);
        vm.expectRevert();
        items.mintBatch(alice, ids, amounts);
    }

    function testMintToNonReceiverReverts() public {
        NonReceiver receiver = new NonReceiver();
        vm.expectRevert();
        items.mint(address(receiver), 1, 1);
        assertEq(items.balanceOf(address(receiver), items.POTION()), 0);
    }
}
```

`setApprovalForAll`, operatöre yalnızca tek bir ID üzerinde değil, bu sözleşmede sahibin tuttuğu tüm token ID'leri üzerinde yetki verir. Token sahipleri yalnızca güvendikleri operatörleri onaylamalı ve artık gerekli olmayan izinleri kaldırmalıdır. Başarısız alıcı testi, geri alınan işlemin geride bakiye bırakmadığını da kontrol eder.

## ▶️ Adım 5: Derleyin ve Testleri Çalıştırın

Proje kök dizininde şu komutları çalıştırın:

```bash
forge build
forge test --match-contract IremItemsTest -vv
```

Derleme başarılı olmalı ve filtrelenmiş test takımı hatasız, yedi başarılı test göstermelidir. Testler tekli mint, toplu mint ve transfer, yetkisiz mint, operatör izninin kaldırılması, yetersiz bakiye, farklı uzunluklu diziler ve uyumsuz alıcı durumlarını kontrol eder. URI doğrulaması, IPFS yüklemesini veya istemci tarafındaki yer değiştirmeyi değil, dönen şablonu kontrol eder.

Sözleşme alıcılar, güvenli transfer ve mint sırasında alıcı geri çağrılarını çalıştırır. Bu işlemlerin çevresine durum değişiklikleri ekliyorsanız yeniden giriş riskini hesaba katın ve dış geri çağrılardan önce değişmezlerin geçerli kalmasını sağlayın. Bu örnekte yakma metodu, ID başına arz takibi, URI güncellemesi, dağıtım betiği veya herkese açık ağ testi yoktur. Artık ihtiyacınız kalmadığında ayrı `erc1155-inventory` proje dizinini kaldırabilirsiniz.

---

## 🏁 Sonuç

Artık yalnızca sahibin tekli ve toplu mint yapabildiği bir ERC-1155 envanteriniz ve transferleri, izinleri ve reddedilen işlemleri kontrol eden yerel testleriniz var. Dağıtımdan önce ID ve arz yönetimine karar verin, metadatayı yayımlayıp doğrulayın ve sahip ile geri çağrıların güven sınırlarını inceleyin.
