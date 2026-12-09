import { visit } from '@/lib/remarkCodeFilenameAttribute';

describe('markdown enhancements', () => {
  it('preserves highlight ranges on fenced code', () => {
    const node = { type: 'code', meta: '{1,3-4}', data: { hProperties: {} } };
    visit(node);
    expect(node.data.hProperties).toMatchObject({ dataHighlight: '1,3-4' });
  });

  it('marks GitHub warning blockquotes', () => {
    const node = {
      type: 'blockquote',
      children: [{ type: 'paragraph', children: [{ type: 'text', value: '[!WARNING]\nCareful' }] }],
      data: { hProperties: {} },
    };
    visit(node);
    expect(node.data.hProperties).toMatchObject({ className: ['markdown-alert', 'markdown-alert-warning'] });
    expect(node.children[0].children[0].value).toBe('Warning: Careful');
  });

  it('maps Docusaurus warning directives to styled asides', () => {
    const node = { type: 'containerDirective', name: 'warning', children: [], data: {} };
    visit(node);
    expect(node.data).toMatchObject({
      hName: 'aside',
      hProperties: { className: ['markdown-alert', 'markdown-alert-warning'] },
    });
  });

  it('localizes default directive titles', () => {
    const node = {
      type: 'containerDirective',
      name: 'warning',
      children: [] as Array<{ type: string; children?: Array<{ type: string; value: string }> }>,
    };
    visit(node, 'tr');
    expect(node.children[0].children?.[0].value).toBe('Uyarı');
  });

  it('preserves an explicit directive title', () => {
    const node = {
      type: 'containerDirective',
      name: 'warning',
      children: [
        { type: 'paragraph', data: { directiveLabel: true }, children: [{ type: 'text', value: 'Custom title' }] },
      ],
    };
    visit(node);
    expect(node.children).toHaveLength(1);
    expect(node.children[0].children[0].value).toBe('Custom title');
  });
});
