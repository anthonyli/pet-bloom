'use client'
import { useEffect, useState } from 'react'
import { ArrowLeftRight, Check, ChevronDown, ChevronRight, CirclePlay, Ellipsis, ImageIcon, Languages, LogOut, PawPrint, Smartphone, UserRoundPlus } from 'lucide-react'
import { editableText, petById, translator } from '@/lib/i18n'
import type { FamilyChild, FamilyRecord } from '@/lib/family'
import { petBackgroundById } from '@/lib/pet-backgrounds'
import type { Locale } from '@/lib/types'
import { Button, cn, Dialog, Field, Input } from './ui'
import { PetStage } from './pet-scene'
import { useFamily } from './use-family'
import { HomeScreenGuide } from './family-install'

type Family = ReturnType<typeof useFamily>
type FamilyProps = { family: Family; locale: Locale }

export function FamilyPage({ locale }: { locale: Locale }) {
  const family = useFamily()
  const { view, issue, retry, busy, changeSession, children } = family
  const t = translator(locale)
  const [dialog, setDialog] = useState<'options' | 'leave' | 'switch' | 'add' | 'install' | null>(null)
  const [standalone, setStandalone] = useState(false)
  useEffect(() => {
    const mode = window.matchMedia('(display-mode: standalone)')
    const update = () => setStandalone(mode.matches || !!(navigator as Navigator & { standalone?: boolean }).standalone)
    update()
    mode.addEventListener?.('change', update)
    return () => mode.removeEventListener?.('change', update)
  }, [])
  const [leaveFailed, setLeaveFailed] = useState(false)
  const failedLink = view && !dialog && linkError(issue, locale)
  const titles = {
    options: t('更多选项', 'More options'),
    install: t('添加到手机桌面', 'Add to Home Screen'),
    leave: t('退出这台设备？', 'Disconnect this device?'),
    switch: t('切换孩子', 'Switch child'),
    add: t('添加孩子', 'Add child')
  }

  return <main className="mx-auto min-h-dvh max-w-lg bg-white px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[env(safe-area-inset-top)] sm:px-7">
    <header className="flex h-16 items-center justify-between">
      <div className="flex items-center gap-2.5 font-bold">
        <span className="grid size-8 place-items-center rounded-xl bg-primary text-white"><PawPrint size={19} aria-hidden="true" /></span>
        <span className={locale === 'en' && view && !standalone ? 'max-[359px]:sr-only' : undefined}>{t('萌芽', 'PetBloom')}</span>
      </div>
      {view && !standalone && <Button variant="ghost" aria-haspopup="dialog" onClick={() => setDialog('install')} className="ml-auto min-h-11 gap-1.5 px-2 text-xs text-primary">
        <Smartphone size={16} aria-hidden="true" />
        {t('添加到桌面', 'Add to Home Screen')}
      </Button>}
      <Button variant="ghost" aria-haspopup="dialog" aria-label={titles.options} onClick={() => setDialog('options')} className="-mr-2 size-11 shrink-0 p-0"><Ellipsis aria-hidden="true" /></Button>
    </header>
    {issue === 'offline' && <div role="alert" className="mb-3 flex items-center justify-between gap-3 text-sm text-danger">
      {view ? t('更新失败，当前显示上次的记录。', 'Update failed. Showing previous results.') : t('连接失败，请检查网络。', 'Connection failed. Check your network.')}
      <Button className="shrink-0" onClick={() => void retry()} disabled={busy}>{t('重试', 'Retry')}</Button>
    </div>}
    {failedLink && <p role="alert" className="mb-3 text-sm leading-relaxed text-danger">{failedLink} {t('下方仍是上次查看的宠物。', 'The previous pet is still shown below.')}</p>}
    {view && children.length > 1 && <div className="mb-4 flex items-center justify-between gap-3">
      <ChildLabel child={children[0]} />
      <Button className="min-h-11 shrink-0 px-3" aria-haspopup="dialog" disabled={busy} onClick={() => setDialog('switch')}>
        <ArrowLeftRight size={16} aria-hidden="true" />{titles.switch}
      </Button>
    </div>}
    {view && <PetView key={children[0]?.key ?? 'single'} family={family} locale={locale} />}
    {!view && children.length > 0 && <section className="mt-5 space-y-4">
      <h1 className="text-xl font-bold">{t('选择孩子', 'Choose a child')}</h1>
      <ChildChoices family={family} locale={locale} />
    </section>}
    {view === null && !children.length && <Pair family={family} locale={locale} />}
    {view === undefined && !children.length && !issue && <p role="status" className="py-32 text-center text-muted">{t('正在加载宠物…', 'Loading pet…')}</p>}
    {dialog && <Dialog open onClose={() => { if (!busy) setDialog(null) }} title={titles[dialog]}>
      {dialog === 'install' && <HomeScreenGuide locale={locale} />}
      {dialog === 'switch' && <ChildChoices family={family} locale={locale} onChosen={() => setDialog(null)} />}
      {dialog === 'add' && <>
        <p className="mb-5 text-sm leading-relaxed text-muted">{t('在同一浏览器里直接打开老师另发的家长链接，或在下面粘贴完整链接。', 'Open the other child’s link in this browser, or paste the full link from the teacher below.')}</p>
        <LinkForm family={family} locale={locale} onAdded={() => setDialog(null)} />
      </>}
      {dialog === 'leave' && <>
        <p className="mb-5 text-sm leading-relaxed text-muted">{t('这台设备上的所有孩子都会退出。再次查看时，请逐个打开老师发来的链接。其他设备不受影响。', 'All children will be signed out on this device. To return, reopen each child’s link from their teacher. Other devices stay connected.')}</p>
        {leaveFailed && <p role="alert" className="mb-3 text-sm text-danger">{t('退出失败，请重试。', 'Could not disconnect. Try again.')}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button disabled={busy} onClick={() => setDialog(null)}>{t('取消', 'Cancel')}</Button>
          <Button busy={busy} variant="danger" onClick={async () => {
            setLeaveFailed(false)
            if (await changeSession()) setDialog(null)
            else setLeaveFailed(true)
          }}>{t('确认退出', 'Disconnect')}</Button>
        </div>
      </>}
      {dialog === 'options' && <div className="space-y-4">
        <Button className="min-h-11 w-full" disabled={busy} onClick={() => setDialog('add')}><UserRoundPlus size={17} aria-hidden="true" />{titles.add}</Button>
        {!standalone && <Button className="min-h-11 w-full" onClick={() => setDialog('install')}><Smartphone size={17} aria-hidden="true" />{titles.install}</Button>}
        <a className="button button-secondary w-full" href={`/${t('en', 'zh')}/family`}><Languages size={17} aria-hidden="true" />{t('English', '中文')}</a>
        {(view || children.length > 0) && <Button className="w-full" variant="ghost" disabled={busy} onClick={() => { setLeaveFailed(false); setDialog('leave') }}><LogOut size={17} aria-hidden="true" />{t('退出这台设备', 'Disconnect this device')}</Button>}
      </div>}
    </Dialog>}
  </main>
}

function ChildLabel({ child }: { child: FamilyChild }) {
  return <span className="min-w-0 text-left [overflow-wrap:anywhere]">
    <strong className="block text-base leading-snug">{child.name}</strong>
    <span className="mt-0.5 block text-sm font-normal text-muted">{child.className}</span>
  </span>
}

function ChildChoices({ family, locale, onChosen }: FamilyProps & { onChosen?: () => void }) {
  const { view, issue, children, switchChild, busy } = family
  const t = translator(locale)
  const [failed, setFailed] = useState(false)
  const message = !view && issue === 'expired' && children.length
    ? t('上次查看的孩子已无法访问，请选择其他孩子。', 'The last child is no longer available. Choose another child.')
    : !view || failed ? linkError(issue, locale) : null
  return <>
    {message && <p role="alert" className="mb-3 text-sm leading-relaxed text-danger">{message}</p>}
    {!message && failed && <p role="alert" className="mb-3 text-sm text-danger">{t('切换失败，请重试。', 'Could not switch. Try again.')}</p>}
    <ul className="space-y-2">
      {children.map((child, index) => {
        const current = !!view && index === 0
        return <li key={child.key}>
          <Button type="button" className={cn('min-h-14 w-full justify-between gap-3 px-3 py-3', current && 'border-primary bg-[#f5f2ff] disabled:opacity-100')}
            disabled={busy || current} aria-current={current || undefined} onClick={async () => {
              setFailed(false)
              if (await switchChild(child.key)) onChosen?.()
              else setFailed(true)
            }}>
            <ChildLabel child={child} />
            {current ? <span className="flex shrink-0 items-center gap-1 text-xs text-primary"><Check size={16} aria-hidden="true" />{t('当前', 'Current')}</span>
              : <ChevronRight size={17} className="shrink-0 text-muted" aria-hidden="true" />}
          </Button>
        </li>
      })}
    </ul>
  </>
}

function linkError(issue: Family['issue'], locale: Locale) {
  const t = translator(locale)
  return issue === 'expired' ? t('查看权限已失效，请联系老师。', 'Access has ended. Contact the teacher.')
    : issue === 'origin' ? t('服务器拒绝了当前访问地址。请确认网址和端口与老师发来的一致。', 'This address was rejected. Check that the address and port match the teacher’s link.')
    : issue === 'invalid' ? t('这个链接已失效，请打开老师最新发来的链接。', 'This link is no longer active. Open the latest link from your teacher.')
    : issue === 'incomplete' ? t('链接不完整，请从老师的消息中复制整个网址。', 'The link is incomplete. Copy the entire address from your teacher.')
    : null
}

function Pair({ family, locale }: FamilyProps) {
  const t = translator(locale)
  return <section className="mx-auto max-w-sm pt-[8dvh]">
    <img src="/pets/egg.webp" alt="" className="mx-auto h-36 w-36 object-contain" />
    <h1 className="display-voice mt-5 text-center text-3xl">{t('我的宠物', 'My pet')}</h1>
    <p className="mb-6 mt-3 text-center text-sm leading-relaxed text-muted">{t('打开老师发来的链接，就能查看宠物。', 'Open the teacher’s link to see your pet.')}</p>
    <LinkForm family={family} locale={locale} />
  </section>
}

function LinkForm({ family, locale, onAdded }: FamilyProps & { onAdded?: () => void }) {
  const t = translator(locale)
  const [link, setLink] = useState('')
  const [failed, setFailed] = useState(false)
  const { changeSession, issue, busy } = family
  const id = onAdded ? 'family-add-link' : 'family-link'
  const message = onAdded && !failed ? null : linkError(issue, locale)
    ?? (onAdded ? t('添加失败，请检查链接或网络后重试。', 'Check the link and your network, then try again.') : null)
  return <form className="space-y-4" onSubmit={async event => {
    event.preventDefault()
    if (!link.trim() || busy) return
    setFailed(false)
    if (await changeSession(link.trim())) onAdded?.()
    else setFailed(true)
  }}>
    <Field id={id} label={t('家长链接', 'Family link')}>
      <Input id={id} autoComplete="off" autoCapitalize="none" spellCheck={false} value={link} readOnly={busy} autoFocus={!!onAdded}
        placeholder={t('粘贴老师发来的完整链接', 'Paste the full link from the teacher')}
        onChange={event => { setLink(event.target.value); setFailed(false) }} maxLength={2048} className="text-base" required
        aria-invalid={message ? true : undefined} aria-describedby={message ? `${id}-error` : undefined} />
    </Field>
    {message && <p id={`${id}-error`} role="alert" className="text-sm leading-relaxed text-danger">{message}</p>}
    <Button type="submit" variant="primary" className="min-h-12 w-full text-base" busy={busy} disabled={!link.trim()}>{onAdded ? t('添加孩子', 'Add child') : t('查看宠物', 'View pet')}</Button>
    {!onAdded && issue === 'invalid' && <Button type="button" className="w-full" variant="ghost" onClick={() => void family.refresh()}>{t('查看本机上次打开的宠物', 'Return to the last pet on this device')}</Button>}
  </form>
}

function PetView({ family, locale }: FamilyProps) {
  const t = translator(locale)
  const [expanded, setExpanded] = useState(false)
  const { view, effect, replay } = family
  if (!view) return null
  const { petId, backgroundId, image, level, points, sick, records } = view
  const current = records.find(record => record.id === effect?.id)
  return <>
    <PetStage petId={petId} image={image} sick={sick} locale={locale} backgroundId={backgroundId} effect={effect}
      className="max-h-[46dvh] rounded-2xl [&_.score-delta]:mt-4 [&_.score-delta]:max-w-full [&_.score-delta]:self-start [&_.score-delta]:text-[clamp(1rem,6vw,1.875rem)] [&_.score-particle]:top-1/3" />
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-5">
      <div>
        <h1 className="flex flex-wrap items-center gap-2 text-xl font-bold">{petById(petId)?.name[locale] || t('等待领养', 'Waiting for adoption')}
          {petId && <span className="text-sm font-semibold text-[#655183]">Lv.{level}</span>}
        </h1>
        <p className="mt-1.5 flex items-center gap-1.5 text-sm text-muted"><ImageIcon size={15} aria-hidden="true" />{petBackgroundById(backgroundId)?.name[locale] || t('默认背景', 'Default background')}</p>
      </div>
      <p className="flex items-baseline gap-1.5 text-sm text-muted">
        <strong className="text-2xl font-bold tabular-nums text-primary">{points}</strong>{t('积分', 'pts')}
      </p>
    </div>
    <section aria-labelledby="family-activity">
      <h2 id="family-activity" className="mb-1 mt-5 text-base font-bold">{t('积分动态', 'Recent points')}</h2>
      <p role="status" className="sr-only">{current && `${editableText(current.reason, locale)} ${signed(current.points)}`}</p>
      {!records.length && <p className="py-6 text-sm text-muted">{t('还没有加减分记录。', 'No point changes yet.')}</p>}
      <ul className="divide-y divide-line">
        {records.slice(0, expanded ? records.length : 5).map(record => <li key={record.id}>
          <Activity record={record} locale={locale} replay={replay} />
        </li>)}
      </ul>
      {records.length > 5 && <Button variant="ghost" className="mt-2 w-full" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
        {expanded ? t('收起', 'Show less') : t('查看更多', 'Show more')}<ChevronDown className={expanded ? 'rotate-180' : ''} size={16} aria-hidden="true" />
      </Button>}
    </section>
  </>
}

const signed = (points: number) => points > 0 ? `+${points}` : String(points)
function Activity({ record, locale, replay }: { record: FamilyRecord; locale: Locale; replay: Family['replay'] }) {
  const t = translator(locale)
  const { reason, createdAt, points, undone } = record
  const label = editableText(reason, locale)
  const date = new Date(createdAt)
  const time = date.toLocaleString(t('zh-CN', 'en'), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
    <div className="min-w-[7rem] flex-1">
      <p className={cn('text-base font-medium [overflow-wrap:anywhere]', undone && 'text-muted')}>{label}</p>
      <time dateTime={date.toISOString()} className="text-xs tabular-nums text-muted">{time}</time>
    </div>
    <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
      <strong className={cn('text-lg tabular-nums', undone ? 'text-muted line-through' : points > 0 ? 'text-[#7540d5]' : 'text-[#bf3f58]')}>{signed(points)}</strong>
      {undone ? <span className="text-xs text-muted">{t('已撤回', 'Undone')}</span> :
        <Button className="-mr-2 size-11 p-0" variant="ghost" onClick={() => replay(record)} aria-label={t(`重播「${label}」的积分动效`, `Replay points for ${label}`)}><CirclePlay size={18} aria-hidden="true" /></Button>}
    </div>
  </div>
}
