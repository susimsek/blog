---
title: Next.js Parallel ve Intercepting Routes ile Modal Navigasyonu
publishedDate: '2026-09-23'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
summary: >-
  Galeri navigasyonunda modal olarak açılan, doğrudan ziyaretlerde tam sayfa
  çalışan ve route durumuyla düzgün kapanan paylaşılabilir bir fotoğraf detayı
  oluşturun.
thumbnail: /images/nextjs-parallel-intercepting-routes-modal-thumbnail.webp
topics:
  - id: nextjs
    name: Next.js
    color: red
---

Yalnızca component state'ine bağlı bir modalın paylaşılabilir URL'si olmaz ve sayfa yenilenince kaybolur. Bu eğitimde aynı fotoğraf URL'sinin galeri üzerinde modal veya bağımsız sayfa olarak açılması için parallel route slot'u ile intercepting route'u birleştireceğiz.

## 🌟 Route Çifti Nasıl Çalışır?

`@modal` klasörü üst layout'ta isimli bir slot oluşturur, `(.)photos` ise yumuşak navigasyon sırasında aynı seviyedeki bir route'u yakalar. Fotoğraf bağlantısına tıklanınca modalın arkasında galeri kalır; URL doğrudan açılır veya yenilenirse tam fotoğraf sayfası render edilir. Bu desen Next.js sunucu çalışma ortamı gerektirir: Intercepting Routes `output: 'export'` ile desteklenmez. Ayrıntılar için [Parallel Routes rehberine](https://nextjs.org/docs/app/api-reference/file-conventions/parallel-routes), [Intercepting Routes rehberine](https://nextjs.org/docs/app/api-reference/file-conventions/intercepting-routes) ve [statik dışa aktarım kısıtlarına](https://nextjs.org/docs/app/guides/static-exports) bakın.

## 📋 Gereksinimler

- Sunucu çalışma ortamına dağıtılmış Next.js 16 App Router projesi ve Node.js.
- TypeScript, React ve dinamik route'lar hakkında temel bilgi.
- Küçük bir yerel fotoğraf kataloğu ve `public/gallery/` altında saklanan görseller.

Veritabanı veya harici API olmadan route davranışını sınayabilmek için örnekte yerel veri kullanılır.

## 🛠️ Adım 1: Route Ağacını Oluşturun

Bu dosyaları `app/` altında ekleyin. `@modal` slot'u URL'nin parçası olmaz; `(.)photos` aynı route seviyesindeki `photos` segment'ini yakalar.

```text
app/
├── layout.tsx
├── lib/
│   └── photos.ts
├── ui/
│   ├── photo-detail.tsx
│   ├── photo-modal.tsx
│   └── photo-modal.module.css
├── photos/
│   ├── page.tsx
│   └── [id]/
│       └── page.tsx
└── @modal/
    ├── default.tsx
    ├── page.tsx
    ├── [...catchAll]/
    │   └── page.tsx
    └── (.)photos/
        └── [id]/
            └── page.tsx
```

İki route sayfasında da aynı fotoğraf detay component'ini kullanın. Modal kabuğunu içerikten ayırmak, içeriğin Server Component olarak kalmasını sağlar.

## 🛠️ Adım 2: Fotoğraf Kataloğu ve Galeri Ekleyin

Güvenilir bir yerel katalog oluşturun ve route kimliklerini bu katalogda arayın. Bilinmeyen kimlikte `undefined` döner; böylece her sayfa kullanıcı girdisinden dosya yolu üretmek yerine Next.js `notFound()` fonksiyonunu kullanabilir.

```typescript filename="photos.ts"
export type Photo = {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
};

export const photos: Photo[] = [
  {
    id: 'lake',
    title: 'Morning at the lake',
    description: 'Mist lifting above a quiet mountain lake.',
    imageUrl: '/gallery/lake.jpg',
  },
  {
    id: 'forest',
    title: 'Forest path',
    description: 'A trail crossing a green woodland.',
    imageUrl: '/gallery/forest.jpg',
  },
];

export function getPhoto(id: string): Photo | undefined {
  return photos.find(photo => photo.id === id);
}
```

Kataloğu sıradan Next.js bağlantıları olarak gösterin. Bu sayfadan yapılan yumuşak navigasyon yakalanabilir; URL kopyalanır veya yenilenirse tam route kullanılır.

```tsx filename="page.tsx"
import Image from 'next/image';
import Link from 'next/link';
import { photos } from '../lib/photos';

export default function PhotosPage() {
  return (
    <main>
      <h1>Photo gallery</h1>
      <ul>
        {photos.map(photo => (
          <li key={photo.id}>
            <Link href={'/photos/' + photo.id}>
              <Image src={photo.imageUrl} alt={photo.title} width={600} height={400} />
              <span>{photo.title}</span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
```

Eşleşen görselleri `public/gallery/lake.jpg` ve `public/gallery/forest.jpg` konumlarına koyun. Modal gösterilse de bağlantılar `/photos/lake` gibi kanonik URL'lere gider.

## 🛠️ Adım 3: Tam Sayfa Detay Route'unu Oluşturun

Yeniden kullanılabilir, sunucuda oluşturulan bir detay component'i hazırlayın. Component çözülmüş bir fotoğraf alır ve hem doğrudan ziyarette hem de yakalanmış navigasyonda aynı işaretlemeyi kullanır.

```tsx filename="photo-detail.tsx"
import Image from 'next/image';
import type { Photo } from '../lib/photos';

export function PhotoDetail({ photo }: { photo: Photo }) {
  return (
    <article>
      <h1 id="photo-title">{photo.title}</h1>
      <Image src={photo.imageUrl} alt={photo.title} width={1200} height={800} />
      <p>{photo.description}</p>
    </article>
  );
}
```

Normal dinamik sayfa, tam sayfa navigasyonun gösterdiği içeriktir. Next.js 16'da route parametreleri asenkron gelir; fotoğrafı aramadan önce `params` değerini await edin.

```tsx filename="page.tsx"
import { notFound } from 'next/navigation';
import { getPhoto } from '../../lib/photos';
import { PhotoDetail } from '../../ui/photo-detail';

export default async function PhotoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const photo = getPhoto(id);
  if (!photo) notFound();

  return <PhotoDetail photo={photo} />;
}
```

`/photos/lake` adresine doğrudan istek geldiğinde ziyaretçi arkasında galeri olmadan tam fotoğraf sayfasını görmelidir.

## 🛠️ Adım 4: Modal Slot'unu ve Yakalamayı Ekleyin

İsimli slot'u root layout'a geçirin ve tam sayfa yüklemede eşleşmeyen slot için varsayılan içerik tanımlayın. Catch-all sayfa, fotoğraf dışında bir route'a geçişte `null` döndürür; böylece daha önce açık olan modal ekranda kalmaz.

```tsx filename="layout.tsx"
import type { ReactNode } from 'react';

export default function RootLayout({ children, modal }: { children: ReactNode; modal: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        {modal}
      </body>
    </html>
  );
}
```

Slot'un varsayılan ve eşleşen sayfaları bilerek küçük tutulur. İlk örneği `app/@modal/default.tsx` konumuna, ikinci örneği hem `app/@modal/page.tsx` hem de `app/@modal/[...catchAll]/page.tsx` konumuna koyun. `[...catchAll]` `/` ile eşleşmediği için ayrı root sayfası gereklidir.

```tsx filename="default.tsx"
export default function DefaultModalSlot() {
  return null;
}
```

```tsx filename="page.tsx"
export default function ClearModalSlot() {
  return null;
}
```

Yakalanan sayfa aynı katalog kaydını çözer ve sunucuda oluşturulmuş içeriği Client Component modalına sarar.

```tsx filename="page.tsx"
import { notFound } from 'next/navigation';
import { getPhoto } from '../../../lib/photos';
import { PhotoModal } from '../../../ui/photo-modal';
import { PhotoDetail } from '../../../ui/photo-detail';

export default async function InterceptedPhotoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const photo = getPhoto(id);
  if (!photo) notFound();

  return (
    <PhotoModal>
      <PhotoDetail photo={photo} />
    </PhotoModal>
  );
}
```

Arka planı galeri üzerini kaplayacak biçimde tasarlayın; dar ekranlarda detay paneli kendi içinde kaydırılabilsin.

```text filename="photo-modal.module.css"
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: grid;
  place-items: center;
  padding: 1rem;
  background: rgb(0 0 0 / 72%);
}

.dialog {
  position: relative;
  width: min(48rem, 100%);
  max-height: calc(100vh - 2rem);
  overflow: auto;
  padding: 1.5rem;
  border-radius: 8px;
  background: white;
}

.close {
  position: sticky;
  top: 0;
  display: block;
  margin-left: auto;
}
```

Client wrapper, overlay'i kapatmak için normal bir bağlantı kullanabilir. Açılış yerel state değişikliği değil navigasyon olduğu için tarayıcının geri ve ileri düğmeleri de fotoğraf URL'sini izler.

```tsx filename="photo-modal.tsx"
'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import styles from './photo-modal.module.css';

export function PhotoModal({ children }: { children: ReactNode }) {
  return (
    <div className={styles.backdrop}>
      <section className={styles.dialog} role="dialog" aria-labelledby="photo-title">
        <Link className={styles.close} href="/photos">
          Close photo
        </Link>
        {children}
      </section>
    </div>
  );
}
```

:::warning
Bu örnek route davranışını gösterir; erişilebilir bir modal değildir, çünkü klavye odağı arka plana ulaşabilir. Arka plan etkisizleştirilmediği için `aria-modal="true"` bilerek kullanılmamıştır. Modal olarak kullanmadan önce arka planı etkisizleştiren, odağı içeri taşıyıp tutan, kapanınca geri veren ve Escape desteği sağlayan erişilebilir bir dialog uygulaması kullanın.
:::

## 🧪 Adım 5: Yumuşak ve Doğrudan Navigasyonu Sınayın

Uygulamayı Node.js sunucu dağıtımıyla çalıştırıp şu durumları kontrol edin:

- `/photos` adresinde fotoğraf seçin. Dialog açıkken URL `/photos/lake` olmalı ve arka planda galeri görünmelidir.
- Tarayıcının geri düğmesini kullanın. Dialog kapanmalı, galeri açık kalmalıdır.
- İleri düğmesini kullanın. Fotoğraf dialog'u yeniden açılmalıdır.
- `/photos/lake` adresini yeni sekmede açın veya sayfayı yenileyin. Overlay olmadan tam detay sayfası görünmelidir.
- “Close photo” bağlantısını seçin. `/photos` için catch-all slot overlay'i kapatmalıdır. Uygulamanıza `/` bağlantısı eklerseniz slot'un root sayfası da overlay'i kapatmalıdır.

Proje `output: 'export'` kullanıyorsa bu deseni orada etkinleştirmeyin: Next.js, Intercepting Routes'u statik dışa aktarımda desteklenmeyen özellikler arasında listeler. Eğitim için sunucu dağıtımı kullanın veya route yakalamaya bağlı olmayan client-side dialog oluşturun.

---

## 🏁 Sonuç

Fotoğraf URL'si artık iki kullanışlı görünüm sunuyor: galeri navigasyonunda bağlamı koruyan modal ve doğrudan ziyaretlerde tam sayfa. Üretim öncesinde odak yönetimi ile klavye testleri ekleyin, bulunamayan fotoğraf davranışını doğrulayın ve statik dışa aktarım Intercepting Routes çalıştıramadığı için Next.js runtime'ına dağıtın.
