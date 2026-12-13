import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { randomUUID, createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createClient } from '@libsql/client'
import { createDatabase } from '../lib/server/db'
import { ApplicationDatabase } from '../lib/server/database-adapter'
import { Garden } from '../lib/server/garden'
import { exportBackup, restoreBackup } from '../lib/server/backup'
import { FAMILY_RECORD_LIMIT, FAMILY_SESSION_TTL_MS } from '../lib/family'

const stamp = Date.parse('2026-06-01T12:00:00+08:00')
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const unauthorized = { status: 401, code: 'unauthorized' }
const disabled = { status: 409, code: 'familyAccessDisabled' }

for (const driver of ['sqlite', 'libsql']) describe(`family access (${driver})`, () => {
  let garden: Garden, directory: string, teacher: string, teacherToken: string, classId: string, child: string, peer: string
  async function register(username: string) {
    const result = await garden.register({ username, password: randomUUID() })
    await garden.saveProfile(result.user.id, { displayName: username, subject: '科学', teachingRole: 'subject' })
    return result
  }
  async function link(studentId = child, actor = teacher) {
    return garden.claimFamilyCode((await garden.createFamilyCode(actor, studentId)).code)
  }
  async function storedLinks() {
    return await garden.db.prepare(`
      SELECT a.student_id, a.created_by, a.token_hash, l.seed
      FROM student_family_links l JOIN family_access a ON a.token_hash = l.token_hash
      WHERE a.kind = 'code' ORDER BY a.student_id, a.created_by
    `).all() as { student_id: string; created_by: string; token_hash: string; seed: string }[]
  }
  beforeEach(async () => {
    vi.spyOn(Date, 'now').mockReturnValue(stamp)
    directory = await mkdtemp(join(process.env.PET_BLOOM_MIGRATION_TEST_TEMP || tmpdir(), 'pet-bloom-family-'))
    const filename = join(directory, 'test.db'), db = createDatabase(filename)
    if (driver === 'libsql') {
      db.close()
      garden = new Garden(new ApplicationDatabase(undefined, createClient({ url: `file:${filename}` })))
    } else garden = new Garden(db)
    const account = await register('family-teacher')
    teacher = account.user.id
    teacherToken = account.token
    classId = (await garden.createClass(teacher, { name: '测试班级' })).id
    ;[child, peer] = await garden.addStudents(teacher, { classId, students: [{ name: '小兰', studentNo: '001' }, { name: '小明' }] })
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    garden.db.close()
    // scripts/test.mjs removes these after the native libSQL worker exits.
    if (process.platform === 'win32' && process.env.PET_BLOOM_MIGRATION_TEST_TEMP) return
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  })

  it('creates a distinct link per student on insert and preserves it on import retries and repeated copies', async () => {
    const colleague = (await register('import-teacher')).user.id
    await garden.joinClass(colleague, await garden.createInvitation(teacher, classId))
    const [single] = await garden.addStudents(teacher, { classId, students: [{ name: '小梅' }] })
    const input = { classId, importId: randomUUID().replaceAll('-', ''), students: [{ name: '小林' }, { name: '小海' }] }
    const imported = await garden.addStudents(colleague, input)
    const original = await storedLinks()
    expect(original).toHaveLength(5)
    expect(new Set(original.map(row => row.token_hash)).size).toBe(5)
    expect(await garden.addStudents(colleague, input)).toEqual(imported)
    for (const studentId of [child, peer, single, ...imported]) {
      const issuer = imported.includes(studentId) ? colleague : teacher
      const invitation = await garden.createFamilyCode(issuer, studentId)
      expect(original).toContainEqual({ student_id: studentId, created_by: issuer, token_hash: digest(invitation.code), seed: expect.any(String) })
      expect(await garden.createFamilyCode(issuer, studentId)).toEqual(invitation)
    }
    expect(await storedLinks()).toEqual(original)
    await garden.revokeFamilyAccess(teacher, imported[0])
    expect(await garden.addStudents(colleague, input)).toEqual(imported)
    await expect(garden.createFamilyCode(colleague, imported[0])).rejects.toMatchObject(disabled)
    expect(await storedLinks()).toEqual(original.filter(row => row.student_id !== imported[0]))
  })

  it('keeps the hashed link reusable across browsers and reuses a valid session without extending it', async () => {
    const invitation = await garden.createFamilyCode(teacher, child)
    expect(invitation).toEqual({ code: expect.stringMatching(/^[a-f0-9]{32}$/) })
    const { code } = invitation
    const rows = () => garden.db.prepare('SELECT token_hash, kind, expires_at FROM family_access WHERE student_id = ?').all(child)
    const storedCode = { token_hash: digest(code), kind: 'code', expires_at: Number.MAX_SAFE_INTEGER }
    expect(await rows()).toEqual([storedCode])
    await expect(garden.familyView(code)).rejects.toMatchObject(unauthorized)
    await expect(garden.familyView(teacherToken)).rejects.toMatchObject(unauthorized)
    const url = `https://example.test/zh/family#code=${code}`
    const [first, other] = await Promise.all([garden.claimFamilyCode(url), garden.claimFamilyCode(' ' + code.toUpperCase())])
    expect(first.token).not.toBe(other.token)
    await expect(garden.authenticate(first.token)).rejects.toMatchObject(unauthorized)
    vi.mocked(Date.now).mockReturnValue(first.expiresAt - 1)
    expect(await garden.claimFamilyCode(url, first.sessions)).toEqual(first)
    expect(await garden.claimFamilyCode(code, first.sessions)).toEqual(first)
    const stored = await rows()
    expect(stored).toHaveLength(3)
    expect(stored).toEqual(expect.arrayContaining([
      storedCode,
      ...[first, other].map(({ token }) => ({ token_hash: digest(token), kind: 'session', expires_at: stamp + FAMILY_SESSION_TTL_MS }))
    ]))
    vi.mocked(Date.now).mockReturnValue(first.expiresAt)
    await expect(garden.familyView(first.token)).rejects.toMatchObject(unauthorized)
    const renewed = await garden.claimFamilyCode(url, first.sessions)
    expect(renewed.token).not.toBe(first.token)
    expect(renewed.expiresAt).toBe(first.expiresAt + FAMILY_SESSION_TTL_MS)
    await garden.familyView(renewed.token)
    await garden.createFamilyCode(teacher, peer)
    expect(await garden.db.prepare("SELECT token_hash FROM family_access WHERE kind = 'session'").all()).toEqual([{ token_hash: digest(renewed.token) }])
  })

  it('keeps each teacher’s stable link for years, then disables and explicitly re-enables the whole student', async () => {
    const colleague = (await register('shared-teacher')).user.id
    await garden.joinClass(colleague, await garden.createInvitation(teacher, classId))
    const issuers = [teacher, colleague]
    const links = []
    for (const actor of issuers) links.push((await garden.createFamilyCode(actor, child)).code)
    expect(new Set(links).size).toBe(2)
    vi.mocked(Date.now).mockReturnValue(Date.parse('2036-06-01T12:00:00+08:00'))
    const sessions = []
    for (const [index, actor] of issuers.entries()) {
      expect((await garden.createFamilyCode(actor, child)).code).toBe(links[index])
      sessions.push((await garden.claimFamilyCode(links[index])).token)
    }
    for (const token of sessions) await garden.familyView(token)
    await garden.revokeFamilyAccess(teacher, child)
    for (const actor of issuers) {
      await expect(garden.createFamilyCode(actor, child)).rejects.toMatchObject(disabled)
      const { students } = await garden.snapshot(actor, classId)
      expect(students.find(row => row.id === child)).toMatchObject({ family_access_disabled: true })
      expect(students.find(row => row.id === peer)).toMatchObject({ family_access_disabled: false })
    }
    for (const code of links) await expect(garden.claimFamilyCode(code)).rejects.toMatchObject(unauthorized)
    for (const token of sessions) await expect(garden.familyView(token)).rejects.toMatchObject(unauthorized)
    await garden.enableFamilyAccess(colleague, child)
    const replacement = await garden.createFamilyCode(colleague, child)
    const device = await garden.claimFamilyCode(replacement.code)
    await garden.enableFamilyAccess(teacher, child)
    expect(await garden.createFamilyCode(colleague, child)).toEqual(replacement)
    expect((await garden.snapshot(teacher, classId)).students.find(row => row.id === child)).toMatchObject({ family_access_disabled: false })
    await garden.familyView(device.token)
    const ownerLink = await garden.createFamilyCode(teacher, child)
    expect(new Set([...links, replacement.code, ownerLink.code]).size).toBe(4)
    for (const code of links) await expect(garden.familyView(code, 'code')).rejects.toMatchObject(unauthorized)
    for (const token of sessions) await expect(garden.familyView(token)).rejects.toMatchObject(unauthorized)
  })

  it('retains siblings and rotates only the same child’s session for a new teacher', async () => {
    const { code } = await garden.createFamilyCode(teacher, child)
    const first = await garden.claimFamilyCode(code), other = await garden.claimFamilyCode(code)
    await garden.evaluate(teacher, { studentIds: [peer], custom: { points: 5 } })
    await expect(garden.claimFamilyCode('https://example.test/zh/family#code=invalid', first.sessions)).rejects.toMatchObject(unauthorized)
    expect((await garden.familyView(first.token)).points).toBe(0)
    const switched = await garden.claimFamilyCode((await garden.createFamilyCode(teacher, peer)).code, first.sessions)
    expect(switched.token).not.toBe(first.token)
    expect(switched.sessions).toEqual([switched.token, first.token])
    expect((await garden.familyView(first.token)).points).toBe(0)
    expect((await garden.familyView(switched.token)).points).toBe(5)
    const colleague = (await register('another-teacher')).user.id
    await garden.joinClass(colleague, await garden.createInvitation(teacher, classId))
    const invitation = await garden.createFamilyCode(colleague, peer)
    const changedIssuer = await garden.claimFamilyCode(invitation.code, switched.sessions)
    expect(changedIssuer.token).not.toBe(switched.token)
    expect(changedIssuer.sessions).toEqual([changedIssuer.token, first.token])
    await expect(garden.familyView(switched.token)).rejects.toMatchObject(unauthorized)
    expect((await garden.familyView(changedIssuer.token)).points).toBe(5)
    expect(await garden.db.prepare("SELECT COUNT(*) AS n FROM family_access WHERE kind = 'session'").get()).toEqual({ n: 3 })
    await garden.leaveClass(colleague, classId)
    await expect(garden.familyView(changedIssuer.token)).rejects.toMatchObject(unauthorized)
    expect((await garden.familyView(other.token)).points).toBe(0)
  })

  it('returns only the linked pet, effective background, scores and undo state', async () => {
    const { token } = await link()
    expect(await garden.familyView(token)).toEqual({ petId: null, backgroundId: null, image: '/pets/egg.webp', points: 0, level: 1, sick: false, records: [] })
    await garden.adopt(teacher, child, { petId: 'panda' })
    await garden.evaluate(teacher, { studentIds: [child, peer], custom: { points: 50, reason: '阅读' } })
    await garden.evaluate(teacher, { studentIds: [peer], custom: { points: -20, reason: '同学的评价' } })
    const { batchId } = await garden.evaluate(teacher, { studentIds: [child], custom: { points: -2, reason: '迟到' } })
    const item = (await garden.snapshot(teacher, classId)).items.find(row => row.background_id === 'garden')!
    await garden.redeem(teacher, { studentId: child, itemId: item.id })
    await garden.setBackground(teacher, child, { backgroundId: 'garden' })
    await garden.setBackground(teacher, child, { backgroundId: 'childrens-day' })
    const view = await garden.familyView(token)
    expect(view).toEqual({
      petId: 'panda', image: '/pets/panda/lv2.webp', level: 2, points: 48, sick: false, backgroundId: 'childrens-day',
      records: [
        { id: expect.any(String), points: -2, reason: { zh: '迟到', en: '迟到' }, createdAt: stamp, undone: false },
        { id: expect.any(String), points: 50, reason: { zh: '阅读', en: '阅读' }, createdAt: stamp, undone: false }
      ]
    })
    await garden.undo(teacher, batchId)
    vi.mocked(Date.now).mockReturnValue(stamp + 86_400_000)
    expect(await garden.familyView(token)).toEqual({
      ...view, points: 50, backgroundId: 'garden', records: [{ ...view.records[0], undone: true }, view.records[1]]
    })
  })

  it('applies class growth rules and limits the history to the latest scores', async () => {
    const { token } = await link()
    const { value, version } = await garden.settings(teacher, classId)
    await garden.saveSettings(teacher, { classId, version, value: { ...value, sickness: true, resetToEgg: true } })
    await garden.adopt(teacher, child, { petId: 'panda' })
    await garden.evaluate(teacher, { studentIds: [child], custom: { points: -2 } })
    expect(await garden.familyView(token)).toMatchObject({ sick: true, image: '/pets/panda/lv1.webp' })
    for (let i = 1; i <= FAMILY_RECORD_LIMIT; i++) await garden.evaluate(teacher, { studentIds: [child], custom: { points: -1, reason: String(i) } })
    const view = await garden.familyView(token)
    expect(view).toMatchObject({ sick: false, image: '/pets/egg.webp' })
    expect(view.records.map(row => row.reason.zh)).toEqual(Array.from({ length: FAMILY_RECORD_LIMIT }, (_, i) => String(FAMILY_RECORD_LIMIT - i)))
  })

  it('requires class access and revokes all devices and reusable links only for the selected child', async () => {
    const outsider = (await register('outside-teacher')).user.id
    await expect(garden.createFamilyCode(outsider, child)).rejects.toMatchObject({ status: 404 })
    const { code } = await garden.createFamilyCode(teacher, child)
    const first = await garden.claimFamilyCode(code), second = await garden.claimFamilyCode(code), other = await link(peer)
    await expect(garden.revokeFamilyAccess(outsider, child)).rejects.toMatchObject({ status: 404 })
    await garden.familyView(first.token)
    await garden.leaveFamily(first.sessions)
    await expect(garden.familyView(first.token)).rejects.toMatchObject(unauthorized)
    const reopened = await garden.claimFamilyCode(code, first.sessions)
    expect(reopened.token).not.toBe(first.token)
    await garden.familyView(second.token)
    await garden.revokeFamilyAccess(teacher, child)
    await expect(garden.enableFamilyAccess(outsider, child)).rejects.toMatchObject({ status: 404 })
    await expect(garden.createFamilyCode(teacher, child)).rejects.toMatchObject(disabled)
    await expect(garden.familyView(second.token)).rejects.toMatchObject(unauthorized)
    await expect(garden.familyView(reopened.token)).rejects.toMatchObject(unauthorized)
    await expect(garden.claimFamilyCode(code, reopened.sessions)).rejects.toMatchObject(unauthorized)
    await garden.familyView(other.token)
  })

  it.each(['leave', 'remove'])('permanently revokes only the departing teacher’s grants for that class on %s', async action => {
    const colleague = (await register('colleague')).user.id
    await garden.joinClass(colleague, await garden.createInvitation(teacher, classId))
    const otherClass = (await garden.createClass(colleague, { name: '其他班' })).id
    const [otherChild] = await garden.addStudents(colleague, { classId: otherClass, students: [{ name: '小红' }] })
    const other = await link(otherChild, colleague), retained = await link()
    const { token } = await link(child, colleague), { code } = await garden.createFamilyCode(colleague, child)
    if (action === 'leave') await garden.leaveClass(colleague, classId)
    else await garden.removeTeacher(teacher, classId, colleague)
    await garden.joinClass(colleague, await garden.createInvitation(teacher, classId))
    const replacement = await garden.createFamilyCode(colleague, child)
    expect(replacement.code).not.toBe(code)
    await garden.familyView(replacement.code, 'code')
    await expect(garden.familyView(token)).rejects.toMatchObject(unauthorized)
    await expect(garden.claimFamilyCode(code)).rejects.toMatchObject(unauthorized)
    await garden.familyView(retained.token)
    await garden.familyView(other.token)
  })

  it.each(['claim', 'read', 'join'])('rejects former global administrator grants after a configuration change on %s', async action => {
    const admin = (await register('admin')).user.id
    vi.stubEnv('PET_GARDEN_ADMIN_USER_IDS', admin)
    const { token } = await link(child, admin), { code } = await garden.createFamilyCode(admin, child)
    await garden.familyView(token)
    vi.stubEnv('PET_GARDEN_ADMIN_USER_IDS', '')
    if (action === 'claim') await expect(garden.claimFamilyCode(code)).rejects.toMatchObject(unauthorized)
    if (action === 'read') await expect(garden.familyView(token)).rejects.toMatchObject(unauthorized)
    if (action === 'join') await garden.joinClass(admin, await garden.createInvitation(teacher, classId))
    vi.stubEnv('PET_GARDEN_ADMIN_USER_IDS', admin)
    await expect(garden.familyView(token)).rejects.toMatchObject(unauthorized)
    await expect(garden.claimFamilyCode(code)).rejects.toMatchObject(unauthorized)
  })

  it('creates a stable link for a v14 student without extending or replacing older grants', async () => {
    const legacy = await garden.createFamilyCode(teacher, child), expiresAt = stamp + 86_400_000
    const oldPermanent = randomUUID().replaceAll('-', '')
    // v14 stored only hashes and deadlines. An older student could also have no grants at all.
    await garden.db.prepare('DELETE FROM student_family_links').run()
    await garden.db.prepare('DELETE FROM family_access WHERE student_id = ?').run(peer)
    await garden.db.prepare("UPDATE family_access SET expires_at = ? WHERE token_hash = ? AND kind = 'code'").run(expiresAt, digest(legacy.code))
    await garden.db.prepare("INSERT INTO family_access (token_hash, student_id, created_by, kind, expires_at) VALUES (?, ?, ?, 'code', ?)")
      .run(digest(oldPermanent), child, teacher, Number.MAX_SAFE_INTEGER)
    const existing = await garden.claimFamilyCode(oldPermanent)
    const initial = await garden.createFamilyCode(teacher, peer)
    expect(await garden.createFamilyCode(teacher, peer)).toEqual(initial)
    const permanent = await garden.createFamilyCode(teacher, child)
    expect(new Set([legacy.code, oldPermanent, permanent.code]).size).toBe(3)
    expect(await garden.createFamilyCode(teacher, child)).toEqual(permanent)
    expect(await storedLinks()).toHaveLength(2)
    vi.mocked(Date.now).mockReturnValue(expiresAt - 1)
    const device = await garden.claimFamilyCode(legacy.code)
    vi.mocked(Date.now).mockReturnValue(expiresAt)
    await expect(garden.claimFamilyCode(legacy.code)).rejects.toMatchObject(unauthorized)
    await expect(garden.claimFamilyCode(legacy.code, device.sessions)).rejects.toMatchObject(unauthorized)
    await garden.familyView(device.token)
    await garden.familyView(existing.token)
    await garden.familyView(oldPermanent, 'code')
    await garden.claimFamilyCode(permanent.code)
  })

  it('keeps explicitly disabled access disabled after archiving and restoring the student', async () => {
    await garden.revokeFamilyAccess(teacher, child)
    await garden.setStudentArchived(teacher, child, true)
    await garden.setStudentArchived(teacher, child, false)
    await expect(garden.createFamilyCode(teacher, child)).rejects.toMatchObject(disabled)
    expect((await garden.snapshot(teacher, classId)).students.find(row => row.id === child)).toMatchObject({ family_access_disabled: true })
  })

  it.each(['archive', 'graduate', 'delete'])('invalidates pending and claimed links on %s', async action => {
    const { token } = await link(), { code } = await garden.createFamilyCode(teacher, child)
    if (action === 'archive') {
      await garden.setStudentArchived(teacher, child, true)
      await expect(garden.createFamilyCode(teacher, child)).rejects.toMatchObject({ code: 'studentArchived' })
      await garden.setStudentArchived(teacher, child, false)
    } else if (action === 'graduate') {
      await garden.graduateClass(teacher, classId)
      await expect(garden.createFamilyCode(teacher, child)).rejects.toMatchObject({ status: 403 })
    } else await garden.deleteStudent(teacher, child)
    await expect(garden.familyView(token)).rejects.toMatchObject(unauthorized)
    await expect(garden.claimFamilyCode(code)).rejects.toMatchObject(unauthorized)
    expect(await garden.db.prepare('SELECT * FROM family_access WHERE student_id = ?').all(child)).toEqual([])
    expect(await garden.db.prepare('SELECT * FROM student_family_links WHERE token_hash = ?').all(digest(code))).toEqual([])
    if (action === 'archive') {
      const replacement = await garden.createFamilyCode(teacher, child)
      expect(replacement.code).not.toBe(code)
      await garden.familyView(replacement.code, 'code')
    }
  })

  it('never exposes credentials in snapshots or backups and never restores family access from a backup', async () => {
    const { token } = await link(), { code } = await garden.createFamilyCode(teacher, child)
    const links = await storedLinks()
    const snapshot = await garden.snapshot(teacher, classId)
    const backup = await exportBackup(garden, teacher, classId)
    for (const text of [JSON.stringify(snapshot), JSON.stringify(backup)]) {
      for (const secret of [code, token, digest(token), ...links.flatMap(row => [row.seed, row.token_hash])]) expect(text).not.toContain(secret)
    }
    await garden.revokeFamilyAccess(teacher, child)
    const { classIds } = await restoreBackup(garden, teacher, backup)
    const copy = await garden.snapshot(teacher, classIds[0])
    expect(copy.students).toHaveLength(2)
    for (const row of copy.students) expect((await garden.createFamilyCode(teacher, row.id)).code).not.toBe(code)
    await expect(garden.claimFamilyCode(code)).rejects.toMatchObject(unauthorized)
    await expect(garden.familyView(token)).rejects.toMatchObject(unauthorized)
  })
})
