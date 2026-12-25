"use client";

import {createContext, useContext} from "react";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import type {OwnTeam} from "@/api/clientAuth";
import type {ParticipantEventInfo} from "@/types/participantEventInfo";

// What an approved participant's pages read: the event, the participant's own info and the team.
// GuestShell provides it and draws the sidebar frame (ParticipantTower).
export type ParticipantContextValue = {event: PublicEventInfo; participantInfo: ParticipantEventInfo; ownTeam: OwnTeam | null};
export const ParticipantContext = createContext<ParticipantContextValue | null>(null);
export const useParticipantContext = () => useContext(ParticipantContext);
