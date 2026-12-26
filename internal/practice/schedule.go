package practice

import (
	"cmp"
	"slices"
	"time"
)

// Stage is how far a skill has come. A session records the stage it tested, and
// a schedule records the stage to test next.
type Stage int

const (
	StageFirst Stage = iota
	StageDay2
	StageDay7
	StageDay30
	// StageHeld means the skill was solved unaided at day 30.
	StageHeld
)

// gapBefore is the wait before each return. The days add up to 2, 7 and 30.
var gapBefore = map[Stage]int{StageDay2: 2, StageDay7: 5, StageDay30: 23}

const (
	missedGapDays = 1
	helpedGapDays = 3
	// earlyBy lets someone who practises at the same hour each day return a
	// little early. One day less this is still coldAfter.
	earlyBy = 4 * time.Hour
)

// Schedule is when one skill comes back. DueAt is nil when no return is planned.
type Schedule struct {
	SkillID string
	Stage   Stage
	DueAt   *time.Time
}

func (s Schedule) due(now time.Time) bool {
	return s.DueAt != nil && !s.DueAt.After(now)
}

// reschedule reads a finished session. Only a case solved with no help moves a
// skill to a longer gap; what the learner says about their confidence never does.
func (s Session) reschedule(unseenCases int, now time.Time) Schedule {
	next, days := s.Stage, missedGapDays
	switch {
	case s.Stage == StageFirst:
		next = StageDay2
		days = gapBefore[next]
	case s.Result == ResultUnaided:
		next = s.Stage + 1
		days = gapBefore[next]
	case s.Result == ResultHelped:
		days = helpedGapDays
	}
	schedule := Schedule{SkillID: s.SkillID, Stage: next}
	if next != StageHeld && unseenCases > 0 {
		due := now.Add(time.Duration(days)*24*time.Hour - earlyBy)
		schedule.DueAt = &due
	}
	return schedule
}

// oldestDue returns the return that has waited longest.
func oldestDue(schedules []Schedule, now time.Time) (Schedule, bool) {
	due := slices.DeleteFunc(slices.Clone(schedules), func(schedule Schedule) bool {
		return !schedule.due(now)
	})
	if len(due) == 0 {
		return Schedule{}, false
	}
	return slices.MinFunc(due, func(a, b Schedule) int {
		return cmp.Or(a.DueAt.Compare(*b.DueAt), cmp.Compare(a.SkillID, b.SkillID))
	}), true
}
