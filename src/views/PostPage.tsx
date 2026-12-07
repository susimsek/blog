'use client';

import React from 'react';
import PostDetail from '@/components/posts/PostDetail';
import Layout from '@/components/common/Layout';
import { resolvePostContent } from '@/lib/contentCompression';
import type { PostPageData } from '@/lib/localizedPageData';

type PostPageProps = { pageData: PostPageData };

export default function PostPage({ pageData }: Readonly<PostPageProps>) {
  const { post } = pageData;
  const postWithContent = React.useMemo(() => {
    if (!post) return null;
    const contentHtml = resolvePostContent(post);
    return { ...post, contentHtml };
  }, [post]);

  if (!post || !postWithContent) return null;

  return (
    <Layout
      posts={pageData.layoutPosts}
      topics={pageData.topics}
      preFooterTopTopics={pageData.preFooterTopTopics}
      searchEnabled={true}
    >
      <PostDetail
        post={postWithContent}
        relatedPosts={pageData.relatedPosts}
        previousPost={pageData.previousPost}
        nextPost={pageData.nextPost}
      />
    </Layout>
  );
}
