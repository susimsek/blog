---
title: 'Go Database Access: database/sql, Transactions, and Safe Queries'
publishedDate: '2026-11-24'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Build a practical Go data-access layer with a managed database/sql pool, parameterized queries, context deadlines, and transactions that keep related writes consistent.'
thumbnail: '/images/go-database-sql-transactions-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'database'
    name: 'Database'
    color: 'cyan'
  - id: 'security'
    name: 'Security'
    color: 'yellow'
---

Database code has to do more than send SQL: it must release connections, respond to canceled requests, and keep multi-step writes from leaving partial state. This tutorial builds that path with Go's standard `database/sql` package, using a small product-order workflow as a running example. The package is driver-neutral, so the driver and SQL placeholder style remain explicit choices for your application.

## 🌟 What You’ll Build

You will initialize one reusable connection pool, read records with bound values, and create an order while decrementing inventory in a transaction. The examples use context-aware methods throughout so request cancellation and deadlines can reach database operations. Go’s [database documentation](https://go.dev/doc/database) describes `database/sql` as a common interface over relational drivers, a managed pool, query and change methods, and transactions.

## 📋 Prerequisites

You need a Go module, access to a relational database, and a driver for that database. Add the driver dependency and register it in your application (commonly with a blank import); `database/sql` itself does not speak a database wire protocol. The SQL below uses `?` placeholders for illustration. PostgreSQL drivers commonly use `$1`, `$2`, and so on, so adapt each statement to the driver rather than assuming placeholder syntax is portable.

The examples assume `products(id, name, price_cents, stock)` and `orders(product_id, quantity)` tables. Keep schema creation and migrations in your normal migration workflow.

## 🛠️ Step 1: Open and Configure the Database Pool

An `*sql.DB` is a concurrency-safe handle to a managed pool, not a single connection. Create it once during application startup, share it across handlers and services, and close it when the process shuts down; opening one handle per request defeats pooling.

`sql.Open` validates the driver name and prepares a handle, but it may not establish a network connection. `PingContext` checks connectivity with a bounded startup context. Pool limits below are examples, not universal sizing values: tune them against database capacity, the number of application instances, and measured workload.

```go filename="database.go"
package store

import (
	"context"
	"database/sql"
	"fmt"
	"time"
)

func OpenDB(ctx context.Context, driverName, dsn string) (*sql.DB, error) {
	db, err := sql.Open(driverName, dsn)
	if err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}

	db.SetMaxOpenConns(20)
	db.SetMaxIdleConns(8)
	db.SetConnMaxIdleTime(5 * time.Minute)
	db.SetConnMaxLifetime(30 * time.Minute)

	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := db.PingContext(pingCtx); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("ping database: %w", err)
	}
	return db, nil
}
```

Load the DSN from deployment configuration or a secret manager, and never log it if it may contain credentials. At shutdown, call `db.Close()` once; do not close the shared handle at the end of each request. A pool limit also creates backpressure: when all connections are occupied, new work waits, so leaked rows or long transactions can stall unrelated requests.

## 🛠️ Step 2: Read with Bound Parameters and Context

Use `QueryRowContext` when a query is expected to return one record. Pass values as arguments instead of concatenating them into SQL; this keeps user-controlled values separate from statement text. A placeholder can represent a value, not a table name or sort direction, so dynamic identifiers must come from a strict allowlist.

```go filename="products.go"
package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
)

type Product struct {
	ID         int64
	Name       string
	PriceCents int64
}

func ProductByID(ctx context.Context, db *sql.DB, id int64) (Product, error) {
	var product Product
	err := db.QueryRowContext(ctx,
		`SELECT id, name, price_cents FROM products WHERE id = ?`, id,
	).Scan(&product.ID, &product.Name, &product.PriceCents)
	if errors.Is(err, sql.ErrNoRows) {
		return Product{}, fmt.Errorf("product %d: %w", id, sql.ErrNoRows)
	}
	if err != nil {
		return Product{}, fmt.Errorf("query product %d: %w", id, err)
	}
	return product, nil
}
```

For a list, close `Rows` and check its terminal error after iteration. A successful `QueryContext` call does not guarantee that every row can be read successfully.

```go
func ProductsInStock(ctx context.Context, db *sql.DB) ([]Product, error) {
	rows, err := db.QueryContext(ctx,
		`SELECT id, name, price_cents FROM products WHERE stock > ? ORDER BY id`, 0,
	)
	if err != nil {
		return nil, fmt.Errorf("query products: %w", err)
	}
	defer rows.Close()

	var products []Product
	for rows.Next() {
		var product Product
		if err := rows.Scan(&product.ID, &product.Name, &product.PriceCents); err != nil {
			return nil, fmt.Errorf("scan product: %w", err)
		}
		products = append(products, product)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate products: %w", err)
	}
	return products, nil
}
```

Match selected columns to `Scan` destinations in the same order. If a column can be `NULL`, scan it into a nullable type such as `sql.NullString` or a suitable pointer, rather than assuming the database always returns a value.

## 🛠️ Step 3: Keep Related Writes in One Transaction

Creating an order and reducing stock are one logical change: either both should persist or neither should. A transaction gives those statements one commit-or-rollback boundary, as the [Go database guide](https://go.dev/doc/database) describes. A conditional update checks availability in the database as it changes the row, avoiding a separate read-then-write check that competing requests could invalidate. The exact concurrency guarantees still depend on the database engine and its transaction behavior.

```go filename="orders.go"
package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
)

var (
	ErrInvalidOrder     = errors.New("invalid order")
	ErrProductUnavailable = errors.New("product unavailable or stock insufficient")
)

func CreateOrder(ctx context.Context, db *sql.DB, productID int64, quantity int) error {
	if productID <= 0 || quantity <= 0 {
		return ErrInvalidOrder
	}

	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin order transaction: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	result, err := tx.ExecContext(ctx,
		`UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?`,
		quantity, productID, quantity,
	)
	if err != nil {
		return fmt.Errorf("reserve product stock: %w", err)
	}

	updated, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("check stock update: %w", err)
	}
	if updated == 0 {
		return ErrProductUnavailable
	}
	if updated != 1 {
		return fmt.Errorf("reserve product stock: expected one row, updated %d", updated)
	}

	if _, err := tx.ExecContext(ctx,
		`INSERT INTO orders (product_id, quantity) VALUES (?, ?)`, productID, quantity,
	); err != nil {
		return fmt.Errorf("insert order: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit order transaction: %w", err)
	}
	return nil
}
```

The deferred rollback handles every early return; after a successful commit it is harmless because the transaction is already finished. Keep all statements in this workflow on `tx`, not `db`, or they may run on another connection outside the transaction. Keep the transaction short and avoid network calls or unrelated work while it holds database locks. `BeginTx` uses the database's default isolation unless you deliberately pass transaction options; choose stronger isolation only with the database's behavior and retry requirements understood.

## 🧪 Step 4: Validate the Workflow and Its Failure Paths

Test against the same database engine and driver used in production, with an isolated test database or schema and a deterministic fixture. A mock can test how application code handles errors, but it cannot verify SQL syntax, driver placeholder rules, constraints, or the database's locking behavior.

Cover these outcomes:

- A valid order creates exactly one order row and reduces stock by the requested quantity.
- A missing product or insufficient stock returns `ErrProductUnavailable`; neither table is partially changed.
- A non-positive ID or quantity is rejected before any query runs.
- Two competing orders for the final units never leave stock below zero; the losing call reports that stock is unavailable.
- A failure inserting the order rolls back the stock update.

Run `go test ./...` for package tests, then run the integration suite with the production driver and database version. Confirm the expected state in the database, not only the returned error. Also review these common failure modes before shipping:

- Building SQL with string concatenation for values; use placeholders, and allowlist any dynamic column or table identifiers.
- Forgetting `Rows.Close` or `Rows.Err`, which can leak pool capacity or hide iteration failures.
- Using `db` for one statement in the middle of a transaction, or holding a transaction open while doing slow work.
- Treating a failed `Commit` as proof that nothing was written. A connection failure can make the outcome uncertain; writes that may be retried need an idempotency strategy, such as a unique request key.
- Assuming a context timeout is a server-side query limit. Pass contexts to database calls and verify cancellation behavior for the selected driver; configure database-side limits where the service requires them.

The official [cancellation guide](https://go.dev/doc/database/cancel-operations) shows deriving a timeout context and passing it to `QueryContext`. In an HTTP handler, pass `r.Context()` through the service and derive a shorter database deadline only when that fits the request's overall time budget; always call the returned cancel function.

---

## 🏁 Conclusion

One shared `sql.DB`, bound query arguments, context-aware calls, and a short transaction provide a clear foundation for reliable relational data access in Go. The next production-hardening step is to run a concurrency integration test against the actual database engine and verify that competing orders cannot oversell stock.
