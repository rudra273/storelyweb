import { useId } from 'react'

export type AnalystMood = 'ready' | 'listening' | 'thinking' | 'writing' | 'happy' | 'asking' | 'offline' | 'limit'

const INK = '#16171b'
const BODY = 'M36 7C40.4 20.5 51.5 31.6 65 36C51.5 40.4 40.4 51.5 36 65C31.6 51.5 20.5 40.4 7 36C20.5 31.6 31.6 20.5 36 7Z'

const Eye = ({ x, y, h }: { x: number; y: number; h: number }) => <rect x={x - 3.1} y={y - h / 2} width="6.2" height={h} rx="3.1" fill={INK} />
const Eyes = ({ y, h, move }: { y: number; h: number; move?: string }) => <g className={move}><Eye x={28.4} y={y} h={h} /><Eye x={43.6} y={y} h={h} /></g>
const Line = ({ d, width = 3.4, color = INK }: { d: string; width?: number; color?: string }) => <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" />

/** Storely Analyst: a yellow spark with eyes. Decorative; the words beside it say the state. */
export function AnalystFace({ mood, size }: { mood: AnalystMood; size: number }) {
  const id = useId()
  const fill = mood === 'offline' ? '#c9ccd2' : `url(#${id})`
  const body = <path d={BODY} fill={fill} stroke={fill} strokeWidth="12" strokeLinejoin="round" />
  return <svg className="analyst-face" data-mood={mood} width={size} height={size} viewBox="0 0 72 72" aria-hidden="true">
    <linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ffdc5c" /><stop offset="1" stopColor="#f7b000" /></linearGradient>
    {mood === 'ready' && <>{body}<Eyes y={35.5} h={14.5} move="face-blink" /></>}
    {mood === 'listening' && <><g className="face-wave"><Line d="M3 17q-6 7-6 15M69 17q6 7 6 15" color="#f0ae00" /></g>{body}<Eyes y={35.5} h={16} /></>}
    {mood === 'thinking' && <g className="face-float">{body}<Eyes y={32} h={10} move="face-look" /></g>}
    {mood === 'writing' && <>{body}<Eyes y={40} h={8} move="face-look" /></>}
    {mood === 'happy' && <g className="face-hop">{body}<Line d="M23.5 37.5Q28.4 29 33.3 37.5M38.7 37.5Q43.6 29 48.5 37.5" /></g>}
    {mood === 'asking' && <g className="face-tilt">{body}<Eye x={28.4} y={35.5} h={14.5} /><Eye x={43.6} y={32.5} h={9.5} /></g>}
    {mood === 'offline' && <>{body}<Line d="M25 36h6.8M40.2 36h6.8" width={3.6} /></>}
    {mood === 'limit' && <>{body}<Line d="M24 34.5q4.4 4.6 8.8 0M39.2 34.5q4.4 4.6 8.8 0" /><Line d="M62 5h7l-7 8h7" width={2.4} color="#8a8f99" /></>}
  </svg>
}
