import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import AdminPersonalAccessTokens from '@/components/admin/account/AdminPersonalAccessTokens';
import {
  createPersonalAccessToken,
  deletePersonalAccessToken,
  listPersonalAccessTokens,
  regeneratePersonalAccessToken,
  updatePersonalAccessToken,
} from '@/lib/admin-api/personal-access-tokens';

jest.mock('@/lib/admin-api/personal-access-tokens', () => ({
  createPersonalAccessToken: jest.fn(),
  deletePersonalAccessToken: jest.fn(),
  listPersonalAccessTokens: jest.fn(),
  updatePersonalAccessToken: jest.fn(),
  regeneratePersonalAccessToken: jest.fn(),
}));
jest.mock('@/lib/admin-api/core', () => ({ isAdminSessionError: jest.fn(() => false) }));
jest.mock('react-datepicker', () => ({
  __esModule: true,
  default: ({
    id,
    onChange,
    ariaInvalid,
  }: {
    id: string;
    onChange: (value: Date | null) => void;
    ariaInvalid?: 'true';
  }) => (
    <input
      id={id}
      type="date"
      aria-invalid={ariaInvalid}
      onChange={event => onChange(event.target.value ? new Date(`${event.target.value}T00:00:00`) : null)}
    />
  ),
}));
jest.mock('@/components/common/Link', () => ({
  __esModule: true,
  default: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const list = jest.mocked(listPersonalAccessTokens);
const create = jest.mocked(createPersonalAccessToken);
const remove = jest.mocked(deletePersonalAccessToken);
const update = jest.mocked(updatePersonalAccessToken);
const regenerate = jest.mocked(regeneratePersonalAccessToken);
const translate = (key: string) => key.split('.').at(-1) ?? key;
const onSessionExpired = jest.fn();
const token = {
  id: '1',
  name: 'Editor',
  description: 'Publishing',
  scopes: ['content:read', 'content:write'],
  createdAt: '2020-01-01',
  expiresAt: '2021-01-01',
  lastUsedAt: null,
};
const renderPage = (mode: 'list' | 'create' | 'detail', tokenId?: string) =>
  render(
    <AdminPersonalAccessTokens
      mode={mode}
      tokenId={tokenId}
      t={translate}
      formatDate={value => value}
      onSessionExpired={onSessionExpired}
    />,
  );

beforeEach(() => {
  jest.clearAllMocks();
  list.mockResolvedValue([]);
});

it.each([7, 30, 60, 90])('explicitly selects a %i-day expiry when creating and regenerating', async days => {
  create.mockResolvedValueOnce({ token: 'secret', metadata: token });
  const createPage = renderPage('create');
  fireEvent.change(await screen.findByLabelText('name'), { target: { value: 'Editor' } });
  fireEvent.change(screen.getByLabelText('expiry'), { target: { value: String(days) } });
  fireEvent.click(screen.getByRole('button', { name: 'create' }));
  await screen.findByLabelText('secret');
  expect(create).toHaveBeenCalledWith({ name: 'Editor', write: false, noExpiration: false, expiresInDays: days });
  createPage.unmount();
  list.mockResolvedValueOnce([token]);
  regenerate.mockResolvedValueOnce({ token: 'new-secret', metadata: token });
  renderPage('detail', '1');
  fireEvent.click(await screen.findByRole('button', { name: 'regenerate' }));
  fireEvent.change(screen.getByLabelText('expiry'), { target: { value: String(days) } });
  fireEvent.click(screen.getByRole('button', { name: 'regenerate' }));
  await screen.findByLabelText('secret');
  expect(regenerate).toHaveBeenCalledWith('1', { noExpiration: false, expiresInDays: days });
});

it.each(['create', 'detail'] as const)(
  'validates description UTF-8 bytes after Unicode whitespace trimming in %s',
  async mode => {
    if (mode === 'detail') list.mockResolvedValueOnce([token]);
    if (mode === 'create') create.mockResolvedValueOnce({ token: 'secret', metadata: token });
    else update.mockResolvedValueOnce({ ...token, description: 'ü'.repeat(512) });
    renderPage(mode, mode === 'detail' ? '1' : undefined);
    if (mode === 'detail') await screen.findByLabelText('name');
    else fireEvent.change(await screen.findByLabelText('name'), { target: { value: 'Editor' } });
    const input = screen.getByLabelText('tokenDescription');
    const submit = () => fireEvent.click(screen.getByRole('button', { name: mode === 'create' ? 'create' : 'save' }));
    fireEvent.change(input, { target: { value: 'ü'.repeat(513) } });
    submit();
    expect(screen.getByText('descriptionTooLong')).toBeVisible();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('descriptionLimit descriptionTooLong');
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    const boundary = 'ü'.repeat(512);
    fireEvent.change(input, { target: { value: `\u0085${boundary}\u0085` } });
    submit();
    if (mode === 'create') {
      await screen.findByLabelText('secret');
      expect(create).toHaveBeenCalledWith(expect.objectContaining({ description: boundary }));
    } else {
      await screen.findByText('updated');
      expect(update).toHaveBeenCalledWith('1', 'Editor', boundary, true);
    }
  },
);

it('preserves non-whitespace FEFF and treats Unicode-only whitespace as an empty description', async () => {
  list.mockResolvedValueOnce([token]);
  update.mockResolvedValueOnce({ ...token, description: null });
  renderPage('detail', '1');
  await screen.findByLabelText('name');
  fireEvent.change(screen.getByLabelText('tokenDescription'), { target: { value: '\u0085\u2003' } });
  fireEvent.click(screen.getByRole('button', { name: 'save' }));
  await screen.findByText('updated');
  expect(update).toHaveBeenCalledWith('1', 'Editor', null, true);
});

it('counts supplementary characters as four UTF-8 bytes and does not trim FEFF', async () => {
  create.mockResolvedValueOnce({ token: 'secret', metadata: token });
  renderPage('create');
  fireEvent.change(await screen.findByLabelText('name'), { target: { value: 'Editor' } });
  const input = screen.getByLabelText('tokenDescription');
  fireEvent.change(input, { target: { value: '😀'.repeat(256) + '\ufeff' } });
  fireEvent.click(screen.getByRole('button', { name: 'create' }));
  expect(screen.getByText('descriptionTooLong')).toBeVisible();
  fireEvent.change(input, { target: { value: '😀'.repeat(256) } });
  fireEvent.click(screen.getByRole('button', { name: 'create' }));
  await screen.findByLabelText('secret');
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ description: '😀'.repeat(256) }));
});

