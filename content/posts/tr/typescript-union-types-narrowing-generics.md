---
title: 'TypeScript Temelleri: Union Type, Narrowing ve Generics'
publishedDate: '2026-12-05'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'İlgili değerleri union type ile modelleyin, çalışma zamanında güvenle daraltın ve tekrar kullanılabilir fonksiyonlarda tür ilişkilerini generics ile koruyun.'
thumbnail: '/images/typescript-union-types-narrowing-generics-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'typescript'
    name: 'TypeScript'
    color: 'yellow'
  - id: 'react'
    name: 'React'
    color: 'cyan'
  - id: 'beginner-guide'
    name: 'Başlangıç Rehberi'
    color: 'pink'
---

Bir değer, güvenliğini kaybetmeden birden fazla geçerli biçimde bulunabildiğinde TypeScript çok daha kullanışlı olur. Bu rehberde küçük bir arama sonucu akışı kurarak union type’ların bu biçimleri nasıl tanımladığını, narrowing’in doğru biçimi nasıl seçtiğini ve generics’in tekrar kullanılabilir yardımcı fonksiyonlardaki tür ilişkilerini nasıl koruduğunu göreceğiz.

## 🌟 Gerçek alternatifleri tür güvenliğini kaybetmeden tanımlayın

Union type, bir değerin kitap sonucu veya yazar sonucu gibi bilinen bir kümenin üyelerinden biri olduğunu söyler. Narrowing, belirli bir üyenin varlığını anlamak için çalışma zamanında kontroller yapar; böylece yalnızca o üyeye ait alanlara erişilebilir. Generics ise fonksiyonun farklı türlerle çalışmasını sağlarken girdiler ve çıktılar arasındaki bağlantıyı korur.

Bir arama yanıtını modelleyecek, tüm varyantları ele alacak, bilinmeyen girdiyi doğrulayacak ve generic koleksiyon/API sonucu yardımcıları ekleyeceğiz. Aynı fikirler React prop’larında, component durumlarında ve servislerden gelen verilerde işe yarar: geçerli durumları görünür kılar, hatalı varsayımların geliştirme sırasında fark edilmesini sağlar. Tür açıklamaları gelen JSON’u çalışma zamanında doğrulamaz; bu nedenle örnekte veri sınırında küçük bir ayrıştırıcı da bulunuyor.

## 📋 Gereksinimler

- Terminalde kullanılabilir Node.js ve TypeScript derleyicisi. `node --version` ve `tsc --version` komutları yüklü sürümleri yazdırmalıdır.
- `src` klasörü oluşturup aşağıdaki dosyaları kaydedebileceğiniz bir çalışma dizini.
- JavaScript nesneleri, fonksiyonları ve `if` ifadeleri hakkında temel bilgi. Örnekler sade TypeScript’tir ve React kodunda da kullanılabilir; React paketine gerek yoktur.

