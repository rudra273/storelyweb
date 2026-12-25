// Which AI notice this person has agreed to in this browser. Only the version number is
// kept: no question, answer or voice item is ever stored here.
const keyOf = (userId: string) => 'storely.ai-notice.' + userId
// Used when browser storage is blocked: the notice then shows once per page load.
const agreed = new Map<string, number>()

export function noticeAgreed(userId: string, version: number): boolean {
  if (agreed.get(userId) === version) return true
  try { return localStorage.getItem(keyOf(userId)) === String(version) } catch { return false }
}

export function agreeNotice(userId: string, version: number): void {
  agreed.set(userId, version)
  try { localStorage.setItem(keyOf(userId), String(version)) } catch { /* kept in memory */ }
}
