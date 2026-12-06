---
title: 'OpenZeppelin ile ERC-20 Token Oluşturma ve Test Etme'
publishedDate: '2026-08-10'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'OpenZeppelin Contracts 5.x ile sabit arzlı bir ERC-20 token oluşturun; Foundry ile transfer, allowance ve hata durumlarını test edin.'
thumbnail: '/images/openzeppelin-erc20-token-thumbnail.webp'
readingTime: '6 dk okuma'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'openzeppelin'
    name: 'OpenZeppelin'
    color: 'green'
  - id: 'erc-20'
    name: 'ERC-20'
    color: 'cyan'
  - id: 'testing'
    name: 'Test'
    color: 'orange'
---

ERC-20 token, bakiyeler, transferler ve harcama izinleri için ortak bir arayüz sunan akıllı sözleşmedir. Bu öğreticide OpenZeppelin Contracts 5.x ile sabit arzlı bir token oluşturup temel davranışlarını Foundry kullanarak test edeceksiniz. Örnekte mekanikleri anlaşılır tutmak için arz politikasını özellikle basit seçiyoruz.

## 🌟 Genel Bakış

ERC-20; `transfer`, `approve`, `transferFrom`, `balanceOf` ve `allowance` gibi fonksiyonları, ayrıca `Transfer` ve `Approval` event’lerini standartlaştırır. Cüzdanlar ve diğer sözleşmeler token’larla bu ortak arayüz üzerinden çalışabilir. [EIP-20 standardı](https://eips.ethereum.org/EIPS/eip-20) arayüzü tanımlar, ancak token arzının nasıl oluşturulacağını belirlemez.

OpenZeppelin, standardın bakımı yapılan bir uygulamasını sunar. OpenZeppelin’in `ERC20` sözleşmesinden miras alacağız, token adını ve sembolünü constructor içinde belirleyeceğiz ve ilk arzı bir kez dağıtımı yapan hesaba basacağız. Bu sözleşmede owner veya herkese açık bir mint fonksiyonu olmayacak.

ERC-20 bakiyeleri, temel birimlerde tutulan tamsayılardır. `decimals()` bu birimlerin cüzdanlarda nasıl gösterileceğini belirten metadata’dır: OpenZeppelin varsayılan olarak 18 kullanır; bu durumda ekranda bir token olarak gösterilen miktar geleneksel olarak `10 ** 18` temel birime karşılık gelir. Bu ayar Solidity aritmetiğine kesirli değer eklemez; sözleşme yine tamsayı `uint256` miktarları saklar ve transfer eder. [OpenZeppelin ERC-20 rehberi](https://docs.openzeppelin.com/contracts/5.x/erc20) ve [API başvurusu](https://docs.openzeppelin.com/contracts/5.x/api/token/erc20) konuyu ayrıntılandırır.

## 📋 Gereksinimler

- `forge` ve `cast` araçlarını içeren Foundry kurulumu.
- Solidity sözleşmeleri, adresler ve komut satırı araçları hakkında temel bilgi.
- OpenZeppelin Contracts bağımlılığını projeye eklemek için internet bağlantısı.

Aşağıdaki komutlar yeni bir yerel projede çalıştırılır. Herhangi bir açık ağa dağıtım yapılmaz ve cüzdan anahtarı gerekmez.

## 🛠️ Adım 1: Foundry projesi oluşturun

Projeyi oluşturup OpenZeppelin Contracts bağımlılığını ekleyin:

```bash
forge init erc20-workshop
cd erc20-workshop
forge install OpenZeppelin/openzeppelin-contracts
```

`foundry.toml` dosyasını açıp OpenZeppelin Contracts 5.x ile uyumlu bir derleyici sürümü belirleyin. Bu örnek Solidity 0.8.24 kullanır. `forge init` tarafından eklenen `forge-std` remapping’ini koruyarak OpenZeppelin içe aktarma remapping’ini ekleyin:

```toml filename="foundry.toml"
[profile.default]
src = "src"
test = "test"
libs = ["lib"]
solc_version = "0.8.24"
remappings = [
  "forge-std/=lib/forge-std/src/",
  "@openzeppelin/contracts/=lib/openzeppelin-contracts/contracts/"
]
```

Oluşturulan yapılandırmada başka ayarlar varsa, ilgisiz ayarları değiştirmek yerine eksik değerleri ekleyin. Üretime çıkmadan önce bağımlılık değişikliklerini sabitleyin ve gözden geçirin.

## 🛠️ Adım 2: Sabit arzlı token’ı uygulayın

`src/WorkshopToken.sol` dosyasını oluşturup şu sözleşmeyi ekleyin. Şablondaki betik hâlâ `src/Counter.sol` dosyasını import ediyorsa o dosyayı yerinde bırakın:

```solidity filename="WorkshopToken.sol"
// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract WorkshopToken is ERC20 {
    constructor(uint256 initialSupply) ERC20("Workshop Token", "WORK") {
        _mint(msg.sender, initialSupply);
    }
}
```

Üst sözleşmenin constructor’ı token adını ve sembolünü kaydeder. `_mint`, bakiyeyi ve toplam arzı günceller; ayrıca standardın gerektirdiği mint `Transfer` event’ini yayımlar. Constructor parametresi, kullanıcıya gösterilen token miktarı değil temel birim miktarıdır. 18 decimals ile 1.000 token’lık arz için `1_000 * 10 ** 18` verin.

Dağıtımdan sonra çağrılabilir bir mint fonksiyonu olmadığı için bu tasarım sabit arzlıdır. OpenZeppelin, arz mekanizmasını bilinçli olarak türetilen sözleşmeye bırakır; [arz rehberi](https://docs.openzeppelin.com/contracts/5.x/erc20-supply) yaygın seçenekleri açıklar. Arz sınırı koymak, yeni token basmak veya yakma desteği eklemek farklı ürün kararlarıdır. Mint gerekiyorsa `Ownable` ya da rol tabanlı erişim kontrolü eklemeden önce yetkinin kimde olacağını ve nasıl korunacağını belirleyin.

## 🧪 Adım 3: Transfer ve allowance davranışlarını test edin

`test/WorkshopToken.t.sol` dosyasını oluşturun. Aşağıdaki testler her senaryoda yeni bir token dağıtır; iki test hesabına transfer yapıp tamsayı bakiyelerini doğrular:

```solidity filename="WorkshopToken.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {WorkshopToken} from "../src/WorkshopToken.sol";

contract WorkshopTokenTest is Test {
    uint256 private constant ONE_TOKEN = 10 ** 18;
    uint256 private constant INITIAL_SUPPLY = 1_000 * ONE_TOKEN;

    WorkshopToken private token;
    address private alice = makeAddr("alice");
    address private bob = makeAddr("bob");

    function setUp() public {
        token = new WorkshopToken(INITIAL_SUPPLY);
    }

    function testInitialSupplyBelongsToDeployer() public view {
        assertEq(token.name(), "Workshop Token");
        assertEq(token.symbol(), "WORK");
        assertEq(token.decimals(), 18);
        assertEq(token.totalSupply(), INITIAL_SUPPLY);
        assertEq(token.balanceOf(address(this)), INITIAL_SUPPLY);
    }

    function testTransferUpdatesBalances() public {
        token.transfer(alice, 100 * ONE_TOKEN);

        assertEq(token.balanceOf(alice), 100 * ONE_TOKEN);
        assertEq(token.balanceOf(address(this)), 900 * ONE_TOKEN);
    }

    function testAllowanceAndTransferFrom() public {
        token.transfer(alice, 100 * ONE_TOKEN);

        vm.prank(alice);
        token.approve(address(this), 40 * ONE_TOKEN);
        token.transferFrom(alice, bob, 25 * ONE_TOKEN);

        assertEq(token.balanceOf(alice), 75 * ONE_TOKEN);
        assertEq(token.balanceOf(bob), 25 * ONE_TOKEN);
        assertEq(token.allowance(alice, address(this)), 15 * ONE_TOKEN);
    }

    function testTransferRevertsWhenBalanceIsTooLow() public {
        token.transfer(alice, 10 * ONE_TOKEN);

        vm.startPrank(alice);
        vm.expectRevert();
        token.transfer(bob, 11 * ONE_TOKEN);
        vm.stopPrank();
    }

    function testTransferFromRevertsWhenAllowanceIsTooLow() public {
        token.transfer(alice, 10 * ONE_TOKEN);

        vm.prank(alice);
        token.approve(address(this), 5 * ONE_TOKEN);

        vm.expectRevert();
        token.transferFrom(alice, bob, 6 * ONE_TOKEN);
    }
}
```

`vm.prank(alice)`, sıradaki çağrının Alice adresinden yapılmış gibi çalışmasını sağlar; böylece test, token sahibinin onay vermesini sınar. Ardından test sözleşmesi spender rolünü üstlenir. OpenZeppelin Contracts 5.x başarısız transfer veya yetersiz allowance durumunda `false` döndürmek yerine revert eder; genel `vm.expectRevert()` her geçersiz işlemin başarısız olduğunu doğrular. Daha ayrıntılı kontroller için testte standart custom error ve argümanları da eşleştirilebilir. Foundry bu araçları [test rehberinde](https://getfoundry.sh/forge/tests) açıklar.

Allowance oluşturmak token’ları transfer etmez. Spender’a, onaylanan miktara kadar `transferFrom` çağrısı yapma izni verir; OpenZeppelin'de başarılı çağrı sonlu allowance değerini harcanan miktar kadar azaltır. En büyük `uint256` allowance sınırsız kabul edilir ve azaltılmaz. Allowance sıfıra ayarlandığında izin işlem geçerli olduktan sonra kaldırılır; daha önce gerçekleşmiş harcama geri alınmaz. Bu nedenle test hem hesap bakiyelerini hem de harcama sonrasında kalan sonlu allowance miktarını doğrular.

## 🧪 Adım 4: Test paketini çalıştırın

Proje kök dizininde şu komutu çalıştırın:

```bash
forge test --match-contract WorkshopTokenTest -vv
```

Beklenen sonuç beş başarılı test ve sıfır hatadır. Derleme başarısız olursa kaynak ve test dosyası adlarının import’larla eşleştiğini, OpenZeppelin remapping’inin `lib/openzeppelin-contracts/contracts/` yolunu gösterdiğini ve Solidity 0.8.24 seçildiğini kontrol edin. Bu testleri çalıştırmak için ağa dağıtım gerekmez.

## 🛠️ Adım 5: Arz ve yetki modelini gözden geçirin

Bu örneği değiştirmeden önce azami arzı, ilk token dağıtımını kimin alacağını ve gelecekte mint veya burn izni gerekip gerekmediğini yazılı olarak belirleyin. Bu sürümde owner ayrıcalığı bulunmaz: dağıtımdan sonra arayüz üzerinden kimse yeni token oluşturamaz. Owner kontrollü mint fonksiyonu eklemek güven modelini değiştirir; ürüne göre rol tabanlı izinler, arz sınırı, multisig kontrolü ve izleme gerekebilir. Bunlar ERC-20’nin zorunlulukları değil, güvenlik ve yönetişim kararlarıdır.

`decimals` değerini de değişmeyen bir gösterim metadata’sı olarak ele alın. Değeri değiştirmek veya kullanıcı girdisini yanlış birime çevirmek, zincirdeki tamsayı bakiyeler değişmese bile cüzdan ve entegrasyonlarda miktarların yanlış görünmesine neden olabilir. Arayüz dönüşümünü açıkça yapın ve sözleşmeye gönderilen temel birim miktarını test edin.

---

## 🏁 Sonuç

OpenZeppelin 5.x ile sabit arzlı bir ERC-20 oluşturdunuz; metadata, bakiyeler, transferler, allowance ve revert durumlarını test ettiniz. Üretime geçmeden önce arz politikasını belgeleyin, bağımlılık sürümlerini gözden geçirin, güvenlik odaklı testler ekleyin ve bağımsız bir sözleşme incelemesi yaptırın.