it('shows expired metadata and confirms deletion before updating the list', async () => {
  list.mockResolvedValueOnce([token]);
  remove.mockResolvedValueOnce(true);
  const { container } = renderPage('list');
  expect(await screen.findByText('expired')).toBeInTheDocument();
  expect(container.querySelector('.list-group')).not.toHaveClass('list-group-flush');
  expect(screen.getByText('expiredWarning')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Editor' })).toHaveAttribute('href', '/admin/settings/tokens/detail?id=1');
  expect(screen.getByRole('button', { name: 'delete' })).toHaveClass('btn-danger', 'btn-sm');
  expect(screen.getByText('Publishing')).toBeInTheDocument();
  expect(screen.getByText(/content:read, content:write/)).toBeInTheDocument();
  expect(screen.getByText(/2020-01-01/)).toBeInTheDocument();
  expect(screen.getByText(/never/)).toBeInTheDocument();
  expect(screen.getByText(/2021-01-01/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'delete' }));
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'cancel' }));
  expect(remove).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: 'delete' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'delete' }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith('1'));
  expect(await screen.findByText('empty')).toBeInTheDocument();
});

it('uses the centered admin loading state and token-list actions', async () => {
  list.mockReturnValueOnce(new Promise(() => {}));
  const { container, unmount } = renderPage('list');

  expect(screen.getByRole('status', { name: 'loading' })).toBeInTheDocument();
  expect(container.querySelector('.admin-account-sessions-loading')).toContainElement(
    screen.getByRole('status', { name: 'loading' }),
  );
  const backLink = screen.getByRole('link', { name: 'back' });
  expect(backLink).toHaveClass('btn', 'admin-content-back-link');
  expect(backLink.querySelector('[data-icon="arrow-left"]')).toBeInTheDocument();

  unmount();
  renderPage('list');
  const createLink = await screen.findByRole('link', { name: 'create' });
  expect(createLink).toHaveClass('btn-primary');
  expect(createLink.querySelector('[data-icon="plus"]')).toBeInTheDocument();
});

