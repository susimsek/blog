package repository

import (
	"context"
	"errors"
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

func TestPersonalAccessTokenStandaloneAuditFailures(t *testing.T) {
	mt := mtest.New(t, mtest.NewOptions())
	mongoError := bson.D{{Key: "ok", Value: 0}, {Key: "errmsg", Value: "audit unavailable"}, {Key: "code", Value: 123}}
	audit := domain.AdminAuditLogRecord{ActorID: "owner", Action: "personal_access_token_deleted", Resource: "personal_access_token"}
	mt.RunOpts("audit intent failure prevents mutation", mtest.NewOptions(), func(mt *mtest.T) {
		mt.AddMockResponses(mongoError)
		called := false
		changed, err := mutatePersonalAccessTokenStandalone(context.Background(), mt.Client.Database("test").Collection("audit"), audit, func(context.Context) (bool, error) {
			called = true
			return true, nil
		})
		if err == nil || changed || called {
			t.Fatal("mutation ran without a durable audit intent")
		}
	})
	mt.RunOpts("outcome failure does not report a successful mutation as failed", mtest.NewOptions(), func(mt *mtest.T) {
		mt.AddMockResponses(mtest.CreateSuccessResponse(), mongoError)
		changed, err := mutatePersonalAccessTokenStandalone(context.Background(), mt.Client.Database("test").Collection("audit"), audit, func(context.Context) (bool, error) {
			return true, nil
		})
		if err != nil || !changed {
			t.Fatalf("changed = %v, err = %v", changed, err)
		}
	})
	mt.RunOpts("uncertain mutation returns error", mtest.NewOptions(), func(mt *mtest.T) {
		mt.AddMockResponses(mtest.CreateSuccessResponse())
		mutationErr := errors.New("mutation outcome unknown")
		changed, err := mutatePersonalAccessTokenStandalone(context.Background(), mt.Client.Database("test").Collection("audit"), audit, func(context.Context) (bool, error) {
			return false, mutationErr
		})
		if changed || !errors.Is(err, mutationErr) {
			t.Fatalf("changed = %v, err = %v", changed, err)
		}
	})
}

func TestPersonalAccessTokenStandaloneSlotRetriesUseOneAudit(t *testing.T) {
	deployment := drivertest.NewMockDeployment()
	var commands []bson.Raw
	opts := options.Client().SetMonitor(&event.CommandMonitor{Started: func(_ context.Context, e *event.CommandStartedEvent) {
		commands = append(commands, append(bson.Raw(nil), e.Command...))
	}})
	if err := xoptions.SetInternalClientOptions(opts, "deployment", deployment); err != nil {
		t.Fatal(err)
	}
	client, err := mongo.Connect(opts)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = client.Disconnect(context.Background()) })
	deployment.AddResponses(mtest.CreateSuccessResponse(), mtest.CreateSuccessResponse(bson.E{Key: "n", Value: 1}, bson.E{Key: "nModified", Value: 1}))
	attempts := 0
	audit := domain.AdminAuditLogRecord{ID: "audit-case", ActorID: "owner", Action: "personal_access_token_created", Resource: "personal_access_token", Code: "Token-MixedCase", AfterValue: "Token-MixedCase"}
	changed, err := mutatePersonalAccessTokenStandalone(context.Background(), client.Database("test").Collection("audit"), audit, func(ctx context.Context) (bool, error) {
		return retryPersonalAccessTokenSlots(ctx, func(context.Context) (bool, error) {
			attempts++
			if attempts < 4 {
				return false, errPersonalAccessTokenSlotTaken
			}
			return true, nil
		})
	})
	if err != nil || !changed || attempts != 4 || len(commands) != 2 {
		t.Fatalf("changed=%v err=%v attempts=%d audit commands=%d", changed, err, attempts, len(commands))
	}
	var insert struct {
		Documents []struct {
			ID         string `bson:"id"`
			Status     string `bson:"status"`
			Code       string `bson:"code"`
			AfterValue string `bson:"afterValue"`
		} `bson:"documents"`
	}
	var update struct {
		Updates []struct {
			Query struct {
				ID string `bson:"id"`
			} `bson:"q"`
			Update struct {
				Set struct {
					Status string `bson:"status"`
				} `bson:"$set"`
			} `bson:"u"`
		} `bson:"updates"`
	}
	if err := bson.Unmarshal(commands[0], &insert); err != nil {
		t.Fatal(err)
	}
	if err := bson.Unmarshal(commands[1], &update); err != nil {
		t.Fatal(err)
	}
	if len(insert.Documents) != 1 || insert.Documents[0].ID != "audit-case" || insert.Documents[0].Status != "pending" || insert.Documents[0].Code != "TOKEN-MIXEDCASE" || insert.Documents[0].AfterValue != "Token-MixedCase" || len(update.Updates) != 1 || update.Updates[0].Query.ID != "audit-case" || update.Updates[0].Update.Set.Status != "success" {
		t.Fatalf("incorrect audit mapping: %#v %#v", insert, update)
	}
}

func TestPersonalAccessTokenSlotConflictClassification(t *testing.T) {
	for _, tc := range []struct {
		name    string
		pattern bson.M
		message string
		want    bool
	}{
		{name: "slot", pattern: bson.M{"userId": 1, "slot": 1}, want: true},
		{name: "id", pattern: bson.M{"_id": 1}, want: false},
		{name: "old slot error", message: "E11000 duplicate key error index: uniq_user_pat_slot dup key", want: true},
		{name: "old id error", message: "E11000 duplicate key error index: _id_ dup key", want: false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var raw bson.Raw
			if tc.pattern != nil {
				raw, _ = bson.Marshal(bson.M{"keyPattern": tc.pattern})
			}
			err := mongo.WriteException{WriteErrors: mongo.WriteErrors{{Code: 11000, Message: tc.message, Raw: raw}}}
			if got := isPersonalAccessTokenSlotConflict(err); got != tc.want {
				t.Fatalf("got %v, want %v", got, tc.want)
			}
		})
	}
}

func TestPersonalAccessTokenTopologyDiscovery(t *testing.T) {
	mt := mtest.New(t, mtest.NewOptions())
	for _, tc := range []struct {
		name      string
		responses []bson.D
		want      bool
		wantErr   bool
	}{
		{name: "standalone", responses: []bson.D{mtest.CreateSuccessResponse()}},
		{name: "replica set", responses: []bson.D{mtest.CreateSuccessResponse(bson.E{Key: "setName", Value: "rs0"})}, want: true},
		{name: "router", responses: []bson.D{mtest.CreateSuccessResponse(bson.E{Key: "msg", Value: "isdbgrid"})}, want: true},
		{name: "legacy command", responses: []bson.D{{{Key: "ok", Value: 0}, {Key: "code", Value: 59}, {Key: "errmsg", Value: "unknown command"}}, mtest.CreateSuccessResponse(bson.E{Key: "setName", Value: "rs0"})}, want: true},
		{name: "authorization error", responses: []bson.D{{{Key: "ok", Value: 0}, {Key: "code", Value: 13}, {Key: "errmsg", Value: "unauthorized"}}}, wantErr: true},
	} {
		mt.RunOpts(tc.name, mtest.NewOptions(), func(mt *mtest.T) {
			mt.AddMockResponses(tc.responses...)
			got, err := personalAccessTokenTransactionsSupported(context.Background(), mt.Client.Database("test"))
			if got != tc.want || (err != nil) != tc.wantErr {
				t.Fatalf("got=%v err=%v", got, err)
			}
		})
	}
}
