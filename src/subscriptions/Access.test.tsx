import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ACCOUNT_SESSION, ACTIVE_ENTITLEMENT, fakeApi, ok, renderApp } from '../test-utils'
import { reportShopAccess } from '../api/shopAccessEvents'
import { NO_ACCESS_TITLE, NO_SHOP_TITLE } from './SubscribersOnly'

const shop = {shop_id:'s1',name:'Asha Stores',role:'owner'}
const shops = ok('GET','/v1/shops',[shop])
const requests = ok('GET','/v1/me/premium-requests',[])
const SUBSCRIBERS = NO_ACCESS_TITLE
const roleMenu = () => within(screen.getByRole('navigation',{name:'Main'})).queryAllByRole('link').map(a => a.textContent)
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('paid web access', () => {
  for (const state of ['free','expired','suspended','scheduled']) {
    it(`${state} keeps all business routes closed`, async () => {
      const calls = fakeApi([...ACCOUNT_SESSION,shops,requests,ok('GET','/v1/shops/s1/entitlement',{...ACTIVE_ENTITLEMENT,web_access:false,cloud_sync:false,effective_status:state,status:state==='scheduled'?'active':state})])
      renderApp('/products')
      expect(await screen.findByRole('heading',{name:SUBSCRIBERS})).toBeInTheDocument()
      expect(screen.queryByRole('heading',{name:'Items'})).not.toBeInTheDocument()
      expect(screen.queryByRole('navigation',{name:'Main'})).not.toBeInTheDocument()
      expect(calls.some(c => /\/(products|reports|bills|categories|units)(\?|$)/.test(c.path))).toBe(false)
    })
  }
  it('does not flash the subscription page while a paying shop is being checked', async () => {
    fakeApi([...ACCOUNT_SESSION,shops,requests,ok('GET','/v1/shops/s1/entitlement',ACTIVE_ENTITLEMENT)])
    const answer = globalThis.fetch
    let release = () => {}
    const slow = new Promise<void>(resolve => { release = resolve })
    vi.stubGlobal('fetch', async (path: string, init: RequestInit) => { if (path.endsWith('/entitlement')) await slow; return answer(path, init) })
    renderApp('/')
    expect(await screen.findByText('Opening your workspace…')).toBeInTheDocument()
    expect(screen.queryByRole('heading',{name:'Subscription'})).not.toBeInTheDocument()
    release()
    await waitFor(() => expect(screen.queryByText('Opening your workspace…')).not.toBeInTheDocument())
    expect(screen.queryByRole('heading',{name:'Subscription'})).not.toBeInTheDocument()
  })
  it('fails closed when subscription verification is unavailable and can retry', async () => {
    const user=userEvent.setup()
    const routes=[...ACCOUNT_SESSION,shops,requests,
      {method:'GET',path:'/v1/shops/s1/entitlement',status:503,body:{error:{message:'Unavailable'}}},
    ]
    const calls=fakeApi(routes)
    renderApp('/products')
    expect(await screen.findByRole('alert')).toHaveTextContent('Unavailable')
    expect(screen.getByRole('heading',{name:SUBSCRIBERS})).toBeInTheDocument()
    expect(calls.some(c => c.path.includes('/products'))).toBe(false)
    routes[4]=ok('GET','/v1/shops/s1/entitlement',ACTIVE_ENTITLEMENT)
    await user.click(screen.getByRole('button',{name:'Try again'}))
    await waitFor(() => expect(roleMenu()).toContain('Items'))
  })
  it('an active shop opens the workspace and its Subscription page', async () => {
    fakeApi([...ACCOUNT_SESSION,shops,requests,ok('GET','/v1/shops/s1/entitlement',ACTIVE_ENTITLEMENT)])
    renderApp('/subscription')
    expect(await screen.findByText('Premium is active')).toBeInTheDocument()
    expect(roleMenu()).toContain('Items')
  })
  it('switching to a shop without web access shows the subscribers screen and loads none of its data', async () => {
    const user=userEvent.setup()
    const calls=fakeApi([...ACCOUNT_SESSION,requests,ok('GET','/v1/shops',[shop,{...shop,shop_id:'s2',name:'Other Store'}]),
      ok('GET','/v1/shops/s1/entitlement',ACTIVE_ENTITLEMENT),
      ok('GET','/v1/shops/s2/entitlement',{...ACTIVE_ENTITLEMENT,shop_id:'s2',web_access:false,cloud_sync:false,effective_status:'suspended'}),
    ])
    renderApp('/subscription')
    expect(await screen.findByText('Premium is active')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Shop'),'s2')
    expect(await screen.findByRole('heading',{name:SUBSCRIBERS})).toBeInTheDocument()
    expect(calls.some(c => c.path.startsWith('/v1/shops/s2/') && !c.path.endsWith('/entitlement'))).toBe(false)
    // The shop picker stays, so another shop can be chosen.
    await user.selectOptions(screen.getByLabelText('Shop'),'s1')
    expect(await screen.findByText('Premium is active')).toBeInTheDocument()
  })
  it('closes business views on server rejection, then rechecks entitlement', async () => {
    let active=true
    fakeApi([...ACCOUNT_SESSION,shops,requests,ok('GET','/v1/shops/s1/entitlement',()=>({...ACTIVE_ENTITLEMENT,web_access:active,cloud_sync:active,effective_status:active?'active':'suspended'}))])
    renderApp('/subscription')
    expect(await screen.findByText('Premium is active')).toBeInTheDocument()
    active=false
    act(()=>reportShopAccess({shopId:'s1',membership:false}))
    expect(await screen.findByRole('heading',{name:SUBSCRIBERS})).toBeInTheDocument()
  })
  it('uses the server clock to expire access without waiting for polling', async () => {
    let calls=0
    fakeApi([...ACCOUNT_SESSION,shops,requests,ok('GET','/v1/shops/s1/entitlement',()=>{
      calls++
      return {...ACTIVE_ENTITLEMENT,server_time:'2026-01-01T00:00:00Z',ends_at:'2026-01-01T00:00:01Z',web_access:calls===1,cloud_sync:calls===1,effective_status:calls===1?'active':'expired'}
    })])
    renderApp('/subscription')
    expect(await screen.findByText('Premium is active')).toBeInTheDocument()
    // The test machine's clock is months beyond the server fixture: the server
    // interval, rather than the local absolute clock, determines the deadline.
    expect(await screen.findByRole('heading',{name:SUBSCRIBERS},{timeout:3000})).toBeInTheDocument()
    expect(calls).toBeGreaterThan(1)
  })
  it('keeps security reachable without loading shops or entitlements', async () => {
    const calls=fakeApi([...ACCOUNT_SESSION,ok('GET','/v1/me/mfa',{enabled:false,recovery_codes_remaining:0}),ok('GET','/v1/me/sessions',[]),ok('GET','/v1/me/security-events',[])])
    renderApp('/account/security')
    expect(await screen.findByRole('heading',{name:'Security'})).toBeInTheDocument()
    expect(calls.some(c => c.path==='/v1/shops' || c.path.endsWith('/entitlement'))).toBe(false)
  })
  it('a person with no shop is told to create it in the app, and no shop is created', async () => {
    const calls=fakeApi([...ACCOUNT_SESSION,ok('GET','/v1/shops',[])])
    renderApp('/')
    expect(await screen.findByRole('heading',{name:NO_SHOP_TITLE})).toBeInTheDocument()
    expect(screen.queryByRole('button',{name:'Create shop'})).not.toBeInTheDocument()
    expect(calls.some(c => c.method==='POST' && c.path==='/v1/shops')).toBe(false)
  })
})
