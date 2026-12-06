package service

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"suaybsimsek.com/blog-api/internal/domain"
)

type memoryPersonalAccessTokens struct {
	records map[string]domain.AdminPersonalAccessToken
}

func (m *memoryPersonalAccessTokens) Create(_ context.Context, record domain.AdminPersonalAccessToken) error {
	m.records[record.ID] = record
	return nil
}

func (m *memoryPersonalAccessTokens) FindByID(_ context.Context, id string) (*domain.AdminPersonalAccessToken, error) {
	value, ok := m.records[id]
	if !ok {
		return nil, nil
	}
	return &value, nil
}

func (m *memoryPersonalAccessTokens) ListByUser(_ context.Context, userID string) ([]domain.AdminPersonalAccessToken, error) {
	result := []domain.AdminPersonalAccessToken{}
	for _, record := range m.records {
		if record.UserID == userID {
			result = append(result, record)
		}
	}
	return result, nil
}

func (m *memoryPersonalAccessTokens) Revoke(_ context.Context, id, userID string, now time.Time) (bool, error) {
	record, ok := m.records[id]
	if !ok || record.UserID != userID || record.RevokedAt != nil {
		return false, nil
	}
	record.RevokedAt = &now
	m.records[id] = record
	return true, nil
}
func (*memoryPersonalAccessTokens) Touch(context.Context, string, time.Time) error { return nil }

func TestAdminPersonalAccessTokenLifecycle(t *testing.T) {
	oldTokens, oldUsers, oldAudit := adminPersonalAccessTokens, adminUsersRepository, adminAuditLogRepo
	t.Cleanup(func() {
		adminPersonalAccessTokens, adminUsersRepository, adminAuditLogRepo = oldTokens, oldUsers, oldAudit
	})
	adminAuditLogRepo = &adminErrorMessageManagementAuditStub{}
	store := &memoryPersonalAccessTokens{records: map[string]domain.AdminPersonalAccessToken{}}
	adminPersonalAccessTokens = store
	owner := &domain.AdminUserRecord{AdminUser: domain.AdminUser{ID: "admin-1"}, PasswordVersion: 2}
	adminUsersRepository = newAdminAuthEmailChangeStubUserRepository(owner)
	ctx := context.Background()
	token, secret, err := CreateAdminPersonalAccessToken(ctx, &owner.AdminUser, "editor", true, 30)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(token.TokenHash, secret) || len(secret) < 50 {
		t.Fatal("secret was not generated securely")
	}
	encoded, err := json.Marshal(token)
	if err != nil || strings.Contains(string(encoded), token.TokenHash) || strings.Contains(string(encoded), secret) {
		t.Fatal("token metadata exposed a secret")
	}
	user, found, err := AuthenticateAdminPersonalAccessToken(ctx, secret)
	if err != nil || user == nil || found == nil || !PersonalAccessTokenHasScope(found, PersonalAccessTokenWrite) {
		t.Fatalf("valid token rejected: %v", err)
	}
	for _, invalid := range []string{"", secret + "x", secret[:len(secret)-1] + "!"} {
		user, _, err = AuthenticateAdminPersonalAccessToken(ctx, invalid)
		if err != nil || user != nil {
			t.Fatalf("invalid token accepted: %q", invalid)
		}
	}
	owner.PasswordVersion++
	user, _, err = AuthenticateAdminPersonalAccessToken(ctx, secret)
	if err != nil || user != nil {
		t.Fatal("password change did not invalidate token")
	}
	owner.PasswordVersion--
	expired := store.records[token.ID]
	expired.ExpiresAt = time.Now().Add(-time.Second)
	store.records[token.ID] = expired
	user, _, err = AuthenticateAdminPersonalAccessToken(ctx, secret)
	if err != nil || user != nil {
		t.Fatal("expired token accepted")
	}
	expired.ExpiresAt = time.Now().Add(time.Hour)
	store.records[token.ID] = expired
	ok, err := RevokeAdminPersonalAccessToken(ctx, &domain.AdminUser{ID: "another-user"}, token.ID)
	if err != nil || ok {
		t.Fatal("another user revoked token")
	}
	ok, err = RevokeAdminPersonalAccessToken(ctx, &owner.AdminUser, token.ID)
	if err != nil || !ok {
		t.Fatal("owner could not revoke token")
	}
	user, _, err = AuthenticateAdminPersonalAccessToken(ctx, secret)
	if err != nil || user != nil {
		t.Fatal("revoked token accepted")
	}
}

func TestAdminPersonalAccessTokenValidation(t *testing.T) {
	ctx := context.Background()
	if _, _, err := CreateAdminPersonalAccessToken(ctx, nil, "token", false, 10); err == nil {
		t.Fatal("missing user accepted")
	}
	if _, _, err := CreateAdminPersonalAccessToken(ctx, &domain.AdminUser{ID: "admin"}, "", false, 10); err == nil {
		t.Fatal("empty name accepted")
	}
	if _, _, err := CreateAdminPersonalAccessToken(ctx, &domain.AdminUser{ID: "admin"}, "test", false, 366); err == nil {
		t.Fatal("excessive lifetime accepted")
	}
}
