import React, { useEffect, useRef, useState } from 'react';
import Button from 'react-bootstrap/Button';
import OverlayTrigger from 'react-bootstrap/OverlayTrigger';
import Tooltip from 'react-bootstrap/Tooltip';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { Theme } from '@/reducers/theme';

interface CodeBlockProps {
  inline?: boolean;
  className?: string;
  children: React.ReactNode;
  theme: Theme;
  t: (key: string) => string;
  node?: unknown;
  fileName?: string;
  'data-highlight'?: string;
}

type SyntaxHighlighterComponent = typeof import('react-syntax-highlighter').Prism;
type PrismLightStaticApi = {
  registerLanguage?: (name: string, language: unknown) => void;
};
type SyntaxTheme = Record<string, React.CSSProperties>;
type SyntaxAssets = {
  SyntaxHighlighter: SyntaxHighlighterComponent;
  style: SyntaxTheme;
  language: string | null;
  theme: Theme;
};
type SyntaxThemeModule = { default: SyntaxTheme };
type SyntaxLanguageModule = { default?: unknown };

const LIGHT_CODE_COLORS: Record<string, string> = {
  '#90a4ae': '#374151',
  '#f76d47': '#b33c17',
  '#39adb5': '#006b73',
  '#f6a434': '#7c4a00',
  '#6182b8': '#31588f',
  '#aabfc9': '#4b5f6b',
  '#e53935': '#b3261e',
};

const withReadableCodeColors = (theme: SyntaxTheme, colorOverrides: Record<string, string>): SyntaxTheme =>
  Object.fromEntries(
    Object.entries(theme).map(([selector, style]) => {
      const color = typeof style.color === 'string' ? colorOverrides[style.color.toLowerCase()] : undefined;
      return [selector, color ? { ...style, color } : style];
    }),
  ) as SyntaxTheme;

const languageLoaders: Record<string, () => Promise<SyntaxLanguageModule>> = {
  bash: () => import('react-syntax-highlighter/dist/cjs/languages/prism/bash'),
  csv: () => import('react-syntax-highlighter/dist/cjs/languages/prism/csv'),
  go: () => import('react-syntax-highlighter/dist/cjs/languages/prism/go'),
  graphql: () => import('react-syntax-highlighter/dist/cjs/languages/prism/graphql'),
  groovy: () => import('react-syntax-highlighter/dist/cjs/languages/prism/groovy'),
  hcl: () => import('react-syntax-highlighter/dist/cjs/languages/prism/hcl'),
  java: () => import('react-syntax-highlighter/dist/cjs/languages/prism/java'),
  json: () => import('react-syntax-highlighter/dist/cjs/languages/prism/json'),
  kotlin: () => import('react-syntax-highlighter/dist/cjs/languages/prism/kotlin'),
  properties: () => import('react-syntax-highlighter/dist/cjs/languages/prism/properties'),
  protobuf: () => import('react-syntax-highlighter/dist/cjs/languages/prism/protobuf'),
  solidity: () => import('react-syntax-highlighter/dist/cjs/languages/prism/solidity'),
  sql: () => import('react-syntax-highlighter/dist/cjs/languages/prism/sql'),
  toml: () => import('react-syntax-highlighter/dist/cjs/languages/prism/toml'),
  typescript: () => import('react-syntax-highlighter/dist/cjs/languages/prism/typescript'),
  tsx: () => import('react-syntax-highlighter/dist/cjs/languages/prism/tsx'),
  xml: () => import('react-syntax-highlighter/dist/cjs/languages/prism/xml-doc'),
  yaml: () => import('react-syntax-highlighter/dist/cjs/languages/prism/yaml'),
};

const themeLoaders: Record<Theme, () => Promise<SyntaxThemeModule>> = {
  dark: () => import('react-syntax-highlighter/dist/cjs/styles/prism/material-dark'),
  light: () => import('react-syntax-highlighter/dist/cjs/styles/prism/material-light'),
  oceanic: () => import('react-syntax-highlighter/dist/cjs/styles/prism/material-oceanic'),
  forest: () => import('react-syntax-highlighter/dist/cjs/styles/prism/gruvbox-dark'),
};

let syntaxHighlighterPromise: Promise<SyntaxHighlighterComponent> | null = null;
let prismLightApi: PrismLightStaticApi | null = null;
const languagePromises = new Map<string, Promise<void>>();
const themePromises = new Map<Theme, Promise<SyntaxTheme>>();
const registeredLanguages = new Set<string>();

