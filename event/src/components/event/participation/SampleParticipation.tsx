"use client";

import {useState} from "react";
import {useT} from "@/i18n/useT"
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {TeamRole, type TeamMember} from "@/api/eventTeams";
import type {ParticipationMember, ParticipationSolve} from "@/api/participationStats";
import {pointsLabel} from "@/components/event/challenges/hintModel";
import {HeadNumbers, SolvesTable} from "./participationBlocks";
import {MembersCard} from "./TeamMembers";
import {Section} from "./Section";

// What a participant's page looks like, for somebody of the staff who takes no part: every number here is made up
// in the browser, nothing is read from the server and nothing can be changed.
export function SampleParticipation({event, section}: {event: PublicEventInfo; section: "team" | "profile"}) {
    const t = useT()
    const [now] = useState(() => Date.now());
    const me = t("participation.sample.member");
    const other = t("participation.sample.otherMember");
    const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
    const solve = (index: number, points: number, minutes: number, who: string): ParticipationSolve => ({
        EventChallengeID: `00000000-0000-4000-8000-00000000000${index}`, ChallengeName: t("participation.sample.task", {number: index}), Category: t("participation.sample.module"),
        Points: points, SolvedAt: at(minutes), SolvedByUserID: null, SolvedByName: who, FirstBlood: false,
    });
    const solves = [solve(1, 300, 40, me), solve(2, 200, 25, me), solve(3, 300, 10, other)];
    const member = (index: number, name: string, role: number, own: boolean): TeamMember => ({UserID: `00000000-0000-4000-8000-00000000001${index}`, DisplayName: name, Role: role, Own: own, Pending: false});
    const share = (row: TeamMember, points: number, count: number): ParticipationMember => ({UserID: row.UserID, Name: row.DisplayName, Role: 2, JoinedAt: at(60), Points: points, Solves: count, FirstBloods: 0, Attempts: count, CorrectAttempts: count, Hints: 0});
    const roster = [member(1, me, TeamRole.Captain, true), member(2, other, TeamRole.Member, false)];
    const team = section === "team";
    return <div className="event-pp is-page">
        <section className="event-pp-head" aria-label={t(team ? "participation.team.title" : "participation.self.title")}>
            <h2 className="event-pp-head__name">{team ? t("participation.sample.team") : me}</h2>
            {team ? <p className="event-pp-facts"><span>{pointsLabel(800)}</span></p>
                : <HeadNumbers pointsLabel={t(event.Participation === 1 ? "participation.stats.myPoints" : "participation.stats.points")} points="500" solved={2} attempts={0} correct={0} firstBloods={0} hints={0} />}
        </section>
        {team
            ? <>
                <MembersCard event={event} roster={roster} onRetry={() => undefined} stats={[share(roster[0], 500, 2), share(roster[1], 300, 1)]} actions={() => null} count={2} />
                <Section title={t("participation.solves.teamFold", {count: solves.length})}><SolvesTable event={event} state="ready" solves={solves} now={now} showSolver title={t("participation.solves.teamTitle")} /></Section>
            </>
            : <SolvesTable event={event} state="ready" solves={solves.slice(0, 2)} now={now} showSolver={false} title={t("participation.solves.title")} />}
    </div>;
}
