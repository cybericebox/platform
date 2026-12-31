import { describe, expect, it } from "vitest"
import { signInMethod } from "./signInMethod"

describe("the word for a way to sign in", () => {
  // The server sends "email" for a password and the name of a linked provider; the list filter says "password".
  it.each([["email", "Пароль"], ["password", "Пароль"], ["google", "Google"], ["passkey", "Ключ доступу"]])("%s reads %s", (method, word) => {
    expect(signInMethod(method)).toBe(word)
  })
  it("says a neutral word for a method it does not know", () => {
    expect(signInMethod("github")).toBe("Інший спосіб")
  })
})
