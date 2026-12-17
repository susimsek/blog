---
title: 'Foundry ile Solidity Fuzz ve Invariant Testleri Yazma'
publishedDate: '2026-09-20'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Girdi sınırlarını Forge fuzz testleriyle deneyin; ardından üretilen yatırma ve çekme dizilerinde kasanın muhasebesini ve ödeme gücünü doğrulayın.'
thumbnail: '/images/foundry-solidity-fuzz-invariant-testing-thumbnail.webp'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'foundry'
    name: 'Foundry'
    color: 'cyan'
  - id: 'testing'
    name: 'Test'
    color: 'orange'
---

Birim testi sizin seçtiğiniz bir senaryoyu kontrol eder. Fuzz testi tek bir çağrının girdilerini değiştirir; invariant testi ise çağrı dizileri üretip her çağrıdan sonra doğru kalması gereken özellikleri denetler. Bu eğitimde iki yöntemi küçük bir Ether kasası üzerinde uygulayacağız.

## 🌟 Neler Yapacağız

Kasa, her yatıranın alacağını ve toplam yükümlülüğü takip edecek. Fuzz testi farklı tutarlarla yatırma ve çekme işlemlerini deneyecek. Foundry invariant test grubu ise handler üzerinden eylem dizileri üreterek muhasebenin tutarlı ve kasanın ödeme gücünü koruduğunu kontrol edecek.

```mermaid
flowchart LR
  accTitle: Fuzz ve invariant test akışları
  accDescr: Fuzz testleri üretilen tutarlarla yatırma ve çekmeyi dener. Üretilen eylemler handler üzerinden kasa durumunu değiştirir; muhasebe ve ödeme gücü invariant olarak kontrol edilir.
  Amounts[Üretilen tutarlar] --> Fuzz[Fuzz testi]
  Fuzz --> RoundTrip[Yatırma ve çekme]
  Actions[Üretilen eylemler] --> Handler[Handler]
  Handler --> Vault[Kasa durumu]
  Vault --> Invariant[Muhasebe ve ödeme gücü kontrolü]
```

## 📋 Gereksinimler

- Foundry kurulu olmalı ve `forge init` ile oluşturulmuş bir Forge projesi bulunmalı.
- Mapping, payable fonksiyonlar ve `require` dahil temel Solidity bilgisi.
- Örnek tabanlı test ile her zaman doğru kalması gereken özellik arasındaki farkı bilmek.

## 🛠️ Adım 1: Küçük Bir Kasa Yazın

Kasa, harici çağrı yapmadan önce muhasebe alanlarını günceller. Bu checks-effects-interactions sıralamasını izler ve testlerin doğrulayabileceği basit bir yükümlülük toplamı sağlar.

```solidity filename="CreditVault.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract CreditVault {
    mapping(address => uint256) public credit;
    uint256 public totalCredit;

    function deposit() external payable {
        require(msg.value > 0, "deposit is zero");
        credit[msg.sender] += msg.value;
        totalCredit += msg.value;
    }

    function withdraw(uint256 amount) external {
        uint256 available = credit[msg.sender];
        require(amount > 0 && amount <= available, "invalid amount");

        credit[msg.sender] = available - amount;
        totalCredit -= amount;

        (bool sent, ) = msg.sender.call{value: amount}("");
        require(sent, "transfer failed");
    }
}
```

Sözleşmeyi `src/CreditVault.sol` içine koyun. `totalCredit`, kasanın kaydedilmiş borcudur; kasadaki ham Ether miktarı değildir. Zorla gönderilen Ether nedeniyle kasa bakiyesi bu değerden fazla olabilir.

## 🧪 Adım 2: Tek İşlem Akışını Fuzz Edin

Foundry, adı `test` ile başlayan fonksiyonları test olarak bulur. `testFuzz` fonksiyonunun parametrelerine üretilmiş değerler verilir; `bound` çoğu çalıştırmayı boşa atmadan örneği anlamlı bir aralıkta tutar.

```solidity filename="CreditVault.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CreditVault} from "../src/CreditVault.sol";

contract CreditVaultTest is Test {
    CreditVault private vault;

    function setUp() public {
        vault = new CreditVault();
    }

    receive() external payable {}

    function testFuzz_DepositThenWithdraw(uint96 rawAmount) public {
        uint256 amount = bound(uint256(rawAmount), 1, 10 ether);
        vm.deal(address(this), amount);

        vault.deposit{value: amount}();
        assertEq(vault.credit(address(this)), amount);
        assertEq(vault.totalCredit(), amount);

        vault.withdraw(amount);
        assertEq(vault.credit(address(this)), 0);
        assertEq(vault.totalCredit(), 0);
    }
}
```

