---
title: 'Authentication in Next.js 16: Proxy Matching and Server-Side Authorization'
publishedDate: '2026-08-27'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-04'
summary: 'Protect Next.js 16 routes with Auth.js and proxy.ts, then repeat identity and ownership checks in Server Components, a data-access layer, Route Handlers, and Server Actions.'
thumbnail: '/images/nextjs-proxy-authentication-route-protection-thumbnail.webp'
readingTime: '12 min read'
topics:
  - id: 'nextjs'
    name: 'Next.js'
    color: 'red'
  - id: 'security'
    name: 'Security'
    color: 'yellow'
---

Authentication can keep a visitor away from a page, but the page is only one way to reach its data. This tutorial uses Auth.js with the Next.js 16 `proxy.ts` convention for fast redirects, then verifies identity and access again in server-side code. The example uses GitHub OAuth and an environment-managed admin allowlist; it does not implement its own cryptography.

## 🌟 What You’ll Build

The request flow has two distinct checks. Proxy reads the Auth.js session and redirects unauthenticated requests before protected routes render. Server Components, the data-access layer, Route Handlers, and Server Actions independently verify the session before returning or changing anything. Proxy is an early gate, not the authorization boundary for private data.

The example also restricts `/admin` to configured GitHub account IDs and saves a harmless dashboard display preference. The preference cookie is not used to grant access.

## 📋 Prerequisites

- Node.js and a Next.js 16 App Router project with TypeScript.
- A GitHub OAuth App. Set its callback URL to `http://localhost:3000/api/auth/callback/github` for local development.
- A server-side GitHub account ID for each administrator. The dashboard example displays the signed-in account ID so it can be added to the allowlist.
- A terminal and permission to add a package to the project.

## 🛠️ Step 1: Install Auth.js and Register GitHub OAuth

Install the current Auth.js package used by its Next.js setup guide. The CLI generates `AUTH_SECRET`; keep it in `.env.local` for local development and in your deployment’s secret manager in production.

```bash
pnpm add next-auth@beta
npx auth secret
```

Create a GitHub OAuth App and set the local callback URL exactly to `http://localhost:3000/api/auth/callback/github`. Put its credentials and the administrator IDs in `.env.local`. Separate multiple numeric GitHub account IDs with commas; do not put these values in `NEXT_PUBLIC_*` variables or commit the file.

```text filename=".env.local"
AUTH_SECRET="generated-by-the-auth-cli"
AUTH_GITHUB_ID="your-github-oauth-client-id"
AUTH_GITHUB_SECRET="your-github-oauth-client-secret"
ADMIN_GITHUB_IDS="12345678,87654321"
```

