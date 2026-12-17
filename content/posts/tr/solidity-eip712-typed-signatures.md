---
title: 'Solidity EIP-712 İmzaları: Typed Data ve Doğrulama'
publishedDate: '2026-09-21'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
summary: >-
  EIP-712 domain, OpenZeppelin ECDSA doğrulaması, son kullanma zamanı ve tekrarı
  engelleyen kullanıcı nonce değeriyle Solidity’de typed message doğrulayın.
thumbnail: /images/solidity-eip712-typed-signatures-thumbnail.webp
topics:
  - id: solidity
    name: Solidity
    color: purple
  - id: ethereum
    name: Ethereum
    color: red
---

Rastgele bir hash imzalatmak, kullanıcının neyi onayladığını anlamasını zorlaştırır ve imzanın yanlış bağlamda tekrar kullanılmasına yol açabilir. Bu eğitimde okunabilir bir EIP-712 mesajı tanımlayacak, Solidity'de doğrulayacak ve aynı yetkilendirmenin tekrarını önlemek için nonce tüketeceğiz.

## 🌟 EIP-712 Ne Sağlar?

EIP-712, yapılandırılmış veriyi uygulama, sürüm, ağ ve doğrulayan contract'ı tanımlayan bir domain ile hash'ler. Kullanıcı adlandırılmış alanları inceleyebilir; domain sayesinde tek contract ve ağ için oluşturulan imza başka yerde farklı bir digest üretir. OpenZeppelin'in <code>EIP712</code> contract'ı domain digest'ini oluşturur; struct'ın tam kodlamasını ise uygulama tanımlar. Ayrıntılar için [EIP-712 belirtimini](https://eips.ethereum.org/EIPS/eip-712) ve [OpenZeppelin kriptografi API'sini](https://docs.openzeppelin.com/contracts/5.x/api/utils/cryptography) inceleyin.

## 📋 Gereksinimler

- <code>forge</code> ile birlikte Foundry kurulumu.
- OpenZeppelin bağımlılığı için Node.js ve npm.
- Solidity türleri, mapping ve transaction'lar hakkında temel bilgi.
- Geliştirme cüzdanı veya yerel test hesabı. Bu eğitimde gerçek üretim anahtarı kullanmayın.

Örnek imzalanmış bir onay metnini doğrular. Tek başına para transfer etmez veya izin vermez.

## 🛠️ Adım 1: OpenZeppelin Contracts Kurun

Foundry projesi oluşturup OpenZeppelin Contracts kurun. Foundry'nin paketi <code>node_modules</code> içinden çözebilmesi için yapılandırma ekleyin.

```bash
forge init typed-message --no-git
cd typed-message
npm install @openzeppelin/contracts@5
```

<code>foundry.toml</code> dosyasındaki mevcut <code>[profile.default]</code> tablosuna bu değerleri ekleyin:

```toml filename="foundry.toml"
[profile.default]
src = "src"
out = "out"
libs = ["lib", "node_modules"]
remappings = ["@openzeppelin/contracts/=node_modules/@openzeppelin/contracts/"]
```

EIP-712 yardımcı contract'ı ile ECDSA kütüphanesi OpenZeppelin Contracts 5.x'ten import edilir. Derlemelerin aynı incelenmiş bağımlılığı kullanması için paket sürümünü proje lock dosyasında sabitleyin.

## 🛠️ Adım 2: Domain, Mesaj ve Tekrar Korumasını Tanımlayın

<code>src/TypedMessageVerifier.sol</code> dosyasını oluşturun. İmzalanan Message; imzalayanı, içeriği, nonce'u ve son kullanma zamanını içerir. EIP-712 kodlamasının gereği olarak dinamik metin, struct hash'ine eklenmeden önce hash edilir.

```solidity filename="TypedMessageVerifier.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

contract TypedMessageVerifier is EIP712 {
    bytes32 private constant MESSAGE_TYPEHASH =
        keccak256("Message(address signer,string contents,uint256 nonce,uint256 deadline)");

    mapping(address => uint256) public nonces;

    error InvalidSigner();
    error SignatureExpired();

    constructor() EIP712("Blog Message Verifier", "1") {}

    function verify(
        address signer,
        string calldata contents,
        uint256 deadline,
        bytes calldata signature
    ) external returns (bool) {
        if (signer == address(0)) revert InvalidSigner();
        if (block.timestamp > deadline) revert SignatureExpired();

        uint256 nonce = nonces[signer];
        bytes32 structHash = keccak256(
            abi.encode(
                MESSAGE_TYPEHASH,
                signer,
                keccak256(bytes(contents)),
                nonce,
                deadline
            )
        );
        bytes32 digest = _hashTypedDataV4(structHash);
        address recoveredSigner = ECDSA.recover(digest, signature);

        if (recoveredSigner != signer) revert InvalidSigner();

        nonces[signer] = nonce + 1;
        return true;
    }
}
```

İşlev bilerek bir relayer tarafından çağrılabilir: <code>msg.sender</code> imzalayan kişi olarak kabul edilmez. İmzalayan typed-data imzasından bulunur ve başarılı transaction o kişinin güncel nonce'unu tüketir. <code>eth_call</code> gibi simüle edilmiş bir okuma nonce değişikliğini kalıcı hale getirmez. İmza geçersiz, süresi geçmiş veya daha önce kullanılmışsa çağrı revert olur ve nonce ilerlemez. Bu ECDSA örneği ERC-1271 contract cüzdan imzalarını doğrulamaz; bu cüzdanlar desteklenecekse uygun bir contract-imza doğrulayıcısı kullanıp test edin.

## 🛠️ Adım 3: Eşleşen Typed Data'yı Hazırlayın

Cüzdan, Solidity tür dizesi ve domain ile tamamen eşleşen alanları imzalamalıdır. Sepolia dağıtımı için veri şekli şöyledir:

```json filename="typed-data.json"
{
  "domain": {
    "name": "Blog Message Verifier",
    "version": "1",
    "chainId": 11155111,
    "verifyingContract": "0xYourDeployedContractAddress"
  },
  "primaryType": "Message",
  "types": {
    "EIP712Domain": [
      { "name": "name", "type": "string" },
      { "name": "version", "type": "string" },
      { "name": "chainId", "type": "uint256" },
      { "name": "verifyingContract", "type": "address" }
    ],
    "Message": [
      { "name": "signer", "type": "address" },
      { "name": "contents", "type": "string" },
      { "name": "nonce", "type": "uint256" },
      { "name": "deadline", "type": "uint256" }
    ]
  },
  "message": {
    "signer": "0xSigningAccountAddress",
    "contents": "Approve invoice 42",
    "nonce": "0",
    "deadline": "1800003600"
  }
}
```

Contract ve imzalayan yer tutucularını checksum'lı adreslerle değiştirin. <code>nonces(signer)</code> çağrısıyla güncel nonce'u okuyup ileri bir son kullanma zamanı belirleyin. Domain adı ve sürümü constructor ile eşleşmelidir; ağ kimliği ve doğrulayan contract, imzanın kontrol edileceği dağıtımla aynı olmalıdır. Cüzdan API'leri değişebilir ama domain, birincil tür, alan sırası ve değerler aynı EIP-712 digest'ini üretmelidir.

## 🧪 Adım 4: Yerelde İmzalayıp Doğrulayın

Foundry testi gerçek bir anahtar açığa çıkarmadan aynı digest'i imzalayabilir. Aşağıdaki kodu <code>test/TypedMessageVerifier.t.sol</code> konumuna kaydedin. Test, contract için domain separator'ı hesaplar, yalnızca test amaçlı özel anahtarla imza üretir ve nonce değiştikten sonra aynı imzanın tekrarının başarısız olduğunu doğrular.

```solidity filename="TypedMessageVerifier.t.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {TypedMessageVerifier} from "../src/TypedMessageVerifier.sol";

contract TypedMessageVerifierTest is Test {
    uint256 private constant SIGNER_KEY = 0xA11CE;
    bytes32 private constant MESSAGE_TYPEHASH =
        keccak256("Message(address signer,string contents,uint256 nonce,uint256 deadline)");
    bytes32 private constant DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");

    TypedMessageVerifier private verifier;

    function setUp() public {
        verifier = new TypedMessageVerifier();
    }

    function testSignatureIsAcceptedOnce() public {
        vm.warp(1_800_000_000);
        address signer = vm.addr(SIGNER_KEY);
        string memory contents = "Approve invoice 42";
        uint256 deadline = block.timestamp + 3_600;

        bytes32 structHash = keccak256(
            abi.encode(
                MESSAGE_TYPEHASH,
                signer,
                keccak256(bytes(contents)),
                uint256(0),
                deadline
            )
        );
        bytes32 domainSeparator = keccak256(
            abi.encode(
                DOMAIN_TYPEHASH,
                keccak256(bytes("Blog Message Verifier")),
                keccak256(bytes("1")),
                block.chainid,
                address(verifier)
            )
        );
        bytes32 digest = keccak256(
            abi.encodePacked(hex"1901", domainSeparator, structHash)
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(SIGNER_KEY, digest);
        bytes memory signature = abi.encodePacked(r, s, v);

        assertTrue(verifier.verify(signer, contents, deadline, signature));
        assertEq(verifier.nonces(signer), 1);

        vm.expectRevert(TypedMessageVerifier.InvalidSigner.selector);
        verifier.verify(signer, contents, deadline, signature);
    }

    function testRejectsExpiredSignature() public {
        vm.warp(1_800_000_000);
        uint256 deadline = block.timestamp;
        vm.warp(deadline + 1);

        vm.expectRevert(TypedMessageVerifier.SignatureExpired.selector);
        verifier.verify(address(1), "Approve invoice 42", deadline, hex"");
    }
}
```

Test paketini çalıştırın:

```bash
forge test
```

İki test de geçmelidir. İlk test imzanın bir kez kabul edildiğini ve nonce'un <code>1</code> olduğunu doğrular; tekrarında çağrı revert olur. İkinci test, imza kurtarılmadan önce süresi geçmiş mesajın reddedildiğini gösterir. Test anahtarı tahmin edilebilir ve herkese açık test verisidir; varlık tutmak için asla kullanmayın.

## 🛠️ Adım 5: İmzayı Gerçek Eyleme Bağlayın

:::warning
Örnek imza sahibini doğrular ve nonce tüketir; bir faturayı onaylamaz. Geçerli imzayı ele geçiren herhangi biri herkese açık doğrulayıcıyı önce çağırıp nonce'u tüketebilir; böylece aynı imzaya dayanan ayrı bir sonraki eylem engellenebilir. Bu deseni gerçek bir eylemde kullanmadan önce varlık, tutar, alıcı ve gerekiyorsa relayer kısıtı gibi yetkiyi etkileyen tüm alanları typed struct'a ekleyin. Doğrulamayı ve nonce tüketimini yetkili eylemin iç parçası yapın ve durum değişikliğini aynı transaction içinde atomik olarak gerçekleştirin.
:::

İmza baytlarını benzersiz istek kimliği olarak kullanmayın. Tekrarı nonce önler, son kullanma zamanı yetkinin ne kadar geçerli olacağını sınırlar, EIP-712 domain'i ise contract ve ağı ayırır. Yanlış imzalayan, değiştirilmiş alan, süresi dolmuş imza, nonce tekrarı ve gerçek eylem için test ekleyin.

---

## 🏁 Sonuç

Bu contract typed message tanımlar, OpenZeppelin ile domain'e bağlı digest üretir, imzalayan adresini doğrular ve yalnızca doğrulama başarılı olduğunda kullanıcı nonce'unu artırır. Üretim öncesinde tüm eylem alanlarını imzaya bağlayın, tekrar ve domain uyuşmazlığı senaryolarını sınayın, kriptografi bağımlılığını sabitleyip inceleyin ve bağımsız güvenlik incelemesi alın.
