import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { format } from 'date-fns';
import { enUS } from 'date-fns/locale/en-US';
import AdminPersonalAccessTokens from '@/components/admin/account/AdminPersonalAccessTokens';
import { listPersonalAccessTokens, regeneratePersonalAccessToken } from '@/lib/admin-api/personal-access-tokens';

jest.mock('@/lib/admin-api/personal-access-tokens', () => ({
  listPersonalAccessTokens: jest.fn(),
  regeneratePersonalAccessToken: jest.fn(),
  createPersonalAccessToken: jest.fn(),
  deletePersonalAccessToken: jest.fn(),
  updatePersonalAccessToken: jest.fn(),
}));
jest.mock('@/lib/admin-api/core', () => ({ isAdminSessionError: () => false }));
jest.mock('@/components/common/Link', () => ({
  __esModule: true,
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

const token = {
  id: '1',
  name: 'Editor',
  description: null,
  scopes: ['content:read'],
  createdAt: '2026-01-01',
  expiresAt: null,
};
const translate = (key: string) => key.split('.').at(-1) ?? key;
const expiry = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999).toISOString();

async function openDatePicker() {
  jest.mocked(listPersonalAccessTokens).mockResolvedValue([token]);
  jest.mocked(regeneratePersonalAccessToken).mockResolvedValue({ token: 'secret', metadata: token });
  render(
    <AdminPersonalAccessTokens
      mode="detail"
      tokenId="1"
      locale="en"
      t={translate}
      formatDate={value => value}
      onSessionExpired={jest.fn()}
    />,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'regenerate' }));
  fireEvent.change(await screen.findByLabelText('expiry'), { target: { value: 'custom' } });
  return screen.getByLabelText(/^customDate/);
}

beforeEach(() => jest.resetAllMocks());

it('accepts a manually typed custom date and refuses invalid text instead of reusing the prior selection', async () => {
  const input = await openDatePicker();
  expect(input).toHaveAttribute('placeholder', 'customDatePlaceholder');
  expect(document.querySelector('.react-datepicker__calendar-icon')).toBeInTheDocument();
  const first = new Date();
  first.setDate(first.getDate() + 7);
  const typed = format(first, 'MM.dd.yyyy', { locale: enUS });
  fireEvent.change(input, { target: { value: typed } });
  expect(input).toHaveValue(typed);
  fireEvent.change(input, { target: { value: '13072026' } });
  expect(input).toHaveValue('13.07.2026');
  fireEvent.click(screen.getByRole('button', { name: 'regenerate' }));
  expect(screen.getByText('customDateInvalid')).toBeVisible();
  expect(regeneratePersonalAccessToken).not.toHaveBeenCalled();
  const next = new Date(first);
  next.setDate(next.getDate() + 1);
  const changed = format(next, 'MM.dd.yyyy', { locale: enUS });
  fireEvent.change(input, { target: { value: changed } });
  expect(input).toHaveValue(changed);
  fireEvent.click(screen.getByRole('button', { name: 'regenerate' }));
  await screen.findByLabelText('secret');
  expect(regeneratePersonalAccessToken).toHaveBeenCalledWith('1', {
    noExpiration: false,
    expiresInDays: null,
    expiresAt: expiry(next),
  });
});

it('adds localized separators as date digits are typed', async () => {
  jest.mocked(listPersonalAccessTokens).mockResolvedValue([]);
  render(
    <AdminPersonalAccessTokens
      mode="create"
      locale="tr"
      t={translate}
      formatDate={value => value}
      onSessionExpired={jest.fn()}
    />,
  );
  fireEvent.change(await screen.findByLabelText('expiry'), { target: { value: 'custom' } });
  const input = screen.getByLabelText(/^customDate/);
  fireEvent.change(input, { target: { value: '07122026' } });
  expect(input).toHaveValue('07.12.2026');
});

it('accepts a calendar selection after typing a date', async () => {
  const input = await openDatePicker();
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + 1, 15);
  const picked = new Date(now.getFullYear(), now.getMonth() + 1, 16);
  fireEvent.change(input, { target: { value: format(first, 'MM.dd.yyyy', { locale: enUS }) } });
  fireEvent.click(input);
  fireEvent.click(screen.getByLabelText(`Choose ${format(picked, 'PPPP', { locale: enUS })}`));
  expect(input).toHaveValue(format(picked, 'MM.dd.yyyy', { locale: enUS }));
  fireEvent.click(screen.getByRole('button', { name: 'regenerate' }));
  await screen.findByLabelText('secret');
  expect(regeneratePersonalAccessToken).toHaveBeenCalledWith('1', {
    noExpiration: false,
    expiresInDays: null,
    expiresAt: expiry(picked),
  });
});
