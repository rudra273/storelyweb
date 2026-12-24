import schema from './fixtures/v3/messages.schema.json'
import tools from './fixtures/v3/tools.json'

// Test support only. Checks a value against the contract's own JSON Schema, with the
// keywords the contract uses. An unknown keyword fails, so a new one is noticed.
type Schema = Record<string, unknown>
const NOTES = new Set(['description', 'default', 'title', '$schema', '$defs'])
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const isObject = (v: unknown): v is Schema => !!v && typeof v === 'object' && !Array.isArray(v)

function check(node: Schema, value: unknown, root: Schema): boolean {
  return Object.entries(node).every(([key, rule]) => {
    const text = typeof value === 'string' ? [...value].length : null
    switch (key) {
      case '$ref': {
        const [file, name] = String(rule).split('#/$defs/')
        const from = file ? schema as Schema : root
        return check((from.$defs as Record<string, Schema>)[name!]!, value, from)
      }
      case 'const': return same(rule, value)
      case 'enum': return (rule as unknown[]).some(x => same(x, value))
      case 'oneOf': return (rule as Schema[]).filter(s => check(s, value, root)).length === 1
      case 'type': return [rule].flat().some(t => t === 'null' ? value === null : t === 'array' ? Array.isArray(value) : t === 'object' ? isObject(value) : t === 'integer' ? Number.isInteger(value) : typeof value === t)
      case 'required': return !isObject(value) || (rule as string[]).every(k => k in value)
      case 'properties': return !isObject(value) || Object.entries(rule as Record<string, Schema>).every(([k, s]) => !(k in value) || check(s, value[k], root))
      case 'additionalProperties': return !isObject(value) || Object.keys(value).every(k => k in (node.properties as Schema ?? {}) || (rule !== false && (rule === true || check(rule as Schema, value[k], root))))
      case 'dependentRequired': return !isObject(value) || Object.entries(rule as Record<string, string[]>).every(([k, need]) => !(k in value) || need.every(n => n in value))
      case 'items': return !Array.isArray(value) || value.every(v => check(rule as Schema, v, root))
      case 'minItems': return !Array.isArray(value) || value.length >= (rule as number)
      case 'maxItems': return !Array.isArray(value) || value.length <= (rule as number)
      case 'uniqueItems': return !Array.isArray(value) || new Set(value.map(v => JSON.stringify(v))).size === value.length
      case 'minLength': return text === null || text >= (rule as number)
      case 'maxLength': return text === null || text <= (rule as number)
      case 'pattern': return typeof value !== 'string' || new RegExp(rule as string).test(value)
      case 'minimum': return typeof value !== 'number' || value >= (rule as number)
      case 'maximum': return typeof value !== 'number' || value <= (rule as number)
      case 'format': return typeof value !== 'string' || !Number.isNaN(Date.parse(value))
      default:
        if (NOTES.has(key)) return true
        throw new Error('Unknown schema keyword ' + key)
    }
  })
}

export type MessageName = keyof typeof schema.$defs
export const valid = (name: MessageName, value: unknown) => check(schema.$defs[name] as Schema, value, schema as Schema)
export const validArguments = (tool: string, value: unknown) => check(tools.tools.find(t => t.name === tool)!.arguments as Schema, value, tools as Schema)
