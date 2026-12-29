"use client";

import type {ReactNode} from "react";
import type {SnapshotPlaceholder} from "@/api/participantChallenges";
import {DialogModal} from "@/components/event/DialogModal";
import {EventRichTextView} from "@/components/event/content/EventRichTextView";
import {richTextHasContent} from "@/components/event/content/richTextState";
import {hintPlainText} from "@/components/event/challenges/hintModel";
import {placeholderChips} from "@/components/event/challenges/placeholderLabel";
import {useT} from "@/i18n/useT";

export type PreviewTask = {
    key: string; name: string;
    /** Names the task above its facts even when it is the only one. */
    heading?: boolean;
    /** Short facts beside the name: the difficulty, the number of hints. */
    facts?: string[];
    /** The text of the task, where the caller has it. */
    text?: unknown; placeholders?: SnapshotPlaceholder[];
    /** More text blocks (a theory task). */
    texts?: unknown[];
    options?: string[];
    /** The names of the files the task offers. */
    files?: string[];
    hints?: {ID: string; Text: string}[];
};

/** Reading a module or one of its tasks: a window of its own, over whatever opened it. */
export function TaskPreviewDialog({title, description, tasks, tools, onClose}: {title: string; description?: ReactNode; tasks: PreviewTask[]; tools?: ReactNode; onClose: () => void}) {
    const t = useT()
    return <DialogModal open onClose={onClose} size="lg" title={title} description={description}
        footer={<button className="ib-btn" type="button" onClick={onClose}>{t("common.close")}</button>}>
        <div className="event-task-preview">
            {tools}
            {tasks.map(task => <section key={task.key} aria-label={task.name}>
                {(task.heading || !!task.facts?.length) && <h3>{task.heading && <span>{task.name}</span>}{task.facts?.map(fact => <small key={fact}>{fact}</small>)}</h3>}
                {[task.text, ...task.texts ?? []].map((text, index) => typeof text === "string" ? !!text && <p key={index}>{text}</p>
                    : richTextHasContent(text) && <EventRichTextView key={index} value={text} variables={placeholderChips(task.placeholders ?? [])} />)}
                {!!task.options?.length && <ul className="event-task-preview__options">{task.options.map((option, index) => <li key={index}>{option}</li>)}</ul>}
                {!!task.files?.length && <><h4>{t("manage.exercises.attachDialog.files")}</h4>
                    <ul>{task.files.map((file, index) => <li key={index}>{file}</li>)}</ul></>}
                {!!task.hints?.length && <><h4>{t("manage.exercises.hints.title")}</h4>
                    <ol>{task.hints.map(hint => <li key={hint.ID}>{hintPlainText(hint.Text) || t("manage.exercises.hints.noText")}</li>)}</ol></>}
            </section>)}
        </div>
    </DialogModal>;
}
