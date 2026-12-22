import {toast} from "react-hot-toast";
import {isOverloadError} from "@/api/retry";
import {apiErrorText, overloadedMessage} from "@/i18n/apiError";
import {t} from "@/i18n/t";
import {toastErrorWithAction} from "./EventActionToaster";

// The error toast of a failed action: the mapped message (catalog text, the overloaded line, else the
// fallback) and, when the server was only busy and the caller can repeat the same action, “Try again”.
export function toastApiError(error: unknown, fallback: string, retry?: () => void): string {
    const message = apiErrorText(error, fallback);
    return retry && isOverloadError(error) ? toastErrorWithAction(message, {label: t("error.overloaded.retry"), onClick: retry}) : toast.error(message);
}

// The error toast of a failed action with its own message: the overloaded line on the server's overload
// signal, the catalog text (with the wait) of a personal rate limit (429), else the caller's message unchanged.
export function toastFailure(error: unknown, message: string): string {
    return toast.error(failureText(error, message));
}

// Someone else wrote the setting first: what was typed stays, and the current values load only when the person asks.
export function toastConflict(message: string, load: () => void): string {
    return toastErrorWithAction(message, {label: t("manage.conflict.load"), onClick: load});
}

// The same message without the toast, for an error shown inline (inside a ConfirmDialog, beside a form).
export function failureText(error: unknown, message: string): string {
    const limited = error instanceof Error && (error as {status?: unknown}).status === 429;
    return overloadedMessage(error) ?? (limited ? apiErrorText(error, message) : message);
}
