---
title: 'Foundry ile Solidity Projesi Kurma, Test Etme ve Dağıtma'
publishedDate: '2026-11-30'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Foundry ile Solidity projesi oluşturun, birim ve fuzz testi yazın, Anvil’i yerelde çalıştırın ve özel anahtarı açığa çıkarmadan küçük bir sözleşme dağıtın.'
thumbnail: '/images/foundry-solidity-project-test-deploy-thumbnail.webp'
readingTime: '8 dk okuma'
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

Bir akıllı sözleşme yazmak, Solidity projesinin yalnızca bir parçasıdır. Tekrarlanabilir bir derleme, bilinen durumları ve farklı girdileri sınayan testler ve anahtarları riske atmayan bir dağıtım akışı da gerekir. Bu rehberde küçük bir sayaç sözleşmesi üzerinden Foundry ile bu iş akışını kuracağız.

## 🌟 Genel Bakış

Bir Forge projesi başlatacak, sözleşmeyi derleyecek, bir birim testi ve bir fuzz testi ekleyecek, ardından aynı sözleşmeyi bir Solidity betiğiyle yerel Anvil zincirine dağıtacaksınız. Forge derleme ve testleri yürütür; Anvil ise yalıtılmış bir yerel Ethereum düğümü sağlar. Bu alıştırma için herkese açık ağa, fonlanmış bir cüzdana veya özel anahtara gerek yoktur.

## 📋 Gereksinimler