Auth.js documents the setup command, provider variables, and callback route in its [Next.js installation guide](https://authjs.dev/getting-started/installation?framework=Next.js) and [GitHub provider guide](https://authjs.dev/guides/configuring-github).

## 🛠️ Step 2: Configure Auth.js and the Session Identity

Place `auth.ts` at the project root, or alongside `app` inside `src` if the project uses a `src` directory. With no adapter configured, the example explicitly uses Auth.js’s encrypted JWT session strategy. On GitHub sign-in, the callback copies the provider account ID into the token; later requests copy that validated value into the session for server-side identity checks.

```typescript filename="auth.ts"
import NextAuth from 'next-auth';
import GitHub from 'next-auth/providers/github';

export const { auth, handlers, signIn, signOut } = NextAuth({
  providers: [GitHub],
  pages: { signIn: '/login' },
  session: { strategy: 'jwt' },
  callbacks: {
    jwt({ token, account }) {
      if (account) {
        token.id =
          account.provider === 'github' && /^\d+$/.test(account.providerAccountId)
            ? account.providerAccountId
            : undefined;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user && typeof token.id === 'string' && /^\d+$/.test(token.id)) {
        session.user.id = token.id;
      }
      return session;
    },
  },
});
```

Auth.js does not expose an ID on the session by default, so add TypeScript module augmentation. This changes compile-time types only; the callbacks above are what populate the value at runtime.

```typescript filename="auth.d.ts"
import type { DefaultSession } from 'next-auth';

declare module 'next-auth' {
  interface Session {
    user: { id?: string } & DefaultSession['user'];
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id?: string;
  }
}
```

Expose the Auth.js endpoints through an App Router Route Handler. This is the callback URL configured for GitHub OAuth.

```typescript filename="route.ts"
import { handlers } from '@/auth';

export const { GET, POST } = handlers;
```

Save this as `app/api/auth/[...nextauth]/route.ts`.

Auth.js’s [session strategy reference](https://authjs.dev/concepts/session-strategies) describes the encrypted, `HttpOnly` JWT cookie used by this setup. Its [session extension guide](https://authjs.dev/guides/extending-the-session) shows the callback pattern. Do not substitute `user.id` for `account.providerAccountId`: without an adapter, Auth.js can generate its own user ID instead of the GitHub ID. The ID is optional in the session type because the callback may not have a valid GitHub ID; the checks below reject such sessions. Existing sessions created with the old ID need a fresh sign-in. If another provider is added, use provider-qualified identities rather than assuming all IDs belong to GitHub. Keep provider access tokens and other secrets out of the session fields you expose to application code.

## 🛠️ Step 3: Add a GitHub Sign-In Page

Create `app/login/page.tsx`. Auth.js’s `signIn` helper starts the OAuth flow from a Server Action and returns the browser to the protected dashboard after a successful sign-in.

```tsx filename="page.tsx"
import { signIn } from '@/auth';

export default function LoginPage() {
  return (
    <main>
      <h1>Sign in</h1>
      <form
        action={async () => {
          'use server';
          await signIn('github', { redirectTo: '/dashboard' });
        }}
      >
        <button type="submit">Continue with GitHub</button>
      </form>
    </main>
  );
}
```

The server action here delegates the OAuth exchange to Auth.js. It does not read a password, create a token, or decide which private records the account may access.

## 🛠️ Step 4: Add the Proxy Matcher and Early Redirects

Keep the administrator allowlist in a server-only module. GitHub IDs are identifiers, not secrets; authorization comes from comparing a verified session ID with this server-side configuration.

```typescript filename="access.ts"
const adminGitHubIds = new Set(
  (process.env.ADMIN_GITHUB_IDS ?? '')
    .split(',')
    .map(id => id.trim())
    .filter(Boolean),
);

export function isAdminId(userId: string | undefined): boolean {
  return Boolean(userId && adminGitHubIds.has(userId));
}
```

Next.js 16 uses `proxy.ts`; `middleware.ts` is the older convention. Export a named `proxy` function wrapped by Auth.js so the validated session is available on the request. The matcher is static by design and limits this check to protected page routes.

```typescript filename="proxy.ts"
import { auth } from '@/auth';
import { isAdminId } from '@/lib/access';
import { NextResponse } from 'next/server';

export const proxy = auth(request => {
  const { pathname, search } = request.nextUrl;
  const userId = request.auth?.user?.id;

  if (!userId) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('callbackUrl', `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  if (pathname.startsWith('/admin') && !isAdminId(userId)) {
    return NextResponse.redirect(new URL('/forbidden', request.url));
  }

  return NextResponse.next();
});

