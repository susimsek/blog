---
name: blog-content-authoring
description: Create/update Markdown blog posts and topic metadata for this Next.js static-export blog (multi-language en/tr). Use when adding/editing files under content/posts/**, updating post/topic indexes, choosing valid topic colors, and creating 1200x630 WebP thumbnails under public/images.
---

# Blog Content Authoring (en/tr)

This repo generates content via **static export**. List pages are driven by **JSON index** files, while the post detail page is driven by the **Markdown** file. Therefore, when adding a new post you must update Markdown + post index JSON + thumbnail + (if needed) topics/category index JSON together.

## File/Folder Map

- Posts (Markdown): `content/posts/<locale>/<slug>.md` (`<locale>`: `en` or `tr`)
- Post list index: `public/data/posts.<locale>.json`
- Topic list: `public/data/topics.<locale>.json`
- Category list: `public/data/categories.<locale>.json`
- Thumbnails: `public/images/*.webp` (referenced as `/images/<file>.webp` in Markdown/JSON)

## Non-Negotiable Rules (Summary)

1. **Slug/ID**: kebab-case (`my-new-post`). Use the same slug for both `en` and `tr`.
2. **Post index JSON is the source of truth**: list pages / RSS / sitemap use `public/data/posts.<locale>.json`. Markdown is read for the detail page content + frontmatter metadata.
3. **Sorting**: post index JSON should be kept in **publishedDate DESC** order (newest first).
4. **Images**: keep post images under `/images/` and prefer `webp` for consistency/performance.
5. **Thumbnail**: `1200x630` (OG size), `webp`, under `public/images/` (recommended name: `<slug>-thumbnail.webp`).
6. **Topic consistency**: topic `id`s must exist in topic index JSON in both locales; `name` is translated per locale; `color` must be one of the allowed values.
7. **Topic hierarchy**: order each post's topics from its primary platform/technology to directly related tools, then broader supporting concepts. Keep the same order in EN/TR Markdown frontmatter and post index JSON. Example: `Kubernetes → Helm → Containerization`.
8. **Topic color distinction**: within each post, co-occurring topics must use distinct, visually distinguishable allowed colors. Colors may repeat across unrelated posts. A topic's canonical color must remain identical in both locales, the topic indexes, Markdown frontmatter, and post index entries.
9. **Category consistency**: every post must have a `category` object (`id`, `name`) in Markdown frontmatter and post index JSON; category values come from `public/data/categories.<locale>.json`.
10. **Category/Topic separation**: do not duplicate the post category as a topic (e.g. `programming` belongs to `category`, not `topics[]`).
11. **Icon standards**: tab icons use the `[icon=...]` format and must be from the allowed set; step headings must use the standardized emoji + label format (see below).

## 2024+ Editorial Rule Set (Mandatory)

Use this rule set to keep every article at a modern, professional developer-blog quality bar (Vercel/Cloudflare/Stripe/GitHub Engineering style patterns).

### A) Structural contract (all posts)

1. `title` names the technology and the actual reader outcome; keep it concise and comparable with existing titles. Prefer roughly 45-65 characters when natural, not a hard truncation; omit lists of implementation details that belong in the summary or headings. Avoid clickbait and unsupported claims such as "production-ready".
2. `summary` states the concrete task and scope in natural language, without repeating the title verbatim or promising guarantees the article does not demonstrate. Keep EN/TR meaning aligned and update both Markdown and indexes.
3. After frontmatter, include a short opening paragraph (2-4 sentences) that frames problem + value.
4. First main section is always `## 🌟 ...` and explains either:
   - what the reader will learn, or
   - why this approach matters.
5. `## 📋 Prerequisites` / `## 📋 Gereksinimler` must exist and be explicit.
6. Tutorial / implementation posts use sequential step headings (`## 🛠️/🧪/▶️ Step N` or `Adım N`).
7. `gaming` category posts do not use `Step N` / `Adım N` in headings. Use short editorial section titles instead (for example `## 🛠️ Official Facts`, `## 🛠️ Gameplay Pitch`, `## 🎬 Media`).
8. Each `##` section must contain real content (no empty headings).
9. End with a single `## 🏁 Conclusion` / `## 🏁 Sonuç`:
   - one concise synthesis paragraph,
   - a concrete limitation or next step when useful.

### B) Readability & prose quality

1. No visual spacer hacks in markdown (remove `<span style="display:block; height:1rem;"></span>`).
2. No language-mixing in headings (`Adım ...: Add Dependencies` is invalid).
3. Keep heading hierarchy clean: main sections `##`, subsections `###`, avoid deeper nesting.
4. Keep prose direct and concrete; prefer short paragraphs and scannable bullets.
5. Avoid duplicate/redundant wording (e.g., repeated “Spring Boot” phrases in conclusions).
6. For new articles and substantial prose edits, do a humanizer pass in both locales. Use the [Humanizer skill](https://github.com/blader/humanizer) and its source, [Wikipedia's Signs of AI writing](https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing), as editorial references, not as an AI detector or a rigid checklist:
   - Look for staged openers, empty emphasis or conclusions, repeated claims, forced three-part lists, generic transitions, inflated importance, and excessive dash or bold-label use.
   - Rewrite or remove a pattern only when it adds no useful meaning. Keep real contrasts, meaningful lists, emphasis, the author's natural voice, and the repo's required heading conventions; Humanizer is not an AI detector.
   - Preserve factual claims, technical meaning, citations, names, versions, and EN/TR parity. Do not invent anecdotes or details to make prose sound more human.
   - Leave code blocks, inline code, commands, filenames, links, and frontmatter values unchanged. The goal is clear, reader-focused writing, not evading AI detectors.
7. Prefer the author's established direct developer voice over promotional language, formulaic section introductions, repeated conclusions, or invented personal experience. Do not pad a short article simply to increase its length.

### C) Professional editing checks

1. Headings must reflect the section content; remove vague or dead headings.
2. Keep terminology consistent across the post (same concept, same naming).
3. Validation/testing instructions should include expected behavior (not just commands).
4. Conclusion should not be generic filler; it must summarize the delivered architecture/pattern.
5. Follow every runnable example from a clean starting point: specify prerequisites and compatible versions, dependencies, filenames and necessary imports or definitions. Clearly label partial snippets and connect them to complete examples; do not use an ellipsis to stand in for omitted executable code. Include representative commands, expected output or observable behavior, and cleanup where relevant.
6. Exercise examples with the relevant compiler, test suite, linter, or local environment where feasible. If a dependency or external service prevents execution, disclose the unverified scope rather than implying the code was tested. Check security and version-sensitive claims against current official documentation.
7. Review translations as equivalent technical instructions, including defaults, commands, filenames and safety caveats; preserve identifiers, URLs and publication dates when editing. Sync metadata and RSS/backend only when required by the changed content and verify the target environment before writing.

### Editorial references and review workflow

- Use [Google's sample code guidance](https://developers.google.com/tech-writing/two/sample-code), [Microsoft's code example guidance](https://learn.microsoft.com/en-us/style-guide/developer-content/code-examples), [Microsoft's voice guidance](https://learn.microsoft.com/en-us/contribute/content/style-quick-start), and [Better Programming's tutorial writing advice](https://medium.com/better-programming/write-better-programming-tutorials-5619b9cf5ca2) as references, not generic templates to reproduce.
- Identify the intended reader, problem, result, and scope before editing. Compare with earlier author-written articles, preserve the author's voice and technical distinctions, and remove unsupported claims instead of inventing anecdotes or padding.
- State expected background when it matters. For performance comparisons, document measured results, baseline and conditions; qualify or remove claims that have not been measured.
- Trace each tutorial from prerequisites through setup, source files, execution, verification and cleanup. Test the complete example, not only isolated snippets. For partial examples, identify what is omitted and where the missing pieces come from.
- Make the demonstrated flow self-contained: when a test or client calls an API, include or link to the matching endpoint and its required service, data model, dependencies and configuration. Verify that paths, request and response shapes, imports, filenames and test assertions agree across steps and locales. Add missing material when needed rather than merely describing a broken or incomplete example.
- In longer tutorials, add observable checkpoints after important setup, connectivity or deployment steps so readers can find failures early. An independent reader review can help identify missing context, but does not replace running the example.
- Explain why important choices were made, the behavior readers should observe, and meaningful limitations or failure modes. Prefer concrete instructions over generic assurances; distinguish a local demonstration from a production deployment.
- Make commands copyable: omit shell prompt markers, separate output from commands, and explain placeholders and the environment in which each command runs. Put any necessary warning for insecure demo-only settings next to the example and explain the safer alternative.
- Where a substantial example benefits from maintenance or version coverage, keep a complete testable source or fixture and verify that the article's excerpts match it. This is not necessary for every short snippet.
- Review title, summary, section headings, code and translations together. Record versions, environment, commands, results and reasons for skipped checks; report metadata checks separately from code execution and external-service tests. Re-run the content and derived-artifact checks after editing.
- See the [Kubernetes documentation style guide](https://github.com/kubernetes/website/blob/1ca71da6203269e1e553a1c80e9e879a4bc31d29/content/en/docs/contribute/style/style-guide.md) and [MDN code style guidance](https://github.com/mdn/content/blob/1529219f77173c07df568b8aa55caab4ae1f3cce/files/en-us/mdn/writing_guidelines/code_style_guide/index.md) for command presentation and secure examples.

### Batch standardization flow

```bash
# 1) Headings + typo/language cleanup + spacer cleanup
node .agents/skills/blog-content-authoring/scripts/standardize-posts.mjs --dry-run
node .agents/skills/blog-content-authoring/scripts/standardize-posts.mjs

# Review proposed changes before applying; rewrite conclusions individually.
```

## Image Standards

## Iram City Art Direction (Thumbnails & Inline Images)

Goal: make all **post visuals** (thumbnails + optional inline images) feel like they belong to the same world:

- Iram of the Pillars (Irem Şehri), ancient Arab myth-inspired lost city
- endless columns, monumental palaces, sacred timeless atmosphere
- terraced nature, clear water channels, reflective pools
- lighting suited to the selected city variant, volumetric light, cinematic haze
- **no people**, no modern elements, no generated text, no invented logos/watermarks
- reserve the lower-right corner for the exact official logo of the post's primary technology when one exists
- style: fantastical realism, epic cinematic, wide angle, high detail
- vary the environment for every new thumbnail; choose a scene theme that fits the subject instead of repeating the same warm oasis

The reusable prompt generator includes the 30 Irem City variants supplied by the user: Forest Temple City, Mystic Flower Forest, Lightning Forest Realm, Bamboo Forest Realm, Baobab Tree Kingdom, Enchanted Mushroom Forest, Mystic Swamp Realm, Mystic Sunflower City, Lavender Garden City, Mysterious Valleys City, Golden Autumn Realm, Endless Meadow City, Rainbow Valley, Ice Waterfall City, Lighthouse Realm, Crystal Cavern City, Enchanted Waterfall City, Mystic Islands City, Canyon Kingdom, Snowy Summit City, Mystic Underwater City, Lake Realm City, Storm Forest City, Mystic Desert Oasis, Dream Forest City, Green Paradise Realm, Eternal Spring Realm, Mountain Wildflowers Realm, Misty Valley City, and Star Garden City. Auto mode shuffles these variants and assigns each at most once until the 30-item pool is exhausted. Keep Irem's monumental architecture recognizable, but change foliage, weather, light, composition, and dominant colors enough that neighboring thumbnails are clearly distinct.

### Thumbnail uniqueness audit (mandatory)

Treat the full existing thumbnail library as the comparison set for every batch, not only the latest posts or posts in the same topic. Two different filenames, logos, prompts, or theme labels do not make a repeated background acceptable.

Before selecting or generating backgrounds:

1. Run the similarity audit and create a labeled contact sheet for every existing thumbnail:

   ```bash
   node .agents/skills/blog-content-authoring/scripts/check-thumbnail-similarity.mjs \
     --threshold 4 \
     --contact-sheet /tmp/blog-thumbnails-before.jpg
   ```

2. Inspect the complete contact sheet and every flagged pair. Record the closest existing scene for each planned post, then vary the actual setting, season, dominant palette, lighting, and camera composition. Choosing a different name from the 30-variant list alone is insufficient if the resulting scene still looks like an existing thumbnail.
3. Never reuse an existing source image/background or accept a visually near-identical scene, even when it is cropped differently or has another technology logo. If an existing candidate is too similar, choose a genuinely unused source/theme; do not make cosmetic edits to disguise a duplicate.

After compositing the official logos, rerun the audit over the whole library and create a second labeled contact sheet. Review every new image against all existing thumbnails, not just its batch peers. Resolve all high-confidence matches and manually review the remaining visual similarities before committing. The perceptual hash is a screening aid, not a substitute for contact-sheet inspection; visually similar scenes can have different hashes, and broad architectural compositions can create false positives.

### Generate base Iram prompts for all posts

The helper outputs one JSONL line per post and randomly assigns a different Irem City variant to each post until the 30-item pool is used. Override the batch theme when needed.

```bash
node .agents/skills/blog-content-authoring/scripts/generate-thumbnail-prompts.mjs > /tmp/irem-prompts.jsonl
# Or apply one chosen variant to a batch:
node .agents/skills/blog-content-authoring/scripts/generate-thumbnail-prompts.mjs --theme winter > /tmp/irem-winter-prompts.jsonl
```

### Prompt template (copy/paste)

Use this as-is in your image generator (SDXL / Midjourney / etc.):

**Base prompt**

- “Iram of the Pillars (Irem Şehri), ancient Arab myth-inspired lost city, majestic and mysterious sacred place, timeless, uninhabited (no people), endless columns and towering palaces, monumental architecture, terraced gardens integrated with nature, clear water channels, reflective pools, [choose one of the 30 distinct Irem City variants above], volumetric light, atmospheric haze, epic cinematic mood, fantastical realism, ultra-detailed, wide-angle, HDR; keep the lower-right corner visually quiet for the exact Dashboard Icons PNG to be composited later”

**Negative prompt**

- “people, faces, crowds, text, generated or inaccurate logos, watermark, lowres, blurry, noise, oversaturated, cartoon, anime”

### Official topic logo overlay (required when applicable)

- Place one exact official logo for the post's primary technology in the **lower-right corner**, matching the anchor, visual size, and inset used by the existing Spring Boot marks in `public/images/*-thumbnail.webp`.
- Generate the background without any logo and leave that corner visually quiet. Do not ask the image generator to draw, approximate, label, recolor, or warp a logo.
- Composite the official vector/raster logo after the background is cropped to 1200x630. Preserve its aspect ratio, brand colors, transparency, and clear space; do not add a wordmark unless the existing treatment uses one.
- Choose a logo variant with clear contrast against its actual background. Docker marks on Irem thumbnails use the source silhouette in Base blue (`public/images/logos/docker-base-blue.png`, `#6172FF`), not the black Dashboard Icons variant; use the white/light variant for marks on dark scenes when available.
- Prefer the Dashboard Icons catalog for reusable technology artwork and keep a local source asset under `public/images/logos/`. Record the icon page and applicable license/trademark notice in the nearby README.
- Use the primary technology mark by default. When a tutorial is explicitly about two cooperating technologies, compose both marks as one lower-right group, ordered left-to-right as requested. Never imply endorsement; marks identify the technologies discussed.
- When a multi-logo group is reduced to one mark, move the remaining logo to the standard single-logo anchor, 50px from the right and bottom edges; do not leave it in the former left slot.
- If the primary technology has no usable official mark, omit the logo rather than inventing one.

### Batch prompt generation for all existing posts

Generate one JSONL line per post (includes EN/TR prompts + negative prompt + suggested thumbnail path):

```bash
node .agents/skills/blog-content-authoring/scripts/generate-thumbnail-prompts.mjs > /tmp/irem-prompts.jsonl
```

Supported theme overrides are the 30 variants listed above. In `auto` mode, the generator shuffles the themes for each run and assigns distinct variants until all 30 are used; it only repeats after the pool is exhausted.

Workflow suggestion:

1. Pick a post from `/tmp/irem-prompts.jsonl`
2. Generate an image at 1200x630 (or generate larger, then crop)
3. Convert/crop to blog thumbnail:

```bash
node .agents/skills/blog-content-authoring/scripts/make-thumbnail.mjs \
  --in /path/to/generated.png \
  --out public/images/<slug>-thumbnail.webp \
  --logo public/images/logos/<primary-topic>.png
```

Repeat `--logo` to compose a multi-technology group. The first icon is placed on the left and the last icon is anchored on the right.

Omit `--logo` only when the primary topic has no usable logo. The helper crops first, then composites each logo into a 110x110 transparent box, anchored 50px from the lower and right edges. Repeated logos use a 16px gap. A single logo matches the existing Spring Boot mark placement. Use `--logo-size`, `--logo-gap`, and `--logo-inset` only when matching a different established treatment.

### 1) Post thumbnail (required)

- **Purpose**: post list card + RSS/sitemap image + OG-like share image
- **Format**: `webp`
- **Dimensions**: `1200x630`
- **Location**: `public/images/`
- **Path in Markdown/post index JSON**: `/images/<slug>-thumbnail.webp`

#### Thumbnail quality checklist (must pass)

- No readable/generated text, inaccurate logos, or watermarks
- If an official primary-technology logo exists, verify its exact mark is cleanly composited in the lower-right corner at the existing Spring Boot logo scale and inset
- Composition centered, with strong leading lines (columns/arches/perspective)
- 1200x630 output (crop if needed; avoid distorted aspect ratios)
- `webp` only
- Target file size: **< 350KB** (optimize/crop if larger)

Generate:

```bash
node .agents/skills/blog-content-authoring/scripts/make-thumbnail.mjs \
  --in /path/to/source.png \
  --out public/images/<slug>-thumbnail.webp \
  --logo public/images/logos/<primary-topic>.png
```

If `sharp` is not available locally, use the Cloudinary fallback helper (upload -> transformed URL -> local `webp`):

```bash
# Signed upload (recommended when unsigned preset is not enabled)
CLOUDINARY_CLOUD_NAME=<cloud_name> \
CLOUDINARY_API_KEY=<api_key> \
CLOUDINARY_API_SECRET=<api_secret> \
CLOUDINARY_UPLOAD_PRESET=<upload_preset> \
node .agents/skills/blog-content-authoring/scripts/make-thumbnail-cloudinary.mjs \
  --in /path/to/source.png \
  --out public/images/<slug>-thumbnail.webp
```

Remote image URL input is also supported:

```bash
node .agents/skills/blog-content-authoring/scripts/make-thumbnail-cloudinary.mjs \
  --in "https://example.com/source.jpg" \
  --out public/images/<slug>-thumbnail.webp \
  --cloud-name <cloud_name> \
  --upload-preset <unsigned_or_signed_preset> \
  --api-key <api_key> \
  --api-secret <api_secret>
```

Notes:

- Defaults to `w_1200,h_630,c_fill,f_webp,q_auto`
- Prints both the uploaded asset URL and the transformed delivery URL
- If `--public-id` is not provided, the script derives it from `--out` (e.g. `public/images/my-post-thumbnail.webp` -> `my-post-thumbnail`)
- If using only `--upload-preset`, the preset must allow unsigned uploads
- Do not commit Cloudinary secrets to the repo; use environment variables

### 2) Inline post images (optional)

If you add images inside the post body (Markdown/HTML):

- **Format**: prefer `webp`
- **Location**: `public/images/posts/<slug>/`
- **Reference path**: `/images/posts/<slug>/<name>.webp`

#### Gaming gallery standard (mandatory for `category.id: gaming`)

- If a gaming post includes a visual gallery, gallery cards use a consistent landscape ratio
- **Required output**: `1200x630`
- **Format**: `webp`
- **Use the same rendered dimensions in markdown**: `width="1200"` and `height="630"`
- Keep all gallery cards in the same post on the same ratio; do not mix square and landscape assets
- Trailer cards can stay feature-sized, but regular gallery cards should all follow the same `1200x630` standard

Generate (keeps aspect ratio, resizes to a max width):

```bash
node .agents/skills/blog-content-authoring/scripts/make-post-image.mjs \
  --in /path/to/source.png \
  --out public/images/posts/<slug>/<name>.webp \
  --maxWidth 1200
```

Recommended markup (for better layout stability):

```html
<figure>
  <img
    src="/images/posts/<slug>/<name>.webp"
    alt="Describe the image"
    width="1200"
    height="675"
    loading="lazy"
    decoding="async"
  />
  <figcaption>Optional caption</figcaption>
</figure>
```

Tip: use the generated file’s real `width`/`height` (the script prints it) to avoid layout shift.

## Icon & Heading Standards

### Tab labels (`<Tabs>` + `<TabItem>`)

Format:

```md
<Tabs groupId="language">
<TabItem value="java" label="Java">

Java content

</TabItem>
<TabItem value="kotlin" label="Kotlin">

Kotlin content

</TabItem>
</Tabs>
```

Use consistent values and labels for related tabs:

- Languages: `java`, `kotlin`, `go`, `javascript`, `typescript`
- Build tools: `maven`, `gradle`

### Heading emojis (recommended)

Keep headings consistent across posts:

- **Overview / Why**
  - EN: `## 🌟 ...`
  - TR: `## 🌟 ...`
- **Prerequisites**
  - EN: `## 📋 Prerequisites`
  - TR: `## 📋 Gereksinimler`
- **Media / video**
  - EN: `## 🎬 Media`
  - TR: `## 🎬 Medya`
- **Steps**
  - Build/implementation step:
    - EN: `## 🛠️ Step N: ...`
    - TR: `## 🛠️ Adım N: ...`
  - Testing/verification step: `## 🧪 Step N: ...` / `## 🧪 Adım N: ...`
  - Run/start step: `## ▶️ Step N: ...` / `## ▶️ Adım N: ...`
- **Gaming posts (`category.id: gaming`)**
  - Do not use numbered `Step N` / `Adım N` headings
  - Use short editorial `##` headings instead
    - EN: `## 🛠️ Official Facts`, `## 🛠️ Gameplay Pitch`, `## 🎬 Media`
    - TR: `## 🛠️ Resmi Bilgiler`, `## 🛠️ Oynanış Yaklaşımı`, `## 🎬 Medya`

Note: Avoid “random” emojis in headings. Prefer the small set above so posts feel consistent.

### Heading hierarchy & text style (repo standard)

Apply these rules for all EN/TR post markdown files:

- TOC is main-section oriented: keep **main sections as `##` only**.
- Use `###` for sub-sections (examples, controller snippets, notes).
- Add a short lead-in before a code or list block when it gives necessary context; do not repeat the heading or add filler solely to satisfy a fixed structure.
- Do not use `####` and deeper levels; collapse them to `###`.
- If a section title is plain (non-step/non-standard emoji), prefer making it a sub-section (`###`) rather than a new `##`.
- Keep body/list text plain; avoid bold emphasis markers (`**text**`, `__text__`) in prose.
- Keep technical tokens in inline code (`` `@ConfigurationProperties` ``, `` `application.yml` ``), not bold.

Goal: visual rhythm and hierarchy stay consistent across all posts without noisy emphasis.

### Code fence standard (required)

- Give every fenced code block an explicit language tag supported by the renderer; use its registered Prism name or alias.
- For file-backed source or configuration snippets, add `filename="basename.ext"` to the fence. Use only the basename, never a directory or repository path.
- Do not invent filenames for commands or output; label those blocks with their actual renderer-supported language (or plain text for output).
- Keep filenames identical in the corresponding EN and TR articles.
- When introducing a language not already supported, check and register its Prism grammar or alias in `src/components/common/CodeBlock.tsx` and add a regression test for rendering it.
- Check highlighted tokens in every site theme (Light, Dark, Oceanic, and Forest) for readable foreground/background contrast; cover theme contrast in the regression test.

### SVG diagram authoring standard (required)

- Prefer the existing Mermaid renderer for article flow, sequence, state, and architecture diagrams; the Markdown source is the editable source of truth and the renderer generates SVG. Do not introduce a new diagram tool or a checked-in SVG export for an ordinary Mermaid diagram.
- Base every node, arrow, and label on the article's actual implementation. Choose the diagram type and direction to suit the information; use short labels, consistent shapes for the same meaning, and a clear primary reading direction. Split overcrowded diagrams instead of shrinking text.
- Use the shared Mermaid configuration and site themes, not hand-picked palettes, decorative backgrounds, or per-diagram styles. Keep text, connectors, and labels legible against the surface in Light, Dark, Oceanic, and Forest. Do not convey meaning by color alone.
- Keep EN and TR diagrams semantically and structurally aligned. Translate reader-facing labels and accessible descriptions while retaining product names, commands, and identifiers. Provide a nearby textual explanation of essential relationships.
- When a standalone SVG is genuinely necessary, keep its editable source and exported asset together under `public/images/diagrams/`, use localized filenames when the image contains text, and reference it with meaningful localized Markdown alt text. Keep SVGs self-contained, valid XML with an `xmlns`, a `viewBox`, and a proportionate canvas. Include a meaningful `<title>` and `<desc>`; do not rely on those elements alone in place of image alt text.
- Do not put scripts, event handlers, `foreignObject`, external network resources, or executable links in standalone SVGs. Never embed untrusted SVG markup. Theme variables from the surrounding page do not automatically style an SVG loaded as an image: explicitly verify each supported theme or provide appropriate theme-specific assets without changing the runtime renderer's security policy.
- Verify diagram source and accessibility metadata, inspect the rendered SVG in context on desktop and mobile, and test the expanded viewer and keyboard controls when using Mermaid. Check for overlapping labels, clipped content, unreadable text, broken glyphs, and horizontal page overflow. Run the content checks, relevant tests, and static build; when standalone SVGs are added, validate their XML with `xmllint --noout` as well.

References: [GitHub Mermaid diagrams](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/creating-diagrams), [Mermaid accessibility](https://mermaid.js.org/config/accessibility), [W3C image text alternatives](https://www.w3.org/WAI/tutorials/images/tips/), [MDN SVG image restrictions](https://developer.mozilla.org/en-US/docs/Web/SVG/Guides/SVG_as_an_image).

### Mermaid diagram standard (required)

- Add a diagram only when it clarifies an actual flow, relationship, or state transition described by the article; do not invent components or guarantees.
- Use a GitHub-compatible fenced `mermaid` block. Prefer `flowchart LR` for simple flows and choose another supported diagram type when it better represents the subject.
- Keep diagrams small and labels concise. Use consistent node IDs and direction, label meaningful edges, and explain the key behavior in nearby prose so the information is also available without the image.
- Include a localized `accTitle` and `accDescr` in diagram types that support them. Keep EN and TR diagrams structurally equivalent, translate reader-facing labels, and retain technical identifiers unchanged.
- Let the renderer select colors for the current theme. Avoid hard-coded colors, inline theme directives, executable links, and other per-diagram styling that can break theme contrast or security.
- Validate the syntax against the installed Mermaid version and check GitHub compatibility before relying on version-specific features. Verify the rendered diagram and its expanded viewer at mobile and desktop sizes in Light, Dark, Oceanic, and Forest themes.

References: [GitHub diagrams](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/creating-diagrams), [Mermaid accessibility](https://mermaid.js.org/config/accessibility).

## Conclusion Standard (Required)

All posts should end with a short, consistent conclusion section:

- EN: `## 🏁 Conclusion`
- TR: `## 🏁 Sonuç`

Write a specific conclusion in the author's voice. Recap what the reader actually built and, when useful, mention a concrete limitation or next step. Do not apply a generic conclusion template across articles or claim production readiness without evidence.

## Add a New Post (Step-by-Step)

## Random Post Generation (Constrained Topics)

If you want to generate a **random new post idea** that still fits this blog’s content constraints, use the helper script below.

Constraints (topic pool):

- Java (`java`)
- Kotlin (`kotlin`)
- Spring Boot (`spring-boot`)
- Kubernetes (`kubernetes`)
- Go / Golang (`go`)

Generate a random post idea (deterministic with a seed):

```bash
node .agents/skills/blog-content-authoring/scripts/suggest-random-post.mjs --seed=2026-02-04
```

It prints:

- suggested `slug` + `publishedDate`
- EN/TR `title` + `summary`
- topic entries (id/name/color) for both locales
- a minimal outline that already follows the standard heading emojis and the single Conclusion rule

After picking an idea:

1. Create `content/posts/en/<slug>.md` and `content/posts/tr/<slug>.md`
2. Add the post to `public/data/posts.en.json` and `public/data/posts.tr.json`
3. Ensure the post `category` exists in `public/data/categories.en.json` and `public/data/categories.tr.json`
4. Create `public/images/<slug>-thumbnail.webp` (1200x630) using the Iram art direction
5. Run the checker: `node .agents/skills/blog-content-authoring/scripts/check-content.mjs`

## Documentation Source (Context7 MCP Required)

When writing technical posts (Java/Kotlin/Spring Boot/Kubernetes/Go), always pull **current** API guidance from **Context7** before finalizing code/config snippets.

Workflow:

1. Resolve the library id:
   - `mcp__context7__resolve-library-id` (example inputs: “spring boot”, “kubernetes”, “go”)
2. Query for the exact topic you’re writing about:
   - `mcp__context7__query-docs` (ask for the _specific feature_, version caveats, and example snippets)
3. Adapt examples to this repo’s constraints:
   - Blog markdown conventions (headings/steps/conclusion)
   - Keep code snippets minimal and production-safe

### 1) Choose the slug/ID

- Use only lowercase letters + digits + hyphens: `spring-boot-ai`
- The file name and the post index `id` must match.

### 2) Create the thumbnail (WebP, 1200x630)

This skill includes a helper script:

```bash
node .agents/skills/blog-content-authoring/scripts/make-thumbnail.mjs \
  --in /path/to/source.png \
  --out public/images/<slug>-thumbnail.webp
```

- Put the output **exactly** under `public/images/...`.
- Reference it in Markdown/post index JSON as: `"/images/<slug>-thumbnail.webp"`.

### 3) Pick topics / add a new topic if needed

- To see existing topics:
  - `public/data/topics.en.json`
  - `public/data/topics.tr.json`
- To see existing categories (post `category` source-of-truth):
  - `public/data/categories.en.json`
  - `public/data/categories.tr.json`
- If you need a new topic, follow “Add a New Topic” below, then use it in the post.
- If you need a new category, add it to both category files first, then use it in the post.

## Add a New Category (Step-by-Step)

When you introduce a new category, it must be added to **both** locale files and then referenced by posts via the `category` field.

1. Pick a stable category `id` (kebab-case), e.g. `gaming`
2. Add it to `public/data/categories.en.json`:
   - `id`: the same id
   - `name`: English display name (e.g. `Gaming`)
   - `color`: pick a UI color variant (same family used by topics/category links)
3. Add it to `public/data/categories.tr.json`:
   - `id`: the same id
   - `name`: Turkish display name (localized or project-preferred label)
   - `color`: **must match** the EN color
4. Use it in both Markdown frontmatter and post index JSON as `category: { id, name }`
5. Keep categories and topics separate (do not also add the category as a topic).

## Add a New Topic (Step-by-Step)

When you introduce a new topic (e.g. `redis`, `kafka`), it must be added to **both** locale files and then used consistently.

1. Pick a stable topic `id` (kebab-case), e.g. `spring-ai`
2. Add it to `public/data/topics.en.json`:
   - `id`: the same id
   - `name`: English display name (e.g. `Spring AI`)
   - `color`: pick from the allowed set (see checker’s `ALLOWED_TOPIC_COLORS`)
3. Add it to `public/data/topics.tr.json`:
   - `id`: the same id
   - `name`: Turkish display name (e.g. `Spring AI` or a localized equivalent)
   - `color`: **must match** the EN color
4. Use the topic in both `public/data/posts.en.json` and `public/data/posts.tr.json` entries (topic object must include `id/name/color`)
   - Do **not** use a category id (e.g. `programming`) as a topic.
5. Order each post's `topics[]` by relevance hierarchy: primary platform/technology first, directly related tools next, and broader supporting concepts last. Keep that order identical in both locales and in Markdown frontmatter/post index JSON. For example, list Kubernetes before Helm and Containerization for a Helm-on-Kubernetes tutorial.
6. Check each post's complete topic list and ensure no two co-occurring topics share a color. Colors can repeat in separate posts. Keep each topic's canonical color identical across locales and all references; if changing an existing topic color, update every reference to that topic.
7. Re-run the checker:
   - `node .agents/skills/blog-content-authoring/scripts/check-content.mjs`

### 4) Create Markdown files (en + tr)

Create two files:

- `content/posts/en/<slug>.md`
- `content/posts/tr/<slug>.md`

Frontmatter template (example):

```md
---
title: '...'
publishedDate: 'YYYY-MM-DD'
category:
  id: programming
  name: Programming
updatedDate: 'YYYY-MM-DD'
summary: '...'
thumbnail: '/images/<slug>-thumbnail.webp'
readingTime: '3 min read' # Note: computed in the app; optional/ignored as a source of truth
topics:
  - id: 'java'
    name: 'Java'
    color: 'red'
---
```

Notes:

- Keep `summary` short and scannable:
  - Recommended: **140–180 characters**
  - Hard limit: **≤ 200 characters**
- Keep `title` clean and SEO-friendly:
  - Avoid parentheses in titles (e.g. do **not** use “(Type-Safe Config + Profiles)”)
- `publishedDate` format: `YYYY-MM-DD` (e.g. `2026-02-03`)
- `updatedDate` format: `YYYY-MM-DD` and should be on/after `publishedDate`.
- `category` is required and must be an **object** with `id/name` (do not use a plain string category).
- `category.id`/`category.name` must match `public/data/categories.<locale>.json` for the current locale.
- `topics` entries must be **objects** (`id/name/color`). The `id` must exist in topic index JSON.
- Do not include the category as a topic (example: do **not** add `programming` under `topics` when `category.id = programming`).
- `readingTime` is computed automatically; you may keep it for consistency, but it is not a reliable source of truth.
- Content supports GitHub Flavored Markdown (tables/lists/code blocks).
- If you want tabbed blocks:

````md
<Tabs groupId="build-tool">
<TabItem value="maven" label="Maven">

```xml
...
```

</TabItem>
<TabItem value="gradle" label="Gradle">

```kts
...
```

</TabItem>
</Tabs>
````

Constraint:

- Use literal `value` and `label` attributes on each `<TabItem>`; `values` also accepts an array of literal `{label, value}` objects. `<Tabs>` supports literal `lazy` and `className` attributes. Arbitrary MDX expressions and imports are not executed. Use the same `groupId` and matching values to synchronize related blocks.
- Follow the [Code fence standard](#code-fence-standard-required) for language tags and filenames.

Link rule:

- Write internal links as `/posts/<id>` or `/topics/<id>`; the renderer will add the locale prefix automatically.

### 5) Update post index JSON (en + tr)

Add the new entry (same `id`) to both files:

- `public/data/posts.en.json`
- `public/data/posts.tr.json`

Entry template:

```json
{
  "id": "<slug>",
  "title": "...",
  "publishedDate": "YYYY-MM-DD",
  "updatedDate": "YYYY-MM-DD",
  "category": { "id": "programming", "name": "Programming" },
  "summary": "...",
  "thumbnail": "/images/<slug>-thumbnail.webp",
  "topics": [{ "id": "java", "name": "Java", "color": "red" }],
  "readingTimeMin": 3,
  "searchText": "normalized searchable text",
  "source": "blog"
}
```

Notes:

- `title/summary/topic.name` must be translated per locale (`en` vs `tr`).
- `category.name` must be translated per locale (`en` vs `tr`); `category.id` must remain stable across locales.
- `topics[].id` and `topics[].color` must remain the same across locales.
- Keep `category` separate from `topics`; do not duplicate the category in `topics[]`.
- Sorting is done at runtime by `publishedDate`; still, keeping JSON roughly **newest to oldest** is practical.
- `updatedDate` is used for SEO/RSS/Sitemap freshness (`dateModified`, `lastmod`, `atom:updated`).

### 6) Quick validation

This skill includes a content check script:

```bash
node .agents/skills/blog-content-authoring/scripts/check-content.mjs
```

To see a quick inventory of images referenced by posts:

```bash
node .agents/skills/blog-content-authoring/scripts/report-images.mjs
```

To standardize existing posts (headings/steps/prerequisites), run:

```bash
node .agents/skills/blog-content-authoring/scripts/standardize-posts.mjs --dry-run
node .agents/skills/blog-content-authoring/scripts/standardize-posts.mjs
```

To sync computed metadata (`readingTimeMin`, `searchText`, `updatedDate`) into post index JSON, run:

```bash
pnpm run sync:post-metadata
```

Then run the repo quality gates:

```bash
pnpm test
pnpm run lint
pnpm build
```

## Add a New Topic (Step-by-Step)

1. Choose a new topic `id` (kebab-case): `spring-ai`
2. Add it to both locale files:
   - `public/data/topics.en.json`
   - `public/data/topics.tr.json`
3. Template:

```json
{ "id": "spring-ai", "name": "Spring AI", "color": "orange" }
```

4. `color` must be one of:

`primary, secondary, success, info, warning, danger, light, dark, red, green, blue, orange, yellow, purple, gray, brown, pink, cyan`

5. Then add the same `id/name/color` to:
   - the Markdown frontmatter `topics` list
   - the post index JSON `topics` list
     for the relevant posts.
   - Keep category separate; do not duplicate the post category in `topics`.
6. Order post topics by relevance hierarchy (primary platform/technology, directly related tools, broader supporting concepts) and preserve the exact order across EN/TR Markdown and JSON. For example: Kubernetes before Helm before Containerization.
7. Ensure every post's co-occurring topics have distinct, visually distinguishable colors; reuse across unrelated posts is allowed. Keep a topic's color consistent across both locale indexes and every Markdown/JSON reference.

## Common Mistakes

- Adding only the Markdown file but not updating post index JSON (the post won’t appear in list/RSS/sitemap).
- Mismatched `id` vs filename (post index `id` != `<slug>.md`).
- Putting the thumbnail outside `public/images/` or referencing it with a path not starting with `/images/...`.
- Adding a topic in only one locale (topic pages/build become inconsistent).
- Adding the post category (e.g. `programming`) into `topics[]` as well (category and topics are separate fields).
- Using MDX expressions instead of literal `<TabItem>` attributes (expressions are not executed).
