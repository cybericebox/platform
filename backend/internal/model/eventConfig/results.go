package eventConfigModel

import (
	"strings"
	"time"
	"unicode/utf8"

	siteBannerModel "github.com/cybericebox/platform/backend/internal/model/siteBanner"
)

const (
	defaultResultsFreezeMinutes int32 = 60
	// The longest freeze: a year. The use case holds it to the length of the event.
	maxResultsFreezeMinutes int32 = 527040
	// ResultsChartTeams is how many top teams the chart of the results page draws.
	ResultsChartTeams int32 = 10
)

type FreezeEndMode string

const (
	FreezeEndAtFinish FreezeEndMode = "at_finish"
	FreezeEndManual   FreezeEndMode = "manual"
)

// OrDefault preserves the automatic finish behavior for legacy zero values.
func (mode FreezeEndMode) OrDefault() FreezeEndMode {
	if mode == "" {
		return FreezeEndAtFinish
	}
	return mode
}

// FreezeBannerLevelOrDefault preserves the warning presentation for legacy settings.
func FreezeBannerLevelOrDefault(level siteBannerModel.Level) siteBannerModel.Level {
	if level == "" {
		return siteBannerModel.LevelWarning
	}
	return level
}

// SolvesVisibility is what participants may learn about who solved a task. names: who solved it, when, and the
// number of teams; count: only the number of teams; hidden: neither. Staff and the live screen always see everything.
type SolvesVisibility string

const (
	SolvesNames  SolvesVisibility = "names"
	SolvesCount  SolvesVisibility = "count"
	SolvesHidden SolvesVisibility = "hidden"
)

// OrDefault preserves today's behavior (names) for a legacy zero value.
func (v SolvesVisibility) OrDefault() SolvesVisibility {
	if v == "" {
		return SolvesNames
	}
	return v
}

// Valid reports whether the value is one of the three (an empty value counts as the default).
func (v SolvesVisibility) Valid() bool {
	switch v.OrDefault() {
	case SolvesNames, SolvesCount, SolvesHidden:
		return true
	}
	return false
}

// ShowsCount: the number of teams that solved a task is shown.
func (v SolvesVisibility) ShowsCount() bool { return v.OrDefault() != SolvesHidden }

// ShowsNames: who solved a task, and when, is shown.
func (v SolvesVisibility) ShowsNames() bool { return v.OrDefault() == SolvesNames }

// TeamDetail is what a team sees of its own work: whether its last answer is shown. minimal: solved or not and the
// attempts left (when limited); normal: plus the last answer, the attempts used and who of the team solved it and when.
// full is a value of earlier versions and means the same as normal.
type TeamDetail string

const (
	TeamDetailMinimal TeamDetail = "minimal"
	TeamDetailNormal  TeamDetail = "normal"
	TeamDetailFull    TeamDetail = "full"
)

// OrDefault is normal for a legacy zero value.
func (d TeamDetail) OrDefault() TeamDetail {
	if d == "" {
		return TeamDetailNormal
	}
	return d
}

// Valid reports whether the value is one of the three (an empty value counts as the default).
func (d TeamDetail) Valid() bool {
	switch d.OrDefault() {
	case TeamDetailMinimal, TeamDetailNormal, TeamDetailFull:
		return true
	}
	return false
}

// ShowsLastAnswer: the last answer, the attempts used and the solver are shown.
func (d TeamDetail) ShowsLastAnswer() bool { return d.OrDefault() != TeamDetailMinimal }

// TeamDetailFor is the stored value of the "show the last answer" setting.
func TeamDetailFor(showLastAnswer bool) TeamDetail {
	if showLastAnswer {
		return TeamDetailNormal
	}
	return TeamDetailMinimal
}

// FreezeStartMode is how the start of the freeze is set.
type FreezeStartMode string

const (
	// FreezeStartBeforeFinish: FreezeMinutes before the effective finish.
	FreezeStartBeforeFinish FreezeStartMode = "before_finish"
	// FreezeStartAtTime: at the fixed moment FreezeAt.
	FreezeStartAtTime FreezeStartMode = "at_time"
)