- macOS, Linux veya WSL üzerinde bir terminal.
- Kurulmuş Foundry. [Resmi kurulum rehberini](https://www.getfoundry.sh/introduction/installation) izleyin ve `forge --version` ile `anvil --version` komutlarının çalıştığını doğrulayın.
- Solidity fonksiyonları ve işaretsiz tam sayılar hakkında temel bilgi.
- İlk derleyici ve bağımlılık indirmeleri için internet erişimi.

## ▶️ Adım 1: Forge Projesi Başlatın

Yeni bir dizinde proje oluşturun. `forge init`, standart `src/`, `test/` ve `script/` dizinlerini, `foundry.toml` yapılandırmasını ve Forge Standard Library bağımlılığını hazırlar. Varsayılan şablon kendi Counter örneğini içerebilir; sonraki adımlarda ilgili kaynak ve test dosyalarının yerine yenilerini koyacağız.

```bash
forge init foundry-counter
cd foundry-counter
```

Oluşturulan proje ve derleyici kurulumunun çalıştığını görmek için önce başlangıç derlemesini yapın:

```bash
forge build
```

Beklenen sonuç `Compiler run successful!` mesajıdır. İlk derleme, proje yapılandırmasının seçtiği Solidity derleyicisini indirebilir. Derleyici ayarlarını değiştirmeden önce oluşturulan `foundry.toml` dosyasını inceleyin; her Solidity dosyasındaki pragma, yapılandırılan derleyici sürümüyle uyumlu olmalıdır. Ayrıntılar için [Foundry proje kurulum rehberine](https://www.getfoundry.sh/projects) ve [Solidity akıllı sözleşme girişine](https://docs.soliditylang.org/en/latest/introduction-to-smart-contracts.html) bakın.

## 🛠️ Adım 2: Küçük Bir Sözleşme Yazın

`src/Counter.sol` dosyasını aşağıdakiyle değiştirin. Sözleşmede bir durum değişkeni, değer atama fonksiyonu ve artırma fonksiyonu bulunuyor. `public` durum değişkeni, derleyicinin `number` adlı bir getter üretmesini sağlar; değişkeni değiştirmek için yine bir fonksiyon üzerinden işlem göndermek gerekir.

```solidity filename="src/Counter.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract Counter {
    uint256 public number;

    function setNumber(uint256 newNumber) public {
        number = newNumber;
    }

    function increment() public {
        number += 1;
    }
}
```

Test davranışını belirgin tutmak için sözleşme bilerek küçük tutuldu. Bu, erişim kontrollü bir sayaç değildir; herkes değeri değiştirebilir. Para tutan veya sahiplik kuralları uygulayan sözleşmeler için bu örneği şablon olarak kullanmayın.

## 🧪 Adım 3: Birim ve Fuzz Testi Ekleyin

`test/Counter.t.sol` dosyasını değiştirin. Foundry, adında `test` öneki bulunan fonksiyonları test olarak keşfeder. Her testten önce `setUp` çalışır; bu nedenle iki test de yeni bir sözleşmeyle başlar. İlk test belirli bir beklenen geçişi kontrol eder. İkinci testte Forge farklı `uint256` değerleri üretip atama ve getter işlemlerini birlikte sınar.

```solidity filename="test/Counter.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {Counter} from "../src/Counter.sol";

contract CounterTest is Test {
    Counter internal counter;

    function setUp() public {
        counter = new Counter();
    }

    function test_Increment() public {
        counter.increment();
        assertEq(counter.number(), 1);
    }

    function testFuzz_SetNumber(uint256 value) public {
        counter.setNumber(value);
        assertEq(counter.number(), value);
    }
}
```

Test paketini çalıştırın:

```bash
forge test
```

İki testin de geçmesi beklenir. Standart yapılandırmada fuzz testi varsayılan olarak 256 tur boyunca üretilmiş değerlerle çalışır; başarısızlık durumunda tekrar çalıştırılabilen bir karşı örnek raporlanır. Fuzz testi girdi çeşitliliğini artırır ancak sözleşmenin her etkileşimde güvenli veya doğru olduğunu kanıtlamaz. Test keşfi, assertion’lar, fuzzing ve yapılandırma için [Foundry test rehberine](https://www.getfoundry.sh/forge/testing) bakın.

## ▶️ Adım 4: Yalıtılmış Anvil Zincirini Başlatın

İkinci bir terminalde Anvil’i başlatın ve dağıtım boyunca çalışır durumda bırakın. Anvil yerelde dinler ve önceden fonlanmış geliştirme hesapları oluşturur. Sonraki adımda Anvil çıktısında listelenen hesaplardan birinin adresini kullanın; adres herkese açıktır, ona ait özel anahtar değildir.

```bash
anvil
```

Düğümün `127.0.0.1:8545` üzerinde dinlediğini ve geliştirme hesaplarını listelediğini görmelisiniz. Varsayılan Anvil anahtarlarının tamamını herkese açık test verisi sayın. Bunları testnet veya mainnet üzerinde asla yeniden kullanmayın ve başlangıç çıktısını herkese açık log’lara yapıştırmayın. Ayrıntılar [Anvil belgelerinde](https://www.getfoundry.sh/anvil) yer alır.

## 🛠️ Adım 5: Dağıtım Betiği Oluşturun

`script/Deploy.s.sol` dosyasını ekleyin. `vm.startBroadcast()`, sözleşme oluşturma işlemini ve sonraki uygun çağrıları yayınlanmak üzere işaretler; `vm.stopBroadcast()` bu kapsamı bitirir. Betik bir anahtar içermez ve üretim imzalayıcısı seçmez.

```solidity filename="script/Deploy.s.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console} from "forge-std/Script.sol";
import {Counter} from "../src/Counter.sol";

contract DeployCounter is Script {
    function run() external {
        vm.startBroadcast();
        Counter counter = new Counter();
        vm.stopBroadcast();

        console.log("Counter deployed at:", address(counter));
    }
}
```

Betik önce `--broadcast` olmadan simüle edilebilir. Yerel ağa işlem göndermek için `ANVIL_ADDRESS` değişkenine Anvil terminalinde listelenen bir hesap adresini koyun ve yerel düğümün imzalamasını sağlayın:

```bash
export ANVIL_ADDRESS=0xYourAnvilAccountAddress
forge script script/Deploy.s.sol \
  --rpc-url http://127.0.0.1:8545 \
  --broadcast \
  --unlocked \
  --sender "$ANVIL_ADDRESS"
```

Forge başarılı bir işlem ve dağıtılan sözleşmenin adresini bildirmelidir. `--unlocked` imzalamayı RPC düğümüne bırakır; bu nedenle yalnızca kontrol ettiğiniz yerel Anvil düğümünde kullanın. Komutu herkese açık RPC adresine yönlendirmeyin. Foundry’nin [betik ve broadcast seçenekleri](https://www.getfoundry.sh/forge/scripting) ile [dağıtım rehberi](https://www.getfoundry.sh/guides/deploying-contracts) ayrıntıları açıklar.

Herkese açık testnet için önce hedef ağa karşı simülasyon yapıp zinciri ve dağıtım parametrelerini inceleyin. Komutta, kaynak kodunda veya commit edilmiş `.env` dosyasında ham anahtar kullanmak yerine Foundry şifreli keystore takma adı ya da donanım cüzdanı kullanın. RPC adresini güvenli biçimde yapılandırıp `deployer` adlı bir keystore hesabı içe aktardıktan sonra broadcast komutu şöyledir:

```bash
forge script script/Deploy.s.sol \
  --rpc-url "$SEPOLIA_RPC_URL" \
  --broadcast \
  --account deployer
```

Bu, Anvil alıştırmasını tamamlamak için gerekmeyen ayrı bir ağ akışıdır. Ortam değişkenleri ve şifreli keystore hakkında Foundry’nin [gizli bilgileri açık metinde tutmama rehberini](https://www.getfoundry.sh/guides/encrypted-env) inceleyin.

## 🧪 Adım 6: Derlemeyi ve Dağıtımı Doğrulayın

Anvil’in çalıştığı terminalden ayrı olarak proje terminalinde betiği ekledikten sonra iki kontrolü de yeniden çalıştırın:

```bash
forge build
forge test
```

Derleme başarılı olmalı ve test paketinde yine iki test geçmelidir. Betik broadcast yaptıktan sonra Anvil terminalinde kazılmış bir işlem görünür. Forge’un yazdırdığı adres yalnızca bu yerel dağıtımı tanımlar; başka bir ağda bulunmaz. İşiniz bittiğinde Anvil terminalinde `Ctrl+C` tuşlarına basın. Kalıcı durum ayarlamadıysanız bellekteki zincir durumu silinir.

---

## 🏁 Sonuç

Bu projede tekrarlanabilir bir derleme-test-dağıtım döngüsü kurduk: Forge kaynakları derliyor, birim ve fuzz testleri davranışı deniyor, betik de sözleşmeyi özel anahtarı açığa çıkarmadan yalıtılmış Anvil düğümüne dağıtıyor. Herkese açık dağıtımdan önce erişim kontrolü ve sözleşmeye özel güvenlik testleri ekleyin, simülasyon işlemlerini inceleyin, hedef zinciri doğrulayın ve özel keystore ya da donanım cüzdanı kullanın.
