---
title: 'Solidity’de Upgradeable Contract’lar: UUPS ve Transparent Proxy’leri Güvenli Kurmak'
publishedDate: '2026-08-19'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-04'
summary: 'Solidity 0.8.x ve OpenZeppelin 5.x ile UUPS proxy kurun; yükseltmede durumu koruyun, storage uyumluluğunu doğrulayın ve Transparent proxy farklarını öğrenin.'
thumbnail: '/images/solidity-upgradeable-proxies-uups-transparent-thumbnail.webp'
readingTime: '12 min read'
topics:
  - id: solidity
    name: Solidity
    color: purple
  - id: openzeppelin
    name: OpenZeppelin
    color: green
  - id: security
    name: Güvenlik
    color: yellow
---

Upgradeable bir contract, implementation kodu değişirken sabit bir adresi korur. Bu esneklik, storage düzenini ve yükseltme yetkisini de güvenlik sınırının parçası hâline getirir. Bu eğitimde Solidity 0.8.x ve OpenZeppelin Contracts 5.x ile UUPS proxy kuracak, ardından mevcut durumu koruyan bir yükseltmeyi doğrulayıp test edeceğiz.

## 🌟 Genel Bakış

Proxy çağrıyı alır ve implementation koduna devreder. Kod implementation’dan gelir, uygulama durumu ise proxy’de kalır. `BoxV1` dağıtıp atomik biçimde başlatacak, `BoxV2` içine yeni bir alan ekleyecek ve yükseltmeden sonra eski değerin korunduğunu kanıtlayacağız.

```mermaid
flowchart LR
  accTitle: Yükseltilebilir proxy çağrı akışı
  accDescr: Çağıran proxy'ye istek gönderir. Proxy çağrıyı implementation koduna devreder; kod proxy bağlamında çalışır ve proxy'nin uygulama storage alanını kullanır.
  Caller[Çağıran] -->|call| Proxy
  Proxy -->|delegatecall| Implementation
  Proxy --- Storage[Uygulama storage alanı]
  Implementation -->|proxy bağlamında çalışır| Storage
```

### `delegatecall` bağlamı

