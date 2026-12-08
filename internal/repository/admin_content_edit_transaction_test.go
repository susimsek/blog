package repository

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"suaybsimsek.com/blog-api/internal/domain"
	mtest "suaybsimsek.com/blog-api/internal/repository/testutil/mtest"

	"go.mongodb.org/mongo-driver/v2/bson"
)

func TestGuardedPostEditTransaction(t *testing.T) {
	adminAuditLogIndexesOnce = sync.Once{}
	adminAuditLogIndexesErr = nil
	markOnceDone(&adminAuditLogIndexesOnce)
	t.Cleanup(func() {
		adminAuditLogIndexesOnce = sync.Once{}
		adminAuditLogIndexesErr = nil
	})
	mt := mtest.New(t, mtest.NewOptions().CreateClient(false))
	mt.RunOpts("conflict aborts before callback", mtest.NewOptions().ClientType(mtest.Mock).DatabaseName("blog_test").CreateCollection(false), func(mt *mtest.T) {
		resetPostRepositoryState()
		t.Cleanup(resetPostRepositoryState)
		configureRepositoryMockDatabase(t, "blog_test")
		useMockPostClient(mt)
		mt.AddMockResponses(mockFindResponse("blog_test."+postsCollectionName, bson.D{{Key: "locale", Value: "en"}, {Key: "id", Value: "alpha-post"}, {Key: "content", Value: "new"}}), mtest.CreateSuccessResponse())
		called := false
		_, _, err := (&adminContentMongoRepository{}).RunGuardedPostEdit(context.Background(), "en", "alpha-post", "stale", func(context.Context, *domain.AdminContentPostRecord) (*domain.AdminContentPostRecord, error) {
			called = true
			return nil, nil
		})
		if !errors.Is(err, domain.ErrAdminContentConflict) || called {
			t.Fatalf("conflict = %v, callback called = %v", err, called)
		}
	})
	mt.RunOpts("revision and update share transaction", mtest.NewOptions().ClientType(mtest.Mock).DatabaseName("blog_test").CreateCollection(false), func(mt *mtest.T) {
		resetPostRepositoryState()
		t.Cleanup(resetPostRepositoryState)
		configureRepositoryMockDatabase(t, "blog_test")
		useMockPostClient(mt)
		doc := bson.D{{Key: "locale", Value: "en"}, {Key: "id", Value: "alpha-post"}, {Key: "content", Value: "old"}}
		mt.AddMockResponses(mockFindResponse("blog_test."+postsCollectionName, doc))
		r := &adminContentMongoRepository{}
		current, err := r.FindPostByLocaleAndID(context.Background(), "en", "alpha-post")
		if err != nil || current == nil || current.EditVersion == "" {
			t.Fatalf("read = %#v, %v", current, err)
		}
		updated := bson.D{{Key: "locale", Value: "en"}, {Key: "id", Value: "alpha-post"}, {Key: "content", Value: "new"}, {Key: "editNonce", Value: "new-nonce"}}
		mt.AddMockResponses(mockFindResponse("blog_test."+postsCollectionName, doc), mtest.CreateSuccessResponse(), mtest.CreateSuccessResponse(bson.E{Key: "value", Value: updated}), mtest.CreateSuccessResponse(), mockFindResponse("blog_test."+postsCollectionName, updated), mtest.CreateSuccessResponse())
		before, after, err := r.RunGuardedPostEdit(context.Background(), "en", "alpha-post", current.EditVersion, func(ctx context.Context, before *domain.AdminContentPostRecord) (*domain.AdminContentPostRecord, error) {
			if !isGuardedPostEdit(ctx) {
				t.Fatal("missing guarded transaction context")
			}
			if _, err := r.CreatePostRevision(ctx, *before, 1, time.Now()); err != nil {
				return nil, err
			}
			result, err := r.UpdatePostContent(ctx, "en", "alpha-post", "new", nil, time.Now())
			if err != nil {
				return nil, err
			}
			if err := (&adminAuditLogMongoRepository{}).Create(ctx, domain.AdminAuditLogRecord{ID: "audit-1"}); err != nil {
				return nil, err
			}
			return result, nil
		})
		if err != nil || before == nil || after == nil || after.Content != "new" || after.EditVersion == current.EditVersion {
			t.Fatalf("edit = %#v %#v, %v", before, after, err)
		}
	})
	mt.RunOpts("unsupported transaction fails closed", mtest.NewOptions().ClientType(mtest.Mock).DatabaseName("blog_test").CreateCollection(false), func(mt *mtest.T) {
		resetPostRepositoryState()
		t.Cleanup(resetPostRepositoryState)
		configureRepositoryMockDatabase(t, "blog_test")
		useMockPostClient(mt)
		mt.AddMockResponses(bson.D{{Key: "ok", Value: 0}, {Key: "code", Value: 20}, {Key: "errmsg", Value: "transactions are unsupported"}}, mtest.CreateSuccessResponse())
		called := false
		_, _, err := (&adminContentMongoRepository{}).RunGuardedPostEdit(context.Background(), "en", "alpha-post", "version", func(context.Context, *domain.AdminContentPostRecord) (*domain.AdminContentPostRecord, error) {
			called = true
			return nil, nil
		})
		if err == nil || called {
			t.Fatalf("unsupported transaction: error = %v, callback = %v", err, called)
		}
	})
	mt.RunOpts("write failure aborts transaction", mtest.NewOptions().ClientType(mtest.Mock).DatabaseName("blog_test").CreateCollection(false), func(mt *mtest.T) {
		resetPostRepositoryState()
		t.Cleanup(resetPostRepositoryState)
		configureRepositoryMockDatabase(t, "blog_test")
		useMockPostClient(mt)
		doc := bson.D{{Key: "locale", Value: "en"}, {Key: "id", Value: "alpha-post"}, {Key: "content", Value: "old"}}
		mt.AddMockResponses(mockFindResponse("blog_test."+postsCollectionName, doc))
		r := &adminContentMongoRepository{}
		current, err := r.FindPostByLocaleAndID(context.Background(), "en", "alpha-post")
		if err != nil {
			t.Fatal(err)
		}
		mt.AddMockResponses(mockFindResponse("blog_test."+postsCollectionName, doc), mtest.CreateSuccessResponse(), bson.D{{Key: "ok", Value: 0}, {Key: "code", Value: 123}, {Key: "errmsg", Value: "update failed"}}, mtest.CreateSuccessResponse())
		before, after, err := r.RunGuardedPostEdit(context.Background(), "en", "alpha-post", current.EditVersion, func(ctx context.Context, before *domain.AdminContentPostRecord) (*domain.AdminContentPostRecord, error) {
			if _, err := r.CreatePostRevision(ctx, *before, 1, time.Now()); err != nil {
				return nil, err
			}
			return r.UpdatePostContent(ctx, "en", "alpha-post", "new", nil, time.Now())
		})
		if err == nil || before != nil || after != nil {
			t.Fatalf("expected aborted update, got %#v %#v %v", before, after, err)
		}
	})
	mt.RunOpts("audit failure aborts transaction", mtest.NewOptions().ClientType(mtest.Mock).DatabaseName("blog_test").CreateCollection(false), func(mt *mtest.T) {
		resetPostRepositoryState()
		t.Cleanup(resetPostRepositoryState)
		configureRepositoryMockDatabase(t, "blog_test")
		useMockPostClient(mt)
		doc := bson.D{{Key: "locale", Value: "en"}, {Key: "id", Value: "alpha-post"}, {Key: "content", Value: "old"}}
		mt.AddMockResponses(mockFindResponse("blog_test."+postsCollectionName, doc))
		r := &adminContentMongoRepository{}
		current, err := r.FindPostByLocaleAndID(context.Background(), "en", "alpha-post")
		if err != nil {
			t.Fatal(err)
		}
		mt.AddMockResponses(mockFindResponse("blog_test."+postsCollectionName, doc), mtest.CreateSuccessResponse(), mtest.CreateSuccessResponse(bson.E{Key: "value", Value: doc}), bson.D{{Key: "ok", Value: 0}, {Key: "code", Value: 123}, {Key: "errmsg", Value: "audit failed"}}, mtest.CreateSuccessResponse())
		before, after, err := r.RunGuardedPostEdit(context.Background(), "en", "alpha-post", current.EditVersion, func(ctx context.Context, before *domain.AdminContentPostRecord) (*domain.AdminContentPostRecord, error) {
			if _, err := r.CreatePostRevision(ctx, *before, 1, time.Now()); err != nil {
				return nil, err
			}
			result, err := r.UpdatePostContent(ctx, "en", "alpha-post", "new", nil, time.Now())
			if err != nil {
				return nil, err
			}
			if err := (&adminAuditLogMongoRepository{}).Create(ctx, domain.AdminAuditLogRecord{ID: "audit-1"}); err != nil {
				return nil, err
			}
			return result, nil
		})
		if err == nil || before != nil || after != nil {
			t.Fatalf("expected audit failure, got %#v %#v %v", before, after, err)
		}
	})
}
