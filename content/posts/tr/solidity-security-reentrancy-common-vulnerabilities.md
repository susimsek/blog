---
title: 'Solidity Güvenliği: Reentrancy ve Yaygın Akıllı Sözleşme Hataları'
publishedDate: '2026-08-09'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Reentrancy, yetki hataları, güvensiz çağrılar, aritmetik sorunları ve hizmet engelleme risklerini öğrenirken korumalı bir Solidity kasası geliştirin ve test edin.'
thumbnail: '/images/solidity-security-reentrancy-common-vulnerabilities-thumbnail.webp'
topics:
  - id: solidity
    name: Solidity
    color: purple
  - id: security
    name: Güvenlik
    color: yellow
  - id: testing
    name: Test
    color: orange
---

Bir Solidity sözleşmesi derlense bile fonları, ayrıcalıklı işlemleri veya erişilebilirliği çağıranlara açık bırakabilir. Bu eğitimde küçük bir Ether kasası geliştirip savunma yöntemlerini Solidity 0.8.24+ ve OpenZeppelin Contracts 5.x ile test edeceğiz.

## 🌟 Genel Bakış

Para çekme işlemlerini Checks-Effects-Interactions (CEI) sıralaması ve OpenZeppelin `ReentrancyGuard` ile koruyacak, fazla bakiyenin yalnızca dağıtım yapan hesap tarafından çekilmesini sağlayacak ve callback deneyen bir alıcıyı test edeceksiniz. Ayrıca dış çağrıları, aritmetiği, dizi erişimini ve döngüleri nasıl gözden geçireceğinizi öğreneceksiniz. Bu kontroller bilinen riskleri azaltır; sözleşmenin güvenli olduğunu kanıtlamaz ve bağımsız denetimin yerini tutmaz.

Dış çağrıları ve Ether transferlerini kontrol devri olarak değerlendirin: çağrı dönmeden alıcı kodu çalışabilir. Solidity'nin [güvenlik değerlendirmeleri](https://docs.soliditylang.org/en/latest/security-considerations.html) bu riski ve CEI sıralamasını açıklar.

## 📋 Gereksinimler

- Güncel bir Solidity derleyicisi (0.8.24 veya üstü) ve kurulu Foundry.
- Mapping, `payable` fonksiyonlar ve sözleşme dağıtımı hakkında temel bilgi.
- Denemeler için ayrılmış yerel bir proje. Deneysel sözleşmeleri gerçek fonlarla test etmeyin.

Bir proje oluşturup OpenZeppelin Contracts'ı yükleyin. Kodun yeniden üretilebilmesi için bağımlılık sürümünü projenizde sabitleyin.

```bash
forge init vault-security
cd vault-security
forge install OpenZeppelin/openzeppelin-contracts
```

Foundry eklemediyse `@openzeppelin/contracts/` eşlemesini `lib/openzeppelin-contracts/contracts/` konumuna ayarlayın. Bir sonraki sözleşmeyi `src/CreditVault.sol` dosyasına koyun.

## 🛠️ Adım 1: Checks-Effects-Interactions ile Kasa Geliştirin

Kasa, her yatıranın alacağını kaydeder. Para çekme işlemi önce tutarı doğrular, ardından kullanıcının kredisini ve toplam yükümlülüğü azaltır; Ether'i en son gönderir. Guard ikinci bir savunma katmanıdır, durum güncelleme sıralamasının yerini almaz.

```solidity filename="CreditVault.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract CreditVault is ReentrancyGuard {
    mapping(address => uint256) public credit;
    uint256 public totalCredit;
    address public immutable owner;

    error ZeroDeposit();
    error InvalidWithdrawal();
    error Unauthorized(address caller);
    error InsufficientSurplus();
    error InvalidRecipient();
    error TransferFailed();

    constructor() {
        owner = msg.sender;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized(msg.sender);
        _;
    }

    function deposit() external payable {
        if (msg.value == 0) revert ZeroDeposit();
        credit[msg.sender] += msg.value;
        totalCredit += msg.value;
    }

    function withdraw(uint256 amount) external nonReentrant {
        if (amount == 0 || amount > credit[msg.sender]) revert InvalidWithdrawal();
        credit[msg.sender] -= amount;
        totalCredit -= amount;

        (bool success,) = payable(msg.sender).call{value: amount}("");
        if (!success) revert TransferFailed();
    }

    function sweepSurplus(address payable recipient, uint256 amount)
        external
        onlyOwner
        nonReentrant
    {
        if (recipient == address(0)) revert InvalidRecipient();
        uint256 surplus = address(this).balance - totalCredit;
        if (amount > surplus) revert InsufficientSurplus();

        (bool success,) = recipient.call{value: amount}("");
        if (!success) revert TransferFailed();
    }
}
```

