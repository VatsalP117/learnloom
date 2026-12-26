package httpapp

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/VatsalP117/learnloom/internal/domain"
	"github.com/VatsalP117/learnloom/internal/dossier"
	"github.com/VatsalP117/learnloom/internal/store"
	"github.com/google/uuid"
)

func (s *Server) handleReading(
	response http.ResponseWriter,
	request *http.Request,
	host RequestHost,
) {
	route := strings.Split(strings.Trim(request.URL.Path, "/"), "/")
	if request.Method == http.MethodPost {
		if len(route) == 2 && route[0] == "report" {
			s.handlePublicContentReport(response, request, host, route[1])
			return
		}
		if len(route) == 2 && route[0] == "follow" {
			s.handlePublicPathFollow(response, request, host, route[1])
			return
		}
	}
	if request.Method == http.MethodGet && len(route) == 3 && route[0] == "go" {
		s.handlePublicGrowthClick(response, request, host, route[1], route[2])
		return
	}
	if request.Method != http.MethodGet && request.Method != http.MethodHead {
		methodNotAllowed(response, http.MethodGet, http.MethodHead)
		return
	}
	if isFaviconPath(request.URL.Path) || request.URL.Path == fontPath {
		s.serveStatic(response, request, strings.TrimPrefix(request.URL.Path, "/"))
		return
	}
	site, err := s.store.GetPublicSite(request.Context(), host.Username)
	if err != nil {
		s.readingNotFound(response, request)
		return
	}
	origin := "https://" + host.Hostname
	switch request.URL.Path {
	case "/robots.txt":
		renderPersonalRobots(response, request, site, origin)
		return
	case "/sitemap.xml":
		s.renderSitemap(response, request, site, origin)
		return
	case "/":
		s.renderPublicHome(response, request, site, origin)
		return
	}
	if len(route) == 2 && route[0] == "topics" {
		s.renderPublicTopic(response, request, site, origin, route[1])
		return
	}
	if len(route) >= 2 && route[0] == "d" {
		s.renderPublicDossier(response, request, site, origin, route)
		return
	}
	s.readingNotFound(response, request)
}

func renderPersonalRobots(
	response http.ResponseWriter,
	request *http.Request,
	site domain.PersonalSite,
	origin string,
) {
	response.Header().Set("Content-Type", "text/plain; charset=utf-8")
	response.Header().Set("Cache-Control", "public, max-age=300")
	if request.Method != http.MethodHead {
		fmt.Fprint(response, "User-agent: *\nAllow: /\n")
		if site.SearchIndexing {
			fmt.Fprintf(response, "Sitemap: %s/sitemap.xml\n", origin)
		}
	}
}

func (s *Server) renderPublicHome(
	response http.ResponseWriter,
	request *http.Request,
	site domain.PersonalSite,
	origin string,
) {
	newsletters, err := s.store.ListPublicNewsletters(request.Context(), site.Username)
	if err != nil {
		s.internalError(response, request, err)
		return
	}
	issues, err := s.store.ListPublicIssues(request.Context(), site.Username, "", 24)
	if err != nil {
		s.internalError(response, request, err)
		return
	}
	streamCount := len(newsletters)
	dossierCount := 0
	for _, newsletter := range newsletters {
		dossierCount += newsletter.GeneratedCount
	}
	var topics strings.Builder
	for _, newsletter := range newsletters {
		fmt.Fprintf(
			&topics,
			`<a class="row" href="/topics/%s"><span><strong>%s</strong>`+
				`<span>%s</span></span><small>%s</small></a>`,
			url.PathEscape(newsletter.PublicSlug),
			html.EscapeString(newsletter.Name),
			html.EscapeString(newsletter.Topic),
			countLabel(newsletter.GeneratedCount, "lesson"),
		)
	}
	if len(newsletters) == 0 {
		topics.WriteString(renderReadingEmpty(
			"Nothing published yet.",
			"Subjects will be listed here once they are made public.",
		))
	}
	body := renderReadingHeader(site, "home") +
		`<main id="main-content">` + renderHomeHero(site, streamCount, dossierCount) +
		`<section class="group" id="topics"><h2>Subjects</h2>` + topics.String() + `</section>` +
		`<section class="group" id="latest"><h2>Latest lessons</h2>` + renderIssueCards(issues) + `</section></main>` +
		renderReadingFooter(site)
	s.sendReadingPage(
		response,
		request,
		site.DisplayName,
		readingDescription(site),
		origin,
		body,
		site.SearchIndexing && len(issues) > 0,
	)
}

