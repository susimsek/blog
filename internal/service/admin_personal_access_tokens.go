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
	"net/http"
	"slices"
	"strings"
	"time"

	"suaybsimsek.com/blog-api/internal/domain"
	"suaybsimsek.com/blog-api/internal/repository"
	"suaybsimsek.com/blog-api/pkg/apperrors"
)

const (
	PersonalAccessTokenRead   = "content:read"
	PersonalAccessTokenWrite  = "content:write"
	personalAccessTokenPrefix = "blog_pat_"
)

var adminPersonalAccessTokens = repository.NewAdminPersonalAccessTokenMongoRepository()

func requirePersonalAccessTokenAdmin(user *domain.AdminUser) error {
	if user == nil || strings.TrimSpace(user.ID) == "" || !slices.Contains(user.Roles, "admin") {
		return errors.New("admin authentication required")
	}
	return nil
}

func personalAccessTokenSessionVersion(user *domain.AdminUser) (int64, error) {
	if err := requirePersonalAccessTokenAdmin(user); err != nil {
		return 0, err
	}
	if user.AuthenticatedPasswordVersion == nil {
		return 0, apperrors.Unauthorized("admin authentication required")
	}
	return *user.AuthenticatedPasswordVersion, nil
}

func validatePersonalAccessTokenName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if len(name) < 1 || len(name) > 100 {
		return "", errors.New("token name must contain 1 to 100 bytes")
	}
	return name, nil
}

func normalizePersonalAccessTokenDescription(description *string) (*string, error) {
	if description == nil {
		return nil, nil
	}
	value := strings.TrimSpace(*description)
	if len(value) > 1024 {
		return nil, apperrors.BadRequest("token description must contain at most 1024 UTF-8 bytes")
	}
	if value == "" {
		return nil, nil
	}
	return &value, nil
}

func personalAccessTokenExpiry(days *int, expiresAt *string, noExpiration bool, now time.Time) (*time.Time, error) {
	if (noExpiration && (days != nil || expiresAt != nil)) || (days != nil && expiresAt != nil) || (!noExpiration && days == nil && expiresAt == nil) {
		return nil, apperrors.BadRequest("choose exactly one token expiration mode")
	}
	if days != nil && (*days < 1 || *days > 365) {
		return nil, errors.New("token lifetime must be between 1 and 365 days")
	}
	if days != nil {
		value := now.Add(time.Duration(*days) * 24 * time.Hour).Truncate(time.Millisecond)
		return &value, nil
	}
	if expiresAt == nil {
		return nil, nil
	}
	value, err := time.Parse(time.RFC3339, *expiresAt)
	if err != nil || value.Nanosecond()%int(time.Millisecond) != 0 {
		return nil, errors.New("token expiration must be an RFC3339 timestamp with at most millisecond precision")
	}
	value = value.UTC()
	if !value.After(now) || value.After(now.Add(365*24*time.Hour)) {
		return nil, errors.New("token expiration must be in the future and within 365 days")
	}
	return &value, nil
}

func newPersonalAccessTokenSecret(id string) (string, error) {
	secretBytes := make([]byte, 32)
	if _, err := rand.Read(secretBytes); err != nil {
		return "", err
	}
	return personalAccessTokenPrefix + id + "." + base64.RawURLEncoding.EncodeToString(secretBytes), nil
}

