package repository

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"

	appconfig "suaybsimsek.com/blog-api/internal/config"
	"suaybsimsek.com/blog-api/internal/domain"
)

type AdminPersonalAccessTokenRepository interface {
	Create(context.Context, domain.AdminPersonalAccessToken, domain.AdminAuditLogRecord) error
	FindByID(context.Context, string) (*domain.AdminPersonalAccessToken, error)
	ListByUser(context.Context, string) ([]domain.AdminPersonalAccessToken, error)
	UpdateMetadata(context.Context, string, string, string, *string, []string, domain.AdminAuditLogRecord) (*domain.AdminPersonalAccessToken, error)
	Rotate(context.Context, string, string, string, string, int64, *time.Time, domain.AdminAuditLogRecord) (*domain.AdminPersonalAccessToken, error)
	Revoke(context.Context, string, string, domain.AdminAuditLogRecord) (bool, error)
	DeleteWithAudit(context.Context, string, string, domain.AdminAuditLogRecord) (bool, error)
	Touch(context.Context, string, string, time.Time) error
}

func (*adminPersonalAccessTokenMongoRepository) UpdateMetadata(ctx context.Context, id, userID, name string, description *string, scopes []string, audit domain.AdminAuditLogRecord) (*domain.AdminPersonalAccessToken, error) {
	collection, err := personalAccessTokensCollection()
	if err != nil {
		return nil, err
	}
	update := bson.M{"$set": bson.M{"name": name, "scopes": scopes}}
	if description == nil {
		update["$unset"] = bson.M{"description": ""}
	} else {
		update["$set"].(bson.M)["description"] = *description
	}
	var token domain.AdminPersonalAccessToken
	changed, err := mutatePersonalAccessToken(ctx, collection, audit, func(tx context.Context) (bool, error) {
		err := collection.FindOneAndUpdate(tx, bson.M{"_id": id, "userId": userID, "revokedAt": nil}, update, options.FindOneAndUpdate().SetReturnDocument(options.After)).Decode(&token)
		if errors.Is(err, mongo.ErrNoDocuments) {
			return false, nil
		}
		return err == nil, err
	})
	if err != nil || !changed {
		return nil, err
	}
	return &token, nil
}

type adminPersonalAccessTokenMongoRepository struct{}

const MaxPersonalAccessTokens = 50

var ErrPersonalAccessTokenLimit = errors.New("personal access token limit reached (50 records)")

var ErrPersonalAccessTokenRotationOutcomeUnknown = errors.New("token regeneration outcome is unknown; the previous token may no longer work")

var errPersonalAccessTokenSlotTaken = errors.New("personal access token slot occupied")

var (
	personalAccessTokenIndexesOnce sync.Once
	personalAccessTokenIndexesErr  error
)

func NewAdminPersonalAccessTokenMongoRepository() AdminPersonalAccessTokenRepository {
	return &adminPersonalAccessTokenMongoRepository{}
}

func personalAccessTokensCollection() (*mongo.Collection, error) {
	config, err := appconfig.ResolveDatabaseConfig()
	if err != nil {
		return nil, err
	}
	client, err := getAdminRefreshTokenMongoClient()
	if err != nil {
		return nil, err
	}
	collection := client.Database(config.Name).Collection("admin_personal_access_tokens")
	personalAccessTokenIndexesOnce.Do(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_, personalAccessTokenIndexesErr = collection.Indexes().CreateMany(ctx, []mongo.IndexModel{
			{Keys: bson.D{{Key: "userId", Value: 1}, {Key: "createdAt", Value: -1}}},
			{Keys: bson.D{{Key: "userId", Value: 1}, {Key: "slot", Value: 1}}, Options: options.Index().SetName("uniq_user_pat_slot").SetUnique(true).SetPartialFilterExpression(bson.M{"slot": bson.M{"$exists": true}})},
		})
	})
	return collection, personalAccessTokenIndexesErr
}

func (*adminPersonalAccessTokenMongoRepository) Create(ctx context.Context, token domain.AdminPersonalAccessToken, audit domain.AdminAuditLogRecord) error {
	collection, err := personalAccessTokensCollection()
	if err != nil {
		return err
	}
	// Reclaim slots left by tokens revoked before slots were released on revocation.
	_, err = collection.UpdateMany(ctx, bson.M{"userId": token.UserID, "revokedAt": bson.M{"$ne": nil}, "slot": bson.M{"$exists": true}}, bson.M{"$unset": bson.M{"slot": ""}})
	if err != nil {
		return err
	}
	// Legacy records have no slot. Their count can only fall when all writers use slots.
	legacy, err := collection.CountDocuments(ctx, bson.M{"userId": token.UserID, "revokedAt": nil, "slot": bson.M{"$exists": false}})
	if err != nil {
		return err
	}
	if legacy >= MaxPersonalAccessTokens {
		return ErrPersonalAccessTokenLimit
	}
	slot := 0
	_, err = mutatePersonalAccessToken(ctx, collection, audit, func(tx context.Context) (bool, error) {
		if slot >= MaxPersonalAccessTokens-int(legacy) {
			return false, ErrPersonalAccessTokenLimit
		}
		token.Slot = &slot
		if _, err := collection.InsertOne(tx, token); err != nil {
			if isPersonalAccessTokenSlotConflict(err) {
				slot++
				return false, errPersonalAccessTokenSlotTaken
			}
			return false, err
		}
		return true, nil
	})
	return err
}

