import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { registerDynamicMock } from '@tests/utils/dynamicMockRegistry';
import { buildHeadingIdMap, flattenHeadingText } from '@/lib/markdownHeadings';

let MarkdownRenderer: typeof import('@/components/common/MarkdownRenderer').default;

jest.mock('next/navigation', () => ({
  useParams: jest.fn().mockReturnValue({
    locale: 'en',
  }),
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

jest.mock('react-markdown', () => {
  return jest.fn(({ children }: { children: React.ReactNode }) => <div data-testid="react-markdown">{children}</div>);
});

jest.mock('@/components/common/Link', () => ({
  ...jest.requireActual('@/components/common/Link'),
  __esModule: true,
  default: ({
    href,
    children,
    ...props
  }: {
    href?: string;
    children?: React.ReactNode;
    skipLocaleHandling?: boolean;
  }) => {
    const { skipLocaleHandling, ...anchorProps } = props as { skipLocaleHandling?: boolean };
    void skipLocaleHandling;
    return (
      <a href={href} {...anchorProps}>
        {children}
      </a>
    );
  },
}));

// Mock store selector
jest.mock('@/config/store', () => ({
  useAppSelector: jest.fn(),
}));

describe('MarkdownRenderer Component', () => {
  beforeAll(() => {
    const markdownTabsRenderer = require('@/components/common/MarkdownTabsRenderer');
    registerDynamicMock('MarkdownTabsRenderer', markdownTabsRenderer);
    registerDynamicMock('@/components/common/MarkdownTabsRenderer', markdownTabsRenderer);
    MarkdownRenderer = require('@/components/common/MarkdownRenderer').default;
  });

  it('renders headings correctly', () => {
    const content = '# Heading 1\n## Heading 2\n### Heading 3';
    render(<MarkdownRenderer content={content} />);

    const markdownElement = screen.getByTestId('react-markdown');
    expect(markdownElement).toHaveTextContent('# Heading 1 ## Heading 2 ### Heading 3', { normalizeWhitespace: true });
  });

  it('renders plain text correctly', () => {
    const content = 'This is plain text.';
    render(<MarkdownRenderer content={content} />);

    const markdownElement = screen.getByTestId('react-markdown');
    expect(markdownElement).toBeInTheDocument();
    expect(markdownElement).toHaveTextContent(content);
  });

  it('renders inline code correctly', () => {
    const content = '`inline code`';
    render(<MarkdownRenderer content={content} />);

    const markdownElement = screen.getByTestId('react-markdown');
    expect(markdownElement).toBeInTheDocument();
    expect(markdownElement).toHaveTextContent(content);
  });

  it('renders code block with language-javascript correctly', async () => {
    const content = `\`\`\`javascript
      console.log('Hello, World!');
    \`\`\``;

    render(<MarkdownRenderer content={content} />);

    // Find the code block and check if it is rendered correctly with SyntaxHighlighter
    await waitFor(() => screen.getByText(/console\.log\('Hello, World!'\)/));

    const codeBlock = screen.getByText(/console\.log\('Hello, World!'\)/);
    expect(codeBlock).toBeInTheDocument();
  });

  it('renders tabs content with MarkdownTabsRenderer', async () => {
    const content = `<Tabs>
<TabItem value="tab1" label="Tab1">Content for Tab 1</TabItem>
<TabItem value="tab2" label="Tab2">Content for Tab 2</TabItem>
</Tabs>`;

    render(<MarkdownRenderer content={content} />);

    expect(await screen.findByText('Tab1')).toBeInTheDocument();
    expect(screen.getByText('Tab2')).toBeInTheDocument();
    expect(screen.getByText('Content for Tab 1')).toBeInTheDocument();
  });

  it('renders markdown outside of tabs correctly', () => {
    const content = `This is markdown outside of tabs.

<Tabs>
<TabItem value="tab1" label="Tab1">Content for Tab 1</TabItem>
</Tabs>`;

    render(<MarkdownRenderer content={content} />);

    expect(screen.getByText('This is markdown outside of tabs.')).toBeInTheDocument();
  });

  it('renders all link variants from markdown component map', () => {
    render(<MarkdownRenderer content="links" />);

    const reactMarkdownMock = jest.requireMock('react-markdown') as jest.Mock;
    const firstCallProps = reactMarkdownMock.mock.calls[0][0] as { components: Record<string, any> };
    const LinkRenderer = firstCallProps.components.a;

    const { container } = render(
      <div>
        {LinkRenderer({ children: 'no-href' })}
        {LinkRenderer({ href: '#section', children: 'hash' })}
        {LinkRenderer({ href: 'mailto:test@example.com', children: 'mail' })}
        {LinkRenderer({ href: 'tel:+905551112233', children: 'tel' })}
        {LinkRenderer({ href: 'https://example.com', children: 'external' })}
        {LinkRenderer({ href: 'relative/path', children: 'relative' })}
        {LinkRenderer({ href: '/', children: 'root' })}
        {LinkRenderer({ href: '/tr/about', children: 'localized-path' })}
        {LinkRenderer({ href: '/about', children: 'internal' })}
      </div>,
    );

    expect(screen.getByText('no-href').tagName.toLowerCase()).toBe('span');
    expect(screen.getByText('no-href')).toHaveClass('theme-text-primary');
    expect(screen.getByText('hash').closest('a')).toHaveAttribute('href', '#section');
    expect(screen.getByText('hash').closest('a')).toHaveClass('theme-text-primary');
    expect(screen.getByText('mail').closest('a')).toHaveAttribute('href', 'mailto:test@example.com');
    expect(screen.getByText('tel').closest('a')).toHaveAttribute('href', 'tel:+905551112233');

    const externalLink = screen.getByText('external').closest('a');
    expect(externalLink).toHaveAttribute('href', 'https://example.com');
    expect(externalLink).toHaveAttribute('target', '_blank');
    expect(externalLink).toHaveAttribute('rel', 'noopener noreferrer');

    expect(screen.getByText('relative').closest('a')).toHaveAttribute('href', 'relative/path');
    expect(screen.getByText('root').closest('a')).toHaveAttribute('href', '/');
    expect(screen.getByText('localized-path').closest('a')).toHaveAttribute('href', '/about');
    expect(screen.getByText('internal').closest('a')).toHaveAttribute('href', '/about');
    expect(container.querySelectorAll('a').length).toBeGreaterThanOrEqual(8);
  });

  it('renders heading components with mapped, fallback, and empty ids', () => {
    render(<MarkdownRenderer content="# Known Heading" />);

    const reactMarkdownMock = jest.requireMock('react-markdown') as jest.Mock;
    const firstCallProps = reactMarkdownMock.mock.calls.at(-1)?.[0] as {
      components: Record<
        string,
        React.ComponentType<{
          children?: React.ReactNode;
          node?: { position?: { start?: { line?: number } } };
        }>
      >;
    };
    const { h1, h2, h3, h4, h5, h6 } = firstCallProps.components;
    const headingProps = (line?: number) => ({
      node: line === undefined ? undefined : { position: { start: { line } } },
    });
    const { container } = render(
      <>
        {React.createElement(h1!, { node: { position: { start: { line: 1 } } } }, 'Known Heading')}
        {React.createElement(h2!, headingProps(999), 'Fallback Heading')}
        {React.createElement(h3!, {}, '   ')}
        {React.createElement(h4!, headingProps(), 'Heading Four')}
        {React.createElement(h5!, headingProps(), 'Heading Five')}
        {React.createElement(h6!, headingProps(), 'Heading Six')}
      </>,
    );

    expect(container.querySelector('#known-heading')).toBeInTheDocument();
    expect(container.querySelector('#fallback-heading')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3 })).not.toHaveAttribute('id');
    expect(screen.getByRole('heading', { level: 4 })).toHaveAttribute('id', 'heading-four');
  });

  it('builds stable heading ids and flattens nested heading content', () => {
    const headingIdMap = buildHeadingIdMap('## Overview\n## Overview\n### Nested **Title**');

    expect(headingIdMap.get(1)).toBe('overview');
    expect(headingIdMap.get(2)).toBe('overview-1');
    expect(headingIdMap.get(3)).toBe('nested-title');
    expect(flattenHeadingText(['Nested ', <strong key="title">Title</strong>])).toBe('Nested Title');
  });

  it('uses document heading ids before, inside, and after tab groups', () => {
    const content = `## Overview

<Tabs>
<TabItem value="first" label="First">

## Overview

</TabItem>
<TabItem value="second" label="Second">

## Overview

</TabItem>
</Tabs>

## Overview`;
    const reactMarkdownMock = jest.requireMock('react-markdown') as jest.Mock;
    reactMarkdownMock.mockClear();
    render(<MarkdownRenderer content={content} />);

    const calls = reactMarkdownMock.mock.calls.map(
      ([props]) =>
        props as {
          children: string;
          components: {
            h2: React.ComponentType<{ node: { position: { start: { line: number } } }; children?: string }>;
          };
        },
    );
    expect(calls).toHaveLength(4);
    const { container } = render(
      <>
        {calls.map((call, index) => {
          const line = call.children.slice(0, call.children.indexOf('## Overview')).split('\n').length;
          return React.createElement(
            call.components.h2,
            { key: index, node: { position: { start: { line } } } },
            'Overview',
          );
        })}
      </>,
    );
    expect(Array.from(container.querySelectorAll('h2'), heading => heading.id)).toEqual([
      'overview',
      'overview-1',
      'overview-2',
      'overview-3',
    ]);
  });
});
