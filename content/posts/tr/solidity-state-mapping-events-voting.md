---
title: 'Sözleşme Durumu, Mapping ve Event’ler: Zincir Üzerinde Oylama Uygulaması'
publishedDate: '2026-11-30'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'Kalıcı durumu, adres anahtarlı mapping yapısını, event’leri, özel hataları ve adres başına tek oy kuralını öğrenmek için küçük bir Solidity oylama sözleşmesi oluşturup test edin.'
thumbnail: '/images/solidity-state-mapping-events-voting-thumbnail.webp'
readingTime: '8 dk okuma'
topics:
  - id: 'solidity'
    name: 'Solidity'
    color: 'purple'
  - id: 'ethereum'
    name: 'Ethereum'
    color: 'red'
---

Bir mapping ve sayaç basit bir oylama kuralı uygulayabilir; ancak ayrıntılar önemlidir: sözleşme durumu işlemler arasında kalıcıdır, çağrıyı yapan hesap adresiyle belirlenir ve emit edilen event’ler sözleşmenin okuyabildiği storage değerleri değil log’lardır. Bu eğitimde küçük bir oylama uygulaması oluşturup Remix’te gerçek cüzdan veya para kullanmadan davranışını sınayacaksınız.

## 🌟 Genel Bakış

Deploy sırasında sabitlenen aday listesine sahip bir sözleşme dağıtacak, her seçmenin oy kullanıp kullanmadığını mapping’de tutacak, seçilen adayın oy sayısını artıracak ve zincir dışı uygulamaların takip edebileceği bir event emit edeceksiniz. Ardından geçerli oyları, yinelenen denemeleri ve geçersiz aday kimliklerini Remix VM’de test edeceksiniz. Bu örnek Solidity mekaniklerini öğretir; güvenli veya adil bir genel yönetişim sistemi değildir.

