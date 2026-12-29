import type {ModeratorResultsTeam} from "@/api/manageResults";
import {t} from "@/i18n/t";

// The moderators team arrives without a name.
export function teamLabel(team: ModeratorResultsTeam): string {
    return team.Moderators ? t("manage.teams.moderatorsName") : team.Name;
}