it.each(['create', 'detail'] as const)(
  'shows required token-name validation after the empty field loses focus in %s mode',
  async mode => {
    if (mode === 'detail') list.mockResolvedValueOnce([token]);
    renderPage(mode, mode === 'detail' ? '1' : undefined);
    const nameInput = await screen.findByLabelText('name');

    fireEvent.change(nameInput, { target: { value: 'Temporary name' } });
    fireEvent.change(nameInput, { target: { value: '' } });
    fireEvent.blur(nameInput);

    expect(nameInput).toHaveAttribute('aria-invalid', 'true');
    expect(nameInput).toHaveAccessibleDescription('nameRequired');
    expect(screen.getByText('nameRequired')).toBeVisible();
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  },
);

it('lists active tokens only when the API response includes revoked tokens', async () => {
  list.mockResolvedValueOnce([token, { ...token, id: 'revoked', name: 'Revoked token', revokedAt: '2021-02-01' }]);
  renderPage('list');

  expect(await screen.findByRole('link', { name: 'Editor' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Revoked token' })).not.toBeInTheDocument();
  expect(screen.queryByText('revoked')).not.toBeInTheDocument();
});

it('creates with custom expiry and displays the secret in a theme-aware success panel', async () => {
  create.mockResolvedValueOnce({ token: 'test-secret', metadata: token });
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const { unmount } = renderPage('create');
  await screen.findByLabelText('name');
  expect(screen.getByLabelText('expiry')).toHaveClass('admin-personal-access-token-expiry-select');
  expect(screen.getByText('readPermission')).toBeInTheDocument();
  const createScopes = screen.getByRole('group', { name: 'permissions' });
  expect(within(createScopes).getByRole('checkbox', { name: 'content:read' })).toBeChecked();
  expect(within(createScopes).getByRole('checkbox', { name: 'content:read' })).toBeDisabled();
  expect(within(createScopes).getByRole('checkbox', { name: 'content:read' })).toHaveAccessibleDescription(
    'readPermission',
  );
  expect(within(createScopes).getByText('content:write')).toBeInTheDocument();
  expect(within(createScopes).getByRole('checkbox', { name: 'write' })).not.toBeChecked();
  expect(createScopes.querySelectorAll('.list-group-item')).toHaveLength(2);
  fireEvent.change(screen.getByLabelText('name'), { target: { value: ' Editor ' } });
  fireEvent.change(screen.getByLabelText('tokenDescription'), { target: { value: ' Publishing ' } });
  fireEvent.change(screen.getByLabelText('expiry'), { target: { value: 'custom' } });
  fireEvent.click(screen.getByRole('button', { name: 'create' }));
  expect(screen.getByText('customDateInvalid')).toBeInTheDocument();
  const chosen = new Date();
  chosen.setDate(chosen.getDate() + 7);
  const dateValue = `${chosen.getFullYear()}-${String(chosen.getMonth() + 1).padStart(2, '0')}-${String(chosen.getDate()).padStart(2, '0')}`;
  fireEvent.change(screen.getByLabelText(/^customDate/), { target: { value: dateValue } });
  const expectedExpiry = new Date(
    chosen.getFullYear(),
    chosen.getMonth(),
    chosen.getDate(),
    23,
    59,
    59,
    999,
  ).toISOString();
  fireEvent.click(screen.getByLabelText('write'));
  fireEvent.click(screen.getByRole('button', { name: 'create' }));
  expect(await screen.findByLabelText('secret')).toHaveValue('test-secret');
  expect(create).toHaveBeenCalledWith({
    name: 'Editor',
    description: 'Publishing',
    write: true,
    noExpiration: false,
    expiresInDays: null,
    expiresAt: expectedExpiry,
  });
  expect(screen.queryByText(/\/api\/mcp/)).not.toBeInTheDocument();
  expect(globalThis.location.href).not.toContain('test-secret');
  expect(JSON.stringify(localStorage)).not.toContain('test-secret');
  const secretAlert = screen.getByRole('alert');
  expect(secretAlert).toHaveClass('alert-success', 'admin-personal-access-token-secret-alert');
  expect(secretAlert).toHaveClass('p-4', 'p-md-5');
  expect(screen.getByLabelText('secret').closest('.input-group')).toBeInTheDocument();
  const copyButton = screen.getByRole('button', { name: 'copy' });
  expect(copyButton).toHaveClass('admin-personal-access-token-copy-button');
  expect(copyButton).not.toHaveClass('btn-light', 'btn-dark');
  fireEvent.mouseOver(copyButton);
  expect(await screen.findByRole('tooltip')).toHaveTextContent('copy');
  fireEvent.click(copyButton);
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('test-secret'));
  const copiedButton = await screen.findByRole('button', { name: 'copied' });
  expect(copiedButton.querySelector('[data-icon="check"]')).toBeInTheDocument();
  expect(await screen.findByRole('tooltip')).toHaveTextContent('copied');
  await waitFor(
    () => expect(screen.getByRole('button', { name: 'copy' }).querySelector('[data-icon="copy"]')).toBeInTheDocument(),
    { timeout: 2500 },
  );
  expect(screen.queryByRole('button', { name: 'create' })).not.toBeInTheDocument();
  unmount();
  renderPage('create');
  await screen.findByLabelText('name');
  expect(screen.queryByDisplayValue('test-secret')).not.toBeInTheDocument();
});

it('shows inline validation for required, oversized, and out-of-range inputs', async () => {
  renderPage('create');
  await screen.findByLabelText('name');
  fireEvent.change(screen.getByLabelText('expiry'), { target: { value: 'custom' } });
  fireEvent.click(screen.getByRole('button', { name: 'create' }));
  expect(screen.getByText('nameRequired')).toBeVisible();
  expect(screen.getByText('customDateInvalid')).toBeVisible();
  expect(screen.getByLabelText('name')).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByLabelText('name')).toHaveAccessibleDescription('nameRequired');
  expect(screen.getByLabelText(/^customDate/)).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByLabelText('name')).toHaveClass('is-invalid');
  fireEvent.change(screen.getByLabelText('name'), { target: { value: 'ü'.repeat(51) } });
  expect(screen.getByText('nameTooLong')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('name'), { target: { value: 'Editor' } });
  fireEvent.change(screen.getByLabelText('expiry'), { target: { value: 'custom' } });
  fireEvent.change(screen.getByLabelText(/^customDate/), { target: { value: '2020-01-01' } });
  fireEvent.click(screen.getByRole('button', { name: 'create' }));
  expect(screen.getByText('customDateInvalid')).toBeInTheDocument();
  expect(screen.getByLabelText(/^customDate/)).toHaveAttribute('aria-invalid', 'true');
  const future = new Date();
  future.setDate(future.getDate() + 366);
  const value = `${future.getFullYear()}-${String(future.getMonth() + 1).padStart(2, '0')}-${String(future.getDate()).padStart(2, '0')}`;
  fireEvent.change(screen.getByLabelText(/^customDate/), { target: { value } });
  fireEvent.click(screen.getByRole('button', { name: 'create' }));
  expect(screen.getByText('customDateInvalid')).toBeInTheDocument();
  expect(create).not.toHaveBeenCalled();
});

