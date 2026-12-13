'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Check, Copy, LoaderCircle, Smartphone } from 'lucide-react'
import { Button, cn, Dialog, Field, Input } from '@/components/ui'
import { FAMILY_RECORD_LIMIT } from '@/lib/family'
import { translator } from '@/lib/i18n'
import { studentLabels } from '@/lib/student-labels'
import type { Locale, Student } from '@/lib/types'
import { api, ApiError, type GardenClient } from './use-garden'

const loopback = ['localhost', '127.0.0.1', '[::1]']
const privateIPv4 = /^(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d{1,3}){2}$/

function linkOrigin(shareOrigin?: string) {
  const { origin, hostname, port, protocol } = window.location
  if (protocol === 'http:' && loopback.includes(hostname) && shareOrigin) {
    try {
      const candidate = new URL(shareOrigin)
      if (candidate.origin === shareOrigin && candidate.protocol === protocol && candidate.port === port &&
          privateIPv4.test(candidate.hostname)) return candidate.origin
    } catch { return origin }
  }
  return origin
}

// Some mobile browsers require the clipboard request during the click itself.
async function startCopy(request: Promise<string>) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return false
  const text = request.then(link => new Blob([link], { type: 'text/plain' }))
  // Clipboard permissions can be denied before the server responds.
  void text.catch(() => {})
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })])
    return true
  } catch { return false }
}

type FamilyProps = { client: GardenClient; locale: Locale; manage?: boolean }

export function FamilyAccess({ client, studentId, locale, manage }: FamilyProps & { studentId: string }) {
  if (process.env.NEXT_PUBLIC_DESKTOP === 'true') return null
  const student = client.state?.students.find(item => item.id === studentId && item.class_id === client.classId && item.archived_at == null)
  if (!student || !client.state?.classes.some(item => item.id === student.class_id && item.graduated_at == null)) return null
  return <FamilyActions key={student.id} client={client} student={student} locale={locale} manage={manage} />
}