Kod parçaları TypeScript Handbook’daki [union type](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html#union-types), [narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html) ve [generics](https://www.typescriptlang.org/docs/handbook/2/generics.html) açıklamalarını temel alır.

## 🛠️ Adım 1: Arama sonuçlarını union type olarak modelleyin

`src/search.ts` dosyasını oluşturun. Her nesnede string literal değer taşıyan bir `kind` alanı bulunur. Bu alan discriminant’tır: varyantı tanımlar ve TypeScript’in yalnızca o varyanta ait alanları sunmasını sağlar. Sonuç, bazı alanları isteğe bağlı olan bir nesneden daha açıklayıcıdır; böyle bir nesnede kitap sonucunun başlığı yanlışlıkla eksik olabilir veya yazarla ilgisiz kitap verileri aynı yerde tutulabilir.

```typescript filename="search.ts"
export type SearchResult =
  | { kind: 'book'; id: string; title: string; isbn: string }
  | { kind: 'author'; id: string; name: string; bookCount: number };

export function formatResult(result: SearchResult): string {
  if (result.kind === 'book') {
    return `${result.title} (ISBN ${result.isbn})`;
  }

  return `${result.name}: ${result.bookCount} books`;
}
```

`if` bloğunun dışında derleyici `result` değerinin hâlâ `SearchResult` olduğunu bilir. Bu nedenle `result.title` okumak hata verir: yazar sonuçlarında bu alan yoktur. Kitap dalındaki literal karşılaştırması türü kitap biçimine daraltır. Bu aynı zamanda yararlı bir tasarım işaretidir. İki değerin alanları ve davranışları farklıysa her alanı isteğe bağlı yapmak yerine onları ayrı alternatifler olarak tanımlayın.

## 🛠️ Adım 2: Varyantları daraltın ve switch’i eksiksiz hale getirin

Union genişledikçe `switch` her desteklenen durumu görünür kılar. `assertNever` yardımcısını ekleyin ve `src/search.ts` içindeki `formatResult` fonksiyonunu aşağıdaki sürümle değiştirin. Varsayılan dal yalnızca mümkün değeri olmayan `never` türünü kabul eder. `SearchResult` türüne yeni bir üye ekleyip karşılığını unutursanız derleyici bu dalda hata verir.

```typescript filename="search.ts"
export type SearchResult =
  | { kind: 'book'; id: string; title: string; isbn: string }
  | { kind: 'author'; id: string; name: string; bookCount: number };

function assertNever(value: never): never {
  throw new Error(`Unexpected search result: ${JSON.stringify(value)}`);
}

export function formatResult(result: SearchResult): string {
  switch (result.kind) {
    case 'book':
      return `${result.title} (ISBN ${result.isbn})`;
    case 'author':
      return `${result.name}: ${result.bookCount} books`;
    default:
      return assertNever(result);
  }
}
```

Çalışma zamanı kontrolü ile tür kontrolünün görevi farklıdır. `switch` gerçekten gelen değerleri işler; eksiksizlik kontrolü ise tanımlı union’daki değişikliklerin gözden kaçmasını zorlaştırır. TypeScript’in [narrowing rehberi](https://www.typescriptlang.org/docs/handbook/2/narrowing.html#discriminated-unions), literal discriminant’ların union üyelerini nasıl daralttığını açıklar. İki varyantlı bir union için `if`/`else` yeterli olabilir; eksik bir durumun yanıltıcı sonuç üretmesi mümkünse `never` kontrolünü ekleyin.

## 🧪 Adım 3: Bilinmeyen veriyi union olarak kullanmadan önce doğrulayın

Statik türler, ağ yanıtının `SearchResult` biçiminde olduğunu kanıtlayamaz. Dış girdiyi `unknown` olarak alın, şeklini kontrol edin ve her gerekli alan doğrulandıktan sonra türü belirli bir değer oluşturun. `src/parse-search-result.ts` dosyasını ekleyin:

```typescript filename="parse-search-result.ts"
import type { SearchResult } from './search';

export function parseSearchResult(value: unknown): SearchResult | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const record = value as Record<string, unknown>;

  if (
    record.kind === 'book' &&
    typeof record.id === 'string' &&
    typeof record.title === 'string' &&
    typeof record.isbn === 'string'
  ) {
    return {
      kind: 'book',
      id: record.id,
      title: record.title,
      isbn: record.isbn,
    };
  }

  if (
    record.kind === 'author' &&
    typeof record.id === 'string' &&
    typeof record.name === 'string' &&
    typeof record.bookCount === 'number' &&
    Number.isInteger(record.bookCount) &&
    record.bookCount >= 0
  ) {
    return {
      kind: 'author',
      id: record.id,
      name: record.name,
      bookCount: record.bookCount,
    };
  }

  return null;
}
```

`Record<string, unknown>` türüne dönüşüm, yalnızca girdinin null olmayan bir nesne olduğu doğrulandıktan sonra güvenli alan erişimi sağlar. Her alanın kontrolü tamamlanana kadar türü `unknown` kalır; tüm payload’ı `SearchResult` olarak dönüştürmek yerine dönüş nesnesi doğrulanmış değerlerden oluşturulur. Hatalı kayıt, desteklenmeyen `kind` veya negatif/tamsayı olmayan yazar kitap sayısı `null` döndürür. Daha büyük şemalarda çalışma zamanı doğrulama kütüphanesi tekrarlanan kontrolleri azaltabilir, ancak veri sınırında doğrulama yine gereklidir.

## 🛠️ Adım 4: Girdi ve çıktı türlerini generics ile koruyun

`src/collections.ts` dosyasını oluşturun. Generic fonksiyon, değerleri `any` türüne düşürmeden veya bilgiyi kaybetmeden herhangi bir eleman türüyle çalışıp aynı türü döndürebilir. `getProperty` üzerindeki `keyof` kısıtı, anahtarı verilen nesnede bulunan bir alanla sınırlar; `T[K]` ise karşılık gelen değerin türünü tanımlar.

```typescript filename="collections.ts"
export function first<T>(values: readonly T[]): T | undefined {
  return values[0];
}

export function getProperty<T, K extends keyof T>(value: T, key: K): T[K] {
  return value[key];
}
```

Derleyici `T` türünü argümandan çıkardığı için çağrılarda genellikle tür parametresi yazmanız gerekmez. Boş dizinin ilk elemanı olmadığından `first`, `T | undefined` döndürür. `getProperty` geçerli bir alan adını kabul edip o alanın gerçek türünü verir: kitabın `title` alanını istemek `string`, `bookCount` alanını istemek `number` üretir. Nesnede bulunmayan `publisher` gibi bir anahtar reddedilir. Handbook’daki [generic fonksiyonlar](https://www.typescriptlang.org/docs/handbook/2/generics.html#generic-functions) ve [keyof tür operatörü](https://www.typescriptlang.org/docs/handbook/2/keyof-types.html) bölümlerine bakın.

## 🛠️ Adım 5: Generic ile discriminated union’ı birlikte kullanın

Bir API sonucunun veriyi taşıyan başarı durumu ve mesaj taşıyan hata durumu vardır. Başarı verisinin türü değişebilir; sonucu generic yaparken duruma özgü alanları açık bırakın. `src/api-result.ts` dosyasını ekleyin:

```typescript filename="api-result.ts"
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string };

export function unwrap<T>(result: ApiResult<T>): T {
  if (result.ok) {
    return result.data;
  }

  throw new Error(result.error);
}
```

`ok` değeri `true` olduğunda narrowing, `data` alanına erişim sağlar ve `T` türünü korur. Diğer dalda TypeScript sonucun `error` metni taşıdığını bilir. Böylece `ApiResult<SearchResult[]>` hem durum bilgisini hem de başarılı yanıtın tam türünü fonksiyon boyunca korur. Bu yaklaşım, `data` ve `error` alanlarını isteğe bağlı bırakan generic bir sonuçtan daha kolay anlaşılır; isteğe bağlı alanlar ikisinin de eksik veya aynı anda mevcut olduğu durumlara izin verir.

## ▶️ Adım 6: Örneği çalıştırın ve derleyiciyi kontrol edin

Yardımcıları bir araya getirmek için `src/demo.ts` dosyasını oluşturun. Ham payload bilerek `unknown` türündedir. Demo, ayrıştırma başarısız olursa durur; ardından sonucu generic API türüne sarar. Son alan erişimi, sonuç kitap olarak daraltıldıktan sonra yapılır.

```typescript filename="demo.ts"
import { formatResult, type SearchResult } from './search';
import { parseSearchResult } from './parse-search-result';
import { first, getProperty } from './collections';
import { unwrap, type ApiResult } from './api-result';

const payload: unknown = {
  kind: 'book',
  id: 'b-1',
  title: 'Refactoring',
  isbn: '9780201485677',
};

const parsed = parseSearchResult(payload);
if (!parsed) {
  throw new Error('Invalid search payload');
}

const results: SearchResult[] = [parsed, { kind: 'author', id: 'a-1', name: 'Martin Fowler', bookCount: 12 }];
const response: ApiResult<SearchResult[]> = { ok: true, data: results };
const firstResult = first(unwrap(response));

if (firstResult) {
  console.log(formatResult(firstResult));
}

const book = results.find(result => result.kind === 'book');
if (book?.kind === 'book') {
  console.log(getProperty(book, 'title'));
}
```

Proje kökünden tüm örneği tür denetiminden geçirin:

```bash
tsc --ignoreConfig --strict --noEmit src/demo.ts
```

Derleyici `0` çıkış koduyla bitmeli ve tanı mesajı yazmamalıdır. `demo.ts` diğer dosyaları import ettiği için bu komut beş modülün tümünü kontrol eder. TypeScript 6, `tsconfig.json` bulunan bir dizinde açık dosya argümanlarıyla çalıştırıldığında hata verir; `--ignoreConfig` burada gösterilen seçeneklerle yalıtılmış bir denetim yapar. Ayrıntı için resmi [TypeScript 6.0 sürüm notlarına](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-6-0.html#specifying-command-line-files-when-tsconfigjson-exists-is-now-an-error) bakın. Daha eski derleyici sürümlerinde bu seçeneği kaldırın veya örneği `tsconfig.json` içermeyen bir dizinde çalıştırın. Oluşan JavaScript’i projeye yazmadan çalıştırmak için geçici bir dizine derleyin:

```bash
out_dir="$(mktemp -d)"
tsc --ignoreConfig --strict --target ES2022 --module commonjs --outDir "$out_dir" src/demo.ts
node "$out_dir/demo.js"
```

Çıktı önce `Refactoring (ISBN 9780201485677)`, ardından `Refactoring` olmalıdır. `SearchResult` türüne yeni bir `kind` ekleyip karşılık gelen case’i eklemezseniz strict kontrol `assertNever(result)` satırını göstermelidir. Bu kontrolden sonra union’ı yeniden ele alınmış hâline getirin. Bu doğrulamalar örneklerde tanımlanan davranışı kontrol eder; gerçek servis yanıtı veya uygulama davranışı için testlerin yerini tutmaz.

---

## 🏁 Sonuç

Union type’lar izin verilen alternatifleri açık eder, narrowing çalışma zamanı kontrollerini güvenli alan erişimine bağlar, generics ise tekrar kullanılabilir kodda tür ilişkilerini korur. Arama akışı, dış verinin girdiği yerde çalışma zamanı ayrıştırması yapar ve bu güvenceleri yardımcı fonksiyonlar boyunca sürdürür. Bu yaklaşımı üretimde kullanmadan önce hatalı payload’lar ve her union varyantı için test ekleyin, gerçek API sözleşmesini veri sınırında doğrulayın.
