'use client';

import { gql } from '@apollo/client/core';
import { executeAdminGraphQL } from './core';

export type PersonalAccessToken = {
  id: string;
  name: string;
  description?: string | null;
  scopes: string[];
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
};

export type PersonalAccessTokenExpiry =
  | { noExpiration: true; expiresInDays: null; expiresAt?: never }
  | { noExpiration: false; expiresInDays: number; expiresAt?: never }
  | { noExpiration: false; expiresInDays: null; expiresAt: string };

function assertExplicitExpiry(expiry: PersonalAccessTokenExpiry) {
  const noExpiration = expiry.noExpiration === true && expiry.expiresInDays === null && expiry.expiresAt == null;
  const fixedDays =
    expiry.noExpiration === false &&
    typeof expiry.expiresInDays === 'number' &&
    Number.isInteger(expiry.expiresInDays) &&
    expiry.expiresInDays >= 1 &&
    expiry.expiresInDays <= 365 &&
    expiry.expiresAt == null;
  const customDate =
    expiry.noExpiration === false &&
    expiry.expiresInDays === null &&
    typeof expiry.expiresAt === 'string' &&
    expiry.expiresAt.trim().length > 0;
  if (!noExpiration && !fixedDays && !customDate)
    throw new Error('Exactly one explicit token expiration mode is required');
}

const TOKEN_FIELDS = gql`
  fragment PersonalAccessTokenFields on AdminPersonalAccessToken {
    id
    name
    description
    scopes
    createdAt
    expiresAt
    lastUsedAt
    revokedAt
  }
`;

const LIST = gql`
  query AdminPersonalAccessTokensQuery {
    personalAccessTokens {
      ...PersonalAccessTokenFields
    }
  }
  ${TOKEN_FIELDS}
`;
const CREATE = gql`
  mutation AdminCreatePersonalAccessTokenMutation($input: AdminCreatePersonalAccessTokenInput!) {
    createPersonalAccessToken(input: $input) {
      token
      metadata {
        ...PersonalAccessTokenFields
      }
    }
  }
  ${TOKEN_FIELDS}
`;
const DELETE = gql`
  mutation AdminDeletePersonalAccessTokenMutation($id: ID!) {
    deletePersonalAccessToken(id: $id) {
      success
    }
  }
`;
const UPDATE = gql`
  mutation AdminUpdatePersonalAccessTokenMutation($id: ID!, $name: String!, $description: String, $write: Boolean!) {
    updatePersonalAccessToken(id: $id, name: $name, description: $description, write: $write) {
      ...PersonalAccessTokenFields
    }
  }
  ${TOKEN_FIELDS}
`;
const REGENERATE = gql`
  mutation AdminRegeneratePersonalAccessTokenMutation(
    $id: ID!
    $noExpiration: Boolean!
    $expiresInDays: Int
    $expiresAt: String
  ) {
    regeneratePersonalAccessToken(
      id: $id
      noExpiration: $noExpiration
      expiresInDays: $expiresInDays
      expiresAt: $expiresAt
    ) {
      token
      metadata {
        ...PersonalAccessTokenFields
      }
    }
  }
  ${TOKEN_FIELDS}
`;

export async function listPersonalAccessTokens(): Promise<PersonalAccessToken[]> {
  const result = await executeAdminGraphQL<{ personalAccessTokens: PersonalAccessToken[] }>(LIST);
  return result.personalAccessTokens;
}

export async function createPersonalAccessToken(
  input: {
    name: string;
    description?: string;
    write: boolean;
  } & PersonalAccessTokenExpiry,
) {
  assertExplicitExpiry(input);
  const result = await executeAdminGraphQL<
    { createPersonalAccessToken: { token: string; metadata: PersonalAccessToken } },
    { input: typeof input }
  >(CREATE, { input });
  return result.createPersonalAccessToken;
}

export async function deletePersonalAccessToken(id: string): Promise<boolean> {
  const result = await executeAdminGraphQL<{ deletePersonalAccessToken: { success: boolean } }, { id: string }>(
    DELETE,
    { id },
  );
  return result.deletePersonalAccessToken.success;
}

export async function updatePersonalAccessToken(id: string, name: string, description: string | null, write: boolean) {
  const result = await executeAdminGraphQL<
    { updatePersonalAccessToken: PersonalAccessToken },
    { id: string; name: string; description: string | null; write: boolean }
  >(UPDATE, { id, name, description, write });
  return result.updatePersonalAccessToken;
}

export async function regeneratePersonalAccessToken(id: string, expiry: PersonalAccessTokenExpiry) {
  assertExplicitExpiry(expiry);
  const result = await executeAdminGraphQL<
    { regeneratePersonalAccessToken: { token: string; metadata: PersonalAccessToken } },
    { id: string } & PersonalAccessTokenExpiry
  >(REGENERATE, { id, ...expiry });
  return result.regeneratePersonalAccessToken;
}
