package repository

import (
	"context"
	"errors"
	"sync"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"

	appconfig "suaybsimsek.com/blog-api/internal/config"
	"suaybsimsek.com/blog-api/internal/domain"
)

type AdminPersonalAccessTokenRepository interface {
	Create(context.Context, domain.AdminPersonalAccessToken) error
	FindByID(context.Context, string) (*domain.AdminPersonalAccessToken, error)
	ListByUser(context.Context, string) ([]domain.AdminPersonalAccessToken, error)
	Revoke(context.Context, string, string, time.Time) (bool, error)
	Touch(context.Context, string, time.Time) error
}

type adminPersonalAccessTokenMongoRepository struct{}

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
		_, personalAccessTokenIndexesErr = collection.Indexes().CreateOne(ctx, mongo.IndexModel{
			Keys: bson.D{{Key: "userId", Value: 1}, {Key: "createdAt", Value: -1}},
		})
	})
	return collection, personalAccessTokenIndexesErr
}

func (*adminPersonalAccessTokenMongoRepository) Create(ctx context.Context, token domain.AdminPersonalAccessToken) error {
	collection, err := personalAccessTokensCollection()
	if err != nil {
		return err
	}
	_, err = collection.InsertOne(ctx, token)
	return err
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

func (*adminPersonalAccessTokenMongoRepository) ListByUser(ctx context.Context, userID string) ([]domain.AdminPersonalAccessToken, error) {
	collection, err := personalAccessTokensCollection()
	if err != nil {
		return nil, err
	}
	cursor, err := collection.Find(ctx, bson.M{"userId": userID}, options.Find().SetSort(bson.D{{Key: "createdAt", Value: -1}}).SetLimit(100))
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

func (*adminPersonalAccessTokenMongoRepository) Revoke(ctx context.Context, id, userID string, now time.Time) (bool, error) {
	collection, err := personalAccessTokensCollection()
	if err != nil {
		return false, err
	}
	result, err := collection.UpdateOne(ctx, bson.M{"_id": id, "userId": userID, "revokedAt": nil}, bson.M{"$set": bson.M{"revokedAt": now}})
	if err != nil {
		return false, err
	}
	return result.ModifiedCount == 1, nil
}

func (*adminPersonalAccessTokenMongoRepository) Touch(ctx context.Context, id string, now time.Time) error {
	collection, err := personalAccessTokensCollection()
	if err != nil {
		return err
	}
	_, err = collection.UpdateOne(ctx, bson.M{"_id": id}, bson.M{"$set": bson.M{"lastUsedAt": now}})
	return err
}
