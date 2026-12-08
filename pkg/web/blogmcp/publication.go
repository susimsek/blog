package blogmcp

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"go.yaml.in/yaml/v3"

	"suaybsimsek.com/blog-api/internal/domain"
)

// PublicationPlan is a review artifact, not a publishing operation. IndexEntry
// must be inserted into the identified index only after checking its hash.
type PublicationPlan struct {
	ID           string                  `json:"id"`
	Locales      []PublicationLocalePlan `json:"locales"`
	SourceHashes map[string]string       `json:"sourceHashes"`
	EditVersions map[string]string       `json:"editVersions"`
	Limitations  []string                `json:"limitations"`
}

type PublicationLocalePlan struct {
	Locale       string          `json:"locale"`
	MarkdownPath string          `json:"markdownPath"`
	Markdown     string          `json:"markdown"`
	IndexPath    string          `json:"indexPath"`
	IndexEntry   json.RawMessage `json:"indexEntry"`
}

type publicationTaxon struct {
	ID    string `json:"id" yaml:"id"`
	Name  string `json:"name" yaml:"name"`
	Color string `json:"color,omitempty" yaml:"color,omitempty"`
	Icon  string `json:"icon,omitempty" yaml:"icon,omitempty"`
}

type publicationMetadata struct {
	Title         string             `json:"title" yaml:"title"`
	PublishedDate string             `json:"publishedDate" yaml:"publishedDate"`
	UpdatedDate   string             `json:"updatedDate" yaml:"updatedDate"`
	Category      publicationTaxon   `json:"category" yaml:"category"`
	Summary       string             `json:"summary" yaml:"summary"`
	Thumbnail     string             `json:"thumbnail" yaml:"thumbnail"`
	Topics        []publicationTaxon `json:"topics" yaml:"topics"`
}

var publicationSlug = regexp.MustCompile(`^[a-z0-9]+(?:-[a-z0-9]+)*$`)

// PreparePublication constructs a create-only export plan from a complete,
// trusted snapshot rooted at the content repository. It performs no writes.
// The caller must provide the snapshot; serverless deployments do not normally
// have the repository available. Content must be Markdown body, not frontmatter.
func PreparePublication(snapshot fs.FS, en, tr domain.AdminContentPostRecord) (*PublicationPlan, error) {
	if snapshot == nil {
		return nil, errors.New("publication snapshot is unavailable")
	}
	if en.Locale != "en" || tr.Locale != "tr" || en.ID != tr.ID || !publicationSlug.MatchString(en.ID) {
		return nil, errors.New("en and tr must have the same valid kebab-case ID")
	}
	if en.CategoryID != tr.CategoryID || !slices.Equal(en.TopicIDs, tr.TopicIDs) || en.PublishedDate != tr.PublishedDate || en.UpdatedDate != tr.UpdatedDate || en.Thumbnail != tr.Thumbnail {
		return nil, errors.New("locale category, ordered topics, dates and thumbnail must match")
	}
	plan := &PublicationPlan{ID: en.ID, SourceHashes: map[string]string{}, EditVersions: map[string]string{"en": en.EditVersion, "tr": tr.EditVersion}, Limitations: []string{
		"Review and apply manually against the same trusted snapshot; hashes do not guard against changes after review.",
		"Re-read both articles and compare editVersions before applying; reads are not a single database snapshot.",
		"Insert each index entry into its locale index, preserve publishedDate descending order, then run the repository metadata sync to calculate readingTimeMin and searchText.",
		"Thumbnail presence, dimensions and visual quality are not checked; supply and review the 1200x630 WebP separately.",
		"Editorial quality, translation equivalence, links, code examples, content checks and build are not validated. Run the repository content checker and verification gates before deployment.",
		"This plan does not publish, persist, update the database, write files, or deploy.",
	}}
	for _, post := range []domain.AdminContentPostRecord{en, tr} {
		locale, err := preparePublicationLocale(snapshot, post, plan.SourceHashes)
		if err != nil {
			return nil, err
		}
		plan.Locales = append(plan.Locales, locale)
	}
	var enMetadata, trMetadata publicationMetadata
	if err := json.Unmarshal(plan.Locales[0].IndexEntry, &enMetadata); err != nil {
		return nil, err
	}
	if err := json.Unmarshal(plan.Locales[1].IndexEntry, &trMetadata); err != nil {
		return nil, err
	}
	if enMetadata.Category.Color != trMetadata.Category.Color {
		return nil, errors.New("category colors differ across locales")
	}
	for i := range enMetadata.Topics {
		if enMetadata.Topics[i].Color != trMetadata.Topics[i].Color {
			return nil, errors.New("topic colors differ across locales")
		}
	}
	return plan, nil
}

