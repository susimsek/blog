---
title: 'Reusable Stateful Logic with React Custom Hooks'
publishedDate: '2026-10-17'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Extract a typed debounce hook, use it in two independent inputs, and test timing, updates, and cleanup with React Testing Library.'
thumbnail: '/images/react-custom-hooks-thumbnail.webp'
topics:
  - id: 'react'
    name: 'React'
    color: 'cyan'
  - id: 'typescript'
    name: 'TypeScript'
    color: 'yellow'
  - id: 'testing'
    name: 'Testing'
    color: 'orange'
---

When two components need the same stateful behavior, copying an Effect makes fixes easy to miss. A custom hook gives that behavior a name and a contract while keeping each caller's state separate.

## 🌟 Share behavior, not state

We will build `useDebouncedValue`, which publishes the latest input after it has stopped changing for a specified delay. Two inputs will use it independently, and tests will check the timing and timer cleanup. This is a local UI example, not a network search implementation.

A hook is a function whose name starts with `use` and which can call other hooks. Call it at the top level of a React component or another hook, never inside a condition, loop, event handler, or ordinary function. Each call has its own state; to share the same state, lift it to a common parent or use an appropriate shared store. See [React's custom hooks guide](https://react.dev/learn/reusing-logic-with-custom-hooks) and [Rules of Hooks](https://react.dev/reference/rules/rules-of-hooks).

## 📋 Prerequisites

- Node.js 22.12 or newer and npm; check both with `node --version` and `npm --version`.
- Familiarity with React components, state, effects, and basic TypeScript generics.
- A terminal with network access to install the Vite React + TypeScript template and test dependencies. The example uses React 19, React Testing Library, Vitest, and jsdom.

## 🛠️ Step 1: Create the example project

Run the following in a directory outside this blog repository:

```bash
npm create vite@latest react-hooks-demo -- --template react-ts
cd react-hooks-demo
npm install
npm install -D vitest jsdom @testing-library/react @testing-library/dom
```

The template supplies React, React DOM, TypeScript, Vite, and the application entry point. The additional packages provide the test runner and DOM environment. Keep the generated `src/main.tsx`; replace `src/App.tsx` below and add the two other files. See [Vite's setup guide](https://vite.dev/guide/) for its current Node requirements.

## 🛠️ Step 2: Extract a typed debounce hook

Create `src/useDebouncedValue.ts`:

```typescript filename="useDebouncedValue.ts" {7-8}
import { useEffect, useState } from 'react';

export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(() => value);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedValue(() => value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debouncedValue;
}
```

The initial value is available immediately. Subsequent changes start a timer; React runs cleanup before the Effect runs again with changed dependencies and on unmount, cancelling the previous timer. Changing `delayMs` also restarts the wait. In development, Strict Mode may run an extra setup and cleanup cycle to expose missing cleanup; the hook must work either way. See [useEffect](https://react.dev/reference/react/useEffect).

Use a non-negative finite delay and a stable primitive, object, or function reference. A freshly created object on every render changes the dependency and restarts the timer. The initializer and setter wrap `value` so function values are stored, not invoked as state initializers or updaters. The hook does not cancel a network request or limit server traffic by itself; a search Effect needs its own cancellation and stale-response handling.

## 🛠️ Step 3: Use the hook in two inputs

Replace `src/App.tsx` with:

```tsx filename="App.tsx"
import { useState } from 'react';
import { useDebouncedValue } from './useDebouncedValue';

function SearchField({ label }: { label: string }) {
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 500);

  return (
    <section>
      <label>
        {label}
        <input value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      <p>Debounced: {debouncedQuery}</p>
    </section>
  );
}

export default function App() {
  return (
    <main>
      <h1>Debounced inputs</h1>
      <SearchField label="First search" />
      <SearchField label="Second search" />
    </main>
  );
}
```

Run `npm run dev` and open the local URL printed by Vite. Typing updates the input immediately; its `Debounced` text catches up 500 ms after the last keystroke. The other field is unchanged. Stop the server with `Ctrl+C` when finished.

## 🧪 Step 4: Test timing and cleanup

Create `src/useDebouncedValue.test.tsx`. Fake timers make the tests deterministic; `act` flushes React updates caused by advancing time. Explicit cleanup runs before real timers are restored.

```tsx filename="useDebouncedValue.test.tsx"
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDebouncedValue } from './useDebouncedValue';

describe('useDebouncedValue', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('publishes only the latest value after the delay', () => {
    const { result, rerender } = renderHook(({ value, delay }) => useDebouncedValue(value, delay), {
      initialProps: { value: 'a', delay: 500 },
    });
    expect(result.current).toBe('a');
    rerender({ value: 'ab', delay: 500 });
    act(() => vi.advanceTimersByTime(300));
    rerender({ value: 'abc', delay: 500 });
    act(() => vi.advanceTimersByTime(499));
    expect(result.current).toBe('a');
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe('abc');
  });

  it('restarts the wait when the delay changes', () => {
    const { result, rerender } = renderHook(({ value, delay }) => useDebouncedValue(value, delay), {
      initialProps: { value: 'a', delay: 500 },
    });
    rerender({ value: 'b', delay: 500 });
    act(() => vi.advanceTimersByTime(300));
    rerender({ value: 'b', delay: 1000 });
    act(() => vi.advanceTimersByTime(999));
    expect(result.current).toBe('a');
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe('b');
  });

  it('stores function values without calling them', () => {
    const first = vi.fn();
    const next = vi.fn();
    const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value, 500), {
      initialProps: { value: first },
    });
    expect(result.current).toBe(first);
    rerender({ value: next });
    act(() => vi.advanceTimersByTime(500));
    expect(result.current).toBe(next);
    expect(first).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it('keeps calls independent and clears timers on unmount', () => {
    const first = renderHook(({ value }) => useDebouncedValue(value, 500), {
      initialProps: { value: 'one' },
    });
    const second = renderHook(() => useDebouncedValue('two', 500));
    first.rerender({ value: 'changed' });
    act(() => vi.advanceTimersByTime(500));
    expect(first.result.current).toBe('changed');
    expect(second.result.current).toBe('two');
    first.rerender({ value: 'pending' });
    first.unmount();
    second.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
```

Run `npx vitest run --environment jsdom` and `npm run build`. Expect four passing tests and a successful TypeScript check and production build. The first test also proves the earlier timer cannot publish an intermediate value. The last checks that no hook timers remain after unmount; it does not assert on React warnings. See [React Testing Library's API](https://testing-library.com/docs/react-testing-library/api/) and [Vitest timers](https://vitest.dev/guide/mocking/timers).

Debouncing changes when a value is observed, not the controlled input itself. For real requests, validate data at the server, avoid putting secrets in browser code, and handle loading, errors, cancellation, and out-of-order responses separately. Component-level tests should also cover keyboard interaction and accessible labels.

---

## 🏁 Conclusion

The hook extracts a reusable timing rule while leaving each input in control of its own state. Its tests cover the observable delay, dependency changes, independent calls, and cleanup; connecting the debounced value to a real API is a separate step.
