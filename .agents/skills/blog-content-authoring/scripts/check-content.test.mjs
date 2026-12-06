import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import sharp from 'sharp';

const script = fileURLToPath(new URL('./check-content.mjs', import.meta.url));
const basePost = {
  id: 'local-post',
  title: 'Example post',
  summary: 'A short summary.',
  publishedDate: '2026-01-01',
  thumbnail: '/images/example.webp',
  topics: [{ id: 'go', name: 'Go', color: 'blue' }],
};
const mediumPost = {
  ...basePost,
  id: 'https://medium.com/p/example',
  source: 'medium',
  thumbnail: 'https://cdn.example.com/example.png',
  topics: [
    { id: 'external-tag', name: 'External Tag', color: 'red' },
    { id: 'go', name: 'go', color: 'green' },
  ],
};

const runFixture = async (posts, { markdown = true, image = true, inlineImage = false, headings = '' } = {}) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'blog-content-check-'));
  try {
    await mkdir(path.join(root, 'public/data'), { recursive: true });
    await mkdir(path.join(root, 'public/images'), { recursive: true });
    for (const locale of ['en', 'tr']) {
      await mkdir(path.join(root, 'content/posts', locale), { recursive: true });
      await writeFile(path.join(root, 'public/data', `posts.${locale}.json`), JSON.stringify(posts));
      await writeFile(
        path.join(root, 'public/data', `topics.${locale}.json`),
        JSON.stringify([{ id: 'go', name: 'Go', color: 'blue' }]),
      );
      if (markdown) {
        const conclusion = locale === 'en' ? 'Conclusion' : 'Sonuç';
        await writeFile(
          path.join(root, 'content/posts', locale, 'local-post.md'),
          `${inlineImage ? '![missing](/images/missing.webp)\n\n' : ''}${headings}---\n\n## 🏁 ${conclusion}\n`,
        );
      }
    }
    if (image) {
      await sharp({ create: { width: 1200, height: 630, channels: 3, background: '#ffffff' } })
        .webp()
        .toFile(path.join(root, 'public/images/example.webp'));
    }
    return spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
};

test('accepts media headings without permitting unrecognized step icons', async () => {
  const result = await runFixture([basePost], { headings: '## 🎬 Media\n\n## 🔍 Step 1: Inspect\n\n' });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /non-standard heading emoji "🎬"/);
  assert.match(result.stderr, /non-standard heading emoji "🔍"/);
  assert.match(result.stderr, /non-standard step heading format/);
});

test('accepts Medium URLs, optional thumbnail, and independent feed topics', async () => {
  const result = await runFixture([basePost, mediumPost, { ...mediumPost, id: 'medium-no-image', thumbnail: null }]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /OK: content checks passed/);
  assert.doesNotMatch(
    result.stderr,
    /medium\.com.*(?:markdown missing|thumbnail|topic (?:id not in|name differs|color differs))/,
  );
});

test('still reports missing local files and unknown local topics for unmarked blog posts', async () => {
  const result = await runFixture([{ ...basePost, topics: [{ id: 'unknown', name: 'Unknown', color: 'red' }] }], {
    markdown: false,
    image: false,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /thumbnail file not found/);
  assert.match(result.stderr, /markdown missing/);
  assert.match(result.stderr, /topic id not in/);
});

test('still reports missing inline images in local Markdown', async () => {
  const result = await runFixture([{ ...basePost, source: 'blog' }], { inlineImage: true });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /inline image file not found/);
});

test('checks local thumbnail references even on Medium posts', async () => {
  const result = await runFixture([{ ...mediumPost, thumbnail: '/images/missing.webp' }]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /thumbnail file not found/);
});

test('checks common metadata, topic color, and duplicate IDs for Medium posts', async () => {
  const invalid = { ...mediumPost, title: '', publishedDate: 'invalid', topics: [{ id: 'tag', color: 'invalid' }] };
  const result = await runFixture([invalid, invalid]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /duplicate post id/);
  assert.match(result.stderr, /missing title/);
  assert.match(result.stderr, /invalid publishedDate/);
  assert.match(result.stderr, /invalid color/);
});
