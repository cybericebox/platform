import { expect, it } from "vitest"
import en from "../../messages/en.json"
import uk from "../../messages/uk.json"
import { t } from "@/i18n/t"
import { CONFIRM_ACTIONS, confirmReason } from "./confirmAction"

it("has the words of every action in both languages", () => {
  for (const code of CONFIRM_ACTIONS) for (const texts of [uk, en] as Record<string, string>[]) expect(texts[`stepUp.action.${code}`], code).toBeTruthy()
})

it("says what is confirmed, and nothing from an unknown code", () => {
  expect(confirmReason(t, "agent.delete")).toContain("видалити агента")
  expect(confirmReason(t, "send money")).toBe(t("stepUp.subtitle"))
  expect(confirmReason(t, null)).toBe(t("stepUp.subtitle"))
})
