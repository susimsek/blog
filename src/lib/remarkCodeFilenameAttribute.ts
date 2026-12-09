type MarkdownNode = {
  type: string;
  children?: MarkdownNode[];
  meta?: string | null;
  value?: string;
  name?: string;
  data?: {
    hName?: string;
    directiveLabel?: boolean;
    hProperties?: Record<string, unknown>;
  };
};

export const toTrimmed = (value: string | null | undefined): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
};

export const extractMetaAttribute = (meta: string, key: string): string | null => {
  const quoted = new RegExp(String.raw`(?:^|\s|\{)${key}\s*=\s*("([^"]+)"|'([^']+)')`, 'i').exec(meta);
  if (quoted) {
    return toTrimmed(quoted[2] ?? quoted[3]);
  }

  const unquoted = new RegExp(String.raw`(?:^|\s|\{)${key}\s*=\s*([^\s}]+)`, 'i').exec(meta);
  return toTrimmed(unquoted?.[1] ?? null);
};

export const extractFilename = (meta: string | null | undefined): string | null => {
  const normalizedMeta = toTrimmed(meta);
  if (!normalizedMeta) return null;

  const keys = ['filename', 'file', 'title', 'path'];
  for (const key of keys) {
    const value = extractMetaAttribute(normalizedMeta, key);
    if (value) return value;
  }

  if (!normalizedMeta.includes('=') && !normalizedMeta.includes('{') && !normalizedMeta.includes('}')) {
    if (/[./\\]/.test(normalizedMeta)) {
      return normalizedMeta;
    }
  }

  return null;
};

const alertTitles: Record<string, Record<string, string>> = {
  en: {
    note: 'Note',
    tip: 'Tip',
    info: 'Info',
    warning: 'Warning',
    danger: 'Danger',
    important: 'Important',
    caution: 'Caution',
  },
  tr: {
    note: 'Not',
    tip: 'İpucu',
    info: 'Bilgi',
    warning: 'Uyarı',
    danger: 'Tehlike',
    important: 'Önemli',
    caution: 'Dikkat',
  },
};

export const visit = (node: MarkdownNode, locale = 'en'): void => {
  if (
    node.type === 'containerDirective' &&
    node.name &&
    ['note', 'tip', 'info', 'warning', 'danger'].includes(node.name)
  ) {
    node.data ??= {};
    node.data.hName = 'aside';
    node.data.hProperties = { className: ['markdown-alert', `markdown-alert-${node.name}`] };
    node.children ??= [];
    if (!node.children[0]?.data?.directiveLabel) {
      node.children.unshift({
        type: 'paragraph',
        children: [{ type: 'text', value: (alertTitles[locale] ?? alertTitles.en)[node.name] }],
      });
    }
  }
  if (node.type === 'code') {
    const highlight = /(?:^|\s)\{([\d, -]+)\}(?:\s|$)/.exec(node.meta ?? '')?.[1];
    if (highlight) {
      node.data ??= {};
      node.data.hProperties ??= {};
      node.data.hProperties.dataHighlight = highlight;
    }
    const filename = extractFilename(node.meta);
    if (filename) {
      node.data ??= {};
      node.data.hProperties ??= {};
      if (!node.data.hProperties['data-filename']) {
        node.data.hProperties['data-filename'] = filename;
      }
    }
  }

  if (node.type === 'blockquote') {
    const text = node.children?.[0]?.children?.[0];
    const match = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\r?\n|$)/i.exec(text?.value ?? '');
    if (match && text?.value) {
      text.value = `${(alertTitles[locale] ?? alertTitles.en)[match[1].toLowerCase()]}: ${text.value.slice(match[0].length)}`;
      node.data ??= {};
      node.data.hProperties ??= {};
      node.data.hProperties.className = ['markdown-alert', `markdown-alert-${match[1].toLowerCase()}`];
    }
  }

  for (const child of node.children ?? []) {
    visit(child, locale);
  }
};

const remarkCodeFilenameAttribute = (options?: { locale?: string }) => (tree: MarkdownNode) => {
  visit(tree, options?.locale);
};

export default remarkCodeFilenameAttribute;
