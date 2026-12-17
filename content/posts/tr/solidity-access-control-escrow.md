---
title: 'Solidity’de Erişim Kontrolü: Güvenli Bir Escrow Sözleşmesi Geliştirme'
publishedDate: '2026-08-11'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'Açık roller, kontrollü durum geçişleri, iade onayı ve kontroller-etkiler-etkileşimler modeliyle alıcı-satıcı ETH escrow’u kurup test edin.'
thumbnail: '/images/solidity-access-control-escrow-thumbnail.webp'
readingTime: '3 dk okuma'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'security'
    name: 'Güvenlik'
    color: 'yellow'
---

Bir escrow sözleşmesi, üzerinde anlaşılan sonuç netleşene kadar alıcının ödemesini tutar. Zor olan ETH’yi saklamak değil; parayı kimin, hangi durumda taşıyabileceğini ve alıcı ödeme almayı reddederse ne olacağını belirlemektir. Bu eğitimde özellikle küçük, tek işlemlik bir escrow oluşturup bu sınırları test edeceğiz.

## 🌟 Genel Bakış: İşlemi Durum Makinesi Olarak Modelleyin

Sözleşmeyi oluşturan hesap alıcıdır; satıcı adresi oluşturma sırasında verilir. Alıcı belirlenmiş tutarı yatırır, ardından parayı satıcıya gönderebilir veya iade isteyebilir. İade isteği tek başına para transfer etmez: satıcının onay vermesi gerekir. Alıcı da isteği iptal edip işlemi yeniden fonlanmış duruma döndürebilir. Bu kurallar, bir yöneticinin taraflardan birinin parasını keyfî biçimde almasını önler; ancak satıcının ürünü teslim edip etmediğine dair anlaşmazlığı çözmez.

