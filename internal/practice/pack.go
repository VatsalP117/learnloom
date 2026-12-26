package practice

import (
	"bytes"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"strings"
)

//go:embed packs/*.json
var packFiles embed.FS

// minimumCasesPerSkill covers a first session with two cases, three returns and
// two misses, without repeating a question.
const minimumCasesPerSkill = 7

type ReviewStatus string

const (
	ReviewStatusUnreviewed ReviewStatus = "unreviewed"
	ReviewStatusReviewed   ReviewStatus = "human_reviewed"
)

// Pack is one subject: a set of skills with written cases and repairs.
type Pack struct {
	ID           string       `json:"id"`
	Version      string       `json:"version"`
	Name         string       `json:"name"`
	ReviewStatus ReviewStatus `json:"reviewStatus"`
	Sources      []Source     `json:"sources"`
	Skills       []Skill      `json:"skills"`
}

type Source struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	URL   string `json:"url"`
}

type Skill struct {
	ID             string          `json:"id"`
	Name           string          `json:"name"`
	Objective      string          `json:"objective"`
	Misconceptions []Misconception `json:"misconceptions"`
	Cases          []Case          `json:"cases"`
}

// Misconception is a known way of being wrong, with the repair for it.
type Misconception struct {
	ID          string   `json:"id"`
	Description string   `json:"description"`
	Break       string   `json:"break"`
	Mend        string   `json:"mend"`
	SourceIDs   []string `json:"sourceIds"`
}

// Case is one situation that needs the skill.
type Case struct {
	ID              string      `json:"id"`
	Setting         string      `json:"setting"`
	Prompt          string      `json:"prompt"`
	Hint            string      `json:"hint"`
	Essentials      []Essential `json:"essentials"`
	ReferenceAnswer string      `json:"referenceAnswer"`
}

// Essential is an idea a complete answer must contain, in any wording.
type Essential struct {
	ID          string `json:"id"`
	Description string `json:"description"`
	FollowUp    string `json:"followUp"`
}

// LoadPack returns a validated embedded pack.
func LoadPack(id string) (Pack, error) {
	if id == "" || strings.ContainsAny(id, `/\.`) {
		return Pack{}, fmt.Errorf("skill pack ID %q is invalid", id)
	}
	raw, err := packFiles.ReadFile("packs/" + id + ".json")
	if err != nil {
		return Pack{}, fmt.Errorf("read skill pack %q: %w", id, err)
	}
	pack, err := ParsePack(raw)
	if err != nil {
		return Pack{}, err
	}
	if pack.ID != id {
		return Pack{}, fmt.Errorf("skill pack %q declares ID %q", id, pack.ID)
	}
	return pack, nil
}

// ParsePack decodes and validates a pack, rejecting unknown fields.
func ParsePack(raw []byte) (Pack, error) {
	var pack Pack
	if err := decodeStrict(raw, &pack); err != nil {
		return Pack{}, fmt.Errorf("decode skill pack: %w", err)
	}
	if err := pack.Validate(); err != nil {
		return Pack{}, err
	}
	return pack, nil
}

func (p Pack) Validate() error {
	if blank(p.ID, p.Version, p.Name) {
		return errors.New("skill pack needs an ID, version and name")
	}
	if p.ReviewStatus != ReviewStatusUnreviewed && p.ReviewStatus != ReviewStatusReviewed {
		return fmt.Errorf("skill pack %q has invalid review status %q", p.ID, p.ReviewStatus)
	}
	sources := idSet{}
	for _, source := range p.Sources {
		if err := sources.add("source", source.ID); err != nil {
			return err
		}
		parsed, err := url.Parse(source.URL)
		if err != nil || parsed.Scheme != "https" || parsed.Host == "" || blank(source.Title) {
			return fmt.Errorf("source %q needs a title and an HTTPS URL", source.ID)
		}
	}
	if len(p.Skills) == 0 {
		return fmt.Errorf("skill pack %q has no skills", p.ID)
	}
	skills, cases := idSet{}, idSet{}
	for _, skill := range p.Skills {
		if err := skills.add("skill", skill.ID); err != nil {
			return err
		}
		if err := skill.validate(sources, cases); err != nil {
			return fmt.Errorf("skill %q: %w", skill.ID, err)
		}
	}
	return nil
}

func (s Skill) validate(sources, cases idSet) error {
	if blank(s.Name, s.Objective) {
		return errors.New("needs a name and objective")
	}
	if len(s.Misconceptions) == 0 {
		return errors.New("needs at least one misconception")
	}
	misconceptions := idSet{}
	for _, misconception := range s.Misconceptions {
		if err := misconceptions.add("misconception", misconception.ID); err != nil {
			return err
		}
		if blank(misconception.Description, misconception.Break, misconception.Mend) {
			return fmt.Errorf("misconception %q is incomplete", misconception.ID)
		}
		if len(misconception.SourceIDs) == 0 {
			return fmt.Errorf("misconception %q has no source", misconception.ID)
		}
		for _, id := range misconception.SourceIDs {
			if _, ok := sources[id]; !ok {
				return fmt.Errorf("misconception %q cites unknown source %q", misconception.ID, id)
			}
		}
	}
	if len(s.Cases) < minimumCasesPerSkill {
		return fmt.Errorf("has %d cases, needs at least %d", len(s.Cases), minimumCasesPerSkill)
	}
	for _, item := range s.Cases {
		if err := cases.add("case", item.ID); err != nil {
			return err
		}
		if blank(item.Setting, item.Prompt, item.Hint, item.ReferenceAnswer) {
			return fmt.Errorf("case %q is incomplete", item.ID)
		}
		if len(item.Essentials) == 0 {
			return fmt.Errorf("case %q has no essentials", item.ID)
		}
		essentials := idSet{}
		for _, essential := range item.Essentials {
			if err := essentials.add("essential", essential.ID); err != nil {
				return err
			}
			if blank(essential.Description, essential.FollowUp) {
				return fmt.Errorf("case %q essential %q is incomplete", item.ID, essential.ID)
			}
		}
	}
	return nil
}

func (p Pack) findSkill(id string) (Skill, bool) {
	for _, skill := range p.Skills {
		if skill.ID == id {
			return skill, true
		}
	}
	return Skill{}, false
}

// FindCase returns a case together with the skill it tests.
func (p Pack) FindCase(caseID string) (Skill, Case, bool) {
	for _, skill := range p.Skills {
		for _, item := range skill.Cases {
			if item.ID == caseID {
				return skill, item, true
			}
		}
	}
	return Skill{}, Case{}, false
}

// FindMisconception returns the named misconception of this skill.
func (s Skill) FindMisconception(id string) (Misconception, bool) {
	for _, misconception := range s.Misconceptions {
		if misconception.ID == id {
			return misconception, true
		}
	}
	return Misconception{}, false
}

type idSet map[string]struct{}

func (s idSet) add(kind, id string) error {
	if strings.TrimSpace(id) == "" {
		return fmt.Errorf("%s ID is empty", kind)
	}
	if _, exists := s[id]; exists {
		return fmt.Errorf("%s ID %q is duplicated", kind, id)
	}
	s[id] = struct{}{}
	return nil
}

func blank(values ...string) bool {
	for _, value := range values {
		if strings.TrimSpace(value) == "" {
			return true
		}
	}
	return false
}

func decodeStrict(raw []byte, target any) error {
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		return err
	}
	if _, err := decoder.Token(); !errors.Is(err, io.EOF) {
		return errors.New("unexpected content after the JSON value")
	}
	return nil
}
