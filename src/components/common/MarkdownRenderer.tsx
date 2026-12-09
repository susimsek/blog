import React, { useMemo } from 'react';
import dynamic from 'next/dynamic';
import ReactMarkdown, { Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkDirective from 'remark-directive';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize from 'rehype-sanitize';
import Table from 'react-bootstrap/Table';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faCircleInfo,
  faTriangleExclamation,
  faLightbulb,
  faCircleExclamation,
} from '@fortawesome/free-solid-svg-icons';
import { useAppSelector } from '@/config/store';
import { useTranslation } from 'react-i18next';
import CodeBlock from '@/components/common/CodeBlock';
import { splitMdxTabs } from '@/lib/mdxTabs';
import markdownSchema from '@/config/markdownSchema';
import type { Theme } from '@/reducers/theme';
import Link, { localizeHref } from '@/components/common/Link';
import { useLocale } from '@/i18n/useLocale';
import remarkCodeFilenameAttribute from '@/lib/remarkCodeFilenameAttribute';
import { extractCodeFilenameByStartLine } from '@/lib/codeFilenameMap';
import { buildHeadingIdMap, flattenHeadingText, slugifyHeading } from '@/lib/markdownHeadings';

const MarkdownTabsRenderer = dynamic(() => import('./MarkdownTabsRenderer'), {
  loading: () => null,
});
const MermaidDiagram = dynamic(() => import('./MermaidDiagram'), { loading: () => null });

interface MarkdownRendererProps {
  content: string;
}

const isExternalHttpUrl = (href: string) => href.startsWith('http://') || href.startsWith('https://');

const localizeInternalPath = (href: string, locale: string) => localizeHref(href, locale);

const createMarkdownComponents = (
  theme: Theme,
  t: (key: string) => string,
  currentLocale: string,
  resolveHeadingId: (line: number | undefined, text: string) => string,
  codeFileNameByLine?: Map<number, string>,
): Components => ({
  aside: ({ children, node: _node, ...props }) => {
    void _node;
    const classes = props.className ?? '';
    if (!classes.split(/\s+/).includes('markdown-alert')) return <aside {...props}>{children}</aside>;
    const icon = classes.includes('markdown-alert-danger')
      ? faCircleExclamation
      : classes.includes('markdown-alert-warning') || classes.includes('markdown-alert-caution')
        ? faTriangleExclamation
        : classes.includes('markdown-alert-tip')
          ? faLightbulb
          : faCircleInfo;
    return (
      <aside {...props}>
        <FontAwesomeIcon icon={icon} aria-hidden="true" className="markdown-alert-icon" />
        <div className="markdown-alert-content">{children}</div>
      </aside>
    );
  },
  pre: ({ children }) => {
    if (React.isValidElement<{ className?: string }>(children) && children.props.className === 'language-mermaid') {
      return <>{children}</>;
    }
    return <pre>{children}</pre>;
  },
  code: ({
    inline,
    className,
    children,
    node,
    ...rest
  }: {
    inline?: boolean;
    className?: string;
    children?: React.ReactNode;
    node?: {
      position?: {
        start?: {
          line?: number;
        };
      };
    };
  }) =>
    className === 'language-mermaid' ? (
      <MermaidDiagram source={String(children).replace(/\n$/, '')} />
    ) : (
      <CodeBlock
        inline={inline}
        className={className}
        theme={theme}
        t={t}
        node={node}
        fileName={
          typeof node?.position?.start?.line === 'number'
            ? codeFileNameByLine?.get(node.position.start.line)
            : undefined
        }
        {...rest}
      >
        {children}
      </CodeBlock>
    ),
  table: ({ children }: { children?: React.ReactNode }) => (
    <Table striped bordered>
      {children}
    </Table>
  ),
  th: ({ children }: { children?: React.ReactNode }) => <th>{children}</th>,
  td: ({ children }: { children?: React.ReactNode }) => <td>{children}</td>,
  a: ({ href, children }: { href?: string; children?: React.ReactNode }) => {
    if (!href) {
      return <span className="text-decoration-none theme-text-primary">{children}</span>;
    }

    if (href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) {
      return (
        <a href={href} className="text-decoration-none theme-text-primary">
          {children}
        </a>
      );
    }

    if (isExternalHttpUrl(href)) {
      return (
        <a href={href} target="_blank" rel="noopener noreferrer" className="text-decoration-none theme-text-primary">
          {children}
        </a>
      );
    }

    if (!href.startsWith('/')) {
      // Keep relative links as-is (same tab).
      return (
        <a href={href} className="text-decoration-none theme-text-primary">
          {children}
        </a>
      );
    }

    const localizedHref = localizeInternalPath(href, currentLocale);
    return (
      <Link href={localizedHref} skipLocaleHandling className="text-decoration-none theme-text-primary">
        {children}
      </Link>
    );
  },
  h1: ({ children, node, ...props }) => {
    const headingText = flattenHeadingText(children).trim();
    const id = headingText ? resolveHeadingId(node?.position?.start?.line, headingText) : undefined;
    return (
      <h1 id={id} {...props}>
        {children}
      </h1>
    );
  },
  h2: ({ children, node, ...props }) => {
    const headingText = flattenHeadingText(children).trim();
    const id = headingText ? resolveHeadingId(node?.position?.start?.line, headingText) : undefined;
    return (
      <h2 id={id} {...props}>
        {children}
      </h2>
    );
  },
  h3: ({ children, node, ...props }) => {
    const headingText = flattenHeadingText(children).trim();
    const id = headingText ? resolveHeadingId(node?.position?.start?.line, headingText) : undefined;
    return (
      <h3 id={id} {...props}>
        {children}
      </h3>
    );
  },
  h4: ({ children, node, ...props }) => {
    const headingText = flattenHeadingText(children).trim();
    const id = headingText ? resolveHeadingId(node?.position?.start?.line, headingText) : undefined;
    return (
      <h4 id={id} {...props}>
        {children}
      </h4>
    );
  },
  h5: ({ children, node, ...props }) => {
    const headingText = flattenHeadingText(children).trim();
    const id = headingText ? resolveHeadingId(node?.position?.start?.line, headingText) : undefined;
    return (
      <h5 id={id} {...props}>
        {children}
      </h5>
    );
  },
  h6: ({ children, node, ...props }) => {
    const headingText = flattenHeadingText(children).trim();
    const id = headingText ? resolveHeadingId(node?.position?.start?.line, headingText) : undefined;
    return (
      <h6 id={id} {...props}>
        {children}
      </h6>
    );
  },
});

