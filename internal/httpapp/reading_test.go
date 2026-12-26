package httpapp

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/VatsalP117/learnloom/internal/domain"
	"github.com/VatsalP117/learnloom/internal/dossier"
	"github.com/VatsalP117/learnloom/internal/store"
)

func TestDecoratePublicGrowthShowsPathRelatedSharingAndAttributedCTA(t *testing.T) {
	t.Parallel()
	document := decoratePublicGrowth(
		"<html><body><main>Lesson</main></body></html>",
		domain.PersonalSite{DisplayName: "Alan"},
		store.PublicIssue{
			PublicID: "dossier-1", Title: "A useful lesson",
			NewsletterOutcome: "Make better evaluation decisions.",
			NewsletterTopic:   "AI evaluation", NewsletterPublicSlug: "ai-evaluation",
		},
		"https://alan.learnloom.blog/d/dossier-1/a-useful-lesson",
		[]store.PublicIssue{{
			PublicID: "dossier-2", PublicSlug: "next", Title: "The next lesson",
			CompletedAt: time.Date(2026, 8, 12, 0, 0, 0, 0, time.UTC),
		}},
	)
	for _, expected := range []string{
		"Make better evaluation decisions.",
		"The next lesson",
		"Share this lesson",
		"Get the next lesson by email",
		"each time Alan publishes",
		`method="post" action="/follow/dossier-1"`,
		"We send a link to confirm first",
		"/go/dossier-1/start",
		"/go/dossier-1/linkedin",
		"Start this subject",
		"private subject",
	} {
		if !strings.Contains(document, expected) {
			t.Fatalf("public growth surface missing %q", expected)
		}
	}
}

func TestPublicReferralFingerprintIsStableButDoesNotExposeCookie(t *testing.T) {
	t.Parallel()
	server := &Server{cfg: Config{CSRFSecret: strings.Repeat("s", 32)}}
	first := server.publicReferralFingerprint("visitor-cookie")
	second := server.publicReferralFingerprint("visitor-cookie")
	other := server.publicReferralFingerprint("another-cookie")
	if len(first) != 64 || first != second || first == other {
		t.Fatalf("unexpected referral fingerprints %q %q %q", first, second, other)
	}
	if strings.Contains(first, "visitor-cookie") {
		t.Fatal("referral fingerprint exposed the visitor cookie")
	}
}

func TestLikelyAutomatedVisitorExcludesBotsAndPreviews(t *testing.T) {
	t.Parallel()
	for _, userAgent := range []string{"", "Googlebot/2.1", "Slackbot-LinkExpanding", "HeadlessChrome"} {
		if !isLikelyAutomatedVisitor(userAgent) {
			t.Errorf("%q should be classified as automated", userAgent)
		}
	}
	if isLikelyAutomatedVisitor("Mozilla/5.0 Safari/605.1.15") {
		t.Fatal("normal browser was classified as automated")
	}
}

func TestPublicVisitorCookieIsSecureHttpOnlyAndSharedAcrossSubdomains(t *testing.T) {
	t.Parallel()
	server := &Server{cfg: Config{
		RootDomain: "learnloom.blog", CSRFSecret: strings.Repeat("s", 32),
	}}
	request := httptest.NewRequest(http.MethodGet, "https://maya.learnloom.blog/d/id/slug", nil)
	request.RemoteAddr = "203.0.113.10:443"
	response := httptest.NewRecorder()
	fingerprint := server.publicVisitorFingerprint(response, request)
	if len(fingerprint) != 64 {
		t.Fatalf("fingerprint length = %d", len(fingerprint))
	}
	cookie := response.Header().Get("Set-Cookie")
	for _, expected := range []string{"ll_public_ref=", "Domain=learnloom.blog", "HttpOnly", "Secure", "SameSite=Lax"} {
		if !strings.Contains(cookie, expected) {
			t.Fatalf("visitor cookie missing %q: %s", expected, cookie)
		}
	}
}

func TestRenderIssueCardsUsesPublicRouteAndEscapesContent(t *testing.T) {
	t.Parallel()

	output := renderIssueCards([]store.PublicIssue{{
		PublicID:       "dossier-123",
		PublicSlug:     "patient-learning",
		Title:          `Patient <learning>`,
		NewsletterName: `Systems & society`,
		CompletedAt:    time.Date(2026, time.July, 27, 9, 30, 0, 0, time.UTC),
	}})

	for _, expected := range []string{
		`href="/d/dossier-123/patient-learning"`,
		`Patient &lt;learning&gt;`,
		`Systems &amp; society`,
		`datetime="2026-07-27T09:30:00Z"`,
		`27 Jul 2026`,
	} {
		if !strings.Contains(output, expected) {
			t.Fatalf("renderIssueCards() missing %q in %s", expected, output)
		}
	}
}

