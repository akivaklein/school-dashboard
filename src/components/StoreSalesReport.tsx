import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import { listStoreItems, type StoreItem } from '../services/storeService'

type Sale = { id: number; at: Date; studentId: number | null; studentName: string; itemId: number | null; itemName: string; cost: number }
type Props = { S: { card: React.CSSProperties; btn: (variant: string) => React.CSSProperties; [key: string]: unknown } }

const BLUE = '#257de0'
const LINE = 'rgba(128,128,128,0.25)'
const MUTED: React.CSSProperties = { opacity: 0.65, fontSize: 12 }
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const RANGES = [{ d: 7, l: 'Last 7 days' }, { d: 30, l: 'Last 30 days' }, { d: 90, l: 'Last 90 days' }]

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const hourLabel = (h: number) => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`)
const fmt = (n: number) => n.toLocaleString()

async function loadSales(days: number): Promise<Sale[]> {
  const since = new Date(Date.now() - days * 86400000).toISOString()
  const out: Sale[] = []
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await supabase
      .from('store_redemptions')
      .select('id, created_at, student_id, student_name, item_id, item_name, cost, reversed_at')
      .gte('created_at', since)
      .is('reversed_at', null)
      .order('created_at', { ascending: false })
      .range(from, from + 999)
    if (error) throw error
    const rows = (data || []) as Array<Record<string, unknown>>
    for (const r of rows) {
      out.push({
        id: Number(r.id), at: new Date(String(r.created_at)),
        studentId: r.student_id == null ? null : Number(r.student_id), studentName: String(r.student_name || ''),
        itemId: r.item_id == null ? null : Number(r.item_id), itemName: String(r.item_name || 'Unknown item'),
        cost: Number(r.cost) || 0,
      })
    }
    if (rows.length < 1000) break
  }
  return out
}

function Bars({ data, unit }: { data: Array<{ label: string; value: number; tip: string }>; unit: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...data.map(d => d.value))
  const step = max <= 4 ? 1 : Math.ceil(max / 4 / 4) * 4
  const top = Math.ceil(max / step) * step
  const every = data.length > 16 ? Math.ceil(data.length / 8) : 1
  return (
    <div style={{ position: 'relative' }}>
      <div style={{ display: 'flex', alignItems: 'stretch', height: 130, borderBottom: `1px solid ${LINE}` }}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', fontSize: 10, opacity: 0.6, paddingRight: 6, textAlign: 'right', minWidth: 22 }}>
          <span>{top}</span><span>{top / 2}</span><span>0</span>
        </div>
        {data.map((d, i) => (
          <div key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} title={d.tip}
            style={{ flex: 1, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', minWidth: 0, background: hover === i ? 'rgba(128,128,128,0.12)' : 'transparent', cursor: 'default' }}>
            <div style={{ width: '70%', maxWidth: 24, height: `${(d.value / top) * 100}%`, minHeight: d.value > 0 ? 2 : 0, background: BLUE, opacity: hover === null || hover === i ? 1 : 0.55, borderRadius: '4px 4px 0 0' }} />
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', marginLeft: 28 }}>
        {data.map((d, i) => (
          <div key={i} style={{ flex: 1, minWidth: 0, textAlign: 'center', fontSize: 10, opacity: 0.6, paddingTop: 3, overflow: 'visible', whiteSpace: 'nowrap' }}>{i % every === 0 ? d.label : ''}</div>
        ))}
      </div>
      <div style={{ ...MUTED, minHeight: 18, marginTop: 4 }}>{hover === null ? `Hover a bar for details (${unit})` : data[hover].tip}</div>
    </div>
  )
}

type Row = { key: string; name: string; sku: string; barcode: string; category: string; emoji: string; stock: number | null; units: number; points: number; last: Date | null }

export default function StoreSalesReport({ S }: Props) {
  const [days, setDays] = useState(30)
  const [sales, setSales] = useState<Sale[]>([])
  const [items, setItems] = useState<StoreItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<'units' | 'points' | 'slow'>('units')
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError('')
    Promise.all([loadSales(days), listStoreItems()])
      .then(([s, i]) => { if (alive) { setSales(s); setItems(i) } })
      .catch(e => { if (alive) setError(e instanceof Error ? e.message : 'Could not load sales') })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [days])

  const rows = useMemo(() => {
    const map = new Map<string, Row>()
    const keyOf = (id: number | null, name: string) => (id != null ? `id:${id}` : `n:${name}`)
    for (const it of items) {
      if (it.active === false) continue
      map.set(keyOf(it.id, it.name), { key: keyOf(it.id, it.name), name: it.name, sku: it.sku || '', barcode: it.barcode || '', category: it.category || '', emoji: it.emoji || '', stock: typeof it.stock === 'number' ? it.stock : null, units: 0, points: 0, last: null })
    }
    for (const s of sales) {
      const k = keyOf(s.itemId, s.itemName)
      let r = map.get(k)
      if (!r) { r = { key: k, name: s.itemName, sku: '', barcode: '', category: '', emoji: '', stock: null, units: 0, points: 0, last: null }; map.set(k, r) }
      r.units += 1
      r.points += s.cost
      if (!r.last || s.at > r.last) r.last = s.at
    }
    return Array.from(map.values())
  }, [items, sales])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = rows.filter(r => !q || r.name.toLowerCase().includes(q) || r.sku.toLowerCase().includes(q) || r.barcode.toLowerCase().includes(q))
    list.sort((a, b) => (sort === 'points' ? b.points - a.points : sort === 'slow' ? a.units - b.units : b.units - a.units) || a.name.localeCompare(b.name))
    return list
  }, [rows, query, sort])

  const current = selected ? rows.find(r => r.key === selected) || null : null
  const scoped = useMemo(() => (current ? sales.filter(s => (s.itemId != null ? `id:${s.itemId}` : `n:${s.itemName}`) === current.key) : sales), [sales, current])

  const totals = useMemo(() => {
    const buyers = new Set(scoped.map(s => s.studentId ?? s.studentName))
    return { units: scoped.length, points: scoped.reduce((n, s) => n + s.cost, 0), buyers: buyers.size }
  }, [scoped])

  const byDay = useMemo(() => {
    const counts = new Map<string, number>()
    for (const s of scoped) counts.set(dayKey(s.at), (counts.get(dayKey(s.at)) || 0) + 1)
    const out: Array<{ label: string; value: number; tip: string }> = []
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000)
      const v = counts.get(dayKey(d)) || 0
      out.push({ label: `${d.getMonth() + 1}/${d.getDate()}`, value: v, tip: `${DAYS[d.getDay()]} ${d.getMonth() + 1}/${d.getDate()}: ${v} sold` })
    }
    return out
  }, [scoped, days])

  const byHour = useMemo(() => {
    const c = new Array(24).fill(0) as number[]
    for (const s of scoped) c[s.at.getHours()] += 1
    return c.map((v, h) => ({ label: hourLabel(h), value: v, tip: `${hourLabel(h)} hour: ${v} sold` })).slice(6, 20)
  }, [scoped])

  const byWeekday = useMemo(() => {
    const c = new Array(7).fill(0) as number[]
    for (const s of scoped) c[s.at.getDay()] += 1
    return c.map((v, i) => ({ label: DAYS[i], value: v, tip: `${DAYS[i]}: ${v} sold` }))
  }, [scoped])

  const peakHour = useMemo(() => {
    const best = byHour.reduce((a, b) => (b.value > a.value ? b : a), byHour[0])
    return best && best.value > 0 ? best.label : '-'
  }, [byHour])

  const recent = useMemo(() => [...scoped].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 25), [scoped])
  const panel: React.CSSProperties = { border: `1px solid ${LINE}`, borderRadius: 10, padding: 14 }
  const tile = (label: string, value: string) => (
    <div style={{ ...panel, flex: '1 1 120px' }}><div style={MUTED}>{label}</div><div style={{ fontSize: 26, fontWeight: 700, marginTop: 2 }}>{value}</div></div>
  )

  return (
    <div style={{ ...S.card, marginBottom: 18 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 14 }}>
        <div style={{ fontSize: 18, fontWeight: 700, marginRight: 'auto' }}>Store Sales Report <span style={{ ...MUTED, fontWeight: 400 }}>(points, admins only)</span></div>
        {RANGES.map(r => (
          <button key={r.d} onClick={() => setDays(r.d)} style={{ ...S.btn(days === r.d ? 'primary' : 'ghost'), padding: '6px 12px', fontSize: 12 }}>{r.l}</button>
        ))}
      </div>
      {error && <div style={{ color: '#dc3c3d', marginBottom: 10 }}>Could not load sales: {error}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'flex-start', opacity: loading ? 0.6 : 1 }}>
        <div style={{ flex: '1 1 260px', maxWidth: 360, minWidth: 240 }}>
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search item name, SKU or barcode"
            style={{ width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: 8, border: `1px solid ${LINE}`, background: 'transparent', color: 'inherit', marginBottom: 8 }} />
          <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
            {([['units', 'Top sellers'], ['points', 'Most points'], ['slow', 'Slow movers']] as const).map(([k, l]) => (
              <button key={k} onClick={() => setSort(k)} style={{ ...S.btn(sort === k ? 'primary' : 'ghost'), padding: '4px 10px', fontSize: 11 }}>{l}</button>
            ))}
          </div>
          <button onClick={() => setSelected(null)} style={{ ...S.btn(current ? 'ghost' : 'primary'), width: '100%', padding: '7px 10px', fontSize: 12, marginBottom: 8 }}>All items overview</button>
          <div style={{ maxHeight: 460, overflowY: 'auto', border: `1px solid ${LINE}`, borderRadius: 8 }}>
            {shown.length === 0 && <div style={{ padding: 12, ...MUTED }}>No items match.</div>}
            {shown.map((r, i) => (
              <div key={r.key} onClick={() => setSelected(r.key)}
                style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 10px', cursor: 'pointer', borderTop: i ? `1px solid ${LINE}` : 'none', background: selected === r.key ? 'rgba(37,125,224,0.14)' : 'transparent' }}>
                <span style={{ fontSize: 18, width: 24, textAlign: 'center' }}>{r.emoji || '\u{1F36B}'}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</div>
                  <div style={MUTED}>{r.sku || r.category || 'no SKU'}{r.stock != null ? `  ${r.stock} in stock` : ''}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontWeight: 700 }}>{fmt(r.units)}</div>
                  <div style={MUTED}>{fmt(r.points)} pts</div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div style={{ flex: '2 1 380px', minWidth: 300 }}>
          <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 10 }}>
            {current ? `${current.emoji ? current.emoji + ' ' : ''}${current.name}` : 'All items'} <span style={{ ...MUTED, fontWeight: 400 }}>last {days} days</span>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
            {tile('Units sold', fmt(totals.units))}
            {tile('Points spent', fmt(totals.points))}
            {tile('Buyers', fmt(totals.buyers))}
            {tile('Peak hour', peakHour)}
          </div>
          {!loading && totals.units === 0 && <div style={{ ...panel, ...MUTED, marginBottom: 12 }}>No sales in this period{current ? ' for this item' : ''}.</div>}
          <div style={{ ...panel, marginBottom: 12 }}>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>Sold per day</div>
            <Bars data={byDay} unit="items per day" />
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
            <div style={{ ...panel, flex: '2 1 280px' }}>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>When it sells (hour of day)</div>
              <Bars data={byHour} unit="items per hour" />
            </div>
            <div style={{ ...panel, flex: '1 1 200px' }}>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>Day of week</div>
              <Bars data={byWeekday} unit="items per weekday" />
            </div>
          </div>
          <div style={panel}>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>Recent sales {current ? '' : '(all items)'}</div>
            {recent.length === 0 ? <div style={MUTED}>Nothing yet.</div> : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead><tr style={{ textAlign: 'left', opacity: 0.65 }}><th style={{ padding: '4px 6px' }}>When</th><th style={{ padding: '4px 6px' }}>Student</th>{!current && <th style={{ padding: '4px 6px' }}>Item</th>}<th style={{ padding: '4px 6px', textAlign: 'right' }}>Points</th></tr></thead>
                <tbody>
                  {recent.map(s => (
                    <tr key={s.id} style={{ borderTop: `1px solid ${LINE}` }}>
                      <td style={{ padding: '5px 6px', whiteSpace: 'nowrap' }}>{s.at.toLocaleDateString([], { month: 'short', day: 'numeric' })} {s.at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</td>
                      <td style={{ padding: '5px 6px' }}>{s.studentName || '-'}</td>
                      {!current && <td style={{ padding: '5px 6px' }}>{s.itemName}</td>}
                      <td style={{ padding: '5px 6px', textAlign: 'right' }}>{fmt(s.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
