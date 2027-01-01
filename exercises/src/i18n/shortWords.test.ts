import { expect, it, vi } from "vitest"

vi.unmock("@ui/i18n/shortWords")
const { t } = await import("./t")

it("t() keeps a short word of the message with the next one and leaves the value as it was typed", () => {
  expect(t("Дозвіл для {name} на платформі", { name: "Кубок з права" })).toBe("Дозвіл для Кубок з права на\u00A0платформі")
})