func (s *Server) renderPublicTopic(
	response http.ResponseWriter,
	request *http.Request,
	site domain.PersonalSite,
	origin, slug string,
) {
	newsletters, err := s.store.ListPublicNewsletters(request.Context(), site.Username)
	if err != nil {
		s.internalError(response, request, err)
		return
	}
	var selected *store.PublicNewsletter
	for index := range newsletters {
		if newsletters[index].PublicSlug == slug {
			selected = &newsletters[index]
			break
		}
	}
	if selected == nil {
		s.readingNotFound(response, request)
		return
	}
	issues, err := s.store.ListPublicIssues(request.Context(), site.Username, slug, 100)
	if err != nil {
		s.internalError(response, request, err)
		return
	}
	body := renderReadingHeader(site, "topics") +
		`<main id="main-content"><header class="page"><h1>` + html.EscapeString(selected.Name) + `</h1>` +
		`<p class="lead">` + html.EscapeString(selected.Topic) + `</p></header>` +
		`<section class="group" id="lessons"><h2>` + countLabel(len(issues), "lesson") + `</h2>` +
		renderIssueCards(issues) + `</section></main>` +
		renderReadingFooter(site)
	s.sendReadingPage(
		response,
		request,
		selected.Name,
		selected.Topic,
		origin+"/topics/"+url.PathEscape(selected.PublicSlug),
		body,
		site.SearchIndexing && len(issues) > 0,
	)
}

func (s *Server) renderPublicDossier(
	response http.ResponseWriter,
	request *http.Request,
	site domain.PersonalSite,
	origin string,
	route []string,
) {
	issue, err := s.store.GetPublicIssue(request.Context(), site.Username, route[1])
	if err != nil {
		s.readingNotFound(response, request)
		return
	}
	canonicalPath := "/d/" + url.PathEscape(issue.PublicID) + "/" + url.PathEscape(issue.PublicSlug)
	if request.URL.Path != canonicalPath {
		http.Redirect(response, request, origin+canonicalPath, http.StatusPermanentRedirect)
		return
	}
	if request.Method == http.MethodGet && !isLikelyAutomatedVisitor(request.UserAgent()) {
		fingerprint := s.publicVisitorFingerprint(response, request)
		if err := s.store.RecordPublicGrowthEvent(
			request.Context(), site.Username, issue.PublicID,
			store.PublicGrowthView, "", fingerprint, time.Now().UTC(),
		); err != nil {
			s.logger.WarnContext(request.Context(), "record public Dossier view", "error", err)
		}
	}
	artifactValue, err := s.artifacts.Get(request.Context(), issue.ArtifactKey)
	if err != nil {
		s.internalError(response, request, err)
		return
	}
	related, err := s.store.ListRelatedPublicIssues(
		request.Context(), site.Username, issue.NewsletterID, issue.ID, 3,
	)
	if err != nil {
		s.internalError(response, request, err)
		return
	}
	canonical := origin + canonicalPath
	description := "A lesson with its sources, from " + issue.NewsletterName + "."
	metadata := renderPublicDossierMetadata(
		site,
		issue,
		canonical,
		origin,
		s.cfg.ApexOrigin,
		description,
	)
	document := strings.Replace(
		artifactValue.HTML,
		"</head>",
		`<link rel="canonical" href="`+html.EscapeString(canonical)+`">`+
			metadata+"</head>",
		1,
	)
	document = decoratePublicDossier(document, site, issue)
	document = decoratePublicGrowth(document, site, issue, canonical, related)
	corrections, err := s.store.ListPublicCorrections(request.Context(), issue.ID)
	if err != nil {
		s.internalError(response, request, err)
		return
	}
	document = decoratePublicModeration(document, issue, corrections)
	s.applyReadingHeaders(response, site.SearchIndexing)
	response.Header().Set("Cache-Control", "public, max-age=60, stale-while-revalidate=300")
	response.Header().Set("Content-Type", "text/html; charset=utf-8")
	if request.Method != http.MethodHead {
		_, _ = response.Write([]byte(document))
	}
}

