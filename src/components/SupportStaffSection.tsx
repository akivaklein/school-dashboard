import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'

type Row = { id: string; name: string; title: string; is_active: boolean }
const TITLES = ['BT', 'Therapist', 'PT', 'OT', 'Speech']
const box: React.CSSProperties = { border: '1px solid #e2e8f0', borderRadius: 12, padding: 12, background: '#fff' }
const inp: React.CSSProperties = { padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 14 }
const btn: React.CSSProperties = { padding: '8px 14px', border: '1px solid #cbd5e1', borderRadius: 8, background: '#fff', cursor: 'pointer', fontWeight: 600 }

export default function SupportStaffSection() {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [name, setName] = useState('')
  const [title, setTitle] = useState('BT')
  const [bulk, setBulk] = useState('')
  const [msg, setMsg] = useState('')
  const flash = (m: string) => { setMsg(m); window.setTimeout(() => setMsg(''), 5000) }
  const load = async () => {
    const { data, error } = await supabase.from('support_staff_names').select('id,name,title,is_active').order('name')
    if (error) flash(error.message)
    else setRows((data || []) as Row[])
    setLoading(false)
  }
  useEffect(() => { void load() }, [])
  const addOne = async () => {
    const n = name.trim()
    if (!n) return flash('Type a name first')
    const { error } = await supabase.from('support_staff_names').insert({ name: n, title: title.trim() || 'BT' })
    if (error) return flash(error.message)
    setName(''); flash('Added ' + n); void load()
  }
  const addBulk = async () => {
    const items = bulk.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
      const parts = l.split(/[,\t]/).map(p => p.trim())
      return { name: parts[0], title: parts[1] || title.trim() || 'BT' }
    }).filter(i => i.name)
    if (!items.length) return flash('Paste at least one name')
    const { error } = await supabase.from('support_staff_names').insert(items)
    if (error) return flash(error.message)
    setBulk(''); flash('Added ' + items.length + ' names'); void load()
  }
  const saveTitle = async (r: Row, t: string) => {
    const { error } = await supabase.from('support_staff_names').update({ title: t.trim() || r.title }).eq('id', r.id)
    if (error) flash(error.message); else void load()
  }
  const remove = async (r: Row) => {
    if (!window.confirm('Remove ' + r.name + ' from the list? Past records keep the name.')) return
    const { error } = await supabase.from('support_staff_names').delete().eq('id', r.id)
    if (error) flash(error.message); else void load()
  }
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ fontWeight: 800, fontSize: 18 }}>Support Staff</div>
      <div style={{ color: '#64748b', fontSize: 13 }}>Names only, no logins. Teachers pick from this list when a boy leaves the classroom (for example BT, PT, OT, Speech).</div>
      {msg && <div role="alert" style={{ ...box, background: '#fffbeb' }}>{msg}</div>}
      <div style={box}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input style={{ ...inp, flex: 1, minWidth: 160 }} placeholder="Name, e.g. Tully Posner" value={name} onChange={e => setName(e.target.value)} />
          <input style={{ ...inp, width: 130 }} list="support-titles" placeholder="Title" value={title} onChange={e => setTitle(e.target.value)} />
          <datalist id="support-titles">{TITLES.map(t => <option key={t} value={t} />)}</datalist>
          <button style={{ ...btn, background: '#244e7a', color: '#fff' }} onClick={() => void addOne()}>Add</button>
        </div>
      </div>
      <div style={box}>
        <div style={{ fontWeight: 700, marginBottom: 6 }}>Add many at once</div>
        <div style={{ color: '#64748b', fontSize: 12, marginBottom: 6 }}>One per line. Write the name, then a comma and the title (for example: Tully Posner, BT). No title uses the one above.</div>
        <textarea style={{ ...inp, width: '100%', minHeight: 90, boxSizing: 'border-box' }} value={bulk} onChange={e => setBulk(e.target.value)} />
        <button style={{ ...btn, marginTop: 6 }} onClick={() => void addBulk()}>Add these names</button>
      </div>
      <div style={box}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 160px 90px', gap: 8, fontWeight: 700, color: '#64748b', fontSize: 12, textTransform: 'uppercase', paddingBottom: 6 }}>
          <div>Name</div><div>Title</div><div />
        </div>
        {loading ? <div>Loading...</div> : rows.length === 0 ? <div style={{ color: '#64748b' }}>No names yet.</div> : rows.map(r => (
          <div key={r.id} style={{ display: 'grid', gridTemplateColumns: '1fr 160px 90px', gap: 8, alignItems: 'center', padding: '6px 0', borderTop: '1px solid #f1f5f9' }}>
            <div style={{ fontWeight: 600 }}>{r.name}</div>
            <input key={r.id + r.title} style={inp} list="support-titles" defaultValue={r.title} onBlur={e => { if (e.target.value.trim() !== r.title) void saveTitle(r, e.target.value) }} />
            <button style={btn} onClick={() => void remove(r)}>Remove</button>
          </div>
        ))}
      </div>
    </div>
  )
}
