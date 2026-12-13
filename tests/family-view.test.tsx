// @vitest-environment happy-dom
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FamilyChild, FamilyRecord, FamilyView } from '@/lib/family'
import { useFamily } from '@/components/use-family'

const event = (id: string, points: number, undone = false): FamilyRecord => ({
  id, points, reason: { zh: '评语', en: 'Comment' }, createdAt: 10, undone
})
const bonus = event('bonus', 3), deduction = event('deduction', -2)
const elder = { key: 'elder-key', name: '小荷', className: '三年级二班' }
const younger = { key: 'younger-key', name: '小梅', className: '一年级一班' }
const success = () => Response.json({ success: true })
const unauthorized = () => Response.json({ error: 'unauthorized' }, { status: 401 })
const pet = (children: FamilyChild[], records: FamilyRecord[]) => Response.json({
  petId: 'panda', image: '/pets/panda/lv1.webp', level: 1, points: 8, sick: false, backgroundId: null, records, children
} satisfies FamilyView)
let root: Root, client: ReturnType<typeof useFamily>, records: FamilyRecord[]
let pending: Promise<Response> | null
const read = vi.fn(async () => pending ?? Response.json({
  petId: 'westie', image: '/pets/westie/lv1.webp', level: 1, points: 3, sick: false, backgroundId: null, records
} satisfies FamilyView))
function Harness() { client = useFamily(); return null }

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', read)
  vi.useFakeTimers()
  localStorage.clear()
  read.mockClear()
  records = []
  pending = null
  history.replaceState(null, '', '/zh/family')
  root = createRoot(document.createElement('div'))
})
afterEach(() => {
  act(() => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
async function render() { await act(async () => root.render(<Harness />)) }
async function advance(ms: number) { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }

describe('家长页读权限和积分动效', () => {
  it('首次只播最近一次，刷新不重复，旧记录可手动回放', async () => {
    records = [deduction, bonus]
    await render()
    expect(client.effect?.delta).toBe(-2)
    await advance(1900)
    expect(client.effect).toBeUndefined()
    act(() => root.unmount())
    root = createRoot(document.createElement('div'))
    await render()
    expect(client.effect).toBeUndefined()
    act(() => client.replay(bonus))
    expect(client.effect?.delta).toBe(3)
  })
  it('从零记录开始，按发生顺序播放新记录，插入回放不丢待播项，撤回即时停止', async () => {
    await render()
    records = [deduction, event('undone', 5, true), bonus]
    await act(() => client.refresh())
    expect(client.effect?.delta).toBe(3)
    act(() => client.replay(bonus))
    await advance(1900)
    expect(client.effect?.delta).toBe(-2)
    records = [{ ...deduction, undone: true }, ...records.slice(1)]
    await act(() => client.refresh())
    expect(client.effect).toBeUndefined()
  })
  it('网络慢时不会重叠轮询，教师撤销后清除画面、动效和本机标记', async () => {
    records = [bonus]
    await render()
    let release!: (response: Response) => void
    pending = new Promise<Response>(resolve => { release = resolve })
    await advance(24_100)
    expect(read).toHaveBeenCalledTimes(2)
    await act(async () => release(Response.json({ error: 'unauthorized' }, { status: 401 })))
    expect(client.view).toBeNull()
    expect(client.effect).toBeUndefined()
    expect(client.issue).toBe('expired')
    expect(localStorage.length).toBe(0)
    await advance(9000)
    expect(read).toHaveBeenCalledTimes(2)
  })
  it('点开链接时只提交一次，自动打开宠物并清掉地址栏中的凭证', async () => {
    const code = 'a'.repeat(32)
    history.replaceState(null, '', '/zh/family#code=' + code)
    await act(async () => root.render(<StrictMode><Harness /></StrictMode>))
    expect(location.hash).toBe('')
    expect(read).toHaveBeenCalledTimes(2)
    expect(read).toHaveBeenNthCalledWith(1, '/api/family', expect.objectContaining({ method: 'POST', body: JSON.stringify({ code }) }))
    expect(read).toHaveBeenNthCalledWith(2, '/api/family', expect.objectContaining({ method: 'GET' }))
    expect(client.view?.petId).toBe('westie')
    expect(localStorage.length).toBe(0)
  })
  it('已查看宠物时，粘贴错误或失效链接不丢失原来的授权', async () => {
    await render()
    await act(async () => { expect(await client.changeSession('https://example.org/zh/family')).toBe(false) })
    expect(client.issue).toBe('incomplete')
    expect(client.view?.petId).toBe('westie')
    expect(read).toHaveBeenCalledTimes(1)
    const code = 'a2'.repeat(16)
    await act(async () => { await client.changeSession('https://example.org/zh/family#code=' + code) })
    expect(read).toHaveBeenNthCalledWith(2, '/api/family', expect.objectContaining({ body: JSON.stringify({ code }) }))
    expect(client.view?.petId).toBe('westie')
    read.mockResolvedValueOnce(Response.json({ error: 'unauthorized' }, { status: 401 }))
    await act(async () => { expect(await client.changeSession(' ' + code.toUpperCase())).toBe(false) })
    expect(client.issue).toBe('invalid')
    expect(client.view?.petId).toBe('westie')
  })
  it('从失效链接进入时不会擅自展示本机旧宠物', async () => {
    history.replaceState(null, '', '/zh/family#code=' + 'b'.repeat(32))
    read.mockResolvedValueOnce(unauthorized())
    await render()
    expect(client.issue).toBe('invalid')
    expect(client.view).toBeNull()
    await advance(10_000)
    expect(read).toHaveBeenCalledTimes(1)
  })
  it('同一页打开失效的新网址时隐藏旧孩子，轮询不会再显示旧宠物', async () => {
    read.mockResolvedValueOnce(pet([elder, younger], [bonus])).mockResolvedValueOnce(unauthorized())
    await render()
    expect(client.effect?.id).toBe('bonus')
    await act(async () => {
      history.replaceState(null, '', '/zh/family#code=' + 'f'.repeat(32))
      window.dispatchEvent(new Event('hashchange'))
    })
    expect(location.hash).toBe('')
    expect(client.view).toBeNull()
    expect(client.children).toEqual([])
    expect(client.effect).toBeUndefined()
    expect(client.issue).toBe('invalid')
    await advance(8100)
    expect(read).toHaveBeenCalledTimes(2)
  })
  it('上一条链接尚在请求时点开新链接，最终只展示新链接的结果', async () => {
    let release!: (response: Response) => void
    history.replaceState(null, '', '/zh/family#code=' + 'a'.repeat(32))
    read.mockImplementationOnce(() => new Promise<Response>(resolve => { release = resolve }))
      .mockResolvedValueOnce(pet([elder, younger], [bonus])).mockResolvedValueOnce(unauthorized())
    await render()
    expect(client.busy).toBe(true)
    await act(async () => {
      history.replaceState(null, '', '/zh/family#code=' + 'b'.repeat(32))
      window.dispatchEvent(new Event('hashchange'))
    })
    await act(async () => release(success()))
    expect(read).toHaveBeenLastCalledWith('/api/family', expect.objectContaining({ method: 'POST', body: JSON.stringify({ code: 'b'.repeat(32) }) }))
    expect(client.issue).toBe('invalid')
    expect(client.view).toBeNull()
    expect(client.children).toEqual([])
  })
  it('来源校验失败不能误报为链接失效', async () => {
    history.replaceState(null, '', '/zh/family#code=' + 'a'.repeat(32))
    read.mockResolvedValueOnce(Response.json({ error: 'forbidden' }, { status: 403 }))
    await render()
    expect(client.issue).toBe('origin')
    expect(client.view).toBeNull()
    expect(read).toHaveBeenCalledTimes(1)
  })
  it('链接打开时网络中断，重试不必再找链接', async () => {
    const code = '1'.repeat(32)
    history.replaceState(null, '', '/zh/family#code=' + code)
    read.mockRejectedValueOnce(new TypeError('offline'))
    await render()
    expect(client.issue).toBe('offline')
    await act(async () => { await client.retry() })
    expect(read).toHaveBeenNthCalledWith(2, '/api/family', expect.objectContaining({ method: 'POST', body: JSON.stringify({ code }) }))
    expect(client.view?.petId).toBe('westie')
  })
  it('浏览器拒绝 Cookie 时继续用当前链接只读查看，轮询不重复创建会话', async () => {
    const code = '2'.repeat(32)
    history.replaceState(null, '', '/zh/family#code=' + code)
    read.mockResolvedValueOnce(Response.json({ success: true }))
      .mockResolvedValueOnce(Response.json({ error: 'unauthorized' }, { status: 401 }))
    await render()
    expect(client.view?.petId).toBe('westie')
    await advance(8100)
    for (const n of [3, 4]) {
      expect(read).toHaveBeenNthCalledWith(n, '/api/family/view', expect.objectContaining({ method: 'POST', body: JSON.stringify({ code }) }))
    }
    read.mockResolvedValueOnce(Response.json({ error: 'unauthorized' }, { status: 401 }))
    await advance(8100)
    expect(client.view).toBeNull()
    expect(client.issue).toBe('expired')
  })
})

describe('同一设备查看多个孩子', () => {
  it('添加和切换都等服务端确认，动效和回放只属于当前孩子，退出清空本机标记', async () => {
    records = [bonus]
    await render()
    expect(client.children).toEqual([])
    expect(client.effect?.id).toBe('bonus')
    const link = 'a'.repeat(32)
    read.mockResolvedValueOnce(success()).mockResolvedValueOnce(pet([younger, elder], [deduction]))
    await act(async () => { expect(await client.changeSession(link)).toBe(true) })
    expect(client.children).toEqual([younger, elder])
    expect(client.effect?.id).toBe('deduction')
    expect(localStorage.length).toBe(1)
    expect(localStorage.getItem('pet-bloom.family.last-evaluation')).toBe('deduction')
    act(() => client.replay(bonus))
    expect(client.effect?.id).toBe('deduction')
    read.mockResolvedValueOnce(success()).mockResolvedValueOnce(pet([elder, younger], [bonus]))
    await act(async () => { expect(await client.switchChild(elder.key)).toBe(true) })
    expect(read).toHaveBeenNthCalledWith(4, '/api/family', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ key: elder.key }) }))
    expect(read).toHaveBeenNthCalledWith(5, '/api/family', expect.objectContaining({ method: 'GET' }))
    expect(client.children[0]).toEqual(elder)
    expect(client.view?.records).toEqual([bonus])
    expect(client.effect).toBeUndefined()
    read.mockResolvedValueOnce(success())
    await act(async () => { expect(await client.changeSession()).toBe(true) })
    expect(read).toHaveBeenLastCalledWith('/api/family', expect.objectContaining({ method: 'DELETE' }))
    expect(client.children).toEqual([])
    expect(client.view).toBeNull()
    expect(localStorage.length).toBe(0)
  })
  it('当前孩子停用时只显示其余孩子的选择列表，明确切换后才能看到记录', async () => {
    read.mockResolvedValueOnce(pet([elder, younger], [bonus])).mockResolvedValueOnce(Response.json({ children: [younger] }))
    await render()
    await advance(8100)
    expect(client.children).toEqual([younger])
    expect(client.view).toBeNull()
    expect(client.effect).toBeUndefined()
    expect(localStorage.length).toBe(0)
    await act(async () => { expect(await client.switchChild(elder.key)).toBe(false) })
    expect(read).toHaveBeenCalledTimes(2)
    read.mockResolvedValueOnce(success())
    records = [deduction]
    await act(async () => { expect(await client.switchChild(younger.key)).toBe(true) })
    expect(client.view?.records).toEqual([deduction])
    expect(client.children).toEqual([])
  })
  it('切换请求被拒绝时刷新最新权限，不显示未授权孩子', async () => {
    read.mockResolvedValueOnce(pet([elder, younger], [bonus])).mockResolvedValueOnce(unauthorized())
    await render()
    records = [bonus]
    await act(async () => { expect(await client.switchChild(younger.key)).toBe(false) })
    expect(read).toHaveBeenCalledTimes(3)
    expect(client.children).toEqual([])
    expect(client.view?.records).toEqual([bonus])
    expect(client.busy).toBe(false)
  })
  it('切换后忽略旧轮询的迟到响应，切换前没有记录也只播新孩子最新一条', async () => {
    read.mockResolvedValueOnce(pet([elder, younger], []))
    await render()
    let release!: (response: Response) => void
    pending = new Promise<Response>(resolve => { release = resolve })
    await advance(8100)
    read.mockResolvedValueOnce(success()).mockResolvedValueOnce(pet([younger, elder], [deduction, bonus]))
    await act(async () => { expect(await client.switchChild(younger.key)).toBe(true) })
    expect(client.effect?.id).toBe('deduction')
    await act(async () => release(pet([elder, younger], [event('late', 10)])))
    expect(client.children[0]).toEqual(younger)
    expect(client.view?.records).toEqual([deduction, bonus])
    await advance(1900)
    expect(client.effect).toBeUndefined()
  })
  it('添加后读取失败时不会报告成功或清空已有孩子', async () => {
    read.mockResolvedValueOnce(pet([elder, younger], [bonus])).mockResolvedValueOnce(success()).mockRejectedValueOnce(new TypeError('offline'))
    await render()
    await act(async () => { expect(await client.changeSession('c'.repeat(32))).toBe(false) })
    expect(client.issue).toBe('offline')
    expect(client.children).toEqual([elder, younger])
    expect(client.view?.records).toEqual([bonus])
  })
})
