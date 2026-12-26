package httpapp

import (
	"html"
	"strings"
	"testing"
)

func TestAuthorityPageCatalogRendersSubstantiveCanonicalArticles(t *testing.T) {
	t.Parallel()

	seen := map[string]bool{}
	for _, page := range authorityPages {
		if page.Path == "" || page.SchemaType == "" || page.Title == "" ||
			page.Description == "" || page.Lead == "" ||
			len(page.Sections) < 2 || len(page.Takeaways) < 3 {
			t.Fatalf("authority page is incomplete: %#v", page)
		}
		if seen[page.Path] {
			t.Fatalf("duplicate authority path %q", page.Path)
		}
		seen[page.Path] = true

		for _, path := range page.Related {
			if _, ok := authorityPageForPath(path); !ok {
				t.Fatalf("%s has unresolved related page %q", page.Path, path)
			}
		}
		for _, reference := range page.References {
			if reference.Title == "" || reference.Citation == "" ||
				!strings.HasPrefix(reference.URL, "https://") {
				t.Fatalf("%s has invalid reference %#v", page.Path, reference)
			}
		}

		canonical := "https://learnloom.blog" + page.Path
		document := renderAuthorityDocument(
			page,
			canonical,
			"https://app.learnloom.blog",
		)
		for _, expected := range []string{
			`<html lang="en">`,
			`<article class="page">`,
			`<h1>` + html.EscapeString(page.Title) + `</h1>`,
			`rel="canonical" href="` + canonical + `"`,
			`"@type":"` + page.SchemaType + `"`,
			`href="https://app.learnloom.blog/sign-in"`,
		} {
			if !strings.Contains(document, expected) {
				t.Fatalf("%s missing %q", page.Path, expected)
			}
		}
		if page.SchemaType == "Article" &&
			!strings.Contains(document, `property="og:type" content="article"`) {
			t.Fatalf("%s should use the article Open Graph type", page.Path)
		}
		if len(page.References) > 0 &&
			(!strings.Contains(document, "<h2>Studies</h2>") ||
				!strings.Contains(document, `"citation":[`)) {
			t.Fatalf("%s does not expose references in HTML and Article data", page.Path)
		}
	}
}

func TestEvidencePageStatesItsLimits(t *testing.T) {
	t.Parallel()

	page, ok := authorityPageForPath("/evidence")
	if !ok {
		t.Fatal("the evidence page is missing")
	}
	findings := 0
	for _, section := range page.Sections {
		for _, paragraph := range section.Paragraphs {
			if strings.HasPrefix(paragraph, "The limit: ") {
				findings++
			}
		}
	}
	if findings != len(page.References) {
		t.Fatalf("%d findings state a limit, but %d studies are listed", findings, len(page.References))
	}
	document := renderAuthorityDocument(page, "https://learnloom.blog/evidence", "https://app.learnloom.blog")
	for _, expected := range []string{"None of them tested Learnloom.", "We do not know yet whether Learnloom is faster", `"datePublished":"2026-12-26"`} {
		if !strings.Contains(document, expected) {
			t.Fatalf("the evidence page is missing %q", expected)
		}
	}
}
