import { BillAssist } from '../assist/BillAssist'
import { Biller, ChooseItem, UnclearItems, type BillNote } from '../assist/Biller'
import { matchParty, partyFits, partySearchWord } from '../assist/partyMatch'
import { SaidPartyCard, type SaidParty } from '../assist/SaidParty'
import { billerCopy } from '../assist/billerCopy'
import { clearOfferedBill, offeredBill, type BillHandoff } from '../assist/billHandoff'
import { asOption, BillerItems, isUnclear, itemName, itemUnit, quantityText, thousandths, type BillerHost, type BillerItem, type BillerSaved } from '../assist/billerItems'
import type { BillerLive } from '../assist/billerLive'
import { loadProduct } from '../assist/loadProduct'
import type { Match } from '../assist/v3'
import { resolveAdds } from '../assist/editor'
import type { Operation, Result } from '../assist/contract'
import type { ProductPage } from '../products/queries'
import { saleQuantity, SALE_QUANTITY_ERROR } from './checkout/quantity'
import { PageHeader } from '../components/ui/workspace'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type SubmitEvent } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { ApiError, api, request } from '../api/client'
import { useConfirm } from '../components/ui/confirmContext'
import { Alert, Field } from '../components/ui/ui'
import { describeError } from '../components/useAction'
import { useAuth } from '../auth/context'
import { InvoiceDraftError, openInvoiceDraft } from './checkout/invoiceDraftStore'
import { barcodeForCreation } from './checkout/barcode'
import { paymentMinorUnits, validPartialPayment } from './checkout/settlement'
import { formatMoney, formatQty, isAmount } from '../lib/money'
import { useDebounced } from '../lib/useDebounced'
import { billCopy as copy, billingLanguage } from '../lib/billCopy'
import { gstinProblem, phoneProblem } from '../lib/validate'
import { taxLabel } from '../lib/tax'
import { ProductForm } from '../products/components/ProductForm'
import { GST_RATES, saveProduct, useProductMutation, type Product, type ProductDetail } from '../products/queries'
import { useShop } from '../shops/context'
import { can } from '../permissions'
import { CustomItemEditor, type CustomLine, type QuickProduct } from './CustomItem'
import { addOrIncrement, MAX_LINES, outOfStock, stockProblem, stockText, type CartItem, type DiscountMode, type TaxMode } from './checkout/cart'
import { Completion } from './checkout/Completion'
import { CustomerPanel } from './checkout/CustomerPanel'
import { BLANK_CUSTOMER, fromCustomer, type BillType, type CustomerFields } from './checkout/customerFields'
import type { CustomerRow } from './checkout/CustomerPanel'
import { PAY_FULL_ID, PaymentPanel, type PaymentFields } from './checkout/PaymentPanel'
import { ScanBox } from './checkout/ScanBox'
import { READY, type Status } from './checkout/scanStatus'
import { MAX_COPIES, MIN_COPIES, PAGE_DESIGNS, THERMAL_DESIGNS } from './invoice/designs'
import { isThermal, PAPERS, readInvoiceOptions, savedInvoiceOptions, type InvoiceOptions } from './invoice/paper'
import { useItemPrices, useItemSettings, type CustomerDetail } from '../parties/queries'
import { createBill, useBillingMutation, useBillingQuery, type BillDetail, type BillInput, type CartInput, type InvoiceSettings, type Preview } from './queries'

type BillingControlSettings = InvoiceSettings & {
  default_tax_mode?: TaxMode
}

type ExtendedCartLine = CartInput['items'][number] & {
  discount_mode?: DiscountMode
  discount_value?: string
  tax_mode?: TaxMode | null
}

type ExtendedCartInput = Omit<CartInput, 'items'> & {
  items: ExtendedCartLine[]
  discount_mode?: DiscountMode
  discount_value?: string
  tax_mode?: TaxMode
  bill_date?: string | null
}

type ExtendedBillInput = Omit<BillInput, 'items'> & {
  items: ExtendedCartLine[]
  discount_mode?: DiscountMode
  discount_value?: string
  tax_mode?: TaxMode
  bill_date?: string | null
  notes?: string | null
}

interface DraftHandoffSummary {
  uuid: string
  source_device_label: string
  label: string
  item_count: number
  status?: string
  created_at: string
}

interface DraftHandoffListOut {
  items: DraftHandoffSummary[]
}

interface DraftHandoffOut extends DraftHandoffSummary {
  items: Record<string, unknown>[]
  metadata: Record<string, unknown>
  claimed_by_device?: string | null
  claimed_at?: string | null
}

const WEB_DEVICE_LABEL = 'Web browser'

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const asString = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : fallback)
const asNullableString = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : typeof v === 'number' ? String(v) : null)

function parseHandoffItems(rawItems: Record<string, unknown>[]): { catalog: CartItem[]; customLines: CustomLine[] } {
  const catalog: CartItem[] = []
  const customLines: CustomLine[] = []
  for (const raw of rawItems) {
    if (!isRecord(raw)) continue
    const discountMode: DiscountMode = raw.discount_mode === 'amount' ? 'amount' : 'percent'
    const discountValue = asString(raw.discount_value)
    const taxMode: TaxMode | null = raw.tax_mode === 'inclusive' || raw.tax_mode === 'exclusive' ? raw.tax_mode : null
    const rawProduct = isRecord(raw.product) ? raw.product : null
    const productUuid = asString(rawProduct?.uuid ?? raw.product_uuid).trim()
    if (raw.kind !== 'custom' && productUuid) {
      const product = (rawProduct
        ? {
            ...rawProduct,
            uuid: productUuid,
            name: asString(rawProduct.name ?? raw.name, 'Item'),
            selling_price: asString(rawProduct.selling_price ?? raw.selling_price ?? raw.unit_price, '0'),
            quantity: asString(rawProduct.quantity ?? raw.stock_quantity, '0'),
          }
        : {
            uuid: productUuid,
            name: asString(raw.name ?? raw.product_name, 'Item'),
            selling_price: asString(raw.selling_price ?? raw.selling_price_snapshot ?? raw.unit_price, '0'),
            quantity: asString(raw.stock_quantity, '0'),
            track_stock: (raw.item_type ?? raw.item_type_snapshot) !== 'service',
            barcode: asNullableString(raw.barcode),
            product_code: asNullableString(raw.product_code),
            hsn_code: asNullableString(raw.hsn_code ?? raw.hsn_code_snapshot),
            gst_percent: asString(raw.gst_percent ?? raw.gst_percent_snapshot, '0'),
            tax_type: asString(raw.tax_type ?? raw.tax_type_snapshot, 'taxable'),
            cess_percent: asString(raw.cess_percent ?? raw.cess_percent_snapshot, '0'),
            item_type: asString(raw.item_type ?? raw.item_type_snapshot, 'product'),
            unit_name: asNullableString(raw.unit_name ?? raw.unit),
            mrp_price: asNullableString(raw.mrp_price ?? raw.mrp),
          }) as unknown as Product
      catalog.push({
        product,
        quantity: asString(raw.quantity, '1') || '1',
        discount_mode: discountMode,
        discount_value: discountValue,
        tax_mode: taxMode,
      })
    } else {
      customLines.push({
        key: asString(raw.key) || crypto.randomUUID(),
        name: asString(raw.name ?? raw.product_name, 'Custom item'),
        unit_price: asString(raw.unit_price ?? raw.selling_price ?? raw.selling_price_snapshot, '0'),
        gst_percent: asString(raw.gst_percent ?? raw.gst_percent_snapshot, '0'),
        quantity: asString(raw.quantity, '1') || '1',
        cost: asString(raw.cost ?? raw.cost_snapshot),
        hsn_code: asString(raw.hsn_code ?? raw.hsn_code_snapshot),
        unit: asString(raw.unit ?? raw.unit_name),
        discount_mode: discountMode,
        discount_value: discountValue,
        tax_mode: taxMode,
      })
    }
  }
  return { catalog, customLines }
}

function parseHandoffCustomer(metadata: Record<string, unknown>): CustomerFields {
  const raw = isRecord(metadata.raw) ? metadata.raw : null
  const src = isRecord(metadata.customer) ? metadata.customer : (raw ?? metadata)
  return {
    customer_uuid: asString(src.customer_uuid),
    customer_name: asString(src.customer_name ?? src.name),
    customer_phone: asString(src.customer_phone ?? src.phone),
    customer_gstin: asString(src.customer_gstin ?? src.gstin),
    customer_gst_legal_name: asString(src.customer_gst_legal_name ?? src.legal),
    customer_gst_trade_name: asString(src.customer_gst_trade_name ?? src.trade),
    customer_address: asString(src.customer_address ?? src.address),
    place_of_supply_state_code: asString(src.place_of_supply_state_code ?? src.state),
  }
}

