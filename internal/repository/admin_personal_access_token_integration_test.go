package repository

import (
	"context"
	"errors"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"

	"suaybsimsek.com/blog-api/internal/domain"
)

// Run separately with PAT_TEST_MONGODB_URI pointing at a disposable MongoDB deployment.
func TestPersonalAccessTokenMongoConcurrentLimit(t *testing.T) {
	uri := os.Getenv("PAT_TEST_MONGODB_URI")
	if uri == "" {
		t.Skip("PAT_TEST_MONGODB_URI not configured")
	}
	if adminRefreshTokenMongoClient != nil {
		t.Skip("run this test alone so it uses the disposable MongoDB connection")
	}
	t.Setenv("MONGODB_URI", uri)
	t.Setenv("MONGODB_DATABASE", fmt.Sprintf("blog_pat_test_%d", time.Now().UnixNano()))
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	collection, err := personalAccessTokensCollection()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = collection.Database().Drop(context.Background()) })
	for i := range 55 {
		_, err := collection.InsertOne(ctx, bson.M{"_id": fmt.Sprintf("legacy-%d", i), "userId": "owner", "createdAt": time.Now()})
		if err != nil {
			t.Fatal(err)
		}
	}
	repo := NewAdminPersonalAccessTokenMongoRepository()
	expires := time.Now().UTC().Add(time.Hour).Truncate(time.Millisecond)
	_, err = collection.UpdateOne(ctx, bson.M{"_id": "legacy-0"}, bson.M{"$set": bson.M{"tokenHash": "original-hash", "scopes": bson.A{"content:read", "content:write"}, "expiresAt": expires, "lastUsedAt": time.Now().UTC()}})
	if err != nil {
		t.Fatal(err)
	}
	updateAudit := domain.AdminAuditLogRecord{ActorID: "owner", Action: "personal_access_token_updated", Resource: "personal_access_token", AfterValue: "legacy-0", Status: "success"}
	description := "description"
	if token, err := repo.UpdateMetadata(ctx, "legacy-0", "other", "new", &description, []string{"content:read"}, updateAudit); err != nil || token != nil {
		t.Fatalf("non-owner update: token=%v err=%v", token, err)
	}
	updated, err := repo.UpdateMetadata(ctx, "legacy-0", "owner", "new", &description, []string{"content:read"}, updateAudit)
	if err != nil || updated == nil || updated.Name != "new" || updated.Description == nil || *updated.Description != description || updated.TokenHash != "original-hash" || len(updated.Scopes) != 1 || updated.ExpiresAt == nil || !updated.ExpiresAt.Equal(expires) {
		t.Fatalf("metadata update: token=%v err=%v", updated, err)
	}
	updated, err = repo.UpdateMetadata(ctx, "legacy-0", "owner", "new", nil, []string{"content:read", "content:write"}, updateAudit)
	if err != nil || updated == nil || updated.Description != nil || len(updated.Scopes) != 2 {
		t.Fatalf("description clear: token=%v err=%v", updated, err)
	}
	rotations := make(chan *domain.AdminPersonalAccessToken, 2)
	rotationErrors := make(chan error, 2)
	for i := range 2 {
		go func(i int) {
			token, err := repo.Rotate(ctx, "legacy-0", "owner", "original-hash", fmt.Sprintf("new-hash-%d", i), 3, nil, domain.AdminAuditLogRecord{ActorID: "owner", Action: "personal_access_token_regenerated", Resource: "personal_access_token", Status: "success"})
			rotations <- token
			rotationErrors <- err
		}(i)
	}
	first, second := <-rotations, <-rotations
	if err1, err2 := <-rotationErrors, <-rotationErrors; err1 != nil || err2 != nil || (first == nil) == (second == nil) {
		t.Fatalf("concurrent rotation: first=%v second=%v errors=%v,%v", first, second, err1, err2)
	}
	rotationAudits, err := collection.Database().Collection(adminAuditLogCollectionName).CountDocuments(ctx, bson.M{"actorId": "owner", "action": "personal_access_token_regenerated", "status": "success"})
	if err != nil || rotationAudits != 1 {
		t.Fatalf("rotation audit count = %d, err = %v", rotationAudits, err)
	}
	if err := repo.Touch(ctx, "legacy-0", "original-hash", time.Now().UTC()); err != nil {
		t.Fatal(err)
	}
	rotated, err := repo.FindByID(ctx, "legacy-0")
	if err != nil || rotated == nil || rotated.LastUsedAt != nil || rotated.ExpiresAt != nil {
		t.Fatalf("rotation did not clear timestamps: %#v, %v", rotated, err)
	}
	listed, err := repo.ListByUser(ctx, "owner")
	if err != nil || len(listed) != 55 {
		t.Fatalf("legacy listing = %d records, err = %v", len(listed), err)
	}
	audit := domain.AdminAuditLogRecord{ActorID: "owner", Action: "personal_access_token_deleted", Resource: "personal_access_token"}
	if err := repo.Create(ctx, domain.AdminPersonalAccessToken{ID: "blocked", UserID: "owner"}, audit); !errors.Is(err, ErrPersonalAccessTokenLimit) {
		t.Fatalf("creation above limit: %v", err)
	}
	for i := range 10 {
		deleted, err := repo.DeleteWithAudit(ctx, fmt.Sprintf("legacy-%d", i), "owner", audit)
		if err != nil || !deleted {
			t.Fatalf("delete legacy record: deleted=%v err=%v", deleted, err)
		}
	}
	var wg sync.WaitGroup
	errs := make(chan error, 15)
	for i := range 15 {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			err := repo.Create(ctx, domain.AdminPersonalAccessToken{ID: fmt.Sprintf("new-%d", i), UserID: "owner", CreatedAt: time.Now()}, domain.AdminAuditLogRecord{ActorID: "owner", Action: "personal_access_token_created", Resource: "personal_access_token"})
			errs <- err
		}(i)
	}
	wg.Wait()
	close(errs)
	success := 0
	for err := range errs {
		if err == nil {
			success++
		} else if !errors.Is(err, ErrPersonalAccessTokenLimit) {
			t.Errorf("create: %v", err)
		}
	}
	if success != 5 {
		t.Fatalf("created %d tokens, expected 5", success)
	}
	count, err := collection.CountDocuments(ctx, bson.M{"userId": "owner"})
	if err != nil || count != 50 {
		t.Fatalf("record count = %d, err = %v", count, err)
	}
	auditCount, err := collection.Database().Collection(adminAuditLogCollectionName).CountDocuments(ctx, bson.M{"actorId": "owner", "action": "personal_access_token_created", "status": "success"})
	if err != nil || auditCount != 5 {
		t.Fatalf("audit count = %d, err = %v", auditCount, err)
	}
	failures, err := collection.Database().Collection(adminAuditLogCollectionName).CountDocuments(ctx, bson.M{"actorId": "owner", "action": "personal_access_token_created", "status": "failure"})
	if err != nil || failures != 0 {
		t.Fatalf("spurious contention audit failures = %d, err = %v", failures, err)
	}
	var slotted struct {
		ID string `bson:"_id"`
	}
	if err := collection.FindOne(ctx, bson.M{"userId": "owner", "slot": bson.M{"$exists": true}}).Decode(&slotted); err != nil {
		t.Fatal(err)
	}
	revokeAudit := domain.AdminAuditLogRecord{ActorID: "owner", Action: "personal_access_token_revoked", Resource: "personal_access_token"}
	if revoked, err := repo.Revoke(ctx, slotted.ID, "owner", revokeAudit); err != nil || !revoked {
		t.Fatalf("revoke slotted token: revoked=%v err=%v", revoked, err)
	}
	listed, err = repo.ListByUser(ctx, "owner")
	if err != nil || len(listed) != 49 {
		t.Fatalf("active token listing after revoke = %d, err = %v", len(listed), err)
	}
	createAudit := domain.AdminAuditLogRecord{ActorID: "owner", Action: "personal_access_token_created", Resource: "personal_access_token"}
	if err := repo.Create(ctx, domain.AdminPersonalAccessToken{ID: "replacement", UserID: "owner", CreatedAt: time.Now()}, createAudit); err != nil {
		t.Fatalf("creation after revoke: %v", err)
	}
	if _, err := collection.UpdateOne(ctx, bson.M{"_id": "replacement"}, bson.M{"$set": bson.M{"revokedAt": time.Now().UTC()}}); err != nil {
		t.Fatal(err)
	}
	if err := repo.Create(ctx, domain.AdminPersonalAccessToken{ID: "replacement-2", UserID: "owner", CreatedAt: time.Now()}, createAudit); err != nil {
		t.Fatalf("creation after legacy revoked slot cleanup: %v", err)
	}
	listed, err = repo.ListByUser(ctx, "owner")
	if err != nil || len(listed) != 50 {
		t.Fatalf("active token listing after replacement = %d, err = %v", len(listed), err)
	}
}
