import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import { loadClasses, type PersistedClass } from '../services/schoolStructureService'
import { loadAdditionalClassMemberships } from '../services/classMembershipService'
import { createStudentRecord } from '../services/studentsAdminService'
import { listRegisterAccounts, createRegisterAccount, resetRegisterPin, type RegisterAccountSummary } from '../services/registerAccountsService'

const TABS = ['Overview', 'Points', 'Purchases', 'Canteen', 'Classes']
const box: React.CSSProperties = { border: '1px solid #e2e8f0', borderRadius: 12, padding: 12, background: '#fff' }
const muted: React.CSSProperties = { color: '#64748b', fontSize: 12 }
const inp: React.CSSProperties = { padding: '6px 9px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13 }
const btn: React.CSSProperties = { border: '1px solid #e2e8f0', background: '#fff', borderRadius: 8, padding: '6px 11px', fontSize: 12, cursor: 'pointer' }
const primary: React.CSSProperties = { ...btn, background: '#2563eb', color: '#fff', borderColor: '#2563eb' }
const nameOf = (s: any) => s?.name || [s?.first_name, s?.last_name].filter(Boolean).join(' ') || ('Student ' + s?.id)

export default function StudentCardsSection() {
  const [students, setStudents] = useState<any[]>([])
  const [classes, setClasses] = useState<PersistedClass[]>([])
  const [assign, setAssign] = useState<{ student_id: number; class_id: string }[]>([])
  const [extra, setExtra] = useState<{ student_id: number; class_id: string }[]>([])
  const [sid, setSid] = useState<number | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [addName, setAddName] = useState('')
  const [addClassId, setAddClassId] = useState('')
  const [addBusy, setAddBusy] = useState(false)
  const [addMsg, setAddMsg] = useState('')
  const closeAdd = () => { setAddOpen(false); setAddName(''); setAddClassId(''); setAddMsg('') }
  const saveNewStudent = async () => {
    const name = addName.trim().replace(/\s+/g, ' ')
    const cls = classes.find(c => c.id === addClassId)
    if (name.length < 3) return setAddMsg('Enter the full name')
    if (!cls) return setAddMsg('Pick his class')
    if (students.some(s => nameOf(s).toLowerCase() === name.toLowerCase())) return setAddMsg('A student with that name already exists')
    setAddBusy(true); setAddMsg('')
    try {
      const { data: u } = await supabase.auth.getUser()
      const label = cls.grade || cls.name
      await createStudentRecord({ name, className: label, grade: cls.grade || label, status: 'not-arrived' }, u?.user?.email || 'admin')
      const { data: row, error: e1 } = await supabase.from('students').select('*').eq('name', name).order('id', { ascending: false }).limit(1)
      if (e1 || !row || !row[0]) throw new Error(e1?.message || 'Student was saved but could not be loaded. Reload the page.')
      const { error: e2 } = await supabase.from('student_class_assignments').insert({ student_id: row[0].id, class_id: cls.id })
      if (e2) throw new Error(e2.message)
      setStudents(p => [...p, row[0]].sort((a, b) => nameOf(a).localeCompare(nameOf(b))))
      setAssign(p => [...p, { student_id: row[0].id, class_id: cls.id }])
      closeAdd()
    } catch (e: any) { setAddMsg(e.message || 'Could not add student') } finally { setAddBusy(false) }
  }
  const [tab, setTab] = useState('Overview')
  const [range, setRange] = useState<'day' | 'week' | 'month'>('week')
  const [events, setEvents] = useState<any[]>([])
  const [buys, setBuys] = useState<any[]>([])
  const [regs, setRegs] = useState<RegisterAccountSummary[] | null>(null)
  const [pin, setPin] = useState('')
  const [pins, setPins] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState('')
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 3500) }

  useEffect(() => {
    Promise.all([
      supabase.from('students').select('*').then(r => r.data || []),
      loadClasses(),
      supabase.from('student_class_assignments').select('student_id,class_id').then(r => r.data || []),
      loadAdditionalClassMemberships().catch(() => []),
    ]).then(([s, c, a, x]) => {
      const withClass = new Set((a as any[]).map(r => r.student_id))
      const sorted = (s as any[]).filter(x => withClass.has(x.id) && !/^(test\b|pinchas eliyahu barber)/i.test(nameOf(x))).sort((p, q) => nameOf(p).localeCompare(nameOf(q)))
      setStudents(sorted); setClasses(c); setAssign(a as any[]); setExtra(x as any[]); setSid(null); setLoading(false)
    })
  }, [])

  useEffect(() => {
    if (sid == null) return
    const d = new Date(); d.setDate(d.getDate() - 31)
    supabase.from('points_events').select('points_delta,reason,staff_name,created_at').eq('student_id', sid).gte('created_at', d.toISOString()).order('created_at', { ascending: false }).limit(2000).then(r => setEvents(r.data || []))
    supabase.from('store_redemptions').select('item_name,cost,created_at').eq('student_id', sid).order('created_at', { ascending: false }).limit(200).then(r => setBuys(r.data || []))
  }, [sid])
  useEffect(() => { if (tab === 'Canteen' && !regs) listRegisterAccounts().then(setRegs).catch(() => setRegs([])) }, [tab, regs])
  useEffect(() => { if (tab === 'Canteen') supabase.from('register_pins').select('user_id,pin').then(r => { const m: Record<string, string> = {}; (r.data || []).forEach((x: any) => { m[x.user_id] = x.pin }); setPins(m) }) }, [tab, regs])

  const st = students.find(s => s.id === sid)
  const myClasses = useMemo(() => classes.filter(c => [...assign, ...extra].some(r => r.student_id === sid && r.class_id === c.id)), [classes, assign, extra, sid])
  const start = () => { const d = new Date(); d.setHours(0, 0, 0, 0); if (range === 'week') d.setDate(d.getDate() - d.getDay()); if (range === 'month') d.setDate(1); return d.getTime() }
  const inRange = events.filter(e => new Date(e.created_at).getTime() >= start() && e.points_delta > 0)
  const earned = inRange.reduce((a, e) => a + e.points_delta, 0)
  const days = Math.max(1, Math.ceil((Date.now() - start()) / 86400000))
  const byReason = new Map<string, number>(); inRange.forEach(e => byReason.set(e.reason, (byReason.get(e.reason) || 0) + e.points_delta))
  const monthBuys = buys.filter(b => new Date(b.created_at).getMonth() === new Date().getMonth())
  const fav = (() => { const m = new Map<string, number>(); buys.forEach(b => m.set(b.item_name, (m.get(b.item_name) || 0) + 1)); return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '-' })()
  const reg = regs?.find(r => st && r.displayName.trim().toLowerCase() === nameOf(st).trim().toLowerCase())

  const turnOn = async () => {
    if (!st) return
    if (!/^\d{4}$/.test(pin)) return flash('PIN must be exactly 4 digits')
    try { await createRegisterAccount({ displayName: nameOf(st), password: pin }); const fresh = await listRegisterAccounts().catch(() => [] as RegisterAccountSummary[]); const mine = fresh.find(r => r.displayName.trim().toLowerCase() === nameOf(st).trim().toLowerCase()); if (mine) await supabase.from('register_pins').upsert({ user_id: mine.id, display_name: nameOf(st), pin, updated_at: new Date().toISOString() }); flash('Register login created for ' + nameOf(st) + ', PIN ' + pin + '. Copy it now.'); setPin(''); setRegs(null) } catch (e: any) { flash(e.message || 'Could not create register login') }
  }
  const newPin = async () => {
    if (!reg) return
    if (!/^\d{4}$/.test(pin)) return flash('PIN must be exactly 4 digits')
    try { await resetRegisterPin(reg.id, pin); await supabase.from('register_pins').upsert({ user_id: reg.id, display_name: reg.displayName, pin, updated_at: new Date().toISOString() }); setPins({ ...pins, [reg.id]: pin }); flash('New PIN set: ' + pin + '. Copy it now.'); setPin('') } catch (e: any) { flash(e.message || 'Could not set PIN') }
  }

  if (loading) return <div style={{ padding: 16 }}>Loading students...</div>
  if (!st) {
    if (!students.length) return <div style={{ padding: 16 }}>No students found.</div>
    const shown = students.filter(x => nameOf(x).toLowerCase().includes(q.trim().toLowerCase()))
    return (
      <div style={{ padding: 16 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
          <div style={{ fontWeight: 800, fontSize: 18 }}>All students</div>
          <span style={muted}>{shown.length} of {students.length}</span>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search a student..." style={{ ...inp, marginLeft: 'auto', width: 240 }} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(210px,1fr))', gap: 12 }}>
          <div onClick={() => setAddOpen(true)} style={{ ...box, cursor: 'pointer', border: '2px dashed #94a3b8', background: '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 120, fontWeight: 800, color: '#244e7a' }}>+ Add Student</div>
            {addOpen && (
              <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
                <div style={{ ...box, width: '100%', maxWidth: 440, display: 'grid', gap: 8 }}>
                  <div style={{ fontWeight: 800, fontSize: 18 }}>Add Student</div>
                  <input style={inp} placeholder="Full name" value={addName} onChange={e => setAddName(e.target.value)} />
                  <select style={inp} value={addClassId} onChange={e => setAddClassId(e.target.value)}>
                    <option value="">Pick his class</option>
                    {[...classes].sort((a, b) => a.name.localeCompare(b.name)).map(c => <option key={c.id} value={c.id}>{c.name}{c.teacher ? ' (' + c.teacher + ')' : ''}</option>)}
                  </select>
                  <div style={muted}>He starts as Not Arrived. Pick his main (homeroom) class; his other classes follow the same group.</div>
                  {addMsg && <div role="alert" style={{ color: '#b91c1c', fontSize: 13 }}>{addMsg}</div>}
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button style={{ ...primary, flex: 1 }} disabled={addBusy} onClick={() => void saveNewStudent()}>{addBusy ? 'Saving...' : 'Save Student'}</button>
                    <button style={btn} onClick={closeAdd}>Cancel</button>
                  </div>
                </div>
              </div>
            )}
            
            {shown.map(x => {
            const a = assign.find(r => r.student_id === x.id)
            const cls = classes.find(c => c.id === a?.class_id)
            const ini = nameOf(x).split(' ').filter(Boolean).slice(0, 2).map((w: string) => w[0]?.toUpperCase()).join('')
            return (
              <div key={x.id} onClick={() => { setSid(x.id); setTab('Overview') }} style={{ ...box, cursor: 'pointer', textAlign: 'center' }}>
                <div style={{ width: 48, height: 48, borderRadius: 999, background: '#dcfce7', color: '#166534', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 8px' }}>{ini}</div>
                <div style={{ fontWeight: 700 }}>{nameOf(x)}</div>
                <div style={muted}>{cls ? cls.name : 'No class'}</div>
                <div style={{ marginTop: 6, fontSize: 13, fontWeight: 700 }}>{x.token_balance ?? 0} pts</div>
              </div>
            )
          })}
        </div>
      </div>
    )
  }
  const kpi = (v: string | number, l: string) => <div style={{ ...box, flex: 1, minWidth: 130 }}><b style={{ fontSize: 20 }}>{v}</b><div style={muted}>{l}</div></div>
  return (
    <div style={{ padding: 12, maxWidth: 1000, margin: '0 auto' }}>
      <div style={{ ...box, padding: 0 }}>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', padding: 16, flexWrap: 'wrap' }}>
          <div style={{ width: 64, height: 64, borderRadius: '50%', background: '#dcfce7', color: '#166534', display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: 22 }}>{nameOf(st).split(' ').map(x => x[0]).join('').slice(0, 2).toUpperCase()}</div>
          <div><div style={{ fontWeight: 800, fontSize: 20 }}>{nameOf(st)}</div>
            <button style={btn} onClick={() => setSid(null)}>All students</button> <select value={sid ?? ''} onChange={e => setSid(+e.target.value)} style={{ ...inp, marginTop: 6, maxWidth: 240 }}>{students.map(s => <option key={s.id} value={s.id}>{nameOf(s)}</option>)}</select></div>
          <span style={{ borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 700, background: '#eef2ff', color: '#3730a3' }}>{st.token_balance ?? 0} pts balance</span>
        </div>
        <div style={{ display: 'flex', gap: 4, borderTop: '1px solid #e2e8f0', padding: '0 10px', overflow: 'auto' }}>
          {TABS.map(x => <div key={x} onClick={() => setTab(x)} style={{ padding: '11px 13px', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: tab === x ? '#2563eb' : '#64748b', borderBottom: '3px solid ' + (tab === x ? '#2563eb' : 'transparent'), whiteSpace: 'nowrap' }}>{x}</div>)}
        </div>
        <div style={{ padding: 16 }}>
          {msg && <div style={{ ...muted, color: '#16794a', marginBottom: 8 }}>{msg}</div>}
          {tab === 'Overview' && <div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>{kpi(st.token_balance ?? 0, 'Points balance')}{kpi(earned, 'Earned (' + range + ')')}{kpi((earned / days).toFixed(1), 'Average per day')}{kpi(monthBuys.length, 'Purchases this month')}</div>
            <div style={box}><div style={{ fontWeight: 700, marginBottom: 6 }}>Classes</div>{myClasses.length ? myClasses.map(c => <div key={c.id} style={{ fontSize: 13, padding: '3px 0' }}><b>{c.name}</b> <span style={muted}>{c.teacher}</span></div>) : <div style={muted}>No classes</div>}</div></div>}
          {tab === 'Points' && <div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}><b>Points earned</b><span style={{ flex: 1 }} />{(['day', 'week', 'month'] as const).map(r => <span key={r} onClick={() => setRange(r)} style={{ cursor: 'pointer', borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 700, border: '1px solid #e2e8f0', background: range === r ? '#e8f6ee' : '#fff', color: range === r ? '#16794a' : '#1f2937' }}>{r === 'day' ? 'Today' : r === 'week' ? 'This week' : 'This month'}</span>)}</div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>{kpi(earned, 'Earned')}{kpi((earned / days).toFixed(1), 'Average per day')}</div>
            <div style={box}><div style={{ fontWeight: 700, marginBottom: 6 }}>Where the points came from</div>{[...byReason.entries()].sort((a, b) => b[1] - a[1]).map(([r, v]) => <div key={r} style={{ display: 'flex', fontSize: 13, padding: '3px 0' }}><span style={{ flex: 1 }}>{r}</span><b>{v}</b></div>)}{byReason.size === 0 && <div style={muted}>No points in this period.</div>}</div></div>}
          {tab === 'Purchases' && <div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>{kpi(monthBuys.length, 'Purchases this month')}{kpi(monthBuys.reduce((a, b) => a + b.cost, 0), 'Points spent this month')}{kpi(fav, 'Favorite item')}</div>
            <div style={box}>{buys.slice(0, 30).map((b, i) => <div key={i} style={{ display: 'flex', fontSize: 13, padding: '4px 0', borderBottom: '1px solid #f1f5f9' }}><span style={{ width: 150 }} className="muted">{new Date(b.created_at).toLocaleString()}</span><span style={{ flex: 1 }}>{b.item_name}</span><b>{b.cost}</b></div>)}{buys.length === 0 && <div style={muted}>No purchases yet.</div>}</div></div>}
          {tab === 'Canteen' && <div style={{ ...box, maxWidth: 520 }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>Canteen register login</div>
            {!regs ? <div style={muted}>Loading...</div> : reg ? <div>
              <div style={{ fontSize: 13, marginBottom: 6 }}>Can work at the canteen: <b>Yes</b> - register name <b>{reg.displayName}</b> ({reg.active ? 'Active' : 'Inactive'})</div>
              <div style={{ fontSize: 13, marginBottom: 6 }}>Current PIN: {pins[reg.id] ? <b style={{ letterSpacing: 2 }}>{pins[reg.id]}</b> : <span style={muted}>not saved yet - set a new PIN below to see it here</span>}</div>
              <div style={{ display: 'flex', gap: 8 }}><input value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="new 4-digit PIN" style={{ ...inp, width: 150 }} /><button style={primary} onClick={newPin}>Set new PIN</button></div>
              <div style={{ ...muted, marginTop: 6 }}>To turn this login off, use Setup &gt; Canteen Registers.</div>
            </div> : <div>
              <div style={{ fontSize: 13, marginBottom: 6 }}>Can work at the canteen: <b>No</b></div>
              <div style={{ display: 'flex', gap: 8 }}><input value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="4-digit PIN" style={{ ...inp, width: 150 }} /><button style={primary} onClick={turnOn}>Turn on for {nameOf(st).split(' ')[0]}</button></div>
              <div style={{ ...muted, marginTop: 6 }}>Creates a register login named {nameOf(st)}. He can only look up students and use the Token Store checkout.</div>
            </div>}
          </div>}
          {tab === 'Classes' && <div style={box}>{myClasses.length ? myClasses.map(c => <div key={c.id} style={{ display: 'flex', fontSize: 13, padding: '5px 0', borderBottom: '1px solid #f1f5f9' }}><b style={{ flex: 1 }}>{c.name}</b><span style={muted}>{c.teacher}</span></div>) : <div style={muted}>No classes</div>}<div style={{ ...muted, marginTop: 8 }}>Change classes from Teacher Cards (Add / change students).</div></div>}
        </div>
      </div>
    </div>
  )
}
