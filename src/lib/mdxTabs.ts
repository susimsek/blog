import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkMdx from 'remark-mdx';

type MdxNode = {
  type: string;
  name?: string;
  value?: string;
  attributes?: Array<{ type: string; name?: string; value?: unknown }>;
  children?: MdxNode[];
  position?: { start: { offset?: number; line?: number }; end: { offset?: number } };
};

export type MdxTab = { value: string; label: string; content: string; default?: boolean; sourceLine?: number };
export type MdxTabGroup = {
  group?: string;
  defaultValue?: string | null;
  queryString?: string | boolean;
  lazy?: boolean;
  className?: string;
  items: MdxTab[];
};

type ExpressionNode = {
  type: string;
  value?: unknown;
  name?: string;
  computed?: boolean;
  kind?: string;
  method?: boolean;
  key?: ExpressionNode;
  properties?: ExpressionNode[];
  elements?: ExpressionNode[];
  expression?: ExpressionNode;
};

const tabValuesAttribute = (node: MdxNode): Array<{ value: string; label: string }> | undefined => {
  const attr = node.attributes?.find(item => item.type === 'mdxJsxAttribute' && item.name === 'values');
  if (!attr || !attr.value || typeof attr.value !== 'object' || !('data' in attr.value)) return undefined;
  const data = attr.value.data as { estree?: { body?: ExpressionNode[] } } | undefined;
  const expression = data?.estree?.body?.[0]?.expression;
  if (expression?.type !== 'ArrayExpression' || !expression.elements?.length) return undefined;
  const values: Array<{ value: string; label: string }> = [];
  for (const element of expression.elements) {
    if (element?.type !== 'ObjectExpression' || !element.properties) return undefined;
    const fields: Record<string, string> = {};
    for (const property of element.properties) {
      const key = property.key?.type === 'Identifier' ? property.key.name : property.key?.value;
      const value = property.value as unknown as ExpressionNode | undefined;
      if (
        property.type !== 'Property' ||
        property.computed ||
        property.kind !== 'init' ||
        property.method ||
        typeof key !== 'string' ||
        !['value', 'label'].includes(key) ||
        key in fields ||
        value?.type !== 'Literal' ||
        typeof value.value !== 'string'
      )
        return undefined;
      fields[key] = value.value;
    }
    if (!fields.value || !fields.label || values.some(item => item.value === fields.value)) return undefined;
    values.push({ value: fields.value, label: fields.label });
  }
  return values;
};
export type MarkdownSegment =
  { id: string; type: 'markdown'; content: string } | { id: string; type: 'tabs'; group: MdxTabGroup };

const literalAttribute = (node: MdxNode, name: string): string | boolean | null | undefined => {
  const attr = node.attributes?.find(item => item.type === 'mdxJsxAttribute' && item.name === name);
  if (!attr) return undefined;
  if (attr.value === null) return true;
  if (typeof attr.value === 'string') return attr.value;
  if (attr.value && typeof attr.value === 'object' && 'value' in attr.value) {
    if (attr.value.value === 'null') return null;
    if (attr.value.value === 'true') return true;
    if (attr.value.value === 'false') return false;
  }
  return undefined;
};