const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content }) => {
  const { t } = useTranslation('common');
  const theme = useAppSelector(state => state.theme.theme);
  const currentLocale = useLocale();
  const headingIdMap = useMemo(() => buildHeadingIdMap(content), [content]);

  const createComponentsForContent = useMemo(
    () =>
      (segmentContent: string, lineOffset = 0) =>
        createMarkdownComponents(
          theme,
          t,
          currentLocale,
          (line, headingText) =>
            typeof line === 'number'
              ? (headingIdMap.get(line + lineOffset) ?? slugifyHeading(headingText))
              : slugifyHeading(headingText),
          extractCodeFilenameByStartLine(segmentContent),
        ),
    [currentLocale, headingIdMap, t, theme],
  );

  const segments = useMemo(() => splitMdxTabs(content), [content]);

  return (
    <>
      {segments.map(segment => {
        if (segment.type === 'tabs') {
          return (
            <MarkdownTabsRenderer
              key={segment.id}
              group={segment.group}
              components={createComponentsForContent(content)}
              createComponents={createComponentsForContent}
            />
          );
        }

        const offset = Number(segment.id.slice('markdown-'.length));
        const lineOffset = content.slice(0, offset).split('\n').length - 1;
        const MarkdownComponents = createComponentsForContent(segment.content, lineOffset);

        return (
          <ReactMarkdown
            key={segment.id}
            remarkPlugins={[remarkGfm, remarkDirective, [remarkCodeFilenameAttribute, { locale: currentLocale }]]}
            rehypePlugins={[rehypeRaw, [rehypeSanitize, markdownSchema]]}
            components={MarkdownComponents}
          >
            {segment.content}
          </ReactMarkdown>
        );
      })}
    </>
  );
};

export default MarkdownRenderer;
