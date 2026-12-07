'use client';

import React from 'react';
import PostList from '@/components/posts/PostList';
import Layout from '@/components/common/Layout';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'next/navigation';
import type { SearchPageData } from '@/lib/localizedPageData';

export default function SearchPage({ posts, topics }: Readonly<SearchPageData>) {
  const { t } = useTranslation(['search']);
  const searchParams = useSearchParams();
  const routeQuery = (searchParams?.get('q') ?? '').trim();

  return (
    <Layout posts={posts} topics={topics} sidebarEnabled={true} searchEnabled={true}>
      <div>
        <header className="page-header">
          <h1 className="page-header-title fw-bold">{t('search.title')}</h1>
          <p className="page-header-subtitle theme-text-muted fs-4">{t('search.subtitle', { query: routeQuery })}</p>
        </header>
        <PostList
          posts={posts}
          topics={topics}
          noPostsFoundMessage={t('search.no_results', { query: routeQuery })}
          showLikes
        />
      </div>
    </Layout>
  );
}
