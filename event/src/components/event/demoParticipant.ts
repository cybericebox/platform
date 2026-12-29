// The demonstration stands in the very frame and pages of a participant: this is who they are drawn for. The settings
// are the event's own, the team is the one made in the demonstration, no person is behind it.
import type {ManageConfig} from "@/api/manage";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import type {ParticipantContextValue} from "./ParticipantShell";
import type {ParticipantPreviewState} from "./ParticipantPreview";

export function demoParticipant(event: PublicEventInfo, state: ParticipantPreviewState, config: ManageConfig | null): ParticipantContextValue | null {
    if (state.status !== 2) return null;
    const team = event.Participation === 1 ? state.team : null;
    return {event, ownTeam: team, participantInfo: {
        EventID: event.EventID, UseVPN: false, CanViewResults: true, ResultsAvailability: "available", ResultsPage: "", ResultsPageOwn: false, CanViewParticipants: false,
        Participation: event.Participation === 1 ? 1 : 0, TeamID: team?.ID ?? null, MinTeamSize: config?.MinTeamSize ?? null, MaxTeamSize: config?.MaxTeamSize ?? null,
        ShowDifficulty: config?.ShowDifficulty ?? true, BoardView: config?.BoardView ?? "list", HasInfrastructureChallenges: false, HintChargeMode: config?.HintChargeMode ?? "reward",
    }};
}
