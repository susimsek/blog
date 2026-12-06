---
title: 'Spring Boot’ta Transaction Yönetimi: @Transactional Ne Zaman ve Nasıl Kullanılır?'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Spring transaction sınırını iş operasyonunun çevresinde tanımlayın, rollback ve read-only davranışını anlayın, iki repository kullanan para transferini test edin.'
thumbnail: '/images/spring-boot-transactional-management-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'database'
    name: 'Veritabanı'
    color: 'cyan'
---

Bir iş işlemi birden fazla veritabanı satırını değiştirdiğinde kısmi başarı veriyi tutarsız bırakabilir. Spring’in `@Transactional` anotasyonu, repository çağrılarının aynı transaction’a katılabileceği bir sınır tanımlar. Bu öğreticide basit bir hesap transferi oluşturup anotasyonun neleri garanti edip etmediğini açıklayacağız.

## 🌟 Transaction’ı İş Operasyonunun Çevresine Koyun

Bir repository metodu genellikle tek bir kalıcılık işlemini yürütür. Birkaç okuma ve yazmanın birlikte başarılı ya da başarısız olması gerekiyorsa daha uygun sınır servis metodudur. Servis transaction’ı içindeki Spring Data JPA repository çağrıları bu dış iş birimine katılır.

Transaction manager veritabanı commit ve rollback işlemlerini koordine eder; uzak HTTP çağrılarını, e-posta gönderimini veya mesaj yayınlamayı aynı veritabanı transaction’ına dahil etmez. Bu etkilerin veritabanı değişikliğiyle tutarlı kalması gerekiyorsa outbox gibi ayrı bir güvenilirlik yaklaşımı gerekir.

## 📋 Gereksinimler

- Spring Data JPA ve yapılandırılmış ilişkisel veritabanı kullanan bir Spring Boot uygulaması.
- Temel Java, dependency injection ve repository bilgisi.
- Uygulamanın migration veya şema kurulumu tarafından yönetilen bir `accounts` tablosu.

## 🛠️ Adım 1: Hesap Durumunu Modelleyin

Entity, temel değişmezleri koruyan metotlar üzerinden bakiye değiştirir. `@Version`, eşzamanlı güncellemelerin sessizce birbirini ezmesini önleyen iyimser kilitleme ekler; çakışmanın nasıl ele alınacağına yine çağıran karar vermelidir.

```java filename="Account.java"
package com.example.accounts;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import java.math.BigDecimal;

@Entity
@Table(name = "accounts")
public class Account {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, precision = 19, scale = 2)
    private BigDecimal balance;

    @Version
    private long version;

    protected Account() {}

    public Account(BigDecimal openingBalance) {
        if (openingBalance == null || openingBalance.signum() < 0) {
            throw new IllegalArgumentException("opening balance must be non-negative");
        }
        this.balance = openingBalance;
    }

    public void debit(BigDecimal amount) {
        requirePositive(amount);
        if (balance.compareTo(amount) < 0) {
            throw new IllegalArgumentException("insufficient funds");
        }
        balance = balance.subtract(amount);
    }

    public void credit(BigDecimal amount) {
        requirePositive(amount);
        balance = balance.add(amount);
    }

    private static void requirePositive(BigDecimal amount) {
        if (amount == null || amount.signum() <= 0) {
            throw new IllegalArgumentException("amount must be positive");
        }
    }

    public Long getId() {
        return id;
    }

    public BigDecimal getBalance() {
        return balance;
    }
}
```

Veritabanı da kritik değişmezleri korumalıdır. Finansal bakiye için alana uygun şema kısıtları ekleyin; kayan nokta türüne güvenmek yerine para birimi ve yuvarlama kurallarını açıkça belirleyin.

## 🛠️ Adım 2: Serviste Transfer Transaction’ı Tanımlayın

Servis iki yönetilen entity’yi yükler, isteği doğrular ve ikisini tek bir public metot içinde değiştirir. Transaction başladıktan sonra JPA bu nesneleri izler; dirty checking nedeniyle her değişen entity için ayrıca `save` çağırmak gerekmez.

```java filename="AccountRepository.java"
package com.example.accounts;

import org.springframework.data.jpa.repository.JpaRepository;

public interface AccountRepository extends JpaRepository<Account, Long> {}
```

