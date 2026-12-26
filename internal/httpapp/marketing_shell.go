package httpapp

import (
	"html"
	"strings"
)

// renderPublicStart opens a server-rendered public page, up to and including
// its navigation. head holds the page's own title and metadata.
func renderPublicStart(head, appOrigin, currentPath string) string {
	links := []struct{ href, label string }{
		{"/evidence", "Evidence"},
		{"/guides", "Guides"},
		{strings.TrimRight(appOrigin, "/") + "/sign-in", "Sign in"},
	}
	var body strings.Builder
	body.WriteString(`<!doctype html><html lang="en"><head><meta charset="utf-8">` +
		`<meta name="viewport" content="width=device-width,initial-scale=1">` +
		`<meta name="theme-color" content="#eef1f4">` +
		`<link rel="icon" href="/favicon.svg" type="image/svg+xml">` + head +
		`<style>` + publicCSS + `</style></head><body>` +
		`<header class="bar"><a class="logo" href="/">Learnloom</a><nav aria-label="Main">`)
	for _, link := range links {
		current := ""
		if currentPath == link.href || strings.HasPrefix(currentPath, link.href+"/") {
			current = ` aria-current="page"`
		}
		body.WriteString(`<a href="` + html.EscapeString(link.href) + `"` + current + `>` + link.label + `</a>`)
	}
	body.WriteString(`</nav></header>`)
	return body.String()
}

// renderPublicEnd invites the reader to try a question and closes the page.
func renderPublicEnd() string {
	return `<section class="start"><h2>Try one question. You do not need an account.</h2><a class="button" href="/">Try it</a></section></main>` +
		`<footer class="foot"><span>Learnloom</span><nav aria-label="More">` +
		`<a href="/evidence">The evidence</a><a href="/guides">Guides</a><a href="/editorial-principles">How we write lessons</a>` +
		`<a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="mailto:support@learnloom.blog">Contact</a>` +
		`</nav></footer></body></html>`
}
