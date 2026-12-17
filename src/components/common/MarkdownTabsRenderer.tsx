import React, { useEffect, useId, useState } from 'react';
import Tabs from 'react-bootstrap/Tabs';
import Tab from 'react-bootstrap/Tab';
import ReactMarkdown, { Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkDirective from 'remark-directive';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize from 'rehype-sanitize';
import { customIcons } from '@/config/customIcons';
import markdownSchema from '@/config/markdownSchema';
import remarkCodeFilenameAttribute from '@/lib/remarkCodeFilenameAttribute';
import { useLocale } from '@/i18n/useLocale';
import type { MdxTabGroup } from '@/lib/mdxTabs';

interface MarkdownTabsRendererProps {
  group: MdxTabGroup;
  components: Components;
  createComponents?: (content: string, lineOffset?: number) => Components;
}

function updateUrl(queryKey: string | undefined, value: string) {
  if (!queryKey) return;
  const url = new URL(globalThis.location.href);
  url.searchParams.set(queryKey, value);
  globalThis.history.replaceState(globalThis.history.state, '', url);
}

export default function MarkdownTabsRenderer({
  group: definition,
  components,
  createComponents,
}: Readonly<MarkdownTabsRendererProps>) {
  const locale = useLocale();
  const instanceId = useId();
  const { group, items, queryString, defaultValue } = definition;
  const queryKey = typeof queryString === 'string' ? queryString : queryString === true ? group : undefined;
  const defaultTab =
    defaultValue === null
      ? undefined
      : (items.find(tab => tab.value === defaultValue) ?? items.find(tab => tab.default) ?? items[0]);
  const [selected, setSelected] = useState(defaultTab?.value ?? '');

  useEffect(() => {
    setSelected(defaultTab?.value ?? '');
    const storageKey = `markdown-tabs:${group}`;
    const selectAvailable = (value: string | null, syncUrl = false) => {
      if (value && items.some(tab => tab.value === value)) {
        setSelected(value);
        if (syncUrl) updateUrl(queryKey, value);
      }
    };
    const update = (event: Event) => {
      const detail = (event as CustomEvent<{ group: string; value: string | null; source: string; fromUrl?: boolean }>)
        .detail;
      if (group && detail?.group === group && detail.source !== instanceId) {
        if (detail.value === null && detail.fromUrl) setSelected(defaultTab?.value ?? '');
        else selectAvailable(detail.value, !detail.fromUrl);
      }
    };
    const updateFromStorage = (event: StorageEvent) => {
      if (group && event.key === storageKey) selectAvailable(event.newValue, true);
    };
    const updateFromUrl = (resetMissing = false) => {
      if (!queryKey) return;
      const value = new URL(globalThis.location.href).searchParams.get(queryKey);
      const validValue = value && items.some(tab => tab.value === value) ? value : null;
      if (validValue || resetMissing) {
        const selection = validValue ?? defaultTab?.value ?? null;
        setSelected(selection ?? '');
        if (group) {
          try {
            if (selection === null) localStorage.removeItem(storageKey);
            else localStorage.setItem(storageKey, selection);
          } catch {
            /* Storage can be unavailable. */
          }
          window.dispatchEvent(
            new CustomEvent('markdown-tabs-change', {
              detail: { group, value: selection, source: instanceId, fromUrl: true },
            }),
          );
        }
      }
    };
    window.addEventListener('markdown-tabs-change', update);
    window.addEventListener('storage', updateFromStorage);
    const handlePopState = () => updateFromUrl(true);
    window.addEventListener('popstate', handlePopState);
    try {
      if (group) selectAvailable(localStorage.getItem(storageKey));
    } catch {
      /* Storage can be unavailable. */
    }
    updateFromUrl();
    return () => {
      window.removeEventListener('markdown-tabs-change', update);
      window.removeEventListener('storage', updateFromStorage);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [group, items, instanceId, defaultTab?.value, queryKey]);

  return (
    <Tabs
      activeKey={
        (items.some(tab => tab.value === selected) ? selected : (defaultTab?.value ?? null)) as string | undefined
      }
      mountOnEnter={definition.lazy}
      unmountOnExit={definition.lazy}
      onSelect={value => {
        if (value === null || !items.some(tab => tab.value === value)) return;
        setSelected(value);
        if (group) {
          try {
            localStorage.setItem(`markdown-tabs:${group}`, value);
          } catch {
            /* Storage can be unavailable. */
          }
          window.dispatchEvent(
            new CustomEvent('markdown-tabs-change', { detail: { group, value, source: instanceId } }),
          );
        }
        updateUrl(queryKey, value);
      }}
      className={['mb-3', definition.className].filter(Boolean).join(' ')}
    >
      {items.map(tab => {
        const Icon = customIcons[tab.value];
        return (
          <Tab
            eventKey={tab.value}
            key={tab.value}
            className="p-3"
            title={
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                {Icon && <Icon style={{ width: '20px', height: '20px', flexShrink: 0 }} aria-hidden="true" />}
                {tab.label}
              </span>
            }
          >
            <ReactMarkdown
              remarkPlugins={[remarkGfm, remarkDirective, [remarkCodeFilenameAttribute, { locale }]]}
              rehypePlugins={[rehypeRaw, [rehypeSanitize, markdownSchema]]}
              components={createComponents ? createComponents(tab.content, (tab.sourceLine ?? 1) - 1) : components}
            >
              {tab.content}
            </ReactMarkdown>
          </Tab>
        );
      })}
    </Tabs>
  );
}
