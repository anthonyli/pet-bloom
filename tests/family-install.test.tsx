// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { HomeScreenGuide } from '@/components/family-install'
import type { Locale } from '@/lib/types'

const host = document.createElement('div')
let root: Root
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function render(locale: Locale, userAgent: string) {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
  await act(async () => root.render(<HomeScreenGuide locale={locale} />))
}
function platform(name: string) {
  return [...host.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find(button =>
    (button.getAttribute('aria-label') || button.textContent)?.includes(name))!
}

it('iPhone 默认只显示 Safari 步骤，可切换到安卓快捷方式指引', async () => {
  await render('zh', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile Safari/604.1')
  expect(platform('iPhone').getAttribute('aria-pressed')).toBe('true')
  for (const text of ['Safari', '共享', '添加到主屏幕']) expect(host.textContent).toContain(text)
  expect(host.textContent).toMatch(/添加到主屏幕.*添加/s)
  expect(host.textContent).not.toContain('Chrome')
  await act(async () => platform('安卓').click())
  expect(platform('安卓').getAttribute('aria-pressed')).toBe('true')
  expect(platform('iPhone').getAttribute('aria-pressed')).toBe('false')
  for (const text of ['Chrome', '快捷方式', '安装']) expect(host.textContent).toContain(text)
  expect(host.textContent).not.toContain('Safari')
})

it('英文版在安卓设备默认显示 Chrome 步骤，也能切换到 iPhone', async () => {
  await render('en', 'Mozilla/5.0 (Linux; Android 14) Chrome/126.0 Mobile Safari/537.36')
  expect(platform('Android').getAttribute('aria-pressed')).toBe('true')
  expect(host.textContent).toContain('Chrome')
  expect(host.textContent).not.toContain('Safari')
  await act(async () => platform('iPhone').click())
  expect(platform('Android').getAttribute('aria-pressed')).toBe('false')
  expect(host.textContent).toContain('Safari')
  expect(host.textContent).not.toContain('Chrome')
})
