---
title: 'OpenZeppelin ile ERC-721 NFT Oluşturma: Mint Etme ve Metadata'
publishedDate: '2026-09-10'
updatedDate: '2026-12-05'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'OpenZeppelin Contracts 5.6.0, IPFS metadata, sahip kontrollü güvenli mint ve Foundry testleriyle arzı sınırlı bir ERC-721 koleksiyonu oluşturun.'
thumbnail: '/images/openzeppelin-erc721-nft-thumbnail.webp'
readingTime: '7 dk okuma'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'ethereum'
    name: 'Ethereum'
    color: 'red'
  - id: 'openzeppelin'
    name: 'OpenZeppelin'
    color: 'green'
  - id: 'testing'
    name: 'Test'
    color: 'orange'
---

ERC-721 token’ı, kendine ait sahibi ve metadata’sı olan benzersiz bir öğeyi temsil eder. Bu eğitimde OpenZeppelin Contracts 5.6.0 ile küçük bir koleksiyon kuracağız: yalnızca sahip mint edebilecek, toplam arz sınırlı olacak ve her token bir JSON metadata dosyasına işaret edecek. Her şeyi yerelde derleyip test edebilirsiniz; herkese açık bir ağa dağıtım zorunlu değildir.

## 🌟 Genel Bakış: Arzı Sınırlı Küçük Bir Koleksiyon Kurun

