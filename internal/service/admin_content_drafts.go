package service

import (
	"context"
	"strings"
	"time"

	"suaybsimsek.com/blog-api/internal/domain"
	"suaybsimsek.com/blog-api/internal/repository"
	"suaybsimsek.com/blog-api/pkg/apperrors"
)

var createAdminContentDraftFn = repository.CreateAdminContentDraft

// CreateAdminContentDraft creates an unpublished database draft, not a static site deployment.
func CreateAdminContentDraft(ctx context.Context, user *domain.AdminUser, locale, id, title, summary, content string) (*domain.AdminContentPostRecord, error) {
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
	resolvedContent, err := normalizeAdminContentBody(content)
	if err != nil {
		return nil, err
	}
	title, summary = strings.TrimSpace(title), strings.TrimSpace(summary)
	if title == "" || len(title) > 300 || len(summary) > 1000 {
		return nil, apperrors.BadRequest("invalid title or summary")
	}
	now := time.Now().UTC()
	post := &domain.AdminContentPostRecord{Locale: resolvedLocale, ID: resolvedID, Title: title, Summary: summary, Content: resolvedContent, ContentMode: "admin", Source: "blog", Status: domain.AdminContentPostStatusDraft, UpdatedAt: now, ContentUpdatedAt: now}
	if err := createAdminContentDraftFn(ctx, *post, now); err != nil {
		return nil, toAdminContentError(err, "failed to create content draft")
	}
	if err := createAdminContentAuditLog(ctx, user, "content_post_created", "post", resolvedLocale, resolvedID, "", marshalAdminContentAuditValue(post)); err != nil {
		return nil, err
	}
	return post, nil
}
