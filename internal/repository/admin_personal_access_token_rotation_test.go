package repository

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/event"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
	"go.mongodb.org/mongo-driver/v2/x/mongo/driver/drivertest"
	"go.mongodb.org/mongo-driver/v2/x/mongo/driver/xoptions"

	"suaybsimsek.com/blog-api/internal/domain"
	"suaybsimsek.com/blog-api/internal/repository/testutil/mtest"
)

func TestPersonalAccessTokenStandaloneMongoRotation(t *testing.T) {
	failure := bson.D{{Key: "ok", Value: 0}, {Key: "code", Value: 123}, {Key: "errmsg", Value: "operation failed"}}
	expiry := time.Date(2027, 1, 2, 12, 0, 0, 0, time.UTC)
	value := mtest.CreateSuccessResponse(bson.E{Key: "value", Value: bson.M{"_id": "token", "userId": "owner", "tokenHash": "new-hash", "name": "name"}})
	for _, tc := range []struct {
		name           string
		responses      []bson.D
		expiry         *time.Time
		wantSuccess    bool
		wantUnknown    bool
		wantMutation   bool
		wantFinalAudit bool
	}{
		{name: "no expiry", responses: []bson.D{value, mtest.CreateSuccessResponse(bson.E{Key: "n", Value: 1})}, wantSuccess: true, wantMutation: true, wantFinalAudit: true},
		{name: "dated", responses: []bson.D{value, mtest.CreateSuccessResponse(bson.E{Key: "n", Value: 1})}, expiry: &expiry, wantSuccess: true, wantMutation: true, wantFinalAudit: true},
		{name: "audit finalization fails", responses: []bson.D{value, failure}, wantSuccess: true, wantMutation: true, wantFinalAudit: true},
		{name: "write outcome uncertain", responses: []bson.D{failure}, wantUnknown: true, wantMutation: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			configureRepositoryMockDatabase(t, "blog_test")
			deployment := drivertest.NewMockDeployment()
			var mutation bson.Raw
			finalAudit := false
			opts := options.Client().SetMonitor(&event.CommandMonitor{Started: func(_ context.Context, e *event.CommandStartedEvent) {
				if e.CommandName == "findAndModify" {
					mutation = append(bson.Raw(nil), e.Command...)
				}
				if e.CommandName == "update" {
					finalAudit = true
				}
			}})
			if err := xoptions.SetInternalClientOptions(opts, "deployment", deployment); err != nil {
				t.Fatal(err)
			}
			client, err := mongo.Connect(opts)
			if err != nil {
				t.Fatal(err)
			}
			resetAdminRefreshTokenRepositoryState()
			adminRefreshTokenMongoClient = client
			markOnceDone(&adminRefreshTokenMongoClientOnce)
			personalAccessTokenIndexesOnce = sync.Once{}
			personalAccessTokenIndexesErr = nil
			markOnceDone(&personalAccessTokenIndexesOnce)
			adminAuditLogIndexesOnce = sync.Once{}
			adminAuditLogIndexesErr = nil
			markOnceDone(&adminAuditLogIndexesOnce)
			t.Cleanup(func() {
				resetAdminRefreshTokenRepositoryState()
				personalAccessTokenIndexesOnce = sync.Once{}
				adminAuditLogIndexesOnce = sync.Once{}
				_ = client.Disconnect(context.Background())
			})
			deployment.AddResponses(mtest.CreateSuccessResponse(), mtest.CreateSuccessResponse())
			deployment.AddResponses(tc.responses...)
			token, err := NewAdminPersonalAccessTokenMongoRepository().Rotate(context.Background(), "token", "owner", "old-hash", "new-hash", 7, tc.expiry, domain.AdminAuditLogRecord{Action: "personal_access_token_regenerated", Resource: "personal_access_token"})
			if (err == nil) != tc.wantSuccess || errors.Is(err, ErrPersonalAccessTokenRotationOutcomeUnknown) != tc.wantUnknown || (len(mutation) != 0) != tc.wantMutation || finalAudit != tc.wantFinalAudit {
				t.Fatalf("token=%#v err=%v mutation=%v finalAudit=%v", token, err, len(mutation) != 0, finalAudit)
			}
			var parsed struct {
				Query  bson.M `bson:"query"`
				Update bson.M `bson:"update"`
			}
			if err := bson.Unmarshal(mutation, &parsed); err != nil {
				t.Fatal(err)
			}
			if parsed.Query["_id"] != "token" || parsed.Query["userId"] != "owner" || parsed.Query["tokenHash"] != "old-hash" {
				t.Fatalf("CAS filter: %#v", parsed.Query)
			}
			if _, ok := parsed.Query["revokedAt"]; !ok || parsed.Query["revokedAt"] != nil {
				t.Fatalf("revocation filter: %#v", parsed.Query)
			}
			set, okSet := parsed.Update["$set"].(bson.D)
			unset, okUnset := parsed.Update["$unset"].(bson.D)
			if !okSet || !okUnset {
				t.Fatalf("update: %#v", parsed.Update)
			}
			setMap, unsetMap := bson.M{}, bson.M{}
			for _, field := range set {
				setMap[field.Key] = field.Value
			}
			for _, field := range unset {
				unsetMap[field.Key] = field.Value
			}
			if setMap["tokenHash"] != "new-hash" || setMap["passwordVersion"] != int64(7) || unsetMap["lastUsedAt"] != "" {
				t.Fatalf("rotation fields: %#v", parsed.Update)
			}
			if tc.expiry == nil {
				if unsetMap["expiresAt"] != "" || len(setMap) != 2 || len(unsetMap) != 2 {
					t.Fatalf("no-expiry update: %#v", parsed.Update)
				}
			} else if len(setMap) != 3 || len(unsetMap) != 1 || setMap["expiresAt"] == nil {
				t.Fatalf("dated update: %#v", parsed.Update)
			}
		})
	}
}
