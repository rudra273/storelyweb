/** The Storely AI mark: a yellow tile with an ink spark and a small white one. Decorative. */
export function AiMark({ size = 24 }: { size?: number }) {
  return <svg className="ai-mark" width={size} height={size} viewBox="4 4 56 56" aria-hidden="true">
    <rect x="4" y="4" width="56" height="56" rx="18" fill="#ffc21a" />
    <path d="M30 13c1.3 9.4 4.6 13.4 16 16-11.4 2.6-14.7 6.6-16 16-1.3-9.4-4.6-13.4-16-16 11.4-2.6 14.7-6.6 16-16Z" fill="#16171b" />
    <path d="M47 9c.5 3.6 1.8 5.2 6 6-4.2.8-5.5 2.4-6 6-.5-3.6-1.8-5.2-6-6 4.2-.8 5.5-2.4 6-6Z" fill="#fff" stroke="#16171b" strokeWidth="1.4" />
  </svg>
}