Solidity state değişkenleri sözleşme storage’ında kalıcıdır. Mapping bir anahtarı değerle eşleştirir; bu nedenle `mapping(address => bool)`, bir adresin oy verip vermediğini kaydetmek için uygundur. `public` belirteci bu mapping için otomatik bir okuma fonksiyonu da üretir. Event’ler ise istemcilerin ve indexer’ların işlemleri takip etmesi için ayrı ve verimli bir yol sağlar. Solidity’nin resmi belgelerinde [mapping türlerini](https://docs.soliditylang.org/en/latest/types.html#mapping-types), [event’leri](https://docs.soliditylang.org/en/latest/contracts.html#events) ve [özel hataları](https://docs.soliditylang.org/en/latest/contracts.html#custom-errors) inceleyebilirsiniz.

## 📋 Gereksinimler

- Bir tarayıcı ve [Remix IDE](https://remix.ethereum.org/) erişimi.
- Fonksiyonlar, diziler ve Ethereum adresleri hakkında temel bilgi.
- Cüzdan, test token’ı veya ücretli ağa gerek yok; yerel simülasyon olan Remix VM’yi kullanın.

## 🛠️ Adım 1: Oylama Sözleşmesini Yazın

Remix’te `Voting.sol` dosyası oluşturup aşağıdaki sözleşmenin tamamını yapıştırın. Sözleşme deploy edilirken aday adlarını alır, boş listeyi veya boş adları reddeder ve dağıtılmış bu örneğin yaşam süresi boyunca her adrese bir oy hakkı verir.

```solidity filename="Voting.sol"
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract Voting {
    error EmptyCandidateList();
    error EmptyCandidateName(uint256 candidateId);
    error InvalidCandidate(uint256 candidateId);
    error AlreadyVoted(address voter);

    struct Candidate {
        string name;
        uint256 voteCount;
    }

    Candidate[] private candidates;
    mapping(address => bool) public hasVoted;

    event VoteCast(address indexed voter, uint256 indexed candidateId);

    constructor(string[] memory candidateNames) {
        if (candidateNames.length == 0) revert EmptyCandidateList();

        for (uint256 i = 0; i < candidateNames.length; i++) {
            if (bytes(candidateNames[i]).length == 0) {
                revert EmptyCandidateName(i);
            }
            candidates.push(Candidate({name: candidateNames[i], voteCount: 0}));
        }
    }

    function candidateCount() external view returns (uint256) {
        return candidates.length;
    }

    function candidate(uint256 candidateId)
        external
        view
        returns (string memory name, uint256 voteCount)
    {
        if (candidateId >= candidates.length) revert InvalidCandidate(candidateId);
        Candidate storage selected = candidates[candidateId];
        return (selected.name, selected.voteCount);
    }

    function vote(uint256 candidateId) external {
        if (hasVoted[msg.sender]) revert AlreadyVoted(msg.sender);
        if (candidateId >= candidates.length) revert InvalidCandidate(candidateId);

        hasVoted[msg.sender] = true;
        candidates[candidateId].voteCount += 1;
        emit VoteCast(msg.sender, candidateId);
    }
}
```

Constructor, dağıtım sırasında verilen her adı `candidates` storage dizisine kopyalar. Kurucu çalışırken parametre memory’dedir; okuma fonksiyonundaki `Candidate storage selected` ise ikinci bir storage kopyası oluşturmadan mevcut kayıt öğesine referans verir. Mapping anahtarlarının listesini tutmadığından sözleşme bilinen bir adresi kontrol edebilir, fakat yalnızca `hasVoted` üzerinden bütün seçmenleri listeleyemez.

## 🛠️ Adım 2: Remix VM’de Derleyip Dağıtın

Solidity Compiler panelini açın, `^0.8.20` ile uyumlu bir derleyici sürümü seçin ve `Voting.sol` dosyasını derleyin. Ardından Deploy & Run Transactions panelini açın, ortam olarak `Remix VM` seçin ve `Voting` sözleşmesini şu kurucu argümanıyla dağıtın:

```text
["Alice", "Bob"]
```

Sözleşme başarıyla dağıtılmalıdır. Dağıtılmış örneği genişletip `candidateCount` çağrısını yapın; sonuç `2` olmalıdır. `candidate(0)` ve `candidate(1)` çağrıları sırasıyla `Alice, 0` ve `Bob, 0` döndürmelidir. Remix’in simüle edilmiş ortamı ve sözleşmeyle etkileşim için [Deploy & Run belgelerine](https://remix-ide.readthedocs.io/en/latest/run.html) bakabilirsiniz.

## 🧪 Adım 3: Oy Kullanın ve Sonucu Doğrulayın

İlk Remix VM hesabı seçiliyken `vote` alanına `0` girip işlemi gönderin. Çağrı kalıcı durumu değiştirdiği için Remix bunu salt okunur bir çağrı olarak değil, işlem olarak gönderir. İşlem başarılı olduktan sonra yeniden `candidate(0)` sorgulayın: oy sayısı `1` olmalıdır. Seçili hesap adresini `hasVoted` fonksiyonuna verin; sonuç `true` olmalıdır.

İşlem ayrıntılarında emit edilen `VoteCast` log’unu inceleyin. Indexlenmiş alanları seçmen ve aday kimliğine göre filtrelemeyi sağlar. Event daha sonra sözleşmenin sorgulayabildiği bir değer değildir: sözleşmeler storage’ı okur, zincir dışı uygulamalar ise log’ları inceleyebilir. Solidity’nin [event belgeleri](https://docs.soliditylang.org/en/latest/contracts.html#events) bu ayrımı açıklar.

## 🧪 Adım 4: Yinelenen ve Geçersiz Oyları Sınayın

Aynı hesaptan tekrar `vote(0)` gönderin. Remix `AlreadyVoted` hatasıyla işlemi geri çevirmeli ve oy sayısı `1` olarak kalmalıdır. Kontrol, çağrıyı yapan adres olan `msg.sender` değerini mapping anahtarı olarak kullanır. Böylece bu sözleşme örneğinde aynı adresin ikinci kez oy vermesi engellenir.

İlk geçerli oydan önce, yeni bir dağıtımda veya henüz oy kullanmamış Remix hesabıyla `vote(2)` deneyin. Yalnızca iki aday olduğundan geçerli kimlikler `0` ve `1`’dir; işlem `InvalidCandidate(2)` hatasıyla geri dönmelidir. Geri çevrilen çağrının denenen state yazımları kalıcı olmaz; `hasVoted` false kalır ve oy sayısı artmaz. Gerçek ağda, durumu geri alınan başarısız bir işlem yine de gas tüketebilir.

Başka bir Remix VM hesabı seçip aday `1` için oy kullanın. Bu adresin işlemi başarılı olmalı ve `candidate(1)` sonucu `1` oy göstermelidir. Bu test adres bazında takibi doğrular; kişi başına tek oy garantisini değil. Aynı kişi birden fazla adres kullanabilir.

## 🛠️ Adım 5: State Yazımlarını, Gas’i ve Demo Sınırlarını Anlayın

Her başarılı oy iki storage değerini günceller: çağıranın `hasVoted` kaydı ve adaylardan birinin `voteCount` değeri. Ayrıca `VoteCast` için bir log yazar. Durum değiştiren bu işlemler gerçek EVM işlemlerinde gas harcar; salt okunur `view` çağrıları sözleşme durumunu değiştirmez. Kesin maliyet derleyici çıktısına, ağ kurallarına ve storage alanlarının ilk kez mi oluşturulduğuna yoksa güncellendiğine mi bağlıdır. Bu nedenle Remix VM’de görünen maliyeti üretim tahmini saymayın. Ethereum’un [işlem belgeleri](https://ethereum.org/developers/docs/transactions/) gas ve state değişikliklerini açıklar.

Bu sözleşmede seçim tarihleri, uygunluk kontrolleri, seçmen kimlik doğrulaması, gizlilik, vekâleten oy veya bir kişinin çok sayıda adres oluşturmasına karşı koruma yoktur. Oylar ve seçmen adresleri zincirde herkese açıktır. Aday adları dağıtımda sabitlenir; yönetici veya sıfırlama fonksiyonu bulunmaz. Bunlar örneği küçük tutar, yönetişime hazır hâle getirmez. Değer tutan veya önemli kararlar veren sözleşmeler tasarlamadan önce Solidity’nin [güvenlik değerlendirmelerini](https://docs.soliditylang.org/en/latest/security-considerations.html) okuyun.

---

## 🏁 Sonuç

Oylama uygulaması kalıcı durumu, `msg.sender` anahtarlı mapping’i, sınır kontrollerini, özel hataları ve zincir dışı araçların indeksleyebileceği bir event’i bir araya getirir. Remix VM temel davranışları yerelde doğrulamayı sağlar; ancak adres başına kural, her adresin farklı bir insana ait olduğunu kanıtlamaz. Bu yaklaşımı gerçek bir seçimde kullanmadan önce kimlik, gizlilik, katılım koşulları, zamanlama ve bağımsız güvenlik incelemesi gereksinimlerini belirleyin.
