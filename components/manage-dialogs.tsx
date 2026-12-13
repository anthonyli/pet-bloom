'use client'
import { useRef, useState } from 'react'
import { hasClassOwnerAccess } from '@/lib/class-access'
import { Archive, Trash2, Plus, Download, Database, ShieldCheck, Settings2, School, UserRound, Upload, Save, Check, X, Sparkles, BookOpen, HandHeart, HeartPulse, Shapes, RefreshCw, GraduationCap } from 'lucide-react'
import { Button, Checkbox, Dialog, Field, FileInput, Input, Select, Textarea } from '@/components/ui'
import { studentArchiveReasonIds, studentArchiveReasons, MAX_ARCHIVE_NOTE_LENGTH } from '@/lib/data/student-archive'
import { parseStudentRow } from '@/lib/student-import'
import { MAX_BACKUP_MB, MAX_BACKUP_BYTES } from '@/lib/shop'
import { translator, categories, categoryName, localizedUserText, errorMessage } from '@/lib/i18n'
import type { Locale, Student, Classroom } from '@/lib/types'
import { api, ApiError, type GardenClient } from './use-garden'
import { GardenSettingsForm } from './garden-settings-form'
import { FamilyAccess } from './family-access-dialog'
import { TeacherProfileForm, teachingRoleName } from './teacher-profile'

