package httpapp

import (
	"encoding/json"
	"fmt"
	"html"
	"net/http"
	"regexp"
	"strings"
)

var (
	titleTagPattern         = regexp.MustCompile(`(?i)<title[^>]*>[^<]*</title>`)
	metaDescriptionPattern  = regexp.MustCompile(`(?i)<meta\s+name=["']description["'][^>]*>`)
	canonicalLinkTagPattern = regexp.MustCompile(`(?i)<link\s+rel=["']canonical["'][^>]*>`)
	managedSEOBlockPattern  = regexp.MustCompile(`(?s)<!-- learnloom-seo:start -->.*?<!-- learnloom-seo:end -->`)
)

type legalPage struct {
	Path        string
	Title       string
	Description string
	H1          string
}

// legalPages are crawlable even though they must never be indexed. The server
// decorates the shared SPA shell with path-specific metadata and a visible
// static fallback so crawlers and non-JS clients see what each page is about.
var legalPages = []legalPage{
	{
		Path:        "/privacy",
		Title:       "Privacy Policy | Learnloom",
		Description: "Learn how Learnloom handles your account, the answers you write, your reading and technical information, and the choices available to you.",
		H1:          "Privacy Policy",
	},
	{
		Path:        "/terms",
		Title:       "Terms of Service | Learnloom",
		Description: "Read the terms governing Learnloom accounts, practice, reading, publishing, the free beta, acceptable use, and service availability.",
		H1:          "Terms of Service",
	},
}

func legalPageForPath(path string) (legalPage, bool) {
	for _, page := range legalPages {
		if page.Path == path {
			return page, true
		}
	}
	return legalPage{}, false
}

// retiredPages lists marketing pages from before the relaunch. Their addresses
// were indexed, so they lead to the closest page that is still true.
var retiredPages = map[string]string{
	"/solutions":                                      "/",
	"/solutions/remember-what-you-read":               "/guides/how-to-remember-what-you-read",
	"/solutions/keep-up-with-your-field":              "/guides/how-to-keep-up-with-your-field",
	"/solutions/build-a-personal-learning-curriculum": "/guides/how-to-build-a-personal-learning-system",
	"/solutions/turn-information-into-understanding":  "/",
	"/product/ai-learning-assistant":                  "/",
	"/product/trusted-source-learning":                "/editorial-principles",
	"/compare/ai-summaries":                           "/evidence",
	"/how-learnloom-works":                            "/",
}

func (s *Server) renderApexRobots(
	response http.ResponseWriter,
	request *http.Request,
) {
	response.Header().Set("Content-Type", "text/plain; charset=utf-8")
	response.Header().Set("Cache-Control", "public, max-age=300")
	if request.Method != http.MethodHead {
		fmt.Fprintf(
			response,
			"User-agent: *\nAllow: /\nSitemap: %s/sitemap.xml\n",
			strings.TrimRight(s.cfg.ApexOrigin, "/"),
		)
	}
}

