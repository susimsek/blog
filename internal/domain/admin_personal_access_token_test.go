package domain

import (
	"testing"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
)

func TestPersonalAccessTokenExpiryBSONCompatibility(t *testing.T) {
	expiry := time.Date(2027, 1, 2, 12, 30, 0, 123000000, time.UTC)
	for _, test := range []struct {
		name string
		doc  bson.M
		want *time.Time
	}{
		{name: "legacy dated", doc: bson.M{"expiresAt": expiry}, want: &expiry},
		{name: "missing", doc: bson.M{}, want: nil},
		{name: "null", doc: bson.M{"expiresAt": nil}, want: nil},
	} {
		t.Run(test.name, func(t *testing.T) {
			data, err := bson.Marshal(test.doc)
			if err != nil {
				t.Fatal(err)
			}
			var token AdminPersonalAccessToken
			if err := bson.Unmarshal(data, &token); err != nil {
				t.Fatal(err)
			}
			if (token.ExpiresAt == nil) != (test.want == nil) || (test.want != nil && !token.ExpiresAt.Equal(*test.want)) {
				t.Fatalf("expiry = %v", token.ExpiresAt)
			}
		})
	}
	data, err := bson.Marshal(AdminPersonalAccessToken{})
	if err != nil {
		t.Fatal(err)
	}
	var doc bson.M
	if err := bson.Unmarshal(data, &doc); err != nil {
		t.Fatal(err)
	}
	if _, exists := doc["expiresAt"]; exists {
		t.Fatal("unlimited token stored an expiry")
	}
}
