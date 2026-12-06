package service

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"suaybsimsek.com/blog-api/internal/domain"
	"suaybsimsek.com/blog-api/internal/repository"
)

const (
	PersonalAccessTokenRead   = "content:read"
	PersonalAccessTokenWrite  = "content:write"
	personalAccessTokenPrefix = "blog_pat_"
)

var adminPersonalAccessTokens = repository.NewAdminPersonalAccessTokenMongoRepository()

// CreateAdminPersonalAccessToken returns the bearer secret once; only its digest is stored.
func CreateAdminPersonalAccessToken(ctx context.Context, user *domain.AdminUser, name string, write bool, days int) (*domain.AdminPersonalAccessToken, string, error) {
	if user == nil || strings.TrimSpace(user.ID) == "" {
		return nil, "", errors.New("admin authentication required")
	}
	name = strings.TrimSpace(name)
	if len(name) < 1 || len(name) > 100 {
		return nil, "", errors.New("token name must contain 1 to 100 bytes")
	}
	if days < 1 || days > 365 {
		return nil, "", errors.New("token lifetime must be between 1 and 365 days")
	}
	owner, err := adminUsersRepository.FindByID(ctx, user.ID)
	if err != nil {
		return nil, "", err
	}
	if owner == nil {
		return nil, "", errors.New("admin account not found")
	}
	idBytes := make([]byte, 12)
	secretBytes := make([]byte, 32)
	if _, err := rand.Read(idBytes); err != nil {
		return nil, "", err
	}
	if _, err := rand.Read(secretBytes); err != nil {
		return nil, "", err
	}
	id := base64.RawURLEncoding.EncodeToString(idBytes)
	secret := personalAccessTokenPrefix + id + "." + base64.RawURLEncoding.EncodeToString(secretBytes)
	hash := sha256.Sum256([]byte(secret))
	now := time.Now().UTC()
	record := &domain.AdminPersonalAccessToken{ID: id, UserID: user.ID, Name: name, TokenHash: hex.EncodeToString(hash[:]), PasswordVersion: owner.PasswordVersion, Scopes: []string{PersonalAccessTokenRead}, CreatedAt: now, ExpiresAt: now.Add(time.Duration(days) * 24 * time.Hour)}
	if write {
		record.Scopes = append(record.Scopes, PersonalAccessTokenWrite)
	}
	if err := adminPersonalAccessTokens.Create(ctx, *record); err != nil {
		return nil, "", err
	}
	if err := auditPersonalAccessToken(ctx, user, "personal_access_token_created", record.ID); err != nil {
		_, _ = adminPersonalAccessTokens.Revoke(ctx, record.ID, user.ID, time.Now().UTC())
		return nil, "", err
	}
	return record, secret, nil
}

func ListAdminPersonalAccessTokens(ctx context.Context, user *domain.AdminUser) ([]domain.AdminPersonalAccessToken, error) {
	if user == nil || strings.TrimSpace(user.ID) == "" {
		return nil, errors.New("admin authentication required")
	}
	return adminPersonalAccessTokens.ListByUser(ctx, user.ID)
}

func RevokeAdminPersonalAccessToken(ctx context.Context, user *domain.AdminUser, id string) (bool, error) {
	if user == nil || strings.TrimSpace(user.ID) == "" {
		return false, errors.New("admin authentication required")
	}
	id = strings.TrimSpace(id)
	revoked, err := adminPersonalAccessTokens.Revoke(ctx, id, user.ID, time.Now().UTC())
	if err != nil || !revoked {
		return revoked, err
	}
	return true, auditPersonalAccessToken(ctx, user, "personal_access_token_revoked", id)
}

func auditPersonalAccessToken(ctx context.Context, user *domain.AdminUser, action, id string) error {
	return adminAuditLogRepo.Create(ctx, domain.AdminAuditLogRecord{ActorID: user.ID, ActorEmail: user.Email, Action: action, Resource: "personal_access_token", Code: id, Status: "success", CreatedAt: time.Now().UTC()})
}

// AuthenticateAdminPersonalAccessToken checks expiry, revocation, owner and password version on every request.
func AuthenticateAdminPersonalAccessToken(ctx context.Context, secret string) (*domain.AdminUser, *domain.AdminPersonalAccessToken, error) {
	if !strings.HasPrefix(secret, personalAccessTokenPrefix) {
		return nil, nil, nil
	}
	parts := strings.Split(strings.TrimPrefix(secret, personalAccessTokenPrefix), ".")
	if len(parts) != 2 || len(parts[0]) != 16 || len(parts[1]) != 43 {
		return nil, nil, nil
	}
	if _, err := base64.RawURLEncoding.DecodeString(parts[0]); err != nil {
		return nil, nil, nil
	}
	if _, err := base64.RawURLEncoding.DecodeString(parts[1]); err != nil {
		return nil, nil, nil
	}
	record, err := adminPersonalAccessTokens.FindByID(ctx, parts[0])
	if err != nil {
		return nil, nil, err
	}
	if record == nil {
		return nil, nil, nil
	}
	expected, err := hex.DecodeString(record.TokenHash)
	if err != nil {
		return nil, nil, fmt.Errorf("invalid stored token digest: %w", err)
	}
	actual := sha256.Sum256([]byte(secret))
	if subtle.ConstantTimeCompare(expected, actual[:]) != 1 || record.RevokedAt != nil || !record.ExpiresAt.After(time.Now().UTC()) {
		return nil, nil, nil
	}
	owner, err := adminUsersRepository.FindByID(ctx, record.UserID)
	if err != nil {
		return nil, nil, err
	}
	if owner == nil || owner.PasswordVersion != record.PasswordVersion {
		return nil, nil, nil
	}
	if record.LastUsedAt == nil || time.Since(*record.LastUsedAt) > 5*time.Minute {
		_ = adminPersonalAccessTokens.Touch(ctx, record.ID, time.Now().UTC())
	}
	return &owner.AdminUser, record, nil
}

func PersonalAccessTokenHasScope(token *domain.AdminPersonalAccessToken, scope string) bool {
	if token == nil {
		return false
	}
	return slices.Contains(token.Scopes, scope)
}