it('blocks repeat submission and shows a busy state while creating', async () => {
  let finish!: (value: { token: string; metadata: typeof token }) => void;
  create.mockReturnValueOnce(
    new Promise(resolve => {
      finish = resolve;
    }),
  );
  renderPage('create');
  fireEvent.change(await screen.findByLabelText('name'), { target: { value: 'Editor' } });
  fireEvent.click(screen.getByRole('button', { name: 'create' }));
  expect(screen.getByRole('button', { name: 'creating' })).toBeDisabled();
  expect(screen.getByLabelText('name')).toBeDisabled();
  expect(create).toHaveBeenCalledTimes(1);
  finish({ token: 'secret', metadata: token });
  expect(await screen.findByLabelText('secret')).toHaveValue('secret');
});

it('shows an owned token detail and deletes only after confirmation', async () => {
  list.mockResolvedValueOnce([token]);
  remove.mockResolvedValueOnce(true);
  renderPage('detail', '1');
  expect(await screen.findByRole('heading', { name: 'Editor' })).toBeInTheDocument();
  expect(screen.getByLabelText('tokenDescription')).toHaveValue('Publishing');
  expect(screen.getByLabelText('write')).toBeChecked();
  expect(screen.getByText('2020-01-01')).toBeInTheDocument();
  expect(screen.getByText(/expiryDatePrefix 2021-01-01/)).toBeInTheDocument();
  expect(screen.getByText('never')).toBeInTheDocument();
  expect(screen.getByText('expiredWarning')).toBeInTheDocument();
  expect(screen.queryByLabelText('secret')).not.toBeInTheDocument();
  const button = screen.getByRole('button', { name: 'delete' });
  expect(button).toHaveClass('btn-danger', 'btn-sm');
  fireEvent.click(button);
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'delete' }));
  expect(await screen.findByText('deleted')).toBeInTheDocument();
  expect(remove).toHaveBeenCalledWith('1');
});

