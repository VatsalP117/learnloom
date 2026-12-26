package httpapp

import (
	"context"
	"encoding/json"
	"errors"
	"html"
	"net/http"
	"net/url"
	"strings"

	"github.com/VatsalP117/learnloom/internal/domain"
	"github.com/VatsalP117/learnloom/internal/store"
)

type featuredExample struct {
	Site   domain.PersonalSite
	Issues []store.PublicIssue
}

func (s *Server) loadFeaturedExamples(ctx context.Context) ([]featuredExample, error) {
	examples := make([]featuredExample, 0, len(s.cfg.FeaturedSites))
	for _, username := range s.cfg.FeaturedSites {
		site, err := s.store.GetPublicSite(ctx, username)
		if errors.Is(err, store.ErrNotFound) {
			continue
		}
		if err != nil {
			return nil, err
		}
		if !site.SearchIndexing {
			continue
		}
		issues, err := s.store.ListPublicIssues(ctx, username, "", 3)
		if err != nil {
			return nil, err
		}
		if len(issues) == 0 {
			continue
		}
		examples = append(examples, featuredExample{Site: site, Issues: issues})
	}
	return examples, nil
}

func (s *Server) renderExamplesPage(
	response http.ResponseWriter,
	request *http.Request,
) {
	examples, err := s.loadFeaturedExamples(request.Context())
	if err != nil {
		s.internalError(response, request, err)
		return
	}
	canonical := strings.TrimRight(s.cfg.ApexOrigin, "/") + "/examples"
	document := renderExamplesDocument(
		examples,
		canonical,
		s.cfg.AppOrigin,
		s.cfg.RootDomain,
	)
	s.applyAppCSP(response)
	if len(examples) > 0 {
		response.Header().Set("X-Robots-Tag", "index, follow")
	} else {
		response.Header().Set("X-Robots-Tag", "noindex, follow")
	}
	response.Header().Set("Content-Type", "text/html; charset=utf-8")
	response.Header().Set("Cache-Control", "public, max-age=300, stale-while-revalidate=3600")
	if request.Method != http.MethodHead {
		_, _ = response.Write([]byte(document))
	}
}

func renderExamplesDocument(
	examples []featuredExample,
	canonical, appOrigin, rootDomain string,
) string {
	const title = "Lessons people have shared | Learnloom"
	const description = "Public lessons that people have chosen to share from their own Learnloom sites."
	head := renderExamplesHead(
		examples,
		title,
		description,
		canonical,
		rootDomain,
		strings.TrimSuffix(canonical, "/examples"),
	)
	var body strings.Builder
	body.WriteString(renderPublicStart(head, appOrigin, "/examples"))
	body.WriteString(`<main><div class="page"><h1>Lessons people have shared</h1><p class="lead">These people chose to make their lessons public. Practice answers are never shared.</p>`)
	if len(examples) == 0 {
		body.WriteString(`<div class="more"><h2>Nothing here yet</h2><p class="lead">Public sites are never added automatically. We only list sites whose owners allow search engines.</p></div>`)
	}
	for _, example := range examples {
		siteOrigin := "https://" + example.Site.Username + "." + rootDomain
		body.WriteString(`<section class="more"><h2><a href="` + html.EscapeString(siteOrigin) + `">` +
			html.EscapeString(example.Site.DisplayName) + `</a></h2>`)
		if about := strings.TrimSpace(example.Site.Description); about != "" {
			body.WriteString(`<p class="lead">` + html.EscapeString(about) + `</p>`)
		}
		for _, issue := range example.Issues {
			issueURL := siteOrigin + "/d/" + url.PathEscape(issue.PublicID) + "/" +
				url.PathEscape(issue.PublicSlug)
			body.WriteString(`<a href="` + html.EscapeString(issueURL) + `">` + html.EscapeString(issue.Title) + `</a>`)
		}
		body.WriteString(`</section>`)
	}
	body.WriteString(`</div>`)
	body.WriteString(renderPublicEnd())
	return body.String()
}

func renderExamplesHead(
	examples []featuredExample,
	title, description, canonical, rootDomain, apexOrigin string,
) string {
	parts := make([]map[string]any, 0, len(examples))
	for _, example := range examples {
		parts = append(parts, map[string]any{
			"@type": "CollectionPage",
			"name":  example.Site.DisplayName,
			"url":   "https://" + example.Site.Username + "." + rootDomain,
		})
	}
	schema := map[string]any{
		"@context":    "https://schema.org",
		"@type":       "CollectionPage",
		"name":        title,
		"description": description,
		"url":         canonical,
		"hasPart":     parts,
	}
	encoded, _ := json.Marshal(schema)
	return `<title>` + html.EscapeString(title) + `</title>` +
		`<meta name="description" content="` + html.EscapeString(description) + `">` +
		`<link rel="canonical" href="` + html.EscapeString(canonical) + `">` +
		`<meta property="og:type" content="website">` +
		`<meta property="og:site_name" content="Learnloom">` +
		`<meta property="og:title" content="` + html.EscapeString(title) + `">` +
		`<meta property="og:description" content="` + html.EscapeString(description) + `">` +
		`<meta property="og:url" content="` + html.EscapeString(canonical) + `">` +
		renderSocialImageMetadata(apexOrigin) +
		`<meta name="twitter:title" content="` + html.EscapeString(title) + `">` +
		`<meta name="twitter:description" content="` + html.EscapeString(description) + `">` +
		`<script type="application/ld+json">` + string(encoded) + `</script>`
}
