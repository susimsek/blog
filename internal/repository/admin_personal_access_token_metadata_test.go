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
			write := !clear
			scopeValues := bson.A{"content:read"}
			if write {
				scopeValues = append(scopeValues, "content:write")
			}
			deployment.AddResponses(mtest.CreateSuccessResponse(), mtest.CreateSuccessResponse(),
				mtest.CreateSuccessResponse(bson.E{Key: "value", Value: bson.M{"_id": "token", "userId": "owner", "name": "new", "tokenHash": "hash", "scopes": scopeValues}}),
				mtest.CreateSuccessResponse(bson.E{Key: "n", Value: 1}))
			var description *string
			if !clear {
				value := "description"
				description = &value
			}
			scopes := []string{"content:read"}
			if write {
				scopes = append(scopes, "content:write")
			}
			token, err := NewAdminPersonalAccessTokenMongoRepository().UpdateMetadata(context.Background(), "token", "owner", "new", description, scopes, domain.AdminAuditLogRecord{Action: "personal_access_token_updated", Resource: "personal_access_token"})
			if err != nil || token == nil || token.TokenHash != "hash" || len(token.Scopes) != len(scopes) {
				t.Fatalf("token=%#v err=%v", token, err)
			}
			var parsed struct {
				Query  bson.M `bson:"query"`
				Update bson.M `bson:"update"`
			}
			if err := bson.Unmarshal(command, &parsed); err != nil {
				t.Fatal(err)
			}
			if parsed.Query["_id"] != "token" || parsed.Query["userId"] != "owner" || parsed.Query["revokedAt"] != nil {
				t.Fatalf("ownership filter: %#v", parsed.Query)
			}
			setDoc, ok := parsed.Update["$set"].(bson.D)
			set := bson.M{}
			for _, field := range setDoc {
				set[field.Key] = field.Value
			}
			if !ok || set["name"] != "new" || set["scopes"] == nil || len(parsed.Update) != map[bool]int{false: 1, true: 2}[clear] {
				t.Fatalf("update: %#v", parsed.Update)
			}
			if clear {
				unset, ok := parsed.Update["$unset"].(bson.D)
				if !ok || len(unset) != 1 || unset[0].Key != "description" || unset[0].Value != "" || len(set) != 2 {
					t.Fatalf("clear update: %#v", parsed.Update)
				}
			} else if len(set) != 3 || set["description"] != "description" {
				t.Fatalf("set update: %#v", parsed.Update)
			}
		})
	}
}

func TestPersonalAccessTokenListExcludesRevokedRecords(t *testing.T) {
	configureRepositoryMockDatabase(t, "blog_test")
	var command bson.Raw
	opts := options.Client().SetMonitor(&event.CommandMonitor{Started: func(_ context.Context, e *event.CommandStartedEvent) {
		if e.CommandName == "find" {
			command = append(bson.Raw(nil), e.Command...)
		}
	}})
	deployment := drivertest.NewMockDeployment()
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
	t.Cleanup(func() {
		resetAdminRefreshTokenRepositoryState()
		personalAccessTokenIndexesOnce = sync.Once{}
		_ = client.Disconnect(context.Background())
	})
	deployment.AddResponses(mtest.CreateCursorResponse(0, "blog_test.admin_personal_access_tokens", mtest.FirstBatch))

	tokens, err := NewAdminPersonalAccessTokenMongoRepository().ListByUser(context.Background(), "owner")
	if err != nil || len(tokens) != 0 {
		t.Fatalf("tokens=%#v err=%v", tokens, err)
	}
	var parsed struct {
		Filter bson.M `bson:"filter"`
	}
	if err := bson.Unmarshal(command, &parsed); err != nil {
		t.Fatal(err)
	}
	if parsed.Filter["userId"] != "owner" || parsed.Filter["revokedAt"] != nil {
		t.Fatalf("list filter includes revoked tokens: %#v", parsed.Filter)
	}
}
