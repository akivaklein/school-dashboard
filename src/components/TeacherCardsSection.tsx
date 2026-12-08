import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import { loadClasses, upsertClass, type PersistedClass } from '../services/schoolStructureService'
import { loadAdditionalClassMemberships, addStudentToClass, removeStudentFromClass } from '../services/classMembershipService'
import { listDashboardUsers, updateDashboardUser, createClassroomUser, setClassroomUserPassword, type ManagedDashboardUser } from '../services/userManagementService'
import { mergePermissionsForRole, PERMISSION_SECTIONS, PERMISSION_LEVELS, type PermissionMatrix } from '../utils/permissions'
import { loadClassBehaviors, saveClassBehavior, type ClassBehaviorOption } from '../services/classBehaviorOptionsService'

const BASE_TEACHERS = [
  { label: 'Rabbi Schultz', shift: 'Morning', re: /rabbi\s+.*(schul|shultz)/i },
  { label: 'Rabbi Shimborsky', shift: 'Morning', re: /rabbi\s+.*(shimbor|schimbor)/i },
  { label: 'Rabbi Klein', shift: 'Afternoon', re: /rabbi\s+.*klein/i },
  { label: 'Rabbi Markowitz', shift: 'Afternoon', re: /rabbi\s+.*(markow|markov)/i },
]
const TABS = ['Overview', 'Classes & Students', 'Behaviors', 'Points & Averages', 'Permissions', 'Login']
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
  const [pick, setPick] = useState<string | null>(null)
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [confirm, setConfirm] = useState<string[] | null>(null)
  const [q, setQ] = useState('')
  const [users, setUsers] = useState<ManagedDashboardUser[] | null>(null)
  const [uname, setUname] = useState('')
  const [pw, setPw] = useState('')
  const [shownPw, setShownPw] = useState('')
  const [copyFrom, setCopyFrom] = useState('')
  const [perms, setPerms] = useState<PermissionMatrix | null>(null)
  const [permFor, setPermFor] = useState('')
  const [events, setEvents] = useState<{ student_id: number; staff_name: string; points_delta: number; created_at: string }[] | null>(null)
  const [range, setRange] = useState<'day' | 'week' | 'month'>('day')
  const [behCls, setBehCls] = useState('')
  const [behs, setBehs] = useState<ClassBehaviorOption[]>([])
  const [msg, setMsg] = useState('')
  const [posName, setPosName] = useState('')
  const [posPts, setPosPts] = useState('1')
  const [negName, setNegName] = useState('')
  const [negPts, setNegPts] = useState('1')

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

  const TEACHERS = useMemo(() => {
    const out: { label: string; shift: string; re: RegExp }[] = [...BASE_TEACHERS]
    const seen = new Set<string>()
    for (const c of classes) {
      const nm = String(c.teacher || '').trim()
      if (!nm || !String(c.id).startsWith('tc-') || seen.has(nm.toLowerCase())) continue
      seen.add(nm.toLowerCase())
      out.push({ label: nm, shift: '', re: new RegExp('^' + nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i') })
    }
    return out
  }, [classes])
  const [addOpen, setAddOpen] = useState(false)
  const [addName, setAddName] = useState('')
  const [addUser, setAddUser] = useState('')
  const [addPw, setAddPw] = useState('')
  const [addHome, setAddHome] = useState('')
  const [addSubs, setAddSubs] = useState<Set<string>>(new Set())
  const [addNewSub, setAddNewSub] = useState('')
  const [extraSubs, setExtraSubs] = useState<string[]>([])
  const [addBusy, setAddBusy] = useState(false)
  const [newClsName, setNewClsName] = useState('')
  const [addDone, setAddDone] = useState<{ name: string; username: string; password: string } | null>(null)
  const slugOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const addSubjectOptions = useMemo(() => {
    const s = new Set<string>(['Gemara', 'Mishna', 'Halacha', 'Math', 'Reading'])
    classes.forEach(c => { if (String(c.id).startsWith('tc-') && c.name && c.name !== c.grade) s.add(c.name) })
    extraSubs.forEach(x => s.add(x))
    return [...s]
  }, [classes, extraSubs])
  const closeAdd = () => { setAddOpen(false); setAddDone(null); setAddName(''); setAddUser(''); setAddPw(''); setAddHome(''); setAddSubs(new Set()); setAddNewSub('') }
  const saveNewTeacher = async () => {
    const name = addName.trim()
    const uname = addUser.trim().toLowerCase()
    const subs = [...addSubs]
    if (name.length < 3) return flash('Enter the teacher name')
    if (!/^[a-z0-9][a-z0-9_-]{2,39}$/.test(uname)) return flash('Username: 3 to 40 letters or numbers, no spaces')
    if (subs.length === 0 && !addHome.trim()) return flash('Pick at least one subject')
    if (TEACHERS.some(x => x.label.toLowerCase() === name.toLowerCase())) return flash('A teacher with that name already exists')
    const pwd = addPw.trim() || Array.from(crypto.getRandomValues(new Uint8Array(10))).map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('')
    if (pwd.length < 8) return flash('Password needs at least 8 characters')
    setAddBusy(true)
    try {
      const key = 'tc-' + slugOf(name) + '-' + Math.random().toString(36).slice(2, 6)
      const names = [...(addHome.trim() ? [addHome.trim()] : []), ...subs]
      const ids: string[] = []
      for (const cn of names) {
        const id = key + '-' + slugOf(cn)
        const ok = await upsertClass({ id, name: cn, grade: addHome.trim(), teacher: name, divisionKey: key })
        if (!ok) throw new Error('Could not create class ' + cn)
        ids.push(id)
      }
      await createClassroomUser({ displayName: name, username: uname, password: pwd, role: 'teacher', classIds: ids, permissions: mergePermissionsForRole('teacher', undefined as any) })
      setClasses(await loadClasses())
      setAddDone({ name, username: uname, password: pwd })
    } catch (e: any) { flash(e.message || 'Could not add teacher') } finally { setAddBusy(false) }
  }
  const t = TEACHERS[ti]
  const myClasses = useMemo(() => classes.filter(c => t.re.test(c.teacher || '')), [classes, t])
  const addClassToTeacher = async () => {
    const cn = newClsName.trim()
    if (!cn) return flash('Type the class or subject name first.')
    if (myClasses.some(c => c.name.trim().toLowerCase() === cn.toLowerCase())) return flash(t.label + ' already has a class called ' + cn)
    setAddBusy(true)
    try {
      const id = 'xc-' + slugOf(t.label) + '-' + slugOf(cn) + '-' + Math.random().toString(36).slice(2, 6)
      const ok = await upsertClass({ id, name: cn, grade: myClasses[0]?.grade || '', teacher: t.label, divisionKey: id })
      if (!ok) throw new Error('Could not create class ' + cn)
      setClasses(await loadClasses())
      setNewClsName('')
      flash('Added ' + cn + ' to ' + t.label + '. Now tap Add / change students to pick his boys.')
    } catch (e: any) { flash(e.message || 'Could not add class') } finally { setAddBusy(false) }
  }
  const nameOf = (s: any) => s.name || [s.first_name, s.last_name].filter(Boolean).join(' ') || ('Student ' + s.id)
  const divIds = (divKey?: string) => new Set(assign.filter(r => classes.find(c => c.id === r.class_id)?.division_key === divKey && students.some(x => x.id === r.student_id && !/^(test\b|pinchas eliyahu barber)/i.test(nameOf(x)))).map(r => r.student_id))
  const membersOf = (classId: string) => {
    const ok = divIds(classes.find(c => c.id === classId)?.division_key)
    return [...new Set([...assign, ...extra].filter(r => r.class_id === classId && ok.has(r.student_id)).map(r => r.student_id))]
  }
  const classNamesOf = (sid: number) => [...new Set([...assign, ...extra].filter(r => r.student_id === sid).map(r => classes.find(c => c.id === r.class_id)?.name).filter(Boolean))].join('  ')
  const rosterOf = (classId: string) => { const ids = new Set(membersOf(classId)); return students.filter(s => ids.has(s.id)).map(nameOf).sort() }
  const totalBoys = new Set(myClasses.flatMap(c => membersOf(c.id))).size

  useEffect(() => { setBehCls(myClasses[0]?.id || '') }, [ti, classes])
  const refreshBehs = async () => { if (behCls) setBehs(await loadClassBehaviors(behCls, false).catch(() => [])); else setBehs([]) }
  useEffect(() => { refreshBehs() }, [behCls])
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 2500) }
  const BASIC_KEY = 'tc_basic_behaviors_v1'
  const [basic, setBasic] = useState<{ label: string; points: number }[]>(() => { try { const x = localStorage.getItem('tc_basic_behaviors_v1'); if (x) return JSON.parse(x) } catch { /* ignore */ } return [{ label: 'Great effort', points: 2 }, { label: 'Helping a friend', points: 2 }, { label: 'Excellent participation', points: 1 }, { label: 'On time and ready', points: 1 }, { label: 'Talking out of turn', points: -1 }, { label: 'Out of seat', points: -1 }, { label: 'Disrespect', points: -2 }, { label: 'Not prepared', points: -1 }] })
  const [bLabel, setBLabel] = useState('')
  const [unsel, setUnsel] = useState<string[]>([])
  const [basicOpen, setBasicOpen] = useState(false)
  const [bPts, setBPts] = useState('')
  const saveBasic = (l: { label: string; points: number }[]) => { setBasic(l); try { localStorage.setItem(BASIC_KEY, JSON.stringify(l)) } catch { /* ignore */ } supabase.from('teacher_card_settings').upsert({ key: 'basic_behaviors', value: { items: l }, updated_at: new Date().toISOString() }).then(r => { if (r.error) flash('Saved on this computer only: ' + r.error.message) }) }
  useEffect(() => { supabase.from('teacher_card_settings').select('value').eq('key', 'basic_behaviors').maybeSingle().then(r => { const it = (r.data as any)?.value?.items; if (Array.isArray(it) && it.length) setBasic(it) }) }, [])
  const addBasic = (sign: 1 | -1) => { const p = Math.abs(parseInt(bPts, 10)); if (!bLabel.trim() || isNaN(p) || p === 0) return flash('Enter a name and a points number'); saveBasic([...basic, { label: bLabel.trim(), points: sign * p }]); setBLabel(''); setBPts('') }
  const applyBasic = async (replace: boolean) => {
    const targets = classes.filter(c => TEACHERS.some(t => t.re.test(c.teacher || '')) && !unsel.includes(c.id))
    if (!window.confirm((replace ? 'REPLACE every behavior' : 'ADD the basic behaviors') + ' on ' + targets.length + ' classes of the four teachers? ' + (replace ? 'Old behaviors will be archived.' : 'Existing ones are kept.'))) return
    try {
      for (const c of targets) {
        const ex = await loadClassBehaviors(c.id, false).catch(() => [] as ClassBehaviorOption[])
        let keep = ex
        if (replace) { for (const b of ex) await saveClassBehavior(c.id, { label: b.label, points: b.points, sort_order: b.sort_order, enabled: false }, b, true); keep = [] }
        let order = keep.length
        for (const b of basic) { const hit = keep.find(k => k.label.toLowerCase() === b.label.toLowerCase()); if (hit) { if (hit.points !== b.points) await saveClassBehavior(c.id, { label: hit.label, points: b.points, sort_order: hit.sort_order, enabled: true }, hit); continue } order += 1; await saveClassBehavior(c.id, { label: b.label, points: b.points, sort_order: order, enabled: true }) }
      }
      flash('Basic behaviors applied to ' + targets.length + ' classes'); await refreshBehs()
    } catch (e) { flash(e instanceof Error ? e.message : 'Could not apply') }
  }
  const savePoints = async (b: ClassBehaviorOption, v: string) => {
    const p = parseInt(v, 10)
    if (isNaN(p) || p === 0) { flash('Points must be a number, not 0'); return refreshBehs() }
    try { await saveClassBehavior(behCls, { label: b.label, points: p, sort_order: b.sort_order, enabled: b.enabled }, b); flash('Points updated'); refreshBehs() } catch (e: any) { flash(e.message || 'Could not save') }
  }
  const addBeh = async (sign: 1 | -1) => {
    const name = sign === 1 ? posName : negName
    const p = Math.abs(parseInt(sign === 1 ? posPts : negPts, 10)) * sign
    if (!behCls || !name.trim() || isNaN(p) || p === 0) return flash('Enter a name and a points number')
    try { await saveClassBehavior(behCls, { label: name.trim(), points: p, sort_order: behs.length + 1, enabled: true }); sign === 1 ? setPosName('') : setNegName(''); flash('Behavior added'); refreshBehs() } catch (e: any) { flash(e.message || 'Could not add') }
  }
  const removeBeh = async (b: ClassBehaviorOption) => {
    try { await saveClassBehavior(behCls, { label: b.label, points: b.points, sort_order: b.sort_order, enabled: false }, b, true); flash('Behavior removed'); refreshBehs() } catch (e: any) { flash(e.message || 'Could not remove') }
  }

  const subjectOf = (n: string) => /math/i.test(n) ? 'Math' : /read/i.test(n) ? 'Reading' : /gemara|mishna/i.test(n) ? 'Learning' : /grade/i.test(n) ? 'Homeroom' : 'Other:' + n
  const extraClassOf = (sid: number, subj: string) => { const r = [...assign, ...extra].find(e => e.student_id === sid && subjectOf(classes.find(c => c.id === e.class_id)?.name || '') === subj); return r ? classes.find(c => c.id === r.class_id) : undefined }
  const startPick = (c: PersistedClass) => { setPick(c.id); setConfirm(null); setQ(''); setPicked(new Set(membersOf(c.id))) }
  const planChanges = () => {
    const c = classes.find(x => x.id === pick); if (!c) return null
    const subj = subjectOf(c.name); const mv: [any, any][] = []; const ad: any[] = []; const rm: any[] = []
    students.filter(st => divIds(c.division_key).has(st.id)).forEach(st => { const inHere = [...assign, ...extra].some(e => e.student_id === st.id && e.class_id === c.id); const want = picked.has(st.id)
      if (want && !inHere) { const cur = extraClassOf(st.id, subj); cur ? mv.push([st, cur]) : ad.push(st) } else if (!want && inHere) rm.push(st) })
    return { c, mv, ad, rm }
  }
  const applyPlan = async () => {
    const pl = planChanges(); if (!pl) return
    try {
      if (subjectOf(pl.c.name) === 'Homeroom') {
        for (const st of [...pl.mv.map(m => m[0]), ...pl.ad]) { const { error } = await supabase.from('student_class_assignments').upsert({ student_id: st.id, class_id: pl.c.id, division_key: pl.c.division_key, updated_by: 'Admin' }, { onConflict: 'student_id' }); if (error) throw error }
        const { data: a2 } = await supabase.from('student_class_assignments').select('student_id,class_id'); setAssign((a2 || []) as any)
        flash(pl.c.name + ': ' + (pl.ad.length + pl.mv.length) + ' updated'); setPick(null); setConfirm(null); return
      }
      for (const [st, cur] of pl.mv) { await removeStudentFromClass(st.id, cur.id); await addStudentToClass(st.id, pl.c.id, pl.c.name, 'Admin') }
      for (const st of pl.ad) await addStudentToClass(st.id, pl.c.id, pl.c.name, 'Admin')
      for (const st of pl.rm) await removeStudentFromClass(st.id, pl.c.id)
      setExtra(await loadAdditionalClassMemberships().catch(() => extra) as any)
      flash(pl.c.name + ': ' + pl.ad.length + ' added, ' + pl.mv.length + ' switched, ' + pl.rm.length + ' removed'); setPick(null); setConfirm(null)
    } catch (e: any) { flash(e.message || 'Could not save') }
  }
  const savePick = () => {
    const pl = planChanges(); if (!pl) return
    if (!pl.mv.length && !pl.ad.length && !pl.rm.length) return flash('No changes to save')
    if (!pl.mv.length && !pl.rm.length) return applyPlan()
    setConfirm([...pl.mv.map(([st, cur]) => 'Switch ' + nameOf(st) + ' from ' + cur.name + ' to ' + pl.c.name + '? He will be taken off ' + cur.name + '.'), ...pl.rm.map(st => 'Take ' + nameOf(st) + ' off ' + pl.c.name + '?')])
  }
  useEffect(() => {
    if (tab !== 'Points & Averages' || events) return
    const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0)
    supabase.from('points_events').select('student_id,staff_name,points_delta,created_at').gte('created_at', d.toISOString()).limit(20000).then(r => setEvents((r.data || []) as any))
  }, [tab, events])
  const rangeStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); if (range === 'week') d.setDate(d.getDate() - d.getDay()); if (range === 'month') d.setDate(1); return d.getTime() }
  const loadUsers = () => listDashboardUsers().then(setUsers).catch(() => setUsers([]))
  useEffect(() => { if (tab === 'Login' && !users) loadUsers() }, [tab, users])
  const genPw = () => { const w = ['river', 'lamp', 'stone', 'maple', 'tiger', 'cloud', 'amber', 'piano']; setPw(w[Math.floor(Math.random() * 8)] + '-' + w[Math.floor(Math.random() * 8)] + '-' + (100 + Math.floor(Math.random() * 900))) }
  const resetPassword = async (userId: string) => {
    if (pw.length < 8) return flash('Password needs at least 8 characters (or press Generate)')
    try { await setClassroomUserPassword(userId, pw); setShownPw(pw); setPw(''); flash('Password changed. Copy it now, it will not be shown again.') } catch (e: any) { flash(e.message || 'Could not change password') }
  }
  const createLogin = async () => {
    if (!/^[a-z0-9][a-z0-9_-]{2,39}$/.test(uname.trim().toLowerCase())) return flash('Username: 3 to 40 letters or numbers, no spaces')
    if (pw.length < 8) return flash('Password needs at least 8 characters')
    try {
      await createClassroomUser({ displayName: t.label, username: uname.trim().toLowerCase(), password: pw, role: 'teacher', classIds: myClasses.map(c => c.id), permissions: mergePermissionsForRole('teacher', undefined as any) })
      setShownPw(pw); setPw(''); setUsers(null); flash('Login created. Copy the password now, it will not be shown again.')
    } catch (e: any) { flash(e.message || 'Could not create login') }
  }
  useEffect(() => { if (tab === 'Permissions' && !users) loadUsers() }, [tab, users])
  const loginOf = (te: typeof TEACHERS[number]) => (users || []).find(u => te.re.test(u.displayName || ''))
  useEffect(() => { const u = users ? loginOf(t) : undefined; if (u && permFor !== u.id) { setPerms(mergePermissionsForRole(u.role, u.permissions)); setPermFor(u.id) } }, [users, ti, tab])
  const savePerms = async (targets: typeof TEACHERS) => {
    if (!perms || !users) return
    try {
      for (const te of targets) { const u = loginOf(te); if (!u) continue
        await updateDashboardUser({ userId: u.id, displayName: u.displayName, role: u.role, active: u.active, permissions: perms, classIds: u.classIds })
      }
      setUsers(null); setPermFor(''); flash(targets.length > 1 ? 'Saved for all teachers that have a login' : 'Permissions saved')
    } catch (e: any) { flash(e.message || 'Could not save permissions') }
  }
  const copyBehaviors = async () => {
    const from = classes.find(c => c.id === copyFrom), to = classes.find(c => c.id === behCls)
    if (!from || !to || from.id === to.id) return flash('Pick a different class to copy from')
    if (!window.confirm('Replace the behaviors in ' + to.name + ' with the ones from ' + from.name + '?')) return
    try {
      const src = await loadClassBehaviors(from.id, false)
      for (const b of behs) await saveClassBehavior(to.id, { label: b.label, points: b.points, sort_order: b.sort_order, enabled: false }, b, true)
      for (const b of src) await saveClassBehavior(to.id, { label: b.label, points: b.points, sort_order: b.sort_order, enabled: true })
      flash('Copied from ' + from.name); refreshBehs()
    } catch (e: any) { flash(e.message || 'Could not copy') }
  }
  const infoFor = (te: typeof TEACHERS[number]) => {
    const cl = classes.filter(c => te.re.test(c.teacher || ''))
    const ids = new Set(cl.flatMap(c => membersOf(c.id)))
    return { cl, boys: ids.size }
  }
  if (loading) return <div style={{ padding: 16 }}>Loading teachers...</div>
  const basicPanel = (
            <div style={{ ...box, marginBottom: 14, background: '#f8fafc' }}>
              <div onClick={() => setBasicOpen(o => !o)} style={{ fontWeight: 800, cursor: 'pointer', userSelect: 'none' }}>{basicOpen ? '\u25BE' : '\u25B8'} Basic behaviors (for every class) <span style={{ ...muted, fontWeight: 400 }}>{basicOpen ? '- click to hide' : '- click to open'}</span></div>
              {basicOpen && <>
              <div style={{ ...muted, marginBottom: 8 }}>Edit this one list, then apply it to all four teachers' classes. Each class can still be customized below.</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: 14 }}>
                {([1, -1] as const).map(sg => (
                  <div key={sg}>
                    <div style={{ fontWeight: 700, color: sg === 1 ? '#16794a' : '#b45309' }}>{sg === 1 ? 'Positive' : 'Needs work'}</div>
                    {basic.filter(b => (sg === 1 ? b.points > 0 : b.points < 0)).map(b => (
                      <div key={b.label} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 0', borderBottom: '1px solid #f1f5f9' }}>
                        <span style={{ flex: 1, fontSize: 13 }}>{b.label}</span>
                        <input defaultValue={b.points} onBlur={e => { const v = parseInt(e.target.value, 10); if (!isNaN(v) && v !== 0 && Math.sign(v) === sg) saveBasic(basic.map(x => x === b ? { ...x, points: v } : x)) }} style={{ ...inp, width: 56, textAlign: 'center' }} />
                        <button style={{ ...btn, color: '#b42318' }} onClick={() => saveBasic(basic.filter(x => x !== b))}>Remove</button>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
                <input value={bLabel} onChange={e => setBLabel(e.target.value)} placeholder="New basic behavior" style={{ ...inp, flex: 1, minWidth: 160 }} />
                <input value={bPts} onChange={e => setBPts(e.target.value)} placeholder="Points" style={{ ...inp, width: 70 }} />
                <button style={btn} onClick={() => addBasic(1)}>+ Positive</button>
                <button style={btn} onClick={() => addBasic(-1)}>+ Negative</button>
              </div>
              <div style={{ marginTop: 10 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4, flexWrap: 'wrap' }}>
                  <b style={{ fontSize: 13 }}>Apply to which classes?</b>
                  <button style={btn} onClick={() => setUnsel([])}>Select all</button>
                  <button style={btn} onClick={() => setUnsel(classes.filter(c => TEACHERS.some(t => t.re.test(c.teacher || ''))).map(c => c.id))}>Select none</button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(210px,1fr))', gap: 4 }}>
                  {classes.filter(c => TEACHERS.some(t => t.re.test(c.teacher || ''))).map(c => (
                    <label key={c.id} style={{ fontSize: 13 }}><input type="checkbox" checked={!unsel.includes(c.id)} onChange={e => setUnsel(e.target.checked ? unsel.filter(x => x !== c.id) : [...unsel, c.id])} /> {c.name} <span style={muted}>{c.teacher}</span></label>
                  ))}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                <button style={{ ...btn, background: '#1d4ed8', color: '#fff' }} onClick={() => applyBasic(false)}>Add to selected classes</button>
                <button style={{ ...btn, color: '#b42318' }} onClick={() => applyBasic(true)}>Replace selected classes with this list</button>
              </div>
              </>}
            </div>
  )
  if (!one) return (
    <div style={{ padding: 12, maxWidth: 1000, margin: '0 auto' }}>
      <div style={{ fontWeight: 800, fontSize: 16, marginBottom: 4 }}>Teacher Cards</div>
      <div style={{ ...muted, marginBottom: 12 }}>Click a card to open that teacher.</div>
      <div style={{ marginBottom: 14 }}>{basicPanel}</div>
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
        <div onClick={() => setAddOpen(true)} style={{ ...box, cursor: 'pointer', border: '2px dashed #94a3b8', background: '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 130, fontWeight: 800, color: '#244e7a' }}>+ Add Teacher</div>
        {addOpen && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
            <div style={{ ...box, background: '#fff', width: '100%', maxWidth: 560, maxHeight: '90vh', overflow: 'auto', padding: 18 }}>
              {addDone ? (
                <div>
                  <div style={{ fontWeight: 800, fontSize: 18 }}>Teacher added</div>
                  <p>{addDone.name} can now sign in. Copy this password now, it will not be shown again.</p>
                  <div style={{ ...box, background: '#f8fafc' }}>Username: <b>{addDone.username}</b><br />Password: <b>{addDone.password}</b></div>
                  <p style={muted}>His classes start with no boys. Pick his boys on the Classes &amp; Students tab (one list covers all his subjects).</p>
                  <button style={btn} onClick={closeAdd}>Done</button>
                </div>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  <div style={{ fontWeight: 800, fontSize: 18 }}>Add Teacher</div>
                  <input style={inp} placeholder="Teacher name (e.g. Rabbi Cohen)" value={addName} onChange={e => setAddName(e.target.value)} />
                  <input style={inp} placeholder="Login username (e.g. rcohen)" value={addUser} onChange={e => setAddUser(e.target.value)} />
                  <input style={inp} placeholder="Password (leave empty to auto-generate)" value={addPw} onChange={e => setAddPw(e.target.value)} />
                  <input style={inp} placeholder="Homeroom class (optional, e.g. 6th Grade)" value={addHome} onChange={e => setAddHome(e.target.value)} />
                  <div style={{ fontWeight: 700 }}>Subjects he teaches (tap to select)</div>
                  <div>
                    {addSubjectOptions.map(s => (
                      <span key={s} onClick={() => setAddSubs(p => { const n = new Set(p); if (n.has(s)) n.delete(s); else n.add(s); return n })} style={{ display: 'inline-block', padding: '8px 14px', border: '1px solid #cbd5e1', borderRadius: 999, margin: '4px 4px 0 0', cursor: 'pointer', userSelect: 'none', background: addSubs.has(s) ? '#244e7a' : '#fff', color: addSubs.has(s) ? '#fff' : '#1f2937' }}>{s}</span>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input style={{ ...inp, flex: 1 }} placeholder="New subject, e.g. Chumash" value={addNewSub} onChange={e => setAddNewSub(e.target.value)} />
                    <button style={btn} onClick={() => { const v = addNewSub.trim(); if (!v) return; setExtraSubs(p => (p.includes(v) ? p : [...p, v])); setAddSubs(p => new Set(p).add(v)); setAddNewSub('') }}>+ Add subject</button>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button style={{ ...btn, background: '#244e7a', color: '#fff', fontWeight: 700, flex: 1 }} disabled={addBusy} onClick={() => void saveNewTeacher()}>{addBusy ? 'Saving...' : 'Save Teacher'}</button>
                    <button style={btn} onClick={closeAdd}>Cancel</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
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
          {tab === 'Classes & Students' && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
              <input value={newClsName} onChange={e => setNewClsName(e.target.value)} placeholder="Add another class or subject (e.g. Halacha)" style={{ flex: 1, minWidth: 220, padding: '9px 12px', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 14 }} />
              <button type="button" disabled={addBusy} onClick={addClassToTeacher} style={{ padding: '9px 16px', border: 'none', borderRadius: 8, background: '#2563eb', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>+ Add class</button>
            </div>
          )}
          {tab === 'Classes & Students' && (myClasses.length === 0 ? <div style={muted}>No classes are assigned to {t.label} in Setup &gt; Classes &amp; Divisions.</div> : <div>
            {msg && <div style={{ ...muted, color: '#16794a', marginBottom: 8 }}>{msg}</div>}
            {myClasses.map(c => {
              const r = rosterOf(c.id)
              return <div key={c.id} style={{ marginBottom: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}><span style={{ fontSize: 11, fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', color: '#64748b' }}>{c.name} ({r.length})</span><span style={{ flex: 1 }} /><button style={{ ...btn, background: '#2563eb', color: '#fff', borderColor: '#2563eb' }} onClick={() => startPick(c)}>Add / change students</button></div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(190px,1fr))', gap: 6 }}>{r.length ? r.map(n => <div key={n} style={{ border: '1px solid #e2e8f0', borderRadius: 9, padding: '6px 8px', fontSize: 13 }}>{n}</div>) : <div style={muted}>Nobody</div>}</div>
                {pick === c.id && <div style={{ ...box, marginTop: 10 }}>
                  <div style={{ fontWeight: 700, marginBottom: 6 }}>Choose students for {c.name} <span style={muted}>({divIds(c.division_key).size} boys in this division)</span></div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search..." style={{ ...inp, width: 200 }} /><span style={muted}>Ticked = in this class. Ticking a boy who is in another {subjectOf(c.name) === 'Math' ? 'Math' : subjectOf(c.name) === 'Reading' ? 'Reading' : 'Gemara/Mishna'} class moves him here.</span></div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(210px,1fr))', gap: 6 }}>
                    {students.filter(st => divIds(c.division_key).has(st.id) && nameOf(st).toLowerCase().includes(q.toLowerCase())).sort((x, y) => nameOf(x).localeCompare(nameOf(y))).map(st => { const cur = extraClassOf(st.id, subjectOf(c.name)); const here = cur?.id === c.id
                      return <label key={st.id} style={{ display: 'flex', gap: 8, alignItems: 'center', border: '1px solid #e2e8f0', borderRadius: 9, padding: '6px 8px', fontSize: 13 }}>
                        <input type="checkbox" checked={picked.has(st.id)} onChange={e => { const n = new Set(picked); e.target.checked ? n.add(st.id) : n.delete(st.id); setPicked(n) }} />
                        <span style={{ flex: 1 }}><div>{nameOf(st)}</div><div style={muted}>{cur ? (here ? 'in this class' : 'in ' + cur.name) : 'no ' + subjectOf(c.name).replace('Other:', '') + ' class'}</div></span>{cur && !here && picked.has(st.id) ? <span style={{ ...muted, color: '#b45309', fontWeight: 700 }}>moves from {cur.name}</span> : null}</label> })}
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}><button style={{ ...btn, background: '#2563eb', color: '#fff', borderColor: '#2563eb' }} onClick={savePick}>Save class list</button><button style={btn} onClick={() => { setPick(null); setConfirm(null) }}>Close</button></div>
                </div>}
              </div>
            })}
            {confirm && <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50 }}><div style={{ background: '#fff', borderRadius: 14, padding: 18, width: 'min(460px,92vw)', maxHeight: '80vh', overflow: 'auto' }}>
              <div style={{ fontWeight: 800, marginBottom: 8 }}>{confirm.length === 1 ? 'Confirm change' : 'Confirm ' + confirm.length + ' changes'}</div>
              {confirm.map(l => <div key={l} style={{ margin: '6px 0', fontSize: 14 }}>{l}</div>)}
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}><button style={btn} onClick={() => setConfirm(null)}>Cancel</button><button style={{ ...btn, background: '#2563eb', color: '#fff', borderColor: '#2563eb' }} onClick={applyPlan}>Yes, save</button></div></div></div>}
          </div>)}
          {tab === 'Behaviors' && (
            <div>
            {basicPanel}

              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10, flexWrap: 'wrap' }}><b>Behaviors for class</b>
                <select value={behCls} onChange={e => setBehCls(e.target.value)} style={inp}>{myClasses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                <span style={{ flex: 1 }} /><select value={copyFrom} onChange={e => setCopyFrom(e.target.value)} style={inp}><option value="">Copy from...</option>{classes.filter(c => c.id !== behCls).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select><button style={btn} onClick={copyBehaviors}>Copy behaviors</button>
                {msg && <span style={{ ...muted, color: '#16794a' }}>{msg}</span>}</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))', gap: 14 }}>
                {([1, -1] as const).map(sign => { const list = behs.filter(b => (sign === 1 ? b.points > 0 : b.points < 0)); return (
                  <div key={sign} style={{ ...box, borderTop: '4px solid ' + (sign === 1 ? '#16794a' : '#b45309') }}>
                    <div style={{ fontWeight: 800, marginBottom: 2, color: sign === 1 ? '#16794a' : '#b45309' }}>{sign === 1 ? 'Positive' : 'Needs work'}</div>
                    <div style={{ ...muted, marginBottom: 8 }}>{sign === 1 ? 'Earns points' : 'Takes points away'}</div>
                    {list.length === 0 ? <div style={muted}>None yet.</div> : list.map(b => (
                      <div key={b.id + ':' + b.version} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 0', borderBottom: '1px solid #f1f5f9' }}>
                        <span style={{ flex: 1, fontSize: 13 }}>{b.label}</span>
                        <input defaultValue={b.points} onBlur={e => e.target.value !== String(b.points) && savePoints(b, e.target.value)} style={{ ...inp, width: 56, textAlign: 'center', fontWeight: 700, color: sign === 1 ? '#16794a' : '#b45309' }} />
                        <button style={{ ...btn, color: '#b42318' }} onClick={() => removeBeh(b)}>Remove</button>
                      </div>))}
                    <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                      <input value={sign === 1 ? posName : negName} onChange={e => sign === 1 ? setPosName(e.target.value) : setNegName(e.target.value)} placeholder={sign === 1 ? 'New positive behavior' : 'New behavior to correct'} style={{ ...inp, flex: 1 }} />
                      <input value={sign === 1 ? posPts : negPts} onChange={e => sign === 1 ? setPosPts(e.target.value) : setNegPts(e.target.value)} style={{ ...inp, width: 50, textAlign: 'center' }} />
                      <button style={{ ...btn, background: '#2563eb', color: '#fff', borderColor: '#2563eb' }} onClick={() => addBeh(sign)}>Add</button>
                    </div>
                  </div>) })}
              </div>
              <div style={{ ...muted, marginTop: 8 }}>Change a points number and click away to save it. Positive behaviors add points, "needs work" ones take points away.</div>
            </div>
          )}
          {tab === 'Points & Averages' && (() => {
            if (!events) return <div style={muted}>Loading points...</div>
            const from = rangeStart()
            const inRange = events.filter(e => new Date(e.created_at).getTime() >= from && e.points_delta > 0)
            const myIds = new Set(myClasses.flatMap(c => membersOf(c.id)))
            const mine = inRange.filter(e => t.re.test(e.staff_name || ''))
            const given = mine.reduce((a, e) => a + e.points_delta, 0)
            const gotPts = new Set(mine.map(e => e.student_id)).size
            const fromKey = (() => { const d = new Date(from); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') })()
            const presentIds = new Set<number>()
            students.forEach((st: any) => { const latest = new Map<string, string>(); (st.class_log || st.classLog || []).forEach((l: any) => { if (l && l.type === 'classroom-attendance' && l.classroomSessionKey) latest.set(l.classroomSessionKey, l.classroomStatus) }); latest.forEach((status, key) => { if (status === 'present' && key.slice(0, 10) >= fromKey) presentIds.add(st.id) }) })
            const myPresent = Array.from(myIds).filter(id => presentIds.has(id)).length
            const allPresent = students.filter((st: any) => presentIds.has(st.id)).length
            const allTotal = inRange.reduce((a, e) => a + e.points_delta, 0)
            const perBoy = new Map<number, number>(); inRange.forEach(e => { if (myIds.has(e.student_id)) perBoy.set(e.student_id, (perBoy.get(e.student_id) || 0) + e.points_delta) })
            const rows = [...myIds].map(id => ({ id, pts: perBoy.get(id) || 0 })).sort((x, y) => x.pts - y.pts)
            const nm = (id: number) => nameOf(students.find(x => x.id === id) || { id })
            const kpi = (v: string | number, l: string) => <div style={{ ...box, flex: 1, minWidth: 120 }}><b style={{ fontSize: 20 }}>{v}</b><div style={muted}>{l}</div></div>
            return <div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}><b>Points</b><span style={{ flex: 1 }} />
                {(['day', 'week', 'month'] as const).map(r => <span key={r} onClick={() => setRange(r)} style={{ cursor: 'pointer', borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 700, border: '1px solid #e2e8f0', background: range === r ? '#e8f6ee' : '#fff', color: range === r ? '#16794a' : '#1f2937' }}>{r === 'day' ? 'Today' : r === 'week' ? 'This week' : 'This month'}</span>)}</div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
                {kpi(given, 'Points given by ' + t.label)}{kpi(gotPts, 'Boys who got points from him')}
                {kpi(myPresent ? (given / myPresent).toFixed(1) : '0', 'Average per boy in class (his boys)')}{kpi(allPresent ? (allTotal / allPresent).toFixed(1) : '0', 'Average per boy in class, all teachers')}</div>
              <div style={box}><div style={{ fontWeight: 700, marginBottom: 6 }}>His boys, fewest points first (to make sure nobody is missed)</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(190px,1fr))', gap: 6 }}>{rows.map(r => <div key={r.id} style={{ display: 'flex', border: '1px solid #e2e8f0', borderRadius: 9, padding: '6px 8px', fontSize: 13 }}><span style={{ flex: 1 }}>{nm(r.id)}</span><b>{r.pts}</b></div>)}</div>
                <div style={{ ...muted, marginTop: 6 }}>Points earned from all teachers in this period, counting only points added (not deductions).</div></div>
            </div>
          })()}
          {tab === 'Permissions' && (() => {
            if (!users) return <div style={muted}>Loading...</div>
            const u = loginOf(t)
            if (!u || !perms) return <div style={muted}>{t.label} has no login yet. Create one in the Login tab first, then set what he can do here.</div>
            return <div style={{ ...box, maxWidth: 560 }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>What {t.label} can do</div>
              {msg && <div style={{ ...muted, color: '#16794a', marginBottom: 6 }}>{msg}</div>}
              <div style={{ ...muted, marginBottom: 8 }}>Role: {u.role}. "Edit" means can add and change, "Delete" also removes.</div>
              {PERMISSION_SECTIONS.map(sec => <div key={sec.key} style={{ display: 'flex', alignItems: 'center', padding: '5px 0', borderBottom: '1px solid #f1f5f9' }}>
                <span style={{ flex: 1, fontSize: 13 }}>{sec.label}</span>
                <select value={perms[sec.key] || 'none'} onChange={e => setPerms({ ...perms, [sec.key]: e.target.value as any })} style={inp}>{PERMISSION_LEVELS.map(l => <option key={l} value={l}>{l === 'none' ? 'None' : l[0].toUpperCase() + l.slice(1)}</option>)}</select></div>)}
              <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                <button style={{ ...btn, background: '#2563eb', color: '#fff', borderColor: '#2563eb' }} onClick={() => savePerms([t])}>Save for {t.label}</button>
                <button style={btn} onClick={() => { if (window.confirm('Give all four teachers this same set of permissions?')) savePerms(TEACHERS) }}>Apply this to all four teachers</button></div>
            </div>
          })()}
          {tab === 'Login' && (() => {
            if (!users) return <div style={muted}>Loading login info...</div>
            const mineU = users.find(u => t.re.test(u.displayName || ''))
            return <div style={{ ...box, maxWidth: 520 }}>
              <div style={{ fontWeight: 700, marginBottom: 8 }}>Login for {t.label}</div>
              {msg && <div style={{ ...muted, color: '#16794a', marginBottom: 8 }}>{msg}</div>}
              {shownPw && <div style={{ ...box, background: '#fff8e1', marginBottom: 10 }}>Password (copy it now): <b>{shownPw}</b> <button style={btn} onClick={() => navigator.clipboard?.writeText(shownPw)}>Copy</button></div>}
              {mineU ? <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Username: <b>{(mineU.email || '').replace(/^classroom-/, '').replace(/@.*$/, '')}</b></div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Role: <b>{mineU.role}</b> - {mineU.active ? 'Active' : 'Inactive'}</div>
                <div style={muted}>Last sign-in: {mineU.lastSignInAt ? new Date(mineU.lastSignInAt).toLocaleString() : 'Never'}</div>
                <div style={{ marginTop: 12, fontWeight: 700, fontSize: 13 }}>Set a new password</div>
                <div style={{ display: 'flex', gap: 8, margin: '6px 0' }}><input value={pw} onChange={e => setPw(e.target.value)} placeholder="new password (8+ characters)" style={{ ...inp, flex: 1 }} /><button style={btn} onClick={genPw}>Generate</button><button style={{ ...btn, background: '#2563eb', color: '#fff', borderColor: '#2563eb' }} onClick={() => resetPassword(mineU.id)}>Save password</button></div>
                <div style={muted}>Shown once after saving. Stored scrambled, so nobody can read it back later.</div>
              </div> : <div>
                <div style={{ ...muted, marginBottom: 8 }}>No login yet. Pick a username (no email needed) and a password.</div>
                <input value={uname} onChange={e => setUname(e.target.value)} placeholder="username" style={{ ...inp, width: '100%', marginBottom: 8 }} />
                <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}><input value={pw} onChange={e => setPw(e.target.value)} placeholder="password (8+ characters)" style={{ ...inp, flex: 1 }} /><button style={btn} onClick={genPw}>Generate</button></div>
                <button style={{ ...btn, background: '#2563eb', color: '#fff', borderColor: '#2563eb' }} onClick={createLogin}>Create login</button>
              </div>}
            </div>
          })()}
        </div>
      </div>
    </div>
  )
}
