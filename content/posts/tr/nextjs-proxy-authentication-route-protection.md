---
title: 'Next.js 16’da Kimlik Doğrulama: Proxy Matcher ve Sunucu Tarafı Yetkilendirme'
publishedDate: '2026-08-27'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-04'
summary: 'Next.js 16 rotalarını Auth.js ve proxy.ts ile koruyun; kimliği ve sahiplik kontrollerini Server Component’lerde, veri erişim katmanında, Route Handler’larda ve Server Action’larda tekrarlayın.'
thumbnail: '/images/nextjs-proxy-authentication-route-protection-thumbnail.webp'
readingTime: '13 min read'
topics:
  - id: 'nextjs'
    name: 'Next.js'
    color: 'red'
  - id: 'security'
    name: 'Güvenlik'
    color: 'yellow'
---

Kimlik doğrulama, ziyaretçiyi bir sayfadan uzak tutabilir; ancak sayfa, o sayfanın verisine ulaşmanın tek yolu değildir. Bu eğitimde hızlı yönlendirmeler için Next.js 16’nın `proxy.ts` kuralıyla Auth.js kullanacağız; ardından sunucu tarafındaki kodda kimliği ve erişim yetkisini yeniden doğrulayacağız. Örnek GitHub OAuth ve ortam değişkenleriyle yönetilen bir yönetici izin listesi kullanır; kendi kriptografisini uygulamaz.

## 🌟 Neler Kuracağız

İstek akışında birbirinden ayrı iki kontrol bulunur. Proxy, Auth.js oturumunu okuyup korunan rotalar oluşturulmadan önce oturum açmamış istekleri yönlendirir. Server Component’ler, veri erişim katmanı, Route Handler’lar ve Server Action’lar da herhangi bir veriyi döndürmeden veya değiştirmeden önce oturumu bağımsız olarak doğrular. Proxy erken bir kapıdır; özel veriler için yetkilendirme sınırı değildir.

Örnek ayrıca `/admin` erişimini yapılandırılmış GitHub hesap kimlikleriyle sınırlar ve zararsız bir pano görünüm tercihini kaydeder. Tercih çerezi erişim izni vermek için kullanılmaz.

## 📋 Gereksinimler

- TypeScript kullanan bir Next.js 16 App Router projesi ve Node.js.
- Bir GitHub OAuth App. Yerel geliştirme için callback URL’sini `http://localhost:3000/api/auth/callback/github` olarak ayarlayın.
- Her yönetici için sunucu tarafında kullanılacak GitHub hesap kimliği. Pano örneği, oturum açan hesabın imzalı oturumdan gelen kimliğini gösterir; bunu izin listesine ekleyebilirsiniz.
- Terminal erişimi ve projeye paket ekleme yetkisi.

## 🛠️ Adım 1: Auth.js’i Kurun ve GitHub OAuth’u Kaydedin

Auth.js’in Next.js kurulum rehberinde kullanılan güncel paketi yükleyin. CLI, `AUTH_SECRET` değerini üretir; yerel geliştirmede `.env.local` dosyasında, üretimde ise dağıtım ortamının gizli bilgi yöneticisinde tutun.

```bash
pnpm add next-auth@beta
npx auth secret
```

Bir GitHub OAuth App oluşturup yerel callback URL’sini tam olarak `http://localhost:3000/api/auth/callback/github` ayarlayın. İstemci bilgilerini ve yönetici kimliklerini `.env.local` dosyasına ekleyin. Birden fazla sayısal GitHub hesap kimliğini virgülle ayırın; bu değerleri `NEXT_PUBLIC_*` değişkenlerine koymayın veya dosyayı commit etmeyin.

```text filename=".env.local"
AUTH_SECRET="generated-by-the-auth-cli"
AUTH_GITHUB_ID="your-github-oauth-client-id"
AUTH_GITHUB_SECRET="your-github-oauth-client-secret"
ADMIN_GITHUB_IDS="12345678,87654321"
```

