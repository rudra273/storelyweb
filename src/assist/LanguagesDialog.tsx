import { useState } from 'react'
import { Modal } from '../components/ui/Modal'
import { billerCopy as copy } from './billerCopy'
import { LANGUAGE_CODES, LANGUAGES, MOST_LANGUAGES, type Language } from './billingLanguages'

/** Asked once before the first voice bill, and opened again to change the answer. */
export function LanguagesDialog({ initial, onSave, onClose }: { initial: Language[]; onSave: (languages: Language[]) => void; onClose: () => void }) {
  // In the order they were chosen: the first is the main language.
  const [chosen, setChosen] = useState(initial)
  return <Modal title={copy.languagesTitle} onClose={onClose}>
    <p>{copy.languagesHint}</p>
    <div className="biller-languages">{LANGUAGE_CODES.map(code => {
      const on = chosen.includes(code)
      return <label key={code}>
        <input type="checkbox" checked={on} disabled={!on && chosen.length >= MOST_LANGUAGES}
          onChange={() => setChosen(on ? chosen.filter(c => c !== code) : [...chosen, code])} />
        <span><span lang={code}>{LANGUAGES[code][0]}</span> <small className="muted">{LANGUAGES[code][1]}</small></span>
      </label>
    })}</div>
    <div className="actions">
      <button type="button" className="primary" onClick={() => onSave(chosen)}>{copy.languagesSave}</button>
      <button type="button" className="secondary" onClick={onClose}>{copy.languagesCancel}</button>
    </div>
  </Modal>
}