export const config = {
  matcher: ['/dashboard/:path*', '/admin/:path*'],
};
```

The login page above deliberately sends successful sign-ins to `/dashboard`; if you want to honor the saved `callbackUrl`, validate that it is a same-site path before passing it to `signIn`. Never accept an arbitrary external redirect target. Next.js documents the [Proxy convention and matcher rules](https://nextjs.org/docs/app/api-reference/file-conventions/proxy); Auth.js documents the [Proxy wrapper pattern](https://authjs.dev/getting-started/session-management/protecting). Avoid database lookups here: Proxy can run for prefetched requests, so keep this check quick.

Add a small destination for authenticated users who are not in the administrator allowlist. This route is intentionally outside the matcher, so redirecting to it will not loop.

```tsx filename="page.tsx"
export default function ForbiddenPage() {
  return (
    <main>
      <h1>Access denied</h1>
      <p>Your account is signed in but is not allowed to open this page.</p>
    </main>
  );
}
```

Save that component as `app/forbidden/page.tsx`.

## 🛠️ Step 5: Authorize in the Data Layer and Server Components

:::warning
The data-access layer (DAL) is the durable boundary for reads. It calls `auth()` itself, returns a small application DTO, and checks the administrator policy again. Server Components should load private data through this layer instead of treating a successful Proxy pass as proof of authorization.
:::

```typescript filename="dal.ts"
import 'server-only';
import { auth } from '@/auth';
import { isAdminId } from '@/lib/access';
import { redirect } from 'next/navigation';

export type AppUser = {
  id: string;
  name: string;
  email: string | null;
};

export async function getCurrentUser(): Promise<AppUser | null> {
  const session = await auth();
  const id = session?.user?.id;

  if (!id) return null;

  return {
    id,
    name: session.user.name ?? 'GitHub user',
    email: session.user.email ?? null,
  };
}

export async function requireUser(): Promise<AppUser> {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  return user;
}

export async function requireAdmin(): Promise<AppUser> {
  const user = await requireUser();
  if (!isAdminId(user.id)) redirect('/forbidden');
  return user;
}

export async function getDashboardSummary() {
  const user = await requireUser();
  return { id: user.id, name: user.name, email: user.email };
}
```

The dashboard Server Component calls the DAL even though Proxy already matched the URL. It reads the display preference only after the server has identified the user.

```tsx filename="page.tsx"
import { cookies } from 'next/headers';
import { getDashboardSummary } from '@/lib/dal';
import { setDashboardDensity } from './actions';

export default async function DashboardPage() {
  const profile = await getDashboardSummary();
  const cookieStore = await cookies();
  const savedDensity = cookieStore.get(`dashboard-density-${profile.id}`)?.value;
  const density = savedDensity === 'compact' ? 'compact' : 'comfortable';

  return (
    <main>
      <h1>Dashboard</h1>
      <p>Signed in as {profile.name}</p>
      <p>GitHub account ID: {profile.id}</p>
      <p>Email: {profile.email ?? 'Not shared by GitHub'}</p>
      <form action={setDashboardDensity}>
        <label htmlFor="density">Display density</label>
        <select id="density" name="density" defaultValue={density}>
          <option value="comfortable">Comfortable</option>
          <option value="compact">Compact</option>
        </select>
        <button type="submit">Save preference</button>
      </form>
    </main>
  );
}
```

The admin page also checks its policy at render time. This second check is intentional: the component remains protected if it is later reached through a different route or rendering path.

```tsx filename="page.tsx"
import { requireAdmin } from '@/lib/dal';

export default async function AdminPage() {
  const admin = await requireAdmin();

  return (
    <main>
      <h1>Admin area</h1>
      <p>Authorized account: {admin.id}</p>
    </main>
  );
}
```

Save the first page as `app/dashboard/page.tsx` and the second as `app/admin/page.tsx`. When you add database records, derive the owner from `requireUser()` and constrain each read or write to that ID. For example, a project lookup must include both the requested project ID and `owner_id = user.id`; never trust an `ownerId` submitted by the browser. Next.js’s [data security guide](https://nextjs.org/docs/app/guides/data-security) recommends a server-only DAL and minimal DTOs for this reason.

## 🛠️ Step 6: Check Route Handlers and Server Actions Independently

API endpoints are separate entry points. This handler returns a JSON `401` for missing sessions and `403` for a signed-in account outside the admin allowlist rather than relying on page redirects.

```typescript filename="route.ts"
import { getCurrentUser } from '@/lib/dal';
import { isAdminId } from '@/lib/access';

