import { z } from "zod"

// zod probes `new Function` to compile its parsers. The content security policy has no 'unsafe-eval', and the browser
// reports the probe on every page even though zod catches it. Next runs this file before any page module, so no schema
// is built before the setting.
z.config({ jitless: true })