// OrDefault is before_finish for a legacy zero value.
func (m FreezeStartMode) OrDefault() FreezeStartMode {
	if m == "" {
		return FreezeStartBeforeFinish
	}
	return m
}

// Valid reports whether the value is one of the two (an empty value counts as the default).
func (m FreezeStartMode) Valid() bool {
	return m.OrDefault() == FreezeStartBeforeFinish || m == FreezeStartAtTime
}

// ResultsSettings is the public results page policy: the scoreboard freeze
// before the finish and how the page presents the table and the chart.
type ResultsSettings struct {
	FreezeEnabled bool
	// FreezeStartMode picks which of FreezeMinutes and FreezeAt starts the freeze.
	FreezeStartMode FreezeStartMode
	// FreezeMinutes: the freeze starts this long before the effective finish.
	FreezeMinutes int32
	// FreezeAt: the fixed start of the freeze, read only in the at_time mode.
	FreezeAt *time.Time
	// FreezeEndMode: automatically at the finish, or only by a moderator's opening.
	FreezeEndMode FreezeEndMode
	// Empty authored text uses the client's localized default message.
	FreezeBannerText  string
	FreezeBannerLevel siteBannerModel.Level
	// OpenedAt: a moderator ended the freeze ("Open results").
	OpenedAt *time.Time
	// LiveFreeze: the live screen honours the freeze too.
	LiveFreeze bool
	// What participants see, changeable at any moment of a running event (the organizer's decision). They bind the
	// participants only: staff and the live screen always see everything.
	SolvesVisibility SolvesVisibility
	// TeamDetail: how much a team sees of its own work.
	TeamDetail TeamDetail
}

func DefaultResultsSettings() ResultsSettings {
	return ResultsSettings{FreezeMinutes: defaultResultsFreezeMinutes, FreezeEndMode: FreezeEndAtFinish, FreezeBannerLevel: siteBannerModel.LevelWarning, LiveFreeze: true,
		FreezeStartMode: FreezeStartBeforeFinish, SolvesVisibility: SolvesNames, TeamDetail: TeamDetailNormal}
}

func (s ResultsSettings) valid() bool {
	level := FreezeBannerLevelOrDefault(s.FreezeBannerLevel)
	return s.FreezeMinutes >= 1 && s.FreezeMinutes <= maxResultsFreezeMinutes &&
		(s.FreezeEndMode.OrDefault() == FreezeEndAtFinish || s.FreezeEndMode == FreezeEndManual) &&
		utf8.RuneCountInString(strings.TrimSpace(s.FreezeBannerText)) <= siteBannerModel.MaxTextLen &&
		(level == siteBannerModel.LevelInfo || level == siteBannerModel.LevelWarning || level == siteBannerModel.LevelCritical) &&
		s.FreezeStartMode.Valid() && (!s.FreezeEnabled || s.FreezeStartMode.OrDefault() != FreezeStartAtTime || s.FreezeAt != nil) &&
		s.SolvesVisibility.Valid() && s.TeamDetail.Valid()
}

// FrozenAt is the freeze moment for an event finishing at finish (nil: no end): the one place every reader of the
// freeze takes it from. Nil when the freeze is off, or counts back from a finish the event does not have.
func (s ResultsSettings) FrozenAt(finish *time.Time) *time.Time {
	if !s.FreezeEnabled {
		return nil
	}
	if s.FreezeStartMode.OrDefault() == FreezeStartAtTime {
		if s.FreezeAt == nil {
			return nil
		}
		at := *s.FreezeAt
		return &at
	}
	if finish == nil {
		return nil
	}
	at := finish.Add(-time.Duration(s.FreezeMinutes) * time.Minute)
	return &at
}

// FreezeActive reports whether the freeze has started and has not been opened.
// Automatic mode ends at the finish; manual mode continues until a moderator opens it.
func (s ResultsSettings) FreezeActive(finish *time.Time, now time.Time) bool {
	frozenAt := s.FrozenAt(finish)
	return frozenAt != nil && s.OpenedAt == nil && !now.Before(*frozenAt) &&
		(s.FreezeEndMode.OrDefault() == FreezeEndManual || finish == nil || now.Before(*finish))
}
