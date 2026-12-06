import { useEffect, useMemo, useState } from 'react'
import { loadStaffMembers } from '../services/staffService'
import { loadTeacherRebbeAssignments, type TeacherRebbeAssignment } from '../services/setupCenterService'

const card: React.CSSProperties = { border: '1px solid #e2e8f0', borderRadius: 12, padding: 12, background: '#fff' }

export default function TeacherCardsSection() {
  const [staff, setStaff] = useState<any[]>([])
  const [assignments, setAssignments] = useState<TeacherRebbeAssignment[]>([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState('')

  useEffect(() => {
    let alive = true
    Promise.all([loadStaffMembers(), loadTeacherRebbeAssignments()]).then(([s, a]) => {
      if (!alive) return
      setStaff((s || []).filter((m: any) => m.active !== false))
      setAssignments((a || []).filter(x => x.status === 'active'))
      setLoading(false)
    })
    return () => { alive = false }
  }, [])

  const teachers = useMemo(() => staff.filter((m: any) => assignments.some(a => a.teacher_name === m.name)), [staff, assignments])
  const current = teachers.find((m: any) => m.name === selected) || teachers[0]
  const classes = useMemo(() => {
    if (!current) return []
    const map = new Map<string, Set<number>>()
    assignments.filter(a => a.teacher_name === current.name).forEach(a => {
      const key = a.class_or_group || a.subject
      if (!map.has(key)) map.set(key, new Set())
      map.get(key)!.add(a.student_id)
    })
    return [...map.entries()].map(([name, ids]) => ({ name, count: ids.size }))
  }, [assignments, current])

  if (loading) return <div style={{ padding: 16 }}>Loading teachers...</div>
  return (
    <div style={{ display: 'grid', gap: 12, padding: 12 }}>
      <div style={{ fontWeight: 800, fontSize: 16 }}>Teacher Cards</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {teachers.map((m: any) => (
          <button key={m.id || m.name} onClick={() => setSelected(m.name)} style={{ padding: '6px 12px', borderRadius: 999, border: '1px solid #cbd5e1', background: current?.name === m.name ? '#dbeafe' : '#fff', cursor: 'pointer' }}>{m.name}</button>
        ))}
      </div>
      {current ? (
        <div style={card}>
          <div style={{ fontWeight: 800, fontSize: 18 }}>{current.name}</div>
          <div style={{ fontSize: 12, color: '#64748b', marginBottom: 10 }}>{(current.roles || [current.role]).filter(Boolean).join(', ')}</div>
          <div style={{ fontSize: 12, fontWeight: 800, color: '#64748b', marginBottom: 6 }}>CLASSES</div>
          {classes.length === 0 ? <div style={{ fontSize: 13 }}>No classes yet.</div> : classes.map(c => (
            <div key={c.name} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #f1f5f9', fontSize: 13 }}><b>{c.name}</b><span>{c.count} boys</span></div>
          ))}
        </div>
      ) : <div>No teachers found.</div>}
    </div>
  )
}