func TestDecoratePublicDossierUpgradesStoredArtifact(t *testing.T) {
	t.Parallel()

	document := `<!doctype html><html><head><title>Stored</title></head>` +
		`<body style="margin:0;background:#f5f5f4;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">` +
		`<main><div>Lesson</div></main></body></html>`
	site := domain.PersonalSite{DisplayName: `Vatsal & Co`}
	issue := store.PublicIssue{
		NewsletterName:       `Cities < rivers`,
		NewsletterPublicSlug: `cities-and-rivers`,
	}

	output := decoratePublicDossier(document, site, issue)

	for _, expected := range []string{
		`<style>` + readingArticleCSS + `</style></head>`,
		`<body class="public-dossier">`,
		`Vatsal &amp; Co`,
		`href="/topics/cities-and-rivers"`,
		`Cities &lt; rivers`,
	} {
		if !strings.Contains(output, expected) {
			t.Fatalf("decoratePublicDossier() missing %q", expected)
		}
	}
	if strings.Contains(output, `background:#f5f5f4`) {
		t.Fatal("decoratePublicDossier() left the legacy body styles in place")
	}
}

func TestReadingEmptyEscapesCopy(t *testing.T) {
	t.Parallel()

	output := renderReadingEmpty(`Nothing <yet>`, `Wait & see`)
	if !strings.Contains(output, `Nothing &lt;yet&gt;`) ||
		!strings.Contains(output, `Wait &amp; see`) {
		t.Fatalf("renderReadingEmpty() did not escape content: %s", output)
	}
}

func TestReadingNotFoundUsesBrandedResponsiveDocument(t *testing.T) {
	t.Parallel()

	request := httptest.NewRequest(http.MethodGet, "https://missing.learnloom.blog/", nil)
	response := httptest.NewRecorder()
	(&Server{}).readingNotFound(response, request)

	if response.Code != http.StatusNotFound {
		t.Fatalf("readingNotFound() status = %d", response.Code)
	}
	if got := response.Header().Get("X-Robots-Tag"); got != "noindex, follow" {
		t.Fatalf("readingNotFound() robots header = %q", got)
	}
	for _, expected := range []string{
		`name="viewport"`,
		`class="not-found"`,
		`There is no page here.`,
		`https://learnloom.blog`,
	} {
		if !strings.Contains(response.Body.String(), expected) {
			t.Fatalf("readingNotFound() missing %q", expected)
		}
	}
}

func TestReadingIndexabilityHeaders(t *testing.T) {
	t.Parallel()
	server := &Server{}

	indexable := httptest.NewRecorder()
	server.applyReadingHeaders(indexable, true)
	if got := indexable.Header().Get("X-Robots-Tag"); got != "index, follow" {
		t.Fatalf("indexable robots header = %q", got)
	}

	empty := httptest.NewRecorder()
	server.applyReadingHeaders(empty, false)
	if got := empty.Header().Get("X-Robots-Tag"); got != "noindex, follow" {
		t.Fatalf("empty robots header = %q", got)
	}
}

func TestEmptySitemapContainsNoIndexableURLs(t *testing.T) {
	t.Parallel()
	request := httptest.NewRequest(http.MethodGet, "https://maya.learnloom.blog/sitemap.xml", nil)
	response := httptest.NewRecorder()

	writeEmptySitemap(response, request)

	if response.Code != http.StatusOK {
		t.Fatalf("status = %d", response.Code)
	}
	if strings.Contains(response.Body.String(), "<url>") ||
		!strings.Contains(response.Body.String(), "<urlset") {
		t.Fatalf("unexpected empty sitemap: %s", response.Body.String())
	}
}

func TestPersonalRobotsAdvertisesSitemapOnlyAfterIndexingOptIn(t *testing.T) {
	t.Parallel()
	request := httptest.NewRequest(http.MethodGet, "https://maya.learnloom.blog/robots.txt", nil)

	disabled := httptest.NewRecorder()
	renderPersonalRobots(
		disabled,
		request,
		domain.PersonalSite{SearchIndexing: false},
		"https://maya.learnloom.blog",
	)
	if strings.Contains(disabled.Body.String(), "Sitemap:") {
		t.Fatalf("disabled robots advertised a sitemap: %s", disabled.Body.String())
	}

	enabled := httptest.NewRecorder()
	renderPersonalRobots(
		enabled,
		request,
		domain.PersonalSite{SearchIndexing: true},
		"https://maya.learnloom.blog",
	)
	if !strings.Contains(
		enabled.Body.String(),
		"Sitemap: https://maya.learnloom.blog/sitemap.xml",
	) {
		t.Fatalf("enabled robots omitted the sitemap: %s", enabled.Body.String())
	}
}

