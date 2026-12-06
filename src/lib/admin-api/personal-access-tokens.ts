'use client';

import { gql } from '@apollo/client/core';
import { executeAdminGraphQL } from './core';

export type PersonalAccessToken = {
  id: string;
  name: string;
  scopes: string[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
};

const TOKEN_FIELDS = gql`
  fragment PersonalAccessTokenFields on AdminPersonalAccessToken {
    id
    name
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
const REVOKE = gql`
  mutation AdminRevokePersonalAccessTokenMutation($id: ID!) {
    revokePersonalAccessToken(id: $id) {
      success
    }
  }
`;

export async function listPersonalAccessTokens(): Promise<PersonalAccessToken[]> {
  const result = await executeAdminGraphQL<{ personalAccessTokens: PersonalAccessToken[] }>(LIST);
  return result.personalAccessTokens;
}

export async function createPersonalAccessToken(input: { name: string; write: boolean; expiresInDays: number }) {
  const result = await executeAdminGraphQL<
    { createPersonalAccessToken: { token: string; metadata: PersonalAccessToken } },
    { input: typeof input }
  >(CREATE, { input });
  return result.createPersonalAccessToken;
}

export async function revokePersonalAccessToken(id: string): Promise<boolean> {
  const result = await executeAdminGraphQL<{ revokePersonalAccessToken: { success: boolean } }, { id: string }>(
    REVOKE,
    { id },
  );
  return result.revokePersonalAccessToken.success;
}
