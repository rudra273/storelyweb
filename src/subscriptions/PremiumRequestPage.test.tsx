import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { ACCOUNT_SESSION, fakeApi, ok, renderApp } from '../test-utils'

const row={id:'request-id',local_shop_id:'request-id',shop_name:'My web shop',status:'pending',revision:0,created_at:'2026-10-29T00:00:00Z',updated_at:'2026-10-29T00:00:00Z',starts_at:null,ends_at:null,channel:'web',request_kind:'new_cloud'}
const base=()=>[...ACCOUNT_SESSION,ok('GET','/v1/me/premium-requests',[])]
const ownedShop={shop_id:'phone-shop-123',name:'Phone Store',role:'owner',plan:'free',is_owner:true}
afterEach(()=>vi.unstubAllGlobals())
async function fill(kind:'new_cloud'|'existing_android') {
  const user=userEvent.setup()
  await screen.findByRole('heading',{name:'Request Premium'})
  if(kind==='new_cloud') await user.click(screen.getByLabelText('A new shop starting on the web'))
  else await waitFor(()=>expect(screen.getByLabelText('Your business')).toHaveValue('phone-shop-123'))
  const shopName=screen.getByLabelText('Shop name')
  await user.clear(shopName); await user.type(shopName,'My web shop')
  const contact=screen.getByLabelText('Contact name')
  await user.clear(contact); await user.type(contact,'Shop owner')
  await user.type(screen.getByLabelText('Phone with country code'),'+919876543210')
  await user.click(screen.getByRole('checkbox'))
  return user
}
for(const kind of ['new_cloud','existing_android'] as const) {
  test(`submits a ${kind} request and does not create a shop`,async()=>{
    const calls=fakeApi([...base(),ok('GET','/v1/shops',[ownedShop]),ok('POST','/v1/me/premium-requests',row,201)])
    renderApp('/request-premium')
    const user=await fill(kind)
    await user.click(screen.getByRole('button',{name:'Send premium request'}))
    expect(await screen.findByText(/Your request was received/)).toBeInTheDocument()
    expect(calls.find(c=>c.method==='POST'&&c.path==='/v1/me/premium-requests')?.body).toMatchObject({request_kind:kind,shop_id:kind==='new_cloud'?null:'phone-shop-123',shop_name:'My web shop',contact_name:'Shop owner',phone:'+919876543210',contact_consent:true})
    expect(calls.some(c=>c.method==='POST'&&c.path==='/v1/shops')).toBe(false)
    expect(localStorage.getItem('storely.premium')).toBeNull()
  })
}
test('a lost response retains the same request ID and payload for retry',async()=>{
  const routes=[...base(),ok('POST','/v1/me/premium-requests',{error:{code:'network',message:'Connection lost'}},503)]
  const calls=fakeApi(routes)
  renderApp('/request-premium')
  const user=await fill('new_cloud')
  await user.click(screen.getByRole('button',{name:'Send premium request'}))
  expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost')
  expect(screen.getByLabelText('Shop name')).toBeDisabled()
  routes[routes.length-1]=ok('POST','/v1/me/premium-requests',row,201)
  await user.click(screen.getByRole('button',{name:'Retry same request'}))
  expect(await screen.findByText(/Your request was received/)).toBeInTheDocument()
  const sent=calls.filter(c=>c.method==='POST'&&c.path==='/v1/me/premium-requests')
  expect(sent).toHaveLength(2)
  expect(sent[1]?.body).toEqual(sent[0]?.body)
})
test('rejects missing consent or malformed contact phone in the form',async()=>{
  fakeApi(base())
  renderApp('/request-premium')
  await screen.findByRole('heading',{name:'Request Premium'})
  expect(screen.getByRole('button',{name:'Send premium request'})).toBeDisabled()
  expect(screen.getByLabelText('Phone with country code')).toHaveAttribute('pattern','\\+[1-9][0-9\\s()-]{7,20}')
})
test('only approved new cloud requests offer confirmed web activation',async()=>{
  const calls=fakeApi([...ACCOUNT_SESSION,ok('GET','/v1/me/premium-requests',[{...row,status:'approved'},{...row,id:'android-request',request_kind:'existing_android',status:'approved',shop_name:'Phone shop'}]),ok('POST','/v1/me/premium-requests/request-id/activate',{...row,status:'activated'}),ok('GET','/v1/shops',[]),ok('GET','/v1/invites/pending',[])])
  renderApp('/request-premium')
  const user=userEvent.setup()
  const activate=await screen.findByRole('button',{name:'Activate new web shop'})
  expect(activate).toBeDisabled()
  await user.click(screen.getByLabelText('Create a new empty cloud shop. I am not transferring an existing Android shop.'))
  await user.click(activate)
  await waitFor(()=>expect(calls.some(c=>c.path==='/v1/me/premium-requests/request-id/activate')).toBe(true))
  expect(calls.find(c=>c.path.endsWith('/activate'))?.body).toEqual({confirm_new_shop:true})
  expect(calls.some(c=>c.path.includes('/android-request/activate'))).toBe(false)
})
test('an owner picks one of their own businesses; there is no shop code field',async()=>{
  localStorage.setItem('storely.shop.u1','shop-bbbb-2222')
  const shops=[{shop_id:'shop-aaaa-1111',name:'First Store',role:'owner',plan:'free',is_owner:true},{shop_id:'shop-bbbb-2222',name:'Second Store',role:'owner',plan:'free',is_owner:true},{shop_id:'shop-cccc-3333',name:'Boss Store',role:'staff',plan:'premium',is_owner:false}]
  const calls=fakeApi([...base(),ok('GET','/v1/shops',shops),ok('POST','/v1/me/premium-requests',{...row,request_kind:'existing_android'},201)])
  renderApp('/request-premium')
  const user=userEvent.setup()
  const picker=await screen.findByLabelText('Your business')
  // The open shop comes first; shops owned by someone else are not offered.
  await waitFor(()=>expect(picker).toHaveValue('shop-bbbb-2222'))
  expect(Array.from((picker as HTMLSelectElement).options).map(o=>o.textContent)).toEqual(['First Store','Second Store'])
  expect(screen.getByLabelText('One of my businesses')).toBeChecked()
  expect(screen.queryByLabelText(/shop code/i)).not.toBeInTheDocument()
  expect(screen.queryByText(/Cloud Backup & Sync/)).not.toBeInTheDocument()
  expect(screen.getByLabelText('Shop name')).toHaveValue('Second Store')
  await user.selectOptions(picker,'shop-aaaa-1111')
  expect(screen.getByLabelText('Shop name')).toHaveValue('First Store')
  const contact=screen.getByLabelText('Contact name')
  await user.clear(contact); await user.type(contact,'Shop owner')
  await user.type(screen.getByLabelText('Phone with country code'),'+919876543210')
  await user.click(screen.getByRole('checkbox'))
  await user.click(screen.getByRole('button',{name:'Send premium request'}))
  expect(await screen.findByText(/Your request was received/)).toBeInTheDocument()
  expect(calls.find(c=>c.method==='POST'&&c.path==='/v1/me/premium-requests')?.body).toMatchObject({request_kind:'existing_android',shop_id:'shop-aaaa-1111',shop_name:'First Store'})
  localStorage.clear()
})
test('an owner with no business can only request a new web shop',async()=>{
  const calls=fakeApi([...base(),ok('GET','/v1/shops',[{shop_id:'boss',name:'Boss Store',role:'staff',plan:'premium',is_owner:false}]),ok('POST','/v1/me/premium-requests',row,201)])
  renderApp('/request-premium')
  await screen.findByText(/You do not own a business yet/)
  expect(screen.getByLabelText('One of my businesses')).toBeDisabled()
  expect(screen.getByLabelText('A new shop starting on the web')).toBeChecked()
  expect(screen.queryByLabelText('Your business')).not.toBeInTheDocument()
  const user=userEvent.setup()
  await user.type(screen.getByLabelText('Shop name'),'My web shop')
  await user.type(screen.getByLabelText('Contact name'),'x')
  await user.type(screen.getByLabelText('Phone with country code'),'+919876543210')
  await user.click(screen.getByRole('checkbox'))
  await user.click(screen.getByRole('button',{name:'Send premium request'}))
  expect(await screen.findByText(/Your request was received/)).toBeInTheDocument()
  expect(calls.find(c=>c.method==='POST'&&c.path==='/v1/me/premium-requests')?.body).toMatchObject({request_kind:'new_cloud',shop_id:null})
})
test('says Premium is per account and does not warn about duplicate shops',async()=>{
  fakeApi([...ACCOUNT_SESSION.filter(r=>r.path!=='/v1/me'),ok('GET','/v1/me',{id:'u1',email:'a@b.c',full_name:'Asha',email_verified:true,premium:{plan:'premium',effective_status:'active',starts_at:null,ends_at:null},owned_businesses:1,business_limit:5}),ok('GET','/v1/me/premium-requests',[]),ok('GET','/v1/shops',[])])
  renderApp('/request-premium')
  expect(await screen.findByText(/Your account already has Premium/)).toBeInTheDocument()
  expect(screen.getByRole('link',{name:'Add business'})).toHaveAttribute('href','/businesses/new')
  expect(screen.getAllByText(/covers all your businesses/).length).toBeGreaterThan(0)
  expect(screen.queryByText(/duplicate/)).not.toBeInTheDocument()
  expect(screen.queryByRole('button',{name:'Send premium request'})).not.toBeInTheDocument()
})
