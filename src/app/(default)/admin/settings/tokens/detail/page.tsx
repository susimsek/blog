import type { Metadata } from 'next';
import RouteI18nProvider from '@/i18n/RouteI18nProvider';
import { getServerTranslator, loadLocaleResources } from '@/i18n/server';
import { defaultLocale } from '@/i18n/settings';
import { buildPageMetadata } from '@/lib/metadata';
import AdminAccountPage from '@/views/AdminAccountPage';

export async function generateMetadata(): Promise<Metadata> {
  const locale = defaultLocale;
  const { t } = await getServerTranslator(locale, ['admin-account']);
  return buildPageMetadata({
    locale,
    title: t('adminAccount.personalAccessTokens.details', { ns: 'admin-account' }),
    description: t('adminAccount.meta.description', { ns: 'admin-account' }),
    path: 'admin/settings/tokens/detail',
    robots: { index: false, follow: false },
  });
}

export default async function PersonalAccessTokensRoute() {
  const locale = defaultLocale;
  const resources = await loadLocaleResources(locale, ['admin-account', 'admin-common']);
  return (
    <RouteI18nProvider locale={locale} resources={resources}>
      <AdminAccountPage section="tokenDetail" />
    </RouteI18nProvider>
  );
}
