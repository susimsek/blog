---
title: 'Spring Boot Transactions: When to Use @Transactional'
publishedDate: '2026-10-07'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Place Spring transaction boundaries around business operations, understand rollback and read-only behavior, and test a transfer across two repositories.'
thumbnail: '/images/spring-boot-transactional-management-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'database'
    name: 'Database'
    color: 'cyan'
---

When one business action changes more than one database row, partial success can leave data inconsistent. Spring's `@Transactional` defines a boundary around that unit of work so repository calls can participate in the same transaction. This tutorial builds a small account transfer and explains what the annotation does and does not guarantee.

## 🌟 Put the Transaction Around the Business Operation

A repository method usually handles one persistence operation. A service method is the better boundary when several reads and writes must succeed or fail together. Spring Data JPA repository calls made inside the service transaction participate in that outer unit of work.

:::warning
The transaction manager coordinates database commit and rollback; it does not make remote HTTP calls, email delivery, or message publication part of the same database transaction. Those effects need their own reliability pattern, such as an outbox, when they must stay consistent with a database change.
:::

## 📋 Prerequisites

- A Spring Boot application with Spring Data JPA and a configured relational database.
- Basic Java, dependency injection, and repository knowledge.
- An `accounts` table managed by the application's migration or schema setup.

## 🛠️ Step 1: Model the Account State

The entity keeps balance changes behind methods that enforce the basic invariant. `@Version` adds optimistic locking so concurrent updates do not silently overwrite one another; callers must still decide how to handle a conflict.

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

The database should also protect critical invariants. For a financial balance, add schema constraints appropriate to the domain and keep currency and rounding rules explicit rather than relying on a floating-point type.

## 🛠️ Step 2: Define a Transfer Transaction in the Service

The service loads both managed entities, checks the request, and changes them inside one public method. JPA tracks these loaded objects; after the transaction begins, calling `save` for each changed entity is not required for dirty checking.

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

The destination lookup happens before either balance changes. A later unchecked failure or database write failure causes the transaction to roll back; a successful call decreases the source balance and increases the destination balance by the same amount.

## 🛠️ Step 3: Choose Rollback and Read Semantics Deliberately

By default, Spring marks a transaction for rollback when an unchecked exception or `Error` escapes the transactional method. Checked exceptions do not trigger rollback by default; name them explicitly when they represent a failed unit of work.

```java filename="ImportService.java"
@Transactional(rollbackFor = IOException.class)
public void importAccounts(InputStream input) throws IOException {
    // Parse and persist the batch. An IOException must roll back the transaction.
}

@Transactional(readOnly = true)
public BigDecimal balance(Long accountId) {
    return accounts.findById(accountId)
            .orElseThrow(() -> new IllegalArgumentException("account not found"))
            .getBalance();
}
```

This excerpt belongs in a Spring-managed service with the required imports and dependencies. `readOnly = true` is a transaction hint for the persistence stack, not an authorization check or a guarantee that writes are impossible. Avoid catching an exception and returning normally when the transaction should roll back; the transaction interceptor must observe the failure.

In the default proxy-based mode, a method call from one method to another on the same object does not pass through the Spring proxy. Put the boundary on a public service method called by another bean, or use a deliberate programmatic transaction approach for a different boundary.

The default `REQUIRED` propagation joins an existing transaction or starts one when there is none. Isolation and timeout behavior depend on the transaction manager and database configuration, so set them only to meet a measured consistency or latency requirement.

## 🧪 Step 4: Verify the Atomic Outcome

Use an integration test with the same database engine or a compatible test database. Seed two accounts, call the service, then assert both balances. Add a failure case that raises an unchecked exception after a write and verify that neither balance changed after the transaction ends.

For concurrent transfers, `@Version` can reject a stale update with an optimistic-locking failure. Map that failure to a retry or conflict policy at the application boundary; do not blindly retry an operation that may have external side effects.

The expected successful result for a transfer of `30.00` from balances `100.00` and `20.00` is `70.00` and `50.00`. A failure must leave both stored balances at their pre-transaction values.

---

## 🏁 Conclusion

`@Transactional` is most useful on a service operation that owns a coherent database unit of work, not as decoration on every method. Before production, add database constraints, exercise rollback and concurrent-update cases against a real database engine, and use an outbox when external events must follow committed changes reliably.
