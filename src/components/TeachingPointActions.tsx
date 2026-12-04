import type { CSSProperties } from 'react'
import { useEffect, useState } from 'react'
import { loadClassBehaviors, type ClassBehaviorOption, type ClassroomPointOption } from '../services/classBehaviorOptionsService'

const BEHAVIORS_POSITIVE = [
  { id: 'p1', label: 'Appropriate appearance', points: 1 },
  { id: 'p2', label: 'On-time to class', points: 2 },
  { id: 'p3', label: 'Ignored peer misbehavior', points: 2 },
  { id: 'p4', label: 'Major appropriate behavior', points: 3 },
  { id: 'p5', label: 'Completed homework', points: 2 },
  { id: 'p6', label: 'Helped a classmate', points: 2 },
]

const BEHAVIORS_NEGATIVE = [
  { id: 'n1', label: 'Speaking without permission', points: -1 },
  { id: 'n2', label: 'Off-task behavior', points: -1 },
  { id: 'n3', label: 'Noncompliance', points: -1 },
  { id: 'n4', label: 'Disruptive behavior', points: -1 },
  { id: 'n5', label: 'Disrespect', points: -2 },
  { id: 'n6', label: 'Physical aggression', points: -3 },
]

const MANUAL_FIELD: CSSProperties = { display: 'grid', gap: 4, fontSize: 13, fontWeight: 700, color: '#475569', textAlign: 'left' }
const MANUAL_INPUT: CSSProperties = { padding: '10px 12px', border: '1px solid #cfd9e6', borderRadius: 10, fontSize: 15, background: '#f8fafc', color: '#102a43', width: '100%', boxSizing: 'border-box' }
const MANUAL_SAVE: CSSProperties = { padding: '11px 16px', border: 0, borderRadius: 12, background: '#315f91', color: '#fff', fontWeight: 800, fontSize: 15 }

