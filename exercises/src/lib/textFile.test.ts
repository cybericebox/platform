import { describe, expect, it } from "vitest"

import { firstColumn, readTextFile } from "./textFile"

const file = (content: string | number[]) => new File([typeof content === "string" ? content : new Uint8Array(content)], "f")

describe("a field filled from a file", () => {
  it("reads any text, with Unix line ends and without a byte order mark", async () => {
    expect(await readTextFile(file("\uFEFF#!/bin/sh\r\n\techo «Привіт»\r\n"), 100)).toEqual({ text: "#!/bin/sh\n\techo «Привіт»\n" })
  })

  it("refuses a binary file and one over the limit", async () => {
    for (const content of [[0x7f, 0x45, 0x4c, 0x46, 0x00], [0xff, 0xfe, 0x41], "a\u0001b"]) {
      expect(await readTextFile(file(content), 100)).toEqual({ error: "binary" })
    }
    expect(await readTextFile(file("12345"), 4)).toEqual({ error: "tooBig" })
  })

  it("takes the first column of a CSV", () => {
    expect(firstColumn('ICE{a},team 1\nICE{b};team 2\n\n"ICE{c,d}",x\n"say ""hi""";y\n ICE{e} ')).toBe('ICE{a}\nICE{b}\nICE{c,d}\nsay "hi"\nICE{e}')
  })
})
