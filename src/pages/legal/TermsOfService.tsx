import { Link } from 'react-router'
import { AppearanceControl } from '../../theme/AppearanceControl'

const SECTIONS: { title: string; body: string }[] = [
  {
    title: 'Your account',
    body: 'Use your own account (Google sign-in or your verified email) and only access businesses you are authorized to manage. Keep your devices secure and log out before handing them to someone else.',
  },
  {
    title: 'Free and Premium',
    body: 'Free allows one active mobile login per account. Each Free shop can sync 100 items and 500 bills, including deleted records. Web access is read-only. Premium adds multiple mobile logins, staff access, web editing, and higher cloud limits (up to 5 owned businesses). When Premium ends, Free limits apply again.',
  },
  {
    title: 'Offline use and backups',
    body: 'Owners can bill offline on Android after initial setup. Staff and admins need internet access. Changing phones does not transfer unsynced records. Back up your own records before clearing data, uninstalling, or changing phones. Keep backups private — manual ZIP exports are unencrypted.',
  },
  {
    title: 'Business records',
    body: 'Only enter information you have permission to use and share. Check invoices, stock, tax settings, GSTR-1 exports, and reports before relying on them or sharing them with customers.',
  },
  {
    title: 'Storely AI',
    body: 'Storely AI is optional and has daily limits. It can make mistakes and is not tax, legal or financial advice. Check every item, quantity, price, total and answer before you save, bill or act on it. Only send voice, photos and files you have permission to share.',
  },
  {
    title: 'Your privacy',
    body: 'The Privacy Policy explains how Storely uses your data. Sharing account switching analytics on Android is optional. You can use Storely without agreeing to analytics.',
  },
  {
    title: 'Contact Storely',
    body: 'Storely is operated by ROSMOX. For questions about these terms or your account, email business@rosmox.com.',
  },
]

export function TermsOfServicePage() {
  return (
    <main className="auth">
      <article className="auth-card wide">
        <p className="brand auth-form-brand">
          <img className="brand-mark" src="/storely-icon.png" alt="" />
          <span>Storely</span>
        </p>
        <h1>Terms of Service</h1>
        <p className="muted">
          Updated December 24, 2026 · By continuing with Google or email sign-in, you agree to these terms for using Storely to manage your business.
        </p>
        {SECTIONS.map((section) => (
          <section key={section.title} style={{ marginTop: 'var(--space-5)' }}>
            <h2>{section.title}</h2>
            <p style={{ marginTop: 'var(--space-2)' }}>{section.body}</p>
          </section>
        ))}
        <p className="links" style={{ marginTop: 'var(--space-6)' }}>
          <Link to="/privacy">Privacy Policy</Link>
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