it('edits name, description, and write permission without redisplaying the secret', async () => {
  list.mockResolvedValueOnce([token]);
  update.mockResolvedValueOnce({ ...token, name: 'Updated', description: null, scopes: ['content:read'] });
  renderPage('detail', '1');
  await screen.findByLabelText('name');
  expect(screen.queryByRole('button', { name: 'edit' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'save' })).toBeDisabled();
  expect(screen.getByLabelText('name')).toHaveValue('Editor');
  expect(screen.getByLabelText('tokenDescription')).toHaveValue('Publishing');
  expect(screen.queryByLabelText('expiresAt')).not.toBeInTheDocument();
  expect(screen.getByText(/expiryDatePrefix 2021-01-01/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'expiryRegenerateLink' })).toBeInTheDocument();
  const editScopes = screen.getByRole('group', { name: 'permissions' });
  expect(within(editScopes).getByRole('checkbox', { name: 'content:read' })).toBeDisabled();
  expect(within(editScopes).getByText('content:write')).toBeInTheDocument();
  expect(editScopes.querySelectorAll('.list-group-item')).toHaveLength(2);
  expect(screen.getByLabelText('write')).toBeChecked();
  expect(screen.queryByLabelText('secret')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('name'), { target: { value: ' Updated ' } });
  fireEvent.change(screen.getByLabelText('tokenDescription'), { target: { value: ' ' } });
  fireEvent.click(screen.getByLabelText('write'));
  fireEvent.click(screen.getByRole('button', { name: 'save' }));
  expect(await screen.findByText('updated')).toBeInTheDocument();
  expect(update).toHaveBeenCalledWith('1', 'Updated', null, false);
  expect(screen.getByRole('heading', { name: 'Updated' })).toBeInTheDocument();
  expect(screen.getByLabelText('tokenDescription')).toHaveValue('');
  expect(screen.getByRole('button', { name: 'save' })).toBeDisabled();
  expect(screen.getByLabelText('write')).not.toBeChecked();
  expect(screen.queryByLabelText('secret')).not.toBeInTheDocument();
});

