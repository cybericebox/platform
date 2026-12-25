import { describe, expect, it } from "vitest"

import { CA_MAX_BYTES, certificateFromFile, certificateFromText } from "./certificate"

const cert = (body: string) => `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----`
// the outer shape of a certificate: SEQUENCE { SEQUENCE, SEQUENCE, BIT STRING }
const der = [0x30, 0x0a, 0x30, 0x02, 0x05, 0x00, 0x30, 0x00, 0x03, 0x02, 0x00, 0x01]
const file = (content: string | number[]) => new File([typeof content === "string" ? content : new Uint8Array(content)], "ca.pem")

describe("CA certificate input", () => {
  it("keeps every certificate of a chain and drops the text around them", async () => {
    const chain = `subject=CA\r\n${cert("AAAA")}\nissuer=root\n${cert("BBBB")}\n`
    expect(await certificateFromFile(file(chain))).toEqual({ pem: `${cert("AAAA")}\n${cert("BBBB")}\n` })
    expect(certificateFromText(chain)).toEqual(await certificateFromFile(file(chain)))
  })

  it("turns binary DER certificates, one or several, into PEM", async () => {
    const pem = cert(btoa(String.fromCharCode(...der)))
    expect(await certificateFromFile(file(der))).toEqual({ pem: `${pem}\n` })
    expect(await certificateFromFile(file([...der, ...der]))).toEqual({ pem: `${pem}\n${pem}\n` })
  })

  it("refuses a private key, also beside a certificate and in binary form", async () => {
    for (const kind of ["", "RSA ", "EC ", "ENCRYPTED "]) {
      const key = `${cert("AAAA")}\n-----BEGIN ${kind}PRIVATE KEY-----\nSECRET\n-----END ${kind}PRIVATE KEY-----`
      expect(certificateFromText(key)).toEqual({ error: "privateKey" })
      expect(await certificateFromFile(file(key))).toEqual({ error: "privateKey" })
    }
    // PKCS#8: SEQUENCE { INTEGER, SEQUENCE, OCTET STRING }
    expect(await certificateFromFile(file([0x30, 0x07, 0x02, 0x01, 0x00, 0x30, 0x00, 0x04, 0x00]))).toEqual({ error: "privateKey" })
  })

  it("refuses what holds no certificate", async () => {
    for (const content of ["", "hello", "-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----", [1, 2, 3], [...der, 0x00]]) {
      expect(await certificateFromFile(file(content))).toEqual({ error: "noCertificate" })
    }
  })

  it("refuses more than 64 KB", async () => {
    const big = cert("A".repeat(CA_MAX_BYTES))
    expect(certificateFromText(big)).toEqual({ error: "tooBig" })
    expect(await certificateFromFile(file(big))).toEqual({ error: "tooBig" })
  })
})
