import {
  createPersonalAccessToken,
  listPersonalAccessTokens,
  revokePersonalAccessToken,
} from '@/lib/admin-api/personal-access-tokens';
import { executeAdminGraphQL } from '@/lib/admin-api/core';

jest.mock('@/lib/admin-api/core', () => ({ executeAdminGraphQL: jest.fn() }));

const execute = jest.mocked(executeAdminGraphQL);

beforeEach(() => jest.resetAllMocks());

it('lists token metadata', async () => {
  execute.mockResolvedValueOnce({ personalAccessTokens: [{ id: 'test' }] });
  await expect(listPersonalAccessTokens()).resolves.toEqual([{ id: 'test' }]);
});

it('creates and revokes a token using the admin GraphQL client', async () => {
  execute.mockResolvedValueOnce({ createPersonalAccessToken: { token: 'secret', metadata: { id: 'test' } } });
  const input = { name: 'editor', write: true, expiresInDays: 30 };
  await expect(createPersonalAccessToken(input)).resolves.toEqual({ token: 'secret', metadata: { id: 'test' } });
  expect(execute).toHaveBeenLastCalledWith(expect.anything(), { input });
  execute.mockResolvedValueOnce({ revokePersonalAccessToken: { success: true } });
  await expect(revokePersonalAccessToken('test')).resolves.toBe(true);
  expect(execute).toHaveBeenLastCalledWith(expect.anything(), { id: 'test' });
});
