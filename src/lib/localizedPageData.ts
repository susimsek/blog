import 'server-only';
import { defaultLocale, locales } from '@/i18n/settings';
import type { Locale } from '@/i18n/settings';
import {
  getAllPostsData,
  getAllTopics,
  getCategoryData,
  getLayoutPosts,
  getPostData,
  getSortedPostsData,
  getTopicData,
  getTopTopicsFromPosts,
} from '@/lib/posts';
import { getAdjacentPosts, getRelatedPosts } from '@/lib/postFilters';
import type { Category, LayoutPostSummary, Post, PostSummary, Topic } from '@/types/posts';
import type { AdjacentPostLink } from '@/lib/postFilters';

export type LocalizedContent<T> = Record<Locale, T>;

const forEachLocale = async <T>(load: (locale: Locale) => Promise<T>): Promise<LocalizedContent<T>> => {
  const entries = await Promise.all(locales.map(async locale => [locale, await load(locale)] as const));
  return Object.fromEntries(entries) as LocalizedContent<T>;
};
export type LayoutPageData = {
  layoutPosts: LayoutPostSummary[];
  topics: Topic[];
  preFooterTopTopics: Topic[];
};

export type HomePageData = { posts: PostSummary[]; topics: Topic[] };
export type SearchPageData = { posts: PostSummary[]; topics: Topic[] };
export type MediumPageData = LayoutPageData & { mediumPosts: PostSummary[] };
export type CategoryPageData = LayoutPageData & { category: Category | null; posts: PostSummary[] };
export type TopicPageData = LayoutPageData & { topic: Topic | null; posts: PostSummary[] };

const buildLayoutPageData = (allPosts: PostSummary[], topics: Topic[]): LayoutPageData => {
  return {
    layoutPosts: getLayoutPosts(allPosts),
    topics,
    preFooterTopTopics: getTopTopicsFromPosts(allPosts, topics),
  };
};

const getLayoutPageData = async (locale: Locale): Promise<LayoutPageData> => {
  const [allPosts, topics] = await Promise.all([getSortedPostsData(locale), getAllTopics(locale)]);
  return buildLayoutPageData(allPosts, topics);
};

export const getLocalizedLayoutPageData = () => forEachLocale(getLayoutPageData);

export const getHomePageData = async (locale: Locale): Promise<HomePageData> => {
  const [posts, topics] = await Promise.all([getSortedPostsData(locale), getAllTopics(locale)]);
  return { posts, topics };
};

export const getSearchPageData = async (locale: Locale): Promise<SearchPageData> => {
  const [posts, topics] = await Promise.all([getAllPostsData(locale), getAllTopics(locale)]);
  return { posts, topics };
};

export const getLocalizedMediumPageData = () =>
  forEachLocale(async locale => {
    const [layout, mediumPosts] = await Promise.all([
      getLayoutPageData(locale),
      getSortedPostsData(locale, undefined, 'medium'),
    ]);
    return { ...layout, mediumPosts };
  });

export const getCategoryPageData = async (locale: Locale, id: string): Promise<CategoryPageData> => {
  const [allPosts, topics, localizedCategory] = await Promise.all([
    getSortedPostsData(locale),
    getAllTopics(locale),
    getCategoryData(locale, id),
  ]);
  const category = localizedCategory ?? (locale === defaultLocale ? null : await getCategoryData(defaultLocale, id));

  return {
    ...buildLayoutPageData(allPosts, topics),
    category,
    posts: allPosts.filter(post => post.category?.id.trim().toLowerCase() === id),
  };
};

export const getTopicPageData = async (locale: Locale, id: string): Promise<TopicPageData> => {
  const [allPosts, topics, localizedTopic] = await Promise.all([
    getSortedPostsData(locale),
    getAllTopics(locale),
    getTopicData(locale, id),
  ]);
  const topic = localizedTopic ?? (locale === defaultLocale ? null : await getTopicData(defaultLocale, id));

  return {
    ...buildLayoutPageData(allPosts, topics),
    topic,
    posts: allPosts.filter(post => Array.isArray(post.topics) && post.topics.some(item => item.id === id)),
  };
};

export type PostPageData = LayoutPageData & {
  post: Post | null;
  relatedPosts: PostSummary[];
  previousPost: AdjacentPostLink | null;
  nextPost: AdjacentPostLink | null;
};

export const getLocalizedPostPageData = async (id: string) => {
  const contentByLocale = await forEachLocale(async locale => {
    const [layout, post, allPosts] = await Promise.all([
      getLayoutPageData(locale),
      getPostData(id, locale),
      getSortedPostsData(locale),
    ]);
    const { previousPost, nextPost } = getAdjacentPosts(id, allPosts);

    return {
      ...layout,
      post,
      relatedPosts: post ? getRelatedPosts(post, allPosts, 3) : [],
      previousPost,
      nextPost,
    };
  });
  const fallbackPost =
    contentByLocale[defaultLocale].post ?? Object.values(contentByLocale).find(item => item.post)?.post;
  if (!fallbackPost) return contentByLocale;
  return Object.fromEntries(
    locales.map(locale => [locale, { ...contentByLocale[locale], post: contentByLocale[locale].post ?? fallbackPost }]),
  ) as typeof contentByLocale;
};
