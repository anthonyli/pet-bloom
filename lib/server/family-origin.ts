import { isIPv4 } from 'node:net'
import { networkInterfaces } from 'node:os'

const privateIPv4 = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/
const loopback = ['localhost', '127.0.0.1', '[::1]']
const localPeer = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

// Only call after the teacher has been authorized to share this student.
// Next dev's request.url may contain the listener address instead of the browser's Host.
export function familyShareOrigin(request: Request): string | undefined {
  if (process.env.NODE_ENV !== 'development' || process.env.APP_ORIGIN || process.env.VERCEL ||
      process.env.DESKTOP_TOKEN || process.env.NEXT_PUBLIC_DESKTOP === 'true' ||
      process.env.NEXT_PUBLIC_CLOUD_DEPLOYMENT === 'true' || request.method !== 'POST') return

  const { headers } = request
  const url = new URL(request.url)
  const host = headers.get('host')?.toLowerCase()
  const port = url.port ? `:${url.port}` : ''
  if (url.protocol !== 'http:' || !loopback.some(name => host === name + port) ||
      headers.get('origin') !== `http://${host}`) return
  if ((headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin' ||
      (headers.get('x-forwarded-proto') ?? 'http') !== 'http' || headers.has('forwarded') ||
      !localPeer.has(headers.get('x-forwarded-for') ?? '') ||
      (headers.has('x-real-ip') && !localPeer.has(headers.get('x-real-ip')!))) return

  try {
    // Limit auto-selection to a single private address on a macOS Ethernet/Wi-Fi
    // interface. Never guess between networks or select a VPN or container bridge.
    const addresses = Object.entries(networkInterfaces()).flatMap(([name, entries]) =>
      /^en\d+$/.test(name) ? (entries ?? []).filter(entry => entry.family === 'IPv4' &&
        !entry.internal && isIPv4(entry.address) && privateIPv4.test(entry.address)) : [])
    if (addresses.length === 1) return `http://${addresses[0].address}${port}`
  } catch {
    // Local network discovery must never prevent the teacher from copying a link.
    return
  }
}
