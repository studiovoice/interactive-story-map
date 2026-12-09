import { describe, expect, it } from "vitest"
import { looksLikeSpam } from "../spam"

describe("looksLikeSpam", () => {
  it("lets ordinary reports through, with one link", () => {
    expect(looksLikeSpam("This photo shows my neighbour's face and our street number.")).toBe(false)
    expect(looksLikeSpam("I took this photo, here's the original: https://example.com/me/123")).toBe(false)
    expect(looksLikeSpam("Elle montre l'adresse de ma mère, retirez-la s'il vous plaît.")).toBe(false)
  })

  it("flags links, repetition and gibberish", () => {
    expect(looksLikeSpam("Cheap pills at www.pills.biz and https://x.example.com")).toBe(true)
    expect(looksLikeSpam("remove remove remove remove remove remove remove remove remove")).toBe(true)
    expect(looksLikeSpam("$$$ 1234 5678 !!!! #### 9999 %%%% @@@@")).toBe(true)
    expect(looksLikeSpam("this is baaaaaaaaaaaaaaad")).toBe(true)
  })
})
