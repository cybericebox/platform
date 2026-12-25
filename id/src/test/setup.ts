import { afterEach } from "vitest"
import { keepTypedEmail } from "@/lib/typedEmail"

// The address carried between the entry pages lives for the tab: every test starts without it.
afterEach(() => keepTypedEmail(""))