`delegatecall` ile implementation adresindeki kod, proxy’nin yürütme bağlamında çalışır. Storage yazımları, `address(this)` ve contract bakiyesi proxy’ye aittir; `msg.sender` ve `msg.value` ilk çağrıdaki değerlerini korur. Bu nedenle implementation constructor’ı proxy’nin storage’ını başlatamaz. Solidity bu yürütme semantiğini [delegatecall belgesinde](https://docs.soliditylang.org/en/latest/introduction-to-smart-contracts.html#delegatecall-and-libraries) açıklar.

### ERC-1967 slotları

Proxy, sıradan uygulama değişkenleriyle çakışmadan hangi implementation’a çağrı yapacağını hatırlamalıdır. [ERC-1967](https://eips.ethereum.org/EIPS/eip-1967), implementation adresi dahil proxy üstverileri için belirli storage slotları ayırır. Proxy’nin implementation slotu, `BoxV1` ve `BoxV2` tarafından kullanılan sıralı uygulama storage’ından ayrıdır; standart, uyumsuz uygulama düzenlerini güvenli hâle getirmez.

### UUPS veya Transparent seçimi

İki model de ERC-1967 implementation slotu kullanır, ancak yükseltme yetkisini farklı yerlere koyar. UUPS’ta yükseltme kodu implementation’da bulunur ve `ERC1967Proxy` ile eşleşir; Transparent proxy ise yönetici yönlendirmesini ve yükseltme davranışını kendi içinde taşır. OpenZeppelin’in [proxy API belgesi](https://docs.openzeppelin.com/contracts/5.x/api/proxy#transparent-vs-uups) farkları açıklar ve UUPS implementation’ını Transparent proxy ile bilinçli bir güvenlik tasarımı olmadan birleştirmemek konusunda uyarır.

## 📋 Gereksinimler

- Kurulu Hardhat 3 sürümünün desteklediği Node.js ve npm.
- Solidity 0.8.24 veya 0.8.x serisinden daha yeni bir derleyici.
- Solidity fonksiyonları, state değişkenleri ve contract dağıtımı hakkında temel bilgi.
- Yerel geliştirme ağı veya yapılandırılmış test ağı. Yükseltme betiklerini production proxy üzerinde denemeyin.

OpenZeppelin Contracts Upgradeable, `@openzeppelin/contracts` paketinden ayrı bir pakettir; implementation mantığında upgradeable temel contract’larını kullanın. OpenZeppelin Hardhat Upgrades eklentisi dağıtım ve storage düzeni doğrulaması sağlar. Güncel Hardhat 3 kurulumu [Hardhat ile kullanım](https://docs.openzeppelin.com/upgrades-plugins/hardhat-upgrades) belgesinde yer alır.

## 🛠️ Adım 1: Projeyi oluşturun ve araçları yapılandırın

Mocha ve Ethers şablonunu seçerek TypeScript tabanlı bir Hardhat 3 projesi oluşturun, ardından OpenZeppelin paketlerini ekleyin. Sonraki derlemelerde compiler veya eklenti davranışının sessizce değişmemesi için çözümlenen paket sürümlerini lockfile’da tutun.

```bash
mkdir upgradeable-box
cd upgradeable-box
npx hardhat --init
npm install @openzeppelin/contracts @openzeppelin/contracts-upgradeable
npm install --save-dev @nomicfoundation/hardhat-toolbox-mocha-ethers @openzeppelin/hardhat-upgrades
```

Hardhat 3 toolbox’ını ve OpenZeppelin eklentisini kaydedin. Compiler sürümü aşağıdaki kaynak kodundaki pragma ile uyumludur; eklenti ve compiler sürümleri projenin lockfile’ı ile sabitlenmelidir.

```text filename="hardhat.config.ts"
import { defineConfig } from 'hardhat/config';
import hardhatToolboxMochaEthers from '@nomicfoundation/hardhat-toolbox-mocha-ethers';
import hardhatUpgrades from '@openzeppelin/hardhat-upgrades';

export default defineConfig({
  plugins: [hardhatToolboxMochaEthers, hardhatUpgrades],
  solidity: { version: '0.8.24' },
});
```

Başlangıçtan sonra aşağıdaki örneklerle `contracts/BoxV1.sol`, `contracts/BoxV2.sol` ve `test/box-upgrade.test.js` dosyalarını oluşturun. `npx hardhat compile`, her iki implementation’ı da upgrade-safety uyarısı vermeden derlemelidir.

## 🛠️ Adım 2: V1’i yazın ve proxy’yi güvenli başlatın

Uygulama kurulumu implementation constructor’ında değil, bir `initializer` içinde yapılmalıdır. Aşağıdaki constructor’ın tek amacı bağımsız implementation’ı kilitleyerek kimsenin onun kendi storage’ını sahiplenmesini önlemektir. OpenZeppelin, bu koruma için [initializer belgesinde](https://docs.openzeppelin.com/upgrades-plugins/writing-upgradeable#initializing-the-implementation-contract) `_disableInitializers()` kullanılmasını önerir.

```solidity filename="BoxV1.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Initializable} from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {OwnableUpgradeable} from "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import {UUPSUpgradeable} from "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";

contract BoxV1 is Initializable, OwnableUpgradeable, UUPSUpgradeable {
    uint256 public value;

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(uint256 initialValue, address initialOwner) public initializer {
        __Ownable_init(initialOwner);
        value = initialValue;
    }

    function setValue(uint256 nextValue) external onlyOwner {
        value = nextValue;
    }

    function _authorizeUpgrade(address) internal override onlyOwner {}
}
```

`Initializable`, `initialize` fonksiyonunun her storage bağlamında yalnızca bir kez çalışmasını sağlar. Proxy dağıtılırken initializer `delegatecall` ile çağrılır; böylece yazımlar ve sahip ataması proxy’ye kaydedilir. Implementation constructor’ı yalnızca implementation’ın kendi storage’ını kilitler. Hedef sahibi açıkça verin; başlatılmış bir proxy’yi yanlışlıkla dağıtıcı hesabın kontrolünde bırakmayın.

`_authorizeUpgrade`, UUPS erişim kontrolü kapısıdır. Bu örnekte sınırı görünür kılmak için `onlyOwner` kullanılıyor; production sahibi normalde geliştiricinin kişisel anahtarı değil, incelenmiş bir multisig veya timelock olmalıdır. OpenZeppelin 5.x UUPS arayüzü `upgradeToAndCall` kullanır; [UUPS API](https://docs.openzeppelin.com/contracts/5.x/api/proxy#UUPSUpgradeable), yükseltmenin uyumlu bir proxy üzerinden çağrıldığını ve yeni implementation’ın beklenen ERC-1822 UUID değerini bildirdiğini de kontrol eder.

## 🛠️ Adım 3: Storage ile uyumlu V2 ekleyin

V2, V1 alanlarını miras alır ve sonuna `revision` ekler. `value` alanını yeniden sıralamaz veya türünü değiştirmez; mevcut owner ve initializer’ı kullanır. Bu küçük değişiklik storage uyumluluğu kuralını görünür kılar.

```solidity filename="BoxV2.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BoxV1} from "./BoxV1.sol";

contract BoxV2 is BoxV1 {
    uint256 public revision;

    function incrementRevision() external onlyOwner {
        revision += 1;
    }
}
```

Yeni alan uygulamanın sonraki storage slotuna yazılır; yükseltmeden sonra `value` değerinin `41`, `revision` değerinin ise `0` olması gerekir. Yeni kaynak kodu derleniyor diye mevcut değişkenlerden önce yenisini eklemeyin, miras storage’ını sıralamayın, kayıtlı bir değişkenin türünü değiştirmeyin veya bir slotu başka amaçla kullanmayın. Bu değişiklikler canlı proxy verisini farklı yorumlayıp bakiyeleri, rolleri veya diğer kritik durumu bozabilir. Gerçek bir contract’ı değiştirmeden önce OpenZeppelin’in [storage düzeni kurallarını](https://docs.openzeppelin.com/upgrades-plugins/writing-upgradeable#modifying-your-contracts) inceleyin.

## 🧪 Adım 4: Başlatmayı, yetkiyi ve durumun korunmasını test edin

Bu Hardhat testi bir UUPS proxy dağıtır; implementation ve proxy’nin ikinci kez başlatılamadığını kontrol eder; proxy’yi değiştirmeden önce V2’yi doğrular ve ardından eski ve yeni durumu inceler. Ayrıca başka bir imzalayanın UUPS yükseltme fonksiyonunu çağıramadığını doğrular.

```text filename="box-upgrade.test.js"
import { expect } from 'chai';
import hre from 'hardhat';
import { upgrades } from '@openzeppelin/hardhat-upgrades';

describe('Box UUPS upgrade', function () {
  let ethers;
  let upgradesApi;

  before(async function () {
    const connection = await hre.network.create();
    ({ ethers } = connection);
    upgradesApi = await upgrades(hre, connection);
  });

  it('locks initialization, preserves state, and restricts upgrades', async function () {
    const [owner, outsider] = await ethers.getSigners();
    const BoxV1 = await ethers.getContractFactory('BoxV1');
    const BoxV2 = await ethers.getContractFactory('BoxV2');

    const implementation = await BoxV1.deploy();
    await implementation.waitForDeployment();
    await expect(implementation.initialize(7n, owner.address)).to.revert(ethers);

    const proxy = await upgradesApi.deployProxy(BoxV1, [41n, owner.address], { kind: 'uups' });
    const proxyAddress = await proxy.getAddress();

    expect(await proxy.value()).to.equal(41n);
    await expect(proxy.initialize(99n, owner.address)).to.revert(ethers);

    await upgradesApi.validateUpgrade(proxyAddress, BoxV2, { kind: 'uups' });
    const upgraded = await upgradesApi.upgradeProxy(proxyAddress, BoxV2, { kind: 'uups' });

    expect(await upgraded.value()).to.equal(41n);
    expect(await upgraded.revision()).to.equal(0n);
    await (await upgraded.incrementRevision()).wait();
    expect(await upgraded.revision()).to.equal(1n);

    const nextImplementation = await BoxV2.deploy();
    await nextImplementation.waitForDeployment();
    await expect(upgraded.connect(outsider).upgradeToAndCall(await nextImplementation.getAddress(), '0x')).to.revert(
      ethers,
    );
  });
});
```

Derleme ve test kapılarını çalıştırın. Derleme başarılı olmalı, test sonucu `1 passing` göstermelidir; bu tek test akışı sözleşmenin genel olarak güvenli olduğunu kanıtlamaz.

```bash
npx hardhat compile
npx hardhat test
```

## 🧪 Adım 5: Yükseltmeyi doğrulayın ve uygulayın

Dağıtım betiği proxy oluşturulurken aynı işlem akışında başlatmayı da yapar. Yazdırılan proxy adresini deployment metadata’sı olarak kaydedin; kullanıcıların çağırdığı sabit adres budur, implementation adresi değildir.

```text filename="deploy-box.ts"
import hre from 'hardhat';
import { upgrades } from '@openzeppelin/hardhat-upgrades';

async function main() {
  const connection = await hre.network.create();
  const { ethers } = connection;
  const upgradesApi = await upgrades(hre, connection);
  const [deployer] = await ethers.getSigners();
  const BoxV1 = await ethers.getContractFactory('BoxV1');

  const box = await upgradesApi.deployProxy(BoxV1, [41n, await deployer.getAddress()], { kind: 'uups' });
  await box.waitForDeployment();
  console.log('Proxy address:', await box.getAddress());
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
```

Yükseltmeden önce yeni implementation’ı proxy’ye göre doğrulayın, ardından eklentiden yükseltmeyi uygulamasını isteyin. `upgradeProxy` de kendi güvenlik ve uyumluluk kontrollerini çalıştırır; açık doğrulama çağrısı ise net bir ön kontrol noktasıdır ve yetkili yükseltme işleminden önce CI’da çalıştırılabilir.

```text filename="upgrade-box.ts"
import hre from 'hardhat';
import { upgrades } from '@openzeppelin/hardhat-upgrades';

async function main() {
  const proxyAddress = process.env.BOX_PROXY_ADDRESS;
  if (!proxyAddress) {
    throw new Error('Set BOX_PROXY_ADDRESS to the deployed proxy address');
  }

  const connection = await hre.network.create();
  const { ethers } = connection;
  const upgradesApi = await upgrades(hre, connection);
  const BoxV2 = await ethers.getContractFactory('BoxV2');

  await upgradesApi.validateUpgrade(proxyAddress, BoxV2, { kind: 'uups' });
  const box = await upgradesApi.upgradeProxy(proxyAddress, BoxV2, { kind: 'uups' });
  await box.waitForDeployment();
  console.log('Upgraded proxy:', await box.getAddress());
  console.log('Preserved value:', (await box.value()).toString());
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
```

Betikleri `scripts/deploy-box.ts` ve `scripts/upgrade-box.ts` olarak kaydedin. Yerel prova için ayrı bir terminalde kalıcı geliştirme düğümünü başlatıp açık bırakın:

```bash
npx hardhat node
```

Proje terminalinde dağıtımı bu düğüme yapın, `BOX_PROXY_ADDRESS` değişkenine yazdırılan proxy adresini koyun ve yükseltmeyi aynı düğümde çalıştırın:

```bash
npx hardhat run scripts/deploy-box.ts --network localhost
export BOX_PROXY_ADDRESS=0xYourDeployedProxyAddress
npx hardhat run scripts/upgrade-box.ts --network localhost
```

Yükseltmeden önce örnek değeri gerçek adresle değiştirin. Ayrı varsayılan simülasyon çalıştırmaları zincir durumunu paylaşmaz; yerel düğümü açık tutmak proxy'yi iki komut arasında korur. Yükseltme aynı proxy adresini korumalı ve `Preserved value: 41` yazdırmalıdır. Testten sonra düğümü durdurun; geliştirme hesapları ve anahtarları herkese açık test verisidir, bunları herkese açık ağlarda kullanmayın.

Test ağı için hedef ağı ve imzalayanı Hardhat’te yapılandırın; iki komutta da aynı ağı kullanın. Storage uyumsuzluğu doğrulamayı durdurmalıdır; `unsafeSkipStorageCheck` ile uyarıyı susturmayın. Multisig veya yönetişim sahibi kullanıyorsanız, implementation’ı ayrı doğrulayıp dağıtmak için `prepareUpgrade` kullanın ve yetkili UUPS çağrısını yönetişim sistemi üzerinden gönderin. Kesin seçenekler ve davranış için [Hardhat Upgrades API](https://docs.openzeppelin.com/upgrades-plugins/api-hardhat-upgrades#validateupgrade) belgesine bakın.

## 🛠️ Adım 6: Proxy farklarını karşılaştırın ve operasyonları güçlendirin

Bir dağıtım için tek yükseltme modeli seçin ve kimin yükseltme yapabileceğini belgeleyin. İki model de yükseltilebilir sistemlerdir: yükseltme anahtarının kontrolü, kullanıcıların proxy adresine duyduğu güveni belirleyen davranışı değiştirebilir.

### UUPS

UUPS yükseltme giriş noktasını implementation’da tutar. Proxy daha küçüktür; ancak her implementation doğru yetkilendirmeyi ve geçerli yükseltme yolunu korumalıdır. Hatalı `_authorizeUpgrade` kuralı saldırgana kontrol verebilir; yükseltme mekanizmasını kaldıran bir sürüm proxy’yi kalıcı olarak kilitleyebilir. OpenZeppelin ERC-1822 uyumluluk denetimleri yapar, ancak bu denetimler erişim kontrolünün veya storage doğrulamasının yerini tutmaz.

### Transparent

Transparent proxy’ler yükseltme mantığını proxy’ye koyar ve OpenZeppelin 5.x’te yükseltme yetkisini `ProxyAdmin` üzerinden yönlendirir. Bu, proxy’yi UUPS proxy’den daha karmaşık ve genellikle daha büyük yapar; buna karşılık admin çağrılarını implementation çağrılarından ayırarak selector çakışması kaynaklı karışıklığı önler. Admin, proxy’yi sıradan bir implementation kullanıcısı gibi çağıramaz; uygulamayla normal etkileşim için ayrı hesap kullanın. Hardhat eklentisinde bu modeli dağıtırken `{ kind: "transparent" }` seçin ve `ProxyAdmin` sahibini güvenceye alın.

### Storage ve yetki kontrol listesi

Her production yükseltmesinden önce kaynak kodu ve compiler ayarlarını inceleyin, ardından şu sınırları kontrol edin:

- Mevcut her state değişkenini aynı sırada ve türde tutun. Yalnızca doğrulayıcı uyumluluğu onaylarsa yeni alan ekleyin; miras değişikliklerini, struct’ları, mapping’leri ve paketlenmiş alanları da dikkatle gözden geçirin.
- Yeni tek seferlik taşıma mantığı için `reinitializer(version)` kullanın. Uygun yetkilendirmeyle koruyun ve mümkünse yükseltmeyle atomik çalıştırın; ilk `initializer` fonksiyonunu yeniden çağırmayın.
- Proxy’yi dağıtım sırasında başlatın ve her implementation’ı `_disableInitializers()` ile kilitleyin. Sahibi veya kurtarma akışı olmayan bir proxy dağıtmayın.
- Yükseltme yetkisini multisig veya timelock arkasına koyun, yetkisiz yolu test edin ve aynı işlem sırasını fork ya da test ağında prova edin.
- Proxy ve implementation adreslerini, kaynak commit’ini, compiler sürümünü, constructor/initializer argümanlarını ve yükseltme işlemini kaydedin. İşlemden sonra ERC-1967 `Upgraded` event’ini doğrulayın ve implementation slotunu okuyun.
- UUPS implementation’ını Transparent proxy ile gelişigüzel birleştirmeyin. İki model aynı implementation slotunu kullandığından UUPS yükseltme fonksiyonları Transparent admin sınırını aşan bir yol oluşturabilir.

Statik doğrulama iş mantığının, yönetişimin veya veri taşıma davranışının güvenli olduğunu kanıtlayamaz. Gerçekçi eski durum üzerinde invariant’ları test edin, oluşan bytecode ve işlemi inceleyin; anlamlı değer tutan sözleşmeler için bağımsız inceleme alın.

---

## 🏁 Sonuç

Bu kurulum, sabit storage için ERC-1967 proxy’yi; kilitlenmiş bir OpenZeppelin 5.x implementation’ını ve açık owner kontrolüyle korunan UUPS yükseltmesini bir araya getirir. Test ve doğrulama akışı durumun korunduğunu, başlatmanın tek seferlik olduğunu ve storage düzeninin kontrol edildiğini gösterir; production öncesinde gerçek multisig veya timelock ile yükseltmeyi fork üzerinde prova edin ve veri taşıma değişikliğini ayrı bir güvenlik incelemesinden geçirin.
