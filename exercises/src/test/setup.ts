import { afterEach } from "vitest"
import "@testing-library/jest-dom/vitest"
import "../../../ui/test/plainSpaces"
import { clearPageCache } from "@/lib/pageCache"
import { configure } from "@testing-library/react"

// Waiting helpers (findBy*, waitFor) poll up to this long. The default (1 s) is shorter than a busy CI runner or a
// machine running several test suites needs to start a render; the value is only a ceiling, a passing test never waits for it.
configure({ asyncUtilTimeout: 4000 })

// What a page read is kept for the tab (lib/pageCache): every test starts without it.
afterEach(() => clearPageCache())

// jsdom (31.3) has setPointerCapture but models one mouse with its buttons up, so it throws NotFoundError for the
// pointers tests make up. In a browser the pointer of a pointerdown or pointermove handler is always active.
if (typeof Element !== "undefined") Element.prototype.setPointerCapture = () => {}
