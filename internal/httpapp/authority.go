package httpapp

import (
	"encoding/json"
	"html"
	"net/http"
	"strings"
)

type authorityPage struct {
	Path        string
	SchemaType  string
	Title       string
	Description string
	Lead        string
	Sections    []authoritySection
	References  []authorityReference
	Published   string
	Takeaways   []string
	Related     []string
}

type authoritySection struct {
	Title      string
	Paragraphs []string
	Bullets    []string
}

type authorityReference struct {
	Title    string
	Citation string
	URL      string
}

var authorityPages = []authorityPage{
	{
		Path:        "/guides",
		SchemaType:  "CollectionPage",
		Title:       "Guides to learning things that stay learned",
		Description: "Evidence-aware guides for remembering what you read, keeping up with changing fields, and building a personal learning system.",
		Lead:        "The difficult part of modern learning is not access. It is deciding what deserves attention, turning it into a useful model, and returning to it before it disappears.",
		Sections: []authoritySection{
			{
				Title: "Learn with a repeatable loop",
				Paragraphs: []string{
					"These guides treat learning as a system rather than a motivation problem. Each one begins with a real constraint: limited attention, changing information, weak recall, or disconnected tools. The goal is a workflow that can survive an ordinary week.",
					"The methods do not require reading everything or building a perfect knowledge base. They emphasize clear questions, credible sources, deliberate synthesis, retrieval, and a small archive that remains useful later.",
				},
			},
			{
				Title: "Start with the problem you feel most often",
				Bullets: []string{
					"If useful articles become vague memories, begin with the guide to remembering what you read.",
					"If your field changes faster than you can follow it, begin with the guide to staying current without information overload.",
					"If courses, notes, feeds, and bookmarks feel disconnected, begin with the personal learning-system guide.",
				},
			},
		},
		Takeaways: []string{
			"Depth comes from what you retrieve and connect, not how much you collect.",
			"A bounded information environment is often more useful than an infinite feed.",
			"A learning archive should help determine what comes next.",
		},
		Related: []string{"/guides/how-to-remember-what-you-read", "/guides/how-to-keep-up-with-your-field", "/guides/how-to-build-a-personal-learning-system"},
	},
	{
		Path:        "/guides/how-to-remember-what-you-read",
		SchemaType:  "Article",
		Title:       "How to remember what you read",
		Description: "A practical reading workflow using clear intent, explanation, retrieval practice, spacing, application, and a connected learning archive.",
		Lead:        "Forgetting is not evidence that you are a bad reader. Most reading workflows produce recognition in the moment but never create the retrieval and connections that make an idea available later.",
		Sections: []authoritySection{
			{
				Title: "Begin with a question, not a queue",
				Paragraphs: []string{
					"Before opening an article or chapter, write the question you expect it to help answer. A useful question creates a selection rule: some passages become central, others become context, and many can be ignored.",
					"Broad intentions such as “learn about artificial intelligence” are difficult to act on. A question such as “why do language models hallucinate, and which interventions change the failure rate?” gives the reading a job.",
				},
				Bullets: []string{
					"What should become clearer after this reading?",
					"What decision, explanation, or capability should improve?",
					"What do I currently believe about the answer?",
				},
			},
			{
				Title: "Translate the source into a model",
				Paragraphs: []string{
					"Do not begin by highlighting sentences. First try to state the central mechanism in your own words: what changes, what causes the change, and under which conditions the explanation holds.",
					"Then create one worked example. If the mechanism cannot explain a concrete case, the explanation may still be verbal familiarity rather than understanding. Add one limitation or competing explanation to keep the model from becoming more certain than the evidence.",
				},
			},
			{
				Title: "Retrieve before you review",
				Paragraphs: []string{
					"Close the source and answer a small number of questions without looking. Retrieval is useful precisely because it feels less fluent than rereading. The gap between what seemed clear and what can be reconstructed shows where the model is weak.",
					"Questions should require explanation or application, not recognition. “What were the three sections?” is usually less useful than “What mechanism connects the evidence to the conclusion?”",
				},
				Bullets: []string{
					"Explain the central idea without using the source's phrasing.",
					"Apply it to a new example.",
					"Name one condition under which it could fail.",
				},
			},
			{
				Title: "Return through spacing and connection",
				Paragraphs: []string{
					"Revisit the idea after some forgetting has occurred. The exact schedule matters less than having several effortful returns. A short retrieval after a day, a week, and when a related idea appears is more valuable than repeatedly rereading the original note in one sitting.",
					"Store the learning around concepts and questions, not only source titles. When new material arrives, link it to the earlier mechanism: does it extend the model, contradict it, supply a better example, or reveal a missing prerequisite?",
				},
			},
			{
				Title: "Use the smallest workflow you can maintain",
				Paragraphs: []string{
					"A sustainable reading record can be compact: the question, a mechanism, an example, a limitation, three retrieval prompts, and a source link. The purpose is not to reproduce the article. It is to preserve enough structure to think with the idea again.",
					"You can do all of this on paper. Learnloom lessons follow the same order: they ask you something first, explain it, say where the explanation stops, and ask again a few days later.",
				},
			},
		},
		References: []authorityReference{
			{
				Title:    "Test-Enhanced Learning: Taking Memory Tests Improves Long-Term Retention",
				Citation: "Roediger and Karpicke, Psychological Science, 2006.",
				URL:      "https://www.psychologicalscience.org/journals/psychological-science/j.1467-9280.2006.01693.x/",
			},
			{
				Title:    "Distributed practice in verbal recall tasks: A review and quantitative synthesis",
				Citation: "Cepeda, Pashler, Vul, Wixted, and Rohrer, Psychological Bulletin, 2006.",
				URL:      "https://pubmed.ncbi.nlm.nih.gov/16719566/",
			},
			{
				Title:    "Improving Students' Learning With Effective Learning Techniques",
				Citation: "Dunlosky, Rawson, Marsh, Nathan, and Willingham, Psychological Science in the Public Interest, 2013.",
				URL:      "https://doi.org/10.1177/1529100612453266",
			},
		},
		Takeaways: []string{
			"Set a question before reading.",
			"Explain a mechanism and test it with an example.",
			"Retrieve before rereading.",
			"Reconnect the idea when related material appears.",
		},
		Related: []string{"/evidence", "/guides/how-to-build-a-personal-learning-system"},
	},
	{
		Path:        "/guides/how-to-keep-up-with-your-field",
		SchemaType:  "Article",
		Title:       "How to keep up with your field without reading everything",
		Description: "A sustainable system for following a changing field using bounded questions, a credible source portfolio, synthesis, and deliberate review.",
		Lead:        "Keeping up does not mean seeing every update. It means noticing the developments that change your model of the field while protecting enough attention to understand them.",
		Sections: []authoritySection{
			{
				Title: "Define the field as a set of questions",
				Paragraphs: []string{
					"A field label is too broad to guide attention. Convert it into three to five questions that matter to your work or curiosity. For climate technology, those questions might concern cost curves, deployment constraints, policy, financing, and evidence from operating projects.",
					"These questions become filters. An update earns attention when it changes an answer, supplies strong evidence, or exposes a missing prerequisite. Popularity alone is not a reason to add it to the queue.",
				},
			},
			{
				Title: "Build a source portfolio, not one perfect feed",
				Paragraphs: []string{
					"Different sources play different roles. Primary research and official data establish evidence. Specialist publications provide reporting and context. Skilled explainers make mechanisms legible. Skeptical or contrasting voices reveal uncertainty.",
					"Choose a small portfolio across those roles and review it periodically. A source that produces high volume but rarely changes your understanding is expensive even when every individual item is free.",
				},
				Bullets: []string{
					"Primary evidence: papers, datasets, standards, filings, or official releases.",
					"Domain reporting: publications close to the people and institutions doing the work.",
					"Interpretation: experts who explain mechanisms and disclose uncertainty.",
					"Counterweight: credible sources likely to challenge the dominant account.",
				},
			},
			{
				Title: "Separate monitoring from learning",
				Paragraphs: []string{
					"Monitoring should be fast and selective. Learning should be slower and focused. Combining them creates a feed in which every headline demands the same cognitive mode.",
					"Use a short monitoring window to identify candidates. Then choose at most one coherent learning opportunity: a mechanism to understand, a disagreement to compare, or a development that changes prior assumptions. Several related items can become one synthesis rather than several disconnected summaries.",
				},
			},
			{
				Title: "Maintain a change log for your mental model",
				Paragraphs: []string{
					"For each meaningful update, record what you believed before, what the new evidence suggests, how confident you are, and what would change the conclusion again. This makes progress visible without requiring an exhaustive archive.",
					"Connect the update to earlier entries. Repetition may indicate a stable foundation, while contradiction may reveal a genuine shift, different conditions, or weak sourcing. The connection is often more valuable than the update itself.",
				},
			},
			{
				Title: "Allow quiet days",
				Paragraphs: []string{
					"A healthy learning system does not manufacture novelty. Some days the evidence is repetitive, speculative, or irrelevant to the questions you chose. Doing nothing protects attention and makes the next selected lesson more trustworthy.",
					"Learnloom works the same way. If your sources have nothing worth a lesson, it does not write one.",
				},
			},
		},
		Takeaways: []string{
			"Follow questions rather than a field label.",
			"Assign clear roles to a small source portfolio.",
			"Monitor broadly but learn selectively.",
			"Record changes to your model, not every headline.",
		},
		Related: []string{"/guides/how-to-remember-what-you-read", "/guides/how-to-build-a-personal-learning-system"},
	},
	{
		Path:        "/guides/how-to-build-a-personal-learning-system",
		SchemaType:  "Article",
		Title:       "How to build a personal learning system that compounds",
		Description: "Design a maintainable personal learning system around intent, trusted inputs, focused synthesis, retrieval, and a useful archive.",
		Lead:        "A personal learning system should reduce decisions and deepen understanding. If maintaining the system consumes more energy than learning, it has become another collection hobby.",
		Sections: []authoritySection{
			{
				Title: "Choose a small number of subjects",
				Paragraphs: []string{
					"A subject here is a question you will stay with, not an inbox folder. Two to five at a time are usually enough to give variety without splitting your attention. Give each one an outcome that can guide depth and selection.",
					"For example, “urban planning” is a category. “Understand how transport, land use, and municipal finance shape housing supply” is a direction. It makes sources and lessons easier to evaluate.",
				},
			},
			{
				Title: "Give every tool one responsibility",
				Paragraphs: []string{
					"Many systems fail because bookmarks, notes, feeds, task managers, and AI chats each contain overlapping fragments. Decide where discovery happens, where temporary candidates wait, where synthesis lives, and where retrieval is scheduled.",
					"Minimize copying between tools. A source link can remain a source link. Only promote material into the durable archive after it has contributed to an explanation, decision, example, or question worth revisiting.",
				},
				Bullets: []string{
					"Intent: what you are trying to understand or become able to do.",
					"Inputs: the sources and discovery channels allowed in.",
					"Synthesis: a focused lesson or note that creates a usable model.",
					"Retrieval: prompts that test whether the model remains available.",
					"History: a compact record that informs the next learning step.",
				},
			},
			{
				Title: "Use a standard lesson shape",
				Paragraphs: []string{
					"A repeatable structure lowers the cost of turning source material into learning. Start with one objective, explain the central mechanism, add prerequisites only when necessary, work through an example, examine limitations, and finish with retrieval or application.",
					"Keep the sources attached. Synthesis should make evidence easier to reason about, not erase where it came from. Separate deductions or speculative extensions from claims supported by the source set.",
				},
			},
			{
				Title: "Let history influence what comes next",
				Paragraphs: []string{
					"An archive compounds only when it participates in future learning. Before preparing a new lesson, look at what you have already covered. Avoid repeating the same introduction unless retrieval shows that reinforcement is needed.",
					"Use history to increase depth, fill prerequisites, compare changed evidence, and revisit important mechanisms with new examples. This is the difference between storing lessons and maintaining a curriculum.",
				},
			},
			{
				Title: "Review the system, not just the content",
				Paragraphs: []string{
					"Once a month, ask which subjects produced useful changes in understanding, which sources created signal, and which routines caused friction. Pause subjects that no longer serve a real question. Remove noisy inputs. Shorten the lesson format if it is not sustainable.",
					"Learnloom does parts of this for you: it finds sources, writes short lessons from them, and asks you about them later. The rule holds without it too. Every part of your system should help you decide, understand, remember, or return.",
				},
			},
		},
		Takeaways: []string{
			"Organize around sustained questions and outcomes.",
			"Give discovery, synthesis, retrieval, and history distinct roles.",
			"Promote only understood material into the durable archive.",
			"Use prior learning to select and shape the next lesson.",
		},
		Related: []string{"/guides/how-to-remember-what-you-read", "/evidence"},
	},
	{
		Path:        "/editorial-principles",
		SchemaType:  "Article",
		Title:       "How we write lessons, and what they are not",
		Description: "How Learnloom writes its reading lessons from sources, marks what goes beyond them, and what it cannot promise.",
		Lead:        "Reading lessons are written by AI from sources you can open. These are the rules we hold them to.",
		Sections: []authoritySection{
			{
				Title:      "You can check every lesson",
				Paragraphs: []string{"Each lesson lists the sources it used, and numbers in the text show which source a sentence came from. The original always matters more than our account of it."},
			},
			{
				Title:      "No lesson is better than a weak one",
				Paragraphs: []string{"A schedule is not a quota. When your sources say nothing new, or do not support a lesson, we wait and tell you so."},
			},
			{
				Title:      "Doubt stays in",
				Paragraphs: []string{"Lessons say what the sources do not show and where good accounts disagree. Clear writing is not a sign that something is settled."},
			},
			{
				Title:      "Ideas beyond the sources are marked",
				Paragraphs: []string{"You can turn on extra ideas, such as comparisons and what-if cases. They are always labelled, because the sources do not back them."},
			},
			{
				Title:      "You decide who sees it",
				Paragraphs: []string{"Everything is private until you publish it. Publishing one lesson does not publish the others, and your practice answers can never be published."},
			},
			{
				Title: "It can still be wrong",
				Paragraphs: []string{
					"We check lessons automatically before you see them. That lowers the number of mistakes. It does not remove them. Do not rely on a lesson for medical, legal or financial decisions.",
					"The practice questions were also written with AI, and no outside expert has reviewed them yet. When we mark your answer wrong, you can tell us you disagree, and a person reads it.",
				},
			},
		},
		Takeaways: []string{
			"Sources are listed, so you can check.",
			"We would rather wait than fill a gap.",
			"Lessons can be wrong.",
		},
		Related: []string{"/evidence", "/guides"},
	},
	{
		Path:        "/evidence",
		SchemaType:  "Article",
		Published:   "2026-12-26",
		Title:       "The evidence, and where it stops",
		Description: "The studies behind Learnloom, what each one tested, and what we have not shown yet.",
		Lead:        "Learnloom is built on four findings. None of them tested Learnloom. Here is what each one shows and what it does not.",
		Sections: []authoritySection{
			{
				Title: "Trying first helps, even when you get it wrong",
				Paragraphs: []string{
					"Sinha and Kapur put together 53 studies that compared trying a problem before being taught with being taught first. Trying first came out ahead, by a moderate amount (g = 0.36). That is why we ask before we explain.",
					"The limit: the effect was weaker, or went the other way, for young children.",
				},
			},
			{
				Title: "Getting the answer from AI can leave you worse off",
				Paragraphs: []string{
					"Bastani and colleagues gave students an ordinary AI chat tool while they practised mathematics. Once it was taken away, those students scored 17% lower than students who never had it. That is why we ask for your own answer before we show ours.",
					"The limit: this was one school in Turkey, and one subject.",
				},
			},
			{
				Title: "A tutor built for learning can beat a good class",
				Paragraphs: []string{
					"Kestin and colleagues compared an AI tutor, designed around how people learn, with an active class. Students learned more with the tutor, in less time. So AI is not the problem by itself. What it asks you to do matters.",
					"The limit: 194 students in one physics course at Harvard. The tutor was made for that course, and it was not ours.",
				},
			},
			{
				Title: "Recalling something on several separate days keeps it",
				Paragraphs: []string{
					"Dunlosky and colleagues describe studies where people recalled material until they got it right, then did it again on later days. They still knew more of it weeks afterwards. That is why a skill comes back after 2, 7 and 30 days.",
					"The limit: most of this work used definitions. Judging a new situation is harder to learn, and we use new problems each time, which those studies mostly did not.",
				},
			},
			{
				Title: "What we have not shown",
				Paragraphs: []string{
					"We do not know yet whether Learnloom is faster than studying the ordinary way. We believe it can be, because it skips what you already know. That is a belief, not a result.",
					"We measure one thing: how many skills people first got wrong and then solved alone, on a new problem, 30 days later, for each hour they spent. When enough people have done that, we will compare it with ordinary study and publish the answer, including if we lose.",
				},
			},
			{
				Title: "What we will not tell you",
				Bullets: []string{
					"That learning can be effortless. The effort is part of what makes it last.",
					"That you can skip the days in between.",
					"That a tutor lifts everyone by two standard deviations. That claim is famous, and later work has not repeated it.",
				},
			},
		},
		References: []authorityReference{
			{
				Title:    "When Problem Solving Followed by Instruction Works",
				Citation: "Sinha and Kapur, Review of Educational Research, 2021.",
				URL:      "https://ouci.dntb.gov.ua/works/4KnMgZq7",
			},
			{
				Title:    "Generative AI without guardrails can harm learning",
				Citation: "Bastani and colleagues, PNAS, 2025.",
				URL:      "https://ideas.repec.org/a/nas/journl/v122y2025pe2422633122.html",
			},
			{
				Title:    "AI tutoring outperforms in-class active learning",
				Citation: "Kestin and colleagues, Scientific Reports, 2025.",
				URL:      "https://pmc.ncbi.nlm.nih.gov/articles/PMC12179260/",
			},
			{
				Title:    "Successive relearning",
				Citation: "Dunlosky, Greve, Badali, Wissman and Rawson.",
				URL:      "https://www.unh.edu/teaching-learning-resource-hub/sites/default/files/media/2023-06/itow-successive-relearning-dunlosky-greve-badali-wissman-rawson.pdf",
			},
		},
		Takeaways: []string{
			"The method rests on published studies.",
			"Each study has limits, listed beside it.",
			"Our own effect is not proven yet.",
		},
		Related: []string{"/guides/how-to-remember-what-you-read", "/editorial-principles"},
	},
}