func TestRenderHomeHeroShowsEscapedIdentityAndPublicCounts(t *testing.T) {
	t.Parallel()

	output := renderHomeHero(domain.PersonalSite{
		DisplayName: "Maya & Co",
		Description: "Cities, <systems>, and evidence.",
	}, 3, 12)

	for _, expected := range []string{
		`<h1>Maya &amp; Co</h1>`,
		`Cities, &lt;systems&gt;, and evidence.`,
		`3 subjects, 12 lessons`,
	} {
		if !strings.Contains(output, expected) {
			t.Fatalf("renderHomeHero() missing %q in %s", expected, output)
		}
	}
	if strings.Contains(output, "Maya & Co") || strings.Contains(output, "<systems>") {
		t.Fatal("renderHomeHero() rendered unescaped site fields")
	}
}

func TestRenderHomeHeroFallsBackToDescriptionWhenAbsent(t *testing.T) {
	t.Parallel()

	output := renderHomeHero(domain.PersonalSite{DisplayName: "Maya"}, 0, 0)
	if !strings.Contains(output, "Lessons Maya is reading.") {
		t.Fatalf("renderHomeHero() description fallback missing: %s", output)
	}
}

func TestRenderReadingHeaderAndFooterEscapeSiteFields(t *testing.T) {
	t.Parallel()

	header := renderReadingHeader(domain.PersonalSite{DisplayName: `Ada <Lovelace> & Co`}, "home")
	for _, expected := range []string{
		`class="skip-link" href="#main-content"`,
		`<a class="logo" href="/">Ada &lt;Lovelace&gt; &amp; Co</a>`,
		`href="/#topics"`,
		`href="/#latest"`,
		`<nav aria-label="Site">`,
	} {
		if !strings.Contains(header, expected) {
			t.Fatalf("renderReadingHeader() missing %q in %s", expected, header)
		}
	}

	footer := renderReadingFooter(domain.PersonalSite{
		DisplayName: `Ada <Lovelace>`,
	})
	for _, expected := range []string{
		`Ada &lt;Lovelace&gt;`,
		`Made with Learnloom`,
	} {
		if !strings.Contains(footer, expected) {
			t.Fatalf("renderReadingFooter() missing %q in %s", expected, footer)
		}
	}
	if strings.Contains(footer, "<Lovelace>") {
		t.Fatal("renderReadingFooter() rendered an unescaped name")
	}
}

func TestReadingSheetsLoadOnlyOurOwnFont(t *testing.T) {
	t.Parallel()

	for name, sheet := range map[string]string{
		"readingCSS":        readingCSS,
		"readingArticleCSS": readingArticleCSS,
	} {
		if strings.Count(sheet, "url(") != 1 || !strings.Contains(sheet, `url("`+fontPath+`")`) {
			t.Fatalf("%s loads something other than %s", name, fontPath)
		}
		for _, forbidden := range []string{"@import", "http:", "https:", "javascript:"} {
			if strings.Contains(sheet, forbidden) {
				t.Fatalf("%s contains %q", name, forbidden)
			}
		}
	}
}

func TestPersonalSiteServesItsFont(t *testing.T) {
	t.Parallel()

	server := &Server{cfg: Config{Static: fstest.MapFS{
		strings.TrimPrefix(fontPath, "/"): &fstest.MapFile{Data: []byte("font")},
	}}}
	request := httptest.NewRequest(http.MethodGet, "https://maya.learnloom.blog"+fontPath, nil)
	response := httptest.NewRecorder()
	server.handleReading(response, request, RequestHost{Hostname: "maya.learnloom.blog", Username: "maya"})
	if response.Code != http.StatusOK || response.Body.String() != "font" {
		t.Fatalf("font response = %d %q", response.Code, response.Body.String())
	}
}

func TestStoredLessonsOfEveryAgeGetTheSiteStyles(t *testing.T) {
	t.Parallel()

	current := dossier.RenderHTML(domain.Dossier{Title: "A lesson"}, "")
	output := decoratePublicDossier(current, domain.PersonalSite{DisplayName: "Maya"}, store.PublicIssue{})
	if !strings.Contains(output, `<body class="public-dossier">`) || strings.Contains(output, dossier.HTMLBodyTag) {
		t.Fatalf("a newly written lesson kept its email body: %s", output[:400])
	}
}
