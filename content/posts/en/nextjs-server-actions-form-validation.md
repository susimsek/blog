---
title: 'Next.js Server Actions: Forms and Validation'
publishedDate: '2026-08-23'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-04'
summary: 'Build an authenticated App Router form with server-side Zod validation, accessible useActionState feedback, progressive enhancement, and ownership derived only from the session.'
thumbnail: '/images/nextjs-server-actions-form-validation-thumbnail.webp'
readingTime: '11 min read'
topics:
  - id: 'nextjs'
    name: 'Next.js'
    color: 'red'
  - id: 'react'
    name: 'React'
    color: 'cyan'
  - id: 'validation'
    name: 'Validation'
    color: 'orange'
---

A form can look valid in the browser and still send forged or malformed data. This tutorial builds a support-request form with Next.js 16.4.5, React 19, and Zod: the server validates every field, checks the signed-in user at the mutation boundary, and returns accessible pending and error feedback.

## 🌟 What this form guarantees

The example lets an authenticated account create a support request that belongs to that account. The browser submits only a subject and message. The Server Action obtains the owner ID from the verified session, validates the submitted `FormData`, writes through a server-side data layer, and revalidates the list route. A hidden `userId` field is never part of the contract.

The form uses React's `useActionState` for its result and pending state. Passing the same route as its permalink also supports a submission before the Client Component has hydrated. These behaviors follow the [Next.js forms guide](https://github.com/vercel/next.js/blob/v16.4.5/docs/01-app/02-guides/forms.mdx) and [React's `useActionState` reference](https://react.dev/reference/react/useActionState).

## 📋 Prerequisites

- A Next.js 16.4.5 App Router application using React 19 and a server runtime.
- An authentication provider exposing a server-only `auth()` function. Its verified session must include the stable user ID; the adapter below checks this at runtime.
- A server-only `db` client with a `supportRequest.create` operation and a `SupportRequest` model containing `ownerId`, `subject`, and `message`.
- Zod installed in the application:

```bash
pnpm add zod
```

The database and authentication providers are application-specific, so the example keeps their existing setup behind `auth()` and `db`. Adapt those two imports to the provider already used by your app. Server Actions need a running Next.js server; they cannot execute from a static export configured with `output: 'export'`. See the [static export limitations](https://nextjs.org/docs/app/guides/static-exports).

The paths below assume `@/` points to the project root: put the schema, state, and session adapter in `lib/`, the action in `app/actions.ts`, the form in `app/ui/support-request-form.tsx`, and the page in `app/support-requests/new/page.tsx`. Supply the provider-specific `auth.ts`, `lib/db.ts`, sign-in route, and support-request list route yourself; they are not implemented here. Adjust the paths if `@/` points to `src/` instead.

## 🛠️ Step 1: Define a schema and serializable form state

Keep validation rules in a server-side schema module. Zod's `safeParse` returns either parsed data or structured issues without throwing, which lets the action return field errors as a serializable state object. The trimmed values that pass this schema are the only values sent to persistence.

```typescript filename="support-request-schema.ts"
import * as z from 'zod';

export const supportRequestSchema = z.object({
  subject: z
    .string()
    .trim()
    .min(5, { error: 'Use at least 5 characters.' })
    .max(120, { error: 'Use no more than 120 characters.' }),
  message: z
    .string()
    .trim()
    .min(20, { error: 'Use at least 20 characters.' })
    .max(4000, { error: 'Use no more than 4000 characters.' }),
});

export type SupportRequestInput = z.infer<typeof supportRequestSchema>;
```

`useActionState` sends the previous state as the first argument to the action, so define a matching state type. Keep this object limited to strings and arrays; it crosses the server/client boundary and must be serializable.

```typescript filename="support-request-state.ts"
export type SupportRequestFormState = {
  status: 'idle' | 'invalid' | 'unauthorized' | 'success';
  message: string;
  values: {
    subject: string;
    message: string;
  };
  fieldErrors: Partial<Record<'subject' | 'message', string[]>>;
};

export const initialSupportRequestState: SupportRequestFormState = {
  status: 'idle',
  message: '',
  values: { subject: '', message: '' },
  fieldErrors: {},
};
```

## 🛠️ Step 2: Validate, authorize, then mutate on the server

Put the action in a module marked with `'use server'`. The small session adapter below uses the application's existing `auth()` integration and rejects a missing or malformed user ID. If your provider does not expose `user.id` by default, add it through its server-side session callback rather than accepting it from a form field.

```typescript filename="auth.ts"
import { auth } from '@/auth';

export async function getAuthenticatedUserId(): Promise<string | null> {
  const session = await auth();
  const userId = (session?.user as { id?: unknown } | undefined)?.id;

  return typeof userId === 'string' && userId.length > 0 ? userId : null;
}
```

For this example, the authorization policy is explicit: any signed-in account may create a request for itself, but not for another account. `FormData` is untrusted even when the UI is private. Read only the two expected keys, reject duplicate values and files, and take `ownerId` exclusively from the authenticated session.

```typescript filename="actions.ts" {22,37,62}
'use server';

import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db';
import { getAuthenticatedUserId } from '@/lib/auth';
import { supportRequestSchema } from '@/lib/support-request-schema';
import type { SupportRequestFormState } from '@/lib/support-request-state';

function readSingleText(formData: FormData, key: string): string | null {
  const values = formData.getAll(key);
  return values.length === 1 && typeof values[0] === 'string' ? values[0] : null;
}

function displayValue(value: string | null, maxLength: number): string {
  return typeof value === 'string' ? value.slice(0, maxLength) : '';
}

export async function createSupportRequest(
  _previousState: SupportRequestFormState,
  formData: FormData,
): Promise<SupportRequestFormState> {
  const userId = await getAuthenticatedUserId();

  if (!userId) {
    return {
      status: 'unauthorized',
      message: 'Sign in before submitting a support request.',
      values: { subject: '', message: '' },
      fieldErrors: {},
    };
  }

  const raw = {
    subject: readSingleText(formData, 'subject'),
    message: readSingleText(formData, 'message'),
  };
  const result = supportRequestSchema.safeParse(raw);

  if (!result.success) {
    const fieldErrors: SupportRequestFormState['fieldErrors'] = {};

    for (const issue of result.error.issues) {
      const field = issue.path[0];
      if (field === 'subject' || field === 'message') {
        fieldErrors[field] = [...(fieldErrors[field] ?? []), issue.message];
      }
    }

    return {
      status: 'invalid',
      message: 'Check the fields below and try again.',
      values: {
        subject: displayValue(raw.subject, 120),
        message: displayValue(raw.message, 4000),
      },
      fieldErrors,
    };
  }

  await db.supportRequest.create({
    data: {
      ownerId: userId,
      subject: result.data.subject,
      message: result.data.message,
    },
  });

  revalidatePath('/support-requests');

  return {
    status: 'success',
    message: 'Your request was submitted.',
    values: { subject: '', message: '' },
    fieldErrors: {},
  };
}
```

Authentication happens before the write, schema validation happens before persistence, and the database receives the session-derived owner. Do not catch every database error and return its raw message to the browser; let unexpected failures reach the route's error boundary and log details on the server. The [Next.js Server Actions security guide](https://github.com/vercel/next.js/blob/v16.4.5/docs/01-app/02-guides/server-actions.mdx) treats each exported action as a public entry point and requires authorization in the action itself.

## 🛠️ Step 3: Build the pending and error experience

The form is a Client Component because it needs `useActionState`. Native constraints provide quick browser feedback, but they are not trusted validation. `aria-invalid`, `aria-describedby`, and a persistent live region connect returned errors and submission status to assistive technology.

```tsx filename="support-request-form.tsx"
'use client';

import { useActionState } from 'react';
import { createSupportRequest } from '@/app/actions';
import { initialSupportRequestState } from '@/lib/support-request-state';

export function SupportRequestForm() {
  const [state, formAction, pending] = useActionState(
    createSupportRequest,
    initialSupportRequestState,
    '/support-requests/new',
  );
  const subjectError = state.fieldErrors.subject?.[0];
  const messageError = state.fieldErrors.message?.[0];

  return (
    <form action={formAction}>
      <div>
        <label htmlFor="subject">Subject</label>
        <input
          id="subject"
          name="subject"
          disabled={pending}
          required
          minLength={5}
          maxLength={120}
          defaultValue={state.values.subject}
          aria-invalid={Boolean(subjectError)}
          aria-describedby="subject-error"
        />
        <p id="subject-error">{subjectError ?? ''}</p>
      </div>

      <div>
        <label htmlFor="message">Message</label>
        <textarea
          id="message"
          name="message"
          disabled={pending}
          required
          minLength={20}
          maxLength={4000}
          defaultValue={state.values.message}
          aria-invalid={Boolean(messageError)}
          aria-describedby="message-error"
        />
        <p id="message-error">{messageError ?? ''}</p>
      </div>

      <button type="submit" disabled={pending}>
        {pending ? 'Submitting…' : 'Send request'}
      </button>
      <p role="status" aria-live="polite">
        {pending ? 'Submitting your request…' : state.message}
      </p>
    </form>
  );
}
```

The third value from `useActionState` is the pending flag. The permalink matches the route that renders this same component and action, which lets React carry the action result through a pre-hydration navigation. If a separate submit-button component needs the state, React's [`useFormStatus`](https://react.dev/reference/react-dom/hooks/useFormStatus) is another option, but it must be called inside a child of the form.

React resets uncontrolled fields after an action returns, including a returned validation error. On invalid submissions, the returned values become the new defaults and are preserved by that reset; on success, the empty defaults clear the fields. The fields are disabled while pending so that a reset cannot overwrite edits made after submission.

## ▶️ Step 4: Render the form and verify the flow

Keep the route as a Server Component. It may redirect anonymous visitors for a better experience, but the action still checks the session independently because hiding a form is not authorization.

```tsx filename="page.tsx"
import { redirect } from 'next/navigation';
import { getAuthenticatedUserId } from '@/lib/auth';
import { SupportRequestForm } from '@/app/ui/support-request-form';

export default async function NewSupportRequestPage() {
  const userId = await getAuthenticatedUserId();
  if (!userId) redirect('/sign-in');

  return (
    <main>
      <h1>New support request</h1>
      <SupportRequestForm />
    </main>
  );
}
```

Start the app and open `/support-requests/new` after signing in:

```bash
pnpm dev
```

The route should render with an HTTP 200 response. Check these cases in the browser and database:

| Test                                                            | Expected result                                                                                   |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Submit an empty subject or a message shorter than 20 characters | Native browser validation blocks submission; no action runs and no row is inserted.               |
| Submit a subject of five spaces with an otherwise valid message | The browser permits it; the server trims it and returns a subject error without inserting a row.  |
| Submit valid values while signed in                             | One row is inserted with the current session's ID as `ownerId`; the list route is revalidated.    |
| Submit a forged `ownerId` field or duplicate `subject` fields   | A forged owner is ignored; duplicate expected fields fail validation. No forged owner is written. |
| Submit without an authenticated session directly to the action  | The action returns the unauthorized state and performs no write.                                  |
| Disable JavaScript and submit                                   | The browser performs a server round trip; the same route renders the returned state.              |

Run the app's standard checks after wiring its auth and database adapters:

```bash
pnpm run lint
pnpm run typecheck
pnpm build
```

Each command should exit successfully. The production build check also catches unsupported static-export settings and action-boundary mistakes.

## 🧪 Step 5: Harden the mutation boundary

Zod guarantees the shape and limits of the submitted fields; it does not decide whether the user may access a record. Keep these rules alongside the action and data-access layer:

- For updates or deletes, load the target using both its ID and the authenticated owner ID. Never check ownership in the UI and then update by ID alone.
- Do not accept `ownerId`, `role`, price, status, or permission flags from hidden inputs. Derive them from the session or trusted server data.
- Keep database constraints as a second line of defense, and rate-limit public or high-volume mutations.
- Return a small serializable state object. Do not return database rows, session tokens, stack traces, or provider errors to the Client Component.
- Next.js checks the request origin for Server Actions, but that framework protection does not replace authentication, authorization, or validation.

The browser's `required`, `minLength`, and `maxLength` attributes improve usability only. A caller can construct a POST request without rendering the page, so the schema and permission checks must stay in the Server Action. Zod's current `safeParse` and issue format are documented in its [basic usage guide](https://zod.dev/basics); Next.js's [data security guide](https://github.com/vercel/next.js/blob/v16.4.5/docs/01-app/02-guides/data-security.mdx) explains the server-only Data Access Layer boundary.

---

## 🏁 Conclusion

This form combines a progressively enhanced React action state with server-side schema validation and an authenticated write whose owner is derived from the verified session. The production next step is to enforce the same ownership rule in every read/update query, then add rate limits and database constraints around the request service.
