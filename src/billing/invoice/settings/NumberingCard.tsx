import { Field } from '../../../components/ui/ui'
import { MAX_NUMBER_LENGTH, MAX_TEMPLATE_LENGTH, RESET_PERIODS, formatTemplate, nextSequence, resetPeriod, sequencePadding, simplePrefix, simpleTemplate, type NumberingSettings, type ResetPeriod } from './numbering'
import { SwitchRow } from './rows'

/** "Next invoice INV/2627/0042" with Prefix, Next number and a yearly reset switch (Android
 * NumberingCard). The full pattern editor sits under Advanced. */
export function NumberingCard({ draft, next, set, err }: {
  draft: NumberingSettings
  /** The next number as it will print. */
  next: string
  set: <K extends keyof NumberingSettings>(key: K, value: NumberingSettings[K]) => void
  err: (key: string) => string | undefined
}) {
  const pattern = formatTemplate(draft)
  const reset = resetPeriod(draft)
  const prefix = simplePrefix(pattern, reset)
  const tooLong = next.length > MAX_NUMBER_LENGTH
  const nextField = <Field label="Next number" type="number" min={1} step={1} inputMode="numeric" error={err('next_sequence')}
    value={Number.isFinite(nextSequence(draft)) ? String(nextSequence(draft)) : ''}
    onChange={e => set('next_sequence', e.target.value === '' ? Number.NaN : Number(e.target.value))} />
  return <div className="numbering">
    <div className="numbering-next">
      <span className="muted">Next invoice</span>
      <div className="numbering-next-row">
        <strong data-testid="next-bill-number-preview">{next}</strong>
        <span className={tooLong ? 'field-error' : 'muted'} title="GST allows 16 characters">{next.length}/{MAX_NUMBER_LENGTH}</span>
      </div>
    </div>
    {prefix !== null
      ? <>
          <div className="form-grid">
            <Field label="Prefix" maxLength={12} value={prefix} error={err('prefix')} hint="Financial year and number are added for you."
              onChange={e => set('format_template', simpleTemplate(e.target.value.replace(/[^A-Za-z0-9-]/g, '').toUpperCase()))} />
            {nextField}
          </div>
          <SwitchRow title="Reset every financial year" hint="Numbers start again at 1 on 1 April" checked={reset === 'financial_year'}
            onChange={on => set('reset_period', on ? 'financial_year' : 'never')} />
        </>
      : <>
          <div className="form-grid">{nextField}</div>
          <p className="muted numbering-custom">Custom pattern in use: <code>{pattern}</code>. Change it under Advanced. <button type="button" className="link" onClick={() => { set('format_template', 'INV/{FY}/{SEQ}'); set('reset_period', 'financial_year') }}>Use simple format</button></p>
        </>}
    <details className="numbering-advanced" open={!!(err('format_template') || err('sequence_padding'))}>
      <summary>Advanced <span className="muted">Pattern, digits and reset</span></summary>
      <div className="form-grid">
        <Field label="Format template" maxLength={MAX_TEMPLATE_LENGTH} value={pattern} error={err('format_template')}
          hint="Tokens: {FY}, {YYYY}, {YY}, {MM}, {DD}, {SEQ}, {DEVICE}. Expanded number max 16 characters." onChange={e => set('format_template', e.target.value)} />
        <Field label="Sequence padding" type="number" min={1} max={8} step={1} error={err('sequence_padding')} hint="Digits in {SEQ}, from 1 to 8."
          value={Number.isFinite(sequencePadding(draft)) ? String(sequencePadding(draft)) : ''}
          onChange={e => set('sequence_padding', e.target.value === '' ? Number.NaN : Number(e.target.value))} />
        <div className="field">
          <label htmlFor="reset-period">Reset period</label>
          <select id="reset-period" value={reset} onChange={e => set('reset_period', e.target.value as ResetPeriod)}>
            {RESET_PERIODS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          <small className="hint">When the sequence restarts at 1.</small>
        </div>
      </div>
      <p className="muted numbering-note">On a second device a letter is added before the number (INV/2627/B0001), so two devices never issue the same number.</p>
    </details>
  </div>
}