// CreateAdminPersonalAccessToken returns the bearer secret once; only its digest is stored.
func CreateAdminPersonalAccessToken(ctx context.Context, user *domain.AdminUser, name string, description *string, write bool, days *int, expiresAt *string, noExpiration bool) (*domain.AdminPersonalAccessToken, string, error) {
	sessionVersion, err := personalAccessTokenSessionVersion(user)
	if err != nil {
		return nil, "", err
	}
	name, err = validatePersonalAccessTokenName(name)
	if err != nil {
		return nil, "", err
	}
	description, err = normalizePersonalAccessTokenDescription(description)
	if err != nil {
		return nil, "", err
	}
	now := time.Now().UTC()
	expiry, err := personalAccessTokenExpiry(days, expiresAt, noExpiration, now)
	if err != nil {
		return nil, "", err
	}
	owner, err := adminUsersRepository.FindByID(ctx, user.ID)
	if err != nil {
		return nil, "", err
	}
	if owner == nil || !slices.Contains(owner.Roles, "admin") {
		return nil, "", errors.New("admin account not found or access denied")
	}
	if owner.PasswordVersion != sessionVersion {
		return nil, "", apperrors.Unauthorized("invalid admin session")
	}
	idBytes := make([]byte, 12)
	if _, err := rand.Read(idBytes); err != nil {
		return nil, "", err
	}
	id := base64.RawURLEncoding.EncodeToString(idBytes)
	secret, err := newPersonalAccessTokenSecret(id)
	if err != nil {
		return nil, "", err
	}
	hash := sha256.Sum256([]byte(secret))
	record := &domain.AdminPersonalAccessToken{ID: id, UserID: user.ID, Name: name, Description: description, TokenHash: hex.EncodeToString(hash[:]), PasswordVersion: sessionVersion, Scopes: []string{PersonalAccessTokenRead}, CreatedAt: now, ExpiresAt: expiry}
	if write {
		record.Scopes = append(record.Scopes, PersonalAccessTokenWrite)
	}
	audit := domain.AdminAuditLogRecord{ActorID: user.ID, ActorEmail: user.Email, Action: "personal_access_token_created", Resource: "personal_access_token", Code: record.ID, AfterValue: record.ID, Status: "success", CreatedAt: now}
	if err := adminPersonalAccessTokens.Create(ctx, *record, audit); err != nil {
		return nil, "", err
	}
	return record, secret, nil
}

func UpdateAdminPersonalAccessToken(ctx context.Context, user *domain.AdminUser, id, name string, description *string, write bool) (*domain.AdminPersonalAccessToken, error) {
	if err := requirePersonalAccessTokenAdmin(user); err != nil {
		return nil, err
	}
	name, err := validatePersonalAccessTokenName(name)
	if err != nil {
		return nil, err
	}
	description, err = normalizePersonalAccessTokenDescription(description)
	if err != nil {
		return nil, err
	}
	id = strings.TrimSpace(id)
	scopes := []string{PersonalAccessTokenRead}
	if write {
		scopes = append(scopes, PersonalAccessTokenWrite)
	}
	audit := domain.AdminAuditLogRecord{ActorID: user.ID, ActorEmail: user.Email, Action: "personal_access_token_updated", Resource: "personal_access_token", Code: id, AfterValue: id, Status: "success", CreatedAt: time.Now().UTC()}
	token, err := adminPersonalAccessTokens.UpdateMetadata(ctx, id, user.ID, name, description, scopes, audit)
	if err != nil {
		return nil, err
	}
	if token == nil {
		return nil, errors.New("personal access token not found")
	}
	return token, nil
}

