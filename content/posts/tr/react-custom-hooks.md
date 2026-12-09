---
title: 'React Custom Hook ile Tekrar Kullanılabilir State Mantığı'
publishedDate: '2026-10-17'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Tip güvenli bir debounce hook yazın, iki bağımsız girdide kullanın ve zamanlama, güncelleme ve temizliği React Testing Library ile test edin.'
thumbnail: '/images/react-custom-hooks-thumbnail.webp'
topics:
  - id: 'react'
    name: 'React'
    color: 'cyan'
  - id: 'typescript'
    name: 'TypeScript'
    color: 'yellow'
  - id: 'testing'
    name: 'Test'
    color: 'orange'
---

İki bileşen aynı state mantığına ihtiyaç duyduğunda Effect kodunu kopyalamak, düzeltmelerin bir yerde unutulmasına yol açabilir. Custom hook bu davranışa bir isim ve sözleşme kazandırırken her çağrının state'ini ayrı tutar.

## 🌟 State'i değil davranışı paylaşın

Bu yazıda, girdi belirtilen süre boyunca değişmediğinde son değeri sunan `useDebouncedValue` hook'unu oluşturacağız. İki girdi hook'u bağımsız kullanacak; testler zamanlamayı ve zamanlayıcı temizliğini doğrulayacak. Bu örnek yerel bir arayüz gösterimidir, ağ üzerinden arama yapmaz.

Hook, adı `use` ile başlayan ve başka hook'ları çağırabilen bir fonksiyondur. Hook'u yalnızca React bileşeninin veya başka bir hook'un en üst seviyesinde çağırın; koşul, döngü, olay işleyicisi veya sıradan bir fonksiyon içinde çağırmayın. Her çağrının state'i ayrıdır. Aynı state'i paylaşmak için state'i ortak bir üst bileşene taşıyın veya uygun bir ortak store kullanın. [React custom hook rehberine](https://react.dev/learn/reusing-logic-with-custom-hooks) ve [Hook Kuralları'na](https://react.dev/reference/rules/rules-of-hooks) bakabilirsiniz.

## 📋 Gereksinimler

- Node.js 22.12 veya üzeri ve npm. `node --version` ve `npm --version` ile kontrol edin.
- React bileşenleri, state, effect ve temel TypeScript generic bilgisi.
- Vite React + TypeScript şablonunu ve test bağımlılıklarını kurmak için ağ erişimi olan bir terminal. Örnekte React 19, React Testing Library, Vitest ve jsdom kullanılır.

## 🛠️ Adım 1: Örnek projeyi oluşturun

Aşağıdaki komutları bu blog deposunun dışında bir dizinde çalıştırın:

```bash
npm create vite@latest react-hooks-demo -- --template react-ts
cd react-hooks-demo
npm install
npm install -D vitest jsdom @testing-library/react @testing-library/dom
```

Şablon React, React DOM, TypeScript, Vite ve uygulama giriş noktasını sağlar. Ek paketler test çalıştırıcısını ve DOM ortamını sağlar. Oluşturulan `src/main.tsx` dosyasını koruyun; aşağıdaki `src/App.tsx` dosyasını değiştirip diğer iki dosyayı ekleyin. Güncel Node gereksinimleri için [Vite kurulum rehberine](https://vite.dev/guide/) bakın.

## 🛠️ Adım 2: Tipli bir debounce hook çıkarın

`src/useDebouncedValue.ts` dosyasını oluşturun:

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

İlk değer hemen kullanılabilir. Sonraki değişiklikler bir zamanlayıcı başlatır; React, bağımlılıklar değişip Effect yeniden çalışmadan önce ve bileşen kaldırılırken cleanup fonksiyonunu çalıştırarak önceki zamanlayıcıyı iptal eder. `delayMs` değiştiğinde de bekleme yeniden başlar. Geliştirme ortamında Strict Mode, eksik temizliği ortaya çıkarmak için ek bir kurulum ve temizleme döngüsü çalıştırabilir; hook her iki durumda da doğru çalışmalıdır. Bkz. [useEffect](https://react.dev/reference/react/useEffect).

Negatif olmayan, sonlu bir gecikme ve kararlı bir ilkel değer, nesne veya fonksiyon referansı kullanın. Her render sırasında yeni nesne oluşturmak bağımlılığı değiştirir ve zamanlayıcıyı yeniden başlatır. İlk değer ve setter, `value` değerini sarmalayarak fonksiyon değerlerinin state başlatıcısı veya güncelleyicisi olarak çağrılmadan saklanmasını sağlar. Hook tek başına ağ isteğini iptal etmez veya sunucu trafiğini sınırlamaz; arama yapan bir Effect kendi iptal ve eski yanıt yönetimine ihtiyaç duyar.

## 🛠️ Adım 3: Hook'u iki girdide kullanın

`src/App.tsx` dosyasını şu içerikle değiştirin:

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

`npm run dev` komutunu çalıştırın ve Vite'ın yazdırdığı yerel adresi açın. Yazarken girdi hemen güncellenir; ilgili `Debounced` metni son tuş vuruşundan 500 ms sonra güncellenir. Diğer alan değişmez. İşiniz bitince sunucuyu `Ctrl+C` ile durdurun.

## 🧪 Adım 4: Zamanlama ve temizliği test edin

`src/useDebouncedValue.test.tsx` dosyasını oluşturun. Sahte zamanlayıcılar testleri deterministik yapar; `act`, zaman ilerletildiğinde oluşan React güncellemelerini işler. Açıkça çağrılan cleanup, gerçek zamanlayıcılar geri yüklenmeden önce çalışır.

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

`npx vitest run --environment jsdom` ve `npm run build` komutlarını çalıştırın. Dört testin geçmesini, TypeScript kontrolünün ve production build'in başarılı olmasını bekleyin. İlk test önceki zamanlayıcının ara değeri yayımlayamadığını da doğrular. Son test, unmount sonrasında hook zamanlayıcısı kalmadığını kontrol eder; React uyarılarını doğrulamaz. Bkz. [React Testing Library API](https://testing-library.com/docs/react-testing-library/api/) ve [Vitest zamanlayıcıları](https://vitest.dev/guide/mocking/timers).

Debounce, kontrollü girdinin kendisini değil değerin ne zaman gözlemlendiğini değiştirir. Gerçek isteklerde veriyi sunucuda doğrulayın, tarayıcı koduna gizli bilgi koymayın ve yükleme, hata, iptal ve sırası değişmiş yanıtları ayrıca yönetin. Bileşen düzeyindeki testler klavye kullanımını ve erişilebilir etiketleri de kapsamalıdır.

---

## 🏁 Sonuç

Bu hook tekrar kullanılabilir bir zamanlama kuralı çıkarırken her girdinin kendi state'ini yönetmesine izin verir. Testler gözlemlenebilir gecikmeyi, bağımlılık değişimlerini, bağımsız çağrıları ve temizliği kapsar; debounce edilmiş değeri gerçek bir API'ye bağlamak ayrı bir adımdır.