func authorityPageForPath(path string) (authorityPage, bool) {
	for _, page := range authorityPages {
		if page.Path == path {
			return page, true
		}
	}
	return authorityPage{}, false
}

func (s *Server) renderAuthorityPage(
	response http.ResponseWriter,
	request *http.Request,
	page authorityPage,
) {
	origin := strings.TrimRight(s.cfg.ApexOrigin, "/")
	canonical := origin + page.Path
	document := renderAuthorityDocument(page, canonical, s.cfg.AppOrigin)
	s.applyAppCSP(response)
	response.Header().Set("X-Robots-Tag", "index, follow")
	response.Header().Set("Content-Type", "text/html; charset=utf-8")
	response.Header().Set("Cache-Control", "public, max-age=300, stale-while-revalidate=3600")
	if request.Method != http.MethodHead {
		_, _ = response.Write([]byte(document))
	}
}

func renderAuthorityDocument(page authorityPage, canonical, appOrigin string) string {
	var body strings.Builder
	head := renderAuthorityHead(page, canonical, strings.TrimSuffix(canonical, page.Path))
	body.WriteString(renderPublicStart(head, appOrigin, page.Path))
	body.WriteString(`<main><article class="page"><h1>` + html.EscapeString(page.Title) +
		`</h1><p class="lead">` + html.EscapeString(page.Lead) + `</p><div class="columns"><div class="text">`)
	for _, section := range page.Sections {
		body.WriteString(`<section><h2>` + html.EscapeString(section.Title) + `</h2>`)
		for _, paragraph := range section.Paragraphs {
			body.WriteString(`<p>` + html.EscapeString(paragraph) + `</p>`)
		}
		if len(section.Bullets) > 0 {
			body.WriteString(`<ul>`)
			for _, bullet := range section.Bullets {
				body.WriteString(`<li>` + html.EscapeString(bullet) + `</li>`)
			}
			body.WriteString(`</ul>`)
		}
		body.WriteString(`</section>`)
	}
	if len(page.References) > 0 {
		body.WriteString(`<section><h2>Studies</h2><ol>`)
		for _, reference := range page.References {
			body.WriteString(`<li><a href="` + html.EscapeString(reference.URL) +
				`" rel="external">` + html.EscapeString(reference.Title) +
				`</a><span>` + html.EscapeString(reference.Citation) + `</span></li>`)
		}
		body.WriteString(`</ol></section>`)
	}
	body.WriteString(`</div><aside class="short"><h2>In short</h2><ul>`)
	for _, takeaway := range page.Takeaways {
		body.WriteString(`<li>` + html.EscapeString(takeaway) + `</li>`)
	}
	body.WriteString(`</ul></aside></div><nav class="more" aria-label="Read next"><h2>Read next</h2>`)
	for _, path := range page.Related {
		if related, ok := authorityPageForPath(path); ok {
			body.WriteString(`<a href="` + html.EscapeString(path) + `">` + html.EscapeString(related.Title) + `</a>`)
		}
	}
	body.WriteString(`</nav></article>`)
	body.WriteString(renderPublicEnd())
	return body.String()
}

