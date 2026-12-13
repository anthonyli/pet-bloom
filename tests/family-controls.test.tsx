// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { StudentDialog } from '@/components/manage-dialogs'
import { EvaluationDialog } from '@/components/pet-dialogs'
import { useGarden } from '@/components/use-garden'
import { defaultGardenSettings } from '@/lib/garden-settings'

vi.mock('next/navigation', () => ({ usePathname: () => '/zh' }))

let root: Root, disabled: boolean
const host = document.createElement('div')
const close = vi.fn(), path = '/api/students/a/family', code = 'a'.repeat(32)
const request = vi.fn(async (url: string, init?: RequestInit) => {
  if (url.startsWith('/api/state')) return Response.json({
    user: { id: 'teacher', profile_complete: true }, settings: { id: 'settings', value: defaultGardenSettings() },
    classes: [{ id: 'class', graduated_at: null }], rules: [], groups: [], badges: [],
    students: ['a', 'b'].map(id => ({
      id, name: id, class_id: 'class', archived_at: null, family_access_disabled: disabled,
      pet_id: 'panda', pet_exp: 1, badge_count: 0, spent_badges: 0, festival_background_id: null
    })),
    festival_backgrounds: { server_now: Date.now(), backgrounds: [] }
  })
  if (url !== path) throw new Error(`Unexpected request: ${url}`)
  if (init?.method === 'POST') return disabled ? Response.json({ error: 'familyAccessDisabled' }, { status: 409 }) : Response.json({ code })
  disabled = init?.method === 'DELETE'
  return Response.json({ ok: true })
})
function Harness({ target }: { target: string[] | 'edit' }) {
  const client = useGarden('zh')
  if (!client.state) return null
  return <>
    {target === 'edit'
      ? <StudentDialog locale="zh" client={client} student={client.state.students[0]} onClose={close} />
      : <EvaluationDialog locale="zh" client={client} studentIds={target} onClose={close} onAdopt={close} onBadges={close} />}
    {client.notice && <output>{client.notice.text}</output>}
  </>
}
const button = (text: string) => [...document.querySelectorAll('button')].find(item => (item.getAttribute('aria-label') || item.textContent) === text)
async function click(text: string) { await act(async () => { button(text)!.click() }) }
async function render(target: string[] | 'edit') { await act(async () => root.render(<Harness target={target} />)) }

beforeEach(() => {
  disabled = false
  close.mockClear()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ClipboardItem', undefined)
  vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
  vi.stubGlobal('fetch', request.mockClear())
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('单人评价每次复制都请求家长链接，不提交评分、刷新名单或关闭弹窗', async () => {
  await render(['a'])
  request.mockClear()
  await click('复制家长链接')
  expect(navigator.clipboard.writeText).toHaveBeenCalledWith(`${location.origin}/zh/family#code=${code}`)
  await click('复制家长链接')
  expect(request.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([[path, 'POST'], [path, 'POST']])
  expect(close).not.toHaveBeenCalled()
})

it('复制时原位切换图标，局域网链接复制成功后仅在按钮内短暂显示已复制', async () => {
  await render(['a'])
  const shareOrigin = `http://192.168.1.25${location.port ? ':' + location.port : ''}`
  request.mockResolvedValueOnce(Response.json({ code, shareOrigin }))
  const dialog = document.querySelector('[role="dialog"]')!, trigger = button('复制家长链接')!
  const count = dialog.querySelectorAll('input').length
  let finish!: () => void
  vi.mocked(navigator.clipboard.writeText).mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve }))
  await click('复制家长链接')
  expect(trigger.disabled).toBe(true)
  expect(trigger.querySelectorAll('svg')).toHaveLength(1)
  await act(async () => finish())
  expect(trigger.querySelector('.absolute')?.textContent).toBe('已复制')
  expect(host.querySelector('output')).toBeNull()
  expect(dialog.textContent).not.toMatch(/局域网|Wi-Fi|请只发给/)
  expect(dialog.querySelectorAll('input')).toHaveLength(count)
})

it('剪贴板拒绝写入时在独立弹窗选中完整链接，不挤占评价区域或误报成功', async () => {
  await render(['a'])
  const dialog = document.querySelector('[role="dialog"]')!
  const count = dialog.querySelectorAll('input').length
  vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error('Clipboard blocked'))
  await click('复制家长链接')
  const dialogs = [...document.querySelectorAll('[role="dialog"]')]
  expect(dialogs).toHaveLength(2)
  expect(dialog.querySelectorAll('input')).toHaveLength(count)
  const input = dialogs.find(item => item !== dialog)!.querySelector('input')!
  expect(input.value).toBe(`${location.origin}/zh/family#code=${code}`)
  await vi.waitFor(() => expect([input.selectionStart, input.selectionEnd]).toEqual([0, input.value.length]))
  expect(host.textContent).not.toContain('已复制')
  expect(dialog.textContent).not.toContain('已复制')
})

it('批量评价即使只剩一人在班也不显示家长链接', async () => {
  for (const ids of [['a', 'b'], ['a', 'missing']]) {
    await render(ids)
    expect(document.body.textContent).toContain('批量评价')
    expect(button('复制家长链接')).toBeUndefined()
  }
})

it('他人刚刚停用时，评价弹窗按服务端拒绝结果收起复制入口', async () => {
  await render(['a'])
  disabled = true
  await click('复制家长链接')
  expect(navigator.clipboard.writeText).not.toHaveBeenCalled()
  expect(document.body.textContent).toContain('家长访问已停用')
  expect(button('复制家长链接')).toBeUndefined()
})

it('编辑学生需确认停用，评价页不能重新启用，回到编辑页可显式恢复', async () => {
  await render('edit')
  await click('停用家长访问')
  expect(request.mock.calls.some(([url]) => url === path)).toBe(false)
  await click('确认停用')
  await render(['a'])
  expect(document.body.textContent).toContain('家长访问已停用')
  expect(button('复制家长链接')).toBeUndefined()
  expect(button('重新启用家长访问')).toBeUndefined()
  await render('edit')
  await click('重新启用家长访问')
  expect(button('复制家长链接')?.disabled).toBe(false)
  expect(request.mock.calls.filter(([url]) => url === path).map(([, init]) => init?.method)).toEqual(['DELETE', 'PATCH'])
})