ERC-721, NFT’ler için ortak sahiplik, transfer, onay ve metadata arayüzlerini tanımlar. OpenZeppelin standardın hazır uygulamasını sağlar; koleksiyonun adı, sembolü, mint politikası ve metadata konumu gibi kararları bizim vermemiz yeterlidir. [EIP-721 belirtimi](https://eips.ethereum.org/EIPS/eip-721) standardı, [OpenZeppelin ERC-721 rehberi](https://docs.openzeppelin.com/contracts/5.x/erc721) ise Contracts 5.x uygulamasını açıklar.

Örnekte token kimlikleri 1’den 100’e kadar olacak. Dağıtımı yapan hesap koleksiyonun sahibi olacak ve yalnızca o mint edebilecek. `safeMint`, alıcı bir sözleşmeyse ERC-721 token’ı almayı destekleyip desteklemediğini kontrol edecek; `tokenURI` de her token’ın JSON dosyasını gösterecek. Bu örnek öğrenme amaçlıdır; eksiksiz bir pazar yeri veya üretime hazır koleksiyon değildir.

## 📋 Gereksinimler

- `forge` dahil Foundry kurulumu; `forge --version` komutuyla çalıştığını doğrulayın.
- Solidity sözleşmeleri, adresler ve komut satırı araçları hakkında temel bilgi.
- OpenZeppelin Contracts’ı ve Solidity derleyicisini indirmek için internet erişimi.
- Derleme ve testler için cüzdan, fonlanmış hesap veya herkese açık ağ gerekmez.

Sözleşme Solidity 0.8.31 ve OpenZeppelin Contracts 5.6.0 kullanır. Aşağıdaki kod örnekleri bu sürümlerle tutarlıdır.

## 🛠️ Adım 1: Foundry Projesi Oluşturun

Yeni bir proje başlatın ve OpenZeppelin’in sabitlenmiş sürümünü yükleyin. `forge init` standart kaynak ve test klasörlerini oluşturur, testler için `forge-std` kütüphanesini de ekler.

```bash
forge init erc721-nft
cd erc721-nft
forge install OpenZeppelin/openzeppelin-contracts@v5.6.0
```

Projede artık `src/`, `test/`, `lib/forge-std/` ve `lib/openzeppelin-contracts/` klasörleri bulunmalıdır. Derleyici sürümüyle import eşlemelerini `foundry.toml` içinde ayarlayın. Oluşturulan dosyada başka ayarlar varsa onları koruyup yalnızca bu girdileri ekleyin veya güncelleyin:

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

Derleyici sürümü hem sözleşmenin pragma değeriyle hem OpenZeppelin 5.6.0 ile uyumludur. İlk `forge build` komutu başarılı olduğunda `Compiler run successful!` mesajı görünmelidir; derleyici ilk seferde indirilebilir.

## 🛠️ Adım 2: Bir Token’ın Metadata’sını Hazırlayın

ERC-721’de `tokenURI`, bir JSON belgesini gösterir. Önce 1 numaralı token’ın metadata dosyasını oluşturun, ardından JSON dosyalarını ve başvurdukları görselleri bir IPFS dizinine veya içerik adresli başka bir depoya yükleyin. Örnek görsel CID’sini kontrolünüzdeki görselin CID’siyle değiştirin; bu makale görsel üretmez veya görsel dosyası içermez.

```json filename="1.json"
{
  "name": "İrem Koleksiyonu #1",
  "description": "İrem Koleksiyonu'ndan örnek bir koleksiyon öğesi.",
  "image": "ipfs://REPLACE_WITH_IMAGE_CID/1.webp",
  "attributes": [
    {
      "trait_type": "Sahne",
      "value": "Yıldız Bahçesi"
    }
  ]
}
```

Görsel URL’si metadata JSON’ının içindedir; sözleşme metadata URL’sini döndürür. Metadata dizininin CID’si `bafy...` ise temel URI olarak `ipfs://bafy.../` verin. Sözleşme bu değerin sonuna `<tokenId>.json` eklediği için sondaki `/` önemlidir. Sabitlenmiş metadata’nın değişmemesi için içerik adresli depolama kullanın; dosyaların ve CID’lerin bir kopyasını da saklayın.

## 🛠️ Adım 3: Koleksiyon Sözleşmesini Yazın

`src/IremCollection.sol` dosyasını oluşturun. `ERC721` standart token davranışını sağlar; `Ownable` ise mint yetkisini başlangıç sahibi olarak belirlenen hesaba verir. OpenZeppelin Contracts 5.x’te kurucuya `Ownable` için başlangıç sahibi gönderilir. [Erişim kontrolü rehberi](https://docs.openzeppelin.com/contracts/5.x/access-control) sahipliği ve getirdiği güven varsayımlarını açıklar.

```solidity filename="IremCollection.sol"
// SPDX-License-Identifier: MIT
pragma solidity 0.8.31;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

contract IremCollection is ERC721, Ownable {
    using Strings for uint256;

    uint256 public constant MAX_SUPPLY = 100;
    uint256 public totalMinted;

    string private _metadataBaseURI;

    error InvalidMetadataBaseURI();
    error InvalidRecipient();
    error SupplyCapReached();

    event TokenMinted(address indexed recipient, uint256 indexed tokenId);

    constructor(string memory metadataBaseURI)
        ERC721("Irem Collection", "IREM")
        Ownable(msg.sender)
    {
        bytes memory uriBytes = bytes(metadataBaseURI);
        if (uriBytes.length == 0 || uriBytes[uriBytes.length - 1] != 0x2f) {
            revert InvalidMetadataBaseURI();
        }
        _metadataBaseURI = metadataBaseURI;
    }

    function safeMint(address recipient) external onlyOwner returns (uint256 tokenId) {
        if (recipient == address(0)) revert InvalidRecipient();
        if (totalMinted >= MAX_SUPPLY) revert SupplyCapReached();

        tokenId = totalMinted + 1;
        totalMinted = tokenId;
        _safeMint(recipient, tokenId);

        emit TokenMinted(recipient, tokenId);
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        return string.concat(_metadataBaseURI, tokenId.toString(), ".json");
    }
}
```

Temel URI bir dizini göstermeli ve `/` ile bitmelidir; örneğin `ipfs://bafy.../`. Kurucu boş URI’yi veya sonu `/` ile bitmeyen URI’yi reddeder. Böylece `tokenURI(1)`, `ipfs://bafy.../1.json` döndürür. Override, URI’yi döndürmeden önce token’ın var olduğunu doğrular. OpenZeppelin’in [ERC-721 API başvurusu](https://docs.openzeppelin.com/contracts/5.x/api/token/erc721), `tokenURI`, `_requireOwned` ve güvenli mint davranışını belgeler.

`totalMinted`, `_safeMint` alıcı sözleşmeyi çağırmadan önce artırılır. Sözleşme token’ı reddederse sayaç değişikliği dahil işlemin tamamı geri alınır. Bu örnekte burn fonksiyonu yoktur; dolayısıyla sayaç, çıkarılmış token kimliklerinin sayısını gösterir ve `MAX_SUPPLY` değerini aşamaz.

## 🧪 Adım 4: Mint, Metadata ve Hata Durumlarını Test Edin

`test/IremCollection.t.sol` dosyasını oluşturun. Her test yeni bir koleksiyonla başlar. Testler mint edilen token’ın sahibini ve metadata URL’sini kontrol eder; sahip olmayan veya geçersiz alıcıları reddeder, güvenli alıcı denetimini doğrular ve arz sınırını test eder.

```solidity filename="IremCollection.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity 0.8.31;

import {Test} from "forge-std/Test.sol";
import {IremCollection} from "../src/IremCollection.sol";

contract NonERC721Receiver {}

contract IremCollectionTest is Test {
    string private constant BASE_URI = "ipfs://bafyexamplemetadata/";
    address private recipient = makeAddr("recipient");

    IremCollection private collection;

    function setUp() public {
        collection = new IremCollection(BASE_URI);
    }

    function testOwnerMintsTokenWithMetadataURI() public {
        uint256 tokenId = collection.safeMint(recipient);

        assertEq(tokenId, 1);
        assertEq(collection.ownerOf(tokenId), recipient);
        assertEq(collection.tokenURI(tokenId), string.concat(BASE_URI, "1.json"));
        assertEq(collection.totalMinted(), 1);
    }

    function testNonOwnerCannotMint() public {
        vm.expectRevert();
        vm.prank(recipient);
        collection.safeMint(recipient);
    }

    function testMintRejectsZeroAddress() public {
        vm.expectRevert(IremCollection.InvalidRecipient.selector);
        collection.safeMint(address(0));
    }

    function testSafeMintRejectsContractWithoutReceiverHook() public {
        NonERC721Receiver receiver = new NonERC721Receiver();

        vm.expectRevert();
        collection.safeMint(address(receiver));

        assertEq(collection.totalMinted(), 0);
    }

    function testConstructorRejectsInvalidMetadataBaseURI() public {
        vm.expectRevert(IremCollection.InvalidMetadataBaseURI.selector);
        new IremCollection("");

        vm.expectRevert(IremCollection.InvalidMetadataBaseURI.selector);
        new IremCollection("ipfs://bafyexamplemetadata");
    }

    function testOwnerCannotExceedSupplyCap() public {
        for (uint256 i; i < collection.MAX_SUPPLY(); ++i) {
            collection.safeMint(recipient);
        }

        vm.expectRevert(IremCollection.SupplyCapReached.selector);
        collection.safeMint(recipient);
    }
}
```

Test sözleşmesi, `setUp` içinde koleksiyonu dağıttığı için sahibi olur. `vm.prank` bir çağrının gönderenini değiştirir; `vm.expectRevert` başarısız olması beklenen çağrıyı denetler. Alıcı olmayan sözleşme testi işlem bütünlüğünü de doğrular: güvenli mint geri alındığından `totalMinted` sıfır kalır. Cheatcode’lar ve test keşfi için Foundry’nin [test rehberine](https://getfoundry.sh/forge/tests) bakın.

## ▶️ Adım 5: Derleyin ve Testleri Çalıştırın

İki komutu da proje kök dizininde çalıştırın:

```bash
forge build
forge test --match-contract IremCollectionTest -vv
```

Derleme `Compiler run successful!` mesajını vermeli; test çıktısında altı başarılı test fonksiyonu ve sıfır hata görünmelidir. Kurucu testi hem boş URI’yi hem de sonu `/` ile bitmeyen URI’yi denetler. Başka bir test de sınırı doğrulamak için 100 token kimliğinin tamamını mint eder. Testler Foundry’nin yerel EVM’sinde çalışır; metadata yayınlamaz, cüzdana bağlanmaz ve koleksiyonu test ağına dağıtmaz.

---

## 🏁 Sonuç

Artık sahibi tarafından güvenli biçimde mint edilebilen, arzı sınırlı ve IPFS metadata adresleri öngörülebilir bir ERC-721 koleksiyonunuz ve temel izin/hata durumlarını denetleyen testleriniz var. Herkese açmadan önce tüm metadata dosyalarıyla görsel CID’lerini doğrulayın, tek sahipli yetki modelinin uygunluğunu değerlendirin ve bağımsız güvenlik incelemesi yaptırın. Herkese açık ağa dağıtım ayrı ve isteğe bağlı bir adımdır.