func renderAuthorityHead(page authorityPage, canonical, apexOrigin string) string {
	citations := make([]string, 0, len(page.References))
	for _, reference := range page.References {
		citations = append(citations, reference.URL)
	}
	schema := map[string]any{
		"@context":         "https://schema.org",
		"@type":            page.SchemaType,
		"headline":         page.Title,
		"description":      page.Description,
		"mainEntityOfPage": canonical,
		"datePublished":    "2026-07-29",
		"dateModified":     "2026-12-26",
		"author": map[string]any{
			"@type": "Organization",
			"name":  "Learnloom",
			"url":   "https://learnloom.blog/",
		},
		"publisher": map[string]any{
			"@type": "Organization",
			"name":  "Learnloom",
			"url":   "https://learnloom.blog/",
		},
	}
	if len(citations) > 0 {
		schema["citation"] = citations
	}
	if page.Published != "" {
		schema["datePublished"] = page.Published
	}
	encoded, _ := json.Marshal(schema)
	title := page.Title + " | Learnloom"
	openGraphType := "article"
	if page.SchemaType == "CollectionPage" {
		openGraphType = "website"
	}
	return `<title>` + html.EscapeString(title) + `</title>` +
		`<meta name="description" content="` + html.EscapeString(page.Description) + `">` +
		`<link rel="canonical" href="` + html.EscapeString(canonical) + `">` +
		`<meta property="og:type" content="` + openGraphType + `">` +
		`<meta property="og:site_name" content="Learnloom">` +
		`<meta property="og:title" content="` + html.EscapeString(title) + `">` +
		`<meta property="og:description" content="` + html.EscapeString(page.Description) + `">` +
		`<meta property="og:url" content="` + html.EscapeString(canonical) + `">` +
		renderSocialImageMetadata(apexOrigin) +
		`<meta name="twitter:title" content="` + html.EscapeString(title) + `">` +
		`<meta name="twitter:description" content="` + html.EscapeString(page.Description) + `">` +
		`<script type="application/ld+json">` + string(encoded) + `</script>`
}