const loadSyntaxHighlighter = (): Promise<SyntaxHighlighterComponent> => {
  syntaxHighlighterPromise ??= import('react-syntax-highlighter/dist/cjs/prism-light').then(module => {
    prismLightApi = module.default as unknown as PrismLightStaticApi;
    return module.default as unknown as SyntaxHighlighterComponent;
  });
  return syntaxHighlighterPromise;
};

const loadSyntaxLanguage = (language: string | null): Promise<void> => {
  if (!language || !languageLoaders[language]) return Promise.resolve();

  let languagePromise = languagePromises.get(language);
  if (!languagePromise) {
    languagePromise = languageLoaders[language]().then(languageModule => {
      if (!registeredLanguages.has(language) && prismLightApi?.registerLanguage) {
        prismLightApi.registerLanguage(language, languageModule.default ?? languageModule);
        registeredLanguages.add(language);
      }
    });
    languagePromises.set(language, languagePromise);
  }

  return languagePromise;
};

const loadSyntaxTheme = (theme: Theme): Promise<SyntaxTheme> => {
  let themePromise = themePromises.get(theme);
  if (!themePromise) {
    themePromise = themeLoaders[theme]().then(themeModule => {
      switch (theme) {
        case 'dark':
          return withReadableCodeColors(themeModule.default, { '#616161': '#adb9bf' });
        case 'light':
          return withReadableCodeColors(themeModule.default, LIGHT_CODE_COLORS);
        case 'oceanic':
          return withReadableCodeColors(themeModule.default, { '#546e7a': '#a9c1cb' });
        default:
          return themeModule.default;
      }
    });
    themePromises.set(theme, themePromise);
  }

  return themePromise;
};

const loadSyntaxAssets = async (language: string | null, theme: Theme): Promise<SyntaxAssets> => {
  const [SyntaxHighlighter, syntaxTheme] = await Promise.all([
    loadSyntaxHighlighter(),
    loadSyntaxTheme(theme),
    loadSyntaxLanguage(language),
  ]);
  return { SyntaxHighlighter, style: syntaxTheme, language, theme };
};

const LANGUAGE_ALIASES: Record<string, string> = {
  gotemplate: 'text',
  html: 'xml',
  ldif: 'properties',
  plaintext: 'text',
  proto: 'protobuf',
  sol: 'solidity',
  shell: 'bash',
  sh: 'bash',
  text: 'text',
  xml: 'xml',
  yml: 'yaml',
};

const TERMINAL_LANGUAGES = new Set(['bash', 'sh', 'shell', 'zsh', 'console', 'terminal', 'powershell', 'ps1', 'cmd']);

export const resolveLanguage = (language: string | undefined): string | null => {
  if (!language) {
    return null;
  }
  const normalized = language.toLowerCase();
  if (LANGUAGE_ALIASES[normalized] === 'text') {
    return null;
  }
  return LANGUAGE_ALIASES[normalized] ?? normalized;
};

export const toNonEmptyString = (value: unknown): string | null => {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length ? trimmed : null;
  }
  if (Array.isArray(value)) {
    const joined = value
      .map(item => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean)
      .join(' ')
      .trim();
    return joined.length ? joined : null;
  }
  return null;
};

export const extractCodeMeta = (node: unknown): string | null => {
  if (!node || typeof node !== 'object') return null;

  const nodeObject = node as {
    data?: {
      meta?: unknown;
      hProperties?: Record<string, unknown>;
    };
    properties?: Record<string, unknown>;
  };

  const fromData = toNonEmptyString(nodeObject.data?.meta);
  if (fromData) return fromData;

  const candidateProps = [nodeObject.properties, nodeObject.data?.hProperties];
  const keys = ['meta', 'metastring', 'data-meta', 'dataMeta', 'data-filename', 'dataFilename', 'data-file-name'];

  for (const props of candidateProps) {
    if (!props) continue;
    for (const key of keys) {
      const value = toNonEmptyString(props[key]);
      if (value) return value;
    }
  }

  return null;
};

export const extractMetaAttribute = (meta: string, key: string): string | null => {
  const quoted = new RegExp(String.raw`(?:^|\s|\{)${key}\s*=\s*("([^"]+)"|'([^']+)')`, 'i').exec(meta);
  if (quoted) {
    const value = quoted[2] ?? quoted[3];
    return value?.trim() || null;
  }

  const unquoted = new RegExp(String.raw`(?:^|\s|\{)${key}\s*=\s*([^\s}]+)`, 'i').exec(meta);
  if (unquoted) {
    return unquoted[1]?.trim() || null;
  }

  return null;
};

