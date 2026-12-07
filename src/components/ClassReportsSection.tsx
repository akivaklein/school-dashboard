import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { loadClasses, type PersistedClass } from '../services/schoolStructureService'

type Report = { id: string; session_id: string; class_id: string; staff_name: string | null; started_at: string | null; ended_at: string; report: any }
const box: React.CSSProperties = { border: '1px solid #e2e8f0', borderRadius: 12, padding: 12, background: '#fff' }
const muted: React.CSSProperties = { color: '#64748b', fontSize: 13 }
const fmtTime = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '')

export default function ClassReportsSection() {
  const [rows, setRows] = useState<Report[]>([])
  const [classes, setClasses] = useState<PersistedClass[]>([])
  const [open, setOpen] = useState('')
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState('')
  useEffect(() => {
    let alive = true
    Promise.all([
      supabase.from('classroom_reports').select('id,session_id,class_id,staff_name,started_at,ended_at,report').order('ended_at', { ascending: false }).limit(100),
      loadClasses(),
    ]).then(([r, c]) => {
      if (!alive) return
      if (r.error) setMsg(r.error.message)
      else setRows((r.data || []) as Report[])
      setClasses(c)
      setLoading(false)
    })
    return () => { alive = false }
  }, [])
  const className = (id: string) => classes.find(c => c.id === id)?.name || id
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ fontWeight: 800, fontSize: 18 }}>Class Reports</div>
      <div style={muted}>A report is saved every time a teacher presses Finish Class. Newest first (last 100).</div>
      {msg && <div role="alert" style={{ ...box, background: '#fffbeb' }}>{msg}</div>}
      {loading ? <div>Loading...</div> : rows.length === 0 ? <div style={muted}>No reports yet.</div> : rows.map(r => {
        const students: any[] = Array.isArray(r.report?.students) ? r.report.students : []
        const total = Number(r.report?.total_points || 0)
        const here = students.filter(s => s.was_in_class).length
        return (
          <div key={r.id} style={box}>
            <div onClick={() => setOpen(open === r.id ? '' : r.id)} style={{ cursor: 'pointer', display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontWeight: 700 }}>{className(r.class_id)}{r.staff_name ? ' - ' + r.staff_name : ''}</div>
                <div style={muted}>{new Date(r.ended_at).toLocaleDateString()} {fmtTime(r.started_at)} to {fmtTime(r.ended_at)}</div>
              </div>
              <div style={{ fontWeight: 700 }}>{total > 0 ? '+' : ''}{total} pts, {here} of {students.length} in class</div>
            </div>
            {open === r.id && (
              <div style={{ display: 'grid', gap: 6, marginTop: 10 }}>
                {students.map((s: any) => (
                  <div key={s.student_id} style={{ border: '1px solid #f1f5f9', borderRadius: 8, padding: '6px 10px', background: s.was_in_class ? '#fff' : '#f8fafc' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                      <span>{s.name}</span>
                      <span style={{ color: Number(s.points) < 0 ? '#b91c1c' : '#047857' }}>{Number(s.points) > 0 ? '+' : ''}{Number(s.points || 0)} pts</span>
                    </div>
                    <div style={muted}>
                      {s.was_in_class ? 'Was in class' : 'Not in class'} - Reminders: Interval 1 = {s.reminders_interval_1 || 0}, Interval 2 = {s.reminders_interval_2 || 0}
                    </div>
                    {Array.isArray(s.sign_outs) && s.sign_outs.map((o: any, i: number) => (
                      <div key={i} style={{ fontSize: 13, color: '#92400e' }}>Signed out {fmtTime(o.at)}{o.note ? ' - ' + o.note : ''}</div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
