"use client";

import { useT } from "@/i18n/useT"
import {TriangleAlert} from "lucide-react";
import {t} from "@/i18n/t";
import {overloadedMessage} from "@/i18n/apiError";
import {LoadErrorPicture} from "@ui/state-pictures/StatePicture";
import {openSecurity, SECOND_FACTOR_NEEDED} from "@/lib/secondFactorNeeded";
import {idOrigin} from "@/utils/origins";

// Error code carried by an API error (numeric Status.Code first, then the HTTP status).
function errorCode(error: unknown): number | undefined {
    if (!error || typeof error !== "object") return undefined;
    const {code, status} = error as {code?: unknown; status?: unknown};
    if (typeof code === "number") return code;
    return typeof status === "number" && status > 0 ? status : undefined;
}

// The only load-error state inside a page or block: the EventErrorScreen warning mark
// at block scale, a title (the context message), one line of help and “Try
// again”. Centered in the EventLoading / EmptyState block, so loading → error never jumps.
// A dead route without the shell uses EventErrorScreen instead. An overload answer (busy server) shows the overloaded line as the title.
// `hint` replaces the help line where the block retries by itself (“Retrying in 10 s”).
export function EventLoadError({message = t("error.load.title"), onRetry, error, compact = false, className = "", hint}: {
    message?: string;
    hint?: string;
    onRetry?: () => void;
    error?: unknown;
    compact?: boolean;
    className?: string;
}) {
    const t = useT()
    const code = errorCode(error);
    const box = `event-block-state${compact ? " event-block-state--compact" : ""} ib-empty ib-empty--error${className ? ` ${className}` : ""}`;
    // Not a failure: the block opens once the account has a second factor, so there is nothing to try again.
    if (code === SECOND_FACTOR_NEEDED) return <div data-load-error role="alert" className={box}>
        <span className="ib-empty__icon"><TriangleAlert aria-hidden="true" /></span>
        <p className="ib-empty__text">{t("stepUp.factor.title")}</p>
        <div className="ib-empty__action"><button type="button" className={compact ? "ib-btn ib-btn--sm" : "ib-btn"} onClick={() => openSecurity(idOrigin)}>{t("stepUp.factor.open")}</button></div>
    </div>;
    return <div data-load-error role="alert" className={box}>
        {/* a narrow block keeps the small mark: the picture needs room */}
        {compact ? <span className="ib-empty__icon"><TriangleAlert aria-hidden="true" /></span> : <LoadErrorPicture small />}
        <p className="ib-empty__text">{overloadedMessage(error) ?? message}</p>
        {!compact && <p className="ib-empty__hint">{hint ?? t("error.load.body")}</p>}
        {/* 0 is a request that got no answer: there is no code to quote. */}{!!code && <p className="ib-empty__code">{t("error.load.code", {code})}</p>}
        {onRetry && <div className="ib-empty__action"><button type="button" className={compact ? "ib-btn ib-btn--sm" : "ib-btn"} onClick={onRetry}>{t("error.load.retry")}</button></div>}
    </div>;
}
