import React, { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppSelector } from '@/config/store';

export default function MermaidDiagram({ source }: Readonly<{ source: string }>) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const { t } = useTranslation('common');
  const theme = useAppSelector(state => state.theme.theme);
  const [result, setResult] = useState<{ key: string; svg?: string; failed?: boolean } | null>(null);
  const key = `${theme}\0${source}`;

  useEffect(() => {
    let active = true;
    void import('mermaid')
      .then(async ({ default: mermaid }) => {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          suppressErrorRendering: true,
          theme: theme === 'light' ? 'default' : 'dark',
          secure: ['secure', 'securityLevel', 'startOnLoad', 'maxTextSize'],
        });
        const rendered = await mermaid.render(`mermaid${id}`, source);
        if (active) setResult({ key, svg: rendered.svg });
      })
      .catch(() => {
        if (active) setResult({ key, failed: true });
      });
    return () => {
      active = false;
    };
  }, [id, source, theme, key]);

  if (result?.key === key && result.failed)
    return (
      <pre>
        <code>{source}</code>
      </pre>
    );
  if (result?.key !== key || !result.svg) return <p role="status">{t('common.status.loading')}</p>;
  return <figure className="mermaid-diagram" dangerouslySetInnerHTML={{ __html: result.svg }} />;
}
