export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'accent'
export type ButtonSize = 'sm' | 'md' | 'lg'

const VARIANT_CLASS: Record<ButtonVariant, string> = { primary: 'primary', secondary: '', ghost: 'ghost', danger: 'danger-button', accent: 'accent' }

/** Class names for anything that should look like a Button (a router Link, a label). */
export function buttonClass(variant: ButtonVariant = 'secondary', size: ButtonSize = 'md', className = '') {
  return ['ui-button', VARIANT_CLASS[variant], size === 'md' ? '' : size, className].filter(Boolean).join(' ')
}
