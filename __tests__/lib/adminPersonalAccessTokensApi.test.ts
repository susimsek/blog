import { print } from 'graphql';
import {
  createPersonalAccessToken,
  deletePersonalAccessToken,
  listPersonalAccessTokens,
  regeneratePersonalAccessToken,
  updatePersonalAccessToken,
  type PersonalAccessTokenExpiry,
} from '@/lib/admin-api/personal-access-tokens';
import { executeAdminGraphQL } from '@/lib/admin-api/core';

jest.mock('@/lib/admin-api/core', () => ({ executeAdminGraphQL: jest.fn() }));
const execute = jest.mocked(executeAdminGraphQL);
beforeEach(() => jest.resetAllMocks());

it('lists all metadata including description', async () => {
  execute.mockResolvedValueOnce({ personalAccessTokens: [{ id: 'test', description: null }] });
  await expect(listPersonalAccessTokens()).resolves.toEqual([{ id: 'test', description: null }]);
  expect(print(execute.mock.calls[0][0])).toContain('description');
  expect(print(execute.mock.calls[0][0])).toContain('personalAccessTokens');
});

it('regenerates using only the token id and requested expiration', async () => {
  const payload = { token: 'new-secret', metadata: { id: '1' } };
  execute.mockResolvedValueOnce({ regeneratePersonalAccessToken: payload });
  await expect(
    regeneratePersonalAccessToken('1', {
      noExpiration: false,
      expiresInDays: null,
      expiresAt: '2027-05-01T20:59:59.999Z',
    }),
  ).resolves.toEqual(payload);
  expect(execute).toHaveBeenCalledWith(expect.anything(), {
    id: '1',
    noExpiration: false,
    expiresInDays: null,
    expiresAt: '2027-05-01T20:59:59.999Z',
  });
  const operation = print(execute.mock.calls[0][0]);
  expect(operation).toMatch(
    /regeneratePersonalAccessToken\(\s*id: \$id\s*noExpiration: \$noExpiration\s*expiresInDays: \$expiresInDays\s*expiresAt: \$expiresAt\s*\)/,
  );
  expect(operation).not.toContain('$scopes');
});

it('sends an explicit no-expiration choice or fixed lifetime when regenerating', async () => {
  execute.mockResolvedValue({ regeneratePersonalAccessToken: { token: 'secret', metadata: { id: '1' } } });
  await regeneratePersonalAccessToken('1', { noExpiration: true, expiresInDays: null });
  expect(execute).toHaveBeenLastCalledWith(expect.anything(), { id: '1', noExpiration: true, expiresInDays: null });
  await regeneratePersonalAccessToken('1', { noExpiration: false, expiresInDays: 30 });
  expect(execute).toHaveBeenLastCalledWith(expect.anything(), { id: '1', noExpiration: false, expiresInDays: 30 });
});

it.each([
  {},
  { noExpiration: null, expiresInDays: null },
  { noExpiration: false, expiresInDays: null },
  { noExpiration: true, expiresInDays: 30 },
  { noExpiration: true, expiresInDays: null, expiresAt: '2027-05-01T20:59:59.999Z' },
  { noExpiration: false, expiresInDays: 30, expiresAt: '2027-05-01T20:59:59.999Z' },
  { noExpiration: false, expiresInDays: 366 },
])('rejects ambiguous expiry before sending create or regenerate: %o', async invalid => {
  const expiry = invalid as unknown as PersonalAccessTokenExpiry;
  await expect(createPersonalAccessToken({ name: 'editor', write: false, ...expiry })).rejects.toThrow(
    'explicit token expiration',
  );
  await expect(regeneratePersonalAccessToken('1', expiry)).rejects.toThrow('explicit token expiration');
  expect(execute).not.toHaveBeenCalled();
});

it('updates metadata and write permission using the owner-scoped mutation', async () => {
  const metadata = { id: '1', name: 'Updated', description: null };
  execute.mockResolvedValueOnce({ updatePersonalAccessToken: metadata });
  await expect(updatePersonalAccessToken('1', 'Updated', null, false)).resolves.toEqual(metadata);
  expect(execute).toHaveBeenCalledWith(expect.anything(), {
    id: '1',
    name: 'Updated',
    description: null,
    write: false,
  });
  const operation = print(execute.mock.calls[0][0]);
  expect(operation).toMatch(
    /updatePersonalAccessToken\(\s*id: \$id\s*name: \$name\s*description: \$description\s*write: \$write\s*\)/,
  );
  expect(operation).not.toContain('token\n');
  expect(operation).not.toContain('$scopes');
  expect(operation).toContain('$write: Boolean!');
});

it('creates with optional description and deletes through the agreed mutations', async () => {
  execute.mockResolvedValueOnce({ createPersonalAccessToken: { token: 'secret', metadata: { id: 'test' } } });
  const input = {
    name: 'editor',
    description: 'Publishing',
    write: true,
    noExpiration: false as const,
    expiresInDays: 30,
  };
  await expect(createPersonalAccessToken(input)).resolves.toEqual({ token: 'secret', metadata: { id: 'test' } });
  expect(execute).toHaveBeenLastCalledWith(expect.anything(), { input });
  expect(print(execute.mock.calls[0][0])).toContain('description');
  execute.mockResolvedValueOnce({ deletePersonalAccessToken: { success: true } });
  await expect(deletePersonalAccessToken('test')).resolves.toBe(true);
  expect(execute).toHaveBeenLastCalledWith(expect.anything(), { id: 'test' });
  expect(print(execute.mock.calls[1][0])).toContain('deletePersonalAccessToken(id: $id)');
});

it('passes an absolute custom expiration and supports a null expiration', async () => {
  execute.mockResolvedValue({
    createPersonalAccessToken: { token: 'secret', metadata: { id: 'test', expiresAt: null } },
  });
  const base = { name: 'editor', write: false, noExpiration: true as const, expiresInDays: null };
  const custom = { ...base, noExpiration: false as const, expiresAt: '2027-05-01T20:59:59.999Z' };
  await createPersonalAccessToken(custom);
  expect(execute).toHaveBeenLastCalledWith(expect.anything(), { input: custom });
  await createPersonalAccessToken(base);
  expect(execute).toHaveBeenLastCalledWith(expect.anything(), { input: base });
});
