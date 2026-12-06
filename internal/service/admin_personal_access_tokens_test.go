package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"suaybsimsek.com/blog-api/internal/domain"
	"suaybsimsek.com/blog-api/internal/repository"
	"suaybsimsek.com/blog-api/pkg/apperrors"
	"suaybsimsek.com/blog-api/pkg/httpauth"
)

type memoryPersonalAccessTokens struct {
	mu         sync.Mutex
	records    map[string]domain.AdminPersonalAccessToken
	auditErr   error
	audits     []domain.AdminAuditLogRecord
	findHook   func()
	createHook func()
	rotateHook func()
}

func patDays(value int) *int { return &value }

func patInt64(value int64) *int64 { return &value }

func bindPATSession(owner *domain.AdminUserRecord) {
	version := owner.PasswordVersion
	owner.AuthenticatedPasswordVersion = &version
}

func (m *memoryPersonalAccessTokens) Create(_ context.Context, record domain.AdminPersonalAccessToken, audit domain.AdminAuditLogRecord) error {
	if m.createHook != nil {
		m.createHook()
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.auditErr != nil {
		return m.auditErr
	}
	count := 0
	for _, existing := range m.records {
		if existing.UserID == record.UserID && existing.RevokedAt == nil {
			count++
		}
	}
	if count >= repository.MaxPersonalAccessTokens {
		return repository.ErrPersonalAccessTokenLimit
	}
	m.records[record.ID] = record
	m.audits = append(m.audits, audit)
	return nil
}

func (m *memoryPersonalAccessTokens) DeleteWithAudit(_ context.Context, id, userID string, audit domain.AdminAuditLogRecord) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	record, ok := m.records[id]
	if !ok || record.UserID != userID {
		return false, nil
	}
	if m.auditErr != nil {
		return false, m.auditErr
	}
	delete(m.records, id)
	m.audits = append(m.audits, audit)
	return true, nil
}

func (m *memoryPersonalAccessTokens) UpdateMetadata(_ context.Context, id, userID, name string, description *string, scopes []string, audit domain.AdminAuditLogRecord) (*domain.AdminPersonalAccessToken, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	record, ok := m.records[id]
	if !ok || record.UserID != userID {
		return nil, nil
	}
	if m.auditErr != nil {
		return nil, m.auditErr
	}
	record.Name = name
	record.Description = description
	record.Scopes = append([]string(nil), scopes...)
	m.records[id] = record
	m.audits = append(m.audits, audit)
	return &record, nil
}

func (m *memoryPersonalAccessTokens) FindByID(_ context.Context, id string) (*domain.AdminPersonalAccessToken, error) {
	m.mu.Lock()
	value, ok := m.records[id]
	m.mu.Unlock()
	if m.findHook != nil {
		m.findHook()
	}
	if !ok {
		return nil, nil
	}
	return &value, nil
}

