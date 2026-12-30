import { apiErrorText } from "@/i18n/apiError"

export const errorOr = (error: unknown, fallback: string): string => apiErrorText(error, fallback)
