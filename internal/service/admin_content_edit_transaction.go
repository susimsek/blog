package service

import (
	"context"
	"strings"

	"suaybsimsek.com/blog-api/internal/domain"
	"suaybsimsek.com/blog-api/pkg/apperrors"
)

type guardedAdminPostEditKey struct{}

type guardedAdminPostRepository interface {
	RunGuardedPostEdit(context.Context, string, string, string, func(context.Context, *domain.AdminContentPostRecord) (*domain.AdminContentPostRecord, error)) (*domain.AdminContentPostRecord, *domain.AdminContentPostRecord, error)
}

func isGuardedAdminPostEdit(ctx context.Context) bool {
	value, _ := ctx.Value(guardedAdminPostEditKey{}).(bool)
	return value
}

func runGuardedAdminPostEdit(ctx context.Context, user *domain.AdminUser, locale, id, expected string, edit func(context.Context) (*domain.AdminContentPostRecord, error)) (*domain.AdminContentPostRecord, error) {
	if user == nil || strings.TrimSpace(user.ID) == "" {
		return nil, apperrors.Unauthorized(adminContentAuthRequired)
	}
	resolvedLocale, err := normalizeAdminContentLocale(locale, false)
	if err != nil {
		return nil, err
	}
	resolvedID, err := normalizeAdminContentID(id, adminContentPostIDField)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(expected) == "" {
		return nil, apperrors.BadRequest("edit version is required")
	}
	repo, ok := adminContentRepository.(guardedAdminPostRepository)
	if !ok {
		return nil, apperrors.Internal("guarded content editing is unavailable", nil)
	}
	_, after, err := repo.RunGuardedPostEdit(ctx, resolvedLocale, resolvedID, expected, func(tx context.Context, _ *domain.AdminContentPostRecord) (*domain.AdminContentPostRecord, error) {
		return edit(context.WithValue(tx, guardedAdminPostEditKey{}, true))
	})
	if err != nil {
		return nil, err
	}
	return populateAdminContentPostAnalytics(ctx, after), nil
}
