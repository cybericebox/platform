import type {PageMenuItem} from "@ui/page/PageMenu";
import type {ManageGenericForm} from "@/api/manageFormResponses";
import {t} from "@/i18n/t";

// «Видалити» of a form: offered when the server can delete forms; grey with the reason once somebody has answered.
export function deleteItems(form: Pick<ManageGenericForm, "HasAnswers">, onDelete: () => void): PageMenuItem[] {
    if (form.HasAnswers === undefined) return [];
    return [{key: "delete", label: t("manage.surveys.delete.action"), danger: !form.HasAnswers, disabled: form.HasAnswers, hint: t("manage.surveys.delete.hasAnswers"), onSelect: onDelete}];
}