func renderPublicDossierMetadata(
	site domain.PersonalSite,
	issue store.PublicIssue,
	canonical, authorOrigin, apexOrigin, description string,
) string {
	// PersonalSite and PublicIssue are the store's publication-safe projections.
	// Do not accept an account, artifact body, source excerpt, or draft issue here.
	articleSchema, _ := json.Marshal(map[string]any{
		"@context":         "https://schema.org",
		"@type":            "Article",
		"headline":         issue.Title,
		"description":      description,
		"datePublished":    issue.CompletedAt.Format(time.RFC3339),
		"dateModified":     issue.CompletedAt.Format(time.RFC3339),
		"mainEntityOfPage": canonical,
		"articleSection":   issue.NewsletterName,
		"author": map[string]any{
			"@type": "Person",
			"name":  site.DisplayName,
			"url":   authorOrigin,
		},
		"publisher": map[string]any{
			"@type": "Organization",
			"name":  "Learnloom",
			"url":   "https://learnloom.blog/",
		},
	})
	return `<meta name="description" content="` + html.EscapeString(description) + `">` +
		`<meta property="og:type" content="article">` +
		`<meta property="og:site_name" content="Learnloom">` +
		`<meta property="og:title" content="` + html.EscapeString(issue.Title) + `">` +
		`<meta property="og:description" content="` + html.EscapeString(description) + `">` +
		`<meta property="og:url" content="` + html.EscapeString(canonical) + `">` +
		`<meta property="article:published_time" content="` + issue.CompletedAt.Format(time.RFC3339) + `">` +
		renderSocialImageMetadata(apexOrigin) +
		`<meta name="twitter:title" content="` + html.EscapeString(issue.Title) + `">` +
		`<meta name="twitter:description" content="` + html.EscapeString(description) + `">` +
		`<script type="application/ld+json">` + string(articleSchema) + `</script>`
}