```java filename="TransferService.java"
package com.example.accounts;

import java.math.BigDecimal;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class TransferService {
    private final AccountRepository accounts;

    public TransferService(AccountRepository accounts) {
        this.accounts = accounts;
    }

    @Transactional
    public void transfer(Long fromId, Long toId, BigDecimal amount) {
        if (fromId == null || toId == null || fromId.equals(toId)) {
            throw new IllegalArgumentException("two different account IDs are required");
        }

        Account source = accounts.findById(fromId)
                .orElseThrow(() -> new IllegalArgumentException("source account not found"));
        Account destination = accounts.findById(toId)
                .orElseThrow(() -> new IllegalArgumentException("destination account not found"));

        source.debit(amount);
        destination.credit(amount);
    }
}
```

Hedef hesabın bulunamaması veya sonraki bir veritabanı yazımının başarısız olması durumunda transaction kaynak hesaptaki değişikliği geri alabilir. Başarılı çağrı, kaynak bakiyeyi azaltmalı ve hedef bakiyeyi aynı tutarda artırmalıdır.

## 🛠️ Adım 3: Rollback ve Okuma Davranışını Bilinçli Seçin

Varsayılan olarak Spring, transactional metottan dışarı çıkan unchecked exception veya `Error` durumunda transaction’ı rollback için işaretler. Checked exception’lar varsayılan olarak rollback başlatmaz; başarısız iş birimini ifade ediyorsa açıkça belirtin.

```java filename="ImportService.java"
@Transactional(rollbackFor = IOException.class)
public void importAccounts(InputStream input) throws IOException {
    // Batch verisini ayrıştırıp kaydedin. IOException transaction'ı geri almalı.
}

@Transactional(readOnly = true)
public BigDecimal balance(Long accountId) {
    return accounts.findById(accountId)
            .orElseThrow(() -> new IllegalArgumentException("account not found"))
            .getBalance();
}
```

Bu bölüm gerekli import ve bağımlılıklara sahip, Spring tarafından yönetilen bir servis içine aittir. `readOnly = true`, kalıcılık katmanına iletilen bir ipucudur; yetkilendirme kontrolü veya yazmanın imkânsız olduğuna dair garanti değildir. Transaction rollback olmalıysa exception’ı yakalayıp normal şekilde dönmeyin; transaction interceptor’ının hatayı görmesi gerekir.

Varsayılan proxy tabanlı modda aynı nesnenin bir metodundan diğerine yapılan çağrı Spring proxy’sinden geçmez. Sınırı başka bir bean’in çağırdığı public servis metoduna koyun veya farklı bir sınır gerekiyorsa programatik transaction yaklaşımını bilinçli olarak seçin.

Varsayılan `REQUIRED` propagation mevcut transaction’a katılır, yoksa yenisini başlatır. Isolation ve timeout davranışı transaction manager ile veritabanı yapılandırmasına bağlıdır; bunları yalnızca ölçülmüş bir tutarlılık veya gecikme gereksinimi için ayarlayın.

## 🧪 Adım 4: Atomik Sonucu Doğrulayın

Aynı veritabanı motorunu veya uyumlu bir test veritabanını kullanan entegrasyon testi yazın. İki hesap oluşturun, servisi çağırın ve iki bakiyeyi de doğrulayın. Bir yazımdan sonra unchecked exception fırlatan hata durumunu da ekleyip transaction bittikten sonra iki bakiyenin değişmediğini kontrol edin.

Eşzamanlı transferlerde `@Version`, güncel olmayan bir güncellemeyi iyimser kilitleme hatasıyla reddedebilir. Bu hatayı uygulama sınırında retry veya conflict politikasına bağlayın; dış etkileri olabilecek işlemi gelişigüzel tekrar etmeyin.

`30.00` transferinin beklenen başarılı sonucu, `100.00` ve `20.00` bakiyelerinin `70.00` ve `50.00` olmasıdır. Başarısızlıkta saklanan iki bakiye de transaction öncesindeki değerinde kalmalıdır.

---

## 🏁 Sonuç

`@Transactional`, her metoda eklenen bir süs değil, tutarlı bir veritabanı iş birimini yöneten servis operasyonunun sınırıdır. Üretime geçmeden önce veritabanı kısıtları ekleyin, rollback ve eşzamanlı güncelleme durumlarını gerçek bir veritabanı motorunda çalıştırın ve dış olayların commit sonrasında güvenilir biçimde gönderilmesi için outbox kullanın.
