'use client'

import { useState } from 'react'
import { ChevronDown, EllipsisVertical, Share, SquarePlus } from 'lucide-react'
import { translator } from '@/lib/i18n'
import type { Locale } from '@/lib/types'
import { cn } from './ui'

// Opened on demand. Browser menus vary, so the device only sets the initial choice.
export function HomeScreenGuide({ locale }: { locale: Locale }) {
  const t = translator(locale)
  const [android, setAndroid] = useState(() => /Android/i.test(navigator.userAgent))
  const browser = android ? 'Chrome' : 'Safari'
  const steps = android ? [
    {
      title: t('点 Chrome 地址栏旁的', 'Next to the Chrome address bar, tap'),
      icon: EllipsisVertical, iconLabel: t('更多', 'More'),
      hint: t('用 Chrome 打开老师发来的链接，找地址栏右侧的三个竖点。', 'Open the teacher’s link in Chrome. Look for the three vertical dots beside the address bar.')
    },
    {
      title: t('选择「添加到主屏幕」', 'Choose “Add to Home screen”'),
      hint: t('有些版本叫「安装并创建快捷方式」。', 'Some versions call this “Install and create shortcut”.')
    },
    {
      title: t('确认添加', 'Confirm the shortcut'),
      hint: t('点「安装」，或选「创建快捷方式」后点「添加」。', 'Tap “Install”, or choose “Create shortcut” and tap “Add”.')
    }
  ] : [
    {
      title: t('在 Safari 中点', 'In Safari, tap'),
      icon: Share, iconLabel: t('共享', 'Share'),
      hint: t('没看到向上箭头？先点 Safari 工具栏的菜单。', 'If the arrow is hidden, open the Safari toolbar menu first.')
    },
    {
      title: t('向下滑，点', 'Scroll down and tap'),
      icon: SquarePlus, iconLabel: t('添加到主屏幕', 'Add to Home Screen'),
      hint: t('找不到时，点列表底部的「编辑操作」把它加回来。', 'If it’s missing, tap “Edit Actions” at the bottom of the list.')
    },
    {
      title: t('点「添加」', 'Tap “Add”'),
      hint: t('如果有「作为网页 App 打开」，请先开启。', 'If you see “Open as Web App”, turn it on first.')
    }
  ]
  return <>
    <div role="group" aria-label={t('选择手机类型', 'Choose your phone')} className="section-tabs">
      <button type="button" aria-pressed={!android} className={cn('tab min-h-11 flex-1', !android && 'tab-active')} onClick={() => setAndroid(false)}>iPhone</button>
      <button type="button" aria-pressed={android} className={cn('tab min-h-11 flex-1', android && 'tab-active')} onClick={() => setAndroid(true)}>{t('安卓', 'Android')}</button>
    </div>
    <ol className="my-5 space-y-5">
      {steps.map(({ title, icon: Icon, iconLabel, hint }, index) => <li className="flex gap-3" key={index}>
        <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-bold text-primary">{index + 1}</span>
        <div className="min-w-0">
          <p className="font-semibold leading-6">{title}{Icon && <> <span className="inline-flex items-center gap-1 align-bottom text-primary"><Icon aria-hidden="true" size={19} />{iconLabel}</span></>}</p>
          <p className="mt-1 text-sm leading-relaxed text-muted">{hint}</p>
        </div>
      </li>)}
    </ol>
    <div className="flex items-center gap-3 border-t border-line pt-4">
      <img src="/family/icon-192.png" width={44} height={44} alt="" />
      <p className="text-sm leading-relaxed">{t('以后点桌面上的「萌芽」，就能看宠物和积分。', 'Tap PetBloom on your Home Screen to see the pet and points.')}</p>
    </div>
    <details className="group mt-3 text-sm">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-primary [&::-webkit-details-marker]:hidden">
        {t('找不到菜单，或打开后没看到宠物？', 'Can’t find the menu or see your pet?')}
        <ChevronDown aria-hidden="true" className="shrink-0 group-open:rotate-180" size={16} />
      </summary>
      <p className="leading-relaxed text-muted">{t(`如果在其他应用里浏览，请复制老师发来的完整链接，用 ${browser} 打开后再添加。若点桌面图标后需要家长链接，请粘贴同一条完整链接。`, `If you’re in another app, open the teacher’s full link in ${browser} first. If the Home Screen icon opens a page asking for a family link, paste that same full link.`)}</p>
    </details>
  </>
}
