'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Form, InputGroup, Modal, OverlayTrigger, Spinner, Tooltip } from 'react-bootstrap';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faArrowLeft,
  faBell,
  faCheck,
  faCopy,
  faPlus,
  faRotate,
  faTrash,
  faTriangleExclamation,
} from '@fortawesome/free-solid-svg-icons';
import DatePicker from 'react-datepicker';
import { format, isValid, parse } from 'date-fns';
import { enUS } from 'date-fns/locale/en-US';
import { tr } from 'date-fns/locale/tr';
import 'react-datepicker/dist/react-datepicker.css';
import AdminLoadingState from '@/components/admin/AdminLoadingState';
import Link from '@/components/common/Link';
import { isAdminSessionError } from '@/lib/admin-api/core';
import {
  createPersonalAccessToken,
  deletePersonalAccessToken,
  listPersonalAccessTokens,
  regeneratePersonalAccessToken,
  updatePersonalAccessToken,
  type PersonalAccessToken,
  type PersonalAccessTokenExpiry,
} from '@/lib/admin-api/personal-access-tokens';

const LIST_PATH = '/admin/settings/tokens';
const LIMIT = 50;
const DESCRIPTION_BYTE_LIMIT = 1024;

function minimumExpiryDate(timestamp: number) {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + 1);
  return date;
}

function customDateFormat(locale?: string) {
  return locale === 'tr' ? 'dd.MM.yyyy' : 'MM.dd.yyyy';
}

function maskDateInput(input: HTMLInputElement) {
  const separator = '.';
  const rawValue = input.value;
  const caret = input.selectionStart ?? rawValue.length;
  const digitsBeforeCaret = rawValue.slice(0, caret).replace(/\D/g, '').length;
  const digits = rawValue.replace(/\D/g, '').slice(0, 8);
  const firstPart = digits.slice(0, 2);
  const secondPart = digits.slice(2, 4);
  const year = digits.slice(4);
  const formatted = `${firstPart}${digits.length >= 2 ? separator : ''}${secondPart}${digits.length >= 4 ? separator : ''}${year}`;
  let nextCaret = Math.min(digitsBeforeCaret, digits.length);
  if (digits.length >= 2 && nextCaret >= 2) nextCaret += 1;
  if (digits.length >= 4 && nextCaret >= 5) nextCaret += 1;

  input.value = formatted;
  input.setSelectionRange(nextCaret, nextCaret);
}

type Props = {
  t: (key: string, options?: Record<string, unknown>) => string;
  formatDate: (value: string) => string;
  mode: 'list' | 'create' | 'detail';
  tokenId?: string | null;
  locale?: string;
  onSessionExpired: () => void;
};

function TokenScopes({
  idPrefix,
  write,
  onWriteChange,
  text,
}: Readonly<{
  idPrefix: string;
  write: boolean;
  onWriteChange: (value: boolean) => void;
  text: (key: string) => string;
}>) {
  return (
    <fieldset className="mb-4">
      <legend className="h5 mb-2">{text('permissions')}</legend>
      <p className="theme-text-muted mb-3">{text('permissionHelp')}</p>
      <div className="list-group">
        <div className="list-group-item py-3">
          <div className="row g-2 align-items-center">
            <div className="col-md-5">
              <Form.Check
                id={`${idPrefix}-read`}
                label="content:read"
                checked
                disabled
                aria-describedby={`${idPrefix}-read-description`}
              />
            </div>
            <div id={`${idPrefix}-read-description`} className="col-md-7 theme-text-muted">
              {text('readPermission')}
            </div>
          </div>
        </div>
        <div className="list-group-item py-3">
          <div className="row g-2 align-items-center">
            <div className="col-md-5">
              <Form.Check
                id={`${idPrefix}-write`}
                label="content:write"
                aria-label={text('write')}
                aria-describedby={`${idPrefix}-write-description`}
                checked={write}
                onChange={event => onWriteChange(event.target.checked)}
              />
            </div>
            <div id={`${idPrefix}-write-description`} className="col-md-7 theme-text-muted">
              {text('write')}
            </div>
          </div>
        </div>
      </div>
    </fieldset>
  );
}

