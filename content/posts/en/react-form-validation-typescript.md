---
title: 'React Form Validation with TypeScript'
publishedDate: '2026-11-11'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Build a typed React form with field validation, accessible errors, local submission feedback, and a reset flow.'
thumbnail: '/images/react-form-validation-typescript-thumbnail.webp'
topics:
  - id: 'react'
    name: 'React'
    color: 'cyan'
  - id: 'typescript'
    name: 'TypeScript'
    color: 'yellow'
---

Forms need to keep input, validation feedback, and submission state in agreement. This tutorial builds a small registration form with controlled React inputs and an explicit TypeScript validation function.

## 🌟 What we will build

The form checks a name, an email address, and agreement to terms. It shows field errors after blur or submit, displays a local success message for valid values, and can reset to its initial state. Submission is a demonstration: it sends nothing and creates no account.

The validation function derives errors from the current values instead of storing a second copy of them. The email check is deliberately simple; it is not proof that an address exists or belongs to the user.

## 📋 Prerequisites

- Node.js 22.12 or newer and npm, with network access to install the Vite React and TypeScript template. Check the [Vite guide](https://vite.dev/guide/) for current requirements.
- Basic familiarity with React components, events, and TypeScript types. The example uses React and React DOM supplied by the template and needs no form library or backend.

## 🛠️ Step 1: Create the project

Run these commands outside this blog repository:

```bash
npm create vite@latest react-form-demo -- --template react-ts
cd react-form-demo
npm install
```

Keep the template's `src/main.tsx` entry point. Replace `src/App.tsx` and add `src/validation.ts` as shown below; the template's default CSS can remain in place.

## 🛠️ Step 2: Define the validation contract

Create `src/validation.ts`:

```typescript filename="validation.ts"
export type FormValues = {
  name: string;
  email: string;
  accepted: boolean;
};

export type Field = keyof FormValues;
export type Errors = Partial<Record<Field, string>>;

export const initialValues: FormValues = {
  name: '',
  email: '',
  accepted: false,
};

export function validate(values: FormValues): Errors {
  const errors: Errors = {};
  const name = values.name.trim();
  const email = values.email.trim();

  if (name.length < 2) errors.name = 'Enter at least 2 characters.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Enter an email address like name@example.com.';
  }
  if (!values.accepted) errors.accepted = 'Accept the terms to continue.';
  return errors;
}
```

The function does not mutate its input. It checks trimmed text, while preserving what the user typed in the input. If you later send values to a server, agree on normalization rules with the server rather than assuming this client check is authoritative.

## 🛠️ Step 3: Connect the form

Replace `src/App.tsx` with the complete component:

```tsx filename="App.tsx"
import { useState } from 'react';
import type { FormEvent } from 'react';
import { initialValues, validate } from './validation';
import type { Field, FormValues } from './validation';

export default function App() {
  const [values, setValues] = useState<FormValues>({ ...initialValues });
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [success, setSuccess] = useState(false);
  const errors = validate(values);

  function markTouched(field: Field) {
    setTouched(previous => ({ ...previous, [field]: true }));
  }

  function showError(field: Field) {
    return (submitted || touched[field]) && errors[field] ? errors[field] : undefined;
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    setSuccess(Object.keys(errors).length === 0);
  }

  function reset() {
    setValues({ ...initialValues });
    setTouched({});
    setSubmitted(false);
    setSuccess(false);
  }

  const nameError = showError('name');
  const emailError = showError('email');
  const acceptedError = showError('accepted');

  return (
    <main>
      <h1>Registration demo</h1>
      <form noValidate onSubmit={handleSubmit} onReset={reset}>
        <p>
          <label htmlFor="name">Name</label>
          <br />
          <input
            id="name"
            name="name"
            autoComplete="name"
            required
            value={values.name}
            onBlur={() => markTouched('name')}
            onChange={event => {
              setSuccess(false);
              setValues(previous => ({ ...previous, name: event.target.value }));
            }}
            aria-invalid={!!nameError}
            aria-describedby={nameError ? 'name-error' : undefined}
          />
          {nameError && <span id="name-error"> {nameError}</span>}
        </p>
        <p>
          <label htmlFor="email">Email</label>
          <br />
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={values.email}
            onBlur={() => markTouched('email')}
            onChange={event => {
              setSuccess(false);
              setValues(previous => ({ ...previous, email: event.target.value }));
            }}
            aria-invalid={!!emailError}
            aria-describedby={emailError ? 'email-error' : undefined}
          />
          {emailError && <span id="email-error"> {emailError}</span>}
        </p>
        <p>
          <input
            id="accepted"
            name="accepted"
            type="checkbox"
            required
            checked={values.accepted}
            onBlur={() => markTouched('accepted')}
            onChange={event => {
              setSuccess(false);
              setValues(previous => ({ ...previous, accepted: event.target.checked }));
            }}
            aria-invalid={!!acceptedError}
            aria-describedby={acceptedError ? 'accepted-error' : undefined}
          />
          <label htmlFor="accepted"> Accept the demo terms</label>
          {acceptedError && <span id="accepted-error"> {acceptedError}</span>}
        </p>
        <button type="submit">Submit</button> <button type="reset">Reset</button>
      </form>
      <p role="status">{success ? 'Valid locally. Nothing was sent.' : ''}</p>
    </main>
  );
}
```

`value` controls text fields and `checked` controls the checkbox; each change updates the corresponding state immediately. `noValidate` lets the example display its own messages instead of the browser's submission-blocking popup, while `required` and input types still describe the fields. Labels, `aria-invalid`, and `aria-describedby` associate feedback with each input. See the [React input reference](https://react.dev/reference/react-dom/components/input).

Errors become visible after a field loses focus or the first submit; after that they update as the user edits. Changing any field clears the old success message. The reset button clears values, visibility state, and success. No timers, subscriptions, or network requests are created, so there is no asynchronous resource to clean up.

## 🧪 Step 4: Run and verify

```bash
npm run build
npm run dev
```

The build should finish without TypeScript errors. Open the local URL printed by Vite and check:

1. Submit empty fields: all three errors appear and no success message is shown.
2. Enter a one-character name and an invalid email, then blur each field: the relevant errors remain visible.
3. Enter `Ada`, `ada@example.com`, and check the box. Submit: the errors disappear and the local success message appears.
4. Edit a field: success disappears. Reset: fields, errors, and success return to their initial state.
5. Navigate using the keyboard and confirm each field has an associated label and its visible error can be announced by a screen reader.

Stop the development server with `Ctrl+C`. The demo directory can be deleted when no longer needed.

### Server boundary

:::warning
Client validation improves feedback but is bypassable. A real endpoint must independently validate and normalize input, enforce authorization and appropriate CSRF protection for its authentication model, and handle rate limiting and errors. Verify email ownership separately if required; never treat this regex as an identity check. Do not log or send personal data unnecessarily, and use HTTPS for real submissions.
:::

---

## 🏁 Conclusion

The form keeps values in React state, derives field errors in a typed function, and resets both feedback and input together. To connect a real service, add a documented API contract, server-side validation, and explicit pending, failure, and retry behavior.
