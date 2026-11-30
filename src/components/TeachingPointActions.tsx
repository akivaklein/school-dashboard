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

export default function TeachingPointActions({
  onApply,
  disabled = false,
}: {
  onApply: (points: number, reason: string) => void
  disabled?: boolean
}) {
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
      disabled={disabled}
            key={amount}
            onClick={() => onApply(amount, `Quick +${amount}`)}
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
        {BEHAVIORS_POSITIVE.map(b => (
          <button
      type="button"
      disabled={disabled}
            key={b.id}
            onClick={() => onApply(b.points, b.label)}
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

        <button
      type="button"
      disabled={disabled}
          onClick={() => onApply(10, 'Bonus')}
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
        </button>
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
        {BEHAVIORS_NEGATIVE.map(b => (
          <button
      type="button"
      disabled={disabled}
            key={b.id}
            onClick={() => onApply(b.points, b.label)}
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