func isPersonalAccessTokenSlotConflict(err error) bool {
	var writeErr mongo.WriteException
	if !errors.As(err, &writeErr) || writeErr.WriteConcernError != nil {
		return false
	}
	for _, item := range writeErr.WriteErrors {
		if item.Code != 11000 {
			continue
		}
		var details struct {
			KeyPattern bson.M `bson:"keyPattern"`
		}
		if len(item.Raw) > 0 && bson.Unmarshal(item.Raw, &details) == nil && len(details.KeyPattern) == 2 {
			_, hasUserID := details.KeyPattern["userId"]
			_, hasSlot := details.KeyPattern["slot"]
			return hasUserID && hasSlot
		}
		return strings.Contains(item.Message, "index: uniq_user_pat_slot ")
	}
	return false
}

func (*adminPersonalAccessTokenMongoRepository) FindByID(ctx context.Context, id string) (*domain.AdminPersonalAccessToken, error) {
	collection, err := personalAccessTokensCollection()
	if err != nil {
		return nil, err
	}
	var token domain.AdminPersonalAccessToken
	err = collection.FindOne(ctx, bson.M{"_id": id}).Decode(&token)
	if errors.Is(err, mongo.ErrNoDocuments) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &token, nil
}

func (*adminPersonalAccessTokenMongoRepository) Rotate(ctx context.Context, id, userID, previousHash, replacementHash string, passwordVersion int64, expiry *time.Time, audit domain.AdminAuditLogRecord) (*domain.AdminPersonalAccessToken, error) {
	collection, err := personalAccessTokensCollection()
	if err != nil {
		return nil, err
	}
	set := bson.M{"tokenHash": replacementHash, "passwordVersion": passwordVersion}
	unset := bson.M{"lastUsedAt": ""}
	if expiry == nil {
		unset["expiresAt"] = ""
	} else {
		set["expiresAt"] = *expiry
	}
	update := bson.M{"$set": set, "$unset": unset}
	var token domain.AdminPersonalAccessToken
	changed, err := mutatePersonalAccessTokenWithStandaloneUncertainty(ctx, collection, audit, true, func(tx context.Context) (bool, error) {
		filter := bson.M{"_id": id, "userId": userID, "tokenHash": previousHash, "revokedAt": nil}
		err := collection.FindOneAndUpdate(tx, filter, update, options.FindOneAndUpdate().SetReturnDocument(options.After)).Decode(&token)
		if errors.Is(err, mongo.ErrNoDocuments) {
			return false, nil
		}
		return err == nil, err
	})
	if err != nil || !changed {
		return nil, err
	}
	return &token, nil
}

func (*adminPersonalAccessTokenMongoRepository) ListByUser(ctx context.Context, userID string) ([]domain.AdminPersonalAccessToken, error) {
	collection, err := personalAccessTokensCollection()
	if err != nil {
		return nil, err
	}
	cursor, err := collection.Find(ctx, bson.M{"userId": userID, "revokedAt": nil}, options.Find().SetSort(bson.D{{Key: "createdAt", Value: -1}, {Key: "_id", Value: 1}}))
	if err != nil {
		return nil, err
	}
	defer func() { _ = cursor.Close(ctx) }()
	tokens := []domain.AdminPersonalAccessToken{}
	if err := cursor.All(ctx, &tokens); err != nil {
		return nil, err
	}
	return tokens, nil
}

func (*adminPersonalAccessTokenMongoRepository) DeleteWithAudit(ctx context.Context, id, userID string, audit domain.AdminAuditLogRecord) (bool, error) {
	collection, err := personalAccessTokensCollection()
	if err != nil {
		return false, err
	}
	return mutatePersonalAccessToken(ctx, collection, audit, func(tx context.Context) (bool, error) {
		deleted, err := collection.DeleteOne(tx, bson.M{"_id": id, "userId": userID})
		if err != nil || deleted.DeletedCount == 0 {
			return false, err
		}
		return true, nil
	})
}

func (*adminPersonalAccessTokenMongoRepository) Revoke(ctx context.Context, id, userID string, audit domain.AdminAuditLogRecord) (bool, error) {
	collection, err := personalAccessTokensCollection()
	if err != nil {
		return false, err
	}
	return mutatePersonalAccessToken(ctx, collection, audit, func(tx context.Context) (bool, error) {
		deleted, err := collection.DeleteOne(tx, bson.M{"_id": id, "userId": userID, "revokedAt": nil})
		if err != nil || deleted.DeletedCount == 0 {
			return false, err
		}
		return true, nil
	})
}

