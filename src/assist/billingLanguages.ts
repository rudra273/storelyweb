// The languages this person bills in besides English, kept in this browser. English is always
// understood, so it is never counted or saved.
export const LANGUAGES = {
  hi: ['हिन्दी', 'Hindi'],
  or: ['ଓଡ଼ିଆ', 'Odia'],
  bn: ['বাংলা', 'Bengali'],
  mr: ['मराठी', 'Marathi'],
  gu: ['ગુજરાતી', 'Gujarati'],
  pa: ['ਪੰਜਾਬੀ', 'Punjabi'],
  ta: ['தமிழ்', 'Tamil'],
  te: ['తెలుగు', 'Telugu'],
  kn: ['ಕನ್ನಡ', 'Kannada'],
  ml: ['മലയാളം', 'Malayalam'],
  as: ['অসমীয়া', 'Assamese'],
  ur: ['اردو', 'Urdu'],
} as const
export type Language = keyof typeof LANGUAGES
export const LANGUAGE_CODES = Object.keys(LANGUAGES) as Language[]
export const MOST_LANGUAGES = 2

const keyOf = (userId: string) => 'storely.ai-languages.' + userId
// Used when browser storage is blocked.
const chosen = new Map<string, Language[]>()

/** Main language first. Null until this person has chosen; empty means English only. */
export function savedLanguages(userId: string): Language[] | null {
  let raw: string | null = null
  try { raw = localStorage.getItem(keyOf(userId)) } catch { /* blocked */ }
  if (raw === null) return chosen.get(userId) ?? null
  return LANGUAGE_CODES.filter(code => raw.split(',').includes(code))
    .sort((a, b) => raw.indexOf(a) - raw.indexOf(b)).slice(0, MOST_LANGUAGES)
}

export function saveLanguages(userId: string, languages: Language[]): void {
  chosen.set(userId, languages)
  try { localStorage.setItem(keyOf(userId), languages.join(',')) } catch { /* kept in memory */ }
}

export const languagesLabel = (languages: Language[]) => [...languages.map(code => LANGUAGES[code][0]), 'English'].join(', ')
