---
title: 'Next.js Server Actions ile Formlar ve Doğrulama'
publishedDate: '2026-08-23'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-04'
summary: 'Sunucu tarafında Zod doğrulaması, erişilebilir useActionState geri bildirimi ve sahipliği oturumdan türeten güvenli bir App Router formu oluşturun.'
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
    name: 'Doğrulama'
    color: 'orange'
---

Tarayıcıda geçerli görünen bir form bile sahte veya bozuk veri gönderebilir. Bu rehberde Next.js 16.4.5, React 19 ve Zod ile bir destek talebi formu kuracağız: sunucu tüm alanları doğrulayacak, mutation sınırında oturum açmış kullanıcıyı kontrol edecek ve erişilebilir bekleme/hata geri bildirimi döndürecek.

## 🌟 Bu form hangi garantileri verir?

Örnek, oturum açmış bir hesabın kendisine ait destek talebi oluşturmasına izin verir. Tarayıcı yalnızca konu ve mesaj gönderir. Server Action, sahip kullanıcı kimliğini doğrulanmış oturumdan alır, gönderilen `FormData` içeriğini doğrular, sunucu tarafındaki veri erişim katmanına yazar ve liste rotasını yeniden doğrular. Sözleşmede gizli bir `userId` alanı yoktur.

