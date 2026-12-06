import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AdminPersonalAccessTokens from '@/components/admin/account/AdminPersonalAccessTokens';
import {
  createPersonalAccessToken,
  listPersonalAccessTokens,
  revokePersonalAccessToken,
} from '@/lib/admin-api/personal-access-tokens';

jest.mock('@/lib/admin-api/personal-access-tokens', () => ({
  createPersonalAccessToken: jest.fn(),
  listPersonalAccessTokens: jest.fn(),
  revokePersonalAccessToken: jest.fn(),
}));

const list = jest.mocked(listPersonalAccessTokens);
const create = jest.mocked(createPersonalAccessToken);
const revoke = jest.mocked(revokePersonalAccessToken);
const translate = (key: string) => key.split('.').at(-1) ?? key;

beforeEach(() => {
  jest.clearAllMocks();
  list.mockResolvedValue([]);
});

it('creates a scoped token and shows its secret once, then revokes it', async () => {
  create.mockResolvedValue({
    token: 'test-secret',
    metadata: {
      id: '1',
      name: 'Editor',
      scopes: ['content:read', 'content:write'],
      createdAt: '2026-01-01',
      expiresAt: '2099-01-01',
    },
  });
  revoke.mockResolvedValue(true);
  jest.spyOn(globalThis, 'confirm').mockReturnValue(true);
  render(<AdminPersonalAccessTokens t={translate} formatDate={value => value} />);
  expect(await screen.findByText('empty')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('name'), { target: { value: 'Editor' } });
  fireEvent.click(screen.getByLabelText('write'));
  fireEvent.click(screen.getByRole('button', { name: 'create' }));
  expect(await screen.findByRole('textbox', { name: 'secret' })).toHaveValue('test-secret');
  expect(create).toHaveBeenCalledWith({ name: 'Editor', write: true, expiresInDays: 90 });
  expect(screen.getByText('readWrite')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'revoke' }));
  await waitFor(() => expect(revoke).toHaveBeenCalledWith('1'));
  expect(await screen.findByText('empty')).toBeInTheDocument();
  jest.restoreAllMocks();
});

it('reports load and creation failures', async () => {
  list.mockRejectedValueOnce(new Error('unavailable'));
  create.mockRejectedValueOnce(new Error('unavailable'));
  render(<AdminPersonalAccessTokens t={translate} formatDate={value => value} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('error');
  fireEvent.change(screen.getByLabelText('name'), { target: { value: 'Editor' } });
  fireEvent.click(screen.getByRole('button', { name: 'create' }));
  await waitFor(() => expect(create).toHaveBeenCalled());
  expect(await screen.findByRole('alert')).toHaveTextContent('error');
});

it('copies the secret and handles clipboard errors', async () => {
  create.mockResolvedValue({
    token: 'test-secret',
    metadata: { id: '1', name: 'Editor', scopes: ['content:read'], createdAt: '2026-01-01', expiresAt: '2099-01-01' },
  });
  const writeText = jest.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  render(<AdminPersonalAccessTokens t={translate} formatDate={value => value} />);
  await screen.findByText('empty');
  fireEvent.change(screen.getByLabelText('name'), { target: { value: 'Editor' } });
  fireEvent.change(screen.getByLabelText('expiry'), { target: { value: '30' } });
  fireEvent.click(screen.getByRole('button', { name: 'create' }));
  fireEvent.click(await screen.findByRole('button', { name: 'copy' }));
  expect(await screen.findByRole('button', { name: 'copied' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'copied' }));
  expect(await screen.findByText('copyError')).toBeInTheDocument();
  expect(writeText).toHaveBeenCalledWith('test-secret');
});

it('handles revoked and expired tokens and revoke errors', async () => {
  list.mockResolvedValueOnce([
    { id: '1', name: 'Active', scopes: ['content:read'], createdAt: '2026-01-01', expiresAt: '2099-01-01' },
    { id: '2', name: 'Old', scopes: ['content:read'], createdAt: '2020-01-01', expiresAt: '2021-01-01' },
    {
      id: '3',
      name: 'Disabled',
      scopes: ['content:read'],
      createdAt: '2020-01-01',
      expiresAt: '2099-01-01',
      revokedAt: '2021-01-01',
    },
  ]);
  const confirm = jest.spyOn(globalThis, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  revoke.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  render(<AdminPersonalAccessTokens t={translate} formatDate={value => value} />);
  expect(await screen.findByText('expired')).toBeInTheDocument();
  expect(screen.getByText('revoked')).toBeInTheDocument();
  expect(screen.getByText('readOnly')).toBeInTheDocument();
  fireEvent.click(screen.getAllByRole('button', { name: 'revoke' })[0]);
  expect(revoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole('button', { name: 'revoke' })[0]);
  expect(await screen.findByText('error')).toBeInTheDocument();
  list.mockRejectedValueOnce(new Error('unavailable'));
  fireEvent.click(screen.getAllByRole('button', { name: 'revoke' })[0]);
  await waitFor(() => expect(revoke).toHaveBeenCalledTimes(2));
  expect(await screen.findByText('error')).toBeInTheDocument();
  confirm.mockRestore();
});