function FamilyActions({ client, student, locale, manage }: FamilyProps & { student: Student }) {
  const t = translator(locale), id = useId()
  const label = manage && studentLabels(client.state?.students ?? []).get(student.id)
  const [confirming, setConfirming] = useState(false)
  const [copied, setCopied] = useState(false)
  const [manualLink, setManualLink] = useState('')
  const [action, setAction] = useState<'copy' | 'toggle' | null>(null)
  // Respect the server's response immediately, even if the next roster refresh fails.
  const [override, setOverride] = useState<{ student: Student; disabled: boolean } | null>(null)
  const disabled = override?.student === student ? override.disabled : !!student.family_access_disabled
  const copyButton = useRef<HTMLButtonElement>(null)
  const toggleButton = useRef<HTMLButtonElement>(null)
  const manualInput = useRef<HTMLInputElement>(null)
  const path = `students/${student.id}/family`
  const busy = client.busy || !!action

  useEffect(() => {
    if (disabled) { setConfirming(false); setCopied(false); setManualLink('') }
  }, [disabled])
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1800)
    return () => window.clearTimeout(timer)
  }, [copied])
  useEffect(() => {
    if (!manualLink) return
    const frame = requestAnimationFrame(() => {
      manualInput.current?.focus({ preventScroll: true })
      manualInput.current?.select()
    })
    return () => cancelAnimationFrame(frame)
  }, [manualLink])

  async function copy() {
    if (busy || disabled) return
    setCopied(false)
    setAction('copy')
    try {
      const request = api<{ code: string; shareOrigin?: string }>(path, 'POST', {}).then(({ code, shareOrigin }) => {
        if (!copyButton.current || !code) throw new ApiError('serverError')
        return `${linkOrigin(shareOrigin)}/${locale}/family#code=${encodeURIComponent(code)}`
      })
      const writing = startCopy(request)
      const link = await request
      try {
        if (!await writing && copyButton.current) await navigator.clipboard.writeText(link)
      } catch {
        setManualLink(link)
        return
      }
      if (copyButton.current) setCopied(true)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'familyAccessDisabled') setOverride({ student, disabled: true })
      else if (copyButton.current) client.report(e)
      if (e instanceof ApiError && ([401, 403, 404].includes(e.status) || e.code === 'familyAccessDisabled')) {
        void client.refresh().catch(client.report)
      }
    } finally {
      setAction(null)
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) (copyButton.current ?? toggleButton.current)?.focus({ preventScroll: true })
      })
    }
  }

  async function toggle() {
    if (!manage || busy) return
    setCopied(false)
    if (!disabled && !confirming) return setConfirming(true)
    setAction('toggle')
    await client.run(async () => {
      if (disabled) await api(path, 'PATCH', {})
      else await api(path, 'DELETE')
      setOverride({ student, disabled: !disabled })
      setConfirming(false)
    }, disabled ? t('家长访问已重新启用，请复制新链接发给家长。', 'Family access restored. Copy a new link to share with the family.') : undefined)
    setAction(null)
    requestAnimationFrame(() => (copyButton.current ?? toggleButton.current)?.focus())
  }

  return <section className={manage ? 'mt-6 space-y-3 border-t border-line pt-5' : 'min-w-0 max-w-full space-y-2 sm:max-w-56'} aria-label={t('家长查看', 'Family access')}>
    {manage && <h3 className="flex items-center gap-2 font-semibold"><Smartphone size={17} aria-hidden="true" className="text-primary" />{t('家长查看', 'Family access')}</h3>}
    {disabled ? <p role="status" className={manage ? 'text-sm leading-relaxed' : 'text-xs text-muted'}>
      {t('家长访问已停用', 'Family access disabled')}
      {manage && t('。旧链接已永久失效。重新启用后，请复制新链接发给家长。', '. Previous links are permanently disabled. After restoring access, copy a new link for the family.')}
    </p> : confirming ? <p role="status" className="break-words text-sm leading-relaxed">
      {t(`确认停用「${label}」的家长访问？所有设备都会退出，原链接将永久失效。`, `Revoke family access for ${label}? All devices will be signed out and existing links will stop working permanently.`)}
    </p> : manage && <p className="break-words text-sm leading-relaxed text-muted">
      {t(`请只私发给「${label}」的家长。持有链接的人可查看宠物、背景和最近 ${FAMILY_RECORD_LIMIT} 条加减分及原因。切换孩子时会显示姓名和班级。`, `Share only with the family of ${label}. Anyone with the link can see the pet, background and last ${FAMILY_RECORD_LIMIT} point changes with reasons. The child switcher shows the student's name and class.`)}
    </p>}
    {(!disabled || manage) && <div className="flex flex-wrap gap-2">
      {!disabled && !confirming && <Button ref={copyButton} type="button" variant={manage ? 'primary' : 'secondary'} className={manage ? 'relative' : 'relative px-3 text-xs text-primary'} aria-label={t('复制家长链接', 'Copy family link')} aria-busy={action === 'copy'} disabled={busy} onClick={copy}>
        <span aria-hidden="true" className={cn('inline-flex items-center gap-2', copied && 'invisible')}>
          {action === 'copy' ? <LoaderCircle size={16} className="motion-safe:animate-spin" /> : <Copy size={16} />}
          {t('复制家长链接', 'Copy family link')}
        </span>
        {copied && <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center gap-2"><Check size={16} />{t('已复制', 'Copied')}</span>}
      </Button>}
      <span className="sr-only" role="status">{copied ? t('家长链接已复制', 'Family link copied') : ''}</span>
      {manage && <Button ref={toggleButton} type="button" variant={disabled ? 'primary' : confirming ? 'danger' : 'ghost'} busy={action === 'toggle'} disabled={busy} onClick={toggle}>
        {disabled ? t('重新启用家长访问', 'Restore family access') : confirming ? t('确认停用', 'Confirm revocation') : t('停用家长访问', 'Revoke access')}
      </Button>}
      {confirming && !disabled && <Button type="button" disabled={busy} onClick={() => { setConfirming(false); toggleButton.current?.focus() }}>{t('取消', 'Cancel')}</Button>}
    </div>}
    {!disabled && manualLink && <Dialog open title={t('手动复制家长链接', 'Copy family link manually')} onClose={() => {
      setManualLink('')
      requestAnimationFrame(() => copyButton.current?.focus({ preventScroll: true }))
    }}>
      <Field id={id} label={t('未能自动复制，请手动复制完整链接', 'Automatic copy failed. Copy the full link manually.')}>
        <Input ref={manualInput} id={id} value={manualLink} readOnly autoComplete="off" spellCheck={false} onFocus={event => event.currentTarget.select()} />
      </Field>
    </Dialog>}
  </section>
}
