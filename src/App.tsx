import { Link, Navigate, Route, Routes, useLocation } from 'react-router'
import { DirtyProvider } from './lib/DirtyProvider'
import { ThemeProvider } from './theme/ThemeProvider'
import { ConfirmProvider } from './components/ui/Confirm'
import { ToastProvider } from './components/ui/Toast'
import { AuthProvider } from './auth/AuthProvider'
import { AppLayout } from './components/layout/AppLayout'
import { PublicOnly, RequireAuth, RequireCapability } from './components/guards'
import { BillsPage } from './billing/BillsPage'
import { NewBill } from './billing/NewBill'
import { BillDetailPage } from './billing/BillDetailPage'
import { InvoiceSettingsPage } from './billing/invoice/InvoiceSettingsPage'
import { ProductsPage } from './products/ProductsPage'
import { ItemSettingsPage } from './products/settings/ItemSettingsPage'
import { GodownsPage } from './products/settings/GodownsPage'
import { ExpensesPage } from './customers/ExpensesPage'
import { Overview } from './reports/Overview'
import { Analytics } from './reports/Analytics'
import { ExpiringPage, PurchasesPage, StockValuePage, TaxPage } from './reports/Registers'
import { ReportsLayout } from './reports/ReportsLayout'
import { SupplierDuesPage } from './reports/SupplierDues'
import { DayBookPage, ProfitLossPage, ReceivablesPage } from './reports/Statements'
import { Home } from './pages/dashboard/Home'
import { Login } from './pages/auth/Login'
import { GoogleReturn } from './pages/auth/GoogleReturn'
import { ShopActivity } from './pages/shop/ShopActivity'
import { StaffPage } from './pages/shop/StaffPage'
import { DeleteAccount } from './pages/account/DeleteAccount'
import { PrivacyPolicyPage } from './pages/legal/PrivacyPolicy'
import { TermsOfServicePage } from './pages/legal/TermsOfService'
import { Profile } from './pages/account/Profile'
import { Security } from './pages/account/Security'
import { ShopGate } from './shops/ShopGate'
import { ShopProvider } from './shops/ShopProvider'
import { NewBusinessPage } from './shops/Businesses'
import { PlatformLayout, PlatformGate } from './platform/PlatformLayout'
import { AssistPage } from './assist/AssistPage'
import { PlatformAi } from './platform/ai/AiPage'
import { PlatformOverview } from './platform/Overview'
import { PlatformShops } from './platform/Shops'
import { PlatformShop } from './platform/ShopPage'
import { PlatformUsers } from './platform/Users'
import { PlatformUser } from './platform/UserPage'
import { PlatformPremium } from './platform/Premium'
import { PlatformUsage } from './platform/Usage'
import { PlatformHealth } from './platform/Health'
import { PlatformAppControl } from './platform/AppControl'
import { PlatformAudit } from './platform/Audit'
import { RequirePaid, SubscriptionStatus } from './subscriptions/Status'
import { RequireWritable } from './subscriptions/FreePlan'
import { PremiumRequestPage } from './subscriptions/PremiumRequestPage'
import { AccountLayout } from './components/layout/AccountLayout'
import { PurchaseInvoicesPage } from './purchases/PurchaseInvoicesPage'
import { PurchaseDetailPage } from './purchases/PurchaseDetailPage'
import { PurchaseWorkspacePage } from './purchases/PurchaseWorkspace'
import { PartiesPage } from './parties/PartiesPage'
import { PartySettingsPage } from './parties/PartySettingsPage'
import { LegacyPartyRedirect, PartyDetailRoute } from './parties/routes'

function NotFound() {
  return (
    <main className="auth">
      <div className="auth-card">
        <h1>Page not found</h1>
        <p><Link to="/">Go to the start page</Link></p>
      </div>
    </main>
  )
}

/** An old address, with whatever followed the question mark. */
function MovedTo({ path }: { path: string }) {
  return <Navigate to={path + useLocation().search} replace />
}

