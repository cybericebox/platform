package event

import (
	"time"

	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
)

// configFacts is the short before and after of a change of the event settings: only the settings that changed, each as a
// flag, a number or a mode. Authored text (the description, the signature, the lab policy) is reported as "changed"
// without its value: the log says that it changed, not what the organizer wrote.
func configFacts(before, after eventConfigModel.EventConfig) (b, a eventJournalModel.Facts) {
	b, a = eventJournalModel.Facts{}, eventJournalModel.Facts{}
	put := func(name string, from, to any) {
		if from != to {
			b[name], a[name] = from, to
		}
	}
	limit := func(v *int32) any {
		if v == nil {
			return nil
		}
		return int(*v)
	}
	participation := func(v *eventConfigModel.Participation) any {
		if v == nil {
			return nil
		}
		return int(*v)
	}
	put("participation", participation(before.Participation), participation(after.Participation))
	put("registration", int(before.Registration), int(after.Registration))
	put("scoreboard_visibility", int(before.ScoreboardVisibility), int(after.ScoreboardVisibility))
	put("participants_visibility", int(before.ParticipantsVisibility), int(after.ParticipantsVisibility))
	put("max_team_size", int(before.MaxTeamSize), int(after.MaxTeamSize))
	put("min_team_size", limit(before.MinTeamSize), limit(after.MinTeamSize))
	put("max_teams", limit(before.MaxTeams), limit(after.MaxTeams))
	put("venue", string(before.Venue.OrDefault()), string(after.Venue.OrDefault()))
	put("allow_pseudonyms", before.AllowPseudonyms, after.AllowPseudonyms)
	put("show_difficulty", before.ShowDifficulty, after.ShowDifficulty)
	put("show_tags", before.ShowTags, after.ShowTags)
	put("board_view", before.BoardView.String(), after.BoardView.String())
	put("part_names_before_open", before.ShowPartNamesBeforeOpen, after.ShowPartNamesBeforeOpen)
	put("hint_charge_mode", int(before.HintChargeMode), int(after.HintChargeMode))
	put("max_flag_attempts", limit(before.MaxFlagAttempts), limit(after.MaxFlagAttempts))
	put("task_reveal_mode", string(before.TaskRevealMode), string(after.TaskRevealMode))
	put("stand_teardown_minutes", int(before.StandTiming.TeardownDelayMinutes), int(after.StandTiming.TeardownDelayMinutes))
	put("countdown_show_start", before.Countdown.ShowStart, after.Countdown.ShowStart)
	put("countdown_show_finish", before.Countdown.ShowFinish, after.Countdown.ShowFinish)
	put("countdown_finish_minutes", int(before.Countdown.FinishMinutes), int(after.Countdown.FinishMinutes))
	put("countdown_finish_mode", string(before.Countdown.FinishMode), string(after.Countdown.FinishMode))
	put("results_freeze_enabled", before.Results.FreezeEnabled, after.Results.FreezeEnabled)
	put("results_freeze_start_mode", string(before.Results.FreezeStartMode.OrDefault()), string(after.Results.FreezeStartMode.OrDefault()))
	put("results_freeze_minutes", int(before.Results.FreezeMinutes), int(after.Results.FreezeMinutes))
	put("results_freeze_at", instant(before.Results.FreezeAt), instant(after.Results.FreezeAt))
	put("results_freeze_end_mode", string(before.Results.FreezeEndMode), string(after.Results.FreezeEndMode))
	put("results_live_freeze", before.Results.LiveFreeze, after.Results.LiveFreeze)
	put("results_last_answer_shown", before.Results.TeamDetail.ShowsLastAnswer(), after.Results.TeamDetail.ShowsLastAnswer())
	put("results_opened", before.Results.OpenedAt != nil, after.Results.OpenedAt != nil)
	changed := func(name string, differs bool) {
		if differs {
			b[name], a[name] = false, true
		}
	}
	changed("theme_changed", before.Theme != after.Theme)
	changed("preview_description_changed", before.PreviewDescription != after.PreviewDescription)
	changed("preview_picture_changed", before.PreviewPicture != after.PreviewPicture)
	changed("footer_signature_changed", string(before.FooterSignature) != string(after.FooterSignature))
	changed("results_banner_changed", before.Results.FreezeBannerText != after.Results.FreezeBannerText || before.Results.FreezeBannerLevel != after.Results.FreezeBannerLevel)
	changed("lab_policy_changed", before.LabPolicy.SnapshotMode != after.LabPolicy.SnapshotMode ||
		before.LabPolicy.RetentionMinutes != after.LabPolicy.RetentionMinutes ||
		limit(before.LabPolicy.MaxActiveLabsPerTeam) != limit(after.LabPolicy.MaxActiveLabsPerTeam))
	return b, a
}

// instant is a moment of the settings as the journal writes it; nil when unset.
func instant(at *time.Time) any {
	if at == nil {
		return nil
	}
	return at.UTC().Format(time.RFC3339)
}