Auth.js; kurulum komutunu, sağlayıcı değişkenlerini ve callback rotasını [Next.js kurulum rehberinde](https://authjs.dev/getting-started/installation?framework=Next.js) ve [GitHub sağlayıcı rehberinde](https://authjs.dev/guides/configuring-github) açıklar.

## 🛠️ Adım 2: Auth.js’i ve Oturum Kimliğini Yapılandırın

`auth.ts` dosyasını proje köküne veya projede `src` dizini varsa `app` ile aynı düzeye yerleştirin. Bir adapter yapılandırılmadığında örnek, Auth.js’in şifrelenmiş JWT oturum stratejisini açıkça kullanır. Callback, GitHub ile girişte sağlayıcı hesap kimliğini token'a kopyalar; sonraki isteklerde doğrulanan bu değer sunucu tarafındaki kimlik kontrolleri için oturuma aktarılır.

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

Auth.js oturumda varsayılan olarak bir kimlik sunmaz; bu nedenle TypeScript modül genişletmesini ekleyin. Bu yalnızca derleme zamanı tiplerini değiştirir; değeri çalışma zamanında dolduran, yukarıdaki callback’lerdir.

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

Auth.js uç noktalarını App Router Route Handler üzerinden açın. Bu, GitHub OAuth için yapılandırdığınız callback URL’sidir.

```typescript filename="route.ts"
import { handlers } from '@/auth';

export const { GET, POST } = handlers;
```

Bu dosyayı `app/api/auth/[...nextauth]/route.ts` konumuna kaydedin.

Auth.js’in [oturum stratejileri belgesi](https://authjs.dev/concepts/session-strategies), bu kurulumda kullanılan şifreli `HttpOnly` JWT çerezini açıklar. [Oturumu genişletme rehberinde](https://authjs.dev/guides/extending-the-session) callback örneği bulunur. `account.providerAccountId` yerine `user.id` kullanmayın: adapter olmadığında Auth.js GitHub kimliği yerine kendi kullanıcı kimliğini üretebilir. Geçerli GitHub kimliği bulunmayabileceği için oturum türünde ID isteğe bağlıdır; aşağıdaki kontroller böyle oturumları reddeder. Eski kimlikle oluşturulan oturumlarda yeniden giriş gerekir. Başka bir sağlayıcı eklenirse tüm kimlikleri GitHub'a ait varsaymak yerine sağlayıcıyı da kimliğe dahil edin. Uygulama koduna açtığınız oturum alanlarına sağlayıcı erişim token’larını veya başka gizli bilgileri koymayın.

## 🛠️ Adım 3: GitHub ile Giriş Sayfası Ekleyin

`app/login/page.tsx` dosyasını oluşturun. Auth.js’in `signIn` yardımcısı, bir Server Action içinden OAuth akışını başlatır ve başarılı girişten sonra tarayıcıyı korunan panoya döndürür.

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

Buradaki server action, OAuth alışverişini Auth.js’e bırakır. Parola okumaz, token üretmez ve hesabın hangi özel kayıtlara erişeceğine karar vermez.

## 🛠️ Adım 4: Proxy Matcher ve Erken Yönlendirmeleri Ekleyin

Yönetici izin listesini sunucu tarafında kalan bir modülde tutun. GitHub kimlikleri gizli bilgi değildir; yetkilendirme, doğrulanmış oturum kimliğinin bu sunucu tarafı yapılandırmayla karşılaştırılmasıyla yapılır.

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

Next.js 16’da `middleware.ts` yerine `proxy.ts` kullanılır. Doğrulanmış oturumun istek üzerinde bulunması için Auth.js ile sarmalanmış, adlandırılmış bir `proxy` işlevi dışa aktarın. Matcher tasarım gereği sabittir ve kontrolü yalnızca korunan sayfa rotalarıyla sınırlar.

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

Yukarıdaki giriş sayfası, başarılı oturum açma sonrasında kullanıcıyı özellikle `/dashboard` rotasına gönderir. Kaydedilmiş `callbackUrl` değerine dönmek istiyorsanız, `signIn` işlevine vermeden önce bunun aynı siteye ait bir yol olduğunu doğrulayın. Harici bir yönlendirme hedefini doğrudan kabul etmeyin. Next.js, [Proxy kuralını ve matcher kurallarını](https://nextjs.org/docs/app/api-reference/file-conventions/proxy); Auth.js ise [Proxy sarmalama yöntemini](https://authjs.dev/getting-started/session-management/protecting) belgeler. Veritabanı sorgularını burada çalıştırmayın: Proxy önceden getirilen isteklerde de çalışabileceğinden kontrolü hızlı tutun.

Yönetici izin listesinde olmayan, fakat oturum açmış kullanıcılar için basit bir hedef ekleyin. Bu rota matcher dışında kaldığı için yönlendirme döngüsü oluşmaz.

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

Bu bileşeni `app/forbidden/page.tsx` konumuna kaydedin.

## 🛠️ Adım 5: Veri Katmanında ve Server Component’lerde Yetkilendirin

:::warning
Okumalar için kalıcı sınır veri erişim katmanıdır (DAL). Bu katman `auth()` işlevini kendisi çağırır, uygulamanın kullanacağı küçük bir DTO döndürür ve yönetici politikasını yeniden denetler. Server Component’ler, Proxy’den geçilmiş olmasını yetkilendirme kanıtı saymak yerine özel veriyi bu katmandan yüklemelidir.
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

Dashboard Server Component’i, Proxy URL’yi eşleştirmiş olsa bile DAL’i çağırır. Kullanıcı sunucu tarafında tanımlandıktan sonra görüntü tercihlerini okur.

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

Yönetici sayfası da render sırasında politikasını kontrol eder. Bu ikinci kontrol bilerek vardır: bileşen daha sonra farklı bir rotadan veya render yolundan erişilebilir olsa da korumalı kalır.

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

İlk sayfayı `app/dashboard/page.tsx`, ikincisini `app/admin/page.tsx` olarak kaydedin. Veritabanı kayıtları eklerken sahibi `requireUser()` sonucundan türetin ve her okumayı ya da yazmayı bu kimlikle sınırlayın. Örneğin proje araması hem istenen proje kimliğini hem de `owner_id = user.id` koşulunu içermelidir; tarayıcıdan gelen `ownerId` değerine güvenmeyin. Next.js’in [veri güvenliği rehberi](https://nextjs.org/docs/app/guides/data-security) bu nedenle sunucuda çalışan bir DAL ve en az gerekli DTO’ları önerir.

## 🛠️ Adım 6: Route Handler ve Server Action’ları Ayrı Ayrı Denetleyin

API uç noktaları ayrı giriş noktalarıdır. Bu handler, sayfa yönlendirmesine güvenmek yerine oturum yoksa JSON `401`, yönetici izin listesinde olmayan oturum açmış bir hesap varsa `403` döndürür.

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

Dosyayı `app/api/admin/route.ts` konumuna kaydedin. Kullanıcıya ait bir uç noktada `getCurrentUser()` çağırın ve alttaki veri sorgusunu dönen kimlikle sınırlayın. Sayfa URL’sinin eşleşmesinin kardeş API rotasını da koruduğunu varsaymayın.

Server Action’lar da doğrudan POST isteğiyle çağrılabilir; formun görünür olmaması bunu değiştirmez. Bu örnek gönderilen tercihi doğrular ve çerez anahtarını `FormData` içinden gelen bir kullanıcı kimliğinden değil, doğrulanmış oturumdan üretir.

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

Dosyayı `app/dashboard/actions.ts` konumuna kaydedin. Çerez yalnızca düşük riskli ve tarayıcıya özgü bir arayüz tercihidir; rol veya izin iddiası değildir. Gerçek bir değişiklikte tüm gönderilen alanları doğrulayın, action içinde `requireUser()` ya da `requireAdmin()` çağırın ve DAL’in veritabanı yazmasında sahipliği denetlemesini sağlayın. Next.js’in [Server Action güvenlik rehberi](https://nextjs.org/docs/app/guides/data-security#mutating-data), sayfa düzeyindeki kontrollerin action uç noktasını neden korumadığını açıklar.

## 🧪 Adım 7: Erişim Yollarını Doğrulayın

GitHub kimlik bilgilerini ekledikten sonra uygulamayı başlatın. Aşağıdaki yerel kontroller etkin oturum olmadan da çalışır; OAuth dönüşünü tarayıcı üzerinden deneyin.

```bash
pnpm dev
```

Başka bir terminalde, oturum açılmamış pano isteğinin giriş sayfasına yönlenmesi gerekir. API ise sayfa yönlendirmesi yerine durum kodu döndürmelidir.

```bash
curl -i http://localhost:3000/dashboard
curl -i http://localhost:3000/api/admin
```

Beklenen sonuçlar:

- `/dashboard`, `/login` adresine yönlendirme yanıtı verir.
- `/api/admin`, `401` ve `{"error":"Unauthorized"}` döndürür.
- GitHub ile oturum açtıktan sonra `/dashboard` hesap kimliğini ve tercih formunu gösterir.
- `compact` değerini kaydetmek, Server Action tamamlandıktan sonra seçimi korur. Bu tercih `/admin` erişimi sağlamaz.
- Oturum açmış hesabın kimliği `ADMIN_GITHUB_IDS` içinde değilse `/admin`, `/forbidden` adresine yönlenir ve `/api/admin` `403` döndürür.
- Hesap kimliğini `ADMIN_GITHUB_IDS` içine ekleyip geliştirme sunucusunu yeniden başlatmak `/admin` erişimine izin verir ve `/api/admin` yanıtını `200` yapar.

## 🛠️ Güven Sınırları ve Sık Yapılan Hatalar

Auth.js oturum çerezini sunucuda doğrulayıp çözer; uygulama kodu çerezi ayrıştırmak veya kriptografik olarak doğrulamak yerine `auth()` kullanmalıdır. Uygulama kodunun aldığı alanları session callback’i belirler; bu listeyi küçük tutun. Hesap kimliği GitHub kullanıcısını belirler ama gizli değildir; erişim politikası sunucu tarafındaki izin listesidir.

Örnek, her sunucu isteğinde yönetici izin listesini kontrol eder; ancak ortam değişkenlerindeki değişiklikler ancak yeni yapılandırma dağıtıma ulaştığında geçerli olur. İzinlerin hemen kaldırılması gerekiyorsa veya roller organizasyona göre değişiyorsa, rolü DAL içinde güvenilir veritabanından okuyun. Proxy’de veritabanı çağrısı yapmayın ve Proxy sonucunu tek yetkilendirme kontrolü olarak kullanmayın.

Şu ayrımları koruyun:

- Kimlik doğrulama kimin oturum açtığını, yetkilendirme ise bu kimliğin belirli bir kaynağı okuyup değiştiremeyeceğini belirler.
- Gizli bir düğme, korunan layout, matcher veya yönlendirme Route Handler’ı ya da Server Action’ı korumaz.
- Oturum açmış kullanıcı için bile istenen her veritabanı satırında sahiplik denetlenmelidir.
- Pano tercih çerezi kullanıcının değiştirebileceği bir değerdir; yetkilendirme için tekrar kullanılmamalıdır.
- Uygulama `basePath` veya dile göre önekli rotalar kullanıyorsa matcher kalıplarını gerçek URL yollarını kapsayacak şekilde uyarlayın.
- Dağıtım ters proxy arkasındaysa, güvenilir host ayarlarını platform ve Auth.js dağıtım belgelerine göre yapılandırın; rastgele forwarded host başlıklarına güvenmeyin.

---

## 🏁 Sonuç

`proxy.ts` ve matcher erken ve düşük maliyetli bir yönlendirme sağlar; Auth.js, sunucu tarafı DAL, Server Component’ler, Route Handler’lar ve Server Action’lar ise verinin kullanıldığı yerde erişim kuralını uygular. Üretime geçmeden önce, anında iptal gereken rollerde ortam izin listesini veritabanı tabanlı yetkilendirmeyle değiştirin ve korunan her kaynak için sahiplik koşullu sorgular ile testler ekleyin.
