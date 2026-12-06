'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, Form, Spinner } from 'react-bootstrap';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCopy, faKey, faTrash } from '@fortawesome/free-solid-svg-icons';
import {
  createPersonalAccessToken,
  listPersonalAccessTokens,
  revokePersonalAccessToken,
  type PersonalAccessToken,
} from '@/lib/admin-api/personal-access-tokens';

type Props = {
  t: (key: string, options?: Record<string, unknown>) => string;
  formatDate: (value: string) => string;
};

type DisplayToken = PersonalAccessToken & { expired: boolean };

const withExpiry = (token: PersonalAccessToken): DisplayToken => ({
  ...token,
  expired: Date.parse(token.expiresAt) <= Date.now(),
});

export default function AdminPersonalAccessTokens({ t, formatDate }: Readonly<Props>) {
  const text = useCallback(
    (key: string) => t(`adminAccount.personalAccessTokens.${key}`, { ns: 'admin-account' }),
    [t],
  );
  const [tokens, setTokens] = useState<DisplayToken[]>([]);
  const [name, setName] = useState('');
  const [write, setWrite] = useState(false);
  const [days, setDays] = useState(90);
  const [secret, setSecret] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setTokens((await listPersonalAccessTokens()).map(withExpiry));
      setError('');
    } catch {
      setError(text('error'));
    } finally {
      setLoading(false);
    }
  }, [text]);

  useEffect(() => {
    let mounted = true;
    void listPersonalAccessTokens()
      .then(items => {
        if (mounted) setTokens(items.map(withExpiry));
      })
      .catch(() => {
        if (mounted) setError(text('error'));
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [text]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSecret('');
    setCopied(false);
    try {
      const result = await createPersonalAccessToken({ name: name.trim(), write, expiresInDays: days });
      setSecret(result.token);
      setTokens(current => [{ ...result.metadata, expired: false }, ...current]);
      setName('');
      setWrite(false);
    } catch {
      setError(text('error'));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(token: PersonalAccessToken) {
    if (!globalThis.confirm(text('confirmRevoke'))) return;
    setBusy(true);
    setError('');
    try {
      if (!(await revokePersonalAccessToken(token.id))) throw new Error('token not revoked');
      await refresh();
    } catch {
      setError(text('error'));
    } finally {
      setBusy(false);
    }
  }

  async function copySecret() {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
    } catch {
      setError(text('copyError'));
    }
  }

  return (
    <section className="mt-4" aria-labelledby="personal-access-tokens-title">
      <h3 className="admin-dashboard-panel-title mb-3" id="personal-access-tokens-title">
        {text('title')}
      </h3>
      <hr className="admin-section-divider mb-3" />
      <p>{text('description')}</p>
      {error ? <Alert variant="danger">{error}</Alert> : null}
      {secret ? (
        <Alert variant="warning">
          <p>{text('showOnce')}</p>
          <Form.Control aria-label={text('secret')} readOnly value={secret} />
          <Button className="mt-2" variant="outline-dark" onClick={() => void copySecret()}>
            <FontAwesomeIcon icon={faCopy} className="me-2" />
            {copied ? text('copied') : text('copy')}
          </Button>
        </Alert>
      ) : null}
      <Form onSubmit={event => void create(event)}>
        <Form.Group className="mb-3" controlId="personal-token-name">
          <Form.Label>{text('name')}</Form.Label>
          <Form.Control maxLength={100} required value={name} onChange={event => setName(event.target.value)} />
        </Form.Group>
        <Form.Group className="mb-3" controlId="personal-token-expiry">
          <Form.Label>{text('expiry')}</Form.Label>
          <Form.Select value={days} onChange={event => setDays(Number(event.target.value))}>
            {[30, 90, 180, 365].map(value => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </Form.Select>
        </Form.Group>
        <Form.Check
          className="mb-3"
          id="personal-token-write"
          type="checkbox"
          label={text('write')}
          checked={write}
          onChange={event => setWrite(event.target.checked)}
        />
        <Button type="submit" disabled={busy || !name.trim()}>
          <FontAwesomeIcon icon={faKey} className="me-2" />
          {text('create')}
        </Button>
      </Form>
      <h4 className="mt-4 mb-3">{text('existing')}</h4>
      {loading ? <Spinner animation="border" size="sm" /> : null}
      {!loading && tokens.length === 0 ? <p>{text('empty')}</p> : null}
      {tokens.map(token => (
        <Card key={token.id} className="mb-2">
          <Card.Body>
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
              <div>
                <strong>{token.name}</strong>{' '}
                <Badge bg={token.revokedAt || token.expired ? 'secondary' : 'primary'}>
                  {token.revokedAt
                    ? text('revoked')
                    : token.expired
                      ? text('expired')
                      : token.scopes.includes('content:write')
                        ? text('readWrite')
                        : text('readOnly')}
                </Badge>
                <div>
                  {text('expiresAt')}: {formatDate(token.expiresAt)}
                </div>
              </div>
              {!token.revokedAt ? (
                <Button variant="outline-danger" disabled={busy} onClick={() => void revoke(token)}>
                  <FontAwesomeIcon icon={faTrash} className="me-2" />
                  {text('revoke')}
                </Button>
              ) : null}
            </div>
          </Card.Body>
        </Card>
      ))}
    </section>
  );
}
