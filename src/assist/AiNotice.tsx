import { Modal } from '../components/ui/Modal'
import { billingLanguage } from '../lib/billCopy'

const en = {
  title: 'Before you use Storely AI',
  providers: 'Storely AI uses models from Google and OpenAI. Either company may process what you send, whichever plan you have.',
  analyst: 'Storely Analyst sends your question, recent messages of the same chat, and only the shop results needed to answer. These can include customer and supplier names, phone numbers, sales and balances.',
  biller: 'Storely Biller sends sound from the microphone while it is on, and the names and quantities of the items you added by voice. It never sends the prices or totals on your bill.',
  control: 'Storely AI never saves a bill. Leave out passwords and payment details.',
  agree: 'Agree and continue',
  later: 'Not now',
}
const hi: typeof en = {
  title: 'Storely AI इस्तेमाल करने से पहले',
  providers: 'Storely AI, Google और OpenAI के मॉडल इस्तेमाल करता है। आपका प्लान कोई भी हो, आपकी भेजी जानकारी इनमें से कोई भी कंपनी प्रोसेस कर सकती है।',
  analyst: 'Storely Analyst आपका सवाल, उसी चैट के हाल के संदेश और जवाब के लिए ज़रूरी दुकान की जानकारी ही भेजता है। इसमें ग्राहकों और सप्लायर के नाम, फ़ोन नंबर, बिक्री और बाकी रकम हो सकती है।',
  biller: 'Storely Biller माइक चालू रहने तक आवाज़ भेजता है, और आवाज़ से जोड़े गए आइटम के नाम और मात्रा। यह आपके बिल की कीमतें या कुल रकम कभी नहीं भेजता।',
  control: 'Storely AI कभी बिल सेव नहीं करता। पासवर्ड और भुगतान की जानकारी न दें।',
  agree: 'सहमत हूँ, आगे बढ़ें',
  later: 'अभी नहीं',
}

/** Names both providers for everyone: the backup can send any question to either. */
export function AiNotice({ onAgree, onClose }: { onAgree: () => void; onClose: () => void }) {
  const copy = billingLanguage === 'hi' ? hi : en
  return <Modal title={copy.title} onClose={onClose}>
    <div lang={billingLanguage}>
      <p>{copy.providers}</p>
      <p>{copy.analyst}</p>
      <p>{copy.biller}</p>
      <p>{copy.control}</p>
      <div className="actions">
        <button type="button" className="primary" onClick={onAgree}>{copy.agree}</button>
        <button type="button" className="secondary" onClick={onClose}>{copy.later}</button>
      </div>
    </div>
  </Modal>
}
