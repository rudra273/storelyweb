const TINTS = ['#ffe7a3', '#fad9cf', '#d6e6fa', '#d7eedd', '#eadcf7', '#f5e0c8']
const tint = (name: string) => TINTS[[...name].reduce((sum, c) => sum + c.codePointAt(0)!, 0) % TINTS.length]
const initials = (name: string, letters: number) => name.trim().split(/\s+/).slice(0, letters).map(word => [...word][0] ?? '').join('').toUpperCase()

/** Letters on a soft colour; the same name always gets the same colour. Decorative: the name is beside it. */
export function Avatar({ name, square = false }: { name: string; /** For things (items), with one letter. People and shops are round. */ square?: boolean }) {
  return <span className={square ? 'avatar square' : 'avatar'} style={{ background: tint(name) }} aria-hidden="true">{initials(name, square ? 1 : 2)}</span>
}
