import React from 'react';
import { render, screen } from '@testing-library/react';
import HomeRoute, { generateMetadata } from '@/app/(default)/page';

const mockGetHomePageData = jest.fn(async (_locale: string) => ({
  posts: [{ id: 'english-post' }],
  topics: [{ id: 'english-topic' }],
}));
const mockLoadLocaleResources = jest.fn(async (_locale: string, _namespaces: string[]) => ({
  home: { home: { header: { title: 'Home' } } },
}));
const mockHomePage = jest.fn((props: { posts: unknown[]; topics: unknown[] }) => (
  <div data-testid="home-page">
    {props.posts.length},{props.topics.length}
  </div>
));

jest.mock('@/i18n/server', () => ({
  getServerTranslator: async () => ({
    t: (key: string) =>
      ({
        'home.meta.title': 'Home Meta Title',
        'home.meta.description': 'Home Meta Description',
        'home.meta.keywords': 'home,meta,keywords',
      })[key] ?? key,
  }),
  loadLocaleResources: (locale: string, namespaces: string[]) => mockLoadLocaleResources(locale, namespaces),
}));

jest.mock('@/lib/localizedPageData', () => ({
  getHomePageData: (locale: string) => mockGetHomePageData(locale),
}));

jest.mock('@/i18n/RouteI18nProvider', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock('@/views/HomePage', () => ({
  __esModule: true,
  default: (props: { posts: unknown[]; topics: unknown[] }) => mockHomePage(props),
}));

describe('static home route', () => {
  beforeEach(() => jest.clearAllMocks());

  it('builds the English root canonical and advertises both language URLs', async () => {
    const metadata = await generateMetadata();

    expect(metadata).toMatchObject({
      title: 'Home Meta Title',
      description: 'Home Meta Description',
      alternates: {
        canonical: '/',
        languages: { en: '/', tr: '/tr', 'x-default': '/' },
        types: {
          'application/rss+xml': [{ url: '/rss.xml', title: 'English RSS feed' }],
        },
      },
      openGraph: { url: '/' },
    });
  });

  it('renders only the default-locale payload into the static home page', async () => {
    render(await HomeRoute());

    expect(mockGetHomePageData).toHaveBeenCalledWith('en');
    expect(mockHomePage).toHaveBeenCalledWith({
      posts: [{ id: 'english-post' }],
      topics: [{ id: 'english-topic' }],
    });
    expect(screen.getByTestId('home-page')).toHaveTextContent('1,1');
  });
});
