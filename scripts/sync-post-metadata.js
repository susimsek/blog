// scripts/sync-post-metadata.js
// Syncs post metadata fields (readingTimeMin, searchText, updatedDate) in public/data/posts.<locale>.json
// by computing from content/posts/<locale>/<id>.md.

const fs = require('node:fs');
const path = require('node:path');
const matter = require('gray-matter');

const { locales } = require('../i18n.config.json');

const postsIndexDirectory = path.join(process.cwd(), 'public', 'data');
const postsMarkdownDirectory = path.join(process.cwd(), 'content', 'posts');
const categoriesIndexDirectory = path.join(process.cwd(), 'public', 'data');

const readCategories = locale => {
  const categoriesPath = path.join(categoriesIndexDirectory, `categories.${locale}.json`);
  if (!fs.existsSync(categoriesPath)) {
    return new Map();
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(categoriesPath, 'utf8'));
    if (!Array.isArray(parsed)) {
      return new Map();
    }

    return new Map(
      parsed.flatMap(category => {
        const id = typeof category?.id === 'string' ? category.id.trim().toLowerCase() : '';
        const color = typeof category?.color === 'string' ? category.color.trim().toLowerCase() : '';
        const icon = typeof category?.icon === 'string' ? category.icon.trim() : '';
        return id && color ? [[id, { color, icon: icon || undefined }]] : [];
      }),
    );
  } catch (error) {
    console.error(`[sync-post-metadata] failed to parse categories for locale "${locale}":`, error);
    return new Map();
  }
};