func publicationRead(snapshot fs.FS, path string, hashes map[string]string, target any) error {
	data, err := fs.ReadFile(snapshot, path)
	if err != nil {
		return fmt.Errorf("snapshot %s: %w", path, err)
	}
	if err := json.Unmarshal(data, target); err != nil {
		return fmt.Errorf("snapshot %s: %w", path, err)
	}
	sum := sha256.Sum256(data)
	hashes[path] = hex.EncodeToString(sum[:])
	return nil
}

func preparePublicationLocale(snapshot fs.FS, post domain.AdminContentPostRecord, hashes map[string]string) (PublicationLocalePlan, error) {
	var result PublicationLocalePlan
	fail := func(message string) (PublicationLocalePlan, error) {
		return result, fmt.Errorf("%s: %s", post.Locale, message)
	}
	if strings.TrimSpace(post.Title) == "" || strings.TrimSpace(post.Summary) == "" || utf8.RuneCountInString(post.Summary) > 200 || strings.TrimSpace(post.Content) == "" {
		return fail("title, summary (at most 200 characters), and Markdown body are required")
	}
	if strings.HasPrefix(strings.TrimSpace(post.Content), "---\n") || strings.HasPrefix(strings.TrimSpace(post.Content), "---\r\n") {
		return fail("content must be a Markdown body without frontmatter")
	}
	if post.Source != "" && post.Source != "blog" {
		return fail("only blog source is supported")
	}
	for _, date := range []string{post.PublishedDate, post.UpdatedDate} {
		parsed, err := time.Parse("2006-01-02", date)
		if err != nil || parsed.Format("2006-01-02") != date {
			return fail("publishedDate and updatedDate must be valid YYYY-MM-DD dates")
		}
	}
	if post.UpdatedDate < post.PublishedDate {
		return fail("updatedDate precedes publishedDate")
	}
	if post.Thumbnail != "/images/"+post.ID+"-thumbnail.webp" {
		return fail("thumbnail must be /images/<id>-thumbnail.webp")
	}
	if len(post.TopicIDs) == 0 {
		return fail("at least one topic is required")
	}
	indexPath := "public/data/posts." + post.Locale + ".json"
	var entries []json.RawMessage
	if err := publicationRead(snapshot, indexPath, hashes, &entries); err != nil {
		return result, err
	}
	if entries == nil {
		return fail("posts index must be an array")
	}
	for _, entry := range entries {
		var existing struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal(entry, &existing); err != nil || existing.ID == "" {
			return fail("posts index contains an invalid entry")
		}
		if existing.ID == post.ID {
			return fail("ID already exists in posts index")
		}
	}
	markdownPath := "content/posts/" + post.Locale + "/" + post.ID + ".md"
	if _, err := fs.Stat(snapshot, markdownPath); err == nil {
		return fail("Markdown path already exists")
	} else if !errors.Is(err, fs.ErrNotExist) {
		return result, fmt.Errorf("snapshot %s: %w", markdownPath, err)
	}
	var categories, topics []publicationTaxon
	if err := publicationRead(snapshot, "public/data/categories."+post.Locale+".json", hashes, &categories); err != nil {
		return result, err
	}
	if err := publicationRead(snapshot, "public/data/topics."+post.Locale+".json", hashes, &topics); err != nil {
		return result, err
	}
	find := func(items []publicationTaxon, id string) (publicationTaxon, bool) {
		var match publicationTaxon
		found := false
		for _, item := range items {
			if item.ID == id {
				if found {
					return publicationTaxon{}, false
				}
				match, found = item, true
			}
		}
		return match, found && match.Name != "" && match.Color != ""
	}
	category, ok := find(categories, post.CategoryID)
	if !ok {
		return fail("category missing or ambiguous in static taxonomy")
	}
	metadata := publicationMetadata{Title: post.Title, Summary: post.Summary, PublishedDate: post.PublishedDate, UpdatedDate: post.UpdatedDate, Thumbnail: post.Thumbnail, Category: category}
	seen, colors := map[string]bool{}, map[string]bool{}
	for _, id := range post.TopicIDs {
		topic, ok := find(topics, id)
		if !ok || seen[id] || id == post.CategoryID || colors[topic.Color] {
			return fail("topics must be unique, distinct in color, present in static taxonomy, and separate from category")
		}
		seen[id], colors[topic.Color] = true, true
		topic.Icon = ""
		metadata.Topics = append(metadata.Topics, topic)
	}
	frontmatter, err := yaml.Marshal(metadata)
	if err != nil {
		return result, err
	}
	entry := struct {
		ID string `json:"id"`
		publicationMetadata
		Source string `json:"source"`
	}{post.ID, metadata, "blog"}
	encoded, err := json.MarshalIndent(entry, "", "  ")
	if err != nil {
		return result, err
	}
	return PublicationLocalePlan{Locale: post.Locale, MarkdownPath: markdownPath, Markdown: "---\n" + string(frontmatter) + "---\n\n" + strings.TrimSpace(post.Content) + "\n", IndexPath: indexPath, IndexEntry: encoded}, nil
}
