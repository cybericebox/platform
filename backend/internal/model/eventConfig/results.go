package eventConfigModel

import (
	"strings"
	"time"
	"unicode/utf8"

	siteBannerModel "github.com/cybericebox/platform/backend/internal/model/siteBanner"
)

const (
	defaultResultsFreezeMinutes int32 = 60
	maxResultsFreezeMinutes     int32 = 1440
	defaultResultsChartTeams    int32 = 10
	maxResultsChartTeams        int32 = 10
	maxResultsRowsLimit         int32 = 1000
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

// ResultsDetail is how much of the results participants get. full: the table with solves per team, the chart history
// and the last-solve time; totals: place, team and sum only.
type ResultsDetail string

const (
	DetailFull   ResultsDetail = "full"
	DetailTotals ResultsDetail = "totals"
)

// OrDefault preserves today's behavior (full) for a legacy zero value.
func (d ResultsDetail) OrDefault() ResultsDetail {
	if d == "" {
		return DetailFull
	}
	return d
}

// Valid reports whether the value is one of the two (an empty value counts as the default).
func (d ResultsDetail) Valid() bool {
	return d.OrDefault() == DetailFull || d.OrDefault() == DetailTotals
}

// Totals: only place, team and sum are shown.
func (d ResultsDetail) Totals() bool { return d.OrDefault() == DetailTotals }

// TeamDetail is what a team sees of its own work. minimal: solved or not and the attempts left (when limited); normal: plus
// the last answer, the attempts used and who of the team solved it and when; full: plus the history of its answers.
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

// ShowsHistory: the history of the team's answers to a task is readable.
func (d TeamDetail) ShowsHistory() bool { return d.OrDefault() == TeamDetailFull }

// ResultsSettings is the public results page policy: the scoreboard freeze
// before the finish and how the page presents the table and the chart.
type ResultsSettings struct {
	FreezeEnabled bool
	// FreezeMinutes: the freeze starts this long before the effective finish.
	FreezeMinutes int32
	// FreezeEndMode: automatically at the finish, or only by a moderator's opening.
	FreezeEndMode FreezeEndMode
	// Empty authored text uses the client's localized default message.
	FreezeBannerText  string
	FreezeBannerLevel siteBannerModel.Level
	// OpenedAt: a moderator ended the freeze ("Open results").
	OpenedAt *time.Time
	// LiveFreeze: the live screen honours the freeze too.
	LiveFreeze   bool
	ChartEnabled bool
	ChartTeams   int32
	// RowsLimit: nil shows every ranked row, else the top N.
	RowsLimit *int32
	// What participants see, changeable at any moment of a running event (the organizer's decision). They bind the
	// participants only: staff and the live screen always see everything.
	SolvesVisibility SolvesVisibility
	// ShowOwnPoints false: participant answers carry neither the own team's total nor its place.
	ShowOwnPoints bool
	ResultsDetail ResultsDetail
	// TeamDetail: how much a team sees of its own work.
	TeamDetail TeamDetail
}

func DefaultResultsSettings() ResultsSettings {
	return ResultsSettings{FreezeMinutes: defaultResultsFreezeMinutes, FreezeEndMode: FreezeEndAtFinish, FreezeBannerLevel: siteBannerModel.LevelWarning, LiveFreeze: true, ChartEnabled: true, ChartTeams: defaultResultsChartTeams,
		SolvesVisibility: SolvesNames, ShowOwnPoints: true, ResultsDetail: DetailFull, TeamDetail: TeamDetailNormal}
}

func (s ResultsSettings) valid() bool {
	level := FreezeBannerLevelOrDefault(s.FreezeBannerLevel)
	return s.FreezeMinutes >= 1 && s.FreezeMinutes <= maxResultsFreezeMinutes &&
		(s.FreezeEndMode.OrDefault() == FreezeEndAtFinish || s.FreezeEndMode == FreezeEndManual) &&
		utf8.RuneCountInString(strings.TrimSpace(s.FreezeBannerText)) <= siteBannerModel.MaxTextLen &&
		(level == siteBannerModel.LevelInfo || level == siteBannerModel.LevelWarning || level == siteBannerModel.LevelCritical) &&
		s.SolvesVisibility.Valid() && s.ResultsDetail.Valid() && s.TeamDetail.Valid() &&
		s.ChartTeams >= 1 && s.ChartTeams <= maxResultsChartTeams &&
		(s.RowsLimit == nil || (*s.RowsLimit >= 1 && *s.RowsLimit <= maxResultsRowsLimit))
}

// FrozenAt is the freeze moment for an event finishing at finish: nil when
// the freeze is off or the event has no finish.
func (s ResultsSettings) FrozenAt(finish *time.Time) *time.Time {
	if !s.FreezeEnabled || finish == nil {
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
		(s.FreezeEndMode.OrDefault() == FreezeEndManual || now.Before(*finish))
}
