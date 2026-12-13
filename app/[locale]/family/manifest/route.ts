import type { MetadataRoute } from 'next'

export async function GET(_request: Request, { params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  if (locale !== 'zh' && locale !== 'en') return new Response(null, { status: 404 })
  const path = `/${locale}/family`
  const manifest: MetadataRoute.Manifest = {
    name: locale === 'zh' ? '萌芽 · 我的宠物' : 'PetBloom · My pet',
    short_name: locale === 'zh' ? '萌芽' : 'PetBloom',
    lang: locale, start_url: path, scope: path, display: 'standalone',
    background_color: '#ffffff', theme_color: '#ffffff',
    icons: [192, 512].map(size => ({
      src: `/family/icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png'
    }))
  }
  return Response.json(manifest, { headers: { 'Content-Type': 'application/manifest+json' } })
}
