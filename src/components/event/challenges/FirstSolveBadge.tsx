import { useT } from "@/i18n/useT"
import {Droplet} from "lucide-react";

// “Icebreaker”: the mark of the team that solved a task first.
export function FirstSolveBadge() {
    const t = useT()
    return <span className="ib-tag ib-tag--sm ib-tag--info"><Droplet size={12} aria-hidden="true" />{t("participation.solves.firstBlood")}</span>;
}
