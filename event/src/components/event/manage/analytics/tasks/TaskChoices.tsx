import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {Check} from "lucide-react";
import type {AnalyticsChoices} from "@/api/manageAnalyticsTasks";
import {useManager} from "@/components/event/manage/ManagerShell";
import {ManageTable} from "@/components/event/manage/ManageTable";
import {useModeText} from "../modeText";

const number = () => new Intl.NumberFormat(getLocale());

// What the teams chose in a choice or a matching task: one plain table per variant.
export function TaskChoices({choices}: {choices: AnalyticsChoices}) {
    const t = useT()
    const {event} = useManager();
    const {tm} = useModeText();
    const match = choices.Type === "match";
    return <>{choices.Variants.map(variant => {
        const rows = match
            ? variant.Pairs.map(pair => ({key: `${pair.LeftText}\u0000${pair.RightText}`, text: `${pair.LeftText} — ${pair.RightText}`, correct: pair.Correct, teams: pair.Teams}))
            : variant.Options.map(option => ({key: option.ID, text: option.Text, correct: option.Correct, teams: option.Teams}));
        return <div key={variant.VariantIndex} className="event-analytics-drawer__variant">
            {choices.Variants.length > 1 && <h4>{tm("manage.analytics.tasks.detail.variant", {number: variant.VariantIndex + 1, teams: number().format(variant.Teams)})}</h4>}
            <div className="event-analytics-tasks__table event-analytics-tasks__table--drawer">
                <ManageTable emptyPicture="table" cards fit event={event} state={rows.length ? "ready" : "empty"} loadingLabel={t("manage.analytics.tasks.detail.loading")} emptyMessage={t("manage.analytics.tasks.detail.choicesEmpty")} errorMessage={t("manage.analytics.tasks.detail.choicesFailed")} onRetry={() => undefined}
                    head={<tr>
                        <th scope="col">{t(match ? "manage.analytics.tasks.detail.col.pair" : "manage.analytics.tasks.detail.col.option")}</th>
                        <th scope="col">{t("manage.analytics.tasks.detail.col.correct")}</th>
                        <th scope="col" className="ib-num">{tm("manage.analytics.tasks.detail.col.teams")}</th>
                    </tr>}>
                    <tbody>{rows.map(row => <tr key={row.key}>
                        <td>{row.text}</td>
                        <td>{row.correct && <Check className="ib-icon" role="img" aria-label={t("manage.analytics.tasks.detail.col.correct")} />}</td>
                        <td className="ib-num">{number().format(row.teams)}</td>
                    </tr>)}</tbody>
                </ManageTable>
            </div>
        </div>;
    })}</>;
}
