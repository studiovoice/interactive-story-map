/**
 * How staff are told apart where only a name is shown ("Added by", a story's history): by name, plus
 * the email when someone else has the same one. Names aren't unique; emails are. For staff only.
 */
export function staffLabels(staff: { id: string; name: string; email: string }[]): Map<string, string> {
  const same = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase()
  const counts = new Map<string, number>()
  for (const { name } of staff) counts.set(same(name), (counts.get(same(name)) ?? 0) + 1)
  return new Map(staff.map((m) => [m.id, counts.get(same(m.name))! > 1 ? `${m.name} (${m.email})` : m.name]))
}
