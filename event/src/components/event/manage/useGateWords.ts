"use client";

import {useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {getPageGate, putPageGate, type AgreeAlign, type PageGate} from "@/api/managePageGates";
import {ManageApiError} from "@/api/manage";
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";
import {savedToast} from "@/components/ui/feedback";
import {toastFailure} from "@/components/ui/toastApiError";
import {useT} from "@/i18n/useT";
import {pageGateKey} from "./pageGate";

export type WordsField = "AgreeText" | "AgreedText";
type Words = {AgreeText: string; AgreedText: string; AgreeAlign: AgreeAlign};

/**
 * The words of the agreement button and its place. Participants read them, so the person saves them (root AGENTS.md,
 * «Feedback»): written in the settings or on the button of the preview, both into one unsaved change. The switch of the
 * agreement saves by itself and does not touch them.
 */
export function useGateWords(eventID: string, pageID: string | undefined, canManage: boolean) {
    const t = useT();
    const queryClient = useQueryClient();
    const key = pageGateKey(eventID, pageID ?? "");
    const gate = useQuery({queryKey: key, queryFn: () => getPageGate(eventID, pageID!), enabled: !!pageID, retry: false, refetchOnWindowFocus: false});
    const [edit, setEdit] = useSessionDraftState<{page: string; value: Partial<Words>} | null>("page-agreement-words", null);
    const [saving, setSaving] = useState(false);
    const [errors, setErrors] = useState<Partial<Record<WordsField, string>>>({});
    const stored: Words = {AgreeText: gate.data?.AgreeText ?? "", AgreedText: gate.data?.AgreedText ?? "", AgreeAlign: gate.data?.AgreeAlign ?? "left"};
    const typed = edit && edit.page === pageID ? edit.value : {};
    const shown: Words = {...stored, ...typed};
    const changed = (Object.keys(typed) as (keyof Words)[]).filter(field => shown[field].trim() !== stored[field]);
    const dirty = !!gate.data && changed.length > 0;
    useDraftDirty("page-agreement-words", gate.data ? dirty : undefined);

    function change<Field extends keyof Words>(field: Field, value: Words[Field]) {
        if (!pageID || !canManage) return;
        setErrors(current => ({...current, [field]: ""}));
        setEdit(current => ({page: pageID, value: {...(current?.page === pageID ? current.value : {}), [field]: value}}));
    }
    const discard = () => {setEdit(null); setErrors({});};

    async function save() {
        if (!pageID || !canManage || !dirty || saving) return;
        const blocks = queryClient.getQueryData<PageGate>(key)?.Blocks ?? gate.data!.Blocks;
        const word = (field: WordsField) => changed.includes(field) ? shown[field].trim() : undefined;
        const sent = edit;
        setSaving(true);
        try {
            const answer = await putPageGate(eventID, pageID, blocks, false, word("AgreeText"), changed.includes("AgreeAlign") ? shown.AgreeAlign : undefined, word("AgreedText"));
            queryClient.setQueryData<PageGate>(key, current => ({...answer, Total: answer.Total ?? current?.Total}));
            // What was typed while it was being saved stays to be saved.
            setEdit(current => current === sent ? null : current);
            savedToast(t, "saved.agreement");
        } catch (failure) {
            // The typed words stay. A refused word is said beside its field only when it is the one word sent.
            const texts = changed.filter((field): field is WordsField => field !== "AgreeAlign");
            if (failure instanceof ManageApiError && failure.status === 400 && texts.length === 1) setErrors({[texts[0]]: t("manage.agreement.buttonInvalid")});
            else toastFailure(failure, t("manage.agreement.saveFailed"));
        } finally {setSaving(false);}
    }

    return {shown, dirty, saving, errors, change, discard, save};
}
export type GateWords = ReturnType<typeof useGateWords>;
