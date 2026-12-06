package service

import (
	"context"
	"testing"
	"time"

	"suaybsimsek.com/blog-api/internal/domain"
)

func TestCreateAdminContentDraft(t *testing.T) {
	previousCreate, previousAudit := createAdminContentDraftFn, adminAuditLogRepo
	t.Cleanup(func() { createAdminContentDraftFn, adminAuditLogRepo = previousCreate, previousAudit })
	var saved domain.AdminContentPostRecord
	createAdminContentDraftFn = func(_ context.Context, post domain.AdminContentPostRecord, _ time.Time) error {
		saved = post
		return nil
	}
	audit := &adminErrorMessageManagementAuditStub{}
	adminAuditLogRepo = audit
	ctx := context.Background()
	if _, err := CreateAdminContentDraft(ctx, nil, "en", "example", "Example", "Summary", "Example content"); err == nil {
		t.Fatal("unauthenticated draft accepted")
	}
	post, err := CreateAdminContentDraft(ctx, &domain.AdminUser{ID: "admin"}, "en", "example", "Example", "Summary", "Example content")
	if err != nil {
		t.Fatal(err)
	}
	if post.Status != domain.AdminContentPostStatusDraft || saved.Status != domain.AdminContentPostStatusDraft || saved.ContentMode != "admin" {
		t.Fatalf("unexpected draft: %#v", saved)
	}
	if len(audit.records) != 1 || audit.records[0].Action != "content_post_created" {
		t.Fatal("draft creation was not audited")
	}
	if _, err := CreateAdminContentDraft(ctx, &domain.AdminUser{ID: "admin"}, "invalid", "example", "Example", "Summary", "Example content"); err == nil {
		t.Fatal("invalid locale accepted")
	}
}
