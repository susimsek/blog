---
title: 'Foundry ile Solidity Gas Optimizasyonu'
publishedDate: '2026-08-29'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Bilinçli storage yerleşimi, salt okunur girdilerde calldata, custom error ve tekrarlanabilir Foundry ölçümleriyle önlenebilir Solidity maliyetlerini azaltın.'
thumbnail: '/images/solidity-gas-optimization-thumbnail.webp'
readingTime: '8 dk okuma'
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

Kaynak koddaki kısa bir ifade, otomatik olarak daha az gas harcandığı anlamına gelmez. Storage yazımları, girdi çözümleme, compiler ayarları ve işlemin başlangıç durumu maliyeti birlikte belirler. Bu rehberde küçük bir Ether vault oluşturup üç hedefli tercih uygulayacak, evrensel bir sayı uydurmadan davranışı doğrulayıp gas karşılaştırmasını tekrarlanabilir biçimde yapacaksınız.

## 🌟 Genel Bakış

Birbiriyle ilişkili state değerlerini aynı storage slot’unu paylaşabilecek biçimde düzenleyecek, salt okunur adres listesini `calldata` ile alacak ve revert string’lerini custom error’larla değiştireceksiniz. Foundry testleri yatırma, çekme, hata verisi ve toplu okumaları doğrulayacak. Kod öğretici bir vault örneğidir; denetlenmiş bir saklama sözleşmesi değildir. Herhangi bir optimizasyonu kendi iş yükünüzde ölçmeden kullanmayın.

