---
title: 'TypeScript ile React Form Doğrulama'
publishedDate: '2026-11-11'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Tipli bir React formunda alan doğrulama, erişilebilir hata mesajları, yerel gönderim bildirimi ve sıfırlama akışı oluşturun.'
thumbnail: '/images/react-form-validation-typescript-thumbnail.webp'
topics:
  - id: 'react'
    name: 'React'
    color: 'cyan'
  - id: 'typescript'
    name: 'TypeScript'
    color: 'yellow'
---

Formlarda giriş değerlerinin, doğrulama mesajlarının ve gönderim durumunun birbiriyle uyumlu kalması gerekir. Bu yazıda kontrollü React alanları ve açık bir TypeScript doğrulama fonksiyonuyla küçük bir kayıt formu oluşturacağız.

## 🌟 Ne oluşturacağız?

Form; adı, e-posta adresini ve koşulların kabulünü kontrol eder. Alan odağını kaybettiğinde veya form gönderildiğinde hataları gösterir, geçerli değerler için yerel bir başarı mesajı görüntüler ve başlangıç durumuna sıfırlanabilir. Gönderim yalnızca gösterim amaçlıdır: hiçbir veri göndermez ve hesap oluşturmaz.

Doğrulama fonksiyonu, hataları ayrıca saklamak yerine mevcut değerlerden türetir. E-posta kontrolü bilerek basit tutulmuştur; adresin varlığını veya kullanıcıya ait olduğunu kanıtlamaz.

## 📋 Gereksinimler

- Node.js 22.12 veya üzeri, npm ve Vite React ve TypeScript şablonunu yüklemek için ağ erişimi. Güncel gereksinimler için [Vite rehberine](https://vite.dev/guide/) bakın.
- React bileşenleri, olaylar ve TypeScript tipleri hakkında temel bilgi. Örnek, şablonun sağladığı React ve React DOM paketlerini kullanır; form kütüphanesi veya sunucu gerektirmez.

## 🛠️ Adım 1: Projeyi oluşturun

Bu komutları blog deposunun dışında çalıştırın:

```bash
npm create vite@latest react-form-demo -- --template react-ts
cd react-form-demo
npm install
```

Şablonun `src/main.tsx` giriş dosyasını koruyun. Aşağıdaki gibi `src/App.tsx` içeriğini değiştirin ve `src/validation.ts` dosyasını ekleyin; şablonun varsayılan CSS dosyası kalabilir.

## 🛠️ Adım 2: Doğrulama sözleşmesini tanımlayın

`src/validation.ts` dosyasını oluşturun:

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

Fonksiyon girdi nesnesini değiştirmez. Kontrolde metnin başındaki ve sonundaki boşlukları temizler, ancak kullanıcının yazdığı değeri giriş alanında korur. Daha sonra sunucuya değer gönderirseniz bu istemci kontrolünü yetkili kabul etmek yerine normalleştirme kurallarını sunucuyla uyumlu belirleyin.

## 🛠️ Adım 3: Formu bağlayın

`src/App.tsx` içeriğini bu tam bileşenle değiştirin. İki dilde de aynı örneği çalıştırmak için arayüzdeki örnek mesajlar İngilizce bırakılmıştır:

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

Metin alanları `value`, onay kutusu ise `checked` ile kontrol edilir; her değişiklik ilgili durumu hemen günceller. `noValidate`, tarayıcının gönderimi engelleyen açılır mesajı yerine örneğin kendi mesajlarını göstermesini sağlar; `required` ve giriş tipleri alanları tanımlamaya devam eder. Etiketler, `aria-invalid` ve `aria-describedby` geri bildirimi ilgili girişle ilişkilendirir. Bkz. [React input başvurusu](https://react.dev/reference/react-dom/components/input).

Hatalar alan odağını kaybettikten veya ilk gönderimden sonra görünür; bundan sonra kullanıcı düzenledikçe güncellenir. Herhangi bir alanı değiştirmek eski başarı mesajını temizler. Sıfırlama düğmesi değerleri, görünürlük durumunu ve başarı mesajını temizler. Zamanlayıcı, abonelik veya ağ isteği oluşturulmadığı için temizlenecek asenkron bir kaynak yoktur.

## 🧪 Adım 4: Çalıştırın ve doğrulayın

```bash
npm run build
npm run dev
```

Derleme TypeScript hatası olmadan tamamlanmalıdır. Vite'ın yazdırdığı yerel adresi açın ve şunları kontrol edin:

1. Alanlar boşken gönderin: üç hata da görünür ve başarı mesajı gösterilmez.
2. Tek karakterli bir ad ve geçersiz e-posta girip alanlardan çıkın: ilgili hatalar görünmeye devam eder.
3. `Ada`, `ada@example.com` girin ve kutuyu işaretleyin. Gönderin: hatalar kaybolur ve yerel başarı mesajı görünür.
4. Bir alanı değiştirin: başarı mesajı kaybolur. Sıfırlayın: alanlar, hatalar ve başarı durumu başlangıca döner.
5. Klavyeyle gezinin; her alanın ilişkili bir etiketi olduğunu ve görünür hatasının ekran okuyucuyla duyurulabildiğini kontrol edin.

Geliştirme sunucusunu `Ctrl+C` ile durdurun. Artık gerekmediğinde örnek dizini silebilirsiniz.

### Sunucu sınırı

:::warning
İstemci doğrulaması geri bildirimi iyileştirir ancak atlatılabilir. Gerçek bir uç nokta girdiyi bağımsız olarak doğrulamalı ve normalleştirmeli, yetkilendirme ile kimlik doğrulama modeline uygun CSRF korumasını uygulamalı, hız sınırlaması ve hataları ele almalıdır. Gerekiyorsa e-posta sahipliğini ayrıca doğrulayın; bu düzenli ifadeyi kimlik kontrolü olarak kullanmayın. Kişisel verileri gereksiz yere kaydetmeyin veya göndermeyin ve gerçek gönderimlerde HTTPS kullanın.
:::

---

## 🏁 Sonuç

Form, değerleri React durumunda tutar, alan hatalarını tipli bir fonksiyondan türetir ve geri bildirimle girdiyi birlikte sıfırlar. Gerçek bir servise bağlamak için belgelenmiş bir API sözleşmesi, sunucu tarafı doğrulama ve açık bekleme, hata ve yeniden deneme davranışı ekleyin.