export default function TeachingPointActions({
  onApply,
  disabled = false,
  behaviorClassId = '',
}: {
  onApply: (points: number, reason: string, option?: ClassroomPointOption) => Promise<boolean>
  disabled?: boolean
  behaviorClassId?: string
}) {
  const [options, setOptions] = useState<ClassBehaviorOption[]>([])
  const [loading, setLoading] = useState(Boolean(behaviorClassId))
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [showManual, setShowManual] = useState(false)
  const [direction, setDirection] = useState(1)
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const manualAmount = Number(amount)
  const validManual = Number.isInteger(manualAmount) && manualAmount > 0 && manualAmount <= 2147483647
    && (direction > 0 || Boolean(note.trim()))

  useEffect(() => {
    if (!behaviorClassId) return
    let active = true
    void loadClassBehaviors(behaviorClassId, true).then(rows => {
      if (active) setOptions(rows)
    }).catch(error => {
      if (active) setError(error.message)
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [behaviorClassId, revision])

  async function apply(points: number, reason: string, option?: ClassroomPointOption) {
    if (busy) return
    setBusy(true)
    try {
      await onApply(points, reason, option)
    } finally {
      setBusy(false)
    }
  }

  const positive = behaviorClassId ? options.filter(option => option.points > 0) : BEHAVIORS_POSITIVE
  const negative = behaviorClassId ? options.filter(option => option.points < 0) : BEHAVIORS_NEGATIVE
  const applyBehavior = (option: typeof positive[number]) =>
    void apply(option.points, option.label, 'version' in option ? { behavior: option as ClassBehaviorOption } : undefined)
  return (
    <div style={{ overflowY: 'auto', padding: 18 }}>
      <div style={{
        fontSize: 12,
        fontWeight: 900,
        color: '#334155',
        textTransform: 'uppercase',
        letterSpacing: '0.06em',
        marginBottom: 9
      }}>
        Quick Points
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
        gap: 8,
        marginBottom: 20
      }}>
        {[1, 2, 5, 10].map(amount => (
          <button
      type="button"
      disabled={disabled || busy}
            key={amount}
            onClick={() => void apply(amount, `Quick +${amount}`)}
            style={{
              padding: '12px 8px',
              borderRadius: 10,
              border: '1px solid #b9d7c2',
              background: '#f4faf6',
              color: '#274c33',
              cursor: 'pointer',
              fontSize: 14,
              fontWeight: 900
            }}
          >
            +{amount}
          </button>
        ))}
      </div>

      {behaviorClassId && <section style={{ marginBottom: 20 }}>
        <button type="button" style={{ padding: '9px 16px', border: '1px solid #b9d7c2', borderRadius: 12, background: '#fff', color: '#274c33', fontWeight: 800, cursor: 'pointer' }} aria-expanded={showManual} onClick={() => setShowManual(value => !value)}>{showManual ? 'Hide Manual Points' : 'Manual Points'}</button>
        {showManual && <form style={{ display: 'grid', gap: 12, marginTop: 10, padding: 16, background: '#fff', border: '1px solid #dde5ef', borderRadius: 16, boxShadow: '0 4px 14px rgba(36, 78, 122, 0.08)' }} onSubmit={event => {
          event.preventDefault()
          if (!validManual || busy || disabled) return
          void apply(direction * manualAmount, note.trim(), { manual: true })
          setAmount('')
          setNote('')
        }}>
          <label style={MANUAL_FIELD}>Adjustment <select style={MANUAL_INPUT} value={direction} onChange={event => setDirection(Number(event.target.value))}>
            <option value={1}>Add points</option>
            <option value={-1}>Subtract points</option>
          </select></label>
          <label style={MANUAL_FIELD}>Points <input style={MANUAL_INPUT} type="number" min={1} value={amount} onChange={event => setAmount(event.target.value)} required /></label>
          <label style={MANUAL_FIELD}>{direction < 0 ? 'Reason (required)' : 'Note (optional)'}
            <input style={MANUAL_INPUT} value={note} onChange={event => setNote(event.target.value)} maxLength={200} required={direction < 0} />
          </label>
          <button type="submit" style={{ ...MANUAL_SAVE, opacity: disabled || busy || !validManual ? 0.5 : 1, cursor: disabled || busy || !validManual ? 'not-allowed' : 'pointer' }} disabled={disabled || busy || !validManual}>Save Manual Points</button>
        </form>}
      </section>}
      {loading && <p role="status">Loading class behaviors…</p>}
      {error && <p role="alert">{error} <button type="button" onClick={() => {
        setError('')
        setLoading(true)
        setRevision(value => value + 1)
      }}>Reload behaviors</button></p>}

      <div style={{
        fontSize: 12,
        fontWeight: 900,
        color: '#2f5d3b',
        textTransform: 'uppercase',
        letterSpacing: '0.06em',
        marginBottom: 9
      }}>
        Praise & Responsibilities
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(205px, 1fr))',
        gap: 8,
        marginBottom: 20
      }}>
        {behaviorClassId && !loading && !error && !positive.length && <span>No enabled praise options.</span>}
        {positive.map(b => (
          <button
      type="button"
      disabled={disabled || busy}
            key={b.id}
            onClick={() => applyBehavior(b)}
            style={{
              padding: '11px 12px',
              borderRadius: 10,
              border: '1px solid #b9d7c2',
              background: '#f4faf6',
              color: '#274c33',
              cursor: 'pointer',
              textAlign: 'left',
              fontSize: 12,
              fontWeight: 700,
              display: 'flex',
              justifyContent: 'space-between',
              gap: 8
            }}
          >
            <span>{b.label}</span>
            <span>+{b.points}</span>
          </button>
        ))}

        {!behaviorClassId && <button
      type="button"
      disabled={disabled || busy}
          onClick={() => void apply(10, 'Bonus')}
          style={{
            padding: '11px 12px',
            borderRadius: 10,
            border: '1px solid #b9d7c2',
            background: '#eef7f1',
            color: '#274c33',
            cursor: 'pointer',
            textAlign: 'left',
            fontSize: 12,
            fontWeight: 800,
            display: 'flex',
            justifyContent: 'space-between'
          }}
        >
          <span>Bonus</span>
          <span>+10</span>
        </button>}
      </div>

      <div style={{
        fontSize: 12,
        fontWeight: 900,
        color: '#8f3a50',
        textTransform: 'uppercase',
        letterSpacing: '0.06em',
        marginBottom: 9
      }}>
        Behavior Deductions
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(205px, 1fr))',
        gap: 8
      }}>
        {behaviorClassId && !loading && !error && !negative.length && <span>No enabled deduction options.</span>}
        {negative.map(b => (
          <button
      type="button"
      disabled={disabled || busy}
            key={b.id}
            onClick={() => applyBehavior(b)}
            style={{
              padding: '11px 12px',
              borderRadius: 10,
              border: '1px solid #fecaca',
              background: '#fff7f7',
              color: '#881337',
              cursor: 'pointer',
              textAlign: 'left',
              fontSize: 12,
              fontWeight: 700,
              display: 'flex',
              justifyContent: 'space-between',
              gap: 8
            }}
          >
            <span>{b.label}</span>
            <span>{b.points}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