const getWordsFromMarkdown = markdown => {
  const withoutCodeBlocks = markdown
    .replace(/^\s*import\s+(?:Tabs|TabItem)\s+from\s+['"]@theme\/(?:Tabs|TabItem)['"];?\s*$/gm, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<\/?[^>]+>/g, ' ');

  const normalized = withoutCodeBlocks.replace(/[^\p{L}\p{N}]+/gu, ' ');
  const matches = normalized.match(/\p{L}[\p{L}\p{N}'’_-]*/gu);
  return matches ?? [];
};

const calculateReadingTimeMin = markdown => {
  const words = getWordsFromMarkdown(markdown);
  const wordsPerMinute = 250;
  const minutes = words.length / wordsPerMinute;
  return Math.max(3, Math.ceil(minutes));
};

const normalizeSearchText = value => {
  const lowered = value.toLocaleLowerCase('tr');
  const dotlessNormalized = lowered.replaceAll('ı', 'i');
  const withoutMarks = dotlessNormalized.normalize('NFKD').replaceAll(/\p{M}+/gu, '');
  return withoutMarks
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replaceAll(/\s+/g, ' ');
};

const buildPostSearchText = post => {
  const topics = Array.isArray(post.topics)
    ? post.topics.flatMap(topic =>
        topic && typeof topic === 'object'
          ? [topic.name].filter(value => typeof value === 'string' && value.length > 0)
          : [],
      )
    : [];

  const parts = [post.title, post.summary, ...topics];
  return normalizeSearchText(parts.join(' '));
};

const readMarkdownPost = (id, locale) => {
  const localizedPath = path.join(postsMarkdownDirectory, locale, `${id}.md`);
  if (!fs.existsSync(localizedPath)) {
    return null;
  }

  const raw = fs.readFileSync(localizedPath, 'utf8');
  const parsed = matter(raw);
  return {
    data: parsed.data ?? {},
    content: parsed.content ?? '',
  };
};

const syncLocale = locale => {
  const postsPath = path.join(postsIndexDirectory, `posts.${locale}.json`);
  const categoriesByID = readCategories(locale);
  if (!fs.existsSync(postsPath)) {
    console.warn(`[sync-post-metadata] posts index not found for locale "${locale}": ${postsPath}`);
    return;
  }

  let posts;
  try {
    posts = JSON.parse(fs.readFileSync(postsPath, 'utf8'));
  } catch (error) {
    console.error(`[sync-post-metadata] failed to parse ${postsPath}:`, error);
    return;
  }

  if (!Array.isArray(posts)) {
    console.error(`[sync-post-metadata] expected array in ${postsPath}, got: ${typeof posts}`);
    return;
  }

  const invalidCount = posts.filter(post => {
    if (!post || typeof post !== 'object') {
      return true;
    }

    if (typeof post.id !== 'string' || post.id.trim().length === 0) {
      return true;
    }

    if (typeof post.title !== 'string' || typeof post.summary !== 'string') {
      return true;
    }

    if (post.topics !== undefined && !Array.isArray(post.topics)) {
      return true;
    }

    return false;
  }).length;

  if (invalidCount > 0) {
    console.error(
      `[sync-post-metadata] locale=${locale} invalidPosts=${invalidCount}; aborting write for ${postsPath}`,
    );
    process.exitCode = 1;
    return;
  }

  let changed = 0;
  let missingMarkdown = 0;
  const next = posts.map(post => {
    const source = post.source === 'medium' ? 'medium' : 'blog';
    if (source === 'medium') {
      const { readingTime, ...rest } = post;
      void readingTime;
      return {
        ...rest,
        source: 'medium',
      };
    }

    const markdownPost = readMarkdownPost(post.id, locale);
    if (markdownPost === null) {
      missingMarkdown += 1;
      return post;
    }

    const readingTimeMin = calculateReadingTimeMin(markdownPost.content);
    const nextSearchText = buildPostSearchText(post);
    const frontmatterUpdatedDate =
      typeof markdownPost.data.updatedDate === 'string' && markdownPost.data.updatedDate.trim().length > 0
        ? markdownPost.data.updatedDate.trim()
        : null;
    const frontmatterPublishedDate =
      typeof markdownPost.data.publishedDate === 'string' && markdownPost.data.publishedDate.trim().length > 0
        ? markdownPost.data.publishedDate.trim()
        : null;
    const updatedDate = frontmatterUpdatedDate ?? frontmatterPublishedDate ?? post.updatedDate ?? post.publishedDate;
    const frontmatterCategory =
      markdownPost.data?.category && typeof markdownPost.data.category === 'object' ? markdownPost.data.category : null;
    const categoryID =
      typeof frontmatterCategory?.id === 'string'
        ? frontmatterCategory.id.trim().toLowerCase()
        : typeof post.category?.id === 'string'
          ? post.category.id.trim().toLowerCase()
          : '';
    const categoryName =
      typeof frontmatterCategory?.name === 'string'
        ? frontmatterCategory.name.trim()
        : typeof post.category?.name === 'string'
          ? post.category.name.trim()
          : '';
    const categoryMeta = categoriesByID.get(categoryID);
    const categoryColor =
      typeof frontmatterCategory?.color === 'string' && frontmatterCategory.color.trim().length > 0
        ? frontmatterCategory.color.trim().toLowerCase()
        : (categoryMeta?.color ?? (typeof post.category?.color === 'string' ? post.category.color : 'blue'));
    const categoryIcon =
      typeof frontmatterCategory?.icon === 'string' && frontmatterCategory.icon.trim().length > 0
        ? frontmatterCategory.icon.trim()
        : (categoryMeta?.icon ?? (typeof post.category?.icon === 'string' ? post.category.icon : undefined));
    const category =
      categoryID && categoryName
        ? {
            id: categoryID,
            name: categoryName,
            color: categoryColor || 'blue',
            ...(categoryIcon ? { icon: categoryIcon } : {}),
          }
        : post.category;

    if (
      post.readingTimeMin !== readingTimeMin ||
      post.searchText !== nextSearchText ||
      post.updatedDate !== updatedDate ||
      JSON.stringify(post.category ?? null) !== JSON.stringify(category ?? null) ||
      Object.prototype.hasOwnProperty.call(post, 'readingTime')
    ) {
      changed += 1;
    }

    const { readingTime, ...rest } = post;
    void readingTime;

    return {
      ...rest,
      ...(category ? { category } : {}),
      updatedDate,
      readingTimeMin,
      searchText: nextSearchText,
    };
  });

  if (missingMarkdown > 0) {
    console.error(
      `[sync-post-metadata] locale=${locale} missingMarkdown=${missingMarkdown}; aborting write for ${postsPath}`,
    );
    process.exitCode = 1;
    return;
  }

  fs.writeFileSync(postsPath, JSON.stringify(next, null, 2) + '\n', 'utf8');
  console.log(`[sync-post-metadata] locale=${locale} changed=${changed} -> ${postsPath}`);
};

locales.forEach(syncLocale);
