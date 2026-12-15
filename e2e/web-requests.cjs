const crypto=require('node:crypto')
// Each case uses its own fresh owner: approval grants Premium to the requesting account,
// so a second approval for the same owner would be refused (409 already_premium).
module.exports=async function webRequests({browser,page,call,signup,password,run}) {
  const origin='https://app.storely.localhost'
  const assert=(ok,message)=>{if(!ok) throw new Error(message)}
  const log=message=>process.stdout.write(message+'\n')
  const contexts=[]
  let view=null
  async function ownerSession(label) {
    const email=`platform-${label}-${run}@example.com`
    await signup(email)
    const login=await call('POST','/v1/auth/login',{email,password,client:'mobile'})
    const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1440,height:1100}})
    contexts.push(context)
    const web=await context.request.post(origin+'/v1/auth/login',{headers:{'X-Requested-With':'storely-web'},data:{email,password,client:'web'}})
    assert(web.ok(),'Owner login failed')
    view=await context.newPage()
    return {email,token:login.access_token}
  }
  async function submit(kind,name) {
    await view.goto(origin+'/request-premium')
    if(kind==='new_cloud') await view.getByLabel('A new shop starting on the web').check()
    else {
      await view.getByLabel('One of my businesses').check()
      assert(await view.getByLabel(/shop code/i).count()===0,'Shop code field must be gone')
    }
    await view.getByLabel('Shop name',{exact:true}).fill(name)
    await view.getByLabel('Contact name',{exact:true}).fill('Web fixture owner')
    await view.getByLabel('Phone with country code').fill('+91'+String(1000000000+crypto.randomInt(8000000000)))
    await view.getByLabel('I agree that the Storely team may contact me about this premium request.').check()
    const reply=view.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/v1/me/premium-requests'))
    await view.getByRole('button',{name:'Send premium request',exact:true}).click()
    const response=await reply
    assert(response.status()===201,'Web submit did not succeed')
    const row=await response.json()
    await view.getByText(/Your request was received/).waitFor()
    assert(row.status==='pending'&&row.request_kind===kind,'Wrong request state/kind')
    return row
  }
  async function approve(name,email) {
    await page.goto(origin+'/platform/requests')
    await page.getByRole('button',{name:`Review ${name}`,exact:true}).click()
    const dialog=page.getByRole('dialog')
    await dialog.getByLabel('Decision').selectOption('approved')
    assert((await dialog.getByText(/Premium goes to:/).textContent()).includes(email),'Review did not bind requesting account')
    assert(await dialog.getByLabel(/email/i).count()===0,'Approval must not ask for an email')
    // Reason is optional; saving without one is allowed.
    await dialog.getByRole('button',{name:'Save review',exact:true}).click()
    await dialog.waitFor({state:'hidden'})
    await view.getByRole('button',{name:'Refresh request status',exact:true}).click()
  }
  try {
    const cloudOwner=await ownerSession('web-cloud')
    const cloud=await submit('new_cloud',`Web Request ${run}`)
    const before=(await call('GET','/v1/shops',undefined,cloudOwner.token)).length
    await approve(`Web Request ${run}`,cloudOwner.email)
    const activate=view.getByRole('button',{name:'Activate new web shop',exact:true})
    await activate.waitFor()
    assert(await activate.isDisabled(),'Activation needs explicit confirmation')
    await view.getByLabel('Create a new empty cloud shop. I am not transferring an existing Android shop.').check()
    const activated=view.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith(`/premium-requests/${cloud.id}/activate`))
    await activate.click()
    assert((await activated).ok(),'New cloud activation failed')
    await view.getByLabel('Shop',{exact:true}).waitFor()
    await view.getByLabel('Shop',{exact:true}).selectOption(cloud.local_shop_id)
    await view.locator('.workspace-shop').filter({hasText:`Web Request ${run}`}).waitFor()
    const entitlement=await call('GET',`/v1/shops/${cloud.local_shop_id}/entitlement`,undefined,cloudOwner.token)
    assert(entitlement.web_access&&entitlement.cloud_sync,'Approved web shop did not gain paid access')
    await call('POST',`/v1/me/premium-requests/${cloud.id}/activate`,{confirm_new_shop:true},cloudOwner.token)
    assert((await call('GET','/v1/shops',undefined,cloudOwner.token)).length===before+1,'Replay duplicated cloud shop')
    await view.screenshot({path:'/shots/web-request-activated.png',fullPage:true})
    log('PASS web form -> pending admin queue -> requester-bound approval -> explicit new-shop activation -> paid workspace')
    const phoneOwner=await ownerSession('web-existing')
    const businessId=`platform-android-${run}`
    await call('POST','/v1/shops',{shop_id:businessId,name:`Web Android ${run}`},phoneOwner.token)
    const existing=await submit('existing_android',`Web Android ${run}`)
    assert(existing.local_shop_id===businessId,'Request is not for the owned business')
    await approve(`Web Android ${run}`,phoneOwner.email)
    await view.getByText('Premium is on for your account. It covers all your businesses.').waitFor()
    assert(await view.getByRole('button',{name:'Activate new web shop',exact:true}).count()===0,'An existing business needs no activation')
    const upgraded=await call('GET',`/v1/shops/${businessId}/entitlement`,undefined,phoneOwner.token)
    assert(upgraded.web_access&&upgraded.cloud_sync,'Owned business did not follow account Premium')
    await view.screenshot({path:'/shots/web-request-existing-approved.png',fullPage:true})
    log('PASS web request for an owned business: requester-bound approval upgrades it with no shop code or claim')
  } catch(e) {if(view) await view.screenshot({path:'/shots/web-request-failure.png',fullPage:true});throw e}
  finally {for(const c of contexts) await c.close()}
}