func personalAccessTokenTransactionsSupported(ctx context.Context, db *mongo.Database) (bool, error) {
	var hello struct {
		SetName   string         `bson:"setName"`
		Message   string         `bson:"msg"`
		ServiceID *bson.ObjectID `bson:"serviceId"`
	}
	err := db.RunCommand(ctx, bson.D{{Key: "hello", Value: 1}}).Decode(&hello)
	var commandErr mongo.CommandError
	if errors.As(err, &commandErr) && commandErr.HasErrorCode(59) {
		err = db.RunCommand(ctx, bson.D{{Key: "isMaster", Value: 1}}).Decode(&hello)
	}
	if err != nil {
		return false, err
	}
	return hello.SetName != "" || hello.Message == "isdbgrid" || hello.ServiceID != nil, nil
}

func mutatePersonalAccessToken(ctx context.Context, collection *mongo.Collection, audit domain.AdminAuditLogRecord, mutate func(context.Context) (bool, error)) (bool, error) {
	return mutatePersonalAccessTokenWithStandaloneUncertainty(ctx, collection, audit, false, mutate)
}

func mutatePersonalAccessTokenWithStandaloneUncertainty(ctx context.Context, collection *mongo.Collection, audit domain.AdminAuditLogRecord, reportUncertain bool, mutate func(context.Context) (bool, error)) (bool, error) {
	auditCollection := collection.Database().Collection(adminAuditLogCollectionName)
	if err := ensureAdminAuditLogIndexes(auditCollection); err != nil {
		return false, err
	}
	transactions, err := personalAccessTokenTransactionsSupported(ctx, collection.Database())
	if err != nil {
		return false, err
	}
	if !transactions {
		return mutatePersonalAccessTokenStandalone(ctx, auditCollection, audit, func(ctx context.Context) (bool, error) {
			changed, err := retryPersonalAccessTokenSlots(ctx, mutate)
			if reportUncertain && err != nil {
				return false, fmt.Errorf("%w: %w", ErrPersonalAccessTokenRotationOutcomeUnknown, err)
			}
			return changed, err
		})
	}
	session, err := collection.Database().Client().StartSession()
	if err != nil {
		return false, err
	}
	defer session.EndSession(ctx)
	return retryPersonalAccessTokenSlots(ctx, func(ctx context.Context) (bool, error) {
		result, err := session.WithTransaction(ctx, func(tx context.Context) (any, error) {
			changed, err := mutate(tx)
			if err != nil || !changed {
				return false, err
			}
			if err := createAdminAuditLog(tx, auditCollection, audit); err != nil {
				return false, err
			}
			return true, nil
		})
		if err != nil {
			var labeled interface{ HasErrorLabel(string) bool }
			if reportUncertain && errors.As(err, &labeled) && labeled.HasErrorLabel("UnknownTransactionCommitResult") {
				return false, fmt.Errorf("%w: %w", ErrPersonalAccessTokenRotationOutcomeUnknown, err)
			}
			return false, err
		}
		return result.(bool), nil
	})
}

func retryPersonalAccessTokenSlots(ctx context.Context, mutate func(context.Context) (bool, error)) (bool, error) {
	for {
		if err := ctx.Err(); err != nil {
			return false, err
		}
		changed, err := mutate(ctx)
		if !errors.Is(err, errPersonalAccessTokenSlotTaken) {
			return changed, err
		}
	}
}

// A standalone MongoDB cannot atomically update two collections. A pending audit
// entry survives a crash or failure to record the final outcome.
func mutatePersonalAccessTokenStandalone(ctx context.Context, auditCollection *mongo.Collection, audit domain.AdminAuditLogRecord, mutate func(context.Context) (bool, error)) (bool, error) {
	audit.ID = strings.TrimSpace(audit.ID)
	if audit.ID == "" {
		audit.ID = bson.NewObjectID().Hex()
	}
	audit.Status = "pending"
	if err := createAdminAuditLog(ctx, auditCollection, audit); err != nil {
		return false, err
	}
	changed, err := mutate(ctx)
	if err != nil && !mongo.IsDuplicateKeyError(err) && !errors.Is(err, ErrPersonalAccessTokenLimit) {
		return false, err
	}
	status := "not_found"
	if errors.Is(err, ErrPersonalAccessTokenLimit) {
		status = "limit_reached"
	} else if err != nil {
		status = "failure"
	} else if changed {
		status = "success"
	}
	auditCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	result, auditErr := auditCollection.UpdateOne(auditCtx, bson.M{"id": audit.ID}, bson.M{"$set": bson.M{"status": status}})
	if auditErr != nil || result.MatchedCount != 1 {
		log.Printf("personal access token audit outcome remains pending: %s", audit.ID)
	}
	return changed, err
}

func (*adminPersonalAccessTokenMongoRepository) Touch(ctx context.Context, id, tokenHash string, now time.Time) error {
	collection, err := personalAccessTokensCollection()
	if err != nil {
		return err
	}
	_, err = collection.UpdateOne(ctx, bson.M{"_id": id, "tokenHash": tokenHash, "revokedAt": nil}, bson.M{"$set": bson.M{"lastUsedAt": now}})
	return err
}