export const extractCodeFileName = (meta: string | null): string | null => {
  if (!meta) return null;

  const keys = ['filename', 'file', 'title', 'path'];
  for (const key of keys) {
    const value = extractMetaAttribute(meta, key);
    if (value) return value;
  }

  if (!meta.includes('=') && !meta.includes('{') && !meta.includes('}')) {
    const maybePath = meta.trim();
    if (/[./\\]/.test(maybePath)) {
      return maybePath;
    }
  }

  return null;
};

const hasTerminalPrompt = (line: string): boolean => {
  const prompt = line.trimStart();
  if (prompt.startsWith('$') || (prompt.startsWith('PS ') && prompt.includes('>'))) {
    return true;
  }

  const firstCharacter = prompt.codePointAt(0) ?? 0;
  return (
    firstCharacter >= 65 && firstCharacter <= 90 && prompt[1] === ':' && prompt[2] === '\\' && prompt.includes('>', 3)
  );
};

export const isTerminalSnippet = (
  language: string | undefined,
  resolvedLanguage: string | null,
  codeText: string,
): boolean => {
  const normalized = (resolvedLanguage ?? language ?? '').toLowerCase();
  if (TERMINAL_LANGUAGES.has(normalized)) return true;
  return codeText.split('\n').some(hasTerminalPrompt);
};

export const toCodeText = (node: React.ReactNode): string => {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(toCodeText).join('');
  }
  return '';
};

export const getSyntaxTheme = (theme: Theme, themes: Record<Theme, SyntaxTheme>): SyntaxTheme => themes[theme];

export const extractHighlightComments = (value: string) => {
  const output: string[] = [];
  const lines = new Set<number>();
  let block = false;
  let next = false;
  for (const line of value.split('\n')) {
    const marker =
      /^\s*(?:\/\/|#|\/\*|\{\/\*|<!--)\s*(highlight-next-line|highlight-start|highlight-end)\s*(?:\*\/\}|\*\/|-->)?\s*$/.exec(
        line,
      )?.[1];
    if (marker) {
      if (marker === 'highlight-start') block = true;
      else if (marker === 'highlight-end') block = false;
      else next = true;
      continue;
    }
    output.push(line);
    if (block || next) lines.add(output.length);
    next = false;
  }
  return { code: output.join('\n'), lines };
};

const renderFallbackCodeBlock = (className: string | undefined, codeText: string) => (
  <pre className={className}>
    <code role="code">{codeText}</code>
  </pre>
);