Form sonucu ve bekleme durumu için React'in `useActionState` hook'u kullanılır. Aynı rotanın permalink olarak verilmesi, Client Component hydrate olmadan yapılan gönderimi de destekler. Bu davranışlar [Next.js formlar rehberi](https://github.com/vercel/next.js/blob/v16.4.5/docs/01-app/02-guides/forms.mdx) ve [React `useActionState` başvuru belgesinde](https://react.dev/reference/react/useActionState) açıklanır.

## 📋 Gereksinimler

- React 19 kullanan Next.js 16.4.5 App Router uygulaması ve çalışan bir sunucu runtime’ı.
- Sunucu tarafında kullanılabilen `auth()` fonksiyonu sunan bir kimlik doğrulama sağlayıcısı. Doğrulanmış oturum kararlı kullanıcı kimliğini içermeli; aşağıdaki adaptör bunu runtime’da kontrol eder.
- `supportRequest.create` işlemi bulunan sunucu tarafı `db` istemcisi ve `ownerId`, `subject`, `message` alanlarına sahip `SupportRequest` modeli.
- Uygulamaya Zod ekleyin:

```bash
pnpm add zod
```

Veritabanı ve kimlik sağlayıcıları uygulamaya özgü olduğundan örnek, mevcut kurulumlarını `auth()` ve `db` arkasında tutar. Bu iki importu uygulamanızın kullandığı sağlayıcıya uyarlayın. Server Action’lar çalışan bir Next.js sunucusuna ihtiyaç duyar; `output: 'export'` ile üretilen statik dışa aktarımdan çalıştırılamaz. Ayrıntılar için [statik dışa aktarım sınırlamalarına](https://nextjs.org/docs/app/guides/static-exports) bakın.

Aşağıdaki yollar `@/` takma adının proje kökünü gösterdiğini varsayar: şemayı, durumu ve oturum adaptörünü `lib/` altına; action'ı `app/actions.ts`, formu `app/ui/support-request-form.tsx`, sayfayı `app/support-requests/new/page.tsx` konumuna koyun. Sağlayıcıya özgü `auth.ts`, `lib/db.ts`, oturum açma ve destek talebi listesi route'ları bu örnekte verilmez; bunları kendiniz sağlayın. `@/` takma adı `src/` gösteriyorsa yolları buna göre uyarlayın.

## 🛠️ Adım 1: Şemayı ve serileştirilebilir form durumunu tanımlayın

Doğrulama kurallarını sunucu tarafındaki şema modülünde tutun. Zod `safeParse`, hata fırlatmadan ayrıştırılmış veriyi veya yapılandırılmış sorunları döndürür; böylece action alan hatalarını serileştirilebilir bir durum nesnesi olarak iletebilir. Kalıcı depolamaya yalnızca bu şemadan geçen ve trim edilmiş değerler gönderilir.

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

`useActionState`, önceki durumu action’a ilk argüman olarak verir; bu yüzden onunla eşleşen bir durum tipi tanımlayın. Bu nesneyi string ve dizilerle sınırlayın; sunucu/istemci sınırından geçer ve serileştirilebilir olmalıdır.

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

## 🛠️ Adım 2: Sunucuda doğrulayın, yetkilendirin ve sonra mutation yapın

Action’ı `'use server'` direktifiyle işaretlenmiş bir modüle koyun. Aşağıdaki küçük oturum adaptörü uygulamanın mevcut `auth()` entegrasyonunu kullanır ve eksik ya da bozuk kullanıcı kimliğini reddeder. Sağlayıcınız `user.id` alanını varsayılan olarak sunmuyorsa bunu form alanından kabul etmek yerine sunucu tarafındaki oturum callback’inde ekleyin.

```typescript filename="auth.ts"
import { auth } from '@/auth';

export async function getAuthenticatedUserId(): Promise<string | null> {
  const session = await auth();
  const userId = (session?.user as { id?: unknown } | undefined)?.id;

  return typeof userId === 'string' && userId.length > 0 ? userId : null;
}
```

Bu örnekte yetkilendirme politikası açıktır: oturum açmış her hesap kendi adına talep oluşturabilir, başka bir hesap adına oluşturamaz. Arayüz kapalı olsa bile `FormData` güvenilmezdir. Yalnızca beklenen iki anahtarı okuyun, yinelenen değerleri ve dosyaları reddedin; `ownerId` değerini yalnızca doğrulanmış oturumdan alın.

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

Kimlik kontrolü yazmadan önce, şema doğrulaması veritabanına yazmadan önce yapılır ve veritabanına oturumdan türetilen sahip gönderilir. Her veritabanı hatasını yakalayıp ham mesajını tarayıcıya döndürmeyin; beklenmeyen hatalar rota hata sınırına ulaşsın, ayrıntılar sunucuda kaydedilsin. [Next.js Server Actions güvenlik rehberi](https://github.com/vercel/next.js/blob/v16.4.5/docs/01-app/02-guides/server-actions.mdx), dışa aktarılan her action’ı herkese açık bir giriş noktası olarak ele alır ve yetkilendirmenin action içinde yapılmasını ister.

## 🛠️ Adım 3: Bekleme ve hata deneyimini oluşturun

Form, `useActionState` kullanacağı için bir Client Component’tir. Yerel HTML kısıtları tarayıcıda hızlı geri bildirim sağlar ama güvenilir doğrulama değildir. `aria-invalid`, `aria-describedby` ve sürekli bulunan canlı bölge; dönen hataları ve gönderim durumunu yardımcı teknolojilere aktarır.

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

`useActionState` hook’unun üçüncü dönüş değeri bekleme bayrağıdır. Permalink, bu aynı component’i ve action’ı render eden rotayla eşleşir; React’in hydrate öncesindeki gezinmede action sonucunu taşımasını sağlar. Ayrı bir submit button component’i bu duruma ihtiyaç duyarsa React'in [`useFormStatus`](https://react.dev/reference/react-dom/hooks/useFormStatus) hook’u da kullanılabilir; ancak hook formun içindeki bir alt component’te çağrılmalıdır.

React, action hata döndürmeden tamamlandığında kontrolsüz alanları sıfırlar; dönen doğrulama hatası da buna dahildir. Geçersiz gönderimde dönen değerler yeni varsayılanlar olur ve sıfırlama sırasında korunur; başarılı gönderimde boş varsayılanlar alanları temizler. Sıfırlamanın gönderimden sonraki düzenlemeleri ezmemesi için alanlar istek beklerken devre dışıdır.

## ▶️ Adım 4: Formu rotada gösterin ve akışı doğrulayın

Rotayı Server Component olarak bırakın. Daha iyi bir deneyim için anonim ziyaretçileri yönlendirebilirsiniz; ancak formu gizlemek yetkilendirme değildir ve action oturumu ayrıca kontrol etmelidir.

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

Uygulamayı başlatın ve oturum açtıktan sonra `/support-requests/new` rotasını açın:

```bash
pnpm dev
```

Rota HTTP 200 yanıtıyla açılmalıdır. Tarayıcıda ve veritabanında şu durumları kontrol edin:

| Test                                                       | Beklenen sonuç                                                                                |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Boş konu ya da 20 karakterden kısa mesaj gönderin          | Tarayıcı doğrulaması gönderimi engeller; action çalışmaz ve satır eklenmez.                   |
| Konuya beş boşluk, mesaja geçerli bir değer girin          | Tarayıcı gönderir; sunucu boşlukları kırpar ve satır eklemeden konu hatası döndürür.          |
| Oturum açıkken geçerli değerler gönderin                   | Oturumdaki kullanıcı ID’si `ownerId` olan tek satır eklenir; liste rotası yeniden doğrulanır. |
| Sahte `ownerId` veya yinelenen `subject` alanları gönderin | Sahiplik oturumdan alınır; beklenen alanların yinelenmesi doğrulamadan geçmez.                |
| Action’a doğrudan oturumsuz istek gönderin                 | Action yetkisiz durum döndürür ve hiçbir veri yazmaz.                                         |
| JavaScript’i kapatıp formu gönderin                        | Tarayıcı sunucuya gidip gelir; aynı rota dönen durumu gösterir.                               |

Kimlik doğrulama ve veritabanı adaptörlerini bağladıktan sonra uygulamanın standart kontrollerini çalıştırın:

```bash
pnpm run lint
pnpm run typecheck
pnpm build
```

Her komut başarılı çıkış koduyla tamamlanmalıdır. Üretim build’i ayrıca statik dışa aktarım gibi uyumsuz ayarları ve action sınırı hatalarını yakalamaya yardımcı olur.

## 🧪 Adım 5: Mutation sınırını güçlendirin

Zod, gönderilen alanların biçimini ve sınırlarını doğrular; kullanıcının bir kayda erişip erişemeyeceğine karar vermez. Bu kuralları action ve veri erişim katmanında koruyun:

- Güncelleme veya silme işlemlerinde hedef kaydı hem ID hem doğrulanmış sahip kullanıcı ID’siyle yükleyin. Arayüzde sahipliği kontrol edip sonra yalnızca ID ile güncelleme yapmayın.
- `ownerId`, `role`, fiyat, durum veya yetki bayraklarını gizli input’lardan kabul etmeyin. Bunları oturumdan ya da güvenilir sunucu verisinden türetin.
- Veritabanı kısıtlarını ikinci savunma katmanı olarak kullanın; herkese açık veya yüksek hacimli mutation’lara hız sınırı ekleyin.
- Küçük ve serileştirilebilir bir durum nesnesi döndürün. Veritabanı satırlarını, oturum token’larını, stack trace’i veya sağlayıcı hatalarını Client Component’e göndermeyin.
- Next.js, Server Action isteklerinde origin kontrolü yapar; bu koruma kimlik doğrulama, yetkilendirme veya doğrulamanın yerini tutmaz.

Tarayıcının `required`, `minLength` ve `maxLength` nitelikleri yalnızca kullanılabilirliği artırır. İstemci sayfayı açmadan POST isteği oluşturabilir; bu yüzden şema ve izin kontrolleri Server Action’da kalmalıdır. Zod’un güncel `safeParse` ve hata biçimi [temel kullanım rehberinde](https://zod.dev/basics), sunucu tarafındaki Data Access Layer sınırı ise [Next.js veri güvenliği rehberinde](https://github.com/vercel/next.js/blob/v16.4.5/docs/01-app/02-guides/data-security.mdx) anlatılır.

---

## 🏁 Sonuç

Bu form, aşamalı geliştirmeyi destekleyen React action durumunu sunucu tarafı şema doğrulamasıyla ve sahibini doğrulanmış oturumdan alan bir kayıt işlemiyle birleştirir. Üretime geçerken sonraki adım, aynı sahiplik kuralını her okuma/güncelleme sorgusunda uygulamak, ardından talep servisine hız sınırı ve veritabanı kısıtları eklemektir.
