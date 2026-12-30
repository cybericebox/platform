"use client";

import Link from "next/link";
import {useT} from "@/i18n/useT";
import {tPlural} from "@/i18n/t";
import {PageAction, PageName} from "@/components/event/manage/PageLine";
import {useManager} from "@/components/event/manage/ManagerShell";
import {useSetup} from "../setup/useSetup";
import {obligatory} from "../setup/setupModel";
import {Attention} from "./Attention";
import {Issue} from "./Issue";
import {NowCard} from "./NowCard";
import {Tiles} from "./Tiles";
import {useOverview} from "./useOverview";
import {atLabel, shortMoment} from "./nowModel";

// Until the event is published there is nothing to run or announce: the page says what is to be done first.
export function BeforePublish({eventID, start, end}: {eventID: string; start: string | null; end: string | null}) {
    const t = useT()
    const {canManage} = useManager();
    const setup = useSetup(eventID);
    const numbers = useOverview(eventID).data?.Numbers;
    const tile = (value: number | null | undefined, key: string) => ({value: value ?? null, label: tPlural(key, value ?? 0)});
    // The same steps «Підготовка» and its badge count.
    const required = (setup?.steps ?? []).filter(obligatory);
    const {done = 0, total = 0} = setup?.summary ?? {};
    // The four steps the event cannot do without have their own words; any other keeps the words of the preparation.
    const words = ["schedule", "challenges", "participation", "publish"];
    const at = (iso: string | null) => iso ? shortMoment(iso) : t("manage.now.notSet");
    return <div className="event-manage-settings event-now">
        <PageName>{t("manage.now.title")}</PageName>
        <PageAction><Link className="ib-btn ib-btn--primary" href="/manage/setup">{t(canManage ? "manage.now.continueSetup" : "manage.now.viewSetup")}</Link></PageAction>
        <NowCard name={t("manage.now.start")} chip={t("manage.now.chip.draft")} label="" big={start ? t("manage.now.draftStart", {time: atLabel(start, 0)}) : t("manage.now.noStart")} fill={0} points={[
            {key: "start", at: 0, label: t("manage.now.point.start", {time: at(start)}), main: true, reached: false},
            {key: "end", at: 100, label: t("manage.now.point.end", {time: at(end)}), main: true, reached: false},
        ]} />
        <div className="event-now__row2">
            <Attention title={t("manage.now.first")} calm={t("manage.now.calm")}
                aside={total > 0 ? t("manage.now.ready", {done, total}) : undefined}
                head={total > 0 ? <span className="event-now__progress" aria-hidden="true"><span style={{width: `${done / total * 100}%`}} /></span> : undefined}>
                {required.filter(step => step.status !== "done").map(step => <Issue key={step.id} href={step.href} quiet={step.id === "publish"}
                    title={words.includes(step.id) ? t(`manage.now.todo.${step.id}`) : t(`manage.setup.step.${step.id}`)}
                    detail={words.includes(step.id) ? t(`manage.now.todo.${step.id}Note`) : t(`manage.setup.detail.${step.detail}`, step.vars)} />)}
            </Attention>
            <Tiles items={[tile(numbers?.Participants, "manage.now.participants"), tile(numbers?.Modules, "manage.now.modulesCount"), tile(numbers?.Organisers, "manage.now.organisers"), tile(numbers?.Pages, "manage.now.pagesCount")]} />
        </div>
    </div>;
}
