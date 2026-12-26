package dossier

import (
	"fmt"
	"html"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/VatsalP117/learnloom/internal/domain"
)

var (
	strongPattern = regexp.MustCompile(`\*\*([^*]+)\*\*`)
	codePattern   = regexp.MustCompile("`([^`]+)`")
)

func RenderMarkdown(dossier domain.Dossier) string {
	var output strings.Builder
	fmt.Fprintf(&output, "# %s\n\n", firstText(dossier.Title, "Lesson"))
	fmt.Fprintf(&output, "%s. Written from %s.\n\n", readableDate(dossier.Date), sourceCount(len(dossier.Sources)))
	for _, section := range []string{dossier.Lesson} {
		output.WriteString(demoteHeading(section))
		output.WriteString("\n\n")
	}
	if len(dossier.Learning.Limitations) > 0 {
		output.WriteString("## What this lesson does not settle\n\n")
		for _, limitation := range dossier.Learning.Limitations {
			fmt.Fprintf(&output, "- %s", escapeMarkdown(limitation.Text))
			for _, sourceID := range limitation.SourceIDs {
				fmt.Fprintf(&output, " [%s]", sourceID)
			}
			output.WriteString("\n")
		}
		output.WriteString("\n")
	}
	output.WriteString(demoteHeading(dossier.Practice))
	output.WriteString("\n\n")
	if dossier.Exploration != nil {
		output.WriteString("## Beyond the sources\n\n")
		output.WriteString("> You asked for this part. It goes further than the sources do, and some of it may be wrong.\n\n")
		output.WriteString(demoteHeading(*dossier.Exploration))
		output.WriteString("\n\n")
	}
	output.WriteString("## Sources\n\n")
	for index, item := range dossier.Sources {
		sourceID := firstText(item.SourceID, fmt.Sprintf("S%d", index+1))
		fmt.Fprintf(
			&output,
			"%d. **[%s] %s**, %s  \n   %s\n",
			index+1,
			sourceID,
			escapeMarkdown(item.Title),
			item.Source,
			firstText(item.CanonicalURL, item.URL),
		)
	}
	output.WriteString("\n---\n\n")
	fmt.Fprintf(
		&output,
		"Written by an AI on %s. It can be wrong, so check anything important in the sources.\n",
		dossier.GeneratedAt.Format("2 January 2006"),
	)
	return output.String()
}

func readableDate(value string) string {
	parsed, err := time.Parse(time.DateOnly, value)
	if err != nil {
		return value
	}
	return parsed.Format("2 January 2006")
}

func sourceCount(count int) string {
	if count == 1 {
		return "1 source"
	}
	return fmt.Sprintf("%d sources", count)
}

// HTMLBodyTag opens every lesson document. Personal sites look for it so they
// can swap the email styles for the site's own.
const HTMLBodyTag = `<body style="margin:0;background:#eef1f4;color:#1d2460;font-family:-apple-system,system-ui,'Segoe UI',sans-serif;font-size:16px;line-height:1.65">`