func (s *Server) renderApexSitemap(
	response http.ResponseWriter,
	request *http.Request,
) {
	origin := strings.TrimRight(s.cfg.ApexOrigin, "/")
	locations := []string{origin + "/"}
	for _, page := range authorityPages {
		locations = append(locations, origin+page.Path)
	}
	if len(s.cfg.FeaturedSites) > 0 {
		examples, err := s.loadFeaturedExamples(request.Context())
		if err != nil {
			if s.logger != nil {
				s.logger.WarnContext(request.Context(), "load featured examples for sitemap", "error", err)
			}
		} else if len(examples) > 0 {
			locations = append(locations, origin+"/examples")
		}
	}
	var body strings.Builder
	body.WriteString(`<?xml version="1.0" encoding="UTF-8"?>`)
	body.WriteString(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`)
	for _, location := range locations {
		body.WriteString("<url><loc>" + html.EscapeString(location) + "</loc></url>")
	}
	body.WriteString("</urlset>")
	response.Header().Set("Content-Type", "application/xml; charset=utf-8")
	response.Header().Set("Cache-Control", "public, max-age=300")
	if request.Method != http.MethodHead {
		_, _ = response.Write([]byte(body.String()))
	}
}

// renderSocialMetadata emits the canonical, Open Graph, and Twitter head
// metadata. It deliberately excludes <title> and the description meta tag so
// it can be injected into documents whose base title/description were already
// normalized without duplicating them.
func renderSocialMetadata(title, description, canonical, apexOrigin string) string {
	return `<link rel="canonical" href="` + html.EscapeString(canonical) + `">` +
		`<meta property="og:type" content="website">` +
		`<meta property="og:site_name" content="Learnloom">` +
		`<meta property="og:title" content="` + html.EscapeString(title) + `">` +
		`<meta property="og:description" content="` + html.EscapeString(description) + `">` +
		`<meta property="og:url" content="` + html.EscapeString(canonical) + `">` +
		renderSocialImageMetadata(apexOrigin) +
		`<meta name="twitter:title" content="` + html.EscapeString(title) + `">` +
		`<meta name="twitter:description" content="` + html.EscapeString(description) + `">`
}

func renderSchemaMetadata(description, canonical string) string {
	schema := map[string]any{
		"@context": "https://schema.org",
		"@graph": []any{
			map[string]any{
				"@type": "Organization",
				"@id":   "https://learnloom.blog/#organization",
				"name":  "Learnloom",
				"url":   "https://learnloom.blog/",
			},
			map[string]any{
				"@type":               "SoftwareApplication",
				"@id":                 "https://learnloom.blog/#application",
				"name":                "Learnloom",
				"applicationCategory": "EducationalApplication",
				"operatingSystem":     "Web",
				"url":                 canonical,
				"description":         description,
				"publisher": map[string]any{
					"@id": "https://learnloom.blog/#organization",
				},
			},
		},
	}
	encoded, _ := json.Marshal(schema)
	return `<script type="application/ld+json">` + string(encoded) + `</script>`
}

// decorateMarketingIndex makes the marketing document independently usable
// with stable title, description, canonical, Open Graph, Twitter, and schema
// metadata. Normalization is structural rather than tied to obsolete copy, so
// title/description drift in the source document cannot break or duplicate
// the output: exactly one <title>, one meta description, one canonical, and
// one social/schema block are always guaranteed.
func decorateMarketingIndex(body []byte, apexOrigin string) []byte {
	const title = "Learnloom | Everything got faster. Except learning."
	const description = "Learnloom finds the one thing you have wrong, fixes only that, and checks that you still know it a month later. Try a question without an account."
	canonical := strings.TrimRight(apexOrigin, "/") + "/"
	return decorateSharedIndex(body, title, description, canonical, apexOrigin)
}

// decorateSharedIndex guarantees exactly one <title> and exactly one
// <meta name="description"> in the document, drops any pre-existing canonical
// link, and injects canonical/Open Graph/Twitter/schema metadata exactly once
// before </head>.
func decorateSharedIndex(body []byte, title, description, canonical, apexOrigin string) []byte {
	document := managedSEOBlockPattern.ReplaceAllString(string(body), "")
	document = ensureSingleTitle(document, title)
	document = ensureSingleMetaDescription(document, description)
	document = replaceHeadTags(document, canonicalLinkTagPattern, "")
	metadata := `<!-- learnloom-seo:start -->` +
		renderSocialMetadata(title, description, canonical, apexOrigin) +
		renderSchemaMetadata(description, canonical) +
		`<!-- learnloom-seo:end -->`
	return []byte(injectMetadata(document, metadata))
}

// decorateLegalIndex decorates the shared SPA index for noindex legal pages:
// path-specific title, description, self-canonical, Open Graph and Twitter
// metadata, plus a minimal visible fallback inside #root (containing the
// correct H1 and summary) that React replaces on hydration.
func decorateLegalIndex(body []byte, page legalPage, apexOrigin string) []byte {
	canonical := strings.TrimRight(apexOrigin, "/") + page.Path
	document := managedSEOBlockPattern.ReplaceAllString(string(body), "")
	document = ensureSingleTitle(document, page.Title)
	document = ensureSingleMetaDescription(document, page.Description)
	document = replaceHeadTags(document, canonicalLinkTagPattern, "")
	metadata := `<!-- learnloom-seo:start -->` +
		renderSocialMetadata(page.Title, page.Description, canonical, apexOrigin) +
		`<!-- learnloom-seo:end -->`
	document = injectMetadata(document, metadata)
	return []byte(ensureRootFallback(document, page.H1, page.Description))
}

// replaceHeadTags replaces the first tag matching pattern with replacement
// and drops every further match, guaranteeing at most a single replacement in
// the output. It leaves the document untouched when nothing matches.
func replaceHeadTags(document string, pattern *regexp.Regexp, replacement string) string {
	matches := pattern.FindAllStringIndex(document, -1)
	if len(matches) == 0 {
		return document
	}
	var builder strings.Builder
	builder.Grow(len(document) + len(replacement))
	builder.WriteString(document[:matches[0][0]])
	builder.WriteString(replacement)
	cursor := matches[0][1]
	for _, match := range matches[1:] {
		builder.WriteString(document[cursor:match[0]])
		cursor = match[1]
	}
	builder.WriteString(document[cursor:])
	return builder.String()
}

func ensureSingleTitle(document, title string) string {
	replacement := "<title>" + html.EscapeString(title) + "</title>"
	document = replaceHeadTags(document, titleTagPattern, replacement)
	if titleTagPattern.MatchString(document) {
		return document
	}
	return injectMetadata(document, replacement)
}

func ensureSingleMetaDescription(document, description string) string {
	replacement := `<meta name="description" content="` + html.EscapeString(description) + `">`
	document = replaceHeadTags(document, metaDescriptionPattern, replacement)
	if metaDescriptionPattern.MatchString(document) {
		return document
	}
	return injectMetadata(document, replacement)
}

// injectMetadata inserts metadata immediately before </head>, appending to the
// document when the source has no head close tag.
func injectMetadata(document, metadata string) string {
	if strings.Contains(document, "</head>") {
		return strings.Replace(document, "</head>", metadata+"</head>", 1)
	}
	return document + metadata
}

// ensureRootFallback inserts a visible static H1 and summary into the React
// container so crawlers that do not execute JavaScript still see meaningful
// content. React replaces the children of #root on hydration.
func ensureRootFallback(document, heading, summary string) string {
	fallback := `<h1>` + html.EscapeString(heading) + `</h1>` +
		`<p>` + html.EscapeString(summary) + `</p>`
	const rootMarker = `<div id="root">`
	if strings.Contains(document, rootMarker) {
		return strings.Replace(document, rootMarker, rootMarker+fallback, 1)
	}
	return strings.Replace(document, "</body>", "<main>"+fallback+"</main></body>", 1)
}

// publicCSS gives the server-rendered pages the look of web/src/practice/loom.css.
const publicCSS = `
@font-face{font-family:Geist;font-style:normal;font-weight:100 900;font-display:swap;src:url("/assets/fonts/geist-latin.woff2") format("woff2")}
:root{--ink:#1d2460;--soft:#5a6090;--cloth:#eef1f4;--sheet:#fbfcfd;--line:#cfd5e1}
*{box-sizing:border-box}
body{min-width:320px;margin:0;padding:0 clamp(20px,5vw,72px);background:var(--cloth);color:var(--ink);font:400 18px/1.5 Geist,ui-sans-serif,system-ui,sans-serif;letter-spacing:-.01em;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration-color:var(--line);text-decoration-thickness:1px;text-underline-offset:5px}
a:hover{text-decoration-color:currentColor}
:focus-visible{outline:2px solid var(--ink);outline-offset:4px;border-radius:4px}
h1,h2,h3,p,ul,ol{margin:0;padding:0}
h1{max-width:15em;font-size:clamp(38px,5vw,64px);font-weight:400;line-height:1.05;letter-spacing:-.045em;text-wrap:balance}
h2{text-wrap:balance;font-size:clamp(24px,2.5vw,31px);font-weight:500;line-height:1.2;letter-spacing:-.03em}
.bar,.foot,main{max-width:1200px;margin:0 auto}
.bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0 24px;min-height:92px;font-size:17px}
.bar nav,.foot nav{display:flex;flex-wrap:wrap;gap:0 26px}
.bar a{padding:10px 0;color:var(--soft);text-decoration:none}
.bar a:hover,.bar a[aria-current]{color:var(--ink)}
.bar a[aria-current]{font-weight:500}
.bar .logo{color:var(--ink);font-size:21px;font-weight:600;letter-spacing:-.04em}
.lead{max-width:34em;margin-top:22px;color:var(--soft);font-size:21px;line-height:1.45}
.page{padding:clamp(12px,5vh,56px) 0 0}
.columns{display:grid;grid-template-columns:minmax(0,40em) minmax(0,280px);justify-content:space-between;gap:56px;margin-top:clamp(40px,7vh,72px)}
.text section+section{margin-top:44px}
.text p,.text ul,.text ol{margin-top:14px;font-size:19px;line-height:1.6}
.text ul,.text ol{display:grid;gap:8px;padding-left:22px}
.text li span{display:block;color:var(--soft);font-size:16px}
.short{align-self:start;padding-top:18px;border-top:1px solid var(--line)}
.short h2,.more h2{font-size:18px;font-weight:600;letter-spacing:-.015em}
.short ul{display:grid;gap:12px;margin-top:12px;list-style:none;color:var(--soft);font-size:17px}
.more{max-width:40em;margin-top:64px}
.more a{display:block;padding:13px 0;border-bottom:1px solid var(--line);text-decoration:none}
.more a:hover{text-decoration:underline}
.start{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:24px 48px;margin-top:clamp(64px,11vh,112px);padding:36px clamp(22px,3vw,40px);border-radius:12px;background:var(--sheet)}
.start h2{max-width:20em;font-weight:400}
.button{display:inline-block;padding:13px 24px;border-radius:8px;background:var(--ink);color:var(--sheet);font-weight:500;text-decoration:none;white-space:nowrap}
.button:hover{background:#2b3580}
.foot{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:12px 32px;margin-top:clamp(56px,9vh,96px);padding:28px 0 44px;border-top:1px solid var(--line);color:var(--soft);font-size:16px}
.foot a{padding:6px 0;text-decoration:none}
.foot a:hover{color:var(--ink)}
@media(max-width:820px){.bar{min-height:72px;padding:10px 0}.bar nav{gap:0 18px;font-size:16px}.columns{grid-template-columns:minmax(0,1fr);gap:44px}.lead{font-size:19px}.text p,.text ul,.text ol{font-size:18px}}
`
