"use client";

import { useT } from "@/i18n/useT"
import type {ComponentProps} from "react";
import {moduleFileUrl, type BoardStage} from "@/api/participantChallenges";
import {previewModuleFileUrl} from "@/api/participantPreview";
import {EventRichTextView} from "@/components/event/content/EventRichTextView";
import {richTextHasContent} from "@/components/event/content/richTextState";
import {useParticipantPreview} from "@/components/event/ParticipantPreview";
import {ModuleCover} from "@/components/event/ModuleCover";
import {AttachmentDownload} from "./AttachmentDownload";
import {labChallenge, type BigTask} from "./bigTaskModel";
import {descriptionValues} from "./descriptionValues";
import {ChallengeModal} from "./ChallengeModal";

export type TaskModalProps = Omit<ComponentProps<typeof ChallengeModal>, "challenge" | "stage" | "inline" | "labOnly" | "lead" | "onIntro" | "onClose" | "onOpeningChange">;

// The first screen of a module: its cover, the legend, the files of the whole module and its stand. It is read, not
// solved: it counts for nothing and holds no task back.
export function ModuleIntro({task, stages, modal, onStart}: {task: BigTask; stages: BoardStage[]; modal: TaskModalProps; onStart: () => void}) {
    const t = useT()
    const preview = useParticipantPreview(modal.eventID);
    const isPreview = modal.mode === "preview" || preview.active;
    const lab = labChallenge(task);
    const fileUrl = (fileID: string) => isPreview ? previewModuleFileUrl(modal.eventID, task.key, fileID) : moduleFileUrl(modal.eventID, task.key, fileID);
    const placeholders = task.storyPlaceholders ?? [];
    // The legend and the files of the module; its values come from the stand below, and read «—» until it runs.
    const legend = ({variables, links, openVariables}: Parameters<NonNullable<ComponentProps<typeof ChallengeModal>["lead"]>["render"]>[0]) => <>
        {richTextHasContent(task.story) && <div className="ib-cmodal__desc"><EventRichTextView value={task.story} variables={variables} links={links} openVariables={openVariables} /></div>}
        {task.files.length > 0 && <section className="ib-cmodal__blk">
            <h3>{t("challenges.modal.files")}</h3>
            <ul className="ib-cmodal__files">{task.files.map(file => <li key={file.FileID}>
                <AttachmentDownload url={fileUrl(file.FileID)} name={file.Name} size={file.Size} />
            </li>)}</ul>
        </section>}
    </>;
    return <section className="event-intro" aria-labelledby="event-intro-title">
        <h2 className="ib-cmodal__title" id="event-intro-title" tabIndex={-1}>{t("challenges.intro.title")}</h2>
        {task.coverURL
            // A picture of the organizer's: the box gives its size.
            // eslint-disable-next-line @next/next/no-img-element
            ? <img className="event-intro__cover" src={task.coverURL} alt="" referrerPolicy="no-referrer" />
            : <span className="event-intro__drawn"><ModuleCover cover={task.cover} title={task.title} /></span>}
        {lab
            ? <ChallengeModal {...modal} inline labOnly lead={{placeholders, render: legend}} challenge={lab} stage={stages.find(item => item.ID === lab.StageID) ?? null} onClose={() => undefined} />
            : legend({...descriptionValues(placeholders, undefined), openVariables: {}})}
        <button type="button" className="ib-btn ib-btn--primary event-intro__start" onClick={onStart}>{t("challenges.intro.start")}</button>
    </section>;
}