func (s *Server) renderSitemap(
	response http.ResponseWriter,
	request *http.Request,
	site domain.PersonalSite,
	origin string,
) {
	if !site.SearchIndexing {
		writeEmptySitemap(response, request)
		return
	}
	newsletters, err := s.store.ListPublicNewsletters(request.Context(), site.Username)
	if err != nil {
		s.internalError(response, request, err)
		return
	}
	issues, err := s.store.ListPublicIssues(request.Context(), site.Username, "", 49000)
	if err != nil {
		s.internalError(response, request, err)
		return
	}
	var locations []string
	if len(issues) > 0 {
		locations = append(locations, origin)
	}
	for _, newsletter := range newsletters {
		if newsletter.GeneratedCount > 0 {
			locations = append(locations, origin+"/topics/"+url.PathEscape(newsletter.PublicSlug))
		}
	}
	var body strings.Builder
	body.WriteString(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`)
	for _, location := range locations {
		body.WriteString("<url><loc>" + html.EscapeString(location) + "</loc></url>")
	}
	for _, issue := range issues {
		location := origin + "/d/" + url.PathEscape(issue.PublicID) + "/" + url.PathEscape(issue.PublicSlug)
		body.WriteString("<url><loc>" + html.EscapeString(location) + "</loc><lastmod>" +
			issue.CompletedAt.Format(time.RFC3339) + "</lastmod></url>")
	}
	body.WriteString("</urlset>")
	response.Header().Set("Content-Type", "application/xml; charset=utf-8")
	response.Header().Set("Cache-Control", "public, max-age=300")
	if request.Method != http.MethodHead {
		_, _ = response.Write([]byte(body.String()))
	}
}

func writeEmptySitemap(response http.ResponseWriter, request *http.Request) {
	response.Header().Set("Content-Type", "application/xml; charset=utf-8")
	response.Header().Set("Cache-Control", "public, max-age=300")
	if request.Method != http.MethodHead {
		_, _ = response.Write([]byte(
			`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>`,
		))
	}
}

func (s *Server) sendReadingPage(
	response http.ResponseWriter,
	request *http.Request,
	title, description, canonical, body string,
	indexable bool,
) {
	document := `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
		`<meta name="viewport" content="width=device-width,initial-scale=1">` +
		`<link rel="icon" href="/favicon.svg" type="image/svg+xml">` +
		`<title>` + html.EscapeString(title) + ` · Learnloom</title>` +
		`<meta name="description" content="` + html.EscapeString(description) + `">` +
		`<link rel="canonical" href="` + html.EscapeString(canonical) + `">` +
		`<meta property="og:type" content="website">` +
		`<meta property="og:site_name" content="Learnloom">` +
		`<meta property="og:title" content="` + html.EscapeString(title) + ` · Learnloom">` +
		`<meta property="og:description" content="` + html.EscapeString(description) + `">` +
		`<meta property="og:url" content="` + html.EscapeString(canonical) + `">` +
		renderSocialImageMetadata(s.cfg.ApexOrigin) +
		`<meta name="twitter:title" content="` + html.EscapeString(title) + ` · Learnloom">` +
		`<meta name="twitter:description" content="` + html.EscapeString(description) + `">` +
		`<style>` + readingCSS + `</style></head><body>` + body + `</body></html>`
	s.applyReadingHeaders(response, indexable)
	response.Header().Set("Content-Type", "text/html; charset=utf-8")
	response.Header().Set("Cache-Control", "public, max-age=60, stale-while-revalidate=300")
	if request.Method != http.MethodHead {
		_, _ = response.Write([]byte(document))
	}
}

func (s *Server) applyReadingHeaders(response http.ResponseWriter, indexable bool) {
	response.Header().Set(
		"Content-Security-Policy",
		"default-src 'none'; style-src 'unsafe-inline'; img-src 'self' https: data:; "+
			"font-src 'self'; base-uri 'none'; form-action 'self'; "+
			"frame-ancestors 'none'; object-src 'none'",
	)
	if indexable {
		response.Header().Set("X-Robots-Tag", "index, follow")
	} else {
		response.Header().Set("X-Robots-Tag", "noindex, follow")
	}
}

func (s *Server) readingNotFound(
	response http.ResponseWriter,
	request *http.Request,
) {
	s.applyReadingHeaders(response, false)
	response.Header().Set("Content-Type", "text/html; charset=utf-8")
	response.Header().Set("Cache-Control", "public, max-age=30")
	response.WriteHeader(http.StatusNotFound)
	if request.Method != http.MethodHead {
		_, _ = response.Write([]byte(`<!doctype html><html lang="en"><head><meta charset="utf-8">` +
			`<meta name="viewport" content="width=device-width,initial-scale=1">` +
			`<link rel="icon" href="/favicon.svg" type="image/svg+xml">` +
			`<title>Not found · Learnloom</title><style>` + readingCSS +
			`</style></head><body><main class="not-found" id="main-content">` +
			`<a class="skip-link" href="#main-content">Skip to content</a>` +
			`<h1>There is no page here.</h1>` +
			`<p class="lead">It may have been removed, or the address may be wrong.</p>` +
			`<a class="button" href="https://learnloom.blog">Go to Learnloom</a>` +
			`</main></body></html>`))
	}
}

func renderIssueCards(issues []store.PublicIssue) string {
	if len(issues) == 0 {
		return renderReadingEmpty(
			"No lessons yet.",
			"The first one will be listed here when it is published.",
		)
	}
	var result strings.Builder
	for _, issue := range issues {
		fmt.Fprintf(
			&result,
			`<a class="row" href="/d/%s/%s"><span><strong>%s</strong><span>%s</span></span>`+
				`<small><time datetime="%s">%s</time></small></a>`,
			url.PathEscape(issue.PublicID),
			url.PathEscape(issue.PublicSlug),
			html.EscapeString(issue.Title),
			html.EscapeString(issue.NewsletterName),
			issue.CompletedAt.Format(time.RFC3339),
			issue.CompletedAt.Format("2 Jan 2006"),
		)
	}
	return result.String()
}

func countLabel(count int, noun string) string {
	if count == 1 {
		return "1 " + noun
	}
	return fmt.Sprintf("%d %ss", count, noun)
}

func renderHomeHero(site domain.PersonalSite, subjectCount, lessonCount int) string {
	return `<header class="page"><h1>` + html.EscapeString(site.DisplayName) + `</h1>` +
		`<p class="lead">` + html.EscapeString(readingDescription(site)) + `</p>` +
		`<p class="count">` + countLabel(subjectCount, "subject") + `, ` +
		countLabel(lessonCount, "lesson") + `</p></header>`
}

func readingDescription(site domain.PersonalSite) string {
	return firstReadingText(site.Description, "Lessons "+site.DisplayName+" is reading.")
}

func renderReadingHeader(site domain.PersonalSite, current string) string {
	subjects := ""
	if current == "topics" {
		subjects = ` aria-current="true"`
	}
	return `<a class="skip-link" href="#main-content">Skip to content</a>` +
		`<header class="bar"><a class="logo" href="/">` + html.EscapeString(site.DisplayName) + `</a>` +
		`<nav aria-label="Site"><a href="/#topics"` + subjects + `>Subjects</a>` +
		`<a href="/#latest">Lessons</a></nav></header>`
}

func renderReadingFooter(site domain.PersonalSite) string {
	return `<footer class="foot"><span>` + html.EscapeString(site.DisplayName) + `</span>` +
		`<nav aria-label="About this site"><a href="https://learnloom.blog">Made with Learnloom</a></nav></footer>`
}

func renderReadingEmpty(title, description string) string {
	return `<p class="empty"><strong>` + html.EscapeString(title) + `</strong> ` +
		html.EscapeString(description) + `</p>`
}

func decoratePublicDossier(
	document string,
	site domain.PersonalSite,
	issue store.PublicIssue,
) string {
	document = strings.Replace(
		document,
		"</head>",
		`<link rel="icon" href="/favicon.svg" type="image/svg+xml"><style>`+readingArticleCSS+`</style></head>`,
		1,
	)
	if strings.Contains(document, `class="public-dossier"`) {
		return document
	}
	header := `<header class="article-header"><a class="article-brand" href="/">` +
		html.EscapeString(site.DisplayName) + `</a>` +
		`<a class="article-back" href="/topics/` +
		url.PathEscape(issue.NewsletterPublicSlug) + `">` +
		html.EscapeString(issue.NewsletterName) + `</a></header>`
	legacyBody := `<body style="margin:0;background:#f5f5f4;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">`
	neutralBody := `<body style="margin:0;background:#fff;color:#2e3238;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">`
	nativeBody := `<body style="margin:0;background:#fff;color:#2e3238;font-family:-apple-system,system-ui,'Segoe UI',sans-serif;font-size:16px;line-height:1.65">`
	loomBody := dossier.HTMLBodyTag
	for _, storedBody := range []string{loomBody, legacyBody, neutralBody, nativeBody} {
		if strings.Contains(document, storedBody) {
			return strings.Replace(
				document,
				storedBody,
				`<body class="public-dossier">`+header,
				1,
			)
		}
	}
	return strings.Replace(document, "<body>", `<body class="public-dossier">`+header, 1)
}

func decoratePublicGrowth(
	document string,
	site domain.PersonalSite,
	issue store.PublicIssue,
	canonical string,
	related []store.PublicIssue,
) string {
	var relatedHTML strings.Builder
	for _, item := range related {
		href := "/d/" + url.PathEscape(item.PublicID) + "/" + url.PathEscape(item.PublicSlug)
		fmt.Fprintf(
			&relatedHTML,
			`<a href="%s"><strong>%s</strong><small>%s</small></a>`,
			href,
			html.EscapeString(item.Title),
			html.EscapeString(item.CompletedAt.Format("2 Jan 2006")),
		)
	}
	if relatedHTML.Len() == 0 {
		relatedHTML.WriteString(`<p class="growth-empty">There are no other lessons in this subject yet.</p>`)
	}
	startURL := "/go/" + url.PathEscape(issue.PublicID) + "/start"
	panel := `<section class="public-growth" aria-label="More from this subject">` +
		`<div class="public-path-context"><h2>` + html.EscapeString(issue.NewsletterName) + `</h2>` +
		`<p>` + html.EscapeString(firstReadingText(issue.NewsletterOutcome, issue.NewsletterTopic)) + `</p>` +
		`<a href="/topics/` + url.PathEscape(issue.NewsletterPublicSlug) + `">See every lesson in this subject</a></div>` +
		`<div class="public-follow"><h2>Get the next lesson by email</h2>` +
		`<p>You get one email each time ` + html.EscapeString(site.DisplayName) + ` publishes a lesson in this subject.</p>` +
		`<form method="post" action="/follow/` + url.PathEscape(issue.PublicID) + `">` +
		`<label>Email address<input type="email" name="email" maxlength="320" autocomplete="email" required></label>` +
		`<label class="follow-honeypot" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>` +
		`<button type="submit">Send confirmation</button></form>` +
		`<small>We send a link to confirm first. Every email has an unsubscribe link.</small></div>` +
		`<div class="public-related"><h2>More lessons</h2>` + relatedHTML.String() + `</div>` +
		`<div class="public-share"><h2>Share this lesson</h2><p>` +
		`<a href="/go/` + url.PathEscape(issue.PublicID) + `/linkedin" rel="noreferrer">LinkedIn</a>` +
		`<a href="/go/` + url.PathEscape(issue.PublicID) + `/x" rel="noreferrer">X</a>` +
		`<a href="/go/` + url.PathEscape(issue.PublicID) + `/email">Email</a></p></div>` +
		`<div class="public-build"><h2>Read about this subject yourself</h2>` +
		`<p>Learnloom can start a private subject for you from the sources used in this lesson.</p>` +
		`<a href="` + html.EscapeString(startURL) + `">Start this subject</a></div></section>`
	return strings.Replace(document, "</body>", panel+"</body>", 1)
}

func (s *Server) handlePublicPathFollow(
	response http.ResponseWriter,
	request *http.Request,
	host RequestHost,
	publicID string,
) {
	expectedOrigin := "https://" + host.Hostname
	if origin := strings.TrimSuffix(request.Header.Get("Origin"), "/"); origin != expectedOrigin {
		writeProblem(response, http.StatusForbidden, "origin_rejected", "The follow origin is invalid.")
		return
	}
	request.Body = http.MaxBytesReader(response, request.Body, s.cfg.MaxRequestBodyBytes)
	if err := request.ParseForm(); err != nil || request.PostForm.Get("website") != "" {
		writeProblem(response, http.StatusBadRequest, "invalid_follow", "The follow request could not be read.")
		return
	}
	site, err := s.store.GetPublicSite(request.Context(), host.Username)
	if err != nil {
		s.readingNotFound(response, request)
		return
	}
	issue, err := s.store.GetPublicIssue(request.Context(), site.Username, publicID)
	if err != nil {
		s.readingNotFound(response, request)
		return
	}
	fingerprint := s.publicVisitorFingerprint(response, request)
	allowed, err := s.store.AllowRequest(
		request.Context(), fingerprint, "public-path-follow", time.Hour, 5, time.Now().UTC(),
	)
	if err != nil {
		s.internalError(response, request, err)
		return
	}
	if !allowed {
		writeProblem(response, http.StatusTooManyRequests, "rate_limited", "Please wait before requesting another confirmation.")
		return
	}
	if err := s.store.RequestPublicPathFollow(
		request.Context(), site.Username, issue.PublicID,
		request.PostForm.Get("email"), time.Now().UTC(),
	); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			s.readingNotFound(response, request)
			return
		}
		writeProblem(response, http.StatusBadRequest, "invalid_follow", "Enter a valid email address.")
		return
	}
	body := `<main id="main-content"><section class="report-thanks">` +
		`<h1>Check your email.</h1>` +
		`<p class="lead">We sent you a link to confirm. You get nothing else unless you click it.</p>` +
		`<a class="button" href="/d/` + url.PathEscape(issue.PublicID) + `/` + url.PathEscape(issue.PublicSlug) + `">Back to the lesson</a>` +
		`</section></main>`
	s.sendReadingPage(response, request, "Check your email", "We sent you a link to confirm.", expectedOrigin, body, false)
	response.Header().Set("Cache-Control", "private, no-store")
}