func RegenerateAdminPersonalAccessToken(ctx context.Context, user *domain.AdminUser, id string, days *int, expiresAt *string, noExpiration bool) (*domain.AdminPersonalAccessToken, string, error) {
	sessionVersion, err := personalAccessTokenSessionVersion(user)
	if err != nil {
		return nil, "", err
	}
	now := time.Now().UTC()
	expiry, err := personalAccessTokenExpiry(days, expiresAt, noExpiration, now)
	if err != nil {
		return nil, "", err
	}
	id = strings.TrimSpace(id)
	owner, err := adminUsersRepository.FindByID(ctx, user.ID)
	if err != nil {
		return nil, "", err
	}
	if owner == nil || !slices.Contains(owner.Roles, "admin") {
		return nil, "", errors.New("admin account not found or access denied")
	}
	if owner.PasswordVersion != sessionVersion {
		return nil, "", apperrors.Unauthorized("invalid admin session")
	}
	existing, err := adminPersonalAccessTokens.FindByID(ctx, id)
	if err != nil {
		return nil, "", err
	}
	if existing == nil || existing.UserID != user.ID || existing.RevokedAt != nil {
		return nil, "", errors.New("personal access token not found or revoked")
	}
	secret, err := newPersonalAccessTokenSecret(id)
	if err != nil {
		return nil, "", err
	}
	hash := sha256.Sum256([]byte(secret))
	audit := domain.AdminAuditLogRecord{ActorID: user.ID, ActorEmail: user.Email, Action: "personal_access_token_regenerated", Resource: "personal_access_token", Code: id, AfterValue: id, Status: "success", CreatedAt: now}
	token, err := adminPersonalAccessTokens.Rotate(ctx, id, user.ID, existing.TokenHash, hex.EncodeToString(hash[:]), sessionVersion, expiry, audit)
	if err != nil {
		if errors.Is(err, repository.ErrPersonalAccessTokenRotationOutcomeUnknown) {
			return nil, "", apperrors.New("PAT_ROTATION_OUTCOME_UNKNOWN", repository.ErrPersonalAccessTokenRotationOutcomeUnknown.Error(), http.StatusConflict, err)
		}
		return nil, "", err
	}
	if token == nil {
		return nil, "", errors.New("personal access token changed or is no longer available")
	}
	return token, secret, nil
}

func DeleteAdminPersonalAccessToken(ctx context.Context, user *domain.AdminUser, id string) (bool, error) {
	if err := requirePersonalAccessTokenAdmin(user); err != nil {
		return false, err
	}
	id = strings.TrimSpace(id)
	audit := domain.AdminAuditLogRecord{ActorID: user.ID, ActorEmail: user.Email, Action: "personal_access_token_deleted", Resource: "personal_access_token", Code: id, BeforeValue: id, Status: "success", CreatedAt: time.Now().UTC()}
	return adminPersonalAccessTokens.DeleteWithAudit(ctx, id, user.ID, audit)
}

func ListAdminPersonalAccessTokens(ctx context.Context, user *domain.AdminUser) ([]domain.AdminPersonalAccessToken, error) {
	if err := requirePersonalAccessTokenAdmin(user); err != nil {
		return nil, err
	}
	return adminPersonalAccessTokens.ListByUser(ctx, user.ID)
}

func RevokeAdminPersonalAccessToken(ctx context.Context, user *domain.AdminUser, id string) (bool, error) {
	if err := requirePersonalAccessTokenAdmin(user); err != nil {
		return false, err
	}
	id = strings.TrimSpace(id)
	now := time.Now().UTC()
	audit := domain.AdminAuditLogRecord{ActorID: user.ID, ActorEmail: user.Email, Action: "personal_access_token_revoked", Resource: "personal_access_token", Code: id, BeforeValue: id, Status: "success", CreatedAt: now}
	return adminPersonalAccessTokens.Revoke(ctx, id, user.ID, audit)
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
	if subtle.ConstantTimeCompare(expected, actual[:]) != 1 || record.RevokedAt != nil || (record.ExpiresAt != nil && !record.ExpiresAt.After(time.Now().UTC())) {
		return nil, nil, nil
	}
	owner, err := adminUsersRepository.FindByID(ctx, record.UserID)
	if err != nil {
		return nil, nil, err
	}
	if owner == nil || !slices.Contains(owner.Roles, "admin") || owner.PasswordVersion != record.PasswordVersion {
		return nil, nil, nil
	}
	if record.LastUsedAt == nil || time.Since(*record.LastUsedAt) > 5*time.Minute {
		_ = adminPersonalAccessTokens.Touch(ctx, record.ID, record.TokenHash, time.Now().UTC())
	}
	return &owner.AdminUser, record, nil
}

func PersonalAccessTokenHasScope(token *domain.AdminPersonalAccessToken, scope string) bool {
	if token == nil {
		return false
	}
	return slices.Contains(token.Scopes, scope)
}
