package repository

import (
	"context"
	"strings"

	"suaybsimsek.com/blog-api/internal/domain"
)

type guardedPostEditKey struct{}

func isGuardedPostEdit(ctx context.Context) bool {
	guarded, _ := ctx.Value(guardedPostEditKey{}).(bool)
	return guarded
}

// RunGuardedPostEdit commits the snapshot revision and article update together.
// Standalone MongoDB deployments reject the transaction without applying either.
func (r *adminContentMongoRepository) RunGuardedPostEdit(
	ctx context.Context, locale, postID, expected string,
	edit func(context.Context, *domain.AdminContentPostRecord) (*domain.AdminContentPostRecord, error),
) (*domain.AdminContentPostRecord, *domain.AdminContentPostRecord, error) {
	posts, err := getPostContentCollection()
	if err != nil {
		return nil, nil, err
	}
	// Index creation cannot be performed inside a transaction.
	if _, err := getPostRevisionsCollection(); err != nil {
		return nil, nil, err
	}
	if _, err := getPostTopicsCollection(); err != nil {
		return nil, nil, err
	}
	if _, err := getPostCategoriesCollection(); err != nil {
		return nil, nil, err
	}
	if err := ensureAdminAuditLogIndexes(posts.Database().Collection(adminAuditLogCollectionName)); err != nil {
		return nil, nil, err
	}
	session, err := posts.Database().Client().StartSession()
	if err != nil {
		return nil, nil, err
	}
	defer session.EndSession(ctx)
	var before, after *domain.AdminContentPostRecord
	_, err = session.WithTransaction(ctx, func(tx context.Context) (any, error) {
		tx = context.WithValue(tx, guardedPostEditKey{}, true)
		current, err := r.FindPostByLocaleAndID(tx, locale, postID)
		if err != nil {
			return nil, err
		}
		if current == nil || strings.TrimSpace(expected) == "" || current.EditVersion != expected {
			return nil, domain.ErrAdminContentConflict
		}
		updated, err := edit(tx, current)
		if err != nil {
			return nil, err
		}
		if updated == nil {
			return nil, ErrAdminContentPostNotFound
		}
		updated, err = r.FindPostByLocaleAndID(tx, locale, postID)
		if err != nil {
			return nil, err
		}
		before, after = current, updated
		return nil, nil
	})
	if err != nil {
		return nil, nil, err
	}
	return before, after, nil
}
