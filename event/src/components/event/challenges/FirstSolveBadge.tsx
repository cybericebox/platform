import { useT } from "@/i18n/useT"
import {IceBreaker} from "@ui/icons/ice-breaker";

// “Icebreaker”: the mark of the team that solved a task first.
export function FirstSolveBadge() {
    const t = useT()
    return <span className="ib-tag ib-tag--sm ib-tag--info"><IceBreaker size={14} aria-hidden="true" />{t("participation.solves.firstBlood")}</span>;
}