it('directs expiration changes from edit mode to regeneration without saving metadata', async () => {
  list.mockResolvedValueOnce([token]);
  renderPage('detail', '1');
  await screen.findByLabelText('name');
  expect(screen.getByText('regenerateEntryWarning').closest('.alert')).toHaveClass(
    'alert-warning',
    'admin-personal-access-token-warning-alert',
  );
  expect(screen.getByRole('button', { name: 'regenerate' })).toHaveClass('btn-danger');
  expect(screen.getByRole('link', { name: 'cancel' })).toHaveAttribute('href', '/admin/settings/tokens');
  fireEvent.change(screen.getByLabelText('name'), { target: { value: 'Unsaved' } });
  fireEvent.click(screen.getByRole('button', { name: 'expiryRegenerateLink' }));
  expect(screen.getByText('regenerateWarning')).toBeVisible();
  expect(screen.queryByLabelText('name')).not.toBeInTheDocument();
  expect(update).not.toHaveBeenCalled();
  expect(regenerate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'cancel' }));
  expect(screen.getByRole('heading', { name: 'Editor' })).toBeInTheDocument();
});

it('requires a custom expiry date no earlier than tomorrow in regeneration', async () => {
  list.mockResolvedValueOnce([token]);
  regenerate.mockResolvedValueOnce({ token: 'secret', metadata: token });
  renderPage('detail', '1');
  const regenerateButton = await screen.findByRole('button', { name: 'regenerate' });
  expect(regenerateButton).toHaveClass('btn-danger');
  fireEvent.click(regenerateButton);
  fireEvent.change(screen.getByLabelText('expiry'), { target: { value: 'custom' } });
  const today = new Date();
  const toDateValue = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  fireEvent.change(screen.getByLabelText(/^customDate/), { target: { value: toDateValue(today) } });
  fireEvent.click(screen.getByRole('button', { name: 'regenerate' }));
  expect(screen.getByText('customDateInvalid')).toBeVisible();
  expect(regenerate).not.toHaveBeenCalled();
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  fireEvent.change(screen.getByLabelText(/^customDate/), { target: { value: toDateValue(tomorrow) } });
  fireEvent.click(screen.getByRole('button', { name: 'regenerate' }));
  await screen.findByLabelText('secret');
  expect(regenerate).toHaveBeenCalledWith('1', {
    noExpiration: false,
    expiresInDays: null,
    expiresAt: new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), 23, 59, 59, 999).toISOString(),
  });
});

it('validates names, preserves edits after a failed save, and cancels without mutation', async () => {
  list.mockResolvedValueOnce([token]);
  update.mockRejectedValueOnce(new Error('failed'));
  renderPage('detail', '1');
  await screen.findByLabelText('name');
  fireEvent.change(screen.getByLabelText('name'), { target: { value: ' ' } });
  fireEvent.click(screen.getByRole('button', { name: 'save' }));
  expect(screen.getByText('nameRequired')).toBeVisible();
  expect(screen.getByLabelText('name')).toHaveAccessibleDescription('nameRequired');
  fireEvent.change(screen.getByLabelText('name'), { target: { value: 'ü'.repeat(51) } });
  expect(screen.getByText('nameTooLong')).toBeVisible();
  expect(update).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('name'), { target: { value: 'Retried' } });
  fireEvent.change(screen.getByLabelText('tokenDescription'), { target: { value: 'Draft' } });
  fireEvent.click(screen.getByRole('button', { name: 'save' }));
  expect(await screen.findByText('updateError')).toBeInTheDocument();
  expect(screen.getByLabelText('name')).toHaveValue('Retried');
  expect(screen.getByRole('link', { name: 'cancel' })).toHaveAttribute('href', '/admin/settings/tokens');
  expect(screen.getByLabelText('tokenDescription')).toHaveValue('Draft');
  expect(update).toHaveBeenCalledTimes(1);
});