func RenderHTML(dossier domain.Dossier, webURL string) string {
	sections := []string{
		renderMarkdownFragment(dossier.Lesson),
		renderLimitationsHTML(dossier.Learning.Limitations),
		renderMarkdownFragment(dossier.Practice),
	}
	var exploration string
	if dossier.Exploration != nil {
		exploration = `<section style="margin:32px 0 0;padding:28px;border-radius:12px;background:#fbfcfd">
<p style="margin:0 0 8px;font-weight:600">Beyond the sources</p>
<p style="margin:0 0 18px;line-height:1.5">You asked for this part. It goes further than the sources do, and some of it may be wrong.</p>` +
			renderMarkdownFragment(*dossier.Exploration) + `</section>`
	}
	var sources strings.Builder
	for index, item := range dossier.Sources {
		sourceID := firstText(item.SourceID, fmt.Sprintf("S%d", index+1))
		link := safeHTTPURL(firstText(item.CanonicalURL, item.URL))
		fmt.Fprintf(
			&sources,
			`<li style="margin:0 0 10px"><strong>[%s] %s</strong>, %s`,
			html.EscapeString(sourceID),
			html.EscapeString(item.Title),
			html.EscapeString(item.Source),
		)
		if link != "" {
			fmt.Fprintf(
				&sources,
				`<br><a href="%s" style="color:#1d2460">%s</a>`,
				html.EscapeString(link),
				html.EscapeString(link),
			)
		}
		sources.WriteString("</li>")
	}
	var webLink string
	if link := safeHTTPURL(webURL); link != "" {
		webLink = fmt.Sprintf(
			`<p style="margin:0 0 28px"><a href="%s" style="display:inline-block;padding:11px 18px;border-radius:8px;background:#1d2460;color:#fbfcfd;font-weight:500;text-decoration:none">Read on the web</a></p>`,
			html.EscapeString(link),
		)
	}
	return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>` +
		html.EscapeString(dossier.Title) + `</title></head>
` + HTMLBodyTag + `
<main style="max-width:760px;margin:0 auto;padding:32px 20px;box-sizing:border-box">
<div style="padding:12px 0 32px">
<p style="margin:0 0 8px;color:#5a6090">` +
		html.EscapeString(readableDate(dossier.Date)) + `</p>
<h1 style="margin:0 0 28px;font-size:30px;line-height:36px;font-weight:500">` +
		html.EscapeString(dossier.Title) + `</h1>` +
		webLink +
		strings.Join(sections, `<hr style="border:0;border-top:1px solid #cfd5e1;margin:32px 0">`) +
		exploration +
		`<hr style="border:0;border-top:1px solid #cfd5e1;margin:32px 0">
<h2 style="margin:0 0 10px;font-size:18.72px;line-height:1.4">Sources</h2><ol style="padding-left:22px">` +
		sources.String() + `</ol>
<p style="margin-top:28px;color:#5a6090;font-size:14px">An AI wrote this lesson. It can be wrong, so check anything important in the sources.</p>
</div></main></body></html>`
}

func renderLimitationsHTML(limitations []domain.EvidenceClaim) string {
	if len(limitations) == 0 {
		return ""
	}
	var output strings.Builder
	output.WriteString(`<section><h2 style="margin:0 0 10px;font-size:18.72px;line-height:1.4">What this lesson does not settle</h2><ul style="padding-left:24px">`)
	for _, limitation := range limitations {
		output.WriteString("<li>")
		output.WriteString(html.EscapeString(limitation.Text))
		for _, sourceID := range limitation.SourceIDs {
			output.WriteString(" [")
			output.WriteString(html.EscapeString(sourceID))
			output.WriteString("]")
		}
		output.WriteString("</li>")
	}
	output.WriteString("</ul></section>")
	return output.String()
}

func renderMarkdownFragment(markdown string) string {
	var output strings.Builder
	listType := ""
	closeList := func() {
		if listType != "" {
			fmt.Fprintf(&output, "</%s>", listType)
			listType = ""
		}
	}
	inDetails := false
	for _, raw := range strings.Split(markdown, "\n") {
		line := strings.TrimSpace(raw)
		if line == "" {
			closeList()
			continue
		}
		if strings.EqualFold(line, "<details>") {
			closeList()
			inDetails = true
			output.WriteString(`<details style="margin:20px 0">`)
			continue
		}
		if strings.EqualFold(line, "</details>") {
			closeList()
			if inDetails {
				output.WriteString("</details>")
				inDetails = false
			}
			continue
		}
		if strings.HasPrefix(strings.ToLower(line), "<summary>") &&
			strings.HasSuffix(strings.ToLower(line), "</summary>") {
			closeList()
			value := line[len("<summary>") : len(line)-len("</summary>")]
			output.WriteString(`<summary style="cursor:pointer;font-weight:700">` + formatInline(value) + `</summary>`)
			continue
		}
		if match := headingPattern.FindStringSubmatch(line); len(match) > 0 {
			closeList()
			level := min(len(match[1])+1, 4)
			// Plain document flow: h3 stays at the browser-native 18.72px bold
			// scale (16px base), h4 at the 16px bold scale; only margins are
			// tuned so section rhythm matches the reading language.
			headingStyle := `margin:24px 0 10px;font-size:18.72px;line-height:1.4;font-weight:700`
			if level == 4 {
				headingStyle = `margin:24px 0 10px;font-size:16px;line-height:1.5;font-weight:700`
			}
			fmt.Fprintf(
				&output,
				`<h%d style="%s">%s</h%d>`,
				level,
				headingStyle,
				formatInline(match[2]),
				level,
			)
			continue
		}
		unordered := strings.HasPrefix(line, "- ") || strings.HasPrefix(line, "* ")
		ordered := answerPattern.MatchString(line)
		if unordered || ordered {
			wanted := "ul"
			value := strings.TrimSpace(line[2:])
			if ordered {
				wanted = "ol"
				value = answerPattern.FindStringSubmatch(line)[2]
			}
			if listType != wanted {
				closeList()
				listType = wanted
				fmt.Fprintf(&output, `<%s style="padding-left:24px">`, wanted)
			}
			output.WriteString(`<li style="margin:0 0 8px">` + formatInline(value) + "</li>")
			continue
		}
		closeList()
		output.WriteString(`<p style="margin:0 0 14px;line-height:1.65">` + formatInline(line) + "</p>")
	}
	closeList()
	if inDetails {
		output.WriteString("</details>")
	}
	return output.String()
}

func formatInline(value string) string {
	value = html.EscapeString(value)
	value = strongPattern.ReplaceAllString(value, "<strong>$1</strong>")
	return codePattern.ReplaceAllString(
		value,
		`<code style="background:#fbfcfd;padding:1px 4px;border-radius:4px">$1</code>`,
	)
}

func safeHTTPURL(value string) string {
	parsed, err := url.Parse(value)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") ||
		parsed.Host == "" || parsed.User != nil {
		return ""
	}
	return parsed.String()
}

func demoteHeading(value string) string {
	var lines []string
	for _, line := range strings.Split(value, "\n") {
		if strings.HasPrefix(line, "# ") {
			line = "#" + line
		}
		lines = append(lines, line)
	}
	return strings.Join(lines, "\n")
}

func escapeMarkdown(value string) string {
	replacer := strings.NewReplacer(
		"\\", "\\\\", "[", "\\[", "]", "\\]", "*", "\\*", "_", "\\_",
	)
	return replacer.Replace(value)
}
