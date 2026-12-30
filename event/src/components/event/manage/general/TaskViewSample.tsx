"use client";

import {ArrowLeft, ArrowRight, Bell, BookOpen, Download, FileText, Flag, Hourglass, Menu, Server, ShieldCheck, Trophy, UsersRound} from "lucide-react";
import type {ReactNode} from "react";
import {useT} from "@/i18n/useT";
import "./taskViewSample.css";

// The participant's task page as it is going to look (the «list» view with a module open), drawn with made-up data at
// its real size; the window around it is scaled down as a whole. It is a picture: nothing in it can be pressed, and a
// screen reader hears one caption. The real page takes its place once it is built.
// What a shorter window cannot show whole goes to a column outside its frame, so no line is cut.
export function TaskViewSample({title, logo, footer}: {title: string; logo: string; footer: ReactNode}) {
    const t = useT()
    const menu = [{label: t("nav.challenges"), Icon: Flag}, {label: t("nav.results"), Icon: Trophy}, {label: t("manage.settings.sample.mine"), Icon: UsersRound}, {label: t("manage.settings.sample.rules"), Icon: FileText}];
    const tasks = [100, 100, 200, 300, 300, 500, 200, 300, 800].map((points, index) => ({name: t(`manage.settings.sample.task${index + 1}`), points, state: index < 2 ? "ok" : index === 3 ? "open" : index === 2 || index === 4 ? "tried" : ""}));
    return <>
        <div className="event-sample__side">
            <div className="event-sample__brand">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local blob or the media proxy, shown as it is */}
                <img src={logo} alt="" /><b>{title}</b>
            </div>
            <div className="event-sample__clock"><span><Hourglass aria-hidden="true" />{t("manage.settings.sample.untilEnd")}</span><b>03:12:44</b></div>
            <div className="event-sample__nav"><div>
                {menu.map(({label, Icon}, index) => <span key={label} className={index ? undefined : "is-on"}><Icon aria-hidden="true" />{label}</span>)}
            </div></div>
            <div className="event-sample__foot">
                <span><ShieldCheck aria-hidden="true" />VPN</span>
                <span><Bell aria-hidden="true" />{t("inbox.title")}<em>2</em></span>
                <span><i>{t("manage.settings.sample.initials")}</i>{t("manage.settings.sample.person")}</span>
            </div>
        </div>
        <div className="event-sample__main">
            <div className="event-sample__bar"><Menu aria-hidden="true" /><b>{t("nav.challenges")}</b></div>
            <div className="event-sample__head">
                <span className="event-sample__back"><ArrowLeft aria-hidden="true" />{t("nav.challenges")}</span>
                <b className="event-sample__module">{t("manage.settings.sample.module")}</b>
                <span className="event-sample__solved">{t("manage.settings.sample.solved")}</span>
                <b className="event-sample__score">{t("manage.settings.sample.score")}</b>
                <i aria-hidden="true" />
            </div>
            <div className="event-sample__body">
                <div className="event-sample__list"><div>
                    <span><BookOpen aria-hidden="true" /><em>{t("manage.settings.sample.legend")}</em></span>
                    {tasks.map((task, index) => <span key={task.name} data-state={task.state || undefined}>
                        <small>{index + 1}</small><em>{task.name}</em>{task.state === "tried" && <i />}<b>{task.points}</b>
                    </span>)}
                </div></div>
                <div className="event-sample__task"><div>
                    <h4>4. {t("manage.settings.sample.task4")}</h4>
                    <div className="event-sample__tabs"><span className="is-on">{t("manage.settings.sample.tabTask")}</span><span>{t("manage.settings.sample.tabSolvers")}</span></div>
                    <p>{t("manage.settings.sample.text")}</p>
                    <div className="event-sample__host"><Server aria-hidden="true" />dc01<code>10.42.7.5</code></div>
                    <div className="event-sample__files"><span className="ib-link"><Download aria-hidden="true" />{t("manage.settings.sample.file")}</span></div>
                    <div className="event-sample__answer">
                        <span><b>{t("manage.settings.sample.answer")}</b><small>{t("manage.settings.sample.attempts")}</small></span>
                        <span className="ib-input">ICE{"{…}"}</span>
                    </div>
                    <div className="event-sample__send"><span className="ib-btn ib-btn--primary">{t("manage.settings.sample.send")}</span><b>{t("manage.settings.sample.next")}<ArrowRight aria-hidden="true" /></b></div>
                    <div><span className="ib-btn">{t("manage.settings.sample.hint")}</span></div>
                </div></div>
            </div>
            {footer}
        </div>
    </>;
}
