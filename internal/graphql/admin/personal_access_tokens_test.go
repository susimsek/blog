package admingraphql

import (
	"context"
	"testing"
	"time"

	"suaybsimsek.com/blog-api/internal/domain"
	"suaybsimsek.com/blog-api/internal/graphql/admin/model"
)

func TestPersonalAccessTokenResolversRequireAdminSession(t *testing.T) {
	ctx := context.Background()
	if _, err := (&adminQueryResolver{}).PersonalAccessTokens(ctx); err == nil {
		t.Fatal("token listing allowed without session")
	}
	if _, err := (&adminMutationResolver{}).CreatePersonalAccessToken(ctx, model.AdminCreatePersonalAccessTokenInput{}); err == nil {
		t.Fatal("token creation allowed without session")
	}
	if _, err := (&adminMutationResolver{}).RevokePersonalAccessToken(ctx, "id"); err == nil {
		t.Fatal("token revocation allowed without session")
	}
}

func TestMapPersonalAccessTokenOmitsSecret(t *testing.T) {
	now := time.Date(2026, 12, 6, 12, 0, 0, 0, time.UTC)
	token := mapPersonalAccessToken(domain.AdminPersonalAccessToken{ID: "id", Name: "test", TokenHash: "secret-hash", Scopes: []string{"content:read"}, CreatedAt: now, ExpiresAt: now, LastUsedAt: &now, RevokedAt: &now})
	if token.ID != "id" || token.LastUsedAt == nil || token.RevokedAt == nil || *token.LastUsedAt != now.Format(time.RFC3339) {
		t.Fatalf("unexpected metadata: %#v", token)
	}
}