export async function GET() {
  const user = await getCurrentUser();

  if (!user) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!isAdminId(user.id)) {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }

  return Response.json({ adminId: user.id, status: 'authorized' });
}
```

Save it as `app/api/admin/route.ts`. For a user-owned endpoint, call `getCurrentUser()` and scope the underlying data query to that returned ID. Do not assume that matching a page URL protects its API sibling.

Server Actions are also callable through direct POST requests, including when their form is not visible. This example validates the submitted preference and derives its cookie key from the verified session instead of accepting a user ID from `FormData`.

```typescript filename="actions.ts"
'use server';

import { cookies } from 'next/headers';
import { requireUser } from '@/lib/dal';

export async function setDashboardDensity(formData: FormData) {
  const user = await requireUser();
  const density = formData.get('density');

  if (density !== 'compact' && density !== 'comfortable') {
    throw new Error('Invalid display density');
  }

  const cookieStore = await cookies();
  cookieStore.set(`dashboard-density-${user.id}`, density, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/dashboard',
    maxAge: 60 * 60 * 24 * 30,
  });
}
```

Save it as `app/dashboard/actions.ts`. The cookie is only a low-risk, browser-local UI preference; it is not a role or permission claim. For a real mutation, validate every submitted field, call `requireUser()` or `requireAdmin()` inside the action, and make the DAL enforce ownership in the database write. Next.js’s [Server Action security guidance](https://nextjs.org/docs/app/guides/data-security#mutating-data) explains why page-level checks do not protect an action endpoint.

## 🧪 Step 7: Verify the Access Paths

Start the app after filling in the GitHub credentials. The local checks below should work without an active session; use a browser for the OAuth round trip.

```bash
pnpm dev
```

In another terminal, an unauthenticated dashboard request should redirect to the sign-in page. The API should return a status code instead of a page redirect.

```bash
curl -i http://localhost:3000/dashboard
curl -i http://localhost:3000/api/admin
```

Expected results:

- `/dashboard` responds with a redirect to `/login`.
- `/api/admin` responds with `401` and `{"error":"Unauthorized"}`.
- After GitHub sign-in, `/dashboard` displays the account ID and the preference form.
- Saving `compact` preserves the selection after the Server Action completes. The preference does not grant access to `/admin`.
- If the signed-in account ID is absent from `ADMIN_GITHUB_IDS`, `/admin` redirects to `/forbidden` and `/api/admin` returns `403`.
- Adding the account ID to `ADMIN_GITHUB_IDS` and restarting the dev server permits `/admin` and changes `/api/admin` to `200`.

## 🛠️ Security Boundaries and Common Pitfalls

Auth.js validates and decrypts its session cookie on the server; application code should consume `auth()` rather than parse or cryptographically verify the cookie itself. The session callback controls which fields application code receives, so keep it small. An account ID identifies the GitHub user but is not a secret; the server-side allowlist is the access policy.

The example checks the admin allowlist on each server request, but environment changes take effect only after the deployment receives the new configuration. For roles that must be revoked immediately or vary by organization, read the role from a trusted database in the DAL. Avoid database calls in Proxy, and never make a Proxy result the only authorization check.

Keep the following distinctions in place:

- Authentication answers who is signed in; authorization answers whether that identity may read or change a particular resource.
- A hidden button, protected layout, matcher, or redirect does not secure a Route Handler or Server Action.
- A signed-in user must still be checked against the owner of each requested database row.
- The dashboard preference cookie is user-editable state and must never be reused for authorization.
- If a deployment sits behind a reverse proxy, configure trusted host handling according to the platform and Auth.js deployment guidance; do not trust arbitrary forwarded host headers.

---

## 🏁 Conclusion

`proxy.ts` and its matcher provide an early, inexpensive redirect, while Auth.js, the server-only DAL, Server Components, Route Handlers, and Server Actions each enforce the access rule at the point where data is used. Before production, replace the environment allowlist with database-backed roles where revocation must be immediate, and add ownership-scoped queries and tests for every protected resource.