func (s *Server) handlePublicGrowthClick(
	response http.ResponseWriter,
	request *http.Request,
	host RequestHost,
	publicID, action string,
) {
	site, err := s.store.GetPublicSite(request.Context(), host.Username)
	if err != nil {
		s.readingNotFound(response, request)
		return
	}
	issue, err := s.store.GetPublicIssue(request.Context(), site.Username, publicID)
	if err != nil {
		s.readingNotFound(response, request)
		return
	}
	canonical := "https://" + host.Hostname + "/d/" + url.PathEscape(issue.PublicID) + "/" + url.PathEscape(issue.PublicSlug)
	event := store.PublicGrowthShare
	channel := action
	var destination string
	switch action {
	case "linkedin":
		destination = "https://www.linkedin.com/sharing/share-offsite/?url=" + url.QueryEscape(canonical)
	case "x":
		destination = "https://twitter.com/intent/tweet?text=" +
			url.QueryEscape(issue.Title+", a lesson on Learnloom") + "&url=" + url.QueryEscape(canonical)
	case "email":
		destination = "mailto:?subject=" + url.QueryEscape(issue.Title+", a lesson on Learnloom") +
			"&body=" + url.QueryEscape(canonical)
	case "start":
		event = store.PublicGrowthCTAClick
		channel = ""
		destination = strings.TrimRight(s.cfg.AppOrigin, "/") +
			"/sign-up?utm_source=public_dossier&utm_medium=referral&utm_campaign=build_path&source_dossier=" +
			url.QueryEscape(issue.PublicID)
	default:
		s.readingNotFound(response, request)
		return
	}
	fingerprint := s.publicVisitorFingerprint(response, request)
	if !isLikelyAutomatedVisitor(request.UserAgent()) {
		if err := s.store.RecordPublicGrowthEvent(
			request.Context(), site.Username, issue.PublicID,
			event, channel, fingerprint, time.Now().UTC(),
		); err != nil {
			s.logger.WarnContext(request.Context(), "record public growth click", "error", err)
		}
	}
	response.Header().Set("Cache-Control", "private, no-store")
	http.Redirect(response, request, destination, http.StatusFound)
}

