import React, { useEffect, useState } from 'react';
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
}

type SyntaxHighlighterComponent = typeof import('react-syntax-highlighter').Prism;
type PrismLightStaticApi = {
  registerLanguage?: (name: string, language: unknown) => void;
};
type SyntaxTheme = Record<string, React.CSSProperties>;
type SyntaxAssets = {
  SyntaxHighlighter: SyntaxHighlighterComponent;
  themes: {
    dark: SyntaxTheme;
    light: SyntaxTheme;
    oceanic: SyntaxTheme;
    forest: SyntaxTheme;
  };
};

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

let syntaxAssetsPromise: Promise<SyntaxAssets> | null = null;
const registeredLanguages = new Set<string>();

const loadSyntaxAssets = async (): Promise<SyntaxAssets> => {
  syntaxAssetsPromise ??= Promise.all([
    import('react-syntax-highlighter/dist/cjs/prism-light'),
    import('react-syntax-highlighter/dist/cjs/styles/prism/material-dark'),
    import('react-syntax-highlighter/dist/cjs/styles/prism/material-oceanic'),
    import('react-syntax-highlighter/dist/cjs/styles/prism/gruvbox-dark'),
    import('react-syntax-highlighter/dist/cjs/styles/prism/material-light'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/bash'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/csv'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/go'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/graphql'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/groovy'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/hcl'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/java'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/json'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/kotlin'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/properties'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/protobuf'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/solidity'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/sql'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/toml'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/typescript'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/tsx'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/xml-doc'),
    import('react-syntax-highlighter/dist/cjs/languages/prism/yaml'),
  ]).then(
    ([
      prismLightLib,
      darkStyle,
      oceanicStyle,
      forestStyle,
      lightStyle,
      bashLang,
      csvLang,
      goLang,
      graphqlLang,
      groovyLang,
      hclLang,
      javaLang,
      jsonLang,
      kotlinLang,
      propertiesLang,
      protobufLang,
      solidityLang,
      sqlLang,
      tomlLang,
      typescriptLang,
      tsxLang,
      xmlLang,
      yamlLang,
    ]) => {
      const SyntaxHighlighter = prismLightLib.default as unknown as SyntaxHighlighterComponent;
      const prismLightApi = prismLightLib.default as unknown as PrismLightStaticApi;
      const registerLanguage = (name: string, languageModule: unknown) => {
        if (registeredLanguages.has(name) || !prismLightApi.registerLanguage) {
          return;
        }
        prismLightApi.registerLanguage(name, (languageModule as { default?: unknown }).default ?? languageModule);
        registeredLanguages.add(name);
      };

      registerLanguage('bash', bashLang);
      registerLanguage('csv', csvLang);
      registerLanguage('go', goLang);
      registerLanguage('graphql', graphqlLang);
      registerLanguage('groovy', groovyLang);
      registerLanguage('hcl', hclLang);
      registerLanguage('java', javaLang);
      registerLanguage('json', jsonLang);
      registerLanguage('kotlin', kotlinLang);
      registerLanguage('properties', propertiesLang);
      registerLanguage('protobuf', protobufLang);
      registerLanguage('solidity', solidityLang);
      registerLanguage('sql', sqlLang);
      registerLanguage('toml', tomlLang);
      registerLanguage('typescript', typescriptLang);
      registerLanguage('tsx', tsxLang);
      registerLanguage('xml', xmlLang);
      registerLanguage('yaml', yamlLang);

      return {
        SyntaxHighlighter,
        themes: {
          dark: withReadableCodeColors(darkStyle.default, { '#616161': '#adb9bf' }),
          light: withReadableCodeColors(lightStyle.default, LIGHT_CODE_COLORS),
          oceanic: withReadableCodeColors(oceanicStyle.default, { '#546e7a': '#a9c1cb' }),
          forest: forestStyle.default,
        },
      };
    },
  );

  return syntaxAssetsPromise;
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

export const getSyntaxTheme = (theme: Theme, themes: SyntaxAssets['themes']): SyntaxTheme => {
  switch (theme) {
    case 'dark':
      return themes.dark;
    case 'oceanic':
      return themes.oceanic;
    case 'forest':
      return themes.forest;
    default:
      return themes.light;
  }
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
  ...props
}) => {
  const [isCopied, setIsCopied] = useState(false);
  const [showLineNumbers, setShowLineNumbers] = useState(false);
  const [syntaxAssets, setSyntaxAssets] = useState<SyntaxAssets | null>(null);
  const match = /language-(\w+)/.exec(className ?? '');
  const hasLanguage = Boolean(match);
  const language = match?.[1];
  const resolvedLanguage = resolveLanguage(language);
  const codeText = toCodeText(children).replace(/\n$/, '');
  const isMultiline = codeText.includes('\n');
  const codeMeta = extractCodeMeta(node);
  const displayedCodeFileName = fileName ?? extractCodeFileName(codeMeta);
  const showFileNameBadge = Boolean(displayedCodeFileName) && !isTerminalSnippet(language, resolvedLanguage, codeText);

  useEffect(() => {
    if (process.env.NODE_ENV === 'test' || inline || !hasLanguage) {
      return;
    }

    let isMounted = true;
    void loadSyntaxAssets()
      .then(assets => {
        if (isMounted) {
          setSyntaxAssets(assets);
        }
      })
      .catch(error => {
        console.error('Unable to load syntax highlighting assets', error);
      });

    return () => {
      isMounted = false;
    };
  }, [inline, hasLanguage]);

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

  const syntaxTheme = syntaxAssets ? getSyntaxTheme(theme, syntaxAssets.themes) : null;
  const SyntaxHighlighter = syntaxAssets?.SyntaxHighlighter;
  const shouldShowLineNumbersTooltip = showLineNumbers
    ? t('common.codeBlock.hideLineNumbers')
    : t('common.codeBlock.showLineNumbers');
  const highlightedContent =
    SyntaxHighlighter && syntaxTheme ? (
      <SyntaxHighlighter
        style={syntaxTheme}
        language={resolvedLanguage ?? language}
        PreTag="div"
        showLineNumbers={showLineNumbers}
        customStyle={{ padding: '2.5rem 1rem 1rem' }}
        {...props}
      >
        {codeText}
      </SyntaxHighlighter>
    ) : (
      renderFallbackCodeBlock(className, codeText)
    );

  return (
    <div className="code-block-container">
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
