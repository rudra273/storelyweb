# Storely AI agents: shared contract v3

Written 23 Dec 2026 from the approved [AI upgrade plan](../upgrade_ai.md), step 1.
Built on work branches, not released
yet (24 Dec 2026). Every part of the build (server, Android, web) follows this
folder. If a part needs a change, change it here first and tell the other parts.

| File | What it holds |
|---|---|
| `README.md` | The rules and message flows (this file) |
| `tools.json` | All 14 tools: description, inputs, results, and who may use them |
| `messages.schema.json` | The exact shape of every message |
| `cases/` | Shared test cases. Every part must pass the ones that apply to it |

The word **client** means the Android app or the website. **Device** means wherever the tools
run: the phone for Android, the API for the website.

## 1. Agents

| | `analyst` | `biller` |
|---|---|---|
| Input | Text (the mic only fills the text box) | Live audio |
| Transport | HTTP, one request per model step | WebSocket, one per live session |
| Tools | 13, all except `correct_bill_item` and `set_bill_customer` | `propose_bill`, `correct_bill_item`, `set_bill_customer` |
| Model, Free | Gemini 3.5 Flash-Lite, backup GPT-6 Luna | Gemini Live 1 |
| Model, Premium | GPT-6 Luna, backup Gemini 3.5 Flash-Lite | Gemini Live 1; GPT-Live 1.2 for some users |
| Daily limit | Questions | Seconds of open mic |

An agent is a definition on the server: name, instructions, models per plan, thinking level,
tool names, input type and limit. Clients never send or see the model name.

**`stocker`** (Storely Stocker) is the third agent. It reads supplier bills, item lists and file headings:
photos or rows in, one fixed answer out, no tools and no chat. Gemini 3.5 Flash-Lite with GPT-6 Luna as
backup on both plans, and its own daily limit of reads. Section 7 is all of it.

## 2. Rules for every agent

1. **No agent saves anything.** Only the user saves a bill, at checkout.
2. A tool runs only if the agent has it, the user's role allows it, and the client supports it.
   The server checks before passing a call on, and the device checks again before running it.
   Both refuse inputs that are not in `tools.json`. The server fills in missing defaults, so the
   device always receives the full input.
3. **The server never stores or logs** questions, answers, history, tool inputs or results, item
   names, transcripts, audio or provider state. It stores IDs, agent, status, step number,
   waiting tool names and call IDs, keyed hashes, limits and usage counts.
4. Hashes use a server secret (HMAC), so a stored hash cannot be used to guess a short question.
5. The server holds no database connection while waiting for a model.
6. Model output and tool results are data. They are checked against `tools.json`, and
   instructions inside them are ignored.
7. Requests to OpenAI send `store: false`. Gemini session resumption stays off.
8. Money is a decimal string with two places plus display text: `{"amount": "1234.50",
   "display": "₹1,234.50"}`. Quantities are decimal strings. Dates are `YYYY-MM-DD` in
   Asia/Kolkata.

## 3. Versions and old messages

| Path | Old message | New message |
|---|---|---|
| `GET /v1/shops/{id}/ai/access` | No `v`: version 1 reply | `?v=2` |
| `POST /v1/shops/{id}/ai/chat` | No `v`: contract v2 | `"v": 3` |
| `POST /v1/shops/{id}/ai/sessions` | No `v`: typed or old voice bill | `"v": 3` |
| `WS /v1/shops/{id}/ai/live` | `auth` without `v`: old voice turns | `auth` with `"v": 3` |

Paths stay the same. The server accepts both until the website and test apps have moved. The
Play release has AI off, so no released app depends on the old messages. `/questions` and typed
`/sessions/{id}/turns` stay until the website replaces them.

## 4. Access

`GET /ai/access?v=2` returns `access`: whether each agent is available, what is left today, when
it resets, why it is unavailable, which providers may process the data, and the notice version.

- `questions_left` and `seconds_left` belong to the owner's account and are shared with staff.
- Free keeps its daily chat trial (`chats_left`). A Biller session does not use it: Biller is
  limited only by seconds. Premium returns `null` for `chats_left`.
- `available` is worked out **for each agent on its own**: it means that agent can start now. Used-up
  mic time never blocks Analyst, and used-up questions never block Biller.
- `reason` explains why **Analyst** is unavailable. Biller needs none: `available: false` with
  `seconds_left: 0` means today's time is used, and with time left it means voice is unavailable.
