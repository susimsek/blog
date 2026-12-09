---
title: 'Next.js Server and Client Components: Choose the Right Boundary'
publishedDate: '2026-09-25'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
summary: >-
  Build a server-rendered product list with a small interactive control, pass
  server-rendered content through a client component, and keep secrets out of
  browser bundles.
thumbnail: /images/nextjs-server-client-components-boundaries-thumbnail.webp
topics:
  - id: nextjs
    name: Next.js
    color: red
  - id: react
    name: React
    color: cyan
---

App Router pages do not need to become client-side just because one button is interactive. This tutorial builds a product list that fetches data on the server and sends only the cart control to the browser.

## 🌟 What You Will Build

The page stays a Server Component while a small button owns its click state. You will also pass server-rendered content through a Client Component without importing the server component into the browser module graph. In the App Router, pages and layouts are Server Components by default; use a Client Component when state, event handlers, effects, or browser APIs are needed. See the [Next.js Server and Client Components guide](https://nextjs.org/docs/app/getting-started/server-and-client-components).

## 📋 Prerequisites

- Node.js and a Next.js 16 App Router project using TypeScript.
- Basic React component and TypeScript familiarity.
- A catalog API with a `/products` endpoint. The API URL and token are supplied through server environment variables.

The endpoint must return an array containing string `id`, `name`, and `supplier` fields and a numeric `price`, for example:

```json
[{ "id": "p-1", "name": "Backpack", "price": 49.5, "supplier": "Example Co" }]
```

Use non-sensitive supplier data: it will be sent to the browser. Add runtime response validation before relying on a remote API in production.

## 🛠️ Step 1: Fetch Catalog Data on the Server

Create `app/products/page.tsx` without a `use client` directive; put the two component files from the next steps in the same directory. Set `CATALOG_API_URL` to the API origin and `CATALOG_API_TOKEN` to a server-only token in `.env.local`, without a `NEXT_PUBLIC_` prefix. The page checks the HTTP status, but does not validate the JSON shape.

```tsx filename="page.tsx"
import { AddToCartButton } from './add-to-cart-button';
import { ExpandablePanel } from './expandable-panel';

type Product = {
  id: string;
  name: string;
  price: number;
  supplier: string;
};

async function getProducts(): Promise<Product[]> {
  const apiUrl = process.env.CATALOG_API_URL;
  const apiToken = process.env.CATALOG_API_TOKEN;

  if (!apiUrl || !apiToken) {
    throw new Error('Catalog API configuration is missing');
  }

  const response = await fetch(new URL('/products', apiUrl), {
    headers: {
      Authorization: 'Bearer ' + apiToken,
    },
  });

  if (!response.ok) {
    throw new Error('Catalog request failed');
  }

  return (await response.json()) as Product[];
}

export default async function ProductsPage() {
  const products = await getProducts();

  return (
    <main>
      <h1>Products</h1>
      <ul>
        {products.map(product => (
          <li key={product.id}>
            <h2>{product.name}</h2>
            <p>Price: {product.price.toFixed(2)}</p>
            <AddToCartButton productId={product.id} />
            <ExpandablePanel>
              <p>Supplier: {product.supplier}</p>
            </ExpandablePanel>
          </li>
        ))}
      </ul>
    </main>
  );
}
```

The initial request to the catalog happens on the server. `Product[]` is a TypeScript assertion, not runtime validation; validate untrusted JSON with a schema before using its fields in a real application.

## 🛠️ Step 2: Add Interactivity at the Smallest Boundary

The cart button uses state and an event handler, so it is a Client Component. Its prop is a serializable string; the page itself remains server-rendered.

```tsx filename="add-to-cart-button.tsx"
'use client';

import { useState } from 'react';

export function AddToCartButton({ productId }: { productId: string }) {
  const [added, setAdded] = useState(false);

  return (
    <button type="button" aria-pressed={added} onClick={() => setAdded(value => !value)}>
      {added ? 'Added' : 'Add to cart'} ({productId})
    </button>
  );
}
```

The directive marks the boundary for this module and its imports. This button only toggles local display state; it does not persist or update a real cart. Keep the directive off shared layouts and data-access modules unless those files themselves need browser behavior; a broad client boundary can pull unnecessary code into the browser bundle.

## 🛠️ Step 3: Pass Server-Rendered UI as Children

`ExpandablePanel` is interactive, but it does not need to own the supplier markup. The server page creates that markup and passes it as `children`.

```tsx filename="expandable-panel.tsx"
'use client';

import { useState, type ReactNode } from 'react';

export function ExpandablePanel({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <section>
      <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        {open ? 'Hide supplier' : 'Show supplier'}
      </button>
      {open && <div>{children}</div>}
    </section>
  );
}
```

:::warning
Because the Server Component passes rendered JSX instead of importing a server-only module into `ExpandablePanel`, the supplier content can still be produced on the server. It is nevertheless sent to the browser as part of the React Server Component payload, even while the panel is closed. Do not put secrets or unauthorized data in these children. Props that cross from a Server Component into a Client Component should otherwise be serializable.
:::

## 🧪 Step 4: Verify the Boundary

Start the development server with `CATALOG_API_URL` and `CATALOG_API_TOKEN` set in the server environment, then open the products route.

- The product names and prices should render from the catalog response.
- Selecting a cart button should change only that button to `Added`.
- Selecting `Show supplier` should reveal the server-provided supplier text.
- The API token must not appear in the browser's downloaded JavaScript or network response.

If the request fails or the JSON cannot be parsed, the error reaches the nearest error boundary. Valid JSON with an incorrect shape is not reliably rejected by this example; add runtime validation and a route-level error boundary before relying on that behavior.

---

## 🏁 Conclusion

The page keeps data access and product markup on the server while isolating stateful controls in small Client Components. Before production, validate the API response, add a route-level error experience, and give the catalog token only the permissions this page needs.