export default function AdminPersonalAccessTokens({
  t,
  formatDate,
  mode,
  tokenId,
  locale,
  onSessionExpired,
}: Readonly<Props>) {
  const text = useCallback(
    (key: string) => t(`adminAccount.personalAccessTokens.${key}`, { ns: 'admin-account' }),
    [t],
  );
  const [tokens, setTokens] = useState<PersonalAccessToken[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<PersonalAccessToken | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [write, setWrite] = useState(false);
  const [preset, setPreset] = useState('30');
  const [customDate, setCustomDate] = useState<Date | null>(null);
  const [secret, setSecret] = useState('');
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(0);
  const [deleted, setDeleted] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const [dateTouched, setDateTouched] = useState(false);
  const [rawDateInvalid, setRawDateInvalid] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const nameBytes = new Blob([name.trim()]).size;
  const nameError = !name.trim() ? 'nameRequired' : nameBytes > 100 ? 'nameTooLong' : '';
  const nameInvalid = (submitted || nameTouched) && !!nameError;
  const normalizedDescription = description.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '');
  const descriptionTooLong = new Blob([normalizedDescription]).size > DESCRIPTION_BYTE_LIMIT;
  const days = Number(preset);
  const customExpiry = customDate
    ? new Date(customDate.getFullYear(), customDate.getMonth(), customDate.getDate(), 23, 59, 59, 999)
    : null;
  const minDate = minimumExpiryDate(now);
  const selectedDay = customDate
    ? new Date(customDate.getFullYear(), customDate.getMonth(), customDate.getDate())
    : null;
  const validCustomDate =
    !rawDateInvalid &&
    selectedDay !== null &&
    selectedDay >= minDate &&
    customExpiry !== null &&
    customExpiry.getTime() <= now + 365 * 86400000;
  const validDays =
    preset === 'never' || (preset === 'custom' ? validCustomDate : Number.isInteger(days) && days >= 1 && days <= 365);
  const presetExpiryDate = (value: number) => {
    const date = new Date(now);
    date.setDate(date.getDate() + value);
    return format(date, locale === 'tr' ? 'dd MMM yyyy' : 'MMM dd, yyyy', {
      locale: locale === 'tr' ? tr : enUS,
    });
  };
  const maxDate = new Date(now + 365 * 86400000);
  const maxEndOfDay = new Date(maxDate.getFullYear(), maxDate.getMonth(), maxDate.getDate(), 23, 59, 59, 999);
  if (maxEndOfDay.getTime() > now + 365 * 86400000) maxDate.setDate(maxDate.getDate() - 1);
  const detail = mode === 'detail' && tokenId ? tokens?.find(token => token.id === tokenId) : undefined;
  const hasChanges =
    !!detail &&
    (name !== detail.name ||
      description !== (detail.description ?? '') ||
      write !== detail.scopes.includes('content:write'));
  const isRegenerating = !!detail && regeneratingId === detail.id;

  useEffect(() => {
    let active = true;
    const clock = globalThis.setInterval(() => setNow(Date.now()), 60000);
    void listPersonalAccessTokens()
      .then(items => {
        if (active) {
          const activeItems = items.filter(token => !token.revokedAt);
          setNow(Date.now());
          setTokens(activeItems);
          const current = mode === 'detail' ? activeItems.find(token => token.id === tokenId) : undefined;
          if (current) {
            setName(current.name);
            setDescription(current.description ?? '');
            setWrite(current.scopes.includes('content:write'));
          }
        }
      })
      .catch(reason => {
        if (!active) return;
        if (isAdminSessionError(reason)) onSessionExpired();
        else setError(text('loadError'));
      });
    return () => {
      active = false;
      globalThis.clearInterval(clock);
    };
  }, [mode, tokenId, onSessionExpired, text]);

  useEffect(() => {
    if (!copied) return;
    const timeout = globalThis.setTimeout(() => setCopied(false), 1800);
    return () => globalThis.clearTimeout(timeout);
  }, [copied]);

  async function create(event: React.FormEvent, submittedAt: number) {
    event.preventDefault();
    setSubmitted(true);
    if (!tokens || !validDays || busy || secret) return;
    if (isRegenerating ? !detail || !!detail.revokedAt : tokens.length >= LIMIT || !!nameError || descriptionTooLong)
      return;
    if (
      preset === 'custom' &&
      (!selectedDay ||
        selectedDay < minimumExpiryDate(submittedAt) ||
        !customExpiry ||
        customExpiry.getTime() > submittedAt + 365 * 86400000)
    ) {
      setDateTouched(true);
      setNow(submittedAt);
      return;
    }
    setBusy(true);
    setError('');
    try {
      let expiry: PersonalAccessTokenExpiry;
      if (preset === 'never') expiry = { noExpiration: true, expiresInDays: null };
      else if (preset === 'custom' && customExpiry)
        expiry = { noExpiration: false, expiresInDays: null, expiresAt: customExpiry.toISOString() };
      else if (Number.isInteger(days) && days >= 1 && days <= 365)
        expiry = { noExpiration: false, expiresInDays: days };
      else return;
      const result =
        isRegenerating && detail
          ? await regeneratePersonalAccessToken(detail.id, expiry)
          : await createPersonalAccessToken({
              name: name.trim(),
              ...(normalizedDescription ? { description: normalizedDescription } : {}),
              write,
              ...expiry,
            });
      if (isRegenerating) {
        setTokens(
          current => current?.map(token => (token.id === result.metadata.id ? result.metadata : token)) ?? null,
        );
        setRegeneratingId(null);
        setName(result.metadata.name);
        setDescription(result.metadata.description ?? '');
      }
      setSecret(result.token);
    } catch (reason) {
      if (isAdminSessionError(reason)) onSessionExpired();
      else setError(text(isRegenerating ? 'regenerateError' : 'createError'));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!selected || busy) return;
    setBusy(true);
    setError('');
    try {
      if (!(await deletePersonalAccessToken(selected.id))) throw new Error('Delete failed');
      setTokens(current => current?.filter(token => token.id !== selected.id) ?? null);
      if (mode === 'detail') setDeleted(true);
      setSelected(null);
    } catch (reason) {
      if (isAdminSessionError(reason)) onSessionExpired();
      else setError(text('deleteError'));
    } finally {
      setBusy(false);
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (!detail || !hasChanges || nameError || descriptionTooLong || busy) return;
    setBusy(true);
    setError('');
    setSavedId(null);
    try {
      const updated = await updatePersonalAccessToken(detail.id, name.trim(), normalizedDescription || null, write);
      setTokens(current => current?.map(token => (token.id === detail.id ? updated : token)) ?? null);
      setName(updated.name);
      setDescription(updated.description ?? '');
      setWrite(updated.scopes.includes('content:write'));
      setSubmitted(false);
      setNameTouched(false);
      setSavedId(detail.id);
    } catch (reason) {
      if (isAdminSessionError(reason)) onSessionExpired();
      else setError(text('updateError'));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
    } catch {
      setError(text('copyError'));
    }
  }

  function startRegeneration() {
    if (!detail || detail.revokedAt || busy) return;
    setName(detail.name);
    setDescription(detail.description ?? '');
    setRegeneratingId(detail.id);
    setPreset('30');
    setCustomDate(null);
    setRawDateInvalid(false);
    setSubmitted(false);
    setNameTouched(false);
    setDateTouched(false);
    setError('');
    setSavedId(null);
  }

  return (
    <section aria-labelledby="personal-access-tokens-title">
      <p>
        <Link
          href={mode === 'list' ? '/admin/settings/security' : LIST_PATH}
          className="btn btn-sm admin-content-back-link"
        >
          <FontAwesomeIcon icon={faArrowLeft} className="me-2" />
          {text('back')}
        </Link>
      </p>
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <h3 className="admin-dashboard-panel-title mb-0" id="personal-access-tokens-title">
          {text(mode === 'list' ? 'title' : mode === 'create' ? 'create' : 'details')}
        </h3>
        {mode === 'list' && tokens && tokens.length < LIMIT ? (
          <Link className="btn btn-primary" href={`${LIST_PATH}/new`}>
            <FontAwesomeIcon icon={faPlus} className="me-2" />
            {text('create')}
          </Link>
        ) : null}
      </div>
      <hr className="admin-section-divider mb-3" />
      {error && !selected ? (
        <Alert variant="danger" role="alert">
          {error}
        </Alert>
      ) : null}
      {!tokens && !error ? (
        <div className="admin-account-sessions-loading">
          <AdminLoadingState className="admin-loading-stack" ariaLabel={text('loading')} />
        </div>
      ) : null}
      {mode !== 'detail' && tokens && tokens.length >= LIMIT && !secret ? (
        <Alert variant="warning" className="admin-personal-access-token-warning-alert">
          {text('limit')}
        </Alert>
      ) : null}
      {mode === 'list' && tokens ? (
        tokens.length === 0 ? (
          <p className="small theme-text-muted mb-0">{text('empty')}</p>
        ) : (
          <div className="list-group">
            {tokens.map(token => {
              const expired = token.expiresAt !== null && Date.parse(token.expiresAt) <= now;
              return (
                <div className="list-group-item px-3 py-3" key={token.id}>
                  <div className="d-flex flex-wrap justify-content-between align-items-start gap-2">
                    <div>
                      <Link href={`${LIST_PATH}/detail?id=${encodeURIComponent(token.id)}`} className="fw-semibold">
                        {token.name}
                      </Link>{' '}
                      <Badge bg={token.revokedAt || expired ? 'secondary' : 'success'}>
                        {text(token.revokedAt ? 'revoked' : expired ? 'expired' : 'active')}
                      </Badge>
                      {token.description ? <p className="mb-1 mt-2">{token.description}</p> : null}
                      <div className="small mt-2">
                        {text('scopes')}: {token.scopes.join(', ')}
                      </div>
                      <div className="small">
                        {text('createdAt')}: {formatDate(token.createdAt)}
                      </div>
                      <div className="small">
                        {text('expiresAt')}: {token.expiresAt ? formatDate(token.expiresAt) : text('noExpiration')}
                      </div>
                      {!token.expiresAt ? (
                        <div className="small admin-personal-access-token-status-warning">
                          <FontAwesomeIcon icon={faTriangleExclamation} className="me-2" style={{ color: 'inherit' }} />
                          {text('noExpirationWarning')}
                        </div>
                      ) : null}
                      {expired ? (
                        <div className="small admin-personal-access-token-status-warning">
                          <FontAwesomeIcon icon={faTriangleExclamation} className="me-2" style={{ color: 'inherit' }} />
                          {text('expiredWarning')}
                        </div>
                      ) : null}
                    </div>
                    <div className="d-flex flex-column align-items-start align-items-lg-end gap-2">
                      <div className="small">
                        {text('lastUsedAt')}: {token.lastUsedAt ? formatDate(token.lastUsedAt) : text('never')}
                      </div>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => {
                          setError('');
                          setSelected(token);
                        }}
                      >
                        <FontAwesomeIcon icon={faTrash} className="me-2" />
                        {text('delete')}
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : null}
      {mode === 'detail' && tokens ? (
        detail && !secret && !isRegenerating ? (
          <div>
            <h4>{detail.name}</h4>
            <Badge
              bg={
                detail.revokedAt || (detail.expiresAt && Date.parse(detail.expiresAt) <= now) ? 'secondary' : 'success'
              }
            >
              {text(
                detail.revokedAt
                  ? 'revoked'
                  : detail.expiresAt && Date.parse(detail.expiresAt) <= now
                    ? 'expired'
                    : 'active',
              )}
            </Badge>
            {savedId === detail.id ? (
              <Alert variant="success" className="mt-3">
                {text('updated')}
              </Alert>
            ) : null}
            <Form className="mt-3" noValidate onSubmit={event => void save(event)}>
              <fieldset disabled={busy}>
                <Alert variant="warning" className="admin-personal-access-token-warning-alert mb-3 px-4 py-3 lh-base">
                  <div className="d-flex flex-column flex-lg-row align-items-lg-center justify-content-between gap-3">
                    <div>
                      <FontAwesomeIcon
                        icon={faTriangleExclamation}
                        className="me-2 admin-personal-access-token-warning-icon"
                      />
                      {text(detail.revokedAt ? 'expiryRevoked' : 'regenerateEntryWarning')}
                    </div>
                    {!detail.revokedAt ? (
                      <div className="flex-shrink-0">
                        <Button type="button" variant="danger" onClick={startRegeneration}>
                          <FontAwesomeIcon icon={faRotate} className="me-2" />
                          {text('regenerate')}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </Alert>
                <Form.Group className="mb-3" controlId="personal-token-edit-name">
                  <Form.Label>{text('name')}</Form.Label>
                  <Form.Control
                    required
                    maxLength={100}
                    value={name}
                    isInvalid={nameInvalid}
                    aria-invalid={nameInvalid}
                    aria-describedby="personal-token-edit-name-error"
                    onChange={event => setName(event.target.value)}
                    onBlur={() => setNameTouched(true)}
                  />
                  <Form.Control.Feedback
                    id="personal-token-edit-name-error"
                    type="invalid"
                    className={nameInvalid ? 'd-block' : ''}
                  >
                    {nameError ? text(nameError) : ''}
                  </Form.Control.Feedback>
                </Form.Group>
                <Form.Group className="mb-3" controlId="personal-token-edit-description">
                  <Form.Label>{text('tokenDescription')}</Form.Label>
                  <Form.Control
                    as="textarea"
                    value={description}
                    isInvalid={submitted && descriptionTooLong}
                    aria-invalid={submitted && descriptionTooLong}
                    aria-describedby={
                      submitted && descriptionTooLong
                        ? 'personal-token-edit-description-hint personal-token-edit-description-error'
                        : 'personal-token-edit-description-hint'
                    }
                    onChange={event => setDescription(event.target.value)}
                  />
                  <Form.Text id="personal-token-edit-description-hint" className="theme-text-muted">
                    {text('descriptionLimit')}
                  </Form.Text>
                  <Form.Control.Feedback
                    id="personal-token-edit-description-error"
                    type="invalid"
                    className={submitted && descriptionTooLong ? 'd-block' : ''}
                  >
                    {text('descriptionTooLong')}
                  </Form.Control.Feedback>
                </Form.Group>
                <div className="mb-3">
                  <div className="fw-semibold">{text('expiresAt')}</div>
                  <div>
                    {detail.expiresAt ? (
                      <>
                        {text('expiryDatePrefix')} {formatDate(detail.expiresAt)}.
                      </>
                    ) : (
                      text('expiryNeverSentence')
                    )}{' '}
                    {detail.revokedAt ? (
                      text('expiryRevoked')
                    ) : (
                      <>
                        {text('expiryInstruction')}{' '}
                        <Button
                          type="button"
                          variant="link"
                          className="p-0 align-baseline"
                          disabled={busy}
                          onClick={startRegeneration}
                        >
                          {text('expiryRegenerateLink')}
                        </Button>
                        .
                      </>
                    )}
                  </div>
                </div>
                <TokenScopes idPrefix="personal-token-edit" write={write} onWriteChange={setWrite} text={text} />
                <div className="d-flex flex-wrap gap-2">
                  <Button type="submit" variant="primary" disabled={busy || !hasChanges}>
                    {busy ? (
                      <>
                        <Spinner as="span" animation="border" size="sm" className="me-2" aria-hidden="true" />
                        {text('saving')}
                      </>
                    ) : (
                      text('save')
                    )}
                  </Button>
                  <Link
                    href={LIST_PATH}
                    className="btn btn-secondary"
                    aria-disabled={busy}
                    onClick={event => {
                      if (busy) event.preventDefault();
                    }}
                  >
                    {text('cancel')}
                  </Link>
                </div>
              </fieldset>
            </Form>
            <dl className="mt-3">
              <dt>{text('createdAt')}</dt>
              <dd>{formatDate(detail.createdAt)}</dd>
              <dt>{text('lastUsedAt')}</dt>
              <dd>{detail.lastUsedAt ? formatDate(detail.lastUsedAt) : text('never')}</dd>
            </dl>
            {!detail.expiresAt ? (
              <Alert variant="warning" className="admin-personal-access-token-warning-alert">
                <FontAwesomeIcon
                  icon={faTriangleExclamation}
                  className="me-2 admin-personal-access-token-warning-icon"
                />
                {text('noExpirationWarning')}
              </Alert>
            ) : null}
            {detail.expiresAt && Date.parse(detail.expiresAt) <= now ? (
              <Alert variant="warning" className="admin-personal-access-token-warning-alert">
                <FontAwesomeIcon
                  icon={faTriangleExclamation}
                  className="me-2 admin-personal-access-token-warning-icon"
                />
                {text('expiredWarning')}
              </Alert>
            ) : null}
            <div className="d-flex flex-wrap gap-2">
              <Button
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setError('');
                  setSelected(detail);
                }}
              >
                <FontAwesomeIcon icon={faTrash} className="me-2" />
                {text('delete')}
              </Button>
            </div>
          </div>
        ) : !detail ? (
          <Alert variant={deleted ? 'success' : 'warning'} className="admin-personal-access-token-warning-alert">
            {text(deleted ? 'deleted' : 'notFound')}
          </Alert>
        ) : null
      ) : null}
      {secret ? (
        <Alert variant="success" className="admin-personal-access-token-secret-alert p-4 p-md-5">
          <div className="d-flex align-items-start gap-3">
            <FontAwesomeIcon
              icon={faBell}
              className="admin-personal-access-token-secret-icon mt-1"
              aria-hidden="true"
            />
            <div className="flex-grow-1 admin-personal-access-token-secret-content">
              <p className="fw-semibold mb-4" role="status">
                {text('showOnce')}
              </p>
              <Form.Label className="visually-hidden" htmlFor="personal-token-secret">
                {text('secret')}
              </Form.Label>
              <InputGroup>
                <Form.Control
                  id="personal-token-secret"
                  className="font-monospace admin-personal-access-token-secret-input"
                  readOnly
                  value={secret}
                  aria-label={text('secret')}
                />
                <OverlayTrigger
                  placement="top"
                  trigger={['hover', 'focus']}
                  overlay={
                    <Tooltip id="personal-access-token-copy-tooltip">{text(copied ? 'copied' : 'copy')}</Tooltip>
                  }
                >
                  <Button
                    type="button"
                    className="admin-personal-access-token-copy-button"
                    aria-label={text(copied ? 'copied' : 'copy')}
                    aria-live="polite"
                    onClick={() => void copy()}
                  >
                    <FontAwesomeIcon icon={copied ? faCheck : faCopy} aria-hidden="true" />
                  </Button>
                </OverlayTrigger>
              </InputGroup>
            </div>
          </div>
          {mode === 'detail' ? (
            <Button
              className="mt-3"
              variant="secondary"
              onClick={() => {
                setSecret('');
                setCopied(false);
              }}
            >
              {text('done')}
            </Button>
          ) : null}
        </Alert>
      ) : null}
      {((mode === 'create' && tokens && tokens.length < LIMIT) || isRegenerating) && !secret ? (
        <Form noValidate onSubmit={event => void create(event, Date.now())}>
          <fieldset disabled={busy}>
            {isRegenerating ? (
              <>
                <h4>{text('regenerate')}</h4>
                <Alert variant="warning" className="admin-personal-access-token-warning-alert mb-3 px-4 py-3 lh-base">
                  <FontAwesomeIcon
                    icon={faTriangleExclamation}
                    className="me-2 admin-personal-access-token-warning-icon"
                  />
                  {text('regenerateWarning')}
                </Alert>
              </>
            ) : (
              <>
                <Form.Group className="mb-3" controlId="personal-token-name">
                  <Form.Label>{text('name')}</Form.Label>
                  <Form.Control
                    required
                    maxLength={100}
                    value={name}
                    isInvalid={nameInvalid}
                    aria-invalid={nameInvalid}
                    aria-describedby="personal-token-name-error"
                    onChange={event => setName(event.target.value)}
                    onBlur={() => setNameTouched(true)}
                  />
                  <Form.Control.Feedback
                    id="personal-token-name-error"
                    type="invalid"
                    className={nameInvalid ? 'd-block' : ''}
                  >
                    {nameError ? text(nameError) : ''}
                  </Form.Control.Feedback>
                </Form.Group>
                <Form.Group className="mb-3" controlId="personal-token-description">
                  <Form.Label>{text('tokenDescription')}</Form.Label>
                  <Form.Control
                    as="textarea"
                    value={description}
                    isInvalid={submitted && descriptionTooLong}
                    aria-invalid={submitted && descriptionTooLong}
                    aria-describedby={
                      submitted && descriptionTooLong
                        ? 'personal-token-description-hint personal-token-description-error'
                        : 'personal-token-description-hint'
                    }
                    onChange={event => setDescription(event.target.value)}
                  />
                  <Form.Text id="personal-token-description-hint" className="theme-text-muted">
                    {text('descriptionLimit')}
                  </Form.Text>
                  <Form.Control.Feedback
                    id="personal-token-description-error"
                    type="invalid"
                    className={submitted && descriptionTooLong ? 'd-block' : ''}
                  >
                    {text('descriptionTooLong')}
                  </Form.Control.Feedback>
                </Form.Group>
              </>
            )}
            <div className="row g-3 mb-3 admin-personal-access-token-expiry">
              <Form.Group
                className={preset === 'custom' ? 'col-12 col-lg-6' : 'col-12'}
                controlId="personal-token-expiry"
              >
                <Form.Label>{text('expiry')}</Form.Label>
                <Form.Select
                  className="admin-personal-access-token-expiry-select"
                  value={preset}
                  onChange={event => setPreset(event.target.value)}
                >
                  {[7, 30, 60, 90].map(value => (
                    <option key={value} value={value}>
                      {value} {text('days')} ({presetExpiryDate(value)})
                    </option>
                  ))}
                  <option value="custom">{text('custom')}</option>
                  <option value="never">{text('noExpiration')}</option>
                </Form.Select>
              </Form.Group>
              {preset === 'custom' ? (
                <Form.Group className="col-12 col-lg-6" controlId="personal-token-custom-date">
                  <Form.Label>
                    {text('customDate')} <span aria-hidden="true">*</span>
                  </Form.Label>
                  <DatePicker
                    id="personal-token-custom-date"
                    selected={customDate}
                    onChange={(date: Date | null) => {
                      setCustomDate(date);
                      setRawDateInvalid(false);
                    }}
                    onChangeRaw={(event, selection) => {
                      if (selection) {
                        setRawDateInvalid(false);
                        return;
                      }
                      if (event?.target instanceof HTMLInputElement) {
                        maskDateInput(event.target);
                        const value = event.target.value.trim();
                        const dateLocale = locale === 'tr' ? tr : enUS;
                        const dateFormat = customDateFormat(locale);
                        const parsed = parse(value, dateFormat, new Date(now), { locale: dateLocale });
                        setRawDateInvalid(
                          !isValid(parsed) ||
                            format(parsed, dateFormat, { locale: dateLocale }) !== value ||
                            parsed < minDate ||
                            parsed > maxDate,
                        );
                      }
                    }}
                    onBlur={() => {
                      setDateTouched(true);
                      if (rawDateInvalid) setCustomDate(null);
                    }}
                    dateFormat={customDateFormat(locale)}
                    strictParsing
                    locale={locale === 'tr' ? tr : enUS}
                    placeholderText={text('customDatePlaceholder')}
                    showIcon
                    toggleCalendarOnIconClick
                    calendarIconClassName="react-datepicker__calendar-icon end-0 top-50 translate-middle-y me-2"
                    minDate={minDate}
                    maxDate={maxDate}
                    className={`form-control ps-3 pe-5${(submitted || dateTouched) && !validCustomDate ? ' is-invalid' : ''}`}
                    wrapperClassName="d-block"
                    ariaInvalid={(submitted || dateTouched) && !validCustomDate ? 'true' : undefined}
                    ariaDescribedBy="personal-token-custom-help personal-token-custom-error"
                    ariaRequired="true"
                    required
                  />
                  <Form.Text id="personal-token-custom-help" className="theme-text-muted">
                    {text('customDateHelp')}
                  </Form.Text>
                  <Form.Control.Feedback
                    id="personal-token-custom-error"
                    type="invalid"
                    className={(submitted || dateTouched) && !validCustomDate ? 'd-block' : ''}
                  >
                    {text('customDateInvalid')}
                  </Form.Control.Feedback>
                </Form.Group>
              ) : null}
            </div>
            {preset === 'never' ? (
              <Alert variant="warning" className="admin-personal-access-token-warning-alert">
                <FontAwesomeIcon
                  icon={faTriangleExclamation}
                  className="me-2 admin-personal-access-token-warning-icon"
                />
                {text('noExpirationWarning')}
              </Alert>
            ) : null}
            {validDays && preset !== 'never' && preset !== 'custom' ? (
              <p>
                {text('expiresAt')}: {formatDate(new Date(now + days * 86400000).toISOString())}
              </p>
            ) : null}
            {!isRegenerating ? (
              <TokenScopes idPrefix="personal-token" write={write} onWriteChange={setWrite} text={text} />
            ) : null}
            <div className="d-flex flex-wrap gap-2">
              <Button type="submit" variant={isRegenerating ? 'danger' : 'primary'} disabled={busy}>
                {busy ? (
                  <>
                    <Spinner as="span" animation="border" size="sm" className="me-2" aria-hidden="true" />
                    {text(isRegenerating ? 'regenerating' : 'creating')}
                  </>
                ) : (
                  text(isRegenerating ? 'regenerate' : 'create')
                )}
              </Button>
              {isRegenerating ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    setRegeneratingId(null);
                    setError('');
                    setSubmitted(false);
                    setNameTouched(false);
                  }}
                >
                  {text('cancel')}
                </Button>
              ) : null}
            </div>
          </fieldset>
        </Form>
      ) : null}
      <Modal
        show={!!selected}
        onHide={() => !busy && setSelected(null)}
        centered
        dialogClassName="admin-personal-access-token-delete-modal"
      >
        <Modal.Header closeButton={!busy}>
          <Modal.Title>{text('deleteTitle')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p>{text('confirmDelete')}</p>
          <strong>{selected?.name}</strong>
          {error ? (
            <Alert variant="danger" className="mt-3">
              {error}
            </Alert>
          ) : null}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" disabled={busy} onClick={() => setSelected(null)}>
            {text('cancel')}
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => void remove()}>
            <FontAwesomeIcon icon={faTrash} className="me-2" />
            {text('delete')}
          </Button>
        </Modal.Footer>
      </Modal>
    </section>
  );
}
