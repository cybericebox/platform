import { hasMessage } from "@/i18n/hasMessage"
import { t } from "@/i18n/t"
import {taskDifficultyKey} from "@ui/difficulty/difficulty"

/** The field a module belongs to, by the short code of the service; what it words itself is shown as it is. */
export const categoryName = (code: string): string => hasMessage(`exercises.assistant.category.${code}`) ? t(`exercises.assistant.category.${code}`) : code
/** The level of a module by its code. */
export const levelName = (code: string): string => hasMessage(taskDifficultyKey(code)) ? t(taskDifficultyKey(code)) : code
