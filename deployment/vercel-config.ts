/**
 * Same-origin API routing keeps the existing secure refresh cookies working. Only `/v1`
 * goes to the API: the health checks are for the host's own monitor, not the public web.
 */
export function vercelConfig(apiOrigin: string | undefined, voiceOrigin?: string) {
  if (!apiOrigin) throw new Error('Set STORELY_API_ORIGIN to your backend HTTPS origin in Vercel.')
  const url = new URL(apiOrigin)
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('STORELY_API_ORIGIN must be an HTTPS origin without credentials, a path, or a query.')
  }
  const origin = url.origin
  if (voiceOrigin && voiceOrigin !== 'wss://' + url.host) throw new Error('Voice must use the approved API host over WSS.')
  const voice = voiceOrigin ? ' ' + voiceOrigin : ''
  const permissions = 'accelerometer=(), autoplay=(), browsing-topics=(), camera=(), display-capture=(), encrypted-media=(), fullscreen=(), geolocation=(), gyroscope=(), hid=(), magnetometer=(), microphone=(), midi=(), payment=(), publickey-credentials-get=(), screen-wake-lock=(), serial=(), usb=(), xr-spatial-tracking=()'
  return {
    framework: 'vite' as const,
    buildCommand: 'npm run build',
    outputDirectory: 'dist',
    rewrites: [
      { source: '/v1/:path*', destination: `${origin}/v1/:path*` },
      { source: '/((?!assets/|v1(?:/|$)).*)', destination: '/index.html' },
    ],
    headers: [
      {
        source: '/(.*)',
        headers: [
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Permissions-Policy', value: permissions },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
          { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
          { key: 'Content-Security-Policy', value: "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'" + voice + "; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; frame-src 'none'; upgrade-insecure-requests" },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/billing/new',
        headers: [{ key: 'Permissions-Policy', value: permissions.replace('microphone=()', 'microphone=(self)') }],
      },
      {
        source: '/assets/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
    ],
  }
}
