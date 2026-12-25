import { Link } from 'react-router'
import { AppearanceControl } from '../../theme/AppearanceControl'

const CANONICAL_URL = 'https://rosmox.com/products/storely/privacy-policy'

const SECTIONS: { title: string; body: string[] }[] = [
  {
    title: 'Optional Account Switching Analytics',
    body: [
      'Continuing with Google does not turn on analytics. If you separately agree, Storely sends a random identifier for this app installation and the app version to our server after login. We use them to count logins and identify which consenting Storely accounts use the same installation, including on shared phones.',
      'You can decline and still use Storely. To change your choice for this account, open Privacy policy under More. Turning it off stops future reports on this installation. It does not delete existing reports.',
      'We store a protected form of the identifier (a keyed hash), your Storely account ID, app version, platform, login count, and first and last report times. Authorized ROSMOX operators can see these links. This does not give another account access to your shop. We remove each link when you delete your account or after 180 days without a report for that account on this installation. Logging out does not delete it.',
    ],
  },
  {
    title: '1. Introduction',
    body: [
      'Storely (operated by ROSMOX) helps store owners manage inventory, purchases, expenses, suppliers, customers, billing, reports, and store settings on Android and the Storely web app. This Privacy Policy explains how Storely handles information you enter and technical data needed to run the service.',
    ],
  },
  {
    title: '2. Data Stored Locally',
    body: [
      'On Android, Storely keeps a separate local database for each account. Switching accounts or signing out closes the database and keeps its records on this phone. Owners can use their own business offline after initial setup. Staff and admins need an internet connection. Storely caches shared business data on the phone, and unsynced work may remain stored after access ends. Android automatic cloud backup and device-to-device transfer are disabled. Local data may include:',
      '• Store details: shop profile, address, city, state, pincode, GST settings, GSTIN, PAN, TDS/TCS settings, extra details, bank details, UPI ID, bill settings, invoice numbering settings, logo, and digital signature images selected by you.',
      '• Product and stock details: product name, product code, barcode, prices, MRP, purchase price, quantity, stock-tracking and reorder settings, unit, category, supplier, godowns, HSN/SAC details, GST/cess tax settings, and party-specific prices.',
      '• Purchase, supplier payment, and stock movement history: purchase receipts, supplier invoices, payment terms, purchase returns, batch/expiry details, stock adjustments, quantities, and unit costs.',
      '• Supplier and customer details you choose to enter: names, phone numbers, email addresses, GSTIN, GST legal and trade names, PAN, billing and shipping addresses, credit limits and periods, opening balances, custom fields, and notes.',
      '• Billing and expense information: bills, credit notes, held bills/drafts, bill items, bill numbers, totals, discounts, GST and cess snapshots, payment status, payment methods, payment references, notes, customer details entered for the bill, and business expenses.',
      "• Activity history (audit log): edits, deletions, payments, and stock adjustments along with the acting user's email address.",
      '• App files and hints: your account email stored locally to show a masked login hint (such as a•••@gmail.com) on the login screen after sign-out, a temporary Premium request draft ID stored in app preferences until submission completes, reminder preferences, a local error log (storely_log.txt, up to 300 lines), imported CSV or Excel files, and exported or shared files.',
      'On the Storely web app, access tokens stay in memory only, refresh sessions use a secure HttpOnly cookie, and local drafts are cleared when you deliberately sign out.',
    ],
  },
  {
    title: '3. Storely Cloud & Account Data',
    body: [
      '• Sign-in and account info: On Android, Storely uses Google Sign-In (verified with a one-time nonce). On the web app, you can sign in with Google or a one-time email code (legacy password accounts, if any, remain supported by the API). We store your email address, full name, Google account identifier (subject ID), verification status, and (for operator accounts only) two-factor authentication settings.',
      '• Synced business records: Signed-in users synchronize eligible records with Storely Cloud, including shop profiles (with PAN and extra details), bill settings (with logo, digital signature, UPI ID, and bank details), app settings, categories, units, godowns, products, party-specific prices, customers, suppliers (with addresses and PAN), invoice series, bills, bill items, bill payments, stock movements, purchase documents and supplier payments/returns, expenses, held bills/drafts, audit log entries (with actor email), and synced user preferences. Free sync is limited to 100 products and 500 bills per shop, including deleted records. Unsynced records can be lost if the device is cleared or lost.',
      '• Technical and session data (non-optional): Even if you decline optional account switching analytics, Storely automatically collects technical data required to operate, secure, and synchronize accounts: a randomly generated billing device ID (x-storely-device) registered per shop to assign conflict-free bill numbers, IP address, User-Agent (app name and version/build), device label, session timestamps, rate-limit counters (including hashed phone numbers for Premium request limits), and security event logs.',
      '• Usage counts (non-optional): For each day you use Storely, we record your account, the shop, whether it was the Android app or the website, and the app version. We also count Storely AI uses for each shop, and server errors and emails without naming anyone. We use these counts to keep the service working and to improve it. They do not include your products, bills, customers or what you type. The app also asks our server for update messages and notices.',
      '• Premium requests: A Premium request sends your shop ID, shop name, contact name, phone number, request kind, and consent confirmation so our team can contact you. It does not upload products, customers, or bills. A temporary draft ID is kept in local app preferences until submission finishes so retries do not create duplicates. Request status is retrieved using your signed-in account.',
      '• Premium payments and support notes: If you pay for Premium, an authorized ROSMOX operator may record the amount, date, payment method, period, any payment reference and the reason. Operators may also write short support notes about an account or shop.',
      '• Authorized shop members can access cloud records according to their assigned roles (owner, admin, or staff). You are responsible for having permission to store and synchronize the business and contact information you enter.',
    ],
  },
  {
    title: '4. Storely AI',
    body: [
      '• Storely AI is optional. Nothing is sent to it until you agree to the AI notice and use it. It has three helpers: Storely Analyst answers questions about your shop, Storely Biller adds items to a bill by voice, and Storely Stocker reads purchase bills, item lists and files. Some helpers may not be available on every device or in every version.',
      '• Storely AI uses models from Google (Gemini) and OpenAI. Either company may process what you send, whichever plan you have. They handle it under their own terms and may keep it for a limited time, for example to detect abuse.',
      '• Storely Analyst: we send your question, recent messages of the same chat with the shop results used in them, and only the new shop results needed to answer. These can include customer and supplier names, phone numbers, sales and balances.',
      '• Storely Biller: we send sound from the microphone while it is on, and the names and quantities of the items you added by voice. Customer names and prices you say aloud are part of that sound. We do not send the prices or totals on your bill.',
      "• Storely Stocker: we send the photos you choose or take, or the first 15 rows of the file. They can show a supplier's name, GSTIN, items, rates and amounts. Location details are removed from photos first. We do not send the items, customers and prices saved in your shop.",
      "• The mic in Storely Analyst, in the Android app only, uses your phone's speech service, which may process the sound online under its own policy. You see the text before you send it.",
      '• Our server passes this content on and does not store your questions, answers, sound, photos or file rows. We keep usage records, such as your account, the shop, the time and the number of uses, to apply daily limits and prevent misuse. Chats are kept only on your device. On the website, a chat is gone when you reload or close the page or sign out.',
      "• If you report an answer from Storely Analyst, the question, the answer, your reason and note, the shop name and the app version are emailed to the Storely team. We use them to check and improve the answers. We do not keep reports in your shop's data.",
      '• Older versions of the app or website may use an earlier bill helper. It also saves the items it suggests, and any customer name with them, on our server until you delete your account.',
      '• AI can make mistakes. It never saves a bill, purchase or item by itself. Check every item, quantity, price and total before you save.',
      '• Do not send passwords, card numbers or other information you do not have permission to share.',
    ],
  },
  {
    title: '5. Permissions Used (Android)',
    body: [
      '• Camera: Used to scan barcodes and QR codes, and to take photos of bills or item lists for Storely Stocker. Barcode images are processed on your device and are not saved or uploaded. Photos for Storely Stocker are sent only when you choose to read them, as described under Storely AI.',
      '• Microphone: Used only while you use Storely Biller or the mic in Storely Analyst. Storely does not listen at any other time.',
      '• Internet & Network State: Used to check connectivity and synchronize data with the Storely API over HTTPS.',
      '• Storage/Files/Photos: Used only when you choose files, such as importing CSV/XLSX product files, choosing photos or files for Storely Stocker, selecting bill logo or digital signature images, backing up or restoring data, or saving/sharing exports and PDF bills.',
      '• Bluetooth / Nearby Devices: Used to connect to already-paired Bluetooth thermal receipt printers (BLUETOOTH and BLUETOOTH_ADMIN on Android 11 and older, BLUETOOTH_CONNECT, and BLUETOOTH_SCAN marked neverForLocation). Storely does not use Bluetooth for location tracking.',
      '• USB (OTG) Access: Used only when you attach and approve a wired USB thermal receipt printer.',
      '• Biometrics / Device Lock: Used only if you enable optional App Lock (USE_BIOMETRIC / USE_FINGERPRINT). Verification is performed locally by Android; Storely never receives or stores fingerprints, face data, PINs, or passcodes.',
      '• Notifications, Exact Alarms, Boot Completed & Vibrate: Used only for optional daily local reminders (sales, customer dues, and low stock) and to reschedule them after your phone restarts. When App Lock is off, dues reminder notifications show the customer count and total pending amount; when App Lock is on, the amount is hidden.',
    ],
  },
  {
    title: '6. Data Sharing, Service Providers & Exports',
    body: [
      'Storely does not sell your personal data and does not contain advertising SDKs.',
      "• Google: Google Sign-In, Credential Manager, Google Play Services, and on-device ML Kit Barcode Scanning on Android. Note that ML Kit bundles Google's diagnostics transport (com.google.android.datatransport / Clearcut), which may send technical diagnostic and usage metrics to Google, though Storely does not upload barcode images.",
      '• Google (Gemini) and OpenAI: AI models that process what you send to Storely AI, only if you use it. See Storely AI.',
      '• Render: API hosting at storelyapi.rosmox.com.',
      '• Neon: PostgreSQL cloud database hosting.',
      '• Vercel: Storely web app hosting.',
      '• Brevo: Transactional email delivery for sign-in/verification codes, security notices, deletion confirmations, and staff invitations.',
      "• Authorized ROSMOX operators: Operators can view account and shop details (names, owner and member email addresses, roles, sign-in method, signed-in devices, app version, sign-in and security history without IP addresses, days of use, last sync time, plan status and dates, and the number of items, bills, purchases and Storely AI uses), Premium requests (contact name, phone, shop name, requesting email, and consent timestamp), Premium payments, support notes, and opted-in account switching analytics links. They can also sign an account out of every device or block it, for example to stop misuse. A blocked account cannot sign in or sync until it is unblocked. Each change they make is recorded with a reason. Operators do not have console access to the contents of your shop's business tables (products, bills, customers, or expenses).",
      '• Shop members and staff invites: If you invite staff or admins by email, their email address and role are stored and sent via Brevo. Members access shop data according to the role and permissions assigned to them.',
      "• Exports and external sharing: If you share or export data — including PDF or PNG bills, system printing, WhatsApp (wa.me) bill summaries or dues reminders (which pass the customer's phone number, name, shop name, pending amount, bill count, oldest date, and your UPI ID to WhatsApp), GSTR-1 Excel exports (which include recipient GSTIN, legal name, invoice details, and place of supply), product/report CSV or Excel exports, manual ZIP backups, or problem report .txt files (app and OS version, optional note, record counts, sync status/errors, up to 20 conflict messages, and up to 150 recent error log lines, which may occasionally include text from a failed record) — that information is governed by the destination app or recipient's privacy policy.",
      '• Legal requirements: We may disclose information if required by law or to protect rights, safety, and security.',
    ],
  },
  {
    title: '7. Data Security',
    body: [
      'Secure your device and account credentials. API connections enforce HTTPS (TLS); Android disallows cleartext traffic and trusts only system certificate authorities in release builds. On Android, refresh tokens are stored in encrypted Keystore-backed storage and access tokens remain in memory only. Cloud access is controlled by authentication, shop membership, permissions, and PostgreSQL row-level security.',
      'Keep a separate backup of important records, especially any changes that have not synchronized successfully. Manual ZIP backups are unencrypted and contain data from your own businesses (excluding shared shops where you are staff or admin). Share them only with trusted destinations.',
    ],
  },
  {
    title: '8. Data Deletion, Retention & Your Rights',
    body: [
      "• Local Data: You can remove an account's local database from More > Account > Remove this account's data (after syncing or backing up), or delete all local data by uninstalling Storely or clearing app data in Android settings. Removing local account data clears that account's database, installation analytics choice, and restore snapshot; app-level logs or preferences (such as storely_log.txt, reminder preferences, Storely Analyst chats, or an in-progress draft ID) are cleared only when app data is cleared or the app is uninstalled.",
      '• Cloud Account Deletion: You can permanently delete your account inside the app (More > Cloud Sync / Account > Delete account) or on the /delete-account page of this web app. Deleting your account removes your user profile, sessions, refresh tokens, sign-in identities, Premium requests, installation analytics links, usage records, support notes about you, and cloud shops where you are the sole member.',
      "• Deletion limits: Account deletion is blocked while you own a shop that has other members (transfer or delete that shop first). Signing out, uninstalling, or clearing local data does not delete cloud records, and deleting your cloud account does not remove the local database or locally stored login-hint email on your phone until you remove that account's data, clear app data, or uninstall. In shared shops, historical audit log entries may retain your email address as the actor. Append-only security event logs retain past security records with your user ID removed (including IP address and User-Agent), and the account_deleted event retains the deleted account ID and IP address. Platform audit logs retain subscription, payment, blocking and review metadata, including the reason typed by the operator, with the account ID removed. Premium payment records are kept for our accounts with the account link removed.",
      '• Retention: Optional account switching analytics links expire after 180 days without a report (or upon account deletion). Usage counts are deleted after 400 days. Rate-limit counters expire after 2 days. Generated background report files expire after 24 hours and their records are deleted 7 days later. Other server logs, security events, audit records, and backups are kept for as long as needed for security, recovery, and legal compliance.',
      "• Your Rights: Depending on applicable law (including India's Digital Personal Data Protection Act), you may request access, correction, export, or deletion of your personal data. Account metadata export is available through your account (GET /v1/me/export, covering profile, shop memberships, two-factor flag, active sessions, and recent security events). For additional help or requests (including about Premium requests or installation links), email business@rosmox.com.",
      '• Shared Files: PDF bills, exported files, backups, WhatsApp messages, or problem reports sent through other apps remain wherever you saved or shared them. Delete those copies from the destination app or storage location if needed.',
    ],
  },
  {
    title: "9. Children's Privacy",
    body: [
      'Storely is a business tool and is not designed for anyone under 18. We do not knowingly collect personal information from children under 18.',
    ],
  },
  {
    title: '10. Policy Updates',
    body: [
      'This Privacy Policy may be updated in future releases. Any changes will be reflected in the latest app version, at https://rosmox.com/products/storely/privacy-policy, on the Storely web app, and in the Play Store listing.',
    ],
  },
  {
    title: '11. Contact',
    body: [
      'Storely is operated by ROSMOX. For any privacy-related questions, data access or deletion requests, or concerns, contact us at: business@rosmox.com.',
    ],
  },
]

export function PrivacyPolicyPage() {
  return (
    <main className="auth">
      <article className="auth-card wide">
        <p className="brand auth-form-brand">
          <img className="brand-mark" src="/storely-icon.png" alt="" />
          <span>Storely</span>
        </p>
        <h1>Storely Privacy Policy</h1>
        <p className="muted">
          Updated December 25, 2026 · Hosted canonical copy:{' '}
          <a href={CANONICAL_URL} rel="noreferrer">
            rosmox.com/products/storely/privacy-policy
          </a>
        </p>
        {SECTIONS.map((section) => (
          <section key={section.title} style={{ marginTop: 'var(--space-5)' }}>
            <h2>{section.title}</h2>
            {section.body.map((paragraph, i) => (
              <p key={i} style={{ marginTop: 'var(--space-2)' }}>
                {paragraph}
              </p>
            ))}
          </section>
        ))}
        <p className="links" style={{ marginTop: 'var(--space-6)' }}>
          <Link to="/terms">Terms of Service</Link>
          {' · '}
          <Link to="/delete-account">Delete account</Link>
          {' · '}
          <Link to="/login">Sign in</Link>
        </p>
        <AppearanceControl />
      </article>
    </main>
  )
}
