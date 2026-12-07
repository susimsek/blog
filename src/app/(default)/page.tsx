import type { Metadata } from 'next';
import HomePage from '@/views/HomePage';
import RouteI18nProvider from '@/i18n/RouteI18nProvider';
import { getServerTranslator, loadLocaleResources } from '@/i18n/server';
import { buildPageMetadata } from '@/lib/metadata';
import { defaultLocale } from '@/i18n/settings';
import { getHomePageData } from '@/lib/localizedPageData';

export async function generateMetadata(): Promise<Metadata> {
  const locale = defaultLocale;
  const { t } = await getServerTranslator(locale, ['home']);

  return buildPageMetadata({
    locale,
    title: t('home.meta.title', { ns: 'home' }),
    description: t('home.meta.description', { ns: 'home' }),
    keywords: t('home.meta.keywords', { ns: 'home' }),
  });
}

export default async function HomeRoute() {
  const locale = defaultLocale;
  const pageData = await getHomePageData(locale);
  const resources = await loadLocaleResources(locale, ['home']);

  return (
    <RouteI18nProvider locale={locale} resources={resources}>
      <HomePage {...pageData} />
    </RouteI18nProvider>
  );
}
