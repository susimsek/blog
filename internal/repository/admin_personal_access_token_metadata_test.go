package repository

import (
	"context"
	"sync"
	"testing"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/event"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
	"go.mongodb.org/mongo-driver/v2/x/mongo/driver/drivertest"
	"go.mongodb.org/mongo-driver/v2/x/mongo/driver/xoptions"

	"suaybsimsek.com/blog-api/internal/domain"
	"suaybsimsek.com/blog-api/internal/repository/testutil/mtest"
)

func TestPersonalAccessTokenMetadataMongoUpdate(t *testing.T) {
	for _, clear := range []bool{false, true} {
		t.Run(map[bool]string{false: "set description", true: "clear description"}[clear], func(t *testing.T) {
			configureRepositoryMockDatabase(t, "blog_test")
			deployment := drivertest.NewMockDeployment()
			var command bson.Raw
			opts := options.Client().SetMonitor(&event.CommandMonitor{Started: func(_ context.Context, e *event.CommandStartedEvent) {
				if e.CommandName == "findAndModify" {
					command = append(bson.Raw(nil), e.Command...)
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
			deployment.AddResponses(mtest.CreateSuccessResponse(), mtest.CreateSuccessResponse(),
				mtest.CreateSuccessResponse(bson.E{Key: "value", Value: bson.M{"_id": "token", "userId": "owner", "name": "new", "tokenHash": "hash", "scopes": bson.A{"content:read"}}}),
				mtest.CreateSuccessResponse(bson.E{Key: "n", Value: 1}))
			var description *string
			if !clear {
				value := "description"
				description = &value
			}
			token, err := NewAdminPersonalAccessTokenMongoRepository().UpdateMetadata(context.Background(), "token", "owner", "new", description, domain.AdminAuditLogRecord{Action: "personal_access_token_updated", Resource: "personal_access_token"})
			if err != nil || token == nil || token.TokenHash != "hash" || len(token.Scopes) != 1 {
				t.Fatalf("token=%#v err=%v", token, err)
			}
			var parsed struct {
				Query  bson.M `bson:"query"`
				Update bson.M `bson:"update"`
			}
			if err := bson.Unmarshal(command, &parsed); err != nil {
				t.Fatal(err)
			}
			if parsed.Query["_id"] != "token" || parsed.Query["userId"] != "owner" {
				t.Fatalf("ownership filter: %#v", parsed.Query)
			}
			setDoc, ok := parsed.Update["$set"].(bson.D)
			set := bson.M{}
			for _, field := range setDoc {
				set[field.Key] = field.Value
			}
			if !ok || set["name"] != "new" || len(parsed.Update) != map[bool]int{false: 1, true: 2}[clear] {
				t.Fatalf("update: %#v", parsed.Update)
			}
			if clear {
				unset, ok := parsed.Update["$unset"].(bson.D)
				if !ok || len(unset) != 1 || unset[0].Key != "description" || unset[0].Value != "" || len(set) != 1 {
					t.Fatalf("clear update: %#v", parsed.Update)
				}
			} else if len(set) != 2 || set["description"] != "description" {
				t.Fatalf("set update: %#v", parsed.Update)
			}
		})
	}
}