`call` sonucu kontrol edilir; hata muhasebe değişikliklerini de geri alır. Alıcı kodu çalıştırıp gas aktarabildiğinden `call` durum değişikliklerinden sonra gelmelidir. Fazla bakiye kontrolü, sahibin yatıranlara borçlu olunan fonları çekmesini önler.

## 🛠️ Adım 2: Reentrancy Biçimini Tanıyın ve Engelleyin

Savunmasız örüntü bakiyeyi okur, Ether'i gönderir ve bakiyeyi bundan sonra sıfırlar. Kötü niyetli bir alıcı, `receive` fonksiyonundan `withdraw` fonksiyonunu tekrar çağırabilir; çünkü eski bakiye hâlâ görünürdür. Sözleşmede yeterli Ether varsa yinelenen callback'ler diğer kullanıcıların yatırımlarını da tüketebilir.

```solidity {4-6}
// Savunmasız: kontrol alıcıya geçtikten sonra durum güncelleniyor.
function unsafeWithdraw() external {
    uint256 amount = credit[msg.sender];
    (bool success,) = payable(msg.sender).call{value: amount}("");
    require(success);
    credit[msg.sender] = 0;
}
```

CEI önce krediyi günceller; `nonReentrant` iç içe çağrıları reddeder. OpenZeppelin, korumalı fonksiyonların birbirini çağıramayacağını belirtir; ortak mantığı `internal`/`private` fonksiyona taşıyıp dış girişleri koruyun. [ReentrancyGuard 5.x API](https://docs.openzeppelin.com/contracts/5.x/api/utils#ReentrancyGuard). Token, hook, callback ve dolaylı sözleşme çağrıları da kontrolü devredebilir; duruma bağlı her etkileşimde CEI uygulayın.

## 🛠️ Adım 3: Yetkilendirmeyi Açıkça Tanımlayın

Örnek ayrıcalıklı işlemde `msg.sender == owner` denetimini kullanır. `tx.origin` ile yetki vermeyin: işlemi başlatanı gösterir, doğrudan çağıranı değil. Kötü niyetli bir aracı, sahibinin başlattığı işlem üzerinden bu farkı kötüye kullanabilir.

Yönetici yolunun yanı sıra sınırı da test edin: ilgisiz bir hesabı taklit edip `sweepSurplus` çağırın ve `CreditVault.Unauthorized` bekleyin. Eski `tx.origin` denetimleri için aracı testi ekleyin; sahip işlemi başlattı diye aracı yetki kazanmamalıdır. Birden fazla rol için OpenZeppelin [`AccessControl`](https://docs.openzeppelin.com/contracts/5.x/access-control) kullanıp rol verme, geri alma ve yetkisiz çağrıları test edin. Bu değiştirilemez sahip modeli yönetişimi kapsamaz.

## 🧪 Adım 4: Callback'i ve Yükümlülük Değişmezini Test Edin

Aşağıdaki alıcı ve testi `test/CreditVault.t.sol` dosyasına ekleyin. Ödeme sırasında ikinci kez çekmeyi dener; reddedilen iç içe çağrıyı yakalaması geçerli çekimin tamamlanmasını sağlar.

```solidity filename="CreditVault.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CreditVault} from "../src/CreditVault.sol";

contract ReenteringReceiver {
    CreditVault public immutable vault;
    bool public attempted;

    constructor(CreditVault vault_) {
        vault = vault_;
    }

    function deposit() external payable {
        vault.deposit{value: msg.value}();
    }

    function withdrawAll() external {
        vault.withdraw(vault.credit(address(this)));
    }

    receive() external payable {
        if (!attempted) {
            attempted = true;
            (bool success, bytes memory reason) = address(vault).call(
                abi.encodeCall(vault.withdraw, (1 wei))
            );
            require(!success, "reentry was not blocked");
            require(
                keccak256(reason) == keccak256(abi.encodeWithSignature("ReentrancyGuardReentrantCall()")),
                "unexpected reentry error"
            );
        }
    }
}

contract CreditVaultTest is Test {
    CreditVault private vault;

    function setUp() public {
        vault = new CreditVault();
    }

    function test_ReentrantWithdrawalCannotBreakLiabilities() public {
        ReenteringReceiver receiver = new ReenteringReceiver(vault);
        vm.deal(address(this), 1 ether);
        receiver.deposit{value: 1 ether}();
        receiver.withdrawAll();

        assertTrue(receiver.attempted());
        assertEq(address(receiver).balance, 1 ether);
        assertEq(vault.credit(address(receiver)), 0);
        assertEq(vault.totalCredit(), 0);
        assertEq(address(vault).balance, 0);
    }

    function test_RevertWhen_NonOwnerSweeps() public {
        address stranger = address(0xBEEF);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(CreditVault.Unauthorized.selector, stranger));
        vault.sweepSurplus(payable(stranger), 1 wei);
    }
}
```

`forge test -vv` komutunu çalıştırın. İki test de geçmelidir: callback guard'ın tam hata verisini, yetki testi ise özel hatayı çağıran adresiyle birlikte doğrular. Callback'in yalnızca başarısız olması guard'ın çalıştığını kanıtlamaz; CEI de bu ikinci çekimi reddeder. Foundry [`expectRevert`](https://getfoundry.sh/reference/cheatcodes/expect-revert) ile hata verisinin tamamı eşleştirilebilir. Çekim tutarlarını fuzz edin ve keyfi yatırma/çekme dizilerinde `address(vault).balance >= vault.totalCredit()` invariant'ını denetleyin; [Foundry invariant testleri](https://book.getfoundry.sh/forge/invariant-testing) rehberine bakın.

## 🛠️ Adım 5: Aritmetiği, Dizileri ve Dış Çağrıları Gözden Geçirin

Solidity 0.8+ tamsayı taşması ve eksilmesinde varsayılan olarak işlemi geri alır; `unchecked` bu korumayı kapatır. Sınırları kanıtlayıp gerçek bir ihtiyaç ölçmediyseniz kullanmayın. Sıfır, en büyük ve sınır dışı değerleri, fazla çekim denemeleriyle birlikte test edin. Beklenen sonuç geri almadır, bakiyenin başa sarması değil.

Dizi erişimi çalışma anında sınır kontrolüne tabidir; `unchecked` bu kontrolü kaldırmaz, aritmetik taşma davranışını değiştirir. Yine de kullanıcı indekslerini doğrulayın ve anlaşılır hata verin. Sıfırıncı, son geçerli ve `index == array.length` durumlarını test edin. Ayrıntılar için [Solidity aritmetik belgesine](https://docs.soliditylang.org/en/latest/control-structures.html#checked-or-unchecked-arithmetic) bakın.

Her dış çağrıda hedefin güvenini, callback ihtimalini, hataları ve beklenmedik dönüş verisini değerlendirin. Düşük seviyeli çağrının başarısını kontrol edin. ERC-20'lerde `false` veya veri döndürmeyen token'lar için OpenZeppelin `SafeERC20` gibi incelenmiş bir sarmalayıcı kullanın.

## 🛠️ Adım 6: Sınırsız İş Yüküyle Hizmet Engellemeyi Önleyin

Büyüyen storage dizisindeki döngü blok gas sınırını aşabilir. Alıcılara sırayla ödeme yapan döngü, biri Ether'i reddederse başarısız olabilir. Kasa gibi çekme tabanlı ödemeleri tercih edin; zorunlu toplu işlemleri sınırlayın veya sayfalayın ve sürdürülebilir yapın.

En büyük partiyi, boş girdiyi ve geri çeviren alıcıyı test edin; tek bir alıcı diğerlerini engellememelidir. Gas ölçümleri büyümeyi gösterir, ancak küçük veriyle geçen test durum büyüdüğünde çalışabilirliği kanıtlamaz.

---

## 🏁 Sonuç

Kasa; CEI sıralamasını, reentrancy guard'ını, açık çağıran yetkilendirmesini, düşük seviyeli transfer denetimini ve kullanıcıların ayrı ayrı çekebildiği ödeme modelini birleştirir. Yükümlülük değişmezini fuzz edilmiş çağrı dizileriyle koruyun, ayrıcalıklı veya dış etkileşimlerin olumsuz yollarını test edin ve üretim öncesinde dağıtılacak bytecode ile yapılandırmayı inceleyin. Bu kontrol listesi başlangıçtır, güvenlik denetimi değildir.
