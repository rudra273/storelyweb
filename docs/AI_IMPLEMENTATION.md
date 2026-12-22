# Storely Assist | Web implementation plan

**Planning only.** Web owns W0–W7. Read the [orchestration plan, contract and F01–F09 fixtures](../../Storely/docs/AI_ORCHESTRATION.md), [web wording guide](naming.md) and [API plan](../../storelyapi/docs/AI_IMPLEMENTATION.md).

Deliver two distinct experiences in the existing React application. **Merchant Assist** helps the signed-in user work inside one active shop. **Developer AI management** controls providers, plans, usage and releases across Storely. Never grant platform access based on a shop role.

## W0 · Prepare the two work areas

| Proposed surface | Existing integration point | Responsibility |
|---|---|---|
| `/assist` and contextual panel | `src/App.tsx`, `src/navigation.ts`, `src/components/layout/AppLayout.tsx` | Merchant help, stock lookup, business questions and entry to eligible workflows |
| `/billing/new` | `src/billing/NewBill.tsx`, `src/billing/checkout/` | Voice and typed edits, visible cart, current server preview and manual confirmation |
| Items and `/purchases/new` | `src/products/ProductsPage.tsx`, `src/purchases/PurchaseWorkspace.tsx`, `src/purchases/composer/` | Upload, evidence, mapping, existing staged review and save |
| Reports | `src/reports/queries.ts`, `periods.ts`, `usePeriod.ts` in the same directory | Explain the active period and link evidence back to the source report |
| `/platform/ai` and child views | `src/platform/PlatformLayout.tsx`, `src/App.tsx` inside `PlatformGate` | Developer-only configuration and oversight |

Before endpoint availability, prepare fixture-backed screen states, reducers, role tests and accessibility flows. Keep merchant code under a proposed `src/assist/` and developer code under `src/platform/ai/`. These two work packages can proceed in parallel. One web owner integrates routes, shared query helpers, headers and generated files.

Coordinate `make openapi` from the sibling API on the agreed revision. It overwrites this repo's `openapi.json`. Review for unrelated changes. Run `make api-types` and `make api-types-check` here. Use generated `src/api/schema.d.ts` and the agreed event schema. Bind queries to `src/api/client.ts`. Never hand-maintain a competing wire type or store provider keys in browser configuration.

## W1 · Merchant workspace and access

- Add a discoverable Assist destination and context-aware actions on the existing pages. Keep the active bill or receipt visible beside the conversation. Opening Assist does not start a paid task. Clear history on logout, role loss and shop switch. Scope query caches to the authenticated user, active shop and capability state. Never share platform and merchant caches.
- Combine `src/permissions.ts`, `src/shops/ShopGate.tsx`, `src/subscriptions/AccessProvider.tsx`, `RequireWritable` and the API's current access response. Preserve role guards and disabled/loading/error states on direct navigation. A stale entitlement cannot authorize a write.
- Free web remains read-only. Offer typed questions over permitted cloud information only after the narrow read-only POST exception is proven. Hide write controls and prevent uploads, voice billing and draft creation. Show a precise availability message if this route is disabled. Share the Free owner's daily one-or-two trial allowance with Android. Show the next midnight IST reset from server data. Do not use browser storage to count trials.
- Premium owners/admins can access permitted billing, scans, reports and general Q&A. Staff see permitted product, help and catalog billing actions only. Test that supplier/cost data never reaches staff through API payloads, autocomplete, rendered text, exports or client caches. Developer access does not confer merchant rights.

## W2 · Developer AI management

Add an **AI management** link to the existing platform navigation and nest all views under `PlatformGate`. Preserve `/v1/platform/access`, verified developer provisioning and the existing fresh MFA sign-in flow. Pair with A2. Every read, probe and policy action also requires API authorization. Do not add an alternate shop-admin route.

| Screen under `/platform/ai` | Controls and evidence |
|---|---|
| Overview | Current policy version, affected environment, enabled tasks, spend today and month-to-date, active voice sessions, queued pages, errors, quota denials and emergency pause |
| Providers | Google AI Studio and OpenRouter status, secret alias and rotation date, approved upstreams, model capabilities, last check, bounded synthetic connectivity probe and operator rotation instructions. No raw secrets or arbitrary endpoint field. |
| Routing | Task × plan × channel × language rules, approved model and provider, fallback, release percentage and route preview. Show unsupported combinations and whether the required tool or modality is available. |
| Plans and limits | Free shared trial count restricted to 1 or 2, fixed IST reset, no carryover, Premium allowances, session duration, turns, photo count, tokens, concurrency and account/provider/global budgets |
| Usage and cost | Date range, plan, model, provider and task filters. Show metered audio seconds, tokens, pages, costs, retries, refunds, timeouts, p50/p95 and budget use. Distinguish measured amounts from estimates and provider fees. No raw audio, prompts, receipts or private sales. |
| Releases and audit | Draft versus active diff, validation findings, impact preview, reason, operator, time, previous version, publishing, scoped stop/resume, rollback and sanitized history. Link to the existing platform audit experience. |