const publicReferralCookie = "ll_public_ref"

// validPublicReferralCookieValue reports whether the referral cookie carries
// the exact 32-byte hex value the reading surface sets.
func validPublicReferralCookieValue(value string) bool {
	decoded, err := hex.DecodeString(strings.TrimSpace(value))
	return err == nil && len(decoded) == 32
}

func (s *Server) publicVisitorFingerprint(
	response http.ResponseWriter,
	request *http.Request,
) string {
	value := ""
	if cookie, err := request.Cookie(publicReferralCookie); err == nil {
		value = strings.TrimSpace(cookie.Value)
	}
	if !validPublicReferralCookieValue(value) {
		raw := make([]byte, 32)
		if _, err := rand.Read(raw); err != nil {
			raw = []byte(uuid.NewString() + uuid.NewString())[:32]
		}
		value = hex.EncodeToString(raw)
		http.SetCookie(response, &http.Cookie{
			Name: publicReferralCookie, Value: value, Path: "/",
			Domain: "." + s.cfg.RootDomain, MaxAge: 30 * 24 * 60 * 60,
			HttpOnly: true, Secure: true, SameSite: http.SameSiteLaxMode,
		})
	}
	return s.publicReferralFingerprint(value)
}

func (s *Server) publicReferralFingerprint(value string) string {
	mac := hmac.New(sha256.New, []byte(s.cfg.CSRFSecret))
	_, _ = mac.Write([]byte("learnloom-public-referral\x00" + value))
	return hex.EncodeToString(mac.Sum(nil))
}

