package main

import (
	"reflect"
	"testing"

	"go.mongodb.org/mongo-driver/v2/bson"
)

func TestStalePostFilterPreservesMCPPosts(t *testing.T) {
	want := bson.M{"locale": "en", "mcpCreated": bson.M{"$ne": true}, "id": bson.M{"$nin": []string{"kept"}}}
	if got := stalePostFilter("en", []string{"kept"}); !reflect.DeepEqual(got, want) {
		t.Fatalf("got %#v, want %#v", got, want)
	}
	want = bson.M{"locale": "tr", "mcpCreated": bson.M{"$ne": true}}
	if got := stalePostFilter("tr", nil); !reflect.DeepEqual(got, want) {
		t.Fatalf("got %#v, want %#v", got, want)
	}
}
