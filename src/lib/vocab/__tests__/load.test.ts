import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { parseCsv } from "../csv"
import { loadIssues, loadSpaceTypes, slugify } from "../load"

const vocab = (file: string) => readFileSync(path.resolve(__dirname, "../../../../data/vocab", file), "utf8")

describe("parseCsv", () => {
  it("handles quotes, escaped quotes, commas and line breaks in fields, and CRLF", () => {
    const csv = 'a,b\r\n1,"two, ""2"""\r\n"x\ny",\r\n\r\n'
    expect(parseCsv(csv)).toEqual([
      { a: "1", b: 'two, "2"' },
      { a: "x\ny", b: "" },
    ])
  })

  it("refuses ragged rows and unclosed quotes", () => {
    expect(() => parseCsv("a,b\n1")).toThrow(/row 2/)
    expect(() => parseCsv('a\n"1')).toThrow(/never closed/)
  })
})

describe("slugify", () => {
  it("makes stable ids from labels", () => {
    expect(slugify("Civil rights")).toBe("civil-rights")
    expect(slugify("Prisoners' rights")).toBe("prisoners-rights")
    expect(slugify("LGBTQ+ rights")).toBe("lgbtq-rights")
    expect(slugify("bridges (built works)")).toBe("bridges")
  })
})

describe("the vocabulary files", () => {
  it("load every issue with a unique id and its LCSH heading", () => {
    const issues = loadIssues(vocab("issues.csv"))
    expect(issues.length).toBeGreaterThan(10)
    expect(issues[0]).toMatchObject({
      id: "civil-rights",
      label: "Civil rights",
      lcshUri: "http://id.loc.gov/authorities/subjects/sh85026371",
      position: 0,
    })
    expect(issues.find((i) => i.id === "prisoners-rights")?.lcshHeading).toBe("Prisoners--Civil rights")
    expect(issues.find((i) => i.id === "other")).toMatchObject({ lcshHeading: null, lcshUri: null })
  })

  it("load every space type with a unique id, label and group", () => {
    const types = loadSpaceTypes(vocab("space-types.csv"))
    expect(types.length).toBeGreaterThan(30)
    expect(types.find((t) => t.id === "bridges")).toMatchObject({
      term: "bridges (built works)",
      label: "Bridges",
      group: "Streets and transportation",
      sourceId: "300007836",
      useNote: "Use when the photo shows people on the bridge.",
      helpText: "Bridges for vehicles or pedestrians, crossing water, roads or valleys.",
    })
    expect(types.find((t) => t.id === "railroad-stations")?.label).toBe("Train stations")
    expect(types.find((t) => t.id === "other")).toMatchObject({
      source: "VOICE",
      group: "Other",
      sourceId: null,
      uri: null,
    })
  })

  it("derives the label from the term when display_label is missing or empty", () => {
    const head = "term,source,space_group"
    expect(loadSpaceTypes(`${head}\nbridges (built works),Getty AAT,Streets\n`)[0]).toMatchObject({
      label: "Bridges",
      helpText: "",
    })
    expect(loadSpaceTypes(`${head},display_label\nservice stations,Getty AAT,Commercial,\n`)[0].label).toBe(
      "Service stations",
    )
  })

  it("refuses two rows with the same id", () => {
    expect(() => loadIssues("issue,lcsh_heading,lcsh_uri,use_for\nRacism,R,u,\nracism,R,u,\n")).toThrow(
      /two rows have the id "racism"/,
    )
  })
})