Persistent yazımlar genellikle araştırılacak ilk alandır, ancak packing her durumda daha ucuz değildir. Solidity dokümantasyonu, slot kurallarının yanı sıra kısmi slot güncellemesinin gerektirebileceği ek okuma/değiştirme işlemlerini de [storage yerleşimi kılavuzunda](https://docs.soliditylang.org/en/latest/internals/layout_in_storage.html) açıklar. Karar noktası, compiler’ınız ve hedef chain’inizle aldığınız ölçümler olmalıdır.

## 📋 Gereksinimler

- Foundry kurulu olmalı; `forge --version` komutunu çalıştırarak doğrulayın. Gerekirse [resmî kurulum kılavuzunu](https://www.getfoundry.sh/introduction/installation) izleyin.
- Örnek proje için terminal ve yeni, geçici bir dizin.
- Solidity fonksiyonları, mapping’ler ve payable çağrılar hakkında temel bilgi.
- Wallet, RPC adresi veya gerçek Ether gerekmez. Testler Foundry’nin yerel test EVM’sinde çalışır.

## 🛠️ Adım 1: Karşılaştırabileceğiniz Bir Başlangıç Oluşturun

Örneği ilgisiz bağımlılıklardan ayırmak için temiz bir projeyle başlayın. `forge init`, standart kaynak ve test dizinlerini oluşturur; assertion’lar ve test cheatcode’ları için Forge Standard Library’yi de içerir.

```bash filename="setup.sh"
forge init gas-optimization-lab
cd gas-optimization-lab
```

Düzenleme yapmadan önce oluşturulan projeyi bir kez build edip test edin. Alıştırmanın geri kalanında `foundry.toml` içindeki compiler ve optimizer ayarlarını koruyun. Compiler sürümü, optimizer ayarları, EVM hedefi, test girdileri ve transaction durumu aynı kalmadıkça gas karşılaştırması anlamlı değildir. [Solidity compiler dokümantasyonu](https://docs.soliditylang.org/en/latest/using-the-compiler.html#optimizer-options) optimizer seçeneklerini, [Foundry proje kılavuzu](https://www.getfoundry.sh/projects) ise proje yapılandırmasını açıklar.

Anlamlı bir önce/sonra sonucu için başlangıç uygulamasını kaydedin ve aynı testleri her sürümde çalıştırın. Her seferinde tek bir etkeni değiştirin: örneğin önce dinamik `memory` girdisini `calldata` ile, sonra revert string’ini custom error ile karşılaştırın. İki farklı fonksiyon iş yükünü karşılaştırıp aradaki farkı tek bir keyword’e bağlamayın.

## 🛠️ Adım 2: Birlikte Kullanılan State Değerlerini Paketleyin

Solidity, value-type state değişkenlerini bildirim sırasına göre yerleştirir. 32 byte’tan küçük ve bitişik değerler sığmaları hâlinde aynı slot’u paylaşabilir. Aşağıdaki son sözleşmede `owner` (20 byte), `paused` (1 byte) ve `lastDepositAt` (8 byte) tek bir 32 byte slot’a sığar. Mapping’in kendine ait bir başlangıç slot’u vardır; kayıtları hashing ile adreslendiğinden bu bildirimlerle birlikte paketlenmez.

Timestamp bilinçli olarak `uint64` sınırında tutulur; Unix timestamp’leri için pratikteki tüm deployment sürelerini karşılayacak genişliktedir. Daraltan tür dönüşümleri kontrol etmek yerine değeri keser. Bu invariant’ı kabul etmiyorsanız veya sözleşmenin tam aralığı koruması gerekiyorsa `uint256` kullanın. Daha önemlisi, yalnızca görünümü sıkıştırmak için türü küçültmeyin. Komşu alanları koruyarak tek bir packed alan güncellendiğinde compiler ek maskeleme veya read/modify/write işlemi üretebilir. Packing, alanlar birlikte kullanılıyorsa ya da ayrı bir slot’u ortadan kaldırıyorsa daha çok işe yarayabilir; derlenmiş yerleşimi ve gas raporunu inceleyin.

Birlikte değişen state’i yakın tutun; ürün gerektirmedikçe yinelenen sayaçlar veya önbelleklenmiş değerler eklemeyin. Her ek persistent değer, korunması gereken başka bir invariant oluşturur. Upgrade edilebilir sözleşmelerde bildirim sırasını veya türleri değiştirmek storage yerleşimini değiştirip uyumluluğu bozabilir; bu örneği uygulamadan önce proxy’nin storage kurallarını inceleyin.

Bildirim sırasının etkisini düşünmek için `uint128, uint128, uint256` düzenini ele alın: ilk iki değer tek slota sığarken üçüncü değer yeni bir slot kullanır. Araya `uint256` koyarsanız iki dar değer aynı slota gelemez ve toplamda üç slot gerekebilir. Bu, storage yerleşiminin derleme zamanında hesaplandığını gösterir; gerçek fonksiyon maliyetini ise yalnızca layout çıktısı değil, okuma ve yazmaların birlikte gerçekleşip gerçekleşmemesi belirler. Ayrıntılı kurallar ve uyarılar için [resmî storage layout dokümantasyonuna](https://docs.soliditylang.org/en/latest/internals/layout_in_storage.html) bakın.

## 🛠️ Adım 3: Salt Okunur Dinamik Girdileri Calldata ile Alın

Toplu bakiye sorgusu bir adres dizisi alır ancak bu girdiyi değiştirmez veya saklamaz. `external` fonksiyonda dizi `address[] calldata` olarak tanımlanabilir; böylece Solidity tüm girdiyi baştan memory’ye kopyalamak yerine elemanları kullanıldıkça çözümleyebilir. Resmî [data location başvurusu](https://docs.soliditylang.org/en/latest/types.html#data-location), kopyaları önleyip veriyi değiştirilemez kıldığı için uygun durumlarda `calldata` kullanılmasını önerir.

Çıktı dizisi farklıdır: fonksiyon yeni değerler oluşturup döndürdüğü için dönüş türü `memory` olur. `calldata`, `memory` için her durumda kullanılabilecek bir alternatif değildir. Fonksiyonun memory dizisi oluşturması ya da değiştirmesi gerekiyorsa veya arayüz başka bir konum gerektiriyorsa `memory` kullanın. Kazanç fonksiyon gövdesine, girdi uzunluğuna ve compiler’a bağlıdır. ABI ile kodlanmış transaction verisinin de kendi intrinsic maliyeti vardır; bu tercih uzun bir adres listesini bedava yapmaz.

## 🛠️ Adım 4: Custom Error Kullanın ve Vault’u Birleştirin

Tam sözleşmeyi `src/GasAwareVault.sol` dosyasına ekleyin. Error’lar yapılandırılmış hata verisi sunar; kontrollü withdrawal ise checks-effects-interactions sırasını izler: Ether gönderilmeden önce çağıranın bakiyesi güncellenir. Alıcı transferi reddederse revert state değişikliklerini de geri alır. [Solidity custom error kılavuzu](https://docs.soliditylang.org/en/latest/contracts.html#custom-errors), bunların `revert` ve `require` ile kullanımını açıklar.

```solidity filename="GasAwareVault.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

error Unauthorized();
error VaultPaused();
error ZeroAmount();
error InsufficientBalance(uint256 available, uint256 requested);
error EtherTransferFailed();

contract GasAwareVault {
    address public owner;
    bool public paused;
    uint64 public lastDepositAt;
    mapping(address => uint256) public balances;

    constructor() {
        owner = msg.sender;
    }

    function setPaused(bool value) external {
        if (msg.sender != owner) revert Unauthorized();
        paused = value;
    }

    function deposit() external payable {
        if (paused) revert VaultPaused();
        if (msg.value == 0) revert ZeroAmount();

        balances[msg.sender] += msg.value;
        lastDepositAt = uint64(block.timestamp);
    }

    function balanceOfMany(address[] calldata accounts)
        external
        view
        returns (uint256[] memory amounts)
    {
        amounts = new uint256[](accounts.length);
        for (uint256 i = 0; i < accounts.length; ++i) {
            amounts[i] = balances[accounts[i]];
        }
    }

    function withdraw(uint256 amount) external {
        if (paused) revert VaultPaused();
        if (amount == 0) revert ZeroAmount();

        uint256 available = balances[msg.sender];
        if (amount > available) {
            revert InsufficientBalance(available, amount);
        }

        balances[msg.sender] = available - amount;
        (bool sent, ) = payable(msg.sender).call{value: amount}("");
        if (!sent) revert EtherTransferFailed();
    }
}
```

Custom error’lar genellikle açıklayıcı string’lerden daha kompakt revert verisi üretir ve istemcilerin kullanılabilir/yetkili miktar gibi parametreleri çözmesine izin verir. Başarısız bir transaction’ı ücretsiz hâle getirmezler; revert yine gas harcar. Hata verisi başka bir çağrıdan da aktarılabileceği için istemci, çözümlenen error’ın hangi sözleşmeden çıktığını kanıtladığını varsaymamalıdır. Revert parametrelerine sır koymayın; bu veriler çağıran tarafından görülebilir.

## 🧪 Adım 5: State Değişikliklerini ve Revert Verisini Test Edin

`test/GasAwareVault.t.sol` dosyasını bu odaklı testlerle oluşturun. Testler başarılı bir yatırma ve kısmi çekmeyi, fazla çekimdeki tam custom error verisini ve hem bakiyesi olan hem boş adresler için toplu okuma sonucunu kontrol eder.

```solidity filename="GasAwareVault.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {GasAwareVault, InsufficientBalance} from "../src/GasAwareVault.sol";

contract GasAwareVaultTest is Test {
    GasAwareVault internal vault;
    address internal alice = address(0xA11CE);

    function setUp() public {
        vault = new GasAwareVault();
        vm.deal(alice, 10 ether);
    }

    function test_DepositAndWithdrawUpdatesState() public {
        vm.warp(1_700_000_000);
        vm.prank(alice);
        vault.deposit{value: 2 ether}();

        assertEq(vault.balances(alice), 2 ether);
        assertEq(vault.lastDepositAt(), 1_700_000_000);

        vm.prank(alice);
        vault.withdraw(1 ether);
        assertEq(vault.balances(alice), 1 ether);
    }

    function test_RejectsOversizedWithdrawalWithCustomError() public {
        vm.prank(alice);
        vault.deposit{value: 1 ether}();

        vm.expectRevert(
            abi.encodeWithSelector(InsufficientBalance.selector, 1 ether, 2 ether)
        );
        vm.prank(alice);
        vault.withdraw(2 ether);
    }

    function test_BalanceOfManyReturnsEachBalance() public {
        vm.prank(alice);
        vault.deposit{value: 1 ether}();

        address[] memory accounts = new address[](2);
        accounts[0] = alice;
        accounts[1] = address(0xB0B);
        uint256[] memory amounts = vault.balanceOfMany(accounts);

        assertEq(amounts[0], 1 ether);
        assertEq(amounts[1], 0);
    }
}
```

## 🧪 Adım 6: Aynı İş Yükünü Karşılaştırın

Proje dizininde build’i, testleri ve gas raporunu çalıştırın:

```bash filename="validation.sh"
forge build
forge test --match-contract GasAwareVaultTest --gas-report
```

Build başarıyla bitmelidir. Forge üç testin geçtiğini göstermeli; error testi `InsufficientBalance(1 ether, 2 ether)` verisini doğrulamalı, toplu sorgu testi ise `1 ether` ve `0` döndürmelidir. Gas raporu bu compiler yapılandırmasındaki fonksiyon ölçümlerini kaydeder. Bu seçenek için Foundry’nin [test başvurusuna](https://www.getfoundry.sh/forge/reference/test) bakın.

Şimdi kaydettiğiniz başlangıç sürümünde aynı testleri ve girdileri çalıştırın, ardından karşılık gelen fonksiyon satırlarını karşılaştırın. Compiler ve optimizer yapılandırmasını sabit tutun; her ölçümde tek bir değişiklik yapın. Farklı toplu girdi uzunlukları ve gerçekçi storage durumlarıyla tekrarlayın: ilk yatırma bir slot’u başlatırken sonraki yatırmalar onu günceller; bu çağrıların maliyeti aynı değildir. Sonuçla birlikte compiler sürümünü, optimizer ayarlarını, EVM hedefini ve test kurulumunu kaydedin. Tek bir yerel raporu her chain ve transaction için geçerli bir tasarruf yüzdesi gibi sunmayın.

Rapor gas birimlerini karşılaştırır; Ether cinsinden gerçek ücret ayrıca ağın ücret koşullarına bağlıdır. Bu yüzden iki kod sürümünün gas raporu uygulama maliyetini karşılaştırmak içindir, kullanıcıya kesilecek nihai tutarı tahmin etmez. Ölçümleri sürüm kontrolündeki bir baseline ile saklamak, sonraki compiler güncellemelerinde değişimin hangi koddan geldiğini ayırt etmeyi de kolaylaştırır.

---

## 🏁 Sonuç

Vault üç sınırlı tekniği gösteriyor: uyumlu state alanlarını bilinçli düzenlemek, gereksiz girdi kopyasını `calldata` ile önlemek ve hataları custom error’larla kodlamak. Bunların değeri gerçek erişim biçimine ve build ayarlarına bağlıdır; bu nedenle testleri ve önce/sonra gas raporlarını kodla birlikte tutun. Üretime geçmeden önce reentrancy ve invariant testleri ekleyin, deployment modeline göre storage yerleşimini inceleyin ve bağımsız güvenlik denetimi alın.
