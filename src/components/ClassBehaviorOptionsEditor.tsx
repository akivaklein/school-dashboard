import { useEffect, useState } from 'react'
import { loadClassBehaviors, saveClassBehavior, type ClassBehaviorOption } from '../services/classBehaviorOptionsService'

function BehaviorRow({ option, sign, order, busy, save, archive, buttonStyle }: {
  option?: ClassBehaviorOption
  sign: number
  order: number
  busy: boolean
  save: (fields: Pick<ClassBehaviorOption, 'label' | 'points' | 'sort_order' | 'enabled'>, option?: ClassBehaviorOption, archive?: boolean) => Promise<boolean>
  archive?: boolean
  buttonStyle: React.CSSProperties
}) {
  const [label, setLabel] = useState(option?.label ?? '')
  const [points, setPoints] = useState(String(Math.abs(option?.points ?? 1)))
  const [position, setPosition] = useState(String(option?.sort_order ?? order))
  const [enabled, setEnabled] = useState(option?.enabled ?? true)
  const amount = Number(points)
  const sortOrder = Number(position)
  const valid = label.trim() && Number.isInteger(amount) && amount > 0 && amount <= 2147483647
    && position.trim() && Number.isInteger(sortOrder) && sortOrder >= 0 && sortOrder <= 2147483647
  const fields = { label: label.trim(), points: sign * amount, sort_order: sortOrder, enabled }

  const inputStyle = { display: 'block', marginTop: 4, padding: '6px 8px', border: '1px solid #dce4ed', borderRadius: 8 }
  return <form onSubmit={async event => {
    event.preventDefault()
    if (!valid || busy) return
    if (await save(fields, option) && !option) setLabel('')
  }} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: 8 }}>
    <label>Behavior<input style={inputStyle} value={label} onChange={event => setLabel(event.target.value)} maxLength={200} required /></label>
    <label>Points<input type="number" min={1} value={points} onChange={event => setPoints(event.target.value)} required style={{ ...inputStyle, width: 70 }} /></label>
    <label>Order<input type="number" min={0} value={position} onChange={event => setPosition(event.target.value)} required style={{ ...inputStyle, width: 65 }} /></label>
    <label><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} /> Show to teachers</label>
    <button style={buttonStyle} type="submit" disabled={busy || !valid}>{option ? 'Save' : 'Add behavior'}</button>
    {archive && <button style={buttonStyle} type="button" disabled={busy} onClick={() => void save(fields, option, true)}>Delete</button>}
  </form>
}

export default function ClassBehaviorOptionsEditor({ classId, cardStyle, buttonStyle }: {
  classId: string
  cardStyle: React.CSSProperties
  buttonStyle: React.CSSProperties
}) {
  const [options, setOptions] = useState<ClassBehaviorOption[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    void loadClassBehaviors(classId).then(rows => {
      if (active) setOptions(rows)
    }).catch(error => {
      if (active) setError(error.message)
    })
    return () => { active = false }
  }, [classId, revision])

  const save: React.ComponentProps<typeof BehaviorRow>['save'] = async (fields, option, archive) => {
    if (busy) return false
    setBusy(true)
    setError('')
    try {
      await saveClassBehavior(classId, fields, option, archive)
      setOptions(await loadClassBehaviors(classId))
      return true
    } catch (error) {
      setError(error instanceof Error ? error.message : (error as { message: string }).message)
      return false
    } finally {
      setBusy(false)
    }
  }
  return <section style={{ ...cardStyle, display: 'grid', gap: 12, marginBottom: 12 }}>
    <h3 style={{ margin: 0 }}>Behavior Options</h3>
    {error && <div role="alert">{error} <button type="button" onClick={() => { setError(''); setRevision(value => value + 1) }}>Reload list</button></div>}
    {!options && !error && <p role="status">Loading behaviors…</p>}
    {options && [1, -1].map(sign => {
      const rows = options.filter(option => Math.sign(option.points) === sign)
      const nextOrder = Math.min(2147483647, (rows.at(-1)?.sort_order ?? 0) + 1)
      return <section key={sign} style={{ display: 'grid', gap: 8, padding: 10, border: '1px solid #e2e8f0', borderRadius: 8, color: sign > 0 ? '#2f5d3b' : '#8f3a50' }}>
        <strong>{sign > 0 ? 'Positive Behaviors / Praise' : 'Negative Behaviors / Deductions'}</strong>
        {rows.map(option => <BehaviorRow key={option.id + ':' + option.version} option={option} sign={sign} order={0} busy={busy} save={save} buttonStyle={buttonStyle} archive />)}
        <BehaviorRow key={nextOrder} sign={sign} order={nextOrder} busy={busy} save={save} buttonStyle={buttonStyle} />
      </section>
    })}
  </section>
}