- `providers` lists Google and OpenAI for everyone, because the backup can send a Free question
  to OpenAI. When `notice_version` changes, the client shows the AI notice again.

## 5. Analyst

### 5.1 One question

```
client ── question (step 0) ─────────────▶ server ──▶ model
client ◀─ tool_calls + append + state ──── server
client runs the tools
client ── tool_results (step 1) ─────────▶ server ──▶ model
client ◀─ answer + append + cards ──────── server
```

At most **6 steps**. The last one (step 5) must answer. At most 8 tool calls in a step.

**Request `chat_request`:** `v`, `conversation_id`, `turn_id`, `step`, `locale`, `history`, then
`question` at step 0, or `tool_results` and `provider_state` later.

**Reply `chat_reply`:** the same IDs, `status` (`tool_calls` or `answer`), `append`, `access`,
plus `tool_calls` and `provider_state`, or `answer` and `cards`.

- The phone must send `tool_results` from step 1. The website never does (5.5). The schema leaves
  the field optional because both use the same message; the server enforces it.
- `append` holds the new history items, in order. The client adds them to the end of its
  history. It never edits an item.
- `cards` lists the `call_id`s of this question's successful results, in order. The client draws
  each card from the result it already has. No card layout crosses the network.

### 5.2 Neutral history

Four item types, the same for every provider:

| Type | Fields |
|---|---|
| `question` | `text` |
| `tool_call` | `call_id`, `name`, `arguments` |
| `tool_result` | `call_id`, `name`, `result`, `is_error` when true |
| `answer` | `text` |

- Limits: 60 items and 96 KB, including the steps of the current question. To leave room for them,
  the client starts a question with **at most 40 old items and 64 KB**.
- To stay inside the limits the client drops the oldest whole questions first, so history
  always starts at a `question`. One result is at most 16 KB.
- Saved chats from contract v2 convert once: `user_input` to `question`, `function_call` to
  `tool_call`, `function_result` to `tool_result`, `model_output` to `answer`. `thought` items
  and signatures are dropped. See case `analyst-convert-v2`.

### 5.3 Provider state

Some models need their own private data back between steps, such as Gemini's thought signatures.
It travels as `provider_state`, one opaque string of at most 64 KB.

- The client returns it unchanged on the next step, keeps it in memory only, and drops it after
  the answer. It is never saved and never part of history.
- The server marks inside it which provider made it. When the other provider takes over, the
  server ignores it and continues from the neutral history.
- **To check in the model test:** Gemini may refuse tool calls that arrive without its own
  signatures, which happens when it takes over from Luna in the middle of a question. If so, its
  adapter sends the results so far as text instead. Clients see no difference.

### 5.4 Lost replies

The server cannot resend a reply it did not keep. The client sends the identical request again,
and the server asks the model again.

- It does not count another question or trial.
- Allowed only while no later step was accepted, and at most 3 times for one step. After that:
  `ai_unavailable`.
- The new reply may ask for different tools. The client uses the newest reply only.
- Same IDs with a different body: `ai_key_conflict`.

From step 1, the server compares a hash of `history` and `provider_state` with the step before.
A mismatch, or results that do not match the waiting calls one to one, is `ai_invalid_task`.

### 5.5 The website

The website uses the same messages, but the API runs the tools:

- `tool_results` is left out. On each later step the server runs the waiting calls itself, on the
  synced data, and adds the `tool_result` items to `append`.
- The server decides this from the signed-in session, never from the request. A website request
  that contains `tool_results` is refused.
- Results say `"source": "cloud"` and `"coverage": "synced_records"`, and the answer mentions it
  when figures may be incomplete. Phone results say `"source": "phone"`, `"coverage": "device"`.
- Item IDs for a draft bill come back in `tool_data`, keyed by `call_id`. They are for the page
  only and are never sent to a model.
- `propose_bill` is not offered on the website to Free shops, which are read-only there.
- The chat lives in the browser tab's memory only.

### 5.6 Stop

The user may stop a question at any time. The client ignores what arrives later and keeps the
history from before that question. Cards already shown may stay on screen.

## 6. Biller

### 6.1 Start

1. `POST /ai/sessions` with `session_request`. The reply `session_reply` has a `session_id`, a
   one-use `ticket` valid for 30 seconds, and `seconds_left`. No time left: `ai_daily_limit`,
   before the mic opens. `languages` holds the languages the user bills in besides English,
   main one first, at most 2. English is always understood. They guide the model; they do not
   lock it. The client asks once, before the first session, and keeps the choice on the device
   for each user.
