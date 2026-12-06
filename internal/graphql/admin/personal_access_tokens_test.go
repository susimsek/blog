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
	if _, err := (&adminMutationResolver{}).DeletePersonalAccessToken(ctx, "id"); err == nil {
		t.Fatal("token deletion allowed without session")
	}
	if _, err := (&adminMutationResolver{}).UpdatePersonalAccessToken(ctx, "id", "name", nil, false); err == nil {
		t.Fatal("token update allowed without session")
	}
	if _, err := (&adminMutationResolver{}).RegeneratePersonalAccessToken(ctx, "id", nil, nil, false); err == nil {
		t.Fatal("token regeneration allowed without session")
	}
}

func TestMapPersonalAccessTokenOmitsSecret(t *testing.T) {
	now := time.Date(2026, 12, 6, 12, 0, 0, 0, time.UTC)
	description := "description"
	token := mapPersonalAccessToken(domain.AdminPersonalAccessToken{ID: "id", Name: "test", Description: &description, TokenHash: "secret-hash", Scopes: []string{"content:read"}, CreatedAt: now, ExpiresAt: &now, LastUsedAt: &now, RevokedAt: &now})
	if token.ID != "id" || token.Description == nil || *token.Description != description || token.LastUsedAt == nil || token.RevokedAt == nil || *token.LastUsedAt != now.Format(time.RFC3339) {
		t.Fatalf("unexpected metadata: %#v", token)
	}
	if token.ExpiresAt == nil || *token.ExpiresAt != now.Format(time.RFC3339Nano) {
		t.Fatalf("unexpected expiry: %#v", token.ExpiresAt)
	}
	if result := mapPersonalAccessToken(domain.AdminPersonalAccessToken{CreatedAt: now}); result.ExpiresAt != nil {
		t.Fatal("non-expiring token has an expiry")
	}
}

func TestPersonalAccessTokenSchemaExpirationContract(t *testing.T) {
	schema := NewExecutableSchema(Config{}).Schema()
	input := schema.Types["AdminCreatePersonalAccessTokenInput"]
	output := schema.Types["AdminPersonalAccessToken"]
	for _, name := range []string{"expiresAt", "expiresInDays"} {
		field := input.Fields.ForName(name)
		if field == nil || field.Type.NonNull {
			t.Fatalf("input %s must be nullable", name)
		}
	}
	if field := input.Fields.ForName("noExpiration"); field == nil || !field.Type.NonNull || field.DefaultValue == nil || field.DefaultValue.Raw != "false" {
		t.Fatal("input noExpiration must default to false")
	}
	if field := output.Fields.ForName("expiresAt"); field == nil || field.Type.NonNull {
		t.Fatal("output expiresAt must be nullable")
	}
	mutation := schema.Types["AdminMutation"].Fields.ForName("updatePersonalAccessToken")
	if mutation == nil || !mutation.Type.NonNull || mutation.Type.NamedType != "AdminPersonalAccessToken" {
		t.Fatal("missing metadata update mutation")
	}
	for _, name := range []string{"id", "name"} {
		if arg := mutation.Arguments.ForName(name); arg == nil || !arg.Type.NonNull {
			t.Fatalf("%s must be required", name)
		}
	}
	if arg := mutation.Arguments.ForName("description"); arg == nil || arg.Type.NonNull {
		t.Fatal("description must be nullable")
	}
	if arg := mutation.Arguments.ForName("write"); arg == nil || !arg.Type.NonNull || arg.Type.NamedType != "Boolean" {
		t.Fatal("write permission must be explicitly supplied")
	}
	rotation := schema.Types["AdminMutation"].Fields.ForName("regeneratePersonalAccessToken")
	if rotation == nil || !rotation.Type.NonNull || rotation.Type.NamedType != "AdminCreatePersonalAccessTokenPayload" {
		t.Fatal("missing regeneration mutation")
	}
	if arg := rotation.Arguments.ForName("id"); arg == nil || !arg.Type.NonNull {
		t.Fatal("rotation id must be required")
	}
	for _, name := range []string{"expiresAt", "expiresInDays"} {
		if arg := rotation.Arguments.ForName(name); arg == nil || arg.Type.NonNull {
			t.Fatalf("rotation %s must be nullable", name)
		}
	}
	if arg := rotation.Arguments.ForName("noExpiration"); arg == nil || !arg.Type.NonNull || arg.DefaultValue == nil || arg.DefaultValue.Raw != "false" {
		t.Fatal("rotation noExpiration must default to false")
	}
}
