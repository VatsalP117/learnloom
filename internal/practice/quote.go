package practice

import (
	"strings"
	"unicode"
)

// minimumQuoteLetters stops a single letter or a mark from passing as evidence.
const minimumQuoteLetters = 3

// locateQuote finds a model's quote inside the learner's answer and returns the
// learner's original text. It ignores case, spacing and typographic marks, and
// nothing else: a paraphrase is not a quote.
func locateQuote(answer, quote string) (string, bool) {
	haystack, offsets := normalizeForMatch(answer)
	needle, _ := normalizeForMatch(strings.Trim(strings.TrimSpace(quote), `"'“”‘’`))
	needle = trimSpaces(needle)
	letters := 0
	for _, r := range needle {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			letters++
		}
	}
	if letters < minimumQuoteLetters {
		return "", false
	}
	start := indexRunes(haystack, needle)
	if start < 0 {
		return "", false
	}
	original := []rune(answer)
	return string(original[offsets[start] : offsets[start+len(needle)-1]+1]), true
}

// normalizeForMatch returns comparable runes and the index of each one in the
// original text.
func normalizeForMatch(value string) ([]rune, []int) {
	runes := []rune(value)
	normalized := make([]rune, 0, len(runes))
	offsets := make([]int, 0, len(runes))
	for index, r := range runes {
		switch r {
		case '‘', '’', 'ʼ':
			r = '\''
		case '“', '”':
			r = '"'
		case '–', '—', '‑':
			r = '-'
		}
		if unicode.IsSpace(r) {
			if len(normalized) > 0 && normalized[len(normalized)-1] == ' ' {
				continue
			}
			r = ' '
		}
		normalized = append(normalized, unicode.ToLower(r))
		offsets = append(offsets, index)
	}
	return normalized, offsets
}

func trimSpaces(value []rune) []rune {
	for len(value) > 0 && value[0] == ' ' {
		value = value[1:]
	}
	for len(value) > 0 && value[len(value)-1] == ' ' {
		value = value[:len(value)-1]
	}
	return value
}

func indexRunes(haystack, needle []rune) int {
	for start := 0; start+len(needle) <= len(haystack); start++ {
		match := true
		for index, r := range needle {
			if haystack[start+index] != r {
				match = false
				break
			}
		}
		if match {
			return start
		}
	}
	return -1
}
