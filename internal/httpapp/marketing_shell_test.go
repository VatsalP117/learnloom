package httpapp

import (
	"strings"
	"testing"
)

func TestPublicPagesShareNavigation(t *testing.T) {
	t.Parallel()

	document := renderPublicStart("<title>Page</title>", "https://app.learnloom.blog/", "/guides/one") + renderPublicEnd()
	for _, expected := range []string{
		`<a class="logo" href="/">Learnloom</a>`,
		`href="/guides" aria-current="page"`,
		`href="https://app.learnloom.blog/sign-in"`,
		`href="/evidence"`,
		`href="/editorial-principles"`,
		`href="/privacy"`,
		`</body></html>`,
	} {
		if !strings.Contains(document, expected) {
			t.Fatalf("public page is missing %q", expected)
		}
	}
}
