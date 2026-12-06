import DefaultDetail, { generateMetadata as defaultMetadata } from '@/app/(default)/admin/settings/tokens/detail/page';
import LocalizedDetail, {
  generateMetadata as localizedMetadata,
} from '@/app/(localized)/[locale]/admin/settings/tokens/detail/page';

jest.mock('@/i18n/server', () => ({
  getServerTranslator: jest.fn(async () => ({ t: (key: string) => key })),
  loadLocaleResources: jest.fn(async () => ({})),
}));
jest.mock('@/lib/metadata', () => ({ buildPageMetadata: (value: unknown) => value }));

it('renders the static default detail route with no-index metadata', async () => {
  const page = await DefaultDetail();
  expect(page.props.children.props.section).toBe('tokenDetail');
  expect(await defaultMetadata()).toMatchObject({
    locale: 'en',
    title: 'adminAccount.personalAccessTokens.details',
    path: 'admin/settings/tokens/detail',
    robots: { index: false, follow: false },
  });
});

it('renders the localized detail route with locale-specific metadata', async () => {
  const args = { params: Promise.resolve({ locale: 'tr' }) };
  const page = await LocalizedDetail(args);
  expect(page.props.locale).toBe('tr');
  expect(page.props.children.props.section).toBe('tokenDetail');
  expect(await localizedMetadata(args)).toMatchObject({
    locale: 'tr',
    title: 'adminAccount.personalAccessTokens.details',
    path: 'admin/settings/tokens/detail',
    robots: { index: false, follow: false },
  });
});