/** Needs a router and a QueryClientProvider around it (see main.tsx and the tests). */
export default function App() {
  return (
    <ThemeProvider><AuthProvider><ToastProvider><ConfirmProvider><DirtyProvider>
      <Routes>
        <Route element={<PublicOnly />}>
          <Route path="/login" element={<Login />} />
          {/* Old password pages: the web signs in with Google or an emailed code now. */}
          {['/signup', '/verify', '/forgot', '/reset'].map((path) => <Route key={path} path={path} element={<Navigate to="/login" replace />} />)}
        </Route>
        <Route path="/auth/google" element={<GoogleReturn />} />
        <Route path="/delete-account" element={<DeleteAccount />} />
        <Route path="/privacy" element={<PrivacyPolicyPage />} />
        <Route path="/terms" element={<TermsOfServicePage />} />
        <Route element={<RequireAuth />}>
          <Route element={<AccountLayout />}><Route path="request-premium" element={<PremiumRequestPage />} /></Route>
          <Route path="account" element={<AccountLayout />}>
            <Route index element={<Profile />} />
            <Route path="security" element={<Security />} />
          </Route>
          <Route path="platform" element={<PlatformLayout />}>
            <Route path="account/security" element={<Security />} />
            <Route path="account" element={<Profile />} />
            <Route element={<PlatformGate />}>
              <Route index element={<PlatformOverview />} />
              <Route path="users" element={<PlatformUsers />} />
              <Route path="users/:id" element={<PlatformUser />} />
              <Route path="shops" element={<PlatformShops />} />
              <Route path="shops/:id" element={<PlatformShop />} />
              <Route path="premium" element={<PlatformPremium />} />
              <Route path="usage" element={<PlatformUsage />} />
              <Route path="ai" element={<PlatformAi />} />
              <Route path="health" element={<PlatformHealth />} />
              <Route path="app" element={<PlatformAppControl />} />
              <Route path="audit" element={<PlatformAudit />} />
              <Route path="requests" element={<MovedTo path="/platform/premium" />} />
              <Route path="history" element={<MovedTo path="/platform/audit" />} />
            </Route>
          </Route>
          <Route
            element={
              <ShopProvider>
                <ShopGate />
              </ShopProvider>
            }
          >
            <Route element={<AppLayout />}>
              <Route path="subscription" element={<SubscriptionStatus />} />
              <Route path="businesses/new" element={<NewBusinessPage />} />
              <Route element={<RequirePaid />}>
              <Route index element={<Home />} />
              <Route element={<RequireCapability needs="products.view" />}><Route path="assist" element={<AssistPage />} /></Route>
              <Route element={<RequireCapability needs="products.view" />}>
                <Route path="products" element={<ProductsPage />} />
                <Route path="products/:id" element={<ProductsPage />} />
                <Route path="products/settings" element={<ItemSettingsPage />} />
                <Route path="products/godowns" element={<GodownsPage />} />
              </Route>
              <Route element={<RequireCapability needs="purchases.manage" />}>
                <Route path="purchases" element={<PurchaseInvoicesPage />} />
                <Route element={<RequireWritable />}><Route path="purchases/new" element={<PurchaseWorkspacePage />} /></Route>
                <Route path="purchases/:id" element={<PurchaseDetailPage />} />
                <Route path="suppliers" element={<LegacyPartyRedirect type="supplier" />} />
                <Route path="suppliers/:id" element={<LegacyPartyRedirect type="supplier" />} />
              </Route>
              <Route element={<RequireCapability needs="customers.edit" />}><Route path="parties/settings" element={<PartySettingsPage />} /></Route>
              <Route element={<RequireCapability needs="reports.view" />}>
                <Route path="reports" element={<ReportsLayout />}>
                  <Route index element={<Overview />} />
                  <Route path="analytics" element={<Analytics />} />
                  <Route path="day-book" element={<DayBookPage />} />
                  <Route path="profit-loss" element={<ProfitLossPage />} />
                  <Route path="receivables" element={<ReceivablesPage />} />
                  <Route element={<RequireCapability needs="reports.suppliers" />}><Route path="supplier-dues" element={<SupplierDuesPage />} /></Route>
                  <Route path="expiring" element={<ExpiringPage />} />
                  <Route path="purchases" element={<PurchasesPage />} />
                  <Route path="tax" element={<TaxPage />} />
                  <Route path="stock" element={<StockValuePage />} />
                </Route>
              </Route>
              <Route element={<RequireCapability needs="billing.view" />}>
                <Route path="billing" element={<BillsPage />} />
                <Route element={<RequireCapability needs="billing.create" />}><Route element={<RequireWritable />}><Route path="billing/new" element={<NewBill />} /></Route></Route>
                <Route path="billing/:id" element={<BillDetailPage />} />
              </Route>
              <Route element={<RequireCapability needs="customers.view" />}>
                <Route path="parties" element={<PartiesPage />} />
                <Route path="parties/:type/:id" element={<PartyDetailRoute />} />
                <Route path="customers" element={<LegacyPartyRedirect type="customer" />} />
                <Route path="customers/:id" element={<LegacyPartyRedirect type="customer" />} />
              </Route>
              <Route element={<RequireCapability needs="expenses.view" />}>
                <Route path="expenses" element={<ExpensesPage />} />
              </Route>
              <Route element={<RequireCapability needs="team.manage" />}>
                <Route path="team" element={<StaffPage />} />
              </Route>
              <Route element={<RequireCapability needs="shop.events" />}>
                <Route path="activity" element={<ShopActivity />} />
              </Route>
              <Route element={<RequireCapability needs="shop.settings" />}>
                <Route path="settings" element={<InvoiceSettingsPage />} />
              </Route>
              </Route>
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </DirtyProvider></ConfirmProvider></ToastProvider></AuthProvider></ThemeProvider>
  )
}
