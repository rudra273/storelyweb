export interface Series { name: string; color: string; values: number[] }
export function niceMax(value: number) {
  const steps = [4, 8, 12, 20, 40, 60, 80, 100, 120, 160, 200, 300, 400, 600, 800, 1000]
  if (value <= 1000) return steps.find(s => s >= value) ?? 1000
  const power = 10 ** Math.floor(Math.log10(value))
  return [1, 2, 4, 6, 8, 10].map(m => m * power).find(s => s >= value)!
}