it('disables editing actions while an update is pending', async () => {
  let finish!: (value: typeof token) => void;
  list.mockResolvedValueOnce([token]);
  update.mockReturnValueOnce(
    new Promise(resolve => {
      finish = resolve;
    }),
  );
  renderPage('detail', '1');
  fireEvent.change(await screen.findByLabelText('name'), { target: { value: 'Edited' } });
  fireEvent.click(screen.getByRole('button', { name: 'save' }));
  expect(screen.getByRole('button', { name: 'saving' })).toBeDisabled();
  expect(screen.getByRole('link', { name: 'cancel' })).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByLabelText('name')).toBeDisabled();
  finish(token);
  expect(await screen.findByText('updated')).toBeInTheDocument();
  expect(update).toHaveBeenCalledTimes(1);
});

it('warns before regeneration, allows cancellation, and shows the replacement secret only once', async () => {
  list.mockResolvedValueOnce([token]);
  regenerate.mockResolvedValueOnce({ token: 'new-secret', metadata: { ...token, expiresAt: null } });
  const { unmount } = renderPage('detail', '1');
  fireEvent.click(await screen.findByRole('button', { name: 'regenerate' }));
  expect(screen.getByText('regenerateWarning')).toBeVisible();
  expect(screen.getByText('regenerateWarning').closest('.alert')).toHaveClass(
    'alert-warning',
    'admin-personal-access-token-warning-alert',
  );
  expect(screen.queryByLabelText('write')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('name')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'cancel' }));
  expect(regenerate).not.toHaveBeenCalled();
  expect(screen.getByRole('heading', { name: 'Editor' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'regenerate' }));
  fireEvent.change(screen.getByLabelText('expiry'), { target: { value: 'never' } });
  expect(screen.getByText('noExpirationWarning')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'regenerate' }));
  expect(await screen.findByLabelText('secret')).toHaveValue('new-secret');
  expect(regenerate).toHaveBeenCalledWith('1', { noExpiration: true, expiresInDays: null });
  expect(globalThis.location.href).not.toContain('new-secret');
  expect(JSON.stringify(localStorage)).not.toContain('new-secret');
  expect(screen.queryByText(/\/api\/mcp/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'done' }));
  expect(screen.queryByDisplayValue('new-secret')).not.toBeInTheDocument();
  expect(screen.getByLabelText('write')).toBeChecked();
  unmount();
  list.mockResolvedValueOnce([token]);
  renderPage('detail', '1');
  await screen.findByRole('heading', { name: 'Editor' });
  expect(screen.queryByDisplayValue('new-secret')).not.toBeInTheDocument();
});

it('supports a custom expiration and prevents duplicate regeneration while pending', async () => {
  let finish!: (value: { token: string; metadata: typeof token }) => void;
  list.mockResolvedValueOnce([token]);
  regenerate.mockReturnValueOnce(
    new Promise(resolve => {
      finish = resolve;
    }),
  );
  renderPage('detail', '1');
  fireEvent.click(await screen.findByRole('button', { name: 'regenerate' }));
  fireEvent.change(screen.getByLabelText('expiry'), { target: { value: 'custom' } });
  fireEvent.click(screen.getByRole('button', { name: 'regenerate' }));
  expect(screen.getByText('customDateInvalid')).toBeVisible();
  const chosen = new Date();
  chosen.setDate(chosen.getDate() + 7);
  const dateValue = `${chosen.getFullYear()}-${String(chosen.getMonth() + 1).padStart(2, '0')}-${String(chosen.getDate()).padStart(2, '0')}`;
  fireEvent.change(screen.getByLabelText(/^customDate/), { target: { value: dateValue } });
  fireEvent.click(screen.getByRole('button', { name: 'regenerate' }));
  expect(screen.getByRole('button', { name: 'regenerating' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'cancel' })).toBeDisabled();
  expect(regenerate).toHaveBeenCalledWith('1', {
    noExpiration: false,
    expiresInDays: null,
    expiresAt: new Date(chosen.getFullYear(), chosen.getMonth(), chosen.getDate(), 23, 59, 59, 999).toISOString(),
  });
  finish({ token: 'new-secret', metadata: token });
  expect(await screen.findByLabelText('secret')).toHaveValue('new-secret');
  expect(regenerate).toHaveBeenCalledTimes(1);
});

