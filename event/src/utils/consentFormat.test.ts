// The one format of the consent cookie: every site of the platform reads and writes these values the same way
// (tests/consent-vectors.json and this test are identical copies in every repository).
import {describe, expect, it} from "vitest"
import vectors from "../../tests/consent-vectors.json"
import {CONSENT_COOKIE, CONSENT_MAX_AGE, consentCookie, parseConsent} from "@/utils/consent"

describe("consent cookie format", () => {
  it("names the cookie and keeps it a year", () => {
    expect([CONSENT_COOKIE, CONSENT_MAX_AGE]).toEqual([vectors.cookieName, vectors.maxAge])
  })

  it.each(vectors.read)("reads '$cookie'", ({cookie, prefs}) => {
    expect(parseConsent(cookie)).toEqual(prefs)
  })

  it.each(vectors.write)("writes $cookie", ({prefs, cookie}) => {
    expect(consentCookie(prefs, {domain: "example.test", secure: true})).toBe(cookie)
  })
})
