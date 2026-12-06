import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import { loadClasses, type PersistedClass } from '../services/schoolStructureService'
import { loadAdditionalClassMemberships } from '../services/classMembershipService'
import { loadClassBehaviors, saveClassBehavior, type ClassBehaviorOption } from '../services/classBehaviorOptionsService'

const TEACHERS = [
  { label: 'Rabbi Schultz', shift: 'Morning', re: /rabbi\s+.*(schul|shultz)/i },
  { label: 'Rabbi Shimborsky', shift: 'Morning', re: /rabbi\s+.*(shimbor|schimbor)/i },
  { label: 'Rabbi Klein', shift: 'Afternoon', re: /rabbi\s+.*klein/i },
  { label: 'Rabbi Markowitz', shift: 'Afternoon', re: /rabbi\s+.*(markow|markov)/i },
]
const TABS = ['Overview', 'Classes & Students', 'Behaviors', 'Login']
const box: React.CSSProperties = { border: '1px solid #e2e8f0', borderRadius: 12, padding: 12, background: '#fff' }
const muted: React.CSSProperties = { color: '#64748b', fontSize: 12 }
const inp: React.CSSProperties = { padding: '6px 9px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13 }
const btn: React.CSSProperties = { border: '1px solid #e2e8f0', background: '#fff', borderRadius: 8, padding: '6px 11px', fontSize: 12, cursor: 'pointer' }

export default function TeacherCardsSection() {
  const [classes, setClasses] = useState<PersistedClass[]>([])
  const [students, setStudents] = useState<any[]>([])
  const [assign, setAssign] = useState<{ student_id: number; class_id: string }[]>([])
  const [extra, setExtra] = useState<{ student_id: number; class_id: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [ti, setTi] = useState(0)
  const [tab, setTab] = useState('Overview')
  const [one, setOne] = useState(false)
  const [behCls, setBehCls] = useState('')
  const [behs, setBehs] = useState<ClassBehaviorOption[]>([])
  const [msg, setMsg] = useState('')
  const [newName, setNewName] = useState('')
  const [newPts, setNewPts] = useState('1')

  useEffect(() => {
    let alive = true
    Promise.all([
      loadClasses(),
      supabase.from('students').select('*').then(r => r.data || []),
      supabase.from('student_class_assignments').select('student_id,class_id').then(r => r.data || []),
      loadAdditionalClassMemberships().catch(() => []),
    ]).then(([c, s, a, x]) => {
      if (!alive) return
      setClasses(c); setStudents(s as any[]); setAssign(a as any[]); setExtra(x as any[]); setLoading(false)
    })
    return () => { alive = false }
  }, [])

  const t = TEACHERS[ti]
  const myClasses = useMemo(() => classes.filter(c => t.re.test(c.teacher || '')), [classes, t])
  const nameOf = (s: any) => s.name || [s.first_name, s.last_name].filter(Boolean).join(' ') || ('Student ' + s.id)
  const rosterOf = (classId: string) => {
    const ids = new Set([...assign, ...extra].filter(r => r.class_id === classId).map(r => r.student_id))
    return students.filter(s => ids.has(s.id)).map(nameOf).sort()
  }
  const totalBoys = new Set(myClasses.flatMap(c => [...assign, ...extra].filter(r => r.class_id === c.id).map(r => r.student_id))).size

  useEffect(() => { setBehCls(myClasses[0]?.id || '') }, [ti, classes])
  const refreshBehs = async () => { if (behCls) setBehs(await loadClassBehaviors(behCls, false).catch(() => [])); else setBehs([]) }
  useEffect(() => { refreshBehs() }, [behCls])
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 2500) }
  const savePoints = async (b: ClassBehaviorOption, v: string) => {
    const p = parseInt(v, 10)
    if (isNaN(p) || p === 0) { flash('Points must be a number, not 0'); return refreshBehs() }
    try { await saveClassBehavior(behCls, { label: b.label, points: p, sort_order: b.sort_order, enabled: b.enabled }, b); flash('Points updated'); refreshBehs() } catch (e: any) { flash(e.message || 'Could not save') }
  }
  const addBeh = async () => {
    const p = parseInt(newPts, 10)
    if (!behCls || !newName.trim() || isNaN(p) || p === 0) return flash('Enter a name and a non-zero point value')
    try { await saveClassBehavior(behCls, { label: newName.trim(), points: p, sort_order: behs.length + 1, enabled: true }); setNewName(''); flash('Behavior added'); refreshBehs() } catch (e: any) { flash(e.message || 'Could not add') }
  }
  const removeBeh = async (b: ClassBehaviorOption) => {
    try { await saveClassBehavior(behCls, { label: b.label, points: b.points, sort_order: b.sort_order, enabled: false }, b, true); flash('Behavior removed'); refreshBehs() } catch (e: any) { flash(e.message || 'Could not remove') }
  }

  if (loading) return <div style={{ padding: 16 }}>Loading teachers...</div>
  const infoFor = (te: typeof TEACHERS[number]) => {
    const cl = classes.filter(c => te.re.test(c.teacher || ''))
    const ids = new Set(cl.flatMap(c => [...assign, ...extra].filter(r => r.class_id === c.id).map(r => r.student_id)))
    return { cl, boys: ids.size }
  }
  if (!one) return (
    <div style={{ padding: 12, maxWidth: 1000, margin: '0 auto' }}>
      <div style={{ fontWeight: 800, fontSize: 16, marginBottom: 4 }}>Teacher Cards</div>
      <div style={{ ...muted, marginBottom: 12 }}>Click a card to open that teacher.</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(230px,1fr))', gap: 12 }}>
        {TEACHERS.map((te, i) => { const inf = infoFor(te); return (
          <div key={te.label} onClick={() => { setTi(i); setTab('Overview'); setOne(true) }} style={{ ...box, cursor: 'pointer' }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10 }}>
              <div style={{ width: 44, height: 44, borderRadius: '50%', background: '#e0e7ff', color: '#3730a3', display: 'grid', placeItems: 'center', fontWeight: 800 }}>{te.label.replace('Rabbi ', 'R').split(' ').map(x => x[0]).join('').slice(0, 2).toUpperCase()}</div>
              <div><div style={{ fontWeight: 800, fontSize: 15 }}>{te.label}</div><span style={{ borderRadius: 999, padding: '2px 8px', fontSize: 11, fontWeight: 700, background: '#eef2ff', color: '#3730a3' }}>{te.shift}</span></div>
            </div>
            {inf.cl.length ? inf.cl.map(c => <div key={c.id} style={{ fontSize: 13, padding: '3px 0' }}>{c.name}</div>) : <div style={muted}>No classes yet</div>}
            <div style={{ ...muted, marginTop: 8 }}>{inf.boys} boys</div>
          </div>) })}
      </div>
    </div>
  )
  const initials = t.label.replace('Rabbi ', 'R').split(' ').map(x => x[0]).join('').slice(0, 2).toUpperCase()
  return (
    <div style={{ padding: 12, maxWidth: 1000, margin: '0 auto' }}>
      <div style={{ ...box, padding: 0 }}>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', padding: 16, flexWrap: 'wrap' }}>
          <div style={{ width: 64, height: 64, borderRadius: '50%', background: '#e0e7ff', color: '#3730a3', display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: 22 }}>{initials}</div>
          <div>
            <div style={{ fontWeight: 800, fontSize: 20 }}>{t.label}</div>
            <select value={ti} onChange={e => { setTi(+e.target.value); setTab('Overview') }} style={{ ...inp, marginTop: 6 }}>{TEACHERS.map((x, i) => <option key={x.label} value={i}>{x.label}</option>)}</select>
            <button style={{ ...btn, marginLeft: 8 }} onClick={() => setOne(false)}>All teachers</button>
          </div>
          <span style={{ borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 700, background: '#e8f6ee', color: '#16794a' }}>Active</span>
          <span style={{ borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 700, background: '#eef2ff', color: '#3730a3' }}>{t.shift} teacher</span>
        </div>
        <div style={{ display: 'flex', gap: 4, borderTop: '1px solid #e2e8f0', padding: '0 10px', overflow: 'auto' }}>
          {TABS.map(x => <div key={x} onClick={() => setTab(x)} style={{ padding: '11px 13px', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: tab === x ? '#2563eb' : '#64748b', borderBottom: '3px solid ' + (tab === x ? '#2563eb' : 'transparent'), whiteSpace: 'nowrap' }}>{x}</div>)}
        </div>
        <div style={{ padding: 16 }}>
          {tab === 'Overview' && (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ ...box, flex: 2, minWidth: 200 }}><b style={{ fontSize: 15 }}>{myClasses.map(c => c.name).join(', ') || 'No classes'}</b><div style={muted}>Classes</div></div>
              <div style={{ ...box, flex: 1, minWidth: 120 }}><b style={{ fontSize: 20 }}>{totalBoys}</b><div style={muted}>Students</div></div>
              <div style={{ ...box, flex: 1, minWidth: 120 }}><b style={{ fontSize: 20 }}>{myClasses.length}</b><div style={muted}>Classes taught</div></div>
            </div>
          )}
          {tab === 'Classes & Students' && (myClasses.length === 0 ? <div style={muted}>No classes are assigned to {t.label} in Setup &gt; Classes &amp; Divisions.</div> : myClasses.map(c => {
            const r = rosterOf(c.id)
            return <div key={c.id} style={{ marginBottom: 14 }}><div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', color: '#64748b', marginBottom: 6 }}>{c.name} ({r.length})</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(190px,1fr))', gap: 6 }}>{r.length ? r.map(n => <div key={n} style={{ border: '1px solid #e2e8f0', borderRadius: 9, padding: '6px 8px', fontSize: 13 }}>{n}</div>) : <div style={muted}>Nobody</div>}</div></div>
          }))}
          {tab === 'Behaviors' && (
            <div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10, flexWrap: 'wrap' }}><b>Behaviors for class</b>
                <select value={behCls} onChange={e => setBehCls(e.target.value)} style={inp}>{myClasses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                {msg && <span style={{ ...muted, color: '#16794a' }}>{msg}</span>}</div>
              <div style={box}>
                {behs.length === 0 ? <div style={muted}>No behaviors for this class yet.</div> : behs.map(b => (
                  <div key={b.id + ':' + b.version} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '5px 0', borderBottom: '1px solid #f1f5f9' }}>
                    <span style={{ flex: 1, fontSize: 13 }}>{b.label}</span>
                    <input defaultValue={b.points} onBlur={e => e.target.value !== String(b.points) && savePoints(b, e.target.value)} style={{ ...inp, width: 70 }} />
                    <button style={{ ...btn, color: '#b42318' }} onClick={() => removeBeh(b)}>Remove</button>
                  </div>))}
                <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                  <input value={newName} onChange={e => setNewName(e.target.value)} placeholder="New behavior" style={{ ...inp, width: 240 }} />
                  <input value={newPts} onChange={e => setNewPts(e.target.value)} style={{ ...inp, width: 70 }} />
                  <button style={{ ...btn, background: '#2563eb', color: '#fff', borderColor: '#2563eb' }} onClick={addBeh}>Add behavior</button>
                </div>
                <div style={{ ...muted, marginTop: 6 }}>Change a points number and click away to save it (minus sign for a deduction).</div>
              </div>
            </div>
          )}
          {tab === 'Login' && <div style={muted}>Username and password for {t.label} are coming in the next step. Existing logins keep working.</div>}
        </div>
      </div>
    </div>
  )
}