`forge test --match-test testFuzz_DepositThenWithdraw -vv` komutunu çalıştırın. Test, 1 wei ile 10 ether arasındaki üretilmiş tutarlarda geçmelidir. Bir assertion başarısız olursa Forge, tekrar çalıştırılabilen karşı örneği raporlar; bu girdiyi regresyon testi olarak saklayabilirsiniz. Testlerin bulunması ve fuzz davranışı için [Foundry test rehberine](https://getfoundry.sh/forge/tests) bakın.

## 🛠️ Adım 3: Üretilen Eylemleri Handler Üzerinden Yönetin

Invariant testinde amaç, çoğunlukla revert eden rastgele çağrılar değil, geçerli işlem dizileri üretmektir. Aşağıdaki handler yatırma ve çekme tutarlarını sınırlar, kasaya fon sağlar ve yalnızca testte kullanılacak beklenen toplamları tutar.

```solidity filename="CreditVault.t.sol"
contract CreditVaultHandler is Test {
    CreditVault public immutable vault;
    uint256 public ghostDeposits;
    uint256 public ghostWithdrawals;

    constructor(CreditVault vault_) {
        vault = vault_;
    }

    receive() external payable {}

    function deposit(uint256 rawAmount) external {
        uint256 available = address(this).balance;
        if (available == 0) return;

        uint256 limit = available < 1 ether ? available : 1 ether;
        uint256 amount = bound(rawAmount, 1, limit);
        vault.deposit{value: amount}();
        ghostDeposits += amount;
    }

    function withdraw(uint256 rawAmount) external {
        uint256 available = vault.credit(address(this));
        if (available == 0) return;

        uint256 amount = bound(rawAmount, 1, available);
        vault.withdraw(amount);
        ghostWithdrawals += amount;
    }
}
```

Handler’ı aynı test dosyasında `CreditVaultTest` sözleşmesinin altına ekleyin. Invariant testi handler’a bir kez bakiye sağlar; yatırmalar kalan bakiyeyle sınırlıdır ve çekilen Ether bakiyeyi yeniler. Kullanılabilir bakiye veya alacak yoksa ilgili eylem işlem yapmaz. Bu modelde tek yatıran handler olduğu için farklı yatırımcılar arasındaki etkileşimler kapsanmaz.

## 🧪 Adım 4: Çağrı Dizileri Boyunca Invariant’ları Doğrulayın

Foundry invariant fonksiyonları `invariant_` önekiyle adlandırılır. Handler’ı hedeflemek üretilen çağrıları public eylemlerle sınırlar; assertion’lar da sözleşme durumunu bağımsız biçimde tutulan işlem geçmişiyle karşılaştırır.

```solidity filename="CreditVault.t.sol"
contract CreditVaultInvariantTest is Test {
    CreditVault private vault;
    CreditVaultHandler private handler;

    function setUp() public {
        vault = new CreditVault();
        handler = new CreditVaultHandler(vault);
        vm.deal(address(handler), 1_000 ether);

        targetContract(address(handler));
        bytes4[] memory selectors = new bytes4[](2);
        selectors[0] = CreditVaultHandler.deposit.selector;
        selectors[1] = CreditVaultHandler.withdraw.selector;
        targetSelector(
            FuzzSelector({addr: address(handler), selectors: selectors})
        );
    }

    function invariant_AccountingMatchesActions() public view {
        assertEq(
            vault.totalCredit(),
            handler.ghostDeposits() - handler.ghostWithdrawals()
        );
    }

    function invariant_VaultCoversLiabilities() public view {
        assertGe(address(vault).balance, vault.totalCredit());
    }
}
```

`FOUNDRY_INVARIANT_FAIL_ON_REVERT=true forge test --match-contract CreditVaultInvariantTest -vv` komutunu çalıştırın. Forge handler’ın seçili fonksiyonlarıyla çağrı dizileri üretir ve her çağrıdan sonra özellikleri denetler. Her invariant ayrı bir test kampanyasında çalışır; iki fonksiyon aynı üretilmiş diziyi paylaşmaz. Handler revert'lerini hata saymak, beklenmedik revert'lerin kapsamı sessizce azaltmasını önler; çağrı sayılarını ve işlem yapmayan durumları da inceleyin. Başarısız test, hatayı yeniden üretmek için bir dizi içerir. [Invariant test rehberi](https://getfoundry.sh/forge/invariant-testing), handler hedeflemeyi ve dizi tabanlı kontrolleri açıklar.

## 🛠️ Adım 5: Hata Raporlarını Faydalı Kılın

Üretilen çağrıların gerçek kullanıcı davranışını temsil etmesi için handler’ları dar kapsamlı tutun. Yetkilendirme, ücret, duraklatma ve diğer sözleşmelerle etkileşim için ayrı handler’lar veya invariant’lar ekleyin; ilgisiz davranışları tek büyük teste doldurmayın.

Bir çalışma başarısız olduğunda küçültülmüş tekrarını koruyun, sözleşmeyi ya da özelliği düzeltin ve hem hedef testi hem `forge test` ile tüm paketi tekrar çalıştırın. Sınırı değiştirmeden önce üretilen çağrı dizisini inceleyin: sınır gerçek bir sözleşme kısıtını modellemeli, hatalı durumu gizlememelidir.

---

## 🏁 Sonuç

Forge fuzz testleri tekil girdi aralıklarını, handler tabanlı invariant testleri ise eylem dizileri boyunca muhasebeyi inceler. Üretime geçmeden önce kritik borç ve yetki sınırlarının her biri için invariant ekleyin, bulunan karşı örnekleri regresyon olarak saklayın ve bağımsız sözleşme incelemesi yaptırın.
