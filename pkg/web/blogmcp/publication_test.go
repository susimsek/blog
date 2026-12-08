package blogmcp

import (
	"encoding/json"
	"strings"
	"testing"
	"testing/fstest"

	"go.yaml.in/yaml/v3"

	"suaybsimsek.com/blog-api/internal/domain"
)

func publicationFixture() (fstest.MapFS, domain.AdminContentPostRecord, domain.AdminContentPostRecord) {
	snapshot := fstest.MapFS{}
	for _, locale := range []string{"en", "tr"} {
		snapshot["public/data/posts."+locale+".json"] = &fstest.MapFile{Data: []byte(`[{"id":"existing"}]`)}
		snapshot["public/data/categories."+locale+".json"] = &fstest.MapFile{Data: []byte(`[{"id":"programming","name":"Programming","color":"blue","icon":"code"}]`)}
		snapshot["public/data/topics."+locale+".json"] = &fstest.MapFile{Data: []byte(`[{"id":"go","name":"Go","color":"brown"}]`)}
	}
	en := domain.AdminContentPostRecord{Locale: "en", ID: "new-post", Title: "A title: example", Summary: "Summary", Content: "Body\n", PublishedDate: "2026-01-01", UpdatedDate: "2026-01-02", Thumbnail: "/images/new-post-thumbnail.webp", CategoryID: "programming", TopicIDs: []string{"go"}}
	tr := en
	tr.Locale, tr.Title = "tr", "Turkish title"
	return snapshot, en, tr
}

func TestPreparePublication(t *testing.T) {
	snapshot, en, tr := publicationFixture()
	plan, err := PreparePublication(snapshot, en, tr)
	if err != nil {
		t.Fatal(err)
	}
	if len(plan.Locales) != 2 || len(plan.SourceHashes) != 6 {
		t.Fatalf("unexpected plan: %+v", plan)
	}
	for _, locale := range plan.Locales {
		parts := strings.SplitN(locale.Markdown, "---\n", 3)
		if len(parts) != 3 {
			t.Fatalf("bad frontmatter: %s", locale.Markdown)
		}
		var metadata publicationMetadata
		if err := yaml.Unmarshal([]byte(parts[1]), &metadata); err != nil {
			t.Fatal(err)
		}
		var entry struct {
			ID string `json:"id"`
			publicationMetadata
			Source string `json:"source"`
		}
		if err := json.Unmarshal(locale.IndexEntry, &entry); err != nil {
			t.Fatal(err)
		}
		if entry.ID != en.ID || entry.Source != "blog" || entry.Title != metadata.Title || entry.Category != metadata.Category || entry.Topics[0] != metadata.Topics[0] || !strings.Contains(parts[2], "Body") {
			t.Fatalf("metadata mismatch: %+v %+v", entry, metadata)
		}
		if strings.Contains(string(locale.IndexEntry), "searchText") || strings.Contains(string(locale.IndexEntry), "readingTimeMin") {
			t.Fatal("computed metadata must not be invented")
		}
	}
}

func TestPreparePublicationRejectsUnsafeInputs(t *testing.T) {
	tests := []struct {
		name   string
		mutate func(fstest.MapFS, *domain.AdminContentPostRecord, *domain.AdminContentPostRecord)
	}{
		{"invalid slug", func(_ fstest.MapFS, en, tr *domain.AdminContentPostRecord) { en.ID, tr.ID = "../x", "../x" }},
		{"missing locale", func(_ fstest.MapFS, _, tr *domain.AdminContentPostRecord) { tr.Locale = "" }},
		{"mismatched dates", func(_ fstest.MapFS, _, tr *domain.AdminContentPostRecord) { tr.UpdatedDate = "2026-01-03" }},
		{"index collision", func(_ fstest.MapFS, en, tr *domain.AdminContentPostRecord) {
			en.ID, tr.ID = "existing", "existing"
			en.Thumbnail, tr.Thumbnail = "/images/existing-thumbnail.webp", "/images/existing-thumbnail.webp"
		}},
		{"file collision", func(f fstest.MapFS, _, _ *domain.AdminContentPostRecord) {
			f["content/posts/en/new-post.md"] = &fstest.MapFile{Data: []byte("old")}
		}},
		{"missing index", func(f fstest.MapFS, _, _ *domain.AdminContentPostRecord) { delete(f, "public/data/posts.tr.json") }},
		{"missing topic", func(_ fstest.MapFS, en, tr *domain.AdminContentPostRecord) {
			en.TopicIDs, tr.TopicIDs = []string{"unknown"}, []string{"unknown"}
		}},
		{"frontmatter injection", func(_ fstest.MapFS, en, _ *domain.AdminContentPostRecord) { en.Content = "---\ntitle: bad\n---\nbody" }},
		{"cross locale color", func(f fstest.MapFS, _, _ *domain.AdminContentPostRecord) {
			f["public/data/topics.tr.json"] = &fstest.MapFile{Data: []byte(`[{"id":"go","name":"Go","color":"red"}]`)}
		}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			f, en, tr := publicationFixture()
			tc.mutate(f, &en, &tr)
			if _, err := PreparePublication(f, en, tr); err == nil {
				t.Fatal("expected error")
			}
		})
	}
	_, en, tr := publicationFixture()
	if _, err := PreparePublication(nil, en, tr); err == nil {
		t.Fatal("expected unavailable snapshot error")
	}
}
