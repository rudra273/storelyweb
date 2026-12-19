import type { Policy } from '../../assist/contract'

type Routes = Policy['routes']
export const labels = {
  help: 'Typed help',
  bill: 'Simple bill',
  complex_bill: 'Multiple items or fractional quantities',
  analysis: 'Business analysis',
  scans: 'Photo scanning',
  voice: 'Voice billing',
  search: 'Catalog search',
} satisfies Record<keyof Routes, string>
export const tasks = Object.keys(labels) as (keyof Routes)[]
export const planned = new Set<keyof Routes>(['analysis', 'scans', 'search'])

export function noFallback(task: keyof Routes) {
  return task === 'search' ? 'Local matching only' : 'Disabled'
}

export function summary(task: keyof Routes, route: Routes[keyof Routes]) {
  return route.primary + (route.fallback ? ' → ' + route.fallback : ' · Fallback · ' + noFallback(task))
}

export function validRoutes(routes: Routes, options: Policy['model_options']) {
  return tasks.every(task => {
    const route = routes?.[task]
    const allowed = options?.[task]
    return route && Array.isArray(allowed) && allowed.includes(route.primary) &&
      (route.fallback === null || (route.fallback !== route.primary && allowed.includes(route.fallback)))
  })
}