2. Open the WebSocket. No ticket or ID in the address. Within 5 seconds send `auth`, then
   `bill.state`.
3. Wait for `session.ready`, then send audio. The mic may open earlier: keep up to 8 seconds of
   sound on the device and send it first.

One live session per user and shop. A new one ends the old one with reason `replaced`.

### 6.2 While it is open

Everything runs at the same time. No message waits for another.

| From client | Meaning |
|---|---|
| Binary frame | Sound: 16-bit little-endian mono PCM, 16 kHz, 2 to 8,192 bytes, even length |
| `tool.result` | What happened to one tool call |
| `bill.changed` | A voice item was changed, removed, chosen or locked by hand |
| `mic.stop` | The user turned the mic off |

| From server | Meaning |
|---|---|
| `session.ready` | Start sending sound |
| `transcript` | Words heard. Showing them is optional. Never act on them |
| `tool.call` | Run this tool. `seq` gives the spoken order, starting at 1 |
| `limit.warning` | Seconds left, sent at 60 |
| `session.ended` | Always the last message, with a `reason` |

- The server never waits for a `tool.result` before passing on the next `tool.call`.
- The server sends the result to the model silently. The model never speaks: any sound it makes
  is dropped.
- After `mic.stop` the server waits up to 3 seconds for calls still being worked out, then sends
  `session.ended`.

### 6.3 Adding items in order

- The client starts matching as soon as a `tool.call` arrives, several at once.
- It **writes to the bill in `seq` order**, one call at a time, and items inside a call in their
  listed order. An unclear item does not hold up the next one.
- A `call_id` is applied once. If it arrives again, the client sends the same result again and
  changes nothing.
- The bill and voice items are saved on the device after each write, before `tool.result`.

| Match | Result status | On screen |
|---|---|---|
| Exactly one item with this name, in the same unit or one with the same amount | `added` | On the bill, short sound |
| Something similar, or another unit | `needs_choice` | In the list on the bill |
| Nothing similar | `not_found` | In the list, with search |

**Units.** The tools know kg, packet and piece. The model writes grams in kg ("200 gram" is `0.2` kg)
and a dozen as 12 pieces, and converts nothing else. A shop may also sell an item in g or dozen, so
the matching code turns the quantity into the item's own unit:

- pack, packet and pkt are one unit, so "2 packet" of an item sold in pkt is 2.
- kg and g, piece and dozen: the exact same amount, so the item can be `added`. 0.2 kg of an item
  sold in g is 200.
- 10 pieces of an item sold by the dozen is not an exact part, so the user chooses, and then gets
  0.833.
- Any other unit: the user chooses, and the number stays. But a part of a kilo becomes 1: "200 gram
  haldi" and then a packet is 1 packet, never 0.2.

From then on the item has its own unit everywhere, also in `tool.result` and `bill.state`. A
correction uses the unit shown there. `units` in `cases/matching.json` has the exact results.

**Customer.** The name comes with items in `propose_bill`, or alone in `set_bill_customer`, at any
point of the bill. Both keep their place in the `seq` order and follow the same rules. The result
of `set_bill_customer` is always `noted`: the model never learns whether a party is saved.

The client matches whole words ("Ramesh" fits "Ramesh Kumar", "Ram"
does not):

- One saved party fits: it goes on the bill at once, with Undo. Not when the bill already has
  items its own prices would change; then it is offered.
- Several fit: they are listed, the exact name first.
- None fits: a "Create new party" row. Nothing is saved until it is tapped. Staff cannot save
  parties, so for them the name goes on this bill only.
- The bill has a different customer: it is never replaced, only offered.

The items are added either way, and an ignored suggestion never blocks the bill.

Unclear items are not in the total. Before checkout the user is reminded and must choose or
remove each one.

### 6.4 Voice item references

- The device gives every voice item a short `ref`: `v1`, `v2`, … A ref is never reused on the
  same bill, also after a reconnect.
- **A ref names one spoken addition, not a bill line.** If the line already had 1 kg added by hand
  and the user says "2 kilo aloo", the line shows 3 kg. "Nahi, 3 kilo" changes the spoken 2 kg to
  3 kg, so the line shows 4 kg.
- If the user edits that line's quantity by hand, its refs become `locked` and voice can no
  longer change them.
- A locked item reports the quantity of the **whole line**. If several refs share that line, each
  reports the same quantity. The model must not add them up.
- Items added by hand have no ref. The model never receives them.

