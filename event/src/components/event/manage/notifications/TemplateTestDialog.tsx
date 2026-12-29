"use client";

import toast from "react-hot-toast";
import {TestSendDialog, type TestVariable} from "@ui/templates/test/TestSendDialog";
import {ManageApiError} from "@/api/manage";
import {useT} from "@/i18n/useT";

// The server takes the event and the person from the request itself, so these are not asked.
const fixed = (name: string) => name.startsWith("event_") || name.startsWith("user_") || name === "scope_event_id";

// A test of an event's template to oneself: only the changed values travel, the rest are the server's samples.
export function TemplateTestDialog({title, note, variables, inbox = false, send, onClose}: {
    title: string; note?: string; variables: TestVariable[];
    /** A site message: it arrives in «Вхідні», there is no letter and no send journal to look in. */
    inbox?: boolean;
    send: (variables: Record<string, string>) => Promise<{Recipient: string}>; onClose: () => void;
}) {
    const t = useT();
    const asked = variables.filter(variable => !fixed(variable.Name));
    return <TestSendDialog title={title} note={note ?? t("manage.email.testHint")} variables={asked} onClose={onClose}
        errorText={failure => t(failure instanceof ManageApiError && failure.status === 429 ? "manage.email.testTooMany" : "manage.email.testError")}
        onSend={async values => {
            const changed = Object.fromEntries(asked.filter(variable => values[variable.Name] !== variable.Default).map(variable => [variable.Name, values[variable.Name] ?? ""]));
            const result = await send(changed);
            if (!inbox) {toast.success(t("manage.email.testSent", {recipient: result.Recipient})); return;}
            window.dispatchEvent(new Event("cybericebox:inbox-updated"));
            toast.success(current => <span className="flex items-center gap-3">
                {t("manage.email.testInbox")}
                <button type="button" className="ib-btn" onClick={() => {toast.dismiss(current.id); window.dispatchEvent(new Event("cybericebox:inbox-open", {cancelable: true}));}}>{t("manage.email.openInbox")}</button>
            </span>);
        }} />;
}