/** Parse declarative MDX without evaluating imports or expressions. */
export const splitMdxTabs = (content: string): MarkdownSegment[] => {
  const fallback: MarkdownSegment[] = [{ id: 'markdown-0', type: 'markdown', content }];
  if (!content.includes('<Tabs') && !content.includes('@theme/Tabs') && !content.includes('@theme/TabItem'))
    return fallback;
  try {
    const tree = unified().use(remarkParse).use(remarkMdx).parse(content) as unknown as MdxNode;
    const ranges: Array<{ start: number; end: number; group?: MdxTabGroup }> = [];
    for (const node of tree.children ?? []) {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (start === undefined || end === undefined) continue;
      if (
        node.type === 'mdxjsEsm' &&
        (node.value ?? '')
          .split('\n')
          .every(line => /^\s*import\s+(?:Tabs|TabItem)\s+from\s+['"]@theme\/(?:Tabs|TabItem)['"];?\s*$/.test(line))
      ) {
        ranges.push({ start, end });
        continue;
      }
      if (node.type !== 'mdxJsxFlowElement' || node.name !== 'Tabs') continue;
      if (
        node.attributes?.some(
          a =>
            a.type !== 'mdxJsxAttribute' ||
            !['groupId', 'defaultValue', 'queryString', 'lazy', 'className', 'values'].includes(a.name ?? '') ||
            (a.name === 'values'
              ? tabValuesAttribute(node) === undefined
              : literalAttribute(node, a.name ?? '') === undefined),
        )
      )
        continue;
      if (
        (node.children ?? []).some(
          child =>
            child.name !== 'TabItem' &&
            (child.type !== 'paragraph' ||
              (child.children ?? []).some(
                item => item.name !== 'TabItem' && !(item.type === 'text' && !item.value?.trim()),
              )),
        )
      )
        continue;
      const nodes = (node.children ?? []).flatMap(child =>
        child.name === 'TabItem'
          ? [child]
          : child.type === 'paragraph'
            ? (child.children ?? []).filter(item => item.name === 'TabItem')
            : [],
      );
      if (
        !nodes.length ||
        nodes.some(
          item =>
            typeof literalAttribute(item, 'value') !== 'string' ||
            item.attributes?.some(
              a =>
                a.type !== 'mdxJsxAttribute' ||
                !['value', 'label', 'default'].includes(a.name ?? '') ||
                literalAttribute(item, a.name ?? '') === undefined,
            ),
        )
      )
        continue;
      const group = literalAttribute(node, 'groupId');
      const defaultValue = literalAttribute(node, 'defaultValue');
      const queryString = literalAttribute(node, 'queryString');
      const lazy = literalAttribute(node, 'lazy');
      const className = literalAttribute(node, 'className');
      const values = tabValuesAttribute(node);
      if (
        (group !== undefined && typeof group !== 'string') ||
        (defaultValue !== undefined && defaultValue !== null && typeof defaultValue !== 'string') ||
        (queryString !== undefined && typeof queryString !== 'string' && typeof queryString !== 'boolean') ||
        (lazy !== undefined && typeof lazy !== 'boolean') ||
        (className !== undefined && typeof className !== 'string')
      )
        continue;
      const items = nodes.map(item => {
        const value = literalAttribute(item, 'value') as string;
        const label = literalAttribute(item, 'label');
        const first = item.children?.[0]?.position?.start.offset;
        const last = item.children?.at(-1)?.position?.end.offset;
        return {
          value,
          label: typeof label === 'string' ? label : value,
          default: literalAttribute(item, 'default') === true,
          content: first === undefined || last === undefined ? '' : content.slice(first, last),
          sourceLine: item.children?.[0]?.position?.start.line,
        };
      });
      if (
        values &&
        (values.length !== items.length || values.some(entry => !items.some(item => item.value === entry.value)))
      )
        continue;
      const orderedItems = values
        ? values.map(entry => ({ ...items.find(item => item.value === entry.value)!, label: entry.label }))
        : items;
      ranges.push({
        start,
        end,
        group: {
          group,
          defaultValue,
          queryString,
          items: orderedItems,
          ...(lazy !== undefined && { lazy }),
          ...(className !== undefined && { className }),
        },
      });
    }
    if (!ranges.length) return fallback;
    const segments: MarkdownSegment[] = [];
    let cursor = 0;
    for (const range of ranges) {
      const text = content.slice(cursor, range.start);
      if (text.trim()) segments.push({ id: `markdown-${cursor}`, type: 'markdown', content: text });
      if (range.group) segments.push({ id: `tabs-${range.start}`, type: 'tabs', group: range.group });
      cursor = range.end;
    }
    const rest = content.slice(cursor);
    if (rest.trim()) segments.push({ id: `markdown-${cursor}`, type: 'markdown', content: rest });
    return segments;
  } catch {
    return fallback;
  }
};
