package service

import (
	"context"
	"errors"
	"testing"

	"suaybsimsek.com/blog-api/internal/domain"
)

type guardedPostStub struct {
	adminContentStubRepository
	run func(context.Context, string, string, string, func(context.Context, *domain.AdminContentPostRecord) (*domain.AdminContentPostRecord, error)) (*domain.AdminContentPostRecord, *domain.AdminContentPostRecord, error)
}

func (s guardedPostStub) RunGuardedPostEdit(ctx context.Context, locale, id, version string, edit func(context.Context, *domain.AdminContentPostRecord) (*domain.AdminContentPostRecord, error)) (*domain.AdminContentPostRecord, *domain.AdminContentPostRecord, error) {
	return s.run(ctx, locale, id, version, edit)
}

func TestGuardedPostEditsRejectConflictWithoutAudit(t *testing.T) {
	previousRepo, previousAudit := adminContentRepository, adminAuditLogRepo
	t.Cleanup(func() { adminContentRepository, adminAuditLogRepo = previousRepo, previousAudit })
	audit := &adminErrorMessageManagementAuditStub{}
	adminAuditLogRepo = audit
	adminContentRepository = guardedPostStub{run: func(_ context.Context, locale, id, version string, _ func(context.Context, *domain.AdminContentPostRecord) (*domain.AdminContentPostRecord, error)) (*domain.AdminContentPostRecord, *domain.AdminContentPostRecord, error) {
		if locale != "en" || id != "alpha-post" || version != "stale" {
			t.Fatalf("unexpected arguments: %q %q %q", locale, id, version)
		}
		return nil, nil, domain.ErrAdminContentConflict
	}}
	version := "stale"
	user := &domain.AdminUser{ID: "admin"}
	_, err := UpdateAdminContentPostContent(context.Background(), user, domain.AdminContentPostContentInput{Locale: " EN ", ID: " alpha-post ", Content: "body", ExpectedEditVersion: &version})
	if !errors.Is(err, domain.ErrAdminContentConflict) {
		t.Fatalf("content conflict = %v", err)
	}
	_, err = UpdateAdminContentPostMetadata(context.Background(), user, domain.AdminContentPostMetadataInput{Locale: "en", ID: "alpha-post", ExpectedEditVersion: &version})
	if !errors.Is(err, domain.ErrAdminContentConflict) {
		t.Fatalf("metadata conflict = %v", err)
	}
	if len(audit.records) != 0 {
		t.Fatalf("conflicts created audit records: %#v", audit.records)
	}
}

func TestGuardedPostEditRejectsEmptyVersion(t *testing.T) {
	version := " "
	_, err := UpdateAdminContentPostContent(context.Background(), &domain.AdminUser{ID: "admin"}, domain.AdminContentPostContentInput{Locale: "en", ID: "alpha-post", ExpectedEditVersion: &version})
	if err == nil {
		t.Fatal("expected empty version rejection")
	}
}
