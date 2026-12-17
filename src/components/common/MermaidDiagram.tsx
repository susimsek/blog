import React, { useEffect, useId, useRef, useState } from 'react';
import { Button, Modal, OverlayTrigger, Tooltip } from 'react-bootstrap';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faArrowDown,
  faArrowLeft,
  faArrowRight,
  faArrowUp,
  faCheck,
  faCopy,
  faExpand,
  faMinus,
  faPlus,
  faRotateLeft,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';
import { useTranslation } from 'react-i18next';
import { useAppSelector } from '@/config/store';

function DiagramAction({
  label,
  icon,
  onClick,
  disabled = false,
}: Readonly<{ label: string; icon: typeof faCopy; onClick: () => void; disabled?: boolean }>) {
  return (
    <OverlayTrigger placement="top" overlay={<Tooltip style={{ zIndex: 1251 }}>{label}</Tooltip>}>
      <span className="d-inline-flex">
        <Button size="sm" variant="secondary" aria-label={label} onClick={onClick} disabled={disabled}>
          <FontAwesomeIcon icon={icon} aria-hidden="true" />
        </Button>
      </span>
    </OverlayTrigger>
  );
}

export default function MermaidDiagram({ source }: Readonly<{ source: string }>) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const { t } = useTranslation('common');
  const theme = useAppSelector(state => state.theme.theme);
  const [result, setResult] = useState<{ key: string; svg?: string; failed?: boolean } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const viewport = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    if (copyState === 'idle') return;
    const timer = window.setTimeout(() => setCopyState('idle'), 2000);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  const copySource = async () => {
    try {
      await navigator.clipboard.writeText(source);
      setCopyState('copied');
    } catch {
      setCopyState('error');
    }
  };

  const reset = () => {
    setZoom(1);
    viewport.current?.scrollTo({ left: 0, top: 0 });
  };

  const pan = (left: number, top: number) => viewport.current?.scrollBy({ left, top, behavior: 'smooth' });

  if (result?.key === key && result.failed)
    return (
      <pre>
        <code>{source}</code>
      </pre>
    );
  if (result?.key !== key || !result.svg) return <p role="status">{t('common.status.loading')}</p>;
  return (
    <div className="mermaid-diagram">
      <div className="mermaid-diagram-actions">
        <DiagramAction label={t('common.mermaid.expand')} icon={faExpand} onClick={() => setExpanded(true)} />
        <DiagramAction
          label={t(
            copyState === 'copied'
              ? 'common.codeBlock.copied'
              : copyState === 'error'
                ? 'common.mermaid.copyFailed'
                : 'common.mermaid.copy',
          )}
          icon={copyState === 'copied' ? faCheck : faCopy}
          onClick={() => void copySource()}
        />
        <span className="visually-hidden" role="status">
          {copyState === 'copied'
            ? t('common.codeBlock.copied')
            : copyState === 'error'
              ? t('common.mermaid.copyFailed')
              : ''}
        </span>
      </div>
      {!expanded && <figure className="mermaid-diagram-figure" dangerouslySetInnerHTML={{ __html: result.svg }} />}
      <Modal
        show={expanded}
        onHide={() => {
          setExpanded(false);
          reset();
        }}
        fullscreen
        className="mermaid-modal"
        aria-labelledby={`mermaid-title-${id}`}
      >
        <Modal.Header>
          <Modal.Title id={`mermaid-title-${id}`}>{t('common.mermaid.title')}</Modal.Title>
          <Button
            variant="secondary"
            size="sm"
            className="ms-auto"
            aria-label={t('common.mermaid.close')}
            onClick={() => {
              setExpanded(false);
              reset();
            }}
          >
            <FontAwesomeIcon icon={faXmark} aria-hidden="true" />
          </Button>
        </Modal.Header>
        <Modal.Body className="mermaid-modal-body">
          <div className="mermaid-toolbar" role="group" aria-label={t('common.mermaid.controls')}>
            <DiagramAction
              label={t('common.mermaid.zoomIn')}
              icon={faPlus}
              onClick={() => setZoom(value => Math.min(4, value + 0.25))}
              disabled={zoom >= 4}
            />
            <DiagramAction
              label={t('common.mermaid.zoomOut')}
              icon={faMinus}
              onClick={() => setZoom(value => Math.max(0.5, value - 0.25))}
              disabled={zoom <= 0.5}
            />
            <DiagramAction label={t('common.mermaid.reset')} icon={faRotateLeft} onClick={reset} />
            <DiagramAction label={t('common.mermaid.panLeft')} icon={faArrowLeft} onClick={() => pan(-150, 0)} />
            <DiagramAction label={t('common.mermaid.panRight')} icon={faArrowRight} onClick={() => pan(150, 0)} />
            <DiagramAction label={t('common.mermaid.panUp')} icon={faArrowUp} onClick={() => pan(0, -150)} />
            <DiagramAction label={t('common.mermaid.panDown')} icon={faArrowDown} onClick={() => pan(0, 150)} />
          </div>
          <div
            ref={viewport}
            className="mermaid-viewport"
            role="region"
            tabIndex={0}
            aria-label={t('common.mermaid.title')}
          >
            <div
              className="mermaid-zoom-content"
              style={{ width: `max(${zoom * 100}%, ${zoom * 720}px)` }}
              dangerouslySetInnerHTML={{ __html: result.svg }}
            />
          </div>
        </Modal.Body>
      </Modal>
    </div>
  );
}
