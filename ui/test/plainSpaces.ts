// For the vitest setup of every site: the tests read and compare the texts of the interface with plain spaces. The rule
// itself is checked in shortWords.test.ts and in the i18n tests of each site, which take the real module.
import { vi } from "vitest"

vi.mock("@ui/i18n/shortWords", async (original) => ({ ...(await original<typeof import("../src/i18n/shortWords")>()), glue: (message: string) => message }))