function localToday(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

const lineDiscountOk = (mode: DiscountMode | undefined, value: string | undefined): boolean => {
  if (value === undefined || value.trim() === '') return true
  if (!isAmount(value)) return false
  return (mode ?? 'percent') === 'percent' ? Number(value) <= 100 : true
}

const lineControlSummary = (mode: DiscountMode | undefined, value: string | undefined, taxMode: TaxMode | null | undefined): string => {
  const parts: string[] = []
  const trimmed = (value ?? '').trim()
  if (trimmed && isAmount(trimmed) && Number(trimmed) > 0) {
    parts.push(`${copy.discountShort} ${(mode ?? 'percent') === 'percent' ? `${formatQty(trimmed)}%` : formatMoney(trimmed)}`)
  }
  if (taxMode === 'inclusive') parts.push(copy.taxInclusiveShort)
  else if (taxMode === 'exclusive') parts.push(copy.taxExclusiveShort)
  return parts.join(' · ')
}

export function NewBill() {
  const { current } = useShop()
  const userId = useAuth().user?.id ?? ''
  return <CheckoutSession key={`${userId}/${current?.shop_id}`} />
}

function CheckoutSession() {
  const [round, setRound] = useState(0)
  const [lastSaved, setLastSaved] = useState<SavedBill>()
  return <BillForm key={round} lastSaved={lastSaved} another={saved => {
    setLastSaved(saved)
    setRound(value => value + 1)
  }} />
}

type BillAttempt = { body: BillInput; key: string; startNew?: boolean }
type SavedBill = { bill: BillDetail['bill']; printOptions: Partial<InvoiceOptions> }

/** What survives a reload. `attempt` is a bill whose save may or may not have reached the
 * server: its exact body and retry key are kept so a retry replays the same operation. */
interface BillDraft {
  items: CartItem[]
  custom: CustomLine[]
  customer: CustomerFields
  billType: BillType
  billDate?: string
  notes?: string
  printOptions?: Partial<InvoiceOptions>
  discount: string
  discountMode?: DiscountMode
  taxMode?: TaxMode | null
  paid: PaymentFields['paid']
  amount: string
  method: PaymentFields['method']
  reference: string
  cash?: string
  reviewedContext?: string | null
  allowUnassigned?: boolean
  consentContext?: string | null
  pendingCatalogProduct?: Product | null
  /** What was added by voice, and what still needs a choice. Read by BillerItems. */
  voice?: BillerSaved
  attempt: BillAttempt | null
}

/** Fail closed for malformed recovery data instead of dropping a possibly sent bill. */
function isBillDraft(value: unknown): value is BillDraft {
  const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
  const strings = (v: Record<string, unknown>, keys: string[]) => keys.every(key => typeof v[key] === 'string')
  const validLineControls = (v: Record<string, unknown>) =>
    (v.discount_mode === undefined || v.discount_mode === 'percent' || v.discount_mode === 'amount') &&
    (v.discount_value === undefined || typeof v.discount_value === 'string') &&
    (v.tax_mode === undefined || v.tax_mode === null || v.tax_mode === 'inclusive' || v.tax_mode === 'exclusive')
  if (!record(value) || !Array.isArray(value.items) || value.items.length > MAX_LINES || !Array.isArray(value.custom) || value.custom.length > MAX_LINES) return false
  if (!value.items.every(item => record(item) && typeof item.quantity === 'string' && validLineControls(item) && record(item.product) && strings(item.product, ['uuid', 'name', 'selling_price', 'quantity']))) return false
  if (!value.custom.every(item => record(item) && strings(item, ['key', 'name', 'unit_price', 'gst_percent', 'quantity', 'cost', 'hsn_code', 'unit']) && validLineControls(item))) return false
  if (!record(value.customer) || !strings(value.customer, Object.keys(BLANK_CUSTOMER).filter(key => key !== 'customer_uuid')) || (value.customer.customer_uuid !== undefined && typeof value.customer.customer_uuid !== 'string') || !strings(value, ['discount', 'amount', 'method', 'reference'])) return false
  if (value.discountMode !== undefined && value.discountMode !== 'percent' && value.discountMode !== 'amount') return false
  if (value.billDate !== undefined && typeof value.billDate !== 'string') return false
  if (value.notes !== undefined && typeof value.notes !== 'string') return false
  if (value.taxMode !== undefined && value.taxMode !== null && value.taxMode !== 'inclusive' && value.taxMode !== 'exclusive') return false
  if (!['b2c', 'b2b'].includes(String(value.billType)) || ![null, 'full', 'part', 'none'].includes(value.paid as null | string)) return false
  if (!['cash', 'upi', 'card', 'bank', 'online'].includes(String(value.method))) return false
  if ((value.cash !== undefined && typeof value.cash !== 'string') || (value.allowUnassigned !== undefined && typeof value.allowUnassigned !== 'boolean')) return false
  if (['reviewedContext', 'consentContext'].some(key => value[key] !== undefined && value[key] !== null && typeof value[key] !== 'string')) return false
  if (value.pendingCatalogProduct !== undefined && value.pendingCatalogProduct !== null && (!record(value.pendingCatalogProduct) || !strings(value.pendingCatalogProduct, ['uuid', 'name', 'selling_price', 'quantity']))) return false
  if (value.attempt === null) return true
  return record(value.attempt) && typeof value.attempt.key === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(value.attempt.key) &&
    (value.attempt.startNew === undefined || typeof value.attempt.startNew === 'boolean') &&
    record(value.attempt.body) && Array.isArray(value.attempt.body.items) && value.attempt.body.items.length > 0 && value.attempt.body.items.length <= MAX_LINES &&
    record(value.attempt.body.payment) && typeof value.attempt.body.payment.amount === 'string' && typeof value.attempt.body.payment.method === 'string'
}

function hasInvoiceDraft(draft: BillDraft): boolean {
  return !!(draft.items.length || draft.custom.length || Object.values(draft.customer).some(value => value !== '') || draft.billType !== 'b2c' || draft.billDate || draft.notes || Object.keys(readInvoiceOptions(draft.printOptions)).length || draft.discount !== '0' || draft.discountMode === 'amount' || draft.taxMode != null || draft.paid || draft.amount || draft.method !== 'cash' || draft.reference || draft.cash || draft.pendingCatalogProduct || draft.voice?.items.length || draft.attempt)
}

function BillForm({ another, lastSaved }: { another: (saved?: SavedBill) => void; lastSaved?: SavedBill }) {
  const { current } = useShop()
  const shop = current!.shop_id
  const userId = useAuth().user?.id ?? ''
  const [draftStore] = useState(() => openInvoiceDraft<BillDraft>(userId, shop, isBillDraft))
  const [restored, setRestored] = useState(draftStore.initial)
  const [storageError, setStorageError] = useState(draftStore.initialError?.message ?? '')
  const [draftConflict, setDraftConflict] = useState(!!draftStore.initialError)
  function persistenceFailure(error: unknown) {
    setStorageError(error instanceof Error ? error.message : 'The bill draft could not be saved.')
    if (error instanceof InvoiceDraftError && error.kind !== 'storage') setDraftConflict(true)
  }
  const saved = restored?.data
  const canCustom = can(current, 'billing.custom')
  const canCreateProduct = can(current, 'products.edit')
  const canSaveParty = can(current, 'customers.edit')
  const canBackdate = can(current, 'billing.edit')
  const today = localToday()
  const checkoutOwner = useRef({ userId, shop, allowed: canCreateProduct, blocked: false, uncertain: false, conflict: false })
  const [custom, setCustom] = useState<CustomLine[]>(saved?.custom ?? [])
  const [customEditor, setCustomEditor] = useState<{ name?: string; amountOnly?: boolean; oneOff?: boolean } | null>(null)
  const [creating, setCreating] = useState<string | null>(null)
  const [pendingCatalogProduct, setPendingCatalogProduct] = useState<Product | null>(saved?.pendingCatalogProduct ?? null)
  const [unknown, setUnknown] = useState<string | null>(null)
  const [scanStatus, setScanStatus] = useState<Status>(READY)
  const [items, setItems] = useState<CartItem[]>(saved?.items ?? [])
  // Scans can arrive faster than a render, so the latest cart is also kept here.
  const itemsNow = useRef(items)
  const commit = (next: CartItem[]) => { itemsNow.current = next; setItems(next) }
  const [customer, setCustomer] = useState<CustomerFields>({ ...BLANK_CUSTOMER, ...saved?.customer })
  const customerNow = useRef(customer)
  const [customerOpen, setCustomerOpen] = useState(false)
  const [billType, setBillType] = useState<BillType>(saved?.billType ?? 'b2c')
  const [billDate, setBillDate] = useState(saved?.billDate ?? '')
  const [notes, setNotes] = useState(saved?.notes ?? '')
  const [printOptions, setPrintOptions] = useState(() => readInvoiceOptions(saved?.printOptions))
  const [discount, setDiscount] = useState(saved?.discount ?? '0')
  const [discountMode, setDiscountMode] = useState<DiscountMode>(saved?.discountMode ?? 'percent')
  const [taxMode, setTaxMode] = useState<TaxMode | null>(saved?.taxMode ?? null)
  const [openLineKeys, setOpenLineKeys] = useState<Record<string, boolean>>({})
  const [cartExpanded, setCartExpanded] = useState(false)
  const shopSettings = useBillingQuery<BillingControlSettings>('invoice-settings', 'invoice-settings').data
  const effectivePrintOptions = { ...savedInvoiceOptions(shopSettings), ...printOptions }
  const thermalPaper = isThermal(effectivePrintOptions.paper)
  const gstEnabled = shopSettings?.gst_registered !== false
  const configuredGst = String(Number(shopSettings?.default_gst_percent ?? '0'))
  const defaultGst = gstEnabled && GST_RATES.includes(configuredGst) ? configuredGst : '0'
  const shopDefaultTaxMode: TaxMode = shopSettings?.default_tax_mode === 'exclusive' ? 'exclusive' : 'inclusive'
  const effectiveTaxMode: TaxMode = taxMode ?? shopDefaultTaxMode
  // No default: the cashier says how the customer paid, so an unpaid bill is never an accident.
  const [payment, setPayment] = useState<PaymentFields>({ paid: saved?.paid ?? null, amount: saved?.amount ?? '', method: saved?.method ?? 'cash', reference: saved?.reference ?? '', cash: saved?.cash ?? '' })
  const [paidError, setPaidError] = useState('')
  const [allowUnassigned, setAllowUnassigned] = useState(saved?.allowUnassigned ?? false)
  const [consentContext, setConsentContext] = useState<string | null>(saved?.consentContext ?? null)
  const [reviewedContext, setReviewedContext] = useState<string | null>(saved?.reviewedContext ?? null)
  const currentConsentContext = JSON.stringify([customer, billType, payment, reviewedContext])
  const [attempt, setAttempt] = useState<BillAttempt | null>(saved?.attempt ?? null)
  const [done, setDone] = useState<BillDetail | null>(null)
  const sending = useRef(false)
  const [preparing, setPreparing] = useState(false)
  const [handoffError, setHandoffError] = useState('')
  const [handoffNotice, setHandoffNotice] = useState('')
  const queryClient = useQueryClient()
  const handoffsQuery = useQuery({
    queryKey: ['draft-handoffs', shop, userId],
    queryFn: ({ signal }) => api.get<DraftHandoffListOut>(`/v1/shops/${shop}/draft-handoffs`, { signal }),
    enabled: !!shop && !!userId,
    staleTime: 0,
    retry: false,
  })
  const handoffs = handoffsQuery.data?.items ?? []
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  // Storely Biller: what voice added, and the open microphone.
  const [biller] = useState(() => new BillerItems(saved?.voice))
  const voice = useSyncExternalStore(biller.subscribe, biller.snapshot)
  const unclear = voice.items.filter(isUnclear)
  const billerLive = useRef<BillerLive | null>(null)
  const [billerNotes, setBillerNotes] = useState<BillNote[]>([])
  const [choosing, setChoosing] = useState<BillerItem | null>(null)
  const [reminder, setReminder] = useState<'' | 'mic' | 'unclear'>('')
  const [analystBill, setAnalystBill] = useState(() => offeredBill(queryClient, userId, shop))
  const [addingBill, setAddingBill] = useState<'' | 'now' | 'asked'>('')
  const adding = useRef(false)
  const [saidParty, setSaidParty] = useState<SaidParty | null>(null)
  // The spoken name already decided on: its party is on the bill, or was taken back.
  const settledParty = useRef('')
  // Counts changes of the bill's customer, and spoken names, so a late answer is dropped.
  const partyTurn = useRef(0)
  const spokenTurn = useRef(0)
  const [creatingParty, setCreatingParty] = useState(false)
  const newPartyKey = useRef<{ name: string; key: string } | null>(null)
  const forgetParty = () => { partyTurn.current++; settledParty.current = ''; setSaidParty(null) }
  // Lines voice took off the bill, so Undo brings back the same price and discount.
  const removedLines = useRef(new Map<string, CartItem>())
  const voiceDraft = (value: BillerSaved) => value.next > 1 || value.items.length ? { voice: value } : {}
  const draft: BillDraft = { items, custom, customer, billType, billDate, notes, printOptions, discount, discountMode, taxMode, paid: payment.paid, amount: payment.amount, method: payment.method, reference: payment.reference, cash: payment.cash, reviewedContext, allowUnassigned, consentContext, pendingCatalogProduct, ...voiceDraft(voice), attempt }
  const draftText = JSON.stringify(draft)
  const draftNow = useRef(draft)
  useLayoutEffect(() => { draftNow.current = draft; customerNow.current = customer })
  // Every manual change invalidates an in-flight Assist proposal, including edits
  // outside the item list. Only the opaque revision leaves this browser.
  const revision = useRef(0)
  const previousDraft = useRef(draftText)
  useLayoutEffect(() => {
    if (previousDraft.current !== draftText) revision.current++
    previousDraft.current = draftText
  }, [draftText])
  const version = () => String(revision.current)
  async function applyAssist(base: string, operations: Operation[], pages: ProductPage[]): Promise<Result[]> {
    const current = () => mounted.current && base === version() && itemsNow.current === items
    if (!current() || sending.current || checkoutOwner.current.blocked || storageError) {
      return operations.map(op => ({ op_id: op.op_id, status: 'stale' }))
    }
    const { next, results } = resolveAdds(items, custom.length, operations, pages)
    if (next === items) return results
    sending.current = true
    setPreparing(true)
    try {
      const draft = { ...JSON.parse(draftText) as BillDraft, items: next }
      await draftStore.save(draft, { isActive: current })
      if (!current()) throw new Error('The bill changed during this edit.')
      previousDraft.current = JSON.stringify(draft)
      revision.current++
      commit(next)
      setCartExpanded(true)
      const short = next.filter(i => !items.includes(i) && outOfStock(i.product))
      if (short.length) setScanStatus(note(short.map(i => billerCopy.outOfStock(i.product.name)).join(' '), 'warn'))
      return results
    } catch (err) {
      persistenceFailure(err)
      throw err
    } finally {
      sending.current = false
      if (mounted.current) setPreparing(false)
    }
  }
  useEffect(() => {
    if (done || !userId || creating || preparing) return
    const draft = JSON.parse(draftText) as BillDraft
    const empty = !hasInvoiceDraft(draft)
    // Storage is coordinated across tabs; the callback only reports an external failure.
    void (empty ? draftStore.clear({ isActive: () => mounted.current }) : draftStore.save(draft, { isActive: () => mounted.current })).catch(persistenceFailure)
  }, [draftText, userId, shop, done, draftStore, creating, preparing])
  function resetCartState() {
    commit([]); biller.clear(); forgetParty(); setBillerNotes([]); setReminder(''); setCustom([]); setCustomer(BLANK_CUSTOMER); setBillType('b2c'); setBillDate(''); setNotes(''); setDiscount('0')
    setDiscountMode('percent'); setTaxMode(null); setOpenLineKeys({})
    setCartExpanded(false)
    setPrintOptions({})
    setPayment({ paid: null, amount: '', method: 'cash', reference: '', cash: '' }); setPaidError('')
    setAllowUnassigned(false); setConsentContext(null); setReviewedContext(null)
    setStorageError('')
    setRestored(null); setPendingCatalogProduct(null)
  }
  const confirm = useConfirm()
  /** Starts over with an empty bill, after asking. The new form also ends voice billing. */
  async function discard() {
    if (!await confirm({ title: copy.clearBillTitle, body: copy.clearBillBody, action: copy.clearBill, other: copy.keepBill })) return
    if (!mounted.current || sending.current || checkoutOwner.current.blocked) return
    // Nothing spoken may be written while the draft is being removed.
    sending.current = true; setPreparing(true)
    try {
      await draftStore.clear({ isActive: () => mounted.current })
      // An empty bill takes a waiting Analyst draft by itself. It can be opened again from the chat.
      clearOfferedBill(queryClient, userId, shop)
      if (mounted.current) another()
    } catch (error) { persistenceFailure(error) }
    finally { sending.current = false; if (mounted.current) setPreparing(false) }
  }
  const mutation = useBillingMutation(createBill)
  const productMutation = useProductMutation(saveProduct)

  // Customer details are checked as they are typed: a half-typed GSTIN must not reach
  // the price check (it would refuse the whole cart) or the saved bill.
  const [checkCustomer, setCheckCustomer] = useState(false)
  const gstin = customer.customer_gstin.trim()
  const customerErrors = {
    phone: phoneProblem(customer.customer_phone),
    gstin: billType === 'b2b' && !gstin ? "A business bill needs the customer's GSTIN." : gstinProblem(gstin),
  }
  const shownErrors = {
    phone: checkCustomer || customer.customer_phone.replace(/\D/g, '').length >= 10 ? customerErrors.phone : null,
    gstin: checkCustomer || gstin.length >= 15 ? customerErrors.gstin : null,
  }
  const lines: ExtendedCartLine[] = [
    ...items.map(i => ({
      product_uuid: i.product.uuid,
      quantity: saleQuantity(i.quantity) ?? i.quantity,
      discount_mode: i.discount_mode ?? 'percent',
      discount_value: (i.discount_value ?? '').trim() || '0',
      tax_mode: i.tax_mode ?? null,
    })),
    ...custom.map(c => ({
      name: c.name,
      quantity: saleQuantity(c.quantity) ?? c.quantity,
      unit_price: c.unit_price,
      gst_percent: c.gst_percent,
      cost: c.cost || null,
      hsn_code: c.hsn_code || null,
      unit: c.unit || null,
      discount_mode: c.discount_mode ?? 'percent',
      discount_value: (c.discount_value ?? '').trim() || '0',
      tax_mode: c.tax_mode ?? null,
    })),
  ]
  const discountPercentField = discountMode === 'percent' ? discount : '0'
  const explicitBillDate = canBackdate && billDate.trim() ? billDate.trim() : undefined
  const billDateOk = !explicitBillDate || (explicitBillDate >= '2000-01-01' && explicitBillDate <= today)
  const itemSettings = useItemSettings()
  const partyPrices = !!itemSettings.data?.party_wise_price
  const ownPrices = useItemPrices(customer.customer_uuid, partyPrices).data
  const ownPriced = ownPrices ? items.filter(i => ownPrices.some(p => p.product_uuid === i.product.uuid)).length : 0
  const cart: ExtendedCartInput = {
    ...customer,
    customer_phone: customerErrors.phone ? null : customer.customer_phone,
    customer_uuid: customer.customer_uuid || null,
    customer_gstin: gstinProblem(gstin) ? null : gstin || null,
    place_of_supply_state_code: customer.place_of_supply_state_code || null,
    bill_type: billType,
    discount_percent: discountPercentField,
    discount_mode: discountMode,
    discount_value: discount,
    tax_mode: effectiveTaxMode,
    ...(explicitBillDate ? { bill_date: explicitBillDate } : {}),
    items: lines,
  }
  const lineCount = items.length + custom.length
  // Only what changes the price asks the server again; typing a name or phone does not.
  const pricedText = JSON.stringify({
    bill_type: billType,
    discount_percent: discountPercentField,
    discount_mode: discountMode,
    discount_value: discount,
    tax_mode: effectiveTaxMode,
    ...(explicitBillDate ? { bill_date: explicitBillDate } : {}),
    customer_gstin: cart.customer_gstin,
    place_of_supply_state_code: cart.place_of_supply_state_code,
    // A customer's own item prices: picking or changing the customer prices the cart again.
    customer_uuid: cart.customer_uuid,
    // Without a picked customer the server matches the phone, so it matters only for party-wise prices.
    ...(partyPrices && !cart.customer_uuid ? { customer_phone: cart.customer_phone } : {}),
    items: lines,
  })
  const settledText = useDebounced(pricedText, 300)
  const priceCurrent = settledText === pricedText
  // A business bill cannot be priced until its GSTIN is complete; say so instead of showing a refusal.
  const needsGstin = billType === 'b2b' && !!customerErrors.gstin
  const quantitiesOk = [...items, ...custom].every(i => saleQuantity(i.quantity) !== null)
  const lineDiscountsOk = [...items, ...custom].every(i => lineDiscountOk(i.discount_mode, i.discount_value))
  const discountOk = discountMode === 'percent' ? isAmount(discount) && Number(discount) <= 100 : isAmount(discount)
  const customPricesOk = custom.every(line => isAmount(line.unit_price))
  const priceable = lineCount > 0 && quantitiesOk && lineDiscountsOk && customPricesOk && discountOk && billDateOk && !needsGstin
  // The server prices catalogue lines first, then the other lines in the order added.
  const preview = useQuery({
    queryKey: ['bill-preview', shop, settledText],
    queryFn: ({ signal }) => request<Preview>('POST', `/v1/shops/${shop}/bills/preview`, { body: JSON.parse(settledText) as ExtendedCartInput, signal }),
    enabled: priceable && priceCurrent && !attempt, retry: false, placeholderData: keepPreviousData,
  })
  const previewError = priceable && priceCurrent ? preview.error : null
  const pricing = priceable && !attempt && !previewError && (!priceCurrent || preview.isFetching)
  const totals = priceable ? preview.data : undefined
  const locked = !!attempt || mutation.isPending || preparing || draftConflict || !!creating
  useLayoutEffect(() => {
    checkoutOwner.current = { userId, shop, allowed: canCreateProduct, blocked: locked, uncertain: !!attempt, conflict: draftConflict }
  }, [userId, shop, canCreateProduct, locked, attempt, draftConflict])
  const observedReview = useRef(saved?.reviewedContext ?? null)
  const reviewCurrent = !!totals && reviewedContext === (totals.reviewed_context ?? null)
  const consentCurrent = allowUnassigned && consentContext === currentConsentContext && reviewCurrent
  useEffect(() => {
    if (attempt || !totals || !priceCurrent || preview.isFetching || preview.error) return
    const context = totals.reviewed_context ?? null
    if ((observedReview.current !== null && observedReview.current !== context) || (saved?.paid && !saved.reviewedContext && observedReview.current === null)) {
      setPayment(value => ({ ...value, paid: null }))
      setAllowUnassigned(false)
      setPaidError('Review the updated bill amounts and choose how the customer paid again. Your entered payment details are kept.')
    }
    if (observedReview.current === null && !saved?.reviewedContext) setReviewedContext(context)
    observedReview.current = context
  }, [totals, priceCurrent, preview.isFetching, preview.error, attempt, saved])
  // A cart the server refused (for example part of a whole-unit item): retrying cannot help.
  const cartProblem = previewError instanceof ApiError && previewError.status === 422
  const customPreview = totals?.lines?.filter(l => l.product_uuid === null) ?? []

  const note = (text: string, kind: Status['kind'] = 'ok'): Status => ({ kind, text })
  function addedNote(product: Product, { quantity, added }: { quantity: string; added: boolean }): Status {
    if (added && outOfStock(product)) return note(billerCopy.outOfStock(product.name), 'warn')
    const warning = stockProblem(product, quantity)
    if (warning) return note(`${product.name} × ${formatQty(quantity)}. ${warning}`, 'warn')
    return note(added ? copy.addedItem(product.name) : `${product.name} × ${formatQty(quantity)}`)
  }
  function addProduct(product: Product): Status {
    const owner = checkoutOwner.current
    if (!mounted.current || owner.userId !== userId || owner.shop !== shop || owner.uncertain || owner.conflict || owner.blocked) return note('This bill is no longer available for adding products.', 'error')
    setUnknown(null)
    const current = itemsNow.current
    const existing = current.some(i => i.product.uuid === product.uuid)
    if (!existing && current.length + custom.length >= MAX_LINES) return note(`A bill can have ${MAX_LINES} lines. Create this bill first.`, 'error')
    const next = addOrIncrement(current, product)
    if (saleQuantity(next.quantity) === null) return note(`${product.name}: ${SALE_QUANTITY_ERROR}`, 'error')
    commit(next.items)
    return addedNote(product, next)
  }
  // A quantity set by hand locks the line's voice items against voice.
  const setQuantity = (index: number, quantity: string) => {
    commit(items.map((row, n) => n === index ? { ...row, quantity } : row))
    biller.lineEdited(items[index]!.product.uuid)
  }
  const removeItem = (index: number) => {
    commit(items.filter((_, n) => n !== index))
    biller.lineEdited(items[index]!.product.uuid)
  }
  const billerNote = (text: string, undo?: string) => setBillerNotes(list => [...list, { id: crypto.randomUUID(), text, ...(undo ? { undo } : {}) }].slice(-3))
  function putCustomer(next: CustomerFields, said: SaidParty | null = null) {
    customerNow.current = next
    setCustomer(next)
    if (next.customer_gstin) setBillType('b2b')
    else if (!next.customer_name) setBillType('b2c')
    setAllowUnassigned(false)
    partyTurn.current++
    setSaidParty(said)
  }
  /** Fills the customer in when exactly one saved party fits the name. Otherwise lists the
   *  parties to choose from, or offers to make a new one. A customer already on the bill is
   *  never replaced. The items are added either way. */
  async function spokenCustomer(spoken: string) {
    const name = spoken.trim().replace(/\s+/g, ' ')
    const named = () => customerNow.current.customer_name.trim() || customerNow.current.customer_phone.trim()
    if (!name || (named() && (partyFits(name, customerNow.current.customer_name) || name === settledParty.current))) return
    const turn = ++spokenTurn.current
    const party = partyTurn.current
    try {
      const word = partySearchWord(name)
      const found = word ? await api.get<{ items: CustomerRow[] }>(`/v1/shops/${shop}/customers/accounts?${new URLSearchParams({ q: word.slice(0, 60), workspace_search: 'true', limit: '200' })}`) : { items: [] }
      if (!mounted.current || turn !== spokenTurn.current || party !== partyTurn.current || checkoutOwner.current.blocked) return
      const match = matchParty(name, found.items)
      const { only } = match
      // Never without asking: a second customer, a name taken back with Undo, or prices of their
      // own that would change what is already on the bill.
      if (!only || named() || name === settledParty.current || (partyPrices && itemsNow.current.length)) {
        if (only && customerNow.current.customer_uuid === only.uuid) return
        setSaidParty({ name, options: only ? [only] : match.options, canCreate: !match.exact })
        return
      }
      settledParty.current = name
      putCustomer(fromCustomer(only), { name, options: [only], canCreate: false, added: only })
    } catch { if (mounted.current && turn === spokenTurn.current) billerNote(billerCopy.partyFailed) }
  }
  /** Saves a new party and puts it on the bill. Staff may not save one, so for them the name
   *  goes on this bill only. */
  async function createParty(name: string) {
    if (creatingParty) return
    const turn = partyTurn.current
    if (!canSaveParty) { settledParty.current = name; putCustomer({ ...BLANK_CUSTOMER, customer_name: name }); return }
    setCreatingParty(true)
    try {
      if (newPartyKey.current?.name !== name) newPartyKey.current = { name, key: crypto.randomUUID() }
      const made = await request<CustomerDetail>('POST', `/v1/shops/${shop}/customers`, { body: { name }, idempotencyKey: newPartyKey.current.key })
      newPartyKey.current = null
      void queryClient.invalidateQueries({ queryKey: ['customers', shop] })
      // The bill was finished, or someone else was picked, meanwhile.
      if (!mounted.current || turn !== partyTurn.current || checkoutOwner.current.blocked) return
      settledParty.current = name
      putCustomer(fromCustomer(made.customer))
    } catch { if (mounted.current) billerNote(billerCopy.partyCreateFailed) }
    finally { if (mounted.current) setCreatingParty(false) }
  }
  const billerHost: BillerHost = {
    product: uuid => loadProduct(shop, uuid),
    blocked: () => !mounted.current || sending.current || checkoutOwner.current.blocked,
    change(uuid, delta, product) {
      const now = itemsNow.current
      const at = now.findIndex(i => i.product.uuid === uuid)
      if (at < 0 && delta <= 0) return true
      const line = at >= 0 ? now[at] : product ? { product, quantity: '0' } : removedLines.current.get(uuid)
      if (!line || (at < 0 && (line.product.selling_price == null || now.length + custom.length >= MAX_LINES))) return false
      const before = at < 0 ? '0' : saleQuantity(line.quantity)
      if (before === null) return false
      const amount = thousandths(before) + delta
      if (amount <= 0) {
        removedLines.current.set(uuid, line)
        commit(now.filter(i => i !== line))
        return true
      }
      const quantity = saleQuantity(quantityText(amount))
      if (!quantity) return false
      commit(at < 0 ? [...now, { ...line, quantity }] : now.map(i => i === line ? { ...i, quantity } : i))
      if (delta > 0 && product && outOfStock(product)) billerNote(billerCopy.outOfStock(product.name))
      return true
    },
    lineQuantity(uuid) {
      const line = itemsNow.current.find(i => i.product.uuid === uuid)
      if (!line) return null
      const quantity = saleQuantity(line.quantity)
      return quantity === null ? undefined : thousandths(quantity)
    },
    async save() {
      const { voice: _, ...rest } = draftNow.current
      const next: BillDraft = { ...rest, items: itemsNow.current, ...voiceDraft(biller.snapshot()) }
      const options = { isActive: () => mounted.current }
      try { await (hasInvoiceDraft(next) ? draftStore.save(next, options) : draftStore.clear(options)) }
      catch (error) { if (mounted.current) persistenceFailure(error); throw error }
    },
    customer: name => void spokenCustomer(name),
    added() { billerLive.current?.chime(); setCartExpanded(true) },
    corrected(callId, before, after) {
      billerNote(after ? billerCopy.changed(itemName(after), [quantityText(after.thousandths), itemUnit(after)].filter(Boolean).join(' ')) : billerCopy.removed(itemName(before)), callId)
    },
    refused: why => billerNote(why === 'locked' ? billerCopy.locked : why === 'unknown' ? billerCopy.unknown : why === 'tooMuch' ? billerCopy.tooMuch : billerCopy.notChanged),
  }
  const hostNow = useRef(billerHost)
  useLayoutEffect(() => { hostNow.current = billerHost; biller.attach(billerHost) })
  // Spoken items wait while the bill is busy, then go on in the same order.
  useEffect(() => { if (!locked) biller.resume() }, [biller, locked])

  async function undoSpoken(note: BillNote) {
    setBillerNotes(list => list.filter(n => n !== note))
    // A failed save has already been shown.
    try { if (!await biller.undo(note.undo!) && mounted.current) billerNote(billerCopy.undoFailed) } catch { /* shown */ }
  }
  /** Puts the items of an Analyst draft on this bill. They are ordinary lines: the live
   *  model never hears of them. Unclear ones join the list on the bill. */
  async function addAnalystBill(bill: BillHandoff) {
    if (adding.current || hostNow.current.blocked()) return
    adding.current = true
    setAddingBill('now')
    try {
      const products = await Promise.all(bill.items.map(m => m.status === 'matched' && m.product_uuid ? loadProduct(shop, m.product_uuid).catch(() => null) : null))
      if (hostNow.current.blocked()) return
      clearOfferedBill(queryClient, userId, shop)
      setAnalystBill(undefined)
      const left: Match[] = bill.items.flatMap((m, i) => {
        const product = products[i]
        if (product && hostNow.current.change(product.uuid, thousandths(m.quantity), product)) return []
        return [{ ...m, options: product ? [asOption(product)] : m.options }]
      })
      biller.addUnclear(left)
      setCartExpanded(true)
      if (bill.customerName) hostNow.current.customer(bill.customerName)
      await hostNow.current.save()
    } catch { /* A failed save has already been shown. */ }
    finally { adding.current = false; if (mounted.current) setAddingBill('asked') }
  }
  // An empty bill takes the draft at once. Anything already on the bill is asked about first.
  const takeAnalystBill = !!analystBill && !addingBill && !locked && !lineCount && !voice.items.length && !customer.customer_name && !storageError
  useEffect(() => {
    if (!takeAnalystBill) return
    const timer = setTimeout(() => void addAnalystBill(analystBill))
    return () => clearTimeout(timer)
  })
  const updateItem = (index: number, patch: Partial<Pick<CartItem, 'discount_mode' | 'discount_value' | 'tax_mode'>>) =>
    commit(items.map((row, n) => n === index ? { ...row, ...patch } : row))
  const updateCustom = (index: number, patch: Partial<Pick<CustomLine, 'discount_mode' | 'discount_value' | 'tax_mode' | 'unit_price'>>) =>
    setCustom(custom.map((row, n) => n === index ? { ...row, ...patch } : row))
  const toggleLineOptions = (key: string) => setOpenLineKeys(prev => ({ ...prev, [key]: !prev[key] }))
  // The payment options may only just have appeared (the first item), so look after this render.
  const goToPayment = () => { setTimeout(() => document.getElementById(PAY_FULL_ID)?.focus(), 0) }
  const unlinked = !!payment.paid && payment.paid !== 'full' && (paymentMinorUnits(totals?.total ?? '') ?? 0n) > 0n && !/\d/.test(customer.customer_phone)
  const canCreate = priceable && !pendingCatalogProduct && !!totals && priceCurrent && !preview.isFetching && !previewError &&
    lineCount > 0 && (!payment.paid || reviewCurrent) && (!unlinked || consentCurrent)

  function remindUnclear() {
    setReminder('unclear')
    setTimeout(() => document.getElementById('unclear-items')?.focus())
  }

  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (sending.current || draftConflict || (!attempt && !canCreate)) return
    // Nothing spoken may be left out: the mic goes off first, and the merchant sees the final total.
    if (!attempt && billerLive.current) { billerLive.current.stop(); setReminder('mic'); return }
    if (!attempt && unclear.length) { remindUnclear(); return }
    setReminder('')
    const submitter = e.nativeEvent.submitter
    const startNew = submitter instanceof HTMLButtonElement && submitter.value === 'start-new'
    let paidNow = '0'
    if (!attempt && (customerErrors.phone || customerErrors.gstin)) {
      setCheckCustomer(true)
      setCustomerOpen(true)
      // The panel opens on this render; focus once it is shown.
      setTimeout(() => document.querySelector<HTMLInputElement>(`input[name="${customerErrors.phone ? 'customer_phone' : 'customer_gstin'}"]`)?.focus())
      return
    }
    if (!attempt) {
      const total = totals!.total
      if (!payment.paid) { setPaidError('Choose how the customer paid: in full, part or not yet.'); goToPayment(); return }
      if (payment.paid === 'part' && (!validPartialPayment(payment.amount, total))) return setPaidError(`Enter the amount paid now: more than ₹0 and less than ${formatMoney(total)}, with at most two decimal places.`)
      if (typeof totals!.reviewed_context !== 'string' || !/^br1:[a-f0-9]{64}$/.test(totals!.reviewed_context)) return setPaidError('This server cannot confirm the reviewed bill. Your payment details are kept. Update or reconnect to a compatible Storely server and review the bill before saving.')
      paidNow = payment.paid === 'full' ? total : payment.paid === 'part' ? payment.amount : '0'
    }
    setPaidError('')
    sending.current = true
    setPreparing(true)
    const reference = payment.method === 'cash' ? null : payment.reference.trim() || null
    const next = attempt ?? {
      body: {
        ...cart,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        settlement_choice: payment.paid === 'part' ? 'partial' : payment.paid === 'none' ? 'unpaid' : 'full',
        reviewed_context: totals!.reviewed_context,
        allow_unassigned_credit: unlinked && consentCurrent,
        payment: { amount: paidNow, method: payment.paid === 'none' ? 'cash' : payment.method, reference: payment.paid === 'none' ? null : reference },
      } as ExtendedBillInput as BillInput,
      key: crypto.randomUUID(),
      ...(startNew ? { startNew } : {}),
    }
    // React effects run later: durably freeze the exact key/body before sending.
    try {
      await draftStore.save({ ...JSON.parse(draftText) as BillDraft, attempt: next }, { isActive: () => mounted.current })
      setStorageError('')
    } catch (error) { persistenceFailure(error); sending.current = false; if (mounted.current) setPreparing(false); return }
    // A queued lock may outlive this page or its user/shop. Keep the frozen
    // request for recovery, but do not send from a screen that was left.
    if (!mounted.current) { sending.current = false; return }
    setAttempt(next)
    try {
      const result = await mutation.mutateAsync(next)
      try {
        await draftStore.clear({ completed: true })
        if (!mounted.current) return
        setStorageError('')
        if (next.startNew) {
          another({ bill: result.bill, printOptions })
          return
        }
      } catch (error) { persistenceFailure(error) }
      if (mounted.current) setDone(result)
    } catch (error) {
      // Only a first fresh validation rejection proves this bill did not commit.
      // On a restored/uncertain retry, validation may have changed since the
      // original request: keep its exact key/body frozen until success.
      if (!attempt && error instanceof ApiError && (error.status === 422 || (error.status === 409 && ['overpayment', 'no_free_number', 'checkout_changed'].includes(error.code)))) {
        try {
          const checkoutChanged = error.code === 'checkout_changed'
          await draftStore.save({ ...JSON.parse(draftText) as BillDraft, ...(checkoutChanged ? { paid: null } : {}), attempt: null }, { releaseAttempt: true, isActive: () => mounted.current })
          setAttempt(null)
          if (checkoutChanged) {
            setPayment(value => ({ ...value, paid: null }))
            setAllowUnassigned(false)
            setPaidError('Review the updated bill amounts and choose how the customer paid again. Your entered payment details are kept.')
            await preview.refetch()
          }
        } catch (storageFailure) { persistenceFailure(storageFailure) }
      }
      if (error instanceof ApiError && error.code === 'unassigned_credit') void preview.refetch()
    }
    finally { sending.current = false; if (mounted.current) setPreparing(false) }
  }

  if (done) return <div className="checkout-page" lang={billingLanguage}><PageHeader title={copy.createInvoice} actions={<Link className="button secondary" to="/billing">{copy.backToBills}</Link>} />{storageError && <Alert>{storageError}</Alert>}<Completion detail={done} printOptions={printOptions} onAnother={async () => {
    try { await draftStore.clear({ completed: true }); another() } catch (error) { persistenceFailure(error) }
  }} /></div>

  const activeDraft = JSON.parse(draftText) as BillDraft
  const hasDraft = hasInvoiceDraft(activeDraft)
  async function moveDraft(action: 'hold' | 'resume' | 'discardHeld', id?: string) {
    if (sending.current || locked) return
    sending.current = true; setPreparing(true)
    try {
      const options = { isActive: () => mounted.current }
      if (action === 'hold') await draftStore.hold(activeDraft, options)
      else if (action === 'resume') await draftStore.resume(id!, hasDraft ? activeDraft : null, options)
      else await draftStore.discardHeld(id!, hasDraft ? activeDraft : null, options)
      if (mounted.current) another()
    } catch (error) { persistenceFailure(error) }
    finally { sending.current = false; if (mounted.current) setPreparing(false) }
  }
  async function sendToAnotherDevice() {
    if (sending.current || locked || lineCount === 0) return
    // The other device does not get unclear items, so none may be left.
    if (unclear.length) return remindUnclear()
    sending.current = true; setPreparing(true); setHandoffError(''); setHandoffNotice('')
    try {
      const payloadItems = [
        ...items.map(i => ({
          kind: 'catalog',
          product_uuid: i.product.uuid,
          name: i.product.name,
          quantity: saleQuantity(i.quantity) ?? i.quantity,
          unit_price: i.product.selling_price,
          selling_price: i.product.selling_price,
          gst_percent: i.product.gst_percent ?? '0',
          barcode: i.product.barcode ?? null,
          product_code: i.product.product_code ?? null,
          unit_name: i.product.unit_name ?? null,
          discount_mode: i.discount_mode ?? 'percent',
          discount_value: (i.discount_value ?? '').trim() || '0',
          tax_mode: i.tax_mode ?? null,
          product: i.product,
        })),
        ...custom.map(c => ({
          kind: 'custom',
          key: c.key,
          name: c.name,
          quantity: saleQuantity(c.quantity) ?? c.quantity,
          unit_price: c.unit_price,
          gst_percent: c.gst_percent,
          cost: c.cost || '',
          hsn_code: c.hsn_code || '',
          unit: c.unit || '',
          discount_mode: c.discount_mode ?? 'percent',
          discount_value: (c.discount_value ?? '').trim() || '0',
          tax_mode: c.tax_mode ?? null,
        })),
      ]
      const label = (customer.customer_name.trim() || 'Walk-in customer').slice(0, 120)
      await api.post<DraftHandoffOut>(`/v1/shops/${shop}/draft-handoffs`, {
        source_device_label: WEB_DEVICE_LABEL,
        label,
        items: payloadItems,
        metadata: {
          customer,
          billType,
          discount,
          discountMode,
          taxMode,
          billDate,
          notes,
        },
      })
      try { await draftStore.clear({ isActive: () => mounted.current }) } catch (error) { persistenceFailure(error) }
      if (mounted.current) {
        resetCartState()
        setHandoffNotice('Draft sent to another device.')
      }
      void queryClient.invalidateQueries({ queryKey: ['draft-handoffs', shop, userId] })
    } catch (error) {
      if (mounted.current) setHandoffError(describeError(error))
    } finally {
      sending.current = false
      if (mounted.current) setPreparing(false)
    }
  }
  async function claimHandoff(handoffId: string) {
    if (sending.current || locked) return
    sending.current = true; setPreparing(true); setHandoffError(''); setHandoffNotice('')
    try {
      const claimed = await api.post<DraftHandoffOut>(
        `/v1/shops/${shop}/draft-handoffs/${encodeURIComponent(handoffId)}/claim`,
        { device_label: WEB_DEVICE_LABEL },
      )
      if (!mounted.current) return
      const { catalog, customLines } = parseHandoffItems(Array.isArray(claimed.items) ? claimed.items : [])
      const meta = isRecord(claimed.metadata) ? claimed.metadata : {}
      const rawMeta = isRecord(meta.raw) ? meta.raw : {}
      const rawBillType = meta.billType ?? meta.bill_type ?? rawMeta.billType ?? rawMeta.bill_type
      const nextBillType: BillType = rawBillType === 'b2b' ? 'b2b' : 'b2c'
      const nextDiscount = asString(meta.discount ?? meta.discount_value ?? rawMeta.discount ?? rawMeta.discount_value, '0') || '0'
      const rawDiscountMode = meta.discountMode ?? meta.discount_mode ?? rawMeta.discountMode ?? rawMeta.discount_mode
      const nextDiscountMode: DiscountMode = rawDiscountMode === 'amount' ? 'amount' : 'percent'
      const rawTaxMode = meta.taxMode ?? meta.tax_mode ?? rawMeta.taxMode ?? rawMeta.tax_mode
      const nextTaxMode: TaxMode | null = rawTaxMode === 'inclusive' || rawTaxMode === 'exclusive' ? rawTaxMode : null
      const nextBillDate = asString(meta.billDate ?? meta.bill_date ?? rawMeta.billDate ?? rawMeta.bill_date)
      const nextNotes = asString(meta.notes ?? rawMeta.notes)

      commit(catalog)
      biller.clear()
      forgetParty()
      setBillerNotes([])
      setCustom(customLines)
      setCustomer(parseHandoffCustomer(meta))
      setBillType(nextBillType)
      setBillDate(nextBillDate)
      setNotes(nextNotes)
      setPrintOptions({})
      setDiscount(nextDiscount)
      setDiscountMode(nextDiscountMode)
      setTaxMode(nextTaxMode)
      setOpenLineKeys({})
      setCartExpanded(false)
      setPayment({ paid: null, amount: '', method: 'cash', reference: '', cash: '' })
      setPaidError('')
      setAllowUnassigned(false)
      setConsentContext(null)
      setReviewedContext(null)
      setRestored(null)
      setPendingCatalogProduct(null)
      setHandoffNotice(`Took over draft from ${claimed.source_device_label}.`)
      void queryClient.invalidateQueries({ queryKey: ['draft-handoffs', shop, userId] })
    } catch (error) {
      if (mounted.current) {
        if (error instanceof ApiError && error.status === 409 && error.code === 'draft_already_claimed') {
          setHandoffError('This draft was already claimed on another device.')
        } else {
          setHandoffError(describeError(error))
        }
      }
      void queryClient.invalidateQueries({ queryKey: ['draft-handoffs', shop, userId] })
    } finally {
      sending.current = false
      if (mounted.current) setPreparing(false)
    }
  }
  async function discardHandoff(handoffId: string) {
    if (sending.current || locked) return
    sending.current = true; setPreparing(true); setHandoffError(''); setHandoffNotice('')
    try {
      await api.delete<void>(`/v1/shops/${shop}/draft-handoffs/${encodeURIComponent(handoffId)}`)
      if (mounted.current) setHandoffNotice('Cloud handoff discarded.')
      void queryClient.invalidateQueries({ queryKey: ['draft-handoffs', shop, userId] })
    } catch (error) {
      if (mounted.current) {
        if (error instanceof ApiError && error.status === 409 && error.code === 'draft_already_claimed') {
          setHandoffError('This draft was already claimed on another device.')
        } else {
          setHandoffError(describeError(error))
        }
      }
      void queryClient.invalidateQueries({ queryKey: ['draft-handoffs', shop, userId] })
    } finally {
      sending.current = false
      if (mounted.current) setPreparing(false)
    }
  }
  async function openProduct(code: string) {
    const barcode = barcodeForCreation(code)
    if (!barcode || locked || sending.current || !canCreateProduct || pendingCatalogProduct) return
    sending.current = true; setPreparing(true)
    try {
      await draftStore.save(activeDraft, { isActive: ownsCatalogCheckout })
      if (ownsCatalogCheckout()) setCreating(barcode)
    } catch (error) { persistenceFailure(error) }
    finally { sending.current = false; if (mounted.current) setPreparing(false) }
  }
  function ownsCatalogCheckout() {
    const owner = checkoutOwner.current
    return mounted.current && owner.userId === userId && owner.shop === shop && owner.allowed && !owner.uncertain && !owner.conflict
  }
  async function createQuickProduct(body: QuickProduct, retryKey: string) {
    if (sending.current || !ownsCatalogCheckout() || pendingCatalogProduct || lineCount >= MAX_LINES) return
    sending.current = true
    setPreparing(true)
    let product: Product
    try {
      await draftStore.save(activeDraft, { isActive: ownsCatalogCheckout })
      if (!ownsCatalogCheckout()) return
      product = (await productMutation.mutateAsync({ body, retryKey })).product
    } finally {
      sending.current = false
      if (mounted.current) setPreparing(false)
    }
    if (!ownsCatalogCheckout()) return
    setCustomEditor(null)
    await receiveCatalogProduct(product)
  }
  async function receiveCatalogProduct(product: Product, refresh = false) {
    if (sending.current || !ownsCatalogCheckout()) return
    // A product is already committed in the catalogue. Retry only its cart handoff.
    sending.current = true; setPreparing(true); setPendingCatalogProduct(product)
    try {
      if (refresh) {
        const id = product.uuid
        product = (await api.get<ProductDetail>(`/v1/shops/${shop}/products/${encodeURIComponent(id)}`)).product
        if (product.uuid !== id) throw new Error('The catalogue returned a different product. Keep this saved product and retry after refreshing the catalogue.')
        if (!ownsCatalogCheckout()) return
        setPendingCatalogProduct(product)
      }
      // Keep exact identity recoverable even if the subsequent larger cart write fails.
      await draftStore.save({ ...activeDraft, pendingCatalogProduct: product }, { isActive: ownsCatalogCheckout })
      if (!activeDraft.items.some(line => line.product.uuid === product.uuid) && activeDraft.items.length + activeDraft.custom.length >= MAX_LINES) {
        setStorageError(`The product is saved in the catalogue. This bill already has ${MAX_LINES} lines. Remove a line, then retry adding the saved product.`)
        return
      }
      const next = addOrIncrement(activeDraft.items, product)
      if (saleQuantity(next.quantity) === null) throw new Error(`${product.name}: ${SALE_QUANTITY_ERROR}`)
      await draftStore.save({ ...activeDraft, items: next.items, pendingCatalogProduct: null }, { isActive: ownsCatalogCheckout })
      if (!ownsCatalogCheckout()) return
      commit(next.items); setPendingCatalogProduct(null); setUnknown(null); setStorageError('')
      setScanStatus(addedNote(product, next))
    } catch (error) {
      if (mounted.current) {
        persistenceFailure(error)
        setStorageError(`The product was saved in the catalogue, but it has not been added to this bill. ${error instanceof Error ? error.message : 'Restore browser storage and retry adding the saved product.'}`)
      }
    } finally {
      sending.current = false
      if (mounted.current) { setCreating(null); setPreparing(false) }
    }
  }
  async function leaveCatalogProduct() {
    if (sending.current || locked) return
    sending.current = true; setPreparing(true)
    try {
      await draftStore.save({ ...activeDraft, pendingCatalogProduct: null }, { isActive: () => mounted.current })
      if (mounted.current) { setPendingCatalogProduct(null); setUnknown(null); setStorageError(''); setScanStatus(note('The saved product remains in the catalogue.')) }
    } catch (error) { persistenceFailure(error) }
    finally { sending.current = false; if (mounted.current) setPreparing(false) }
  }
  const canSave = !creating && !draftConflict && !preparing && !mutation.isPending && (!!attempt || canCreate)
  const rows: [string, string][] = totals ? ([[copy.subtotal, totals.subtotal], [copy.discount, totals.discount_amount], ['CGST', totals.cgst_amount], ['SGST', totals.sgst_amount], ['IGST', totals.igst_amount], ['Cess', totals.cess_amount ?? '0']] as [string, string][]).filter(([k, v]) => k === copy.subtotal || Number(v) !== 0) : []
  const canAddCustom = canCustom && lineCount < MAX_LINES
  const canQuickCreate = canAddCustom && canCreateProduct && !pendingCatalogProduct
  const cartFoldable = lineCount > 3
  return <div className="checkout-page" lang={billingLanguage}>
    <PageHeader title={copy.createInvoice} actions={<Link className="button secondary" to="/billing">{copy.backToBills}</Link>} />
    {lastSaved && !lineCount && <p className="muted" role="status">{copy.saved} · <Link to={`/billing/${lastSaved.bill.uuid}`} state={{ printOptions: lastSaved.printOptions }}>{lastSaved.bill.bill_number}</Link></p>}
    {storageError && <Alert>{storageError}</Alert>}
    {pendingCatalogProduct && <Alert kind="info">
      <p><strong>{pendingCatalogProduct.name}</strong> is saved in the catalogue. It has not been added to this bill.</p>
      <button type="button" disabled={locked || !canCreateProduct} onClick={() => void receiveCatalogProduct(pendingCatalogProduct, true)}>Retry adding saved product</button>{' '}
      <button type="button" className="link" disabled={locked} onClick={() => void leaveCatalogProduct()}>Continue without adding product</button>
    </Alert>}
    {restored && <Alert kind="info">
      {attempt ? 'A bill you were saving was not confirmed before this page closed. Retry saving to safely finish this same bill; it will not be created twice.' : `Your unfinished bill from ${new Date(restored.savedAt).toLocaleString()} was restored.`}
      {!attempt && !draftConflict && <> <button type="button" className="link" disabled={locked} onClick={() => void discard()}>Discard draft</button></>}
    </Alert>}
    {!attempt && !draftConflict && !creating && !storageError && <BillAssist shop={shop} version={version} disabled={locked} apply={applyAssist} />}
    {!attempt && !draftConflict && !storageError && <Biller items={biller} onLive={session => { billerLive.current = session }} disabled={locked} notes={billerNotes} onUndo={note => void undoSpoken(note)} />}
    {analystBill && !attempt && (addingBill === 'now' || takeAnalystBill ? <p className="muted" role="status">Adding the draft bill…</p> : <Alert kind="info">
      <p>Storely Analyst prepared a draft bill with {analystBill.items.length} {analystBill.items.length === 1 ? 'item' : 'items'}. Add it to this bill?</p>
      <button type="button" disabled={locked} onClick={() => void addAnalystBill(analystBill)}>Add to this bill</button>{' '}
      <button type="button" className="link" onClick={() => { clearOfferedBill(queryClient, userId, shop); setAnalystBill(undefined) }}>Discard the draft</button>
    </Alert>)}
    <form className="checkout-grid" onSubmit={submit}>
      <fieldset className="checkout-main" disabled={locked}>
        {/* The party bar first (Walk-in / Cash until someone is picked), then scanning right below it. */}
        <CustomerPanel customer={customer} onChange={next => { forgetParty(); setCustomer(next); setAllowUnassigned(false) }} billType={billType} onBillType={next => { setBillType(next); setAllowUnassigned(false) }} errors={shownErrors} open={customerOpen || !!(shownErrors.phone || shownErrors.gstin)} onOpen={setCustomerOpen} disabled={locked} canSave={canSaveParty} onCreate={name => void createParty(name)} />
        {saidParty && !customerOpen && (!saidParty.added || saidParty.added.uuid === customer.customer_uuid) && <SaidPartyCard said={saidParty} canSave={canSaveParty} busy={creatingParty}
          onChoose={party => { settledParty.current = saidParty.name; putCustomer(fromCustomer(party)) }}
          onCreate={() => void createParty(saidParty.name)}
          onUndo={() => { settledParty.current = saidParty.name; putCustomer(BLANK_CUSTOMER, { name: saidParty.name, options: saidParty.options, canCreate: true }) }}
          onClose={() => setSaidParty(null)} />}
        {partyPrices && ownPriced > 0 && <p className="muted customer-hint" role="status">Customer's prices applied to {ownPriced} item{ownPriced === 1 ? '' : 's'}.</p>}
        <section className="card checkout-items" aria-label={copy.items}>
          <ScanBox status={scanStatus} onStatus={setScanStatus} disabled={locked} onProduct={product => addProduct(product)} onUnknown={setUnknown} onCreate={canQuickCreate ? name => setCustomEditor({ name }) : undefined} onDone={goToPayment} />
          {unknown && <div className="unknown-code" role="alert">
            <p>No item has the barcode or code <code>{unknown}</code>.</p>
            <div className="actions">
              {canQuickCreate && barcodeForCreation(unknown) && <button type="button" onClick={() => void openProduct(unknown)}>{copy.addCode}</button>}
              {canAddCustom && <button type="button" onClick={() => setCustomEditor({ oneOff: true })}>{copy.addOneOff}</button>}
              <button type="button" className="link" onClick={() => setUnknown(null)}>Dismiss</button>
            </div>
            {!canCreateProduct && !canCustom && <p className="muted">Ask the owner to add this item to the list.</p>}
          </div>}
          <UnclearItems items={unclear} onChoose={setChoosing} onRemove={item => void biller.remove(item.ref).catch(() => { /* shown */ })} />
          <div className="cart-head">
            <h2>{cartFoldable
              ? <button type="button" className="link cart-disclosure" aria-expanded={cartExpanded} aria-controls="bill-cart" onClick={() => setCartExpanded(!cartExpanded)}><span aria-hidden="true">{cartExpanded ? '▾' : '▸'}</span> {copy.items} ({lineCount})</button>
              : <>{copy.items}{lineCount ? ` (${lineCount})` : ''}</>}</h2>
            {canCustom && <button type="button" className="link" disabled={locked || !canAddCustom} onClick={() => setCustomEditor({})}>{copy.addItem}</button>}
          </div>
          {!lineCount && <div className="cart-empty"><strong>{copy.emptyCart}</strong>{canAddCustom && <p><button type="button" className="link" onClick={() => setCustomEditor({ amountOnly: true })}>{copy.amountInstead}</button></p>}</div>}
          {lineCount > 0 && <div id="bill-cart" className="table-wrap cart-table" hidden={cartFoldable && !cartExpanded}><table className="table"><thead><tr><th>{copy.itemName}</th><th>{copy.quantity}</th><th className="num hide-sm">{copy.price}</th><th className="num">{copy.amount}</th><th><span className="sr-only">{copy.removeCustomer}</span></th></tr></thead><tbody>
            {items.map((i, index) => {
              const line = totals?.lines?.find(l => l.product_uuid === i.product.uuid)
              const problem = stockProblem(i.product, i.quantity)
              const rowKey = `item:${i.product.uuid}`
              const open = !!openLineKeys[rowKey]
              const summary = lineControlSummary(i.discount_mode, i.discount_value, i.tax_mode)
              const discValid = lineDiscountOk(i.discount_mode, i.discount_value)
              return <tr key={i.product.uuid}>
                <td className="cart-item">
                  <span className="cart-name">{i.product.name}</span>
                  <small className="muted">{[i.product.barcode || i.product.product_code, i.product.item_type === 'service' ? 'Service' : '', i.product.tax_type === 'exempt' || i.product.tax_type === 'none' ? taxLabel(i.product.tax_type, null, null) : i.product.gst_percent != null ? taxLabel('taxable', i.product.gst_percent, i.product.cess_percent) : ''].filter(Boolean).join(' · ')}</small>
                  {problem ? <small className="field-error" role="alert">{problem}</small> : stockText(i.product) && <small className="muted">{stockText(i.product)}</small>}
                  <div className="line-meta">
                    {summary && <small className="muted">{summary} · </small>}
                    <button type="button" className="link" aria-expanded={open} aria-label={`Line options for ${i.product.name}`} onClick={() => toggleLineOptions(rowKey)}>{open ? copy.hideOptions : copy.lineOptions}</button>
                  </div>
                  {open && <div className="line-controls">
                    <select aria-label={`Discount type for ${i.product.name}`} value={i.discount_mode ?? 'percent'} onChange={e => updateItem(index, { discount_mode: e.target.value as DiscountMode })}>
                      <option value="percent">%</option>
                      <option value="amount">₹</option>
                    </select>
                    <input className="qty" aria-label={`Discount for ${i.product.name}`} type="text" inputMode="decimal" placeholder="0" aria-invalid={!discValid || undefined} value={i.discount_value ?? ''} onChange={e => updateItem(index, { discount_value: e.target.value })} />
                    <select aria-label={`Tax mode for ${i.product.name}`} value={i.tax_mode ?? ''} onChange={e => updateItem(index, { tax_mode: (e.target.value || null) as TaxMode | null })}>
                      <option value="">Bill default</option>
                      <option value="inclusive">Incl.</option>
                      <option value="exclusive">Excl.</option>
                    </select>
                    {!discValid && <small className="field-error" role="alert">{(i.discount_mode ?? 'percent') === 'percent' ? 'Discount must be 0–100%.' : 'Enter a valid amount.'}</small>}
                  </div>}
                </td>
                <td><input className="qty" aria-label={`Quantity for ${i.product.name}`} type="text" inputMode="decimal" aria-invalid={saleQuantity(i.quantity) === null} aria-describedby={saleQuantity(i.quantity) === null ? `quantity-error-${index}` : undefined} required value={i.quantity} onChange={e => setQuantity(index, e.target.value)} />{saleQuantity(i.quantity) === null && <small id={`quantity-error-${index}`} className="field-error" role="alert">{SALE_QUANTITY_ERROR}</small>}{i.product.unit_name && <small className="muted unit"> {i.product.unit_name}</small>}</td>
                <td className="num hide-sm">{line ? formatMoney(line.unit_price) : '—'}</td>
                <td className="num">{line ? formatMoney(line.amount) : '—'}</td>
                <td><button type="button" className="link remove" aria-label={`Remove ${i.product.name}`} onClick={() => removeItem(index)}>✕</button></td></tr>
            })}
            {custom.map((c, index) => {
              const line = customPreview[index]
              const rowKey = `custom:${c.key}`
              const open = !!openLineKeys[rowKey]
              const summary = lineControlSummary(c.discount_mode, c.discount_value, c.tax_mode)
              const discValid = lineDiscountOk(c.discount_mode, c.discount_value)
              return <tr key={c.key}>
                <td className="cart-item">
                  <span className="cart-name">{c.name}</span>
                  <small className="muted">{copy.oneOffLine} · GST {c.gst_percent}%</small>
                  <div className="line-meta">
                    {summary && <small className="muted">{summary} · </small>}
                    <button type="button" className="link" aria-expanded={open} aria-label={`Line options for ${c.name}`} onClick={() => toggleLineOptions(rowKey)}>{open ? copy.hideOptions : copy.lineOptions}</button>
                  </div>
                  {open && <div className="line-controls">
                    <Field label={copy.price} value={c.unit_price} inputMode="decimal" onChange={e => updateCustom(index, { unit_price: e.target.value })} error={isAmount(c.unit_price) ? undefined : copy.invalidPrice} />
                    <select aria-label={`Discount type for ${c.name}`} value={c.discount_mode ?? 'percent'} onChange={e => updateCustom(index, { discount_mode: e.target.value as DiscountMode })}>
                      <option value="percent">%</option>
                      <option value="amount">₹</option>
                    </select>
                    <input className="qty" aria-label={`Discount for ${c.name}`} type="text" inputMode="decimal" placeholder="0" aria-invalid={!discValid || undefined} value={c.discount_value ?? ''} onChange={e => updateCustom(index, { discount_value: e.target.value })} />
                    <select aria-label={`Tax mode for ${c.name}`} value={c.tax_mode ?? ''} onChange={e => updateCustom(index, { tax_mode: (e.target.value || null) as TaxMode | null })}>
                      <option value="">Bill default</option>
                      <option value="inclusive">Incl.</option>
                      <option value="exclusive">Excl.</option>
                    </select>
                    {!discValid && <small className="field-error" role="alert">{(c.discount_mode ?? 'percent') === 'percent' ? 'Discount must be 0–100%.' : 'Enter a valid amount.'}</small>}
                  </div>}
                </td>
                <td><input className="qty" aria-label={`Quantity for ${c.name}`} type="text" inputMode="decimal" aria-invalid={saleQuantity(c.quantity) === null} aria-describedby={saleQuantity(c.quantity) === null ? `custom-quantity-error-${index}` : undefined} required value={c.quantity} onChange={e => setCustom(custom.map((row, n) => n === index ? { ...row, quantity: e.target.value } : row))} />{saleQuantity(c.quantity) === null && <small id={`custom-quantity-error-${index}`} className="field-error" role="alert">{SALE_QUANTITY_ERROR}</small>}</td>
                <td className="num hide-sm">{line ? formatMoney(line.unit_price) : formatMoney(c.unit_price)}</td>
                <td className="num">{line ? formatMoney(line.amount) : '—'}</td>
                <td><button type="button" className="link remove" aria-label={`Remove ${c.name}`} onClick={() => setCustom(custom.filter((_, n) => n !== index))}>✕</button></td></tr>
            })}
          </tbody></table></div>}
          {cartProblem && <Alert>{describeError(previewError)} Change the quantity or remove the item.</Alert>}
        </section>
        <div className="actions">
          <button type="button" className="secondary" disabled={locked || !hasDraft} onClick={() => void moveDraft('hold')}>{copy.holdBill}</button>
          <button type="button" className="secondary" disabled={locked || lineCount === 0} onClick={() => void sendToAnotherDevice()}>{copy.sendBill}</button>
          {hasDraft && <button type="button" className="secondary" disabled={locked} onClick={() => void discard()}>{copy.clearBill}</button>}
        </div>
        {handoffError && <Alert>{handoffError}</Alert>}
        {handoffNotice && <Alert kind="info">{handoffNotice}</Alert>}
        {!!handoffs.length && <section className="card" aria-label="Cloud handoffs">
          <h2>Cloud handoffs ({handoffs.length})</h2>
          <p className="muted">Available on your account for this shop. Taking over claims the draft exclusively on this device.</p>
          <ul>{handoffs.map(handoff => <li key={handoff.uuid}>
            <strong>{handoff.label.trim() || 'Walk-in customer'}</strong> · {handoff.item_count} {handoff.item_count === 1 ? 'item' : 'items'} · From {handoff.source_device_label} · {new Date(handoff.created_at).toLocaleString()}
            <div className="actions">
              <button type="button" disabled={locked} onClick={() => void claimHandoff(handoff.uuid)}>Take over</button>
              <button type="button" className="link" disabled={locked} onClick={() => void discardHandoff(handoff.uuid)}>Discard</button>
            </div>
          </li>)}</ul>
        </section>}
        {!!draftStore.initialHeld.length && <section className="card" aria-label={copy.held}>
          <h2>{copy.held} ({draftStore.initialHeld.length})</h2>
          <p className="muted">Saved in this browser for this account and shop. Resuming holds your current editable bill in its place.</p>
          <ul>{draftStore.initialHeld.map(held => <li key={held.id}>
            <strong>{held.data.customer.customer_name.trim() || 'Walk-in customer'}</strong> · {held.data.items.length + held.data.custom.length} items · {new Date(held.savedAt).toLocaleString()}
            <div className="actions"><button type="button" disabled={locked} onClick={() => void moveDraft('resume', held.id)}>Resume held bill</button><button type="button" className="link" disabled={locked} onClick={() => void moveDraft('discardHeld', held.id)}>Discard held bill</button></div>
          </li>)}</ul>
        </section>}
      </fieldset>
      <aside className="checkout-summary" aria-label="Invoice details and payment">
        <section className="card checkout-totals" aria-label={copy.invoiceTotal} aria-busy={pricing}>
          {!lineCount ? <p className="muted checkout-empty-totals">{copy.emptyTotals}</p> : <>
            {needsGstin && <Alert kind="info">A business bill needs the customer's GSTIN before it can be priced. <button type="button" className="link" onClick={() => setCustomerOpen(true)}>Enter the GSTIN</button></Alert>}
            {previewError && !cartProblem && <Alert>{describeError(previewError)} <button type="button" className="link" onClick={() => void preview.refetch()}>Retry pricing</button></Alert>}
            <dl className={`bill-totals${pricing ? ' pending' : ''}`}>
              {rows.map(([k, v]) => <div className="row" key={k}><dt>{k}</dt><dd>{formatMoney(v)}</dd></div>)}
              <div className="row grand-total"><dt>{copy.total}</dt><dd>{totals ? formatMoney(totals.total) : '—'}</dd></div>
            </dl>
            {pricing && <p className="pricing-note muted" role="status">{copy.updatingTotal}</p>}
            {items.some(i => { const line = totals?.lines?.find(l => l.product_uuid === i.product.uuid); return line && i.product.mrp_price != null && Number(line.unit_price) > Number(i.product.mrp_price) }) && <Alert kind="info">A product’s sales price is above its MRP. Check the price before creating the bill.</Alert>}
            <PaymentPanel total={totals?.total} value={payment} onChange={next => { setAllowUnassigned(false); setReviewedContext(totals?.reviewed_context ?? null); setPayment(next); setPaidError('') }} error={paidError} disabled={locked} />
            {unlinked && !locked && <Alert kind="info">
              <p>Add a customer with a phone number to put this balance on their account. Unassigned balances can be collected from the bill.</p>
              <button type="button" className="link" onClick={() => setCustomerOpen(true)}>Add a customer with a phone number</button>
              <label className="check"><input type="checkbox" disabled={pricing || !reviewCurrent} checked={consentCurrent} onChange={e => { setAllowUnassigned(e.target.checked); setConsentContext(currentConsentContext) }} />Keep this balance unassigned</label>
            </Alert>}
          </>}
          <fieldset className="bare checkout-extras" disabled={locked}>
            {lineCount > 0 && <>
              <details className="checkout-extra" open={!discountOk || undefined}>
                <summary>+ {copy.discount}{Number(discount) > 0 && <span> · {discountMode === 'amount' ? formatMoney(discount) : `${discount}%`}</span>}</summary>
                <div className="discount-row">
                  <label className="discount">{copy.discount} ({discountMode === 'percent' ? '%' : '₹'})<input type="number" inputMode="decimal" min="0" max={discountMode === 'percent' ? '100' : undefined} step="0.01" value={discount} aria-invalid={!discountOk || undefined} onChange={e => setDiscount(e.target.value)} /></label>
                  <select aria-label={copy.discountMode} value={discountMode} onChange={e => setDiscountMode(e.target.value as DiscountMode)}>
                    <option value="percent">%</option>
                    <option value="amount">₹</option>
                  </select>
                </div>
                {!discountOk && <small className="field-error" role="alert">{discountMode === 'percent' ? 'Enter a discount between 0% and 100%.' : 'Enter a valid discount amount (0 or more).'}</small>}
              </details>
            </>}
            <details className="checkout-extra">
              <summary>+ {copy.notes}</summary>
              <label>{copy.notes}<textarea rows={2} maxLength={500} value={notes} onChange={e => setNotes(e.target.value)} /></label>
            </details>
            <details className="checkout-extra" open={!billDateOk || undefined}>
              <summary>+ {copy.date}<span> · {explicitBillDate || copy.today}</span></summary>
              <label>{copy.date}<input type="date" max={today} value={explicitBillDate || today} disabled={!canBackdate}
                aria-invalid={!billDateOk || undefined} onChange={e => setBillDate(e.target.value === today ? '' : e.target.value)} /></label>
              {!canBackdate && <small className="muted">Only owners and admins can backdate bills.</small>}
              {!billDateOk && <small className="field-error" role="alert">Choose a date on or before today (from 2000-01-01).</small>}
            </details>
            {lineCount > 0 && <details className="checkout-extra">
              <summary>+ {copy.more}</summary>
              <label>{copy.taxMode}<select aria-label={copy.taxMode} value={effectiveTaxMode} onChange={e => setTaxMode(e.target.value as TaxMode)}>
                <option value="inclusive">{copy.taxInclusive}</option>
                <option value="exclusive">{copy.taxExclusive}</option>
              </select></label>
            </details>}
            <details className="checkout-extra">
              <summary>+ {copy.invoiceOptions}</summary>
              <label>{copy.paperSize}<select aria-label={copy.paperSize} value={effectivePrintOptions.paper} onChange={e => setPrintOptions(options => ({ ...options, paper: e.target.value as InvoiceOptions['paper'] }))}>
                {PAPERS.map(paper => <option value={paper.value} key={paper.value}>{paper.label}</option>)}
              </select></label>
              <label>{copy.design}<select aria-label={copy.design} value={thermalPaper ? effectivePrintOptions.thermalTemplate : effectivePrintOptions.pageTemplate}
                onChange={e => {
                  const design = e.target.value
                  setPrintOptions(options => ({ ...options, ...(thermalPaper ? { thermalTemplate: design } : { pageTemplate: design }) }))
                }}>
                {(thermalPaper ? THERMAL_DESIGNS : PAGE_DESIGNS).map(design => <option value={design.id} key={design.id}>{design.name}</option>)}
              </select></label>
              <label>{copy.copies}<select aria-label={copy.copies} value={effectivePrintOptions.copies} onChange={e => {
                const copies = Number(e.target.value)
                setPrintOptions(options => ({ ...options, copies }))
              }}>
                {Array.from({ length: MAX_COPIES - MIN_COPIES + 1 }, (_, i) => MIN_COPIES + i).map(copies => <option value={copies} key={copies}>{copies}</option>)}
              </select></label>
            </details>
          </fieldset>
        </section>
        {mutation.error && <Alert>{describeError(mutation.error)} {attempt ? 'Your cart is locked. Retry to safely retrieve or create this same bill.' : 'Check your cart and try again.'}</Alert>}
        {!attempt && reminder === 'mic' && <Alert kind="info">{billerCopy.micReminder}</Alert>}
        {!attempt && unclear.length > 0 && (reminder ? <Alert>{billerCopy.reminder(unclear.length)}</Alert> : <p className="muted">{billerCopy.unclearCount(unclear.length)}</p>)}
        <div className="actions checkout-submit">
          <button type="submit" className="primary" disabled={!canSave}>{mutation.isPending || preparing ? copy.saving : attempt ? copy.retrySave : copy.generate}{!mutation.isPending && !preparing && !attempt && totals && !pricing ? ` · ${formatMoney(totals.total)}` : ''}</button>
          {!attempt && <button type="submit" value="start-new" className="secondary" disabled={!canSave}>{copy.saveNew}</button>}
        </div>
      </aside>
    </form>
    {customEditor && canCustom && <CustomItemEditor
      initialName={customEditor.name}
      amountOnly={customEditor.amountOnly}
      defaultGst={defaultGst}
      gstEnabled={gstEnabled}
      saveByDefault={!customEditor.oneOff}
      onSave={canQuickCreate && !customEditor.amountOnly ? createQuickProduct : undefined}
      onClose={() => setCustomEditor(null)}
      onAdd={line => { setCustom(previous => [...previous, line]); setCustomEditor(null); setUnknown(null) }}
    />}
    {choosing && unclear.some(i => i.ref === choosing.ref) && <ChooseItem item={choosing} shop={shop} onClose={() => setChoosing(null)}
      onPick={async product => await biller.choose(choosing.ref, product) ? null : billerCopy.notChanged} />}
    {creating && <ProductForm startingBarcode={creating} onClose={() => setCreating(null)} onSaved={(_id, savedProduct) => receiveCatalogProduct(savedProduct)} />}
  </div>
}
