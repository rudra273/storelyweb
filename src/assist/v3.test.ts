import { expect, test } from 'vitest'
import analyst from './fixtures/v3/cases/analyst.json'
import biller from './fixtures/v3/cases/biller.json'
import messages from './fixtures/v3/cases/messages.json'
import matching from './fixtures/v3/cases/matching.json'
import { valid, validArguments, type MessageName } from './contractSupport'
import { readAccess, readChatReply, readCorrection, readSpokenCustomer, readLiveMessage, readProposal, readSessionReply } from './v3'

// What the page receives. It never receives the other messages, so it has no check for them.
const readers: Partial<Record<MessageName, (value: unknown) => unknown>> = {
  access: readAccess, chat_reply: readChatReply, session_reply: readSessionReply, live_from_server: readLiveMessage,
}

test.each(messages.cases.map(c => [c.id, c] as const))('refuses %s', (_, { schema, message }) => {
  expect(valid(schema as MessageName, message)).toBe(false)
  const read = readers[schema as MessageName]
  if (read) expect(() => read(message)).toThrow()
})

test('accepts the valid messages', () => {
  for (const { schema, message } of messages.valid) {
    expect(valid(schema as MessageName, message)).toBe(true)
    const read = readers[schema as MessageName]
    if (read) expect(read(message)).toEqual(message)
  }
})

test('reads every server message of the shared cases as the schema does', () => {
  const live = biller.cases.flatMap(c => c.script.filter(s => s.from === 'server').map(s => s.message))
  const replies = analyst.cases.flatMap(c => ('exchanges' in c ? c.exchanges : []) as { reply?: unknown }[]).flatMap(e => e.reply ?? [])
  expect(live.length).toBeGreaterThan(20)
  expect(replies.length).toBeGreaterThan(10)
  for (const [name, list] of [['live_from_server', live], ['chat_reply', replies]] as const) for (const message of list) {
    expect(valid(name, message)).toBe(true)
    expect(readers[name]!(message)).toEqual(message)
    // One unknown field is enough to refuse a message, here and in the schema.
    expect(valid(name, { ...message as object, model: 'x' })).toBe(false)
    expect(() => readers[name]!({ ...message as object, model: 'x' })).toThrow()
  }
})

test('checks the Biller tools as tools.json does', () => {
  const good = { items: [{ mention: 'aloo', quantity: '2', unit: 'kg', names: ['potato'] }], customer_name: 'Ramesh' }
  const calls: [string, unknown][] = [
    ...matching.cases.map((c): [string, unknown] => ['propose_bill', { items: [c.item] }]),
    ['propose_bill', good], ['propose_bill', { items: [] }], ['propose_bill', { ...good, price: '1' }],
    ['propose_bill', { items: [{ mention: 'milk', quantity: '0', unit: 'pack' }] }], ['propose_bill', { items: [{ mention: 'milk', quantity: '1', unit: 'litre' }] }],
    ['correct_bill_item', { ref: 'v1', action: 'set_quantity', quantity: '3' }], ['correct_bill_item', { ref: 'v1', action: 'remove' }],
    ['correct_bill_item', { ref: 'h1', action: 'remove' }], ['correct_bill_item', { ref: 'v1', action: 'set_quantity' }],
    ['correct_bill_item', { ref: 'v1', action: 'remove', quantity: '3' }], ['correct_bill_item', { ref: 'v1', action: 'set_price', quantity: '3' }],
    ['set_bill_customer', { customer_name: 'Ramesh' }], ['set_bill_customer', { customer_name: '' }], ['set_bill_customer', {}], ['set_bill_customer', { customer_name: 'Ramesh', phone: '1' }],
  ]
  for (const [tool, input] of calls) {
    const read = () => (tool === 'propose_bill' ? readProposal : tool === 'set_bill_customer' ? readSpokenCustomer : readCorrection)(input)
    if (validArguments(tool, input)) expect(read()).toEqual(input)
    else expect(read).toThrow()
  }
})
