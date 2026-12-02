import { createContext, useCallback, useContext, useEffect, useId, useState } from 'react'

export const DISCARD = 'Discard your unsaved changes?'

export interface Registry {
  mark: (id: string, dirty: boolean) => void
  /** True when nothing is unsaved, or the person agrees to lose it. */
  confirmLeave: (message?: string) => boolean
}

export const DirtyContext = createContext<Registry | null>(null)

/** For the shell: ask before something throws away every open form (switching shop). */
export function useConfirmLeave() {
  return useContext(DirtyContext)?.confirmLeave ?? (() => true)
}

/** Registers a form's unsaved state and returns a close that asks first when it is dirty. */
export function useDirtyClose(dirty: boolean, close: () => void): () => void {
  const registry = useContext(DirtyContext)
  const id = useId()
  useEffect(() => {
    registry?.mark(id, dirty)
    return () => registry?.mark(id, false)
  }, [registry, id, dirty])
  return useCallback(() => {
    if (!dirty || window.confirm(DISCARD)) close()
  }, [dirty, close])
}

/** True once `value` differs from what it was when the form first opened. */
export function useIsDirty(value: unknown): boolean {
  const [first] = useState(() => JSON.stringify(value))
  return JSON.stringify(value) !== first
}

/** Asks before an in-app link leaves a page with unsaved edits. The app uses a BrowserRouter,
 * which has no navigation blocker, so this catches link clicks before the router sees them;
 * closing or reloading the tab is covered by the DirtyProvider's beforeunload. */
export function useLeaveGuard(dirty: boolean, message = DISCARD) {
  useEffect(() => {
    if (!dirty) return
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null
      if (!link || link.target === '_blank' || link.hasAttribute('download')) return
      const url = new URL(link.href, window.location.href)
      if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.search === window.location.search)) return
      if (!window.confirm(message)) { event.preventDefault(); event.stopPropagation() }
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [dirty, message])
}
