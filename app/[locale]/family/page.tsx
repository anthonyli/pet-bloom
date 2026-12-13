import type { Metadata, Viewport } from 'next'
import { notFound } from 'next/navigation'
import { FamilyPage } from '@/components/family-page'

type Props = { params: Promise<{ locale: string }> }

export const viewport: Viewport = { themeColor: '#ffffff', viewportFit: 'cover' }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params
  const title = locale === 'en' ? 'My pet · PetBloom' : '我的宠物 · 萌芽'
  return {
    title, referrer: 'no-referrer',
    description: locale === 'en' ? 'See your pet and recent points.' : '看看宠物和最近的积分变化。',
    manifest: `/${locale}/family/manifest`,
    icons: { apple: '/family/icon-192.png', icon: '/family/icon-192.png' },
    appleWebApp: { capable: true, title: locale === 'en' ? 'PetBloom' : '萌芽' }
  }
}

export default async function Page({ params }: Props) {
  const { locale } = await params
  if (locale !== 'zh' && locale !== 'en') notFound()
  return <FamilyPage locale={locale} />
}
