import type { Student } from './types'

export function studentLabels(students: Pick<Student, 'id' | 'name' | 'student_no'>[]) {
  const labels = new Map<string, string>()
  const counts = new Map<string, number>()
  const shortIds = new Set<string>()
  const collisions = new Set<string>()
  for (const { id, name, student_no } of students) {
    const label = student_no ? `${name} · ${student_no}` : name
    labels.set(id, label)
    counts.set(label, (counts.get(label) ?? 0) + 1)
    const shortId = id.slice(0, 8)
    if (shortIds.has(shortId)) collisions.add(shortId)
    shortIds.add(shortId)
  }
  for (const [id, label] of labels) {
    if (counts.get(label)! > 1) {
      const shortId = id.slice(0, 8)
      labels.set(id, `${label} · ID ${collisions.has(shortId) ? id : shortId}`)
    }
  }
  return labels
}
