import { afterEach, describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { FooterLinks, LegalLinks } from "./PageFooter"

afterEach(() => vi.unstubAllEnvs())

const anchors = (html: string) => [...html.matchAll(/<a\b[^>]*>[^<]*<\/a>/g)].map((m) => m[0])

describe("LegalLinks", () => {
  it("links the Privacy Policy and the Terms to their settings, in that order, each with its hiding class", () => {
    vi.stubEnv("NEXT_PUBLIC_PRIVACY_URL", "https://example.org/privacy")
    vi.stubEnv("NEXT_PUBLIC_TERMS_URL", "https://example.org/terms")
    const [privacy, terms] = anchors(renderToStaticMarkup(<LegalLinks className="x" />))
    expect(privacy).toContain('href="https://example.org/privacy"')
    expect(privacy).toContain("cfg-privacy")
    expect(terms).toContain('href="https://example.org/terms"')
    expect(terms).toContain("cfg-terms")
  })

  it("keeps both anchors when the settings are empty (the stylesheet hides them)", () => {
    vi.stubEnv("NEXT_PUBLIC_PRIVACY_URL", "")
    vi.stubEnv("NEXT_PUBLIC_TERMS_URL", "")
    expect(anchors(renderToStaticMarkup(<LegalLinks />))).toHaveLength(2)
  })

  it("never builds a link from the base domain", () => {
    const html = renderToStaticMarkup(<LegalLinks />)
    expect(html).not.toContain("cybericebox.local")
  })
})

describe("FooterLinks", () => {
  it("gives the legal links first, then the cookie settings and the feedback: the two columns in that order", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_EMAIL", "support@example.org")
    const html = renderToStaticMarkup(<FooterLinks />)
    expect(html).toContain("cfg-footer-links")
    const links = anchors(html)
    expect(links).toHaveLength(4)
    expect(links[0]).toContain("cfg-privacy")
    expect(links[1]).toContain("cfg-terms")
    expect(links[2]).toContain("cb-consent-link")
    expect(links[3]).toContain("mailto:")
  })
})