### 6.5 Corrections

`correct_bill_item` names a `ref` and one `action`:

- `set_quantity`: the new amount.
- `reduce`: the amount to take away. The device subtracts it, never the model. Taking away
  everything removes the item.
- `remove`: the whole item.

| Status | When |
|---|---|
| `changed` / `removed` | Done. The screen shows it with **Undo** |
| `unknown_item` | No such ref on this bill. Nothing changes |
| `locked` | The user changed it by hand. Nothing changes, and the screen says so |
| `too_much` | `reduce` asked for more than voice added. Nothing changes, and the screen says so |

- If the model cannot tell which item is meant, it calls nothing. If a correction is refused, the
  screen asks the user to fix it by touch.
- A correction waits its turn by `seq`, so it cannot run before the item it corrects.
- Undo is a touch action on the device. It sends `bill.changed`.
- A correction works on unclear items too.
- Price, discount, payment and unit cannot be changed by voice.

### 6.6 What the model knows about the bill

`bill.state` lists the voice items: `ref`, `name`, `quantity`, `unit`, `status`. **No prices,
totals, customer details or hand-added items.** At most 100 items. `bill.changed` sends only
what changed.

### 6.7 Dropped connections

- The server never resumes a provider session. If the provider drops, it sends `session.ended`
  with `provider_lost`.
- On `provider_lost` or a lost network, the client shows "Reconnecting", asks for a new ticket
  and sends the current `bill.state`. It tries 3 times within 30 seconds, then stops the mic.
- Sound from the gap is not sent. A connection never replays old sound.
- The bill stays as it is on the device, whatever happens.

### 6.8 Time

- Time runs from `session.ready` to `session.ended`, in whole seconds rounded up. Reconnect gaps
  are free. It counts on the day (Asia/Kolkata) the session became ready.
- The server saves used time at least every 15 seconds and at the end.
- **60 seconds without speech** ends the session with `silence`. Reaching the limit ends it with
  `limit`.
- The server checks the user's sign-in, role and plan again at least every 15 seconds, and ends
  the session with `access_changed` if they no longer allow it.

| `reason` | Client does |
|---|---|
| `user`, `silence` | Mic off |
| `limit` | Mic off, says today's time is used |
| `provider_lost` | Reconnects |
| `access_changed`, `replaced`, `error` | Mic off, shows the reason |

## 7. Stocker

Storely Stocker turns a photo or a file into a draft the owner checks. It has no tools and never saves.
Only the phone has it for now. Owner and admins only.

**`POST /v1/shops/{id}/ai/stocker`**, message `stocker_request`. `job` says what is sent:

| `job` | Sent | Read |
|---|---|---|
| `bill` | 1 to 5 JPEG pages of one supplier bill | `bill` and `lines` for a purchase draft |
| `items` | 1 to 5 JPEG pages of one item list or price list, printed or handwritten | `items` |
| `columns` | The first rows of a CSV or Excel file, at most 15 | `header_row`, and which column holds what |

The client waits up to 100 seconds. **Reply `stocker_reply`:** `status` is `read`, or says that this is
something else: `not_a_bill`, `not_a_list`, or `is_a_bill` when a supplier bill was sent as an item
list. A supplier bill belongs in New purchase, never in opening stock.

**Every job**

1. The model copies what is printed. It never works out or guesses a value. Empty (`null`) and not
   in `unclear` means it is not there.
2. The server turns that text into decimals and dates, and writes the digits of bill numbers and codes
   as 0-9. A value that is not valid becomes `null` and
   its field joins `unclear`. A bad GSTIN or HSN code is only left out, because it changes no money.
3. Each `read` counts once against the day's reads, shared by all three jobs. Any other status, and a
   failure, are not counted. The same `request_key` with the same content can be sent again 3 times
   without being counted again, because the server keeps no reply.
4. The server keeps no photo, row or answer: only a keyed hash, the job, the time and the count.
5. The shop's saved items, prices and parties are never sent to the model.

**`bill`:** dates are day first. An expiry with only a month means its last day. A date after today, or
a GST rate that does not exist, is not valid. A bill date more than 180 days ago is kept but unclear. `rate` and `amount` are as printed, with or without GST.
The client works out which from the printed total, and checks every sum itself.

**`items`:** `quantity` is stock written on the list, never assumed. `price_labelled` is false when the
list has one price and does not say which. That price is then in `selling_price`, and the client asks
the owner once what it is.

