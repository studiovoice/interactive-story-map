import { describe, expect, it } from "vitest"
import { staffLabels } from "@/lib/auth/staff-labels"

const person = (id: string, name: string) => ({ id, name, email: `${id}@example.org` })

describe("staffLabels", () => {
  it("shows just the name when nobody shares it", () => {
    const labels = staffLabels([person("jane", "Jane Doe"), person("ada", "Ada Lovelace")])
    expect([...labels.values()]).toEqual(["Jane Doe", "Ada Lovelace"])
  })

  it("adds the email for everyone who shares a name, whatever its case and spacing", () => {
    const labels = staffLabels([
      person("jane", "Jane Doe"),
      person("jdoe", "jane  doe "),
      person("ada", "Ada Lovelace"),
    ])
    expect(labels.get("jane")).toBe("Jane Doe (jane@example.org)")
    expect(labels.get("jdoe")).toContain("(jdoe@example.org)")
    expect(labels.get("ada")).toBe("Ada Lovelace")
  })
})