**Publish workflow.** Load a versioned policy. Edit a local draft. Ask the API to validate and preview example Free web, Free Android and Premium routes with synthetic inputs. Show affected tasks, fallback restrictions, safety warnings and estimated cost changes. Require explicit confirmation and reason before publish. Pass the request key and expected version. On 409 reload and compare rather than overwriting. On a lost response read current policy and audit before retry. Show an acknowledged active version only after the server accepts it. A rollback creates a new audited version. Test two operators editing concurrently, revoked developer access, invalid secret reference, emergency stop, accidental test routing and provider failures. A stopped provider must never cause a hidden reroute to unapproved endpoints.

## W3 · Typed live checkout

1. Reuse `NewBill.tsx`, `checkout/cart.ts`, `quantity.ts` and `invoiceDraftStore.ts`. Bind session and pending choices to one invoice draft. Preserve current cross-tab locking, draft ownership, persisted attempt recovery and handoff. Never replace a pending submitted request.
2. Run voice, typed commands, barcode events and taps through one ordered editor. Apply only complete operations with matching draft IDs and revisions. Deduplicate operation IDs, preserve manual edits, show unresolved lines separately and offer Undo. If persistence fails, indicate the draft is unsaved and reconcile before acknowledgement.
3. Send the changed cart to the existing `POST /v1/shops/{shop_id}/bills/preview`. Cancel or ignore superseded previews. While recalculating show pending totals and block finalization. Never use AI arithmetic, the previous preview or a browser-generated total as authority. A changed party, price, tax rule or stock warning renews review.
4. “Done” and “UPI” open the ordinary review with a proposed method. The merchant checks receipt of funds, then uses the existing create flow once. On timeout, recover the existing attempt. No automatic sharing, sending or charge. Verify F01–F03 with a second tab and delayed server responses.

## W4 · Browser voice

The current `deployment/vercel-config.ts`, `docker/Caddyfile` and `docker/Caddyfile.platform` deny microphone and camera, and restrict connections to self. Review the merchant deployment headers and `deployment/vercel-config.test.ts`. Permit microphone only for the intended first-party merchant surface when enabled. Keep unrelated restrictions and developer-only deployments locked down. Use file selection for scans without enabling camera. Verify effective headers on the deployed document, including SPA navigation.

Test a real WebSocket upgrade through staging. If the web proxy cannot carry it, explicitly allow only the approved Storely WSS host and validate the browser Origin server-side. Use the one-use first-frame ticket. Never include bearer credentials in URLs or use the mobile sync socket. Keep text available if the mic is denied or the stream fails. Stop recording and audio playback on pause, background, route exit, logout, switch, revocation or expiry. Test interruption, keyboard fallback and reconnect without replay.

## W5 · Web answers and analysis

Provide English, Hindi and Hinglish input and localized replies. Separate Storely help, general knowledge and scoped business questions. Align period selection with existing report controls. Display exact figures from a structured evidence payload with range, source, as-of time, missing-cost and sync warnings, and links to filtered reports. Web is cloud-only. For Free shops explain that phone-only data beyond the sync cap may be absent. Never imply the browser read the phone. Do not render unsanitized model HTML or arbitrary action URLs.

## W6 · Photos and review

Allow authorized writable users to select or drop 1–5 images. Show order, upload progress, expiry, retry, cancellation, draft recovery and recognition failures. Coordinate scoped upload destinations and preview CSP with A6. Separate item-only creation from receipt intake. Show page evidence beside editable fields, preserve review edits on rescan and explicitly resolve duplicate holds, missing values, SKU collisions and packs. Keep unfinished drafts. Route through the existing purchase composer and normal confirmation with its request key. Never infer payment or receive stock from a label. Test Android/web duplicate submissions before enabling receipt posting.

## W7 · Validation and release

Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` and `make api-types-check`. Add role-matrix and component tests for all four merchant surfaces and developer controls. Coordinate isolated browser runs for `make e2e-invoice-locks`, `make e2e-invoice-recovery` and the API's `make test-platform-console` with appropriate fixtures. Add F01–F09 browser coverage including blocked mic, read-only POST denial, stale policy, developer MFA expiry, reconnect and daily reset. Verify keyboard use, focus restoration, accessible live updates and long Hindi strings.

Ship platform visibility and emergency controls first. Independently gate merchant chat, voice, reports and scan intake. Report schema revision, routes, role coverage, effective headers, provider stop evidence and outstanding limitations to the integration lead. Normal billing must still work with every AI feature disabled.

### Voice pilot deployment checks

The checkout document at `/billing/new` requests first-party microphone access. Other entry documents keep the microphone disabled. On browsers that report a blocked permissions policy after client-side navigation, use the checkout reload link once the draft is saved. Validate both direct and in-app navigation under HTTPS before enabling voice. Camera access stays disabled.

By default the browser opens WSS on the current host. The reverse proxy must carry upgrades for `/v1/shops/{shop_id}/ai/live`. On Vercel, set the public build variable `VITE_STORELY_VOICE_ORIGIN` to the WSS origin matching `STORELY_API_ORIGIN` when using direct sockets. Include the exact HTTPS merchant origin in the API origin allowlist. Do not put credentials, paths or query parameters in either origin. Check deployed CSP, Permissions-Policy and ticket redemption in staging.

Use test data only. Check permission denial, microphone disconnection, hidden tab, interrupting playback with Skip reply, and a manually changed cart while a voice proposal is pending. Confirm that ending a session releases the microphone and that an interrupted instruction is never automatically replayed.