export function ClassDialog({ client, locale, classroom, onClose }: { client: GardenClient; locale: Locale; classroom?: Classroom; onClose: () => void }) {
  const t = translator(locale), [name, setName] = useState(classroom?.name || ''), [confirmDelete, setConfirmDelete] = useState(false), [confirmGraduate, setConfirmGraduate] = useState(false)
  const nextActive = () => client.state?.classes.find(item => item.id !== classroom?.id && item.graduated_at == null)?.id || ''
  return <Dialog open onClose={onClose} icon={School} title={classroom ? t('管理班级', 'Manage class') : t('创建班级', 'Create a class')}>
    <form className="form-stack" onSubmit={async event => { event.preventDefault(); let created = ''; const ok = await client.run(async () => { const result = await api(classroom ? `classes/${classroom.id}` : 'classes', classroom ? 'PATCH' : 'POST', { name }); created = result.id || '' }, t('班级已保存。', 'Class saved.'), () => created || classroom?.id || client.classId); if (ok) onClose() }}>
      <Field label={t('班级名称', 'Class name')} id="class-name"><Input id="class-name" value={name} onChange={event => setName(event.target.value)} required maxLength={80} autoFocus placeholder={t('例如：三年级一班', 'For example: Class 3A')} /></Field>
      <Button type="submit" variant="primary" busy={client.busy} className="w-full"><Save size={16} />{t('保存班级', 'Save class')}</Button>
    </form>
    {classroom?.graduated_at != null && <p className="mt-5 rounded-xl bg-[#f7f5fb] px-4 py-3 text-sm leading-relaxed text-muted" role="status">{t('此班级已毕业，数据仍保留，且不会出现在左上角切换列表。', 'This class has graduated. Its data is kept, and it stays out of the class switcher.')}</p>}
    {hasClassOwnerAccess(classroom) && classroom && classroom.graduated_at == null && <div className="mt-7 border-t border-line pt-5">{confirmGraduate && <p className="mb-3 text-sm leading-relaxed">{t('设为毕业后，此班级不再出现在左上角切换列表。学生、评价、徽章和兑换记录都会保留，可从头像菜单的「毕业班级」打开。此操作不会删除数据。', 'After graduation, this class leaves the class switcher. Students, evaluations, badges and redemptions stay and can be opened from Graduated classes in the account menu. This does not delete data.')}{process.env.NEXT_PUBLIC_DESKTOP !== 'true' && t('毕业后，家长将无法再查看这个班级的宠物。', ' All family links and connected devices will lose access.')}</p>}<Button busy={client.busy} onClick={async () => { client.setNotice(null); if (!confirmGraduate) return setConfirmGraduate(true); if (await client.run(() => api(`classes/${classroom.id}/graduate`, 'POST', {}), t('班级已设为毕业，数据已保留。', 'Class marked as graduated. Data kept.'), nextActive())) onClose() }}><GraduationCap size={16} />{confirmGraduate ? t('确认设为毕业', 'Confirm graduation') : t('设为毕业班级', 'Mark as graduated')}</Button></div>}
    {hasClassOwnerAccess(classroom) && classroom && <div className="mt-7 border-t border-line pt-5">{confirmDelete && <p className="mb-3 text-sm leading-relaxed text-danger">{t('将永久删除此班级的学生、评价、徽章和兑换记录。此操作无法撤销。', 'This permanently deletes the class, students, evaluations, badges and redemptions. This cannot be undone.')}</p>}<Button variant="danger" busy={client.busy} onClick={async () => { if (!confirmDelete) return setConfirmDelete(true); if (await client.run(() => api(`classes/${classroom.id}`, 'DELETE'), t('班级已删除。', 'Class deleted.'), '')) onClose() }}><Trash2 size={16} />{confirmDelete ? t('确认永久删除', 'Confirm permanent deletion') : t('删除这个班级', 'Delete this class')}</Button></div>}
  </Dialog>
}
export function StudentDialog({ client, locale, student, importing, onClose }: { client: GardenClient; locale: Locale; student?: Student; importing?: boolean; onClose: () => void }) {
  const t = translator(locale), [name, setName] = useState(student?.name || ''), [number, setNumber] = useState(student?.student_no || ''), [lines, setLines] = useState(''), [confirmDelete, setConfirmDelete] = useState(false)
  const [groupId, setGroupId] = useState(student?.group_id ?? 'ungrouped')
  const [acceptNames, setAcceptNames] = useState(false), [confirmArchive, setConfirmArchive] = useState(false)
  const [archiveReason, setArchiveReason] = useState('unspecified'), [archiveNote, setArchiveNote] = useState('')
  const groups = client.state?.groups.filter(group => group.class_id === client.classId) ?? []
  const [importedIds, setImportedIds] = useState<string[] | null>(null)
  const [pendingImport, setPendingImport] = useState('')
  const [checkedImport, setCheckedImport] = useState(false)
  const parsed = lines.split(/\r?\n/).flatMap((line, index) =>
    line.trim() ? [{ ...parseStudentRow(line), lineNumber: index + 1 }] : [])
  async function checkImport() {
    const query = new URLSearchParams({ classId: client.classId, importId: pendingImport })
    let saved = false
    const ok = await client.run(async () => {
      const { ids } = await api<{ ids: string[] | null }>(`students/import?${query}`)
      if (ids) {
        saved = true
        setImportedIds(ids)
      } else setCheckedImport(true)
    })
    if (ok && saved) {
      client.setNotice({ text: t('这批学生已导入，名单已刷新。', 'This batch was imported. Roster refreshed.'), error: false })
      onClose()
    }
  }
  const ambiguous = parsed.some(row => row.ambiguous), invalid = parsed.some(row => row.invalid)
  return <Dialog open onClose={() => { if (!importing || !client.busy) onClose() }} icon={importing ? Upload : UserRound} title={importing ? t('批量导入学生', 'Import students') : student ? t('编辑学生', 'Edit student') : t('添加学生', 'Add a student')} description={importing ? t('每行一名学生，最多 500 名。姓名和学号用 Tab、逗号或分号分隔。用空格时，仅将末尾含数字的编号识别为学号。', 'Up to 500 students, one per line. Use a tab, comma or semicolon. With spaces, only a final code containing a digit is treated as a student number.') : undefined}>
    {importedIds ? <div className="space-y-4">
      <p role="status">{t(`已导入 ${importedIds.length} 名学生，名单暂未刷新。`, `Imported ${importedIds.length} students. The roster could not be refreshed.`)}</p>
      <Button busy={client.busy} onClick={async () => {
        if (await client.run(async () => {}, t('学生名单已刷新。', 'Student roster refreshed.'))) onClose()
      }}>{t('重新加载名单', 'Reload roster')}</Button>
    </div> : <form className="form-stack" onSubmit={async event => {
      event.preventDefault()
      let receipt: string[] | null = null
      let uncertain = false
      const details = { name, studentNo: number }
      const nextGroupId = groupId === 'ungrouped' ? null : groupId
      const ok = await client.run(async () => {
        if (student) {
          return api(`students/${student.id}`, 'PATCH', {
            ...details,
            groupId: nextGroupId !== (student.group_id ?? null) ? nextGroupId : undefined,
          })
        }
        const importId = importing ? pendingImport || Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('') : undefined
        try {
          const result = await api<{ ids: string[] }>('students', 'POST', {
            classId: client.classId,
            students: importing ? parsed.map(({ name, studentNo }) => ({ name, studentNo })) : [details],
            groupId: nextGroupId ?? undefined,
            importId,
          })
          if (importing) {
            if (!Array.isArray(result?.ids) || result.ids.length !== parsed.length || result.ids.some(id => typeof id !== 'string' || !id)) throw new ApiError('networkError', 0)
            receipt = result.ids
          }
        } catch (error) {
          if (importId && (!(error instanceof ApiError) || error.status < 400 || error.status >= 500)) {
            uncertain = true
            setPendingImport(importId)
            setCheckedImport(false)
          }
          throw error
        }
      }, t('学生信息已保存。', 'Students saved.'))
      if (ok) onClose()
      else if (receipt) { setImportedIds(receipt); client.setNotice(null) }
      else if (uncertain) client.setNotice(null)
    }}>
      {importing ? <Field label={t('学生名单', 'Student list')} id="student-list"><Textarea id="student-list" readOnly={client.busy || !!pendingImport} value={lines} onChange={event => { setLines(event.target.value); setAcceptNames(false) }} required placeholder={locale === 'zh' ? '林小橙 01\n陈子禾 02' : 'Olivia, 01\nNoah, 02'} /><p className="mt-2 text-xs text-muted">{parsed.length} {t('名学生待导入', 'students to import')}</p></Field> : <><Field label={t('学生姓名', 'Student name')} id="student-name"><Input id="student-name" required maxLength={80} autoFocus value={name} onChange={event => setName(event.target.value)} placeholder={t('例如：林小橙', 'For example: Olivia')} /></Field><Field label={t('学号（选填）', 'Student number (optional)')} id="student-number"><Input id="student-number" maxLength={30} value={number} onChange={event => setNumber(event.target.value)} placeholder={t('例如：01，可留空', 'For example: 01, or leave blank')} /></Field></>}
      {importing && parsed.length > 500 && <p role="alert">{t('每次最多导入 500 名学生。', 'Import up to 500 students at a time.')}</p>}
      {importing && parsed.length > 0 && parsed.length <= 500 && <div className="space-y-3">
        <div className="table-wrap max-h-40 overflow-y-auto rounded-xl border border-line">
          <table className="data-table">
            <thead><tr><th>{t('原行号', 'Line')}</th><th>{t('姓名预览', 'Name preview')}</th><th>{t('学号', 'Student number')}</th><th>{t('检查', 'Review')}</th></tr></thead>
            <tbody>{parsed.map(row => <tr key={row.lineNumber}>
              <td>{row.lineNumber}</td><td>{row.name}</td><td>{row.studentNo || '—'}</td>
              <td>{row.invalid ? t('无效', 'Invalid') : row.ambiguous && t('整行作姓名', 'Full line as name')}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {invalid && <p role="alert" className="text-sm text-danger">{t('有无效行，请检查姓名、学号长度、引号以及列数（每行最多两列）。', 'Some rows are invalid. Check names, number lengths, quotes, and the two-column limit.')}</p>}
        {ambiguous && <>
          <ul className="max-h-32 overflow-y-auto break-words text-sm">
            {parsed.filter(row => row.ambiguous).map(row => <li key={row.lineNumber}>{t(`第 ${row.lineNumber} 行`, `Line ${row.lineNumber}`)} · {row.name} · {t('学号为空', 'No student number')}</li>)}
          </ul>
          <label className="flex items-start gap-3 text-sm leading-relaxed">
            <Checkbox checked={acceptNames} disabled={client.busy || !!pendingImport} onCheckedChange={setAcceptNames} />
            <span>{t('我确认将上述各行作为完整姓名保留。', 'Keep each line listed above as the full name.')}</span>
          </label>
        </>}
      </div>}
      {pendingImport && <div role="alert" className="space-y-3 text-sm">
        <p>{checkedImport ? t('暂未查到这批导入记录，可以安全重试。', 'No receipt found yet. You can safely retry this batch.') : t('暂时无法确认这批学生是否已导入。可先核对结果，重试同一批次不会重复添加。', 'Import result unknown. Check the result first or retry this batch safely without duplicates.')}</p>
        <Button type="button" busy={client.busy} onClick={checkImport}>{t('核对导入结果', 'Check import status')}</Button>
      </div>}
      {(student || groups.length > 0) && <Field id="student-group" label={importing ? t('导入到小组（选填）', 'Import to group (optional)') : t('所属小组', 'Group')}>
        <Select id="student-group" value={groupId} onValueChange={setGroupId} disabled={client.busy || !!pendingImport || groups.length === 0} options={[
          { value: 'ungrouped', label: t('未分组', 'Ungrouped') },
          ...groups.map(group => ({ value: group.id, label: group.name })),
        ]} />
      </Field>}
      <Button type="submit" variant="primary" busy={client.busy} disabled={importing && (parsed.length > 500 || !lines.trim() || invalid || (ambiguous && !acceptNames))} className="w-full">{importing ? <Upload size={16} /> : <Save size={16} />}{pendingImport ? t('重试本次导入', 'Retry this import') : importing ? t('导入学生', 'Import students') : t('保存学生', 'Save student')}</Button>
    </form>}
    {student && <FamilyAccess client={client} studentId={student.id} locale={locale} manage />}
    {student && <section className="mt-6 space-y-3 border-t border-line pt-5" aria-label={t('转学或离班', 'Transfer or leave class')}>
      <p className="text-sm leading-relaxed text-muted">{t('转学或离班时可归档学生，保留积分、宠物、徽章和全部历史。归档后退出在班名单、人数统计和日常操作，可从“归档”恢复。', 'Archive students who transfer or leave. Points, pets, badges and history are kept. Archived students leave the active roster, count and daily activities. Restore them from Archive.')}</p>
      {confirmArchive && client.notice?.error && <p role="alert" className="text-sm text-danger">{client.notice.text}</p>}
      {confirmArchive && <div className="space-y-4">
        <p role="status" className="text-sm font-medium">{t(`确认归档 ${student.name}？`, `Archive ${student.name}?`)} {process.env.NEXT_PUBLIC_DESKTOP !== 'true' && t('归档会停用所有家长链接，恢复学生后请重新分享家长链接。', 'Archiving ends family access. Restoring the student requires a new family link.')}</p>
        <Field id="archive-reason" label={t('归档原因（选填）', 'Archive reason (optional)')}>
          <Select id="archive-reason" value={archiveReason} onValueChange={setArchiveReason} disabled={client.busy} options={[{ value: 'unspecified', label: t('请选择原因', 'Select a reason') }, ...studentArchiveReasonIds.map(value => ({ value, label: studentArchiveReasons[value][locale] }))]} />
        </Field>
        <Field id="archive-note" label={t('归档说明（选填）', 'Archive note (optional)')}>
          <Textarea id="archive-note" value={archiveNote} onChange={event => setArchiveNote(event.target.value)} disabled={client.busy} maxLength={MAX_ARCHIVE_NOTE_LENGTH} placeholder={t('例如：随家人搬迁，转入其他学校', 'For example: Transferred to another school after moving')} aria-describedby="archive-note-limit" />
          <p id="archive-note-limit" className="mt-2 text-xs text-muted">{t('最多 500 字，保存后可在归档中查看。', 'Up to 500 characters. Saved notes appear in Archive.')}</p>
        </Field>
      </div>}
      <div className="flex flex-wrap gap-2"><Button busy={client.busy} onClick={async () => { client.setNotice(null); if (!confirmArchive) return setConfirmArchive(true); if (await client.run(() => api(`students/${student.id}/archive`, 'POST', { reason: archiveReason === 'unspecified' ? null : archiveReason, note: archiveNote }), t('学生已归档，历史记录已保留。', 'Student archived. History preserved.'))) onClose() }}><Archive size={16} />{confirmArchive ? t('确认归档', 'Confirm archive') : t('归档学生', 'Archive student')}</Button>
      {confirmArchive && <Button variant="ghost" disabled={client.busy} onClick={() => setConfirmArchive(false)}>{t('取消', 'Cancel')}</Button>}</div>
    </section>}
    {student && <div className="mt-6 border-t border-line pt-5">{confirmDelete && <p className="mb-3 text-sm text-danger">{t('将永久删除此学生及其全部记录。', 'This permanently deletes this student and all their records.')}</p>}<Button variant="danger" busy={client.busy} onClick={async () => { if (!confirmDelete) return setConfirmDelete(true); if (await client.run(() => api(`students/${student.id}`, 'DELETE'), t('学生已删除。', 'Student deleted.'))) onClose() }}><Trash2 size={16} />{confirmDelete ? t('确认删除学生', 'Confirm deletion') : t('删除学生', 'Delete student')}</Button></div>}
  </Dialog>
}
export function RulesDialog({ client, locale, onClose }: { client: GardenClient; locale: Locale; onClose: () => void }) {
  const t = translator(locale), [category, setCategory] = useState('study'), [name, setName] = useState(''), [points, setPoints] = useState(1), [adding, setAdding] = useState(false)
  const [page, setPage] = useState<'rules' | 'growth' | 'status'>('rules')
  const rules = client.state!.rules.filter(rule => rule.category === category)
  const pages = [['rules', t('加减分规则', 'Evaluations')], ['growth', t('成长设置', 'Growth')], ['status', t('宠物状态', 'Pet status')]] as const
  return <Dialog open wide className="flex h-[90dvh] flex-col overflow-hidden" onClose={onClose} icon={BookOpen} title={t('规则设置', 'Garden rules')} description={t('管理当前班级的评价、成长和宠物状态，不影响其他班级。', 'Manage evaluations, growth and pet states for this class only. Other classes are unchanged.')}>
    <div className="section-tabs mb-6 shrink-0" role="tablist" aria-label={t('规则设置分类', 'Garden settings sections')}>{pages.map(([key, label], index) => <button key={key} id={`settings-tab-${key}`} type="button" role="tab" aria-selected={page === key} aria-controls={`settings-panel-${key}`} tabIndex={page === key ? 0 : -1} className={`tab whitespace-nowrap ${page === key ? 'tab-active' : ''}`} onClick={() => setPage(key)} onKeyDown={event => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) { event.preventDefault(); const next = event.key === 'Home' ? 0 : event.key === 'End' ? 2 : (index + (event.key === 'ArrowRight' ? 1 : 2)) % 3; setPage(pages[next][0]); document.getElementById(`settings-tab-${pages[next][0]}`)?.focus() } }}>{label}</button>)}</div>
    <div id="settings-panel-rules" className="min-h-0 flex-1 overflow-y-auto" role="tabpanel" aria-labelledby="settings-tab-rules" hidden={page !== 'rules'}>
    <p className="mb-4 text-sm text-muted">{t('每个新班级从你的初始模板复制规则。这里的修改由本班教师共享，只影响当前班级。', 'New classes copy rules from your initial template. Changes here are shared by this class’s teachers and affect only this class.')}</p>
    <div className="mb-5 flex flex-wrap justify-between gap-3"><Select aria-label={t('规则分类', 'Rule category')} className="w-44" value={category} onValueChange={setCategory} options={categories.map(value => ({ value, label: categoryName(value, locale), icon: { study: BookOpen, behavior: HandHeart, health: HeartPulse, other: Shapes }[value] }))} /><Button onClick={() => setAdding(!adding)}><Plus size={16} />{t('自定义规则', 'Custom rule')}</Button></div>
    {adding && <form className="mb-6 space-y-4 rounded-2xl bg-[#f7f5fb] p-4" onSubmit={async event => { event.preventDefault(); if (await client.run(() => api('rules', 'POST', { classId: client.classId, name: localizedUserText(name, locale), category, points }), t('规则已添加。', 'Rule added.'))) { setName(''); setAdding(false) } }}>
      <Field id="rule-name" label={t('规则名称', 'Rule name')}><Input id="rule-name" value={name} onChange={event => setName(event.target.value)} required maxLength={80} placeholder={t('例如：主动帮助同学', 'For example: Helping classmates')} /></Field>
      <div className="grid gap-4 sm:grid-cols-2"><Field id="rule-points" label={t('分值（负数为扣分）', 'Points (negative to deduct)')}><Input id="rule-points" type="number" min={-100} max={100} value={points} onChange={event => setPoints(Number(event.target.value))} required /></Field><Button type="submit" variant="primary" busy={client.busy} disabled={points === 0 || !name.trim()} className="self-end"><Plus size={16} />{t('添加规则', 'Add rule')}</Button></div>
    </form>}
    <div className="table-wrap max-h-[50dvh] overflow-y-auto"><table className="data-table"><thead><tr><th>{t('评价内容', 'Evaluation')}</th><th>{t('分值', 'Points')}</th><th>{t('类型', 'Type')}</th><th><span className="sr-only">{t('操作', 'Actions')}</span></th></tr></thead><tbody>{rules.map(rule => <tr key={rule.id}><td>{rule.name[locale]}</td><td className="tabular font-semibold">{rule.points > 0 ? '+' : ''}{rule.points}</td><td className="whitespace-nowrap text-xs text-muted">{rule.custom ? t('自定义', 'Custom') : t('预置', 'Default')}</td><td>{!!rule.custom && <Button variant="ghost" aria-label={`${t('删除规则', 'Delete rule')} ${rule.name[locale]}`} disabled={client.busy} onClick={() => client.run(() => api(`rules/${rule.id}`, 'DELETE'))}><Trash2 size={15} /></Button>}</td></tr>)}</tbody></table></div>
    </div>
    <div className="min-h-0 flex-1" id={`settings-panel-${page === 'rules' ? 'growth' : page}`} role="tabpanel" aria-labelledby={`settings-tab-${page === 'rules' ? 'growth' : page}`} hidden={page === 'rules'}><GardenSettingsForm client={client} locale={locale} page={page === 'rules' ? 'growth' : page} /></div>
  </Dialog>
}
export function SettingsDialog({ client, locale, onClose }: { client: GardenClient; locale: Locale; onClose: () => void }) {
  const t = translator(locale), [restore, setRestore] = useState<unknown>(null), [filename, setFilename] = useState('')
  const profileButton = useRef<HTMLButtonElement>(null)
  const [editingProfile, setEditingProfile] = useState(false), [restoreError, setRestoreError] = useState('')
  const [importResult, setImportResult] = useState<{ imported: number; classIds: string[] } | null>(null), [importSelected, setImportSelected] = useState('')
  const [recovery, setRecovery] = useState<'saved' | 'unknown' | null>(null)
  const restoreLock = useRef(false)
  const { user, classes } = client.state!
  const ownedClasses = classes.filter(hasClassOwnerAccess)
  const globalAdmin = classes.some(classroom => classroom.role === 'global_admin')
  const [exportClass, setExportClass] = useState('all')
  const fileRead = useRef(0)
  async function readBackup(file: File) {
    const read = ++fileRead.current
    restoreLock.current = false
    setRestoreError('')
    setImportResult(null)
    setRestore(null)
    setFilename('')
    client.setNotice(null)
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new ApiError('backupTooLarge')
      const contents = await file.text()
      if (read !== fileRead.current) return
      const parsed: unknown = JSON.parse(contents)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new ApiError('invalidBackup')
      setRestore(parsed)
      setFilename(file.name)
    } catch (error) {
      if (read !== fileRead.current) return
      const failure = error instanceof ApiError ? error : new ApiError('invalidBackup')
      setRestoreError(errorMessage(failure.code, locale))
      client.report(failure)
    }
  }
  async function downloadBackup() {
    const single = exportClass !== 'all'
    const path = single ? `backup?classId=${encodeURIComponent(exportClass)}` : 'backup'
    const data = await api(path)
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `pet-garden-${single ? `${exportClass}-` : ''}${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  async function importBackup() {
    if (client.busy || restoreLock.current || restore === null) return
    setRestoreError('')
    let imported = 0, saved = false
    const ok = await client.run(async () => {
      restoreLock.current = true
      try {
        const result = await api<{ imported: number; classIds: string[] }>('restore', 'POST', restore)
        if (!result || !Number.isSafeInteger(result.imported) || result.imported < 0 || !Array.isArray(result.classIds) || result.classIds.length !== result.imported || result.classIds.some(id => typeof id !== 'string' || !id)) throw new ApiError('networkError', 0)
        // The write is committed. Preserve its receipt before run() attempts the GET.
        saved = true; imported = result.imported
        setRestore(null); setImportResult(result); setImportSelected(result.classIds[0] || ''); setRecovery('saved')
      } catch (error) {
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
          restoreLock.current = false
          setRestoreError(errorMessage(error.code, locale))
        } else {
          // A lost response or server failure cannot prove that no copies were created.
          setRestore(null); setRecovery('unknown')
        }
        throw error
      }
    })
    if (ok && saved) {
      setRecovery(null)
      client.setNotice({ text: t(`已导入 ${imported} 个新班级副本，现有数据未被覆盖。`, `${imported} new class ${imported === 1 ? 'copy' : 'copies'} imported. Existing data is unchanged.`), error: false })
    }
  }
  async function reloadImport() {
    if (!await client.run(async () => {})) return
    if (recovery === 'unknown') {
      client.setNotice({ text: t('已加载最新班级。请通过班级切换列表核对是否已创建副本，确认未导入后再选择文件。', 'The latest classes are loaded. Check the class switcher for imported copies. Choose the file again only after confirming it was not imported.'), error: false })
      onClose()
    } else setRecovery(null)
  }
  return <Dialog open onClose={() => { if (!client.busy) onClose() }} icon={Settings2} title={t('设置与数据', 'Settings & data')} className="flex max-h-[90dvh] flex-col overflow-hidden">
    <div className="min-h-0 flex-1 space-y-7 overflow-y-auto overscroll-contain px-1 pb-2"><section><div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h3 className="flex items-center gap-2 font-semibold"><UserRound size={18} />{t('我的教师资料', 'My teacher profile')}</h3><Button ref={profileButton} variant="ghost" disabled={client.busy} onClick={() => setEditingProfile(value => !value)}>{editingProfile ? t('收起编辑', 'Close editor') : t('编辑资料', 'Edit profile')}</Button></div>{editingProfile ? <TeacherProfileForm client={client} locale={locale} onSaved={() => { setEditingProfile(false); requestAnimationFrame(() => profileButton.current?.focus()) }} /> : <><p className="break-words font-medium">{user.display_name}</p><p className="mt-2 break-words text-sm leading-relaxed text-muted">{user.subject} · {teachingRoleName(user.teaching_role, locale)}</p><p className="mt-2 break-words text-xs text-muted">{t('用户名：', 'Username: ')}{user.username}</p></>}<p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-muted"><ShieldCheck size={16} className="shrink-0" />{t('班级成员及全局管理员可访问班级数据。每班的规则、成长和商店独立，修改资料不改变历史署名。', 'Class members and global admins can access class data. Rules, growth settings and rewards are separate for each class. Profile edits do not change historical names.')}</p></section>
      <section className="border-t border-line pt-6"><h3 className="mb-3 flex items-center gap-2 font-semibold"><Database size={18} />{t('备份与导入', 'Backup & import')}</h3><p className="mb-4 text-sm leading-relaxed text-muted">{globalAdmin ? t('全局管理员可导出全部班级的学生、规则、成长设置和历史，以及自己的初始模板。不包含其他教师的个人模板、账号密码、成员权限或邀请码。', 'Global admins can export all classes, students, rules, growth settings and history, plus their own initial template. Other teachers’ personal templates, credentials, permissions and invitation codes are excluded.') : process.env.NEXT_PUBLIC_DESKTOP === 'true' ? t('数据保存在这台电脑的 SQLite 数据库中，不会自动同步。请定期导出备份。备份包含本人负责的班级及个人初始模板，不包含仅共管班级、账号密码、成员权限或邀请码。', 'Data is stored in SQLite on this computer and does not sync automatically. Export backups regularly. Backups include your owned classes and initial template, but exclude co-admin-only classes, account credentials, membership permissions and invitation codes.') : t('数据保存在服务器 SQLite 中。备份只包含你当前负责的班级及各班的学生、独立规则、成长设置、历史、徽章、商品和兑换，并可含个人初始模板；不包含仅共管班级、账号密码、成员权限或邀请码。', 'Data is stored in server-side SQLite. Backups include only classes you own, with their students, class-specific rules, growth settings, history, badges, rewards and redemptions, and may include your initial template. Co-admin-only classes, account credentials, membership permissions and invitation codes are excluded.')}</p>
      {ownedClasses.length > 0 && <Field id="export-class" label={t('备份范围', 'Backup scope')}>
        <Select id="export-class" value={exportClass} disabled={client.busy} onValueChange={setExportClass} options={[
          { value: 'all', label: globalAdmin ? t('全部班级', 'All classes') : t('全部负责班级', 'All owned classes') },
          ...ownedClasses.map(item => ({ value: item.id, label: item.graduated_at == null ? item.name : `${item.name} · ${t('已毕业', 'Graduated')}` }))
        ]} />
      </Field>}
      <div className="mt-3 flex flex-wrap gap-3">
        <Button busy={client.busy} disabled={!ownedClasses.length} onClick={() => client.run(downloadBackup, process.env.NEXT_PUBLIC_DESKTOP === 'true' ? undefined : t('备份已导出。', 'Backup exported.'))}>
          <Download size={16} />{exportClass !== 'all' ? t('导出所选班级', 'Export selected class') : globalAdmin ? t('导出全部班级', 'Export all classes') : t('导出负责班级', 'Export owned classes')}
        </Button>
        <FileInput label={t('选择备份文件', 'Choose backup')} accept="application/json,.json" disabled={client.busy || recovery !== null} onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file && !client.busy && !recovery) void readBackup(file)
        }} />
      </div>
      {!ownedClasses.length && <p className="mt-3 text-xs leading-relaxed text-muted">{t('你目前没有负责的班级，无法导出共管班级。可向该班负责人索取备份。', 'You do not own any classes, so co-managed classes cannot be exported. Ask the class owner for a backup.')}</p>}
      <p className="mt-3 text-xs leading-relaxed text-muted">{t(`导入文件最大 ${MAX_BACKUP_MB} MiB。导入将创建新班级副本，不会覆盖现有班级、共管数据或你的个人初始模板，也不会恢复其他教师权限。`, `Import files can be up to ${MAX_BACKUP_MB} MiB. Import creates new class copies without replacing existing classes, co-managed data or your initial template. Other teachers’ access is not restored.`)}</p>
      {restore !== null && <div className="mt-4 rounded-xl border border-[#ded4f6] bg-[#f8f5ff] p-4"><p className="mb-3 break-words text-sm leading-relaxed">{filename}<br />{t('确认导入为新的班级副本？你将成为副本负责人，原有班级保持不变；如需共同管理，请重新邀请教师。', 'Import as new class copies? You will own the copies. Existing classes stay unchanged; invite teachers again if you want to share the copies.')}</p><div className="flex flex-wrap gap-2"><Button variant="primary" busy={client.busy} onClick={importBackup}><Check size={16} />{t('确认导入新副本', 'Import new copies')}</Button><Button variant="ghost" disabled={client.busy} onClick={() => setRestore(null)}><X size={16} />{t('取消', 'Cancel')}</Button></div></div>}
      {restoreError && <p role="alert" className="mt-3 text-sm leading-relaxed text-danger">{restoreError}</p>}
      {recovery && <div role="alert" className="mt-4 space-y-3 rounded-xl border border-line bg-[#f5f2ff] p-4"><p className="text-sm leading-relaxed">{recovery === 'saved' ? t('导入已成功，副本编号已保留。最新班级数据尚未加载，请重新加载，不要重复导入。', 'Import succeeded and the copy IDs are kept. The latest class data has not loaded. Reload without importing again.') : t('暂时无法确认导入结果，班级副本可能已创建。已暂停导入，请重新加载并核对班级列表，避免重复创建副本。', 'The import result is unknown; class copies may already exist. Import is paused. Reload and check the class list to avoid creating duplicates.')}</p><Button busy={client.busy} onClick={reloadImport}><RefreshCw size={16} aria-hidden="true" />{t('重新加载班级', 'Reload classes')}</Button></div>}
      {importResult && <div className="mt-4 space-y-3 rounded-xl bg-[#f4f0ff] p-4"><p role="status" className="text-sm leading-relaxed">{t(`已创建 ${importResult.imported} 个班级副本。`, `${importResult.imported} class ${importResult.imported === 1 ? 'copy' : 'copies'} created.`)}</p>{!recovery && importResult.classIds.length > 0 && <><Select aria-label={t('导入的新班级', 'Imported class')} value={importSelected} disabled={client.busy} onValueChange={setImportSelected} options={classes.filter(classroom => importResult.classIds.includes(classroom.id)).map(classroom => ({ value: classroom.id, label: classroom.name }))} /><Button variant="primary" disabled={client.busy || !importSelected} onClick={async () => { if (await client.run(async () => {}, undefined, importSelected)) onClose() }}>{t('进入新班级', 'Open imported class')}</Button></>}</div>}
      </section>
      <section className="border-t border-line pt-6"><h3 className="mb-2 font-semibold">{t('想先体验一下？', 'Want to explore first?')}</h3><p className="mb-4 text-sm leading-relaxed text-muted">{t('创建一个标记为演示的班级，包含 6 名学生和成长记录，不修改其他班级。', 'Create a clearly labeled demo class with six students and sample growth records. Your other classes stay unchanged.')}</p><Button busy={client.busy} onClick={async () => { let id = ''; const ok = await client.run(async () => { id = (await api('demo', 'POST', { locale })).id || '' }, t('演示班级已准备好。', 'Your demo class is ready.'), () => id); if (ok) onClose() }}><Sparkles size={16} />{t('创建演示班级', 'Create demo class')}</Button></section>
      <p className="border-t border-line pt-4 text-xs leading-relaxed text-muted">{t('公开部署或再分发前请确认宠物图像的资源授权。', 'Confirm pet artwork licensing before public deployment or redistribution.')}</p>
    </div>
  </Dialog>
}