Sözleşme kontroller-etkiler-etkileşimler modelini izler: çağıranı ve durumu doğrular, son durumu yazar, ancak bundan sonra alıcıya dış çağrı yapar. Düşük seviyeli ETH çağrısı başarısız olursa özel hata tüm işlemi geri alır; durum değişikliği ve event de zincirde kalmaz. Solidity’nin [güvenlik değerlendirmeleri](https://docs.soliditylang.org/en/latest/security-considerations.html) dış çağrıların kontrolü devredebileceğini açıklar. [Güvenli uzaktan satın alma örneği](https://docs.soliditylang.org/en/latest/solidity-by-example.html#safe-remote-purchase) karşılaştırma için yararlıdır.

## 📋 Gereksinimler

- Solidity fonksiyonları, adresler, `payable` çağrılar ve işlemler hakkında temel bilgi.
- Solidity 0.8.24 veya uyumlu derleyici ve [Foundry](https://getfoundry.sh/).
- Yerel bir test ortamı. Bu eğitim sözleşmesini gerçek fonlarla dağıtmayın.

## 🛠️ Adım 1: Sözleşmeyi Oluşturun ve Tarafları Tanımlayın

`src/SimpleEscrow.sol` dosyasını oluşturun. Kurucu, alıcıyı `msg.sender` olarak sabitler; sıfır veya alıcıyla aynı satıcı adresini reddeder ve tutarı değişmez kılar. Durum enum’u, birbiriyle ilgisiz boolean’lar yerine izin verilen geçişleri açıkça gösterir.

```solidity filename="SimpleEscrow.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract SimpleEscrow {
    enum State { AwaitingDeposit, Funded, RefundRequested, Released, Refunded }

    address payable public immutable buyer;
    address payable public immutable seller;
    uint256 public immutable amount;
    State public state = State.AwaitingDeposit;

    error Unauthorized();
    error InvalidParty();
    error InvalidAmount();
    error InvalidState(State current, State expected);
    error IncorrectDeposit(uint256 sent, uint256 expected);
    error EtherTransferFailed(address recipient, uint256 value);

    event Deposited(address indexed buyer, uint256 amount);
    event RefundRequested(address indexed buyer);
    event RefundRequestCancelled(address indexed buyer);
    event Released(address indexed buyer, address indexed seller, uint256 amount);
    event Refunded(address indexed buyer, address indexed seller, uint256 amount);

    modifier onlyBuyer() {
        if (msg.sender != buyer) revert Unauthorized();
        _;
    }

    modifier onlySeller() {
        if (msg.sender != seller) revert Unauthorized();
        _;
    }

    modifier inState(State expected) {
        if (state != expected) revert InvalidState(state, expected);
        _;
    }

    constructor(address payable seller_, uint256 amount_) {
        if (seller_ == address(0) || seller_ == payable(msg.sender)) revert InvalidParty();
        if (amount_ == 0) revert InvalidAmount();
        buyer = payable(msg.sender);
        seller = seller_;
        amount = amount_;
    }

    function deposit() external payable onlyBuyer inState(State.AwaitingDeposit) {
        if (msg.value != amount) revert IncorrectDeposit(msg.value, amount);
        state = State.Funded;
        emit Deposited(buyer, amount);
    }

    function requestRefund() external onlyBuyer inState(State.Funded) {
        state = State.RefundRequested;
        emit RefundRequested(buyer);
    }

    function cancelRefundRequest() external onlyBuyer inState(State.RefundRequested) {
        state = State.Funded;
        emit RefundRequestCancelled(buyer);
    }

    function release() external onlyBuyer inState(State.Funded) {
        state = State.Released;
        emit Released(buyer, seller, amount);
        _send(seller);
    }

    function approveRefund() external onlySeller inState(State.RefundRequested) {
        state = State.Refunded;
        emit Refunded(buyer, seller, amount);
        _send(buyer);
    }

    function _send(address payable recipient) private {
        (bool success, ) = recipient.call{value: amount}("");
        if (!success) revert EtherTransferFailed(recipient, amount);
    }
}
```

Modifier’lar her fonksiyondaki en az yetki ilkesini uygular: yalnızca alıcı para yatırabilir, satıcıya ödeme yapabilir veya iade isteğini yönetebilir; yalnızca satıcı iadeyi onaylayabilir. Sabit iki taraflı bir işlemde bu açık kontroller politikayı göstermek için yeterlidir. Birden çok rolün farklı yöneticilerce atandığı sistemlerde OpenZeppelin’in [rol tabanlı `AccessControl`](https://docs.openzeppelin.com/contracts/5.x/access-control) yaklaşımı daha uygun olabilir.

## 🛠️ Adım 2: Para Yatırma, Ödeme ve İade Akışlarını İzleyin

```mermaid
stateDiagram-v2
  accTitle: Escrow durum geçişleri
  accDescr: Alıcı yatırma yaparak escrow'u fonlar, ardından ödemeyi serbest bırakabilir veya iade isteyebilir. İade isteği alıcı tarafından iptal edilebilir ya da satıcı tarafından onaylanabilir.
    AwaitingDeposit --> Funded: alıcı yatırır
    Funded --> Released: alıcı ödemeyi yapar
    Funded --> RefundRequested: alıcı iade ister
    RefundRequested --> Funded: alıcı isteği iptal eder
    RefundRequested --> Refunded: satıcı iadeyi onaylar
```

Sözleşmeyi alıcı olması gereken hesapla dağıtın; satıcı adresini ve tam fiyatı verin. Ardından alıcı tam bu tutarı `deposit` fonksiyonuna ekleyerek yatırır. Eksik veya fazla tutar işlemi geri alır; durum `AwaitingDeposit` olmadığı için ikinci yatırma da reddedilir.

Kurucu `msg.sender` değerini alıcı olarak kaydeder. Dağıtımı bir factory yaparsa, isteği gönderen cüzdan değil factory alıcı olur. Factory escrow oluşturacaksa alıcı adresini açıkça parametre olarak verin ve oluşturma yolunu doğrulayın; işlemin kaynağının doğrudan kullanıcı olduğunu varsaymayın. `amount` wei cinsindendir. Arayüz, görüntülenen birimi dikkatle dönüştürmeli ve para yatırma isteğinden önce değiştirilemeyen satıcıyla fiyatı kullanıcıya göstermelidir.

Alıcı ve satıcı adresleri değiştirilemez; yanlış adresle dağıtılan sözleşme sonradan düzeltilemez. Fon yatırmadan önce iki adresi de dağıtım işlemi üzerinden doğrulayın. Cüzdan kaybolur veya ele geçirilirse, fon yatırıldıktan sonra taraflardan hiçbiri değiştirilemez.

Satıcıya ödeme yapmak için alıcı sözleşme `Funded` durumundayken `release` çağırır. İade istemek için `requestRefund` çağrılır; satıcı `approveRefund` çağırana kadar para sözleşmede kalır. Alıcı, onaydan önce `cancelRefundRequest` ile isteği iptal edip ödeme akışına dönebilir. Diğer çağıranlar, tekrarlanan çağrılar ve sırası yanlış geçişler revert eder.

Her iki ödeme fonksiyonu da `_send` öncesinde terminal durumu yazar. `call`, kontrolü alıcıya devrettiğinden onun fallback fonksiyonu keyfî kod çalıştırabilir; alıcının tanıdık olması tek başına güvence değildir. Alıcı ETH’yi reddederse `EtherTransferFailed` işlemi geri alır ve escrow önceki durumuyla parasını korur. Alıcı daha sonra ödemeyi kabul ederse yeniden denemek mümkündür; ancak kalıcı biçimde reddeden bir alıcı için bu küçük tasarımda alternatif çekim yolu yoktur.

## 🧪 Adım 3: Yetkilendirmeyi ve Transfer Hatasını Test Edin

`test/SimpleEscrow.t.sol` dosyasını oluşturun. `forge-std/Test.sol`, `vm.prank`, `vm.expectRevert` ve assertion yardımcılarını sağlar. Ödemeyi reddeden alıcı, başarısızlığın durum geçişini geri aldığını ve ETH’yi sözleşmede tuttuğunu doğrular.

```solidity filename="SimpleEscrow.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {SimpleEscrow} from "../src/SimpleEscrow.sol";

contract RejectEther {
    receive() external payable { revert(); }
}

contract SimpleEscrowTest is Test {
    address buyer = makeAddr("buyer");
    address seller = makeAddr("seller");
    uint256 constant AMOUNT = 1 ether;
    SimpleEscrow escrow;

    function setUp() public {
        vm.deal(buyer, 3 ether);
        vm.prank(buyer);
        escrow = new SimpleEscrow(payable(seller), AMOUNT);
        vm.prank(buyer);
        escrow.deposit{value: AMOUNT}();
    }

    function testBuyerReleasesToSeller() public {
        uint256 beforeBalance = seller.balance;
        vm.prank(buyer);
        escrow.release();
        assertEq(seller.balance, beforeBalance + AMOUNT);
        assertEq(uint256(escrow.state()), uint256(SimpleEscrow.State.Released));
    }

    function testSellerCannotRelease() public {
        vm.expectRevert(SimpleEscrow.Unauthorized.selector);
        vm.prank(seller);
        escrow.release();
    }

    function testRefundRequiresBothParties() public {
        uint256 beforeBalance = buyer.balance;
        vm.prank(buyer);
        escrow.requestRefund();
        vm.prank(seller);
        escrow.approveRefund();
        assertEq(buyer.balance, beforeBalance + AMOUNT);
        assertEq(uint256(escrow.state()), uint256(SimpleEscrow.State.Refunded));
    }

    function testRejectedPayoutRollsBack() public {
        RejectEther rejector = new RejectEther();
        vm.prank(buyer);
        SimpleEscrow failing = new SimpleEscrow(payable(address(rejector)), AMOUNT);
        vm.prank(buyer);
        failing.deposit{value: AMOUNT}();
        vm.expectRevert(
            abi.encodeWithSelector(
                SimpleEscrow.EtherTransferFailed.selector, address(rejector), AMOUNT
            )
        );
        vm.prank(buyer);
        failing.release();
        assertEq(uint256(failing.state()), uint256(SimpleEscrow.State.Funded));
        assertEq(address(failing).balance, AMOUNT);
    }
}
```

Testler başarılı ödemeyi, yetkisiz çağıranı, iki taraflı iade akışını ve ETH’yi reddeden alıcıyı kapsar. Ödeme testi, alıcı ve tutar dahil özel hata verisinin tamamını eşleştirir; yalnızca selector kodlanmış parametrelerle eşleşmez. Yanlış yatırma tutarı, tekrar çağrı ve iade isteğini iptal etme durumlarını da ekleyin; her testte revert’i ve durumun değişmediğini doğrulayın.

Foundry her testten önce `setUp` fonksiyonunu çalıştırır. `vm.deal` test hesabına bakiye verir; `vm.prank` ise tek bir sözleşme çağrısı için `msg.sender` değerini değiştirir. Assertion’lar hem alıcı bakiyesini hem enum durumunu denetler: yalnızca transfer, ödemenin bir kez yapıldığını; yalnızca durum değişikliği de tutarın alıcıya ulaştığını kanıtlamaz.

## 🧪 Adım 4: Derleyin ve Testleri Çalıştırın

`forge init solidity-escrow` ile proje oluşturup sözleşme ve testi yukarıdaki konumlara yerleştirin. Şablon `forge-std` içermiyorsa `forge install foundry-rs/forge-std` komutuyla kurun. Ardından:

```bash
forge build
forge test --match-contract SimpleEscrowTest -vv
```

Derleme başarılı olmalı ve adı verilen dört test geçmelidir. Foundry test sözleşmesi ve fonksiyonlarını adlandırma kuralıyla bulur; filtreleme ve çıktı seçenekleri için [test rehberine](https://getfoundry.sh/forge/tests) bakın. Reddedilen alıcı testi başarısızsa hata seçicisini, çağrı sırasını veya rollback assertion’ını uygulamayla karşılaştırın.

---

---

## 🏁 Sonuç

Bu escrow her eylemi belirli bir tarafla sınırlar ve ödemeyi geçerli bir durum geçişine bağlar. Gerçek fonlara uyarlamadan önce zaman aşımı, anlaşmazlık çözümü ve erişilemeyen ya da ödemeyi reddeden alıcılar için kurtarma politikasını belirleyin; zorla gönderilebilen ETH’yi ve tehdit modelinin tamamını inceletip bağımsız bir güvenlik denetimi yaptırın.
