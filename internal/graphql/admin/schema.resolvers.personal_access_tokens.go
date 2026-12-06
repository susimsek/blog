package admingraphql

import (
	"context"
	"time"

	"suaybsimsek.com/blog-api/internal/domain"
	"suaybsimsek.com/blog-api/internal/graphql/admin/model"
	"suaybsimsek.com/blog-api/internal/service"
)

func mapPersonalAccessToken(token domain.AdminPersonalAccessToken) *model.AdminPersonalAccessToken {
	result := &model.AdminPersonalAccessToken{
		ID: token.ID, Name: token.Name, Description: token.Description, Scopes: token.Scopes,
		CreatedAt: token.CreatedAt.Format(time.RFC3339),
	}
	if token.ExpiresAt != nil {
		value := token.ExpiresAt.UTC().Format(time.RFC3339Nano)
		result.ExpiresAt = &value
	}
	if token.LastUsedAt != nil {
		value := token.LastUsedAt.Format(time.RFC3339)
		result.LastUsedAt = &value
	}
	if token.RevokedAt != nil {
		value := token.RevokedAt.Format(time.RFC3339)
		result.RevokedAt = &value
	}
	return result
}

func (*adminQueryResolver) PersonalAccessTokens(ctx context.Context) ([]*model.AdminPersonalAccessToken, error) {
	user, err := requireAdminUser(ctx)
	if err != nil {
		return nil, err
	}
	tokens, err := service.ListAdminPersonalAccessTokens(ctx, user)
	if err != nil {
		return nil, err
	}
	result := make([]*model.AdminPersonalAccessToken, 0, len(tokens))
	for _, token := range tokens {
		result = append(result, mapPersonalAccessToken(token))
	}
	return result, nil
}

func (*adminMutationResolver) CreatePersonalAccessToken(ctx context.Context, input model.AdminCreatePersonalAccessTokenInput) (*model.AdminCreatePersonalAccessTokenPayload, error) {
	user, err := requireAdminUser(ctx)
	if err != nil {
		return nil, err
	}
	token, secret, err := service.CreateAdminPersonalAccessToken(ctx, user, input.Name, input.Description, input.Write, input.ExpiresInDays, input.ExpiresAt, input.NoExpiration)
	if err != nil {
		return nil, err
	}
	return &model.AdminCreatePersonalAccessTokenPayload{Token: secret, Metadata: mapPersonalAccessToken(*token)}, nil
}

func (*adminMutationResolver) DeletePersonalAccessToken(ctx context.Context, id string) (*model.AdminSessionRevokePayload, error) {
	user, err := requireAdminUser(ctx)
	if err != nil {
		return nil, err
	}
	success, err := service.DeleteAdminPersonalAccessToken(ctx, user, id)
	if err != nil {
		return nil, err
	}
	return &model.AdminSessionRevokePayload{Success: success}, nil
}

func (*adminMutationResolver) UpdatePersonalAccessToken(ctx context.Context, id, name string, description *string, write bool) (*model.AdminPersonalAccessToken, error) {
	user, err := requireAdminUser(ctx)
	if err != nil {
		return nil, err
	}
	token, err := service.UpdateAdminPersonalAccessToken(ctx, user, id, name, description, write)
	if err != nil {
		return nil, err
	}
	return mapPersonalAccessToken(*token), nil
}

func (*adminMutationResolver) RegeneratePersonalAccessToken(ctx context.Context, id string, expiresInDays *int, expiresAt *string, noExpiration bool) (*model.AdminCreatePersonalAccessTokenPayload, error) {
	user, err := requireAdminUser(ctx)
	if err != nil {
		return nil, err
	}
	token, secret, err := service.RegenerateAdminPersonalAccessToken(ctx, user, id, expiresInDays, expiresAt, noExpiration)
	if err != nil {
		return nil, err
	}
	return &model.AdminCreatePersonalAccessTokenPayload{Token: secret, Metadata: mapPersonalAccessToken(*token)}, nil
}

func (*adminMutationResolver) RevokePersonalAccessToken(ctx context.Context, id string) (*model.AdminSessionRevokePayload, error) {
	user, err := requireAdminUser(ctx)
	if err != nil {
		return nil, err
	}
	success, err := service.RevokeAdminPersonalAccessToken(ctx, user, id)
	if err != nil {
		return nil, err
	}
	return &model.AdminSessionRevokePayload{Success: success}, nil
}
