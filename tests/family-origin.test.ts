import { networkInterfaces, type NetworkInterfaceInfoIPv4 } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { familyShareOrigin } from '../lib/server/family-origin'

vi.mock('node:os', () => ({ networkInterfaces: vi.fn() }))

const interfaces = vi.mocked(networkInterfaces)
function ipv4(address: string, internal = false): NetworkInterfaceInfoIPv4 {
  return { address, family: 'IPv4', internal, netmask: '255.255.255.0', cidr: null, mac: '00:00:00:00:00:00' }
}

function request(extra: Record<string, string> = {}, url = 'http://localhost:3100') {
  return new Request(`${url}/api/students/example/family`, {
    method: 'POST',
    headers: { host: 'localhost:3100', origin: 'http://localhost:3100', 'x-forwarded-for': '::1', ...extra }
  })
}

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'development')
  for (const key of ['APP_ORIGIN', 'VERCEL', 'DESKTOP_TOKEN', 'NEXT_PUBLIC_DESKTOP', 'NEXT_PUBLIC_CLOUD_DEPLOYMENT']) {
    vi.stubEnv(key, undefined)
  }
  interfaces.mockReturnValue({ en0: [ipv4('192.168.1.12')] })
})

afterEach(() => {
  interfaces.mockReset()
  vi.unstubAllEnvs()
})

describe('familyShareOrigin', () => {
  it('本机开发优先使用唯一局域网地址，保留实际端口，忽略虚拟网卡和代理主机名', () => {
    interfaces.mockReturnValue({
      en0: [ipv4('172.16.0.17')], lo0: [ipv4('127.0.0.1', true)],
      utun2: [ipv4('10.0.0.9')], docker0: [ipv4('172.17.0.1')], bridge0: [ipv4('192.168.9.1')]
    })
    for (const [host, peer] of [['localhost', '::1'], ['127.0.0.1', '127.0.0.1'], ['[::1]', '::ffff:127.0.0.1']]) {
      expect(familyShareOrigin(request({
        host: `${host}:3188`, origin: `http://${host}:3188`, 'sec-fetch-site': 'same-origin',
        'x-forwarded-for': peer, 'x-forwarded-host': 'elsewhere.invalid'
      }, 'http://0.0.0.0:3188'))).toBe('http://172.16.0.17:3188')
    }
    expect(familyShareOrigin(request())).toBe('http://172.16.0.17:3100')
  })

  it('非本机或不确定的来源不读取网络接口', () => {
    const cases: Record<string, string>[] = [
      { host: '192.168.1.12:3100', origin: 'http://192.168.1.12:3100', 'x-forwarded-host': 'localhost:3100' },
      { host: 'localhost.example:3100', origin: 'http://localhost.example:3100' },
      { host: 'localhost:3101', origin: 'http://localhost:3101' },
      { origin: 'http://127.0.0.1:3100' }, { origin: '' }, { host: '' },
      { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' },
      { 'x-forwarded-for': '192.168.1.20' }, { 'x-forwarded-for': '127.0.0.1, 10.0.0.1' },
      { 'x-forwarded-for': '' }, { 'x-forwarded-proto': 'https' },
      { 'x-real-ip': '10.0.0.1' }, { forwarded: 'for=192.168.1.20' }
    ]
    for (const headers of cases) expect(familyShareOrigin(request(headers))).toBeUndefined()
    expect(familyShareOrigin(request({}, 'https://localhost:3100'))).toBeUndefined()
    expect(interfaces).not.toHaveBeenCalled()
  })

  it('生产、云端、桌面及指定外部地址时不读取网络接口', () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(familyShareOrigin(request())).toBeUndefined()
    vi.stubEnv('NODE_ENV', 'development')
    for (const key of ['APP_ORIGIN', 'VERCEL', 'DESKTOP_TOKEN', 'NEXT_PUBLIC_DESKTOP', 'NEXT_PUBLIC_CLOUD_DEPLOYMENT']) {
      vi.stubEnv(key, key === 'APP_ORIGIN' ? 'http://localhost:3100' : 'true')
      expect(familyShareOrigin(request())).toBeUndefined()
      vi.stubEnv(key, undefined)
    }
    expect(interfaces).not.toHaveBeenCalled()
  })

  it('无可用地址、多个候选或读取失败时回退', () => {
    interfaces.mockReturnValue({ en0: [ipv4('169.254.1.1'), ipv4('172.32.0.1'), ipv4('10.0.0.1', true)] })
    expect(familyShareOrigin(request())).toBeUndefined()
    interfaces.mockReturnValue({ en0: [ipv4('10.0.0.1')], en5: [ipv4('192.168.12.5')] })
    expect(familyShareOrigin(request())).toBeUndefined()
    interfaces.mockImplementationOnce(() => { throw new Error('unavailable') })
    expect(familyShareOrigin(request())).toBeUndefined()
  })
})
