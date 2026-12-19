import { describe, expect, it, vi } from 'vitest'
import { vercelConfig } from './vercel-config.ts'

describe('hosted frontend routing', () => {
  it('exports the named Vercel configuration using the build environment', async () => {
    vi.stubEnv('STORELY_API_ORIGIN', 'https://storelyapi.rosmox.com')
    try {
      const entry = await import('../vercel.ts')
      expect(entry.config.rewrites[0]?.destination)
        .toBe('https://storelyapi.rosmox.com/v1/:path*')
      expect(entry.config.framework).toBe('vite')
      expect(entry.config.outputDirectory).toBe('dist')
    } finally {
      vi.unstubAllEnvs()
      vi.resetModules()
    }
  })

  it('routes auth and business requests before the SPA fallback', () => {
    const config = vercelConfig('https://storely-api.onrender.com/')
    expect(config.rewrites[0]).toEqual({
      source: '/v1/:path*', destination: 'https://storely-api.onrender.com/v1/:path*',
    })
    expect(config.headers[0]?.headers).toContainEqual({ key: 'Cache-Control', value: 'no-store' })
  })

  it('forwards only /v1 to the API, never the health checks', () => {
    const config = vercelConfig('https://api.example.com')
    const proxied = config.rewrites.filter((r) => r.destination.startsWith('https://'))
    expect(proxied.map((r) => r.source)).toEqual(['/v1/:path*'])
    expect(JSON.stringify(config.rewrites)).not.toContain('health')
  })

  it('sends strict security headers on every page', () => {
    const headers = Object.fromEntries(vercelConfig('https://api.example.com').headers[0]!.headers.map((h) => [h.key, h.value]))
    expect(headers['Strict-Transport-Security']).toMatch(/max-age=\d{8}; includeSubDomains/)
    expect(headers['X-Content-Type-Options']).toBe('nosniff')
    expect(headers['Referrer-Policy']).toBe('no-referrer')
    expect(headers['X-Frame-Options']).toBe('DENY')
    expect(headers['Permissions-Policy']).toContain('camera=()')
    const csp = headers['Content-Security-Policy']!
    for (const rule of ["default-src 'none'", "script-src 'self'", "connect-src 'self'", "frame-ancestors 'none'", "base-uri 'none'", "object-src 'none'"]) {
      expect(csp).toContain(rule)
    }
  })

  it('accepts a Cloud Run backend without frontend source changes', () => {
    expect(vercelConfig('https://storely-abc.run.app').rewrites[0]?.destination)
      .toBe('https://storely-abc.run.app/v1/:path*')
  })

  it.each([undefined, 'http://api.example.com', 'https://user:pass@api.example.com', 'https://api.example.com/v1', 'https://api.example.com/?key=secret'])('rejects an unsafe backend origin: %s', (origin) => {
    expect(() => vercelConfig(origin)).toThrow()
  })
})

it('scopes microphone permission to the checkout document and allows only the approved WSS host', () => {
  const origin = 'https://api.example.com'
  const config = vercelConfig(origin, 'wss://api.example.com')
  const base = config.headers[0]!.headers
  expect(base.find(h => h.key === 'Permissions-Policy')?.value).toContain('microphone=()')
  const checkout = config.headers.find(h => h.source === '/billing/new')!.headers[0]!.value
  expect(checkout).toContain('microphone=(self)')
  expect(checkout).toContain('camera=()')
  expect(base.find(h => h.key === 'Content-Security-Policy')?.value).toContain("connect-src 'self' wss://api.example.com;")
  expect(() => vercelConfig(origin, 'wss://other.example.com')).toThrow()
  expect(() => vercelConfig(origin, 'ws://api.example.com')).toThrow()
})