func isLikelyAutomatedVisitor(userAgent string) bool {
	value := strings.ToLower(userAgent)
	for _, marker := range []string{"bot", "crawler", "spider", "preview", "slurp", "headless"} {
		if strings.Contains(value, marker) {
			return true
		}
	}
	return value == ""
}

// fontPath is the one asset a personal site loads besides its icon.
const fontPath = "/assets/fonts/geist-latin.woff2"

// readingCSS adds the few rules personal sites need on top of the public pages.
const readingCSS = publicCSS + `
.skip-link{position:fixed;z-index:100;top:8px;left:8px;padding:12px 18px;border-radius:8px;background:var(--ink);color:var(--sheet);transform:translateY(-160%)}
.skip-link:focus{transform:none}
.count{margin-top:18px;color:var(--soft)}
.group{margin-top:clamp(48px,8vh,84px);scroll-margin-top:24px}
.group h2{padding-bottom:16px;border-bottom:1px solid var(--line)}
.row{display:flex;align-items:baseline;justify-content:space-between;gap:8px 40px;padding:20px 0;border-bottom:1px solid var(--line);text-decoration:none}
.row>span{display:grid;gap:4px;min-width:0;max-width:44em}
.row strong{font-size:21px;font-weight:500;line-height:1.3;letter-spacing:-.02em;overflow-wrap:anywhere}
.row:hover strong{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:5px}
.row span span,.row small{color:var(--soft);font-size:17px}
.row small{flex:none}
.empty{padding:28px 0;color:var(--soft)}
.empty strong{color:var(--ink);font-weight:500}
.not-found,.report-thanks{max-width:760px;margin:0;padding:clamp(72px,18vh,180px) 0 72px}
.not-found .button,.report-thanks .button{margin-top:32px}
@media(max-width:580px){.row{display:grid}.row strong{font-size:20px}}
`

