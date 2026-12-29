"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import {joinLinkExpiries, type JoinLinkExpiry} from "@/api/eventTeams";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EventSelect} from "@/components/ui/EventSelect";

// “Reissue”: the old link stops working; the captain picks how long the new one lives.
export function RegenerateLinkDialog({open, onClose, onRegenerate}: {open: boolean; onClose: () => void; onRegenerate: (expiry: JoinLinkExpiry) => Promise<void>}) {
    const t = useT()
    const [expiry, setExpiry] = useState<JoinLinkExpiry>("none");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    return <ConfirmDialog open={open} onCancel={() => { if (!busy) { setError(""); onClose(); } }} busy={busy} busyLabel={t("common.busy.regenerating")} error={error}
        title={t("participation.team.link.regenerateTitle")} description={t("participation.team.link.regenerateText")} confirmLabel={t("participation.team.link.regenerate")}
        onConfirm={async () => {
            setBusy(true);
            setError("");
            try { await onRegenerate(expiry); onClose(); } catch (failure) { setError(failure instanceof Error ? failure.message : ""); } finally { setBusy(false); }
        }}>
        <div className="ib-field"><span className="ib-field__label">{t("participation.team.link.expiry")}</span>
            <EventSelect ariaLabel={t("participation.team.link.expiry")} value={expiry} onValueChange={value => setExpiry(value as JoinLinkExpiry)} disabled={busy}
                options={joinLinkExpiries.map(value => ({value, label: t(`participation.team.link.expiry.${value}`)}))} />
        </div>
    </ConfirmDialog>;
}

