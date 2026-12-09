import { splitMdxTabs } from '@/lib/mdxTabs';

describe('Docusaurus tabs', () => {
  it('parses declarative tabs while preserving values, labels and markdown', () => {
    const source = `import Tabs from '@theme/Tabs';

import TabItem from '@theme/TabItem';

<Tabs groupId="language" defaultValue="go" queryString>
  <TabItem value="js" label="JavaScript">JavaScript example</TabItem>
  <TabItem value="go" label="Go">Go example</TabItem>
</Tabs>`;
    const result = splitMdxTabs(source);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      type: 'tabs',
      group: {
        group: 'language',
        defaultValue: 'go',
        queryString: true,
        items: [
          { value: 'js', label: 'JavaScript', default: false, content: 'JavaScript example', sourceLine: 6 },
          { value: 'go', label: 'Go', default: false, content: 'Go example', sourceLine: 7 },
        ],
      },
    });
  });

  it('does not interpret fenced snippets or execute expressions', () => {
    const fenced = '```md\n<Tabs>example</Tabs>\n```';
    const unsafe = '<Tabs groupId={alert(1)}>\n<TabItem value="a">Test</TabItem>\n</Tabs>';
    const mixed = '<Tabs>\nUnexpected text\n\n<TabItem value="a">Test</TabItem>\n</Tabs>';
    for (const source of [fenced, unsafe, mixed]) {
      expect(splitMdxTabs(source)).toEqual([{ id: 'markdown-0', type: 'markdown', content: source }]);
    }
    const unsafeWithImport = `import Tabs from '@theme/Tabs';\n\n${unsafe}`;
    expect(splitMdxTabs(unsafeWithImport)).toEqual([
      expect.objectContaining({ type: 'markdown', content: expect.stringContaining(unsafe) }),
    ]);
  });

  it('accepts literal null defaults without executing expressions', () => {
    const source = '<Tabs defaultValue={null}>\n<TabItem value="a">Content</TabItem>\n</Tabs>';
    expect(splitMdxTabs(source)[0]).toMatchObject({ type: 'tabs', group: { defaultValue: null } });
  });

  it('reads lazy, className and literal values in the declared order', () => {
    const source = `<Tabs lazy className="custom-tabs" values={[{label: 'Second', value: 'b'}, {label: 'First', value: 'a'}]}>
<TabItem value="a" label="Original">A</TabItem>
<TabItem value="b">B</TabItem>
</Tabs>`;
    expect(splitMdxTabs(source)[0]).toMatchObject({
      type: 'tabs',
      group: {
        lazy: true,
        className: 'custom-tabs',
        items: [
          { value: 'b', label: 'Second', content: 'B' },
          { value: 'a', label: 'First', content: 'A' },
        ],
      },
    });
  });

  it.each([
    "[{label: alert('x'), value: 'a'}]",
    "[{label: 'A', value: 'a'}, {label: 'Again', value: 'a'}]",
    "[{label: 'A', value: 'missing'}]",
    '[{...other}]',
  ])('does not evaluate or accept unsafe or invalid values: %s', values => {
    const source = `<Tabs values={${values}}><TabItem value="a">Content</TabItem></Tabs>`;
    expect(splitMdxTabs(source)).toEqual([{ id: 'markdown-0', type: 'markdown', content: source }]);
  });
});