// readingArticleCSS restyles a stored lesson, which carries inline styles so it
// also works as an email. Those inline values are why it needs !important.
const readingArticleCSS = `
@font-face{font-family:Geist;font-style:normal;font-weight:100 900;font-display:swap;src:url("/assets/fonts/geist-latin.woff2") format("woff2")}
:root{color-scheme:light;--ink:#1d2460;--soft:#5a6090;--cloth:#eef1f4;--sheet:#fbfcfd;--line:#cfd5e1}
body.public-dossier{min-width:320px!important;margin:0!important;padding:0 clamp(20px,5vw,72px)!important;background:var(--cloth)!important;color:var(--ink)!important;font:400 18px/1.6 Geist,ui-sans-serif,system-ui,sans-serif!important;letter-spacing:-.01em;-webkit-font-smoothing:antialiased}
.public-dossier *{box-sizing:border-box}
.public-dossier :focus-visible{outline:2px solid var(--ink);outline-offset:4px;border-radius:4px}
.article-header{max-width:1200px;min-height:92px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0 32px;margin:0 auto}
.article-header a{padding:10px 0;text-decoration:none}
.article-brand{color:var(--ink);font-size:21px;font-weight:600;letter-spacing:-.04em}
.article-back{color:var(--soft);font-size:17px}
.article-back:hover{color:var(--ink)}
body.public-dossier>main{max-width:720px!important;margin:0 auto!important;padding:clamp(12px,4vh,40px) 0 64px!important}
body.public-dossier>main>div{padding:0!important;border:0!important;border-radius:0!important;background:transparent!important;box-shadow:none!important}
body.public-dossier>main>div>p:first-child{color:var(--soft)!important;font-size:17px!important;font-weight:400!important;letter-spacing:0!important;text-transform:none!important}
body.public-dossier main h1{font-size:clamp(34px,5vw,52px)!important;font-weight:400!important;line-height:1.08!important;letter-spacing:-.04em!important;text-wrap:balance}
body.public-dossier main h2,body.public-dossier main h3{font-size:25px!important;font-weight:500!important;line-height:1.25!important;letter-spacing:-.025em!important}
body.public-dossier main h4{font-size:19px!important;font-weight:600!important;letter-spacing:-.015em!important}
body.public-dossier main p,body.public-dossier main li{line-height:1.6!important;overflow-wrap:anywhere}
body.public-dossier hr{border-color:var(--line)!important}
body.public-dossier main a{color:var(--ink)!important;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:4px}
body.public-dossier code{padding:1px 5px!important;border-radius:4px!important;background:var(--sheet)!important;color:var(--ink)!important}
body.public-dossier main section[style]{border-color:var(--line)!important;border-radius:12px!important;background:var(--sheet)!important}
body.public-dossier main section[style] p{color:var(--ink)!important}
body.public-dossier main section[style] p:first-child{font-size:18px!important;font-weight:600!important;letter-spacing:-.015em!important;text-transform:none!important}
body.public-dossier main a[style*="background"]{border:0!important;border-radius:8px!important;background:var(--ink)!important;color:var(--sheet)!important;text-decoration:none!important}
.public-growth,.public-trust{max-width:720px;margin:0 auto}
.public-growth{display:grid;gap:44px;padding:44px 0;border-top:1px solid var(--line)}
.public-growth h2,.public-trust h2{margin:0;font-size:22px;font-weight:500;line-height:1.3;letter-spacing:-.025em}
.public-growth p{margin:8px 0 0;color:var(--soft)}
.public-growth a{color:var(--ink);text-decoration-color:var(--line);text-decoration-thickness:1px;text-underline-offset:5px}
.public-growth a:hover{text-decoration-color:currentColor}
.public-path-context>a{display:inline-block;padding:12px 0}
.public-follow form{display:flex;flex-wrap:wrap;align-items:end;gap:12px;margin-top:16px}
.public-follow label{flex:1 1 260px;font-size:17px}
.public-follow input,.public-trust select,.public-trust textarea{display:block;width:100%;min-height:48px;margin-top:6px;padding:11px 14px;border:1px solid #8b91b3;border-radius:8px;background:var(--sheet);color:var(--ink);font:inherit}
.public-growth button,.public-trust button{min-height:48px;padding:11px 22px;border:0;border-radius:8px;background:var(--ink);color:var(--sheet);font:inherit;font-weight:500;cursor:pointer}
.public-growth button:hover,.public-trust button:hover,.public-build a:hover{background:#2b3580}
.public-growth small,.public-trust small{display:block;margin-top:12px;color:var(--soft);font-size:16px}
.public-dossier .follow-honeypot,.public-dossier .report-honeypot{position:absolute!important;left:-10000px!important}
.public-related a{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:2px 24px;padding:14px 0;border-bottom:1px solid var(--line);text-decoration:none}
.public-related a:hover strong{text-decoration:underline}
.public-related strong{font-weight:500}
.public-related small{margin:0}
.public-share p{display:flex;gap:26px}
.public-share a{padding:8px 0}
.public-build a{display:inline-block;margin-top:18px;padding:13px 24px;border-radius:8px;background:var(--ink);color:var(--sheet);font-weight:500;text-decoration:none}
.public-trust{padding:28px 0 72px;border-top:1px solid var(--line)}
.public-corrections{padding-bottom:28px}
.public-corrections article{padding:16px 0;border-bottom:1px solid var(--line)}
.public-corrections p{margin:0}
.public-corrections time{color:var(--soft);font-size:16px}
.public-report summary{padding:10px 0;color:var(--soft);cursor:pointer}
.public-report form{display:grid;justify-items:start;gap:20px;margin-top:16px}
.public-report label{width:100%}
.public-report label span{color:var(--soft)}
@media(max-width:580px){.article-header{min-height:72px;padding:10px 0}body.public-dossier main h2,body.public-dossier main h3{font-size:23px!important}}
`

func firstReadingText(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}