const CodeBlock: React.FC<Readonly<CodeBlockProps>> = ({
  inline,
  className,
  children,
  theme,
  t,
  node,
  fileName,
  'data-highlight': highlight,
  ...props
}) => {
  const [isCopied, setIsCopied] = useState(false);
  const [showLineNumbers, setShowLineNumbers] = useState(false);
  const [syntaxAssets, setSyntaxAssets] = useState<SyntaxAssets | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const match = /language-(\w+)/.exec(className ?? '');
  const hasLanguage = Boolean(match);
  const language = match?.[1];
  const resolvedLanguage = resolveLanguage(language);
  const rawCodeText = toCodeText(children).replace(/\n$/, '');
  const commentHighlights = highlight
    ? { code: rawCodeText, lines: new Set<number>() }
    : extractHighlightComments(rawCodeText);
  const codeText = commentHighlights.code;
  const codeLines = codeText.split('\n');
  const isMultiline = codeText.includes('\n');
  const codeMeta = extractCodeMeta(node);
  const displayedCodeFileName = fileName ?? extractCodeFileName(codeMeta);
  const showFileNameBadge = Boolean(displayedCodeFileName) && !isTerminalSnippet(language, resolvedLanguage, codeText);
  const highlightedLines = commentHighlights.lines;
  for (const part of (highlight ?? '').split(',')) {
    const matchRange = /^\s*(\d+)(?:\s*-\s*(\d+))?\s*$/.exec(part);
    if (!matchRange) continue;
    const start = Number(matchRange[1]);
    const requestedEnd = Number(matchRange[2] ?? start);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(requestedEnd) || start < 1) continue;
    const end = Math.min(requestedEnd, codeLines.length);
    for (let line = start; line <= end; line++) highlightedLines.add(line);
  }

  useEffect(() => {
    if (process.env.NODE_ENV === 'test' || inline || !hasLanguage) {
      return;
    }

    const element = containerRef.current;
    if (!element) return;

    let isMounted = true;
    let observer: IntersectionObserver | null = null;
    const loadAssets = () => {
      void loadSyntaxAssets(resolvedLanguage, theme)
        .then(assets => {
          if (isMounted) {
            setSyntaxAssets(assets);
          }
        })
        .catch(error => {
          console.error('Unable to load syntax highlighting assets', error);
        });
    };

    if (typeof IntersectionObserver === 'undefined') {
      loadAssets();
      return () => {
        isMounted = false;
      };
    }

    observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          observer?.disconnect();
          loadAssets();
        }
      },
      { rootMargin: '320px 0px' },
    );
    observer.observe(element);

    return () => {
      isMounted = false;
      observer?.disconnect();
    };
  }, [hasLanguage, inline, resolvedLanguage, theme]);

  const copyToClipboard = async () => {
    const clipboard = navigator.clipboard;
    if (!codeText || !clipboard?.writeText) {
      return;
    }

    try {
      await clipboard.writeText(codeText);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    } catch (error) {
      console.error('Unable to copy code snippet', error);
    }
  };

  if (inline) {
    return (
      <code className={className} {...props}>
        {children}
      </code>
    );
  }

  if (!match) {
    return (
      <code className={className} {...props}>
        {children}
      </code>
    );
  }

  const currentSyntaxAssets =
    syntaxAssets?.theme === theme && syntaxAssets.language === resolvedLanguage ? syntaxAssets : null;
  const SyntaxHighlighter = currentSyntaxAssets?.SyntaxHighlighter;
  const shouldShowLineNumbersTooltip = showLineNumbers
    ? t('common.codeBlock.hideLineNumbers')
    : t('common.codeBlock.showLineNumbers');
  const highlightedContent =
    SyntaxHighlighter && currentSyntaxAssets ? (
      <SyntaxHighlighter
        style={currentSyntaxAssets.style}
        language={resolvedLanguage ?? language}
        PreTag="div"
        showLineNumbers={showLineNumbers || highlightedLines.size > 0}
        lineNumberStyle={showLineNumbers ? undefined : { display: 'none' }}
        wrapLines={highlightedLines.size > 0}
        lineProps={line => (highlightedLines.has(line) ? { className: 'code-highlighted-line' } : {})}
        customStyle={{ padding: '2.5rem 1rem 1rem' }}
        {...props}
      >
        {codeText}
      </SyntaxHighlighter>
    ) : highlightedLines.size ? (
      <pre className={className}>
        <code role="code">
          {codeLines.map((line, index) => (
            <span key={index} className={highlightedLines.has(index + 1) ? 'code-highlighted-line' : undefined}>
              {line}
              {index < codeLines.length - 1 ? '\n' : ''}
            </span>
          ))}
        </code>
      </pre>
    ) : (
      renderFallbackCodeBlock(className, codeText)
    );

  return (
    <div ref={containerRef} className="code-block-container">
      {language || showFileNameBadge ? (
        <div className="code-meta-badges">
          {language && <span className="code-language-badge">{language.toUpperCase()}</span>}
          {showFileNameBadge && <span className="code-file-badge">{displayedCodeFileName}</span>}
        </div>
      ) : null}
      {isMultiline ? (
        <OverlayTrigger
          placement="top"
          overlay={<Tooltip id="line-numbers-tooltip">{shouldShowLineNumbersTooltip}</Tooltip>}
        >
          <Button
            className="line-numbers-button"
            size="sm"
            aria-label={shouldShowLineNumbersTooltip}
            onClick={() => setShowLineNumbers(prev => !prev)}
          >
            <FontAwesomeIcon icon={showLineNumbers ? 'eye-slash' : 'eye'} className="fa-icon" />
          </Button>
        </OverlayTrigger>
      ) : null}

      {highlightedContent}
      <OverlayTrigger
        placement="top"
        overlay={
          <Tooltip id="copy-tooltip">{isCopied ? t('common.codeBlock.copied') : t('common.codeBlock.copy')}</Tooltip>
        }
      >
        <Button className="copy-button" size="sm" aria-label={t('common.codeBlock.copy')} onClick={copyToClipboard}>
          <FontAwesomeIcon icon={isCopied ? 'check' : 'copy'} className="me-2 fa-icon" />
        </Button>
      </OverlayTrigger>
    </div>
  );
};

export default CodeBlock;
