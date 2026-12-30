"use client";

import {useState} from "react";
import {ManageTable, ManageTableSearch} from "@/components/event/manage/ManageTable";
import {isFormField} from "@/components/event/manage/participantFormEditor";
import {useManager} from "@/components/event/manage/ManagerShell";
import type {ManageGenericForm} from "@/api/manageFormResponses";
import {PageMenu} from "@ui/page/PageMenu";
import {deleteItems} from "./formMenu";
import {getLocale} from "@/utils/language";
import {useT} from "@/i18n/useT";

// The forms of the event as a table: one row each, its name opens the editor.
export function FormsList({forms, onOpen, onDelete}: {forms: ManageGenericForm[]; onOpen: (id: string) => void; /** Absent for who may only read. */ onDelete?: (id: string) => void}) {
    const t = useT()
    const {event} = useManager();
    const [search, setSearch] = useState("");
    const found = forms.filter(form => form.Title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
    const menu = !!onDelete && forms.some(form => form.HasAnswers !== undefined);
    const updated = (value: string) => new Intl.DateTimeFormat(getLocale(), {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"}).format(new Date(value));
    return <ManageTable event={event} state={found.length ? "ready" : "empty"} emptyPicture={forms.length ? "search" : "form"} emptyMessage={forms.length ? t("manage.surveys.notFound") : t("manage.surveys.empty")} loadingLabel={t("manage.surveys.loading")} errorMessage={t("manage.surveys.loadFailed")} onRetry={() => undefined}
        cards label={t("manage.nav.surveys")} total={forms.length ? found.length : undefined}
        // Nothing to search in an empty section.
        toolbar={forms.length ? <ManageTableSearch value={search} onChange={setSearch} label={t("manage.surveys.search")} /> : undefined}
        head={<tr><th>{t("manage.surveys.title")}</th><th className="forms-num">{t("manage.surveys.col.questions")}</th><th>{t("manage.surveys.required")}</th><th>{t("manage.surveys.col.state")}</th><th>{t("manage.surveys.col.updated")}</th>{menu && <th className="forms-menu"><span className="ib-sr">{t("manage.shell.pageActions")}</span></th>}</tr>}>
        <tbody>{found.map(form => <tr key={form.ID}>
            <td><button type="button" className="forms-open" onClick={() => onOpen(form.ID)}>{form.Title}</button></td>
            <td className="forms-num">{form.Document.blocks.filter(isFormField).length}</td>
            <td>{form.Required ? t("common.yes") : "—"}</td>
            <td>{form.Enabled ? t("manage.surveys.enabled") : t("manage.surveys.off")}</td>
            <td><time dateTime={form.UpdatedAt}>{updated(form.UpdatedAt)}</time></td>
            {menu && <td className="forms-menu"><PageMenu label={t("manage.surveys.rowActions", {name: form.Title})} items={deleteItems(form, () => onDelete!(form.ID))} /></td>}
        </tr>)}</tbody>
    </ManageTable>;
}
