package repository

import (
	"context"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"

	"suaybsimsek.com/blog-api/internal/domain"
)

// CreateAdminContentDraft uses the existing unique locale/slug index to reject duplicates.
func CreateAdminContentDraft(ctx context.Context, post domain.AdminContentPostRecord, now time.Time) error {
	collection, err := getPostContentCollection()
	if err != nil {
		return err
	}
	_, err = collection.InsertOne(ctx, bson.M{
		"locale": post.Locale, "id": post.ID, "title": post.Title, "summary": post.Summary,
		"content": post.Content, "contentMode": "admin", "source": "blog", "status": domain.AdminContentPostStatusDraft,
		"topicIds": bson.A{}, "topics": bson.A{}, "updatedAt": now, "contentUpdatedAt": now, "mcpCreated": true,
	})
	return err
}
