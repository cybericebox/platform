"use client";

import { useT } from "@/i18n/useT"
import Link from "next/link";
import {useContext, useEffect} from "react";
import {PageTitleContext} from "./pageTitle";
import {t} from "@/i18n/t";
import {goBack} from "./EventErrorScreen";
import {ErrorPage} from "./ErrorPage";
import {useInsideFrame} from "./insideFrame";

// «Page not found» inside this site: the error page with code 404, “Home” (the event home) and
// “Back”. A missing or unavailable EVENT is EventUnavailableScreen. `block` is the column inside the
// shell's content area (the shell keeps its navbar); without it the screen fills the viewport with the footer.
export function NotFoundScreen({title = t("error.notFound"), body = t("error.notFoundDescription"), block = false}: {
    title?: string;
    body?: string;
    block?: boolean;
}) {
    const t = useT()
    // Inside the event the way on is the tasks, in the panel its own first page; a guest, under the top bar, goes home.
    const inside = useInsideFrame();
    // In the panel the frame names the page by its address: here there is no page to name.
    const tell = useContext(PageTitleContext);
    useEffect(() => {
        tell("");
        return () => tell(null);
    }, [tell]);
    return <ErrorPage mode={block ? "block" : "page"} code={404} title={title} text={body}>
        <Link className="ib-btn ib-btn--primary" href={inside === "site" ? "/challenges" : inside === "panel" ? "/manage" : "/"}>{t(inside === "site" ? "content.page.openTasks" : "error.goHome")}</Link>
        <button type="button" className="ib-link" onClick={goBack}>{t("error.page.back")}</button>
    </ErrorPage>;
}
