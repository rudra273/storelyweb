import type { Question } from './contract'

export function GeminiNotice({ locale }: { locale: Question['locale'] }) {
  const hindi = locale === 'hi' || locale === 'hi-IN'
  return <p id="assist-disclosure" lang={hindi ? 'hi' : 'en'}>
    {hindi
      ? 'टेस्ट के दौरान Storely आपका लिखा संदेश Google Gemini को भेजता है। सिर्फ़ उदाहरण लिखें। निजी जानकारी, ग्राहक का नाम, फ़ोन नंबर या भुगतान का विवरण न लिखें।'
      : locale === 'hinglish'
        ? 'Testing ke liye Storely aapka message Google Gemini ko bhejta hai. Sirf examples likhein. Private details, customer names, phone numbers aur payment details mat likhein.'
        : 'During testing, Storely sends the text you submit to Google Gemini. Use examples only. Leave out private data, customer names, phone numbers and payment details.'}
  </p>
}
