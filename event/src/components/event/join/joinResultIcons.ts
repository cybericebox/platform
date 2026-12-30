import {CircleCheck, CircleX, Clock, type LucideIcon} from "lucide-react";
import type {JoinOutcome} from "./joinPreviewModel";

export const joinResultIcons: Record<JoinOutcome, LucideIcon> = {approved: CircleCheck, pending: Clock, rejected: CircleX};
