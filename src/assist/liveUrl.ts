/** The address never carries a ticket, an ID or a question: those go in the first message. */
export function liveUrl(base: string) {
  const target = new URL(import.meta.env.VITE_STORELY_VOICE_ORIGIN || ('wss://' + window.location.host))
  if (target.protocol !== 'wss:' || target.username || target.password || target.search || target.hash || target.pathname !== '/') {
    throw new Error('Invalid voice host')
  }
  return target.origin + base + '/live'
}
