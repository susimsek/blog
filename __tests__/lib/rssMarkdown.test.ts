import { execFileSync } from 'node:child_process';

describe('RSS markdown tabs', () => {
  it('preserves nested callouts and tab-like text in fenced code', () => {
    const input =
      '<Tabs groupId="language">\n<TabItem value="java" label="Java">\n\n:::warning\nCareful\n:::\n\n```text\n@tab not-a-tab\n```\n\n</TabItem>\n<TabItem value="kotlin" label="Kotlin">Kotlin code</TabItem>\n</Tabs>';
    const script = `require('./scripts/generate-rss.js').renderArticleMarkdown(${JSON.stringify(input)}, 'en').then(console.log)`;
    const result = execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' });
    expect(result).toContain('Careful');
    expect(result).toContain('<blockquote>');
    expect(result).toContain('@tab not-a-tab');
    expect(result).toContain('Java');
    expect(result).toContain('Kotlin');
    expect(result).not.toContain('<Tabs');
  });

  it('renders localized callouts in the feed', () => {
    const script = `require('./scripts/generate-rss.js').markdownToHtml(':::warning\\nDikkat\\n:::', 'tr').then(console.log)`;
    const html = execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' });
    expect(html).toContain('<blockquote>');
    expect(html).toContain('Uyarı');
    expect(html).not.toContain(':::');
  });

  it('renders declarative Docusaurus tabs in the feed', () => {
    const input =
      '<Tabs groupId="lang">\n<TabItem value="java" label="Java">Hello</TabItem>\n<TabItem value="go" label="Go">World</TabItem>\n</Tabs>';
    const script = `require('./scripts/generate-rss.js').renderArticleMarkdown(${JSON.stringify(input)}, 'en').then(console.log)`;
    const html = execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' });
    expect(html).toContain('Java');
    expect(html).toContain('Hello');
    expect(html).toContain('World');
    expect(html).not.toContain('@tab');
  });

  it('omits Docusaurus highlight markers from feed code', () => {
    const input = '```java\n// highlight-next-line\nint answer = 42;\n```';
    const script = `require('./scripts/generate-rss.js').renderArticleMarkdown(${JSON.stringify(input)}, 'en').then(console.log)`;
    const html = execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' });
    expect(html).toContain('int answer = 42;');
    expect(html).not.toContain('highlight-next-line');
  });
});