it('surfaces regeneration failures and excludes revoked tokens from detail lookup', async () => {
  list.mockResolvedValueOnce([token]);
  regenerate.mockRejectedValueOnce(new Error('failed'));
  const { unmount } = renderPage('detail', '1');
  fireEvent.click(await screen.findByRole('button', { name: 'regenerate' }));
  fireEvent.click(screen.getByRole('button', { name: 'regenerate' }));
  expect(await screen.findByText('regenerateError')).toBeInTheDocument();
  expect(regenerate).toHaveBeenCalledWith('1', { noExpiration: false, expiresInDays: 30 });
  expect(screen.queryByLabelText('secret')).not.toBeInTheDocument();
  unmount();
  list.mockResolvedValueOnce([{ ...token, revokedAt: '2021-01-01' }]);
  renderPage('detail', '1');
  expect(await screen.findByText('notFound')).toBeInTheDocument();
  expect(screen.queryByText('revoked')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'regenerate' })).not.toBeInTheDocument();
});

it.each([undefined, 'other'])('does not show details for an absent or unowned id %s', async id => {
  list.mockResolvedValueOnce([token]);
  renderPage('detail', id);
  expect(await screen.findByText('notFound')).toBeInTheDocument();
  expect(screen.queryByText('Publishing')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'delete' })).not.toBeInTheDocument();
});

it('shows no-expiration warnings on list and detail and sends null when creating', async () => {
  const indefinite = { ...token, expiresAt: null };
  list.mockResolvedValueOnce([indefinite]);
  const { unmount } = renderPage('list');
  expect(await screen.findByText('noExpirationWarning')).toBeInTheDocument();
  expect(screen.getByText('active')).toBeInTheDocument();
  unmount();
  list.mockResolvedValueOnce([indefinite]);
  const details = renderPage('detail', '1');
  expect(await screen.findByText('noExpirationWarning')).toBeInTheDocument();
  expect(screen.getByText(/expiryNeverSentence/)).toBeInTheDocument();
  details.unmount();
  create.mockResolvedValueOnce({ token: 'one-time', metadata: indefinite });
  renderPage('create');
  await screen.findByLabelText('name');
  fireEvent.change(screen.getByLabelText('name'), { target: { value: 'Editor' } });
  fireEvent.change(screen.getByLabelText('expiry'), { target: { value: 'never' } });
  expect(screen.getByText('noExpirationWarning')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'create' }));
  expect(await screen.findByLabelText('secret')).toHaveValue('one-time');
  expect(create).toHaveBeenCalledWith({ name: 'Editor', write: false, noExpiration: true, expiresInDays: null });
});

it('enforces the 50-record limit including expired tokens', async () => {
  list.mockResolvedValueOnce(Array.from({ length: 50 }, (_, id) => ({ ...token, id: String(id) })));
  renderPage('create');
  expect(await screen.findByText('limit')).toBeInTheDocument();
  expect(screen.queryByLabelText('name')).not.toBeInTheDocument();
});

it('reports loading and mutation failures without losing the record', async () => {
  list.mockRejectedValueOnce(new Error('load'));
  const { unmount } = renderPage('list');
  expect(await screen.findByText('loadError')).toBeInTheDocument();
  unmount();
  list.mockResolvedValueOnce([token]);
  remove.mockResolvedValueOnce(false);
  renderPage('list');
  fireEvent.click(await screen.findByRole('button', { name: 'delete' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'delete' }));
  expect(await screen.findByText('deleteError')).toBeInTheDocument();
  expect(screen.getAllByText('Editor')).toHaveLength(2);
});