func (m *memoryPersonalAccessTokens) Rotate(_ context.Context, id, userID, oldHash, newHash string, passwordVersion int64, expiry *time.Time, audit domain.AdminAuditLogRecord) (*domain.AdminPersonalAccessToken, error) {
	if m.rotateHook != nil {
		m.rotateHook()
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	record, ok := m.records[id]
	if !ok || record.UserID != userID || record.TokenHash != oldHash || record.RevokedAt != nil {
		return nil, nil
	}
	if m.auditErr != nil {
		return nil, m.auditErr
	}
	record.TokenHash = newHash
	record.PasswordVersion = passwordVersion
	record.ExpiresAt = expiry
	record.LastUsedAt = nil
	m.records[id] = record
	m.audits = append(m.audits, audit)
	return &record, nil
}

func (m *memoryPersonalAccessTokens) ListByUser(_ context.Context, userID string) ([]domain.AdminPersonalAccessToken, error) {
	result := []domain.AdminPersonalAccessToken{}
	for _, record := range m.records {
		if record.UserID == userID && record.RevokedAt == nil {
			result = append(result, record)
		}
	}
	return result, nil
}

func (m *memoryPersonalAccessTokens) Revoke(_ context.Context, id, userID string, audit domain.AdminAuditLogRecord) (bool, error) {
	record, ok := m.records[id]
	if !ok || record.UserID != userID || record.RevokedAt != nil {
		return false, nil
	}
	if m.auditErr != nil {
		return false, m.auditErr
	}
	delete(m.records, id)
	m.audits = append(m.audits, audit)
	return true, nil
}

func (*memoryPersonalAccessTokens) Touch(context.Context, string, string, time.Time) error {
	return nil
}

func TestAdminPersonalAccessTokenLifecycle(t *testing.T) {
	oldTokens, oldUsers, oldAudit := adminPersonalAccessTokens, adminUsersRepository, adminAuditLogRepo
	t.Cleanup(func() {
		adminPersonalAccessTokens, adminUsersRepository, adminAuditLogRepo = oldTokens, oldUsers, oldAudit
	})
	adminAuditLogRepo = &adminErrorMessageManagementAuditStub{}
	store := &memoryPersonalAccessTokens{records: map[string]domain.AdminPersonalAccessToken{}}
	adminPersonalAccessTokens = store
	owner := &domain.AdminUserRecord{AdminUser: domain.AdminUser{ID: "admin-1", Roles: []string{"admin"}}, PasswordVersion: 2}
	bindPATSession(owner)
	users := newAdminAuthEmailChangeStubUserRepository(owner)
	adminUsersRepository = users
	ctx := context.Background()
	description := "automation"
	token, secret, err := CreateAdminPersonalAccessToken(ctx, &owner.AdminUser, "editor", &description, true, patDays(30), nil, false)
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
	owner.Roles = []string{"reader"}
	user, _, err = AuthenticateAdminPersonalAccessToken(ctx, secret)
	if err != nil || user != nil {
		t.Fatal("token accepted after admin role removal")
	}
	owner.Roles = []string{"admin"}
	delete(users.byID, owner.ID)
	user, _, err = AuthenticateAdminPersonalAccessToken(ctx, secret)
	if err != nil || user != nil {
		t.Fatal("token accepted for missing or disabled owner")
	}
	users.byID[owner.ID] = owner
	expired := store.records[token.ID]
	expiredAt := time.Now().Add(-time.Second)
	expired.ExpiresAt = &expiredAt
	store.records[token.ID] = expired
	listed, err := ListAdminPersonalAccessTokens(ctx, &owner.AdminUser)
	if err != nil || len(listed) != 1 || listed[0].Description == nil || *listed[0].Description != description {
		t.Fatal("expired token or description missing")
	}
	user, _, err = AuthenticateAdminPersonalAccessToken(ctx, secret)
	if err != nil || user != nil {
		t.Fatal("expired token accepted")
	}
	activeUntil := time.Now().Add(time.Hour)
	expired.ExpiresAt = &activeUntil
	store.records[token.ID] = expired
	ok, err := RevokeAdminPersonalAccessToken(ctx, &domain.AdminUser{ID: "another-user", Roles: []string{"admin"}}, token.ID)
	if err != nil || ok {
		t.Fatal("another user revoked token")
	}
	store.auditErr = errors.New("audit unavailable")
	ok, err = RevokeAdminPersonalAccessToken(ctx, &owner.AdminUser, token.ID)
	if err == nil || ok || store.records[token.ID].RevokedAt != nil {
		t.Fatal("revocation was not atomic with audit")
	}
	store.auditErr = nil
	ok, err = RevokeAdminPersonalAccessToken(ctx, &owner.AdminUser, token.ID)
	if err != nil || !ok {
		t.Fatal("owner could not revoke token")
	}
	user, _, err = AuthenticateAdminPersonalAccessToken(ctx, secret)
	if err != nil || user != nil {
		t.Fatal("revoked token accepted")
	}
	if _, exists := store.records[token.ID]; exists {
		t.Fatal("revoked token record was retained")
	}
	deleteToken := domain.AdminPersonalAccessToken{ID: "delete-token", UserID: owner.ID, Name: "delete me"}
	store.records[deleteToken.ID] = deleteToken
	ok, err = DeleteAdminPersonalAccessToken(ctx, &domain.AdminUser{ID: "another-user", Roles: []string{"admin"}}, deleteToken.ID)
	if err != nil || ok {
		t.Fatal("another user deleted token")
	}
	store.auditErr = errors.New("audit unavailable")
	ok, err = DeleteAdminPersonalAccessToken(ctx, &owner.AdminUser, deleteToken.ID)
	if err == nil || ok {
		t.Fatal("delete succeeded without audit")
	}
	if _, exists := store.records[deleteToken.ID]; !exists {
		t.Fatal("token deleted on audit failure")
	}
	store.auditErr = nil
	ok, err = DeleteAdminPersonalAccessToken(ctx, &owner.AdminUser, deleteToken.ID)
	if err != nil || !ok {
		t.Fatal("owner could not delete token")
	}
	if len(store.audits) != 3 || store.audits[2].Action != "personal_access_token_deleted" || store.audits[2].BeforeValue != deleteToken.ID || strings.Contains(fmt.Sprint(store.audits), secret) {
		t.Fatal("incorrect audit records")
	}
}

func TestPersonalAccessTokenCapAndAuditFailure(t *testing.T) {
	oldTokens, oldUsers := adminPersonalAccessTokens, adminUsersRepository
	t.Cleanup(func() { adminPersonalAccessTokens, adminUsersRepository = oldTokens, oldUsers })
	store := &memoryPersonalAccessTokens{records: map[string]domain.AdminPersonalAccessToken{}}
	adminPersonalAccessTokens = store
	owner := &domain.AdminUserRecord{AdminUser: domain.AdminUser{ID: "owner", Roles: []string{"admin"}}}
	bindPATSession(owner)
	adminUsersRepository = newAdminAuthEmailChangeStubUserRepository(owner)
	ctx := context.Background()
	store.auditErr = errors.New("audit unavailable")
	if _, _, err := CreateAdminPersonalAccessToken(ctx, &owner.AdminUser, "test", nil, false, patDays(1), nil, false); err == nil || len(store.records) != 0 {
		t.Fatal("creation was not atomic with audit")
	}
	store.auditErr = nil
	for i := range 49 {
		id := strconv.Itoa(i)
		expires := time.Now().Add(-time.Hour)
		store.records[id] = domain.AdminPersonalAccessToken{ID: id, UserID: owner.ID, ExpiresAt: &expires}
	}
	token, _, err := CreateAdminPersonalAccessToken(ctx, &owner.AdminUser, "last", nil, false, patDays(365), nil, false)
	if err != nil || PersonalAccessTokenHasScope(token, PersonalAccessTokenWrite) {
		t.Fatalf("read-only creation failed: %v", err)
	}
	if _, _, err := CreateAdminPersonalAccessToken(ctx, &owner.AdminUser, "over limit", nil, false, patDays(1), nil, false); !errors.Is(err, repository.ErrPersonalAccessTokenLimit) {
		t.Fatalf("expected limit error, got %v", err)
	}
	if ok, err := DeleteAdminPersonalAccessToken(ctx, &owner.AdminUser, "0"); err != nil || !ok {
		t.Fatal("could not delete expired token")
	}
	if _, _, err := CreateAdminPersonalAccessToken(ctx, &owner.AdminUser, "replacement", nil, false, patDays(1), nil, false); err != nil {
		t.Fatalf("freed slot unavailable: %v", err)
	}
}

func TestPersonalAccessTokenMetadataUpdate(t *testing.T) {
	oldTokens := adminPersonalAccessTokens
	t.Cleanup(func() { adminPersonalAccessTokens = oldTokens })
	expiry := time.Now().Add(-time.Hour)
	description := "old"
	store := &memoryPersonalAccessTokens{records: map[string]domain.AdminPersonalAccessToken{
		"token": {ID: "token", UserID: "owner", Name: "old", Description: &description, TokenHash: "hash", Scopes: []string{PersonalAccessTokenRead, PersonalAccessTokenWrite}, ExpiresAt: &expiry},
	}}
	adminPersonalAccessTokens = store
	ctx := context.Background()
	owner := &domain.AdminUser{ID: "owner", Roles: []string{"admin"}}
	if _, err := UpdateAdminPersonalAccessToken(ctx, nil, "token", "new", nil, false); err == nil {
		t.Fatal("unauthenticated update accepted")
	}
	if _, err := UpdateAdminPersonalAccessToken(ctx, &domain.AdminUser{ID: "owner", Roles: []string{"reader"}}, "token", "new", nil, false); err == nil {
		t.Fatal("non-admin update accepted")
	}
	if _, err := UpdateAdminPersonalAccessToken(ctx, &domain.AdminUser{ID: "other", Roles: []string{"admin"}}, "token", "new", nil, false); err == nil {
		t.Fatal("non-owner update accepted")
	}
	if _, err := UpdateAdminPersonalAccessToken(ctx, owner, "missing", "new", nil, false); err == nil {
		t.Fatal("missing token update accepted")
	}
	for _, name := range []string{" ", strings.Repeat("x", 101)} {
		if _, err := UpdateAdminPersonalAccessToken(ctx, owner, "token", name, nil, false); err == nil {
			t.Fatal("invalid name accepted")
		}
	}
	store.auditErr = errors.New("audit unavailable")
	if _, err := UpdateAdminPersonalAccessToken(ctx, owner, "token", "new", nil, false); err == nil || store.records["token"].Name != "old" {
		t.Fatal("update proceeded without audit")
	}
	store.auditErr = nil
	newDescription := "updated"
	updated, err := UpdateAdminPersonalAccessToken(ctx, owner, "token", "  new  ", &newDescription, false)
	if err != nil || updated.Name != "new" || updated.Description == nil || *updated.Description != newDescription || updated.TokenHash != "hash" || len(updated.Scopes) != 1 || updated.Scopes[0] != PersonalAccessTokenRead || !updated.ExpiresAt.Equal(expiry) {
		t.Fatalf("incorrect update: %#v %v", updated, err)
	}
	updated, err = UpdateAdminPersonalAccessToken(ctx, owner, "token", "new", nil, true)
	if err != nil || updated.Description != nil || len(updated.Scopes) != 2 || updated.Scopes[1] != PersonalAccessTokenWrite {
		t.Fatal("description not cleared or write permission not updated")
	}
	if len(store.audits) != 2 || store.audits[0].Action != "personal_access_token_updated" || store.audits[0].AfterValue != "token" || strings.Contains(fmt.Sprint(store.audits), "hash") {
		t.Fatal("invalid update audit")
	}
}

func TestPersonalAccessTokenDescriptionValidation(t *testing.T) {
	oldTokens, oldUsers := adminPersonalAccessTokens, adminUsersRepository
	t.Cleanup(func() { adminPersonalAccessTokens, adminUsersRepository = oldTokens, oldUsers })
	store := &memoryPersonalAccessTokens{records: map[string]domain.AdminPersonalAccessToken{}}
	adminPersonalAccessTokens = store
	owner := &domain.AdminUserRecord{AdminUser: domain.AdminUser{ID: "owner", Roles: []string{"admin"}}}
	bindPATSession(owner)
	adminUsersRepository = newAdminAuthEmailChangeStubUserRepository(owner)
	ctx := context.Background()
	for _, tc := range []struct {
		name     string
		value    *string
		expected *string
		invalid  bool
	}{
		{name: "nil"},
		{name: "empty", value: patString(" \u0085\n")},
		{name: "trim", value: patString("  description  "), expected: patString("description")},
		{name: "max bytes", value: patString(strings.Repeat("\u00e9", 512)), expected: patString(strings.Repeat("\u00e9", 512))},
		{name: "too many bytes", value: patString(strings.Repeat("\u00e9", 513)), invalid: true},
		{name: "oversize ascii", value: patString(strings.Repeat("a", 1025)), invalid: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			token, _, err := CreateAdminPersonalAccessToken(ctx, &owner.AdminUser, "test", tc.value, false, nil, nil, true)
			if tc.invalid {
				if err == nil {
					t.Fatal("oversized create accepted")
				}
				store.records["existing"] = domain.AdminPersonalAccessToken{ID: "existing", UserID: owner.ID, Name: "existing"}
				if _, err := UpdateAdminPersonalAccessToken(ctx, &owner.AdminUser, "existing", "updated", tc.value, false); err == nil {
					t.Fatal("oversized update accepted")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if (token.Description == nil) != (tc.expected == nil) || (tc.expected != nil && *token.Description != *tc.expected) {
				t.Fatalf("create description = %v", token.Description)
			}
			updated, err := UpdateAdminPersonalAccessToken(ctx, &owner.AdminUser, token.ID, "updated", tc.value, false)
			if err != nil || (updated.Description == nil) != (tc.expected == nil) || (tc.expected != nil && *updated.Description != *tc.expected) {
				t.Fatalf("update = %#v, err=%v", updated, err)
			}
		})
	}
}

func patString(value string) *string { return &value }

func TestPersonalAccessTokenRegeneration(t *testing.T) {
	oldTokens, oldUsers := adminPersonalAccessTokens, adminUsersRepository
	t.Cleanup(func() { adminPersonalAccessTokens, adminUsersRepository = oldTokens, oldUsers })
	store := &memoryPersonalAccessTokens{records: map[string]domain.AdminPersonalAccessToken{}}
	adminPersonalAccessTokens = store
	owner := &domain.AdminUserRecord{AdminUser: domain.AdminUser{ID: "owner", Roles: []string{"admin"}}, PasswordVersion: 2}
	bindPATSession(owner)
	users := newAdminAuthEmailChangeStubUserRepository(owner)
	users.byID["other"] = &domain.AdminUserRecord{AdminUser: domain.AdminUser{ID: "other", Roles: []string{"admin"}}}
	adminUsersRepository = users
	ctx := context.Background()
	desc := "description"
	token, oldSecret, err := CreateAdminPersonalAccessToken(ctx, &owner.AdminUser, "editor", &desc, true, patDays(1), nil, false)
	if err != nil {
		t.Fatal(err)
	}
	if _, secret, err := RegenerateAdminPersonalAccessToken(ctx, nil, token.ID, nil, nil, true); err == nil || secret != "" {
		t.Fatal("unauthenticated regeneration accepted")
	}
	if _, secret, err := RegenerateAdminPersonalAccessToken(ctx, &domain.AdminUser{ID: "other", Roles: []string{"admin"}, AuthenticatedPasswordVersion: patInt64(0)}, token.ID, nil, nil, true); err == nil || secret != "" {
		t.Fatal("non-owner regeneration accepted")
	}
	if _, secret, err := RegenerateAdminPersonalAccessToken(ctx, &owner.AdminUser, token.ID, patDays(0), nil, false); err == nil || secret != "" {
		t.Fatal("invalid expiration accepted")
	}
	store.auditErr = errors.New("audit unavailable")
	if _, secret, err := RegenerateAdminPersonalAccessToken(ctx, &owner.AdminUser, token.ID, nil, nil, true); err == nil || secret != "" {
		t.Fatal("rotation succeeded without audit")
	}
	store.auditErr = nil
	if user, _, err := AuthenticateAdminPersonalAccessToken(ctx, oldSecret); err != nil || user == nil {
		t.Fatal("audit failure invalidated old token")
	}
	store.auditErr = repository.ErrPersonalAccessTokenRotationOutcomeUnknown
	_, unknownSecret, unknownErr := RegenerateAdminPersonalAccessToken(ctx, &owner.AdminUser, token.ID, nil, nil, true)
	var appErr *apperrors.AppError
	if unknownSecret != "" || !errors.As(unknownErr, &appErr) || appErr.Code != "PAT_ROTATION_OUTCOME_UNKNOWN" {
		t.Fatal("uncertain rotation not reported safely")
	}
	store.auditErr = nil
	record := store.records[token.ID]
	lastUsed, expired := time.Now().Add(-time.Minute), time.Now().Add(-time.Second)
	record.LastUsedAt, record.ExpiresAt = &lastUsed, &expired
	store.records[token.ID] = record
	rotated, newSecret, err := RegenerateAdminPersonalAccessToken(ctx, &owner.AdminUser, token.ID, nil, nil, true)
	if err != nil || newSecret == "" || newSecret == oldSecret {
		t.Fatalf("rotation failed: %v", err)
	}
	if rotated.ID != token.ID || rotated.Name != token.Name || rotated.Description == nil || *rotated.Description != desc || len(rotated.Scopes) != 2 || rotated.ExpiresAt != nil || rotated.LastUsedAt != nil {
		t.Fatalf("rotation metadata changed: %#v", rotated)
	}
	if user, _, _ := AuthenticateAdminPersonalAccessToken(ctx, oldSecret); user != nil {
		t.Fatal("old secret accepted")
	}
	if user, _, err := AuthenticateAdminPersonalAccessToken(ctx, newSecret); err != nil || user == nil {
		t.Fatal("new secret rejected")
	}
	deadline := time.Now().Add(24 * time.Hour).Truncate(time.Millisecond).Format(time.RFC3339Nano)
	expectedExpiry, err := time.Parse(time.RFC3339Nano, deadline)
	if err != nil {
		t.Fatal(err)
	}
	rotated, latestSecret, err := RegenerateAdminPersonalAccessToken(ctx, &owner.AdminUser, token.ID, nil, &deadline, false)
	if err != nil || rotated.ExpiresAt == nil || !rotated.ExpiresAt.Equal(expectedExpiry) {
		t.Fatalf("custom expiry failed: %v", err)
	}
	if user, _, _ := AuthenticateAdminPersonalAccessToken(ctx, newSecret); user != nil {
		t.Fatal("previous rotated secret accepted")
	}
	if user, _, _ := AuthenticateAdminPersonalAccessToken(ctx, latestSecret); user == nil {
		t.Fatal("latest secret rejected")
	}
	if ok, err := RevokeAdminPersonalAccessToken(ctx, &owner.AdminUser, token.ID); err != nil || !ok {
		t.Fatal("revocation failed")
	}
	if _, secret, err := RegenerateAdminPersonalAccessToken(ctx, &owner.AdminUser, token.ID, nil, nil, true); err == nil || secret != "" {
		t.Fatal("revoked token regenerated")
	}
	if strings.Contains(fmt.Sprint(store.audits), oldSecret) || strings.Contains(fmt.Sprint(store.audits), latestSecret) {
		t.Fatal("audit exposed secret")
	}
}

func TestPersonalAccessTokenConcurrentRegeneration(t *testing.T) {
	oldTokens, oldUsers := adminPersonalAccessTokens, adminUsersRepository
	t.Cleanup(func() { adminPersonalAccessTokens, adminUsersRepository = oldTokens, oldUsers })
	store := &memoryPersonalAccessTokens{records: map[string]domain.AdminPersonalAccessToken{}}
	adminPersonalAccessTokens = store
	owner := &domain.AdminUserRecord{AdminUser: domain.AdminUser{ID: "owner", Roles: []string{"admin"}}}
	bindPATSession(owner)
	adminUsersRepository = newAdminAuthEmailChangeStubUserRepository(owner)
	token, _, err := CreateAdminPersonalAccessToken(context.Background(), &owner.AdminUser, "test", nil, false, nil, nil, true)
	if err != nil {
		t.Fatal(err)
	}
	arrived := make(chan struct{}, 2)
	release := make(chan struct{})
	store.findHook = func() { arrived <- struct{}{}; <-release }
	type result struct {
		secret string
		err    error
	}
	results := make(chan result, 2)
	for range 2 {
		go func() {
			_, secret, err := RegenerateAdminPersonalAccessToken(context.Background(), &owner.AdminUser, token.ID, nil, nil, true)
			results <- result{secret, err}
		}()
	}
	<-arrived
	<-arrived
	close(release)
	first, second := <-results, <-results
	store.findHook = nil
	if (first.err == nil) == (second.err == nil) {
		t.Fatalf("expected one success: %#v %#v", first, second)
	}
	for _, result := range []result{first, second} {
		if result.err != nil && result.secret != "" {
			t.Fatal("failed rotation returned secret")
		}
		if result.err == nil {
			if user, _, _ := AuthenticateAdminPersonalAccessToken(context.Background(), result.secret); user == nil {
				t.Fatal("winning secret rejected")
			}
		}
	}
}

func TestPersonalAccessTokenPasswordChangeRace(t *testing.T) {
	t.Setenv("JWT_SECRET", "pat-test-secret")
	oldTokens, oldUsers := adminPersonalAccessTokens, adminUsersRepository
	t.Cleanup(func() { adminPersonalAccessTokens, adminUsersRepository = oldTokens, oldUsers })
	for _, initialVersion := range []int64{0, 7} {
		for _, when := range []string{"before create", "during create", "before rotate", "during rotate"} {
			t.Run(fmt.Sprintf("version %d %s", initialVersion, when), func(t *testing.T) {
				ctx := context.Background()
				store := &memoryPersonalAccessTokens{records: map[string]domain.AdminPersonalAccessToken{}}
				adminPersonalAccessTokens = store
				owner := &domain.AdminUserRecord{AdminUser: domain.AdminUser{ID: "owner", Roles: []string{"admin"}}, PasswordVersion: initialVersion}
				adminUsersRepository = newAdminAuthEmailChangeStubUserRepository(owner)
				access, err := httpauth.IssueHS256JWT(httpauth.JWTClaims{Subject: owner.ID, Type: "access", PasswordVersion: initialVersion, ExpiresAt: time.Now().Add(time.Hour).Unix()}, "pat-test-secret")
				if err != nil {
					t.Fatal(err)
				}
				session, err := ResolveAdminFromAccessToken(ctx, access)
				if err != nil || session == nil || session.AuthenticatedPasswordVersion == nil || *session.AuthenticatedPasswordVersion != initialVersion {
					t.Fatalf("session version not retained: %#v %v", session, err)
				}
				if owner.AuthenticatedPasswordVersion != nil {
					t.Fatal("request authentication mutated stored user")
				}
				unbound := *session
				unbound.AuthenticatedPasswordVersion = nil
				if _, secret, err := CreateAdminPersonalAccessToken(ctx, &unbound, "no session version", nil, false, nil, nil, true); err == nil || secret != "" {
					t.Fatal("unbound principal created token")
				}
				var original *domain.AdminPersonalAccessToken
				var oldSecret string
				if strings.Contains(when, "rotate") {
					original, oldSecret, err = CreateAdminPersonalAccessToken(ctx, session, "old", nil, false, nil, nil, true)
					if err != nil {
						t.Fatal(err)
					}
					if _, secret, err := RegenerateAdminPersonalAccessToken(ctx, &unbound, original.ID, nil, nil, true); err == nil || secret != "" {
						t.Fatal("unbound principal rotated token")
					}
				}
				if strings.HasPrefix(when, "before") {
					owner.PasswordVersion++
				}
				if when == "during create" {
					store.createHook = func() { owner.PasswordVersion++ }
				}
				if when == "during rotate" {
					store.rotateHook = func() { owner.PasswordVersion++ }
				}
				var result *domain.AdminPersonalAccessToken
				var secret string
				if strings.Contains(when, "create") {
					result, secret, err = CreateAdminPersonalAccessToken(ctx, session, "new", nil, false, nil, nil, true)
				} else {
					result, secret, err = RegenerateAdminPersonalAccessToken(ctx, session, original.ID, nil, nil, true)
				}
				if *session.AuthenticatedPasswordVersion != initialVersion {
					t.Fatal("session version changed with account version")
				}
				if strings.HasPrefix(when, "before") {
					if err == nil || secret != "" {
						t.Fatal("stale session minted a token")
					}
					if original != nil && store.records[original.ID].TokenHash != original.TokenHash {
						t.Fatal("stale session rotated token")
					}
				} else {
					if err != nil || result == nil || result.PasswordVersion != initialVersion || secret == "" {
						t.Fatalf("token not bound to session version: %#v %v", result, err)
					}
					if user, _, err := AuthenticateAdminPersonalAccessToken(ctx, secret); err != nil || user != nil {
						t.Fatal("token minted across password change authenticated")
					}
				}
				if oldSecret != "" {
					if user, _, err := AuthenticateAdminPersonalAccessToken(ctx, oldSecret); err != nil || user != nil {
						t.Fatal("old token survived password change")
					}
				}
				if resolved, err := ResolveAdminFromAccessToken(ctx, access); err != nil || resolved != nil {
					t.Fatal("old access token survived password change")
				}
				store.createHook, store.rotateHook = nil, nil
				freshAccess, err := httpauth.IssueHS256JWT(httpauth.JWTClaims{Subject: owner.ID, Type: "access", PasswordVersion: owner.PasswordVersion, ExpiresAt: time.Now().Add(time.Hour).Unix()}, "pat-test-secret")
				if err != nil {
					t.Fatal(err)
				}
				freshSession, err := ResolveAdminFromAccessToken(ctx, freshAccess)
				if err != nil || freshSession == nil {
					t.Fatal("fresh session rejected")
				}
				freshToken, freshSecret, err := CreateAdminPersonalAccessToken(ctx, freshSession, "fresh", nil, false, nil, nil, true)
				if err != nil || freshToken.PasswordVersion != owner.PasswordVersion {
					t.Fatalf("fresh token rejected: %v", err)
				}
				if user, _, err := AuthenticateAdminPersonalAccessToken(ctx, freshSecret); err != nil || user == nil {
					t.Fatal("fresh token rejected after password change")
				}
			})
		}
	}
}

func TestAdminPersonalAccessTokenValidation(t *testing.T) {
	ctx := context.Background()
	if _, _, err := CreateAdminPersonalAccessToken(ctx, nil, "token", nil, false, patDays(10), nil, false); err == nil {
		t.Fatal("missing user accepted")
	}
	if _, _, err := CreateAdminPersonalAccessToken(ctx, &domain.AdminUser{ID: "admin", Roles: []string{"admin"}, AuthenticatedPasswordVersion: patInt64(0)}, "", nil, false, patDays(10), nil, false); err == nil {
		t.Fatal("empty name accepted")
	}
	if _, _, err := CreateAdminPersonalAccessToken(ctx, &domain.AdminUser{ID: "admin", Roles: []string{"admin"}, AuthenticatedPasswordVersion: patInt64(0)}, "test", nil, false, patDays(366), nil, false); err == nil {
		t.Fatal("excessive lifetime accepted")
	}
}

func TestPersonalAccessTokenExpirationOptions(t *testing.T) {
	oldTokens, oldUsers := adminPersonalAccessTokens, adminUsersRepository
	t.Cleanup(func() { adminPersonalAccessTokens, adminUsersRepository = oldTokens, oldUsers })
	store := &memoryPersonalAccessTokens{records: map[string]domain.AdminPersonalAccessToken{}}
	adminPersonalAccessTokens = store
	owner := &domain.AdminUserRecord{AdminUser: domain.AdminUser{ID: "owner", Roles: []string{"admin"}}}
	bindPATSession(owner)
	adminUsersRepository = newAdminAuthEmailChangeStubUserRepository(owner)
	ctx := context.Background()
	token, secret, err := CreateAdminPersonalAccessToken(ctx, &owner.AdminUser, "unlimited", nil, false, nil, nil, true)
	if err != nil || token.ExpiresAt != nil {
		t.Fatalf("unlimited token: %#v %v", token, err)
	}
	user, _, err := AuthenticateAdminPersonalAccessToken(ctx, secret)
	if err != nil || user == nil {
		t.Fatalf("unlimited token authentication failed: %v", err)
	}
	owner.Roles = []string{"reader"}
	user, _, err = AuthenticateAdminPersonalAccessToken(ctx, secret)
	if err != nil || user != nil {
		t.Fatal("unlimited token accepted after role removal")
	}
	owner.Roles = []string{"admin"}

	deadline := time.Now().Add(48 * time.Hour).Truncate(time.Millisecond).In(time.FixedZone("custom", 3*60*60))
	deadlineString := deadline.Format(time.RFC3339Nano)
	for _, tc := range []struct {
		name         string
		days         *int
		date         *string
		noExpiration bool
	}{
		{name: "missing expiration"},
		{name: "never and days", days: patDays(1), noExpiration: true},
		{name: "never and date", date: &deadlineString, noExpiration: true},
		{name: "never and both dates", days: patDays(1), date: &deadlineString, noExpiration: true},
		{name: "both dates", days: patDays(1), date: &deadlineString},
	} {
		t.Run(tc.name, func(t *testing.T) {
			count, audits := len(store.records), len(store.audits)
			before := store.records[token.ID].TokenHash
			if _, returned, err := CreateAdminPersonalAccessToken(ctx, &owner.AdminUser, "invalid", nil, false, tc.days, tc.date, tc.noExpiration); err == nil || returned != "" {
				t.Fatal("invalid creation mode accepted")
			}
			if _, returned, err := RegenerateAdminPersonalAccessToken(ctx, &owner.AdminUser, token.ID, tc.days, tc.date, tc.noExpiration); err == nil || returned != "" {
				t.Fatal("invalid regeneration mode accepted")
			}
			if len(store.records) != count || len(store.audits) != audits || store.records[token.ID].TokenHash != before {
				t.Fatal("invalid mode changed token state or audit")
			}
			if user, _, err := AuthenticateAdminPersonalAccessToken(ctx, secret); err != nil || user == nil {
				t.Fatal("invalid regeneration invalidated current token")
			}
		})
	}
	token, _, err = CreateAdminPersonalAccessToken(ctx, &owner.AdminUser, "custom", nil, false, nil, &deadlineString, false)
	if err != nil || token.ExpiresAt == nil || !token.ExpiresAt.Equal(deadline) {
		t.Fatalf("custom expiration = %#v, %v", token, err)
	}
	nearLimit := time.Now().Add(365*24*time.Hour - time.Minute).Truncate(time.Millisecond).Format(time.RFC3339Nano)
	if _, _, err := CreateAdminPersonalAccessToken(ctx, &owner.AdminUser, "near limit", nil, false, nil, &nearLimit, false); err != nil {
		t.Fatalf("valid expiration near 365 days rejected: %v", err)
	}
	invalid := []struct {
		days *int
		date *string
	}{
		{days: patDays(0)}, {days: patDays(366)}, {days: patDays(1), date: &deadlineString},
	}
	for _, date := range []string{"not-a-date", time.Now().Add(-time.Second).Format(time.RFC3339Nano), time.Now().Add(366 * 24 * time.Hour).Format(time.RFC3339Nano), time.Now().Add(time.Hour).Truncate(time.Second).Add(time.Nanosecond).Format(time.RFC3339Nano)} {
		invalid = append(invalid, struct {
			days *int
			date *string
		}{date: &date})
	}
	for _, input := range invalid {
		if _, _, err := CreateAdminPersonalAccessToken(ctx, &owner.AdminUser, "invalid", nil, false, input.days, input.date, false); err == nil {
			t.Fatalf("invalid expiry accepted: %#v", input)
		}
	}
}