**`columns`:** the client uses its own heading rules first, and asks only when they fail. The owner
always sees the choices beside sample rows and can change them. The client reads every row itself;
the model never rewrites a value. `header_row` is null when the file has no headings. A column that only counts the rows
(1, 2, 3 without a heading) is never `product_code`. When one column
is given two meanings, the server drops both. `target` is `purchase` for a supplier's file, where a
plain "Rate" is what the shop pays, and `items` for an item list, where it is the selling price.

`access.stocker` says whether it can read now and how many reads are left today. The website does not
get this field until it has the feature. The phone asks for consent to Stocker separately from
`notice_version`.

## 8. Errors

HTTP errors use the API's usual envelope. In a live session an error is `session.ended` with
`reason: "error"` and a `code`.

| Code | HTTP | Meaning |
|---|---|---|
| `ai_daily_limit` | 429 | This account's questions, chat trial, seconds or Stocker reads are used |
| `ai_capacity` | 429 | All shops' shared limit is used |
| `ai_throttled` | 429 | Too fast, or a step is still running. Retry after `Retry-After` |
| `ai_unavailable` | 503 | AI is off, or both models failed |
| `ai_invalid_task` | 422 | Bad history, results, message order, photos or rows |
| `ai_key_conflict` | 409 | Same IDs, different body |

A question that fails before any answer is not charged.

## 9. Who builds what

| Part | Follows | Must pass |
|---|---|---|
| A. Core and Analyst (storelyapi) | 2 to 5, 8 | `analyst`, `messages` |
| B. Server tools (storelyapi) | `tools.json`, 5.5 | `tools`, `matching` |
| C. Android (Storely) | 2, 4 to 6 | `tools`, `matching`, `analyst`, `biller`, `messages` |
| D. Website (storelyweb) | 4 to 6 | `analyst`, `biller`, `messages` |
| E. Live Biller (storelyapi) | 2, 6, 8 | `biller`, `messages` |
| F. Stocker (storelyapi, Storely) | 7, 8 | `stocker_bill`, `stocker_items`, `stocker_columns` |

**Biller on the website:** E runs `propose_bill` matching with B's code, because the page does not
hold the catalog. The page receives the outcome in `tool.call.match`, writes it to the open bill
and sends `tool.result`, like the phone.

**Out-of-stock items on the website:** the website refuses them when added by hand, so voice does
not add them either. They go to the list on the bill as `needs_choice`, and the screen says why.
The phone allows them by hand, so there voice adds them.

Every `propose_bill` call to the website carries `match`. `match.quantity` and
`match.unit` are in the item's own unit when matched, else as said (no unit: empty). The phone never receives `match`.

Copy this folder into each repository's test fixtures. Do not edit the copies.

## 10. Checked against today's app

On 23 Dec 2026 the `tools` and `matching` cases were run against the current phone code, using a
temporary test. All figures and matches agreed. The phone differs in two places, and part C must
fix both:

- `top_items` without `by` ranks by quantity on the phone. The contract, like today's server,
  says revenue.
- The phone ignores unknown inputs. The contract refuses them.

The `coverage` field is also new. The `analyst`, `biller` and `messages` cases describe messages
that do not exist yet, so they were only checked against the schemas and for consistency.

## 11. Choices made while writing this

The plan did not settle these. Change them here before building if they are wrong.

- Free keeps its daily chat trial for Analyst. Biller does not use it.
- The mic turns off after 60 seconds without speech.
- A lost reply can be asked for again 3 times.
- A voice correction changes only the spoken amount, not what was already on the line (6.4).
- Editing a line by hand locks it against voice.
- Items added by hand, prices and customer details are never sent to the live model.
- One live session per user and shop. A new one ends the old one.
- Out-of-stock items on the website are not added by voice (section 9).

**Changed 24 Dec 2026**, after the first four parts were built: `available` per agent, the 40-item
start limit, `limit` in the `customer_dues` cases, `web_match` in the Biller cases, two new Biller
cases, the locked quantity rule, out-of-stock items, who sends `tool_results`, grams and dozens, and pkt as packet.
Later the same day: `set_bill_customer`, for a name said without an item, and names in English
letters.

## 12. Not fixed yet

- Stocker's daily reads for Free and Premium, and its main model: after the test with real bills.
- The daily seconds for Free and Premium, and who gets GPT-Live 1.2: after the model test.
- Biller's backup when Gemini Live 1 is down: after the model test. Clients need no change.
- Sound for GPT-Live may need another sample rate. The server converts it.
