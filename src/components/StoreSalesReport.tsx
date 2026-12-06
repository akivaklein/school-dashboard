import { useEffect, useMemo, useState } from 'react'
import { loadStoreBootstrap, type StoreItem } from '../services/storeService'

type Sale = { id: number; at: Date; studentId: number | null; studentName: string; itemId: number | null; itemName: string; cost: number }
type Props = { S: { card: React.CSSProperties; btn: (variant: string) => React.CSSProperties; [key: string]: unknown } }

const BLUE = '#257de0'
const LINE = 'rgba(128,128,128,0.25)'
const MUTED: React.CSSProperties = { opacity: 0.65, fontSize: 12 }
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const hourLabel = (h: number) => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`)
const fmt = (n: number) => n.toLocaleString()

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

const RANGES = [{ d: 1, l: 'Today' }, { d: 7, l: 'Last 7 days' }, { d: 30, l: 'Last 30 days' }, { d: 90, l: 'Last 90 days' }]
const CAT_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#6a4ce2']
const DAY_MS = 86400000
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

type Row = { key: string; name: string; sku: string; barcode: string; category: string; emoji: string; cost: number; stock: number | null; lowAt: number | null; units: number; points: number; last: Date | null; hot: boolean; low: boolean }
type Filter = 'all' | 'hot' | 'low' | 'none'
type SortKey = 'units' | 'points' | 'least' | 'az' | 'stock'

const saleKey = (s: Sale) => (s.itemId != null ? `id:${s.itemId}` : `n:${s.itemName}`)

export default function StoreSalesReport({ S }: Props) {
  const [days, setDays] = useState(7)
  const [allSales, setAllSales] = useState<Sale[]>([])
  const [items, setItems] = useState<StoreItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [cat, setCat] = useState('all')
  const [sort, setSort] = useState<SortKey>('units')
  const [topMode, setTopMode] = useState<'units' | 'points' | 'all'>('units')
  const [timeMode, setTimeMode] = useState<'hour' | 'weekday'>('hour')
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    loadStoreBootstrap()
      .then(b => {
        if (!alive) return
        setItems(b.items)
        setAllSales(b.redemptions.filter(r => !r.reversedAt).map(r => ({ id: r.id, at: new Date(r.createdAt), studentId: r.studentId, studentName: r.studentName || '', itemId: r.itemId, itemName: r.itemName || 'Unknown item', cost: Number(r.cost) || 0 })))
      })
      .catch(e => { if (alive) setError(e instanceof Error ? e.message : 'Could not load sales') })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])

  const start = useMemo(() => new Date(startOfDay(new Date()).getTime() - (days - 1) * DAY_MS), [days])
  const sales = useMemo(() => allSales.filter(s => s.at >= start), [allSales, start])
  const prevSales = useMemo(() => allSales.filter(s => s.at >= new Date(start.getTime() - days * DAY_MS) && s.at < start), [allSales, start, days])
  const oldest = allSales.length ? allSales[allSales.length - 1].at : null
  const partial = allSales.length >= 500 && oldest !== null && oldest > start
  const prevComplete = !(allSales.length >= 500 && oldest !== null && oldest > new Date(start.getTime() - days * DAY_MS))

  const rows = useMemo(() => {
    const map = new Map<string, Row>()
    const keyOf = (id: number | null, name: string) => (id != null ? `id:${id}` : `n:${name}`)
    for (const it of items) {
      if (it.active === false) continue
      const k = keyOf(it.id, it.name)
      map.set(k, { key: k, name: it.name, sku: it.sku || '', barcode: it.barcode || '', category: it.category || 'Other', emoji: it.emoji || '', cost: Number(it.cost) || 0, stock: typeof it.stock === 'number' ? it.stock : null, lowAt: typeof it.lowStockAt === 'number' ? it.lowStockAt : null, units: 0, points: 0, last: null, hot: false, low: false })
    }
    for (const s of sales) {
      const k = saleKey(s)
      let r = map.get(k)
      if (!r) { r = { key: k, name: s.itemName, sku: '', barcode: '', category: 'Other', emoji: '', cost: s.cost, stock: null, lowAt: null, units: 0, points: 0, last: null, hot: false, low: false }; map.set(k, r) }
      r.units += 1
      r.points += s.cost
      if (!r.last || s.at > r.last) r.last = s.at
    }
    const list = Array.from(map.values())
    list.filter(r => r.units > 0).sort((a, b) => b.units - a.units).slice(0, 3).forEach(r => { r.hot = true })
    list.forEach(r => { r.low = r.stock != null && r.lowAt != null && r.stock <= r.lowAt })
    return list
  }, [items, sales])

  const categories = useMemo(() => Array.from(new Set(rows.map(r => r.category))).sort(), [rows])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = rows.filter(r =>
      (!q || r.name.toLowerCase().includes(q) || r.sku.toLowerCase().includes(q) || r.barcode.toLowerCase().includes(q)) &&
      (cat === 'all' || r.category === cat) &&
      (filter === 'all' || (filter === 'hot' && r.hot) || (filter === 'low' && r.low) || (filter === 'none' && r.units === 0)))
    const cmp: Record<SortKey, (a: Row, b: Row) => number> = {
      units: (a, b) => b.units - a.units, points: (a, b) => b.points - a.points, least: (a, b) => a.units - b.units,
      az: (a, b) => a.name.localeCompare(b.name), stock: (a, b) => (a.stock ?? 1e9) - (b.stock ?? 1e9),
    }
    return list.sort((a, b) => cmp[sort](a, b) || a.name.localeCompare(b.name))
  }, [rows, query, cat, filter, sort])

  const current = selected ? rows.find(r => r.key === selected) || null : null
  const scoped = useMemo(() => (current ? sales.filter(s => saleKey(s) === current.key) : sales), [sales, current])
  const prevScoped = useMemo(() => (current ? prevSales.filter(s => saleKey(s) === current.key) : prevSales), [prevSales, current])
  const points = scoped.reduce((n, s) => n + s.cost, 0)
  const buyers = new Set(scoped.map(s => s.studentId ?? s.studentName)).size
  const delta = prevComplete && prevScoped.length > 0 ? Math.round(((scoped.length - prevScoped.length) / prevScoped.length) * 100) : null
  const noSales = rows.filter(r => r.units === 0).length
  const best = rows.reduce<Row | null>((a, r) => (r.units > (a?.units ?? 0) ? r : a), null)

  const byDay = useMemo(() => {
    const counts = new Map<string, number>()
    for (const s of scoped) counts.set(dayKey(s.at), (counts.get(dayKey(s.at)) || 0) + 1)
    return Array.from({ length: days }, (_, i) => {
      const d = new Date(start.getTime() + i * DAY_MS)
      const v = counts.get(dayKey(d)) || 0
      return { label: `${d.getMonth() + 1}/${d.getDate()}`, value: v, tip: `${DAYS[d.getDay()]} ${d.getMonth() + 1}/${d.getDate()}: ${v} sold` }
    })
  }, [scoped, days, start])

  const byHour = useMemo(() => {
    const c = new Array(24).fill(0) as number[]
    for (const s of scoped) c[s.at.getHours()] += 1
    const hrs = scoped.map(s => s.at.getHours())
    const lo = Math.min(6, ...hrs)
    const hi = Math.max(19, ...hrs)
    return c.map((v, h) => ({ label: hourLabel(h), value: v, tip: `${hourLabel(h)} hour: ${v} sold` })).slice(lo, hi + 1)
  }, [scoped])

  const byWeekday = useMemo(() => {
    const c = new Array(7).fill(0) as number[]
    for (const s of scoped) c[s.at.getDay()] += 1
    return c.map((v, i) => ({ label: DAYS[i], value: v, tip: `${DAYS[i]}: ${v} sold` }))
  }, [scoped])

  const peak = (arr: Array<{ label: string; value: number }>) => {
    const b = arr.reduce((a, x) => (x.value > a.value ? x : a), { label: '-', value: 0 })
    return b.value > 0 ? b.label : '-'
  }

  const topList = useMemo(() => {
    const list = rows.filter(r => r.units > 0)
    list.sort((a, b) => (topMode === 'points' ? b.points - a.points : b.units - a.units))
    return list.slice(0, topMode === 'all' ? 10 : 5)
  }, [rows, topMode])

  const catMix = useMemo(() => {
    const catOf = new Map(rows.map(r => [r.key, r.category]))
    const m = new Map<string, number>()
    for (const s of sales) m.set(catOf.get(saleKey(s)) || 'Other', (m.get(catOf.get(saleKey(s)) || 'Other') || 0) + s.cost)
    const arr = Array.from(m.entries()).sort((a, b) => b[1] - a[1])
    const total = arr.reduce((n, [, v]) => n + v, 0)
    return { total, parts: arr.slice(0, 6).map(([name, v], i) => ({ name, v, pct: total ? Math.round((v / total) * 100) : 0, color: CAT_COLORS[i] })) }
  }, [rows, sales])

  const recent = useMemo(() => [...scoped].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 25), [scoped])

  const download = (name: string, text: string) => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    URL.revokeObjectURL(url)
  }
  const cell = (v: string | number) => {
    const t = String(v)
    const safe = /^[=+\-@]/.test(t) ? `'${t}` : t
    return `"${safe.replace(/"/g, '""')}"`
  }
  const exportCsv = () => {
    const lines = ['Date,Time,Student,Item,Points']
    for (const s of [...scoped].sort((a, b) => a.at.getTime() - b.at.getTime())) {
      lines.push([dayKey(s.at), s.at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), s.studentName, s.itemName, s.cost].map(cell).join(','))
    }
    download(`store-sales-${dayKey(new Date())}.csv`, lines.join('\n'))
  }
  const printDaily = () => {
    const todayStart = startOfDay(new Date())
    const today = allSales.filter(s => s.at >= todayStart)
    const per = new Map<string, { n: number; p: number }>()
    for (const s of today) { const e = per.get(s.itemName) || { n: 0, p: 0 }; e.n += 1; e.p += s.cost; per.set(s.itemName, e) }
    const body = Array.from(per.entries()).sort((a, b) => b[1].n - a[1].n).map(([name, e]) => `<tr><td>${esc(name)}</td><td style="text-align:right">${e.n}</td><td style="text-align:right">${e.p}</td></tr>`).join('')
    const w = window.open('', '_blank')
    if (!w) return
    w.document.write(`<html><head><title>Daily store report</title><style>body{font-family:system-ui,sans-serif;padding:24px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ccc;padding:6px;text-align:left}</style></head><body><h2>Daily store report - ${esc(todayStart.toLocaleDateString())}</h2><p>${today.length} items sold, ${today.reduce((n, s) => n + s.cost, 0)} points</p><table><tr><th>Item</th><th style="text-align:right">Sold</th><th style="text-align:right">Points</th></tr>${body}</table></body></html>`)
    w.document.close()
    w.print()
  }

  const panel: React.CSSProperties = { border: `1px solid ${LINE}`, borderRadius: 10, padding: 14 }
  const chip = (active: boolean): React.CSSProperties => ({ ...S.btn(active ? 'primary' : 'ghost'), padding: '4px 10px', fontSize: 11 })
  const tile = (label: string, value: string, sub?: string) => (
    <div style={{ ...panel, flex: '1 1 130px' }}><div style={MUTED}>{label}</div><div style={{ fontSize: 26, fontWeight: 700, marginTop: 2 }}>{value}</div>{sub && <div style={MUTED}>{sub}</div>}</div>
  )

  const badge = (text: string, color: string) => (
    <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 999, border: `1px solid ${color}`, color, marginLeft: 6, whiteSpace: 'nowrap' }}>{text}</span>
  )
  const timeData = timeMode === 'hour' ? byHour : byWeekday
  const topMax = Math.max(1, ...topList.map(r => (topMode === 'points' ? r.points : r.units)))
  const rangeLabel = RANGES.find(r => r.d === days)?.l.toLowerCase() || `last ${days} days`

  return (
    <div style={{ ...S.card, marginBottom: 18 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 4 }}>
        <div style={{ fontSize: 18, fontWeight: 700, marginRight: 'auto' }}>Store Sales</div>
        <button onClick={printDaily} style={{ ...S.btn('ghost'), padding: '6px 12px', fontSize: 12 }}>Print daily report</button>
        <button onClick={exportCsv} style={{ ...S.btn('ghost'), padding: '6px 12px', fontSize: 12 }}>Export CSV</button>
      </div>
      <div style={{ ...MUTED, marginBottom: 10 }}>Pick any item to see its history, or search by name, SKU or barcode. Everything is in points. Student names are shown to admins only.</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {RANGES.map(r => (
          <button key={r.d} onClick={() => setDays(r.d)} style={{ ...S.btn(days === r.d ? 'primary' : 'ghost'), padding: '6px 12px', fontSize: 12 }}>{r.l}</button>
        ))}
      </div>
      {partial && <div style={{ ...MUTED, marginBottom: 10 }}>Note: only the most recent 500 sales are loaded (back to {oldest?.toLocaleDateString()}), so older days in this range may be incomplete.</div>}
      {error && <div style={{ color: '#dc3c3d', marginBottom: 10 }}>Could not load sales: {error}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'flex-start', opacity: loading ? 0.6 : 1 }}>
        <div style={{ flex: '1 1 270px', maxWidth: 380, minWidth: 250 }}>
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search name, SKU or barcode..."
            style={{ width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: 8, border: `1px solid ${LINE}`, background: 'transparent', color: 'inherit', marginBottom: 8 }} />
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 6 }}>
            <button onClick={() => setCat('all')} style={chip(cat === 'all')}>All</button>
            {categories.map(c => <button key={c} onClick={() => setCat(c)} style={chip(cat === c)}>{c}</button>)}
          </div>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 8 }}>
            {([['all', 'All items'], ['hot', 'Hot'], ['low', 'Low stock'], ['none', 'No sales']] as const).map(([k, l]) => (
              <button key={k} onClick={() => setFilter(k)} style={chip(filter === k)}>{l}</button>
            ))}
          </div>
          <select value={sort} onChange={e => setSort(e.target.value as SortKey)}
            style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: `1px solid ${LINE}`, background: 'transparent', color: 'inherit', marginBottom: 8 }}>
            <option value="units">Sort: most sold</option>
            <option value="points">Sort: most points</option>
            <option value="least">Sort: least sold</option>
            <option value="az">Sort: A to Z</option>
            <option value="stock">Sort: lowest stock</option>
          </select>
          <button onClick={() => setSelected(null)} style={{ ...S.btn(current ? 'ghost' : 'primary'), width: '100%', padding: '7px 10px', fontSize: 12, marginBottom: 8 }}>All items overview</button>
          <div style={{ maxHeight: 480, overflowY: 'auto', border: `1px solid ${LINE}`, borderRadius: 8 }}>
            {shown.length === 0 && <div style={{ padding: 12, ...MUTED }}>No items match.</div>}
            {shown.map((r, i) => (
              <div key={r.key} onClick={() => setSelected(r.key)}
                style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 10px', cursor: 'pointer', borderTop: i ? `1px solid ${LINE}` : 'none', background: selected === r.key ? 'rgba(37,125,224,0.14)' : 'transparent' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{r.name}{r.hot && badge('Hot', '#f47230')}{r.low && badge(' Reorder now', '#dc3c3d')}{r.units === 0 && badge('No sales', '#8a8a8a')}</div>
                  <div style={MUTED}>{r.category} - {r.cost} pts{r.stock != null ? ` - ${r.stock} in stock` : ''}</div>
                </div>
                <div style={{ fontWeight: 700, fontSize: 16 }}>{fmt(r.units)}</div>
              </div>
            ))}
          </div>
        </div>
        <div style={{ flex: '2 1 400px', minWidth: 300 }}>
          <div style={{ fontSize: 20, fontWeight: 700 }}>{current ? current.name : 'All items'}</div>
          <div style={{ ...MUTED, marginBottom: 10 }}>{current ? `${current.category} - ${current.cost} pts${current.sku ? ` - SKU ${current.sku}` : ''}` : 'Select an item on the left to see its full history.'}</div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
            {tile('Items sold', fmt(scoped.length), delta == null ? rangeLabel : `${delta >= 0 ? '' : ''} ${delta > 0 ? '+' : ''}${delta}% vs the previous period`)}
            {tile('Points spent', fmt(points), current ? 'on this item' : 'across all items')}
            {current ? tile('Buyers', fmt(buyers), 'different students') : tile('Best seller', best ? best.name : '-', best ? `${best.units} sold` : 'no sales yet')}
            {current ? tile('Last sold', current.last ? current.last.toLocaleDateString([], { month: 'short', day: 'numeric' }) : 'Never', current.stock != null ? `${current.stock} in stock` : undefined) : tile('Items with no sales', fmt(noSales), 'in this period')}
          </div>
          {!loading && scoped.length === 0 && <div style={{ ...panel, ...MUTED, marginBottom: 12 }}>No sales in this period{current ? ' for this item' : ''} yet.</div>}
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
            <div style={{ ...panel, flex: '2 1 300px' }}>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>Items sold per day</div>
              <Bars data={byDay} unit="items per day" />
            </div>
            {!current && (
              <div style={{ ...panel, flex: '1 1 240px' }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
                  <div style={{ fontWeight: 600, marginRight: 'auto' }}>Top sellers</div>
                  {([['units', 'Units'], ['points', 'Points'], ['all', 'All']] as const).map(([k, l]) => <button key={k} onClick={() => setTopMode(k)} style={chip(topMode === k)}>{l}</button>)}
                </div>
                {topList.length === 0 && <div style={MUTED}>No sales yet.</div>}
                {topList.map(r => {
                  const v = topMode === 'points' ? r.points : r.units
                  return (
                    <div key={r.key} onClick={() => setSelected(r.key)} title={`${r.name}: ${r.units} sold, ${r.points} pts`} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 7, cursor: 'pointer', fontSize: 12 }}>
                      <div style={{ width: 80, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</div>
                      <div style={{ flex: 1 }}><div style={{ width: `${(v / topMax) * 100}%`, height: 10, minWidth: 3, background: BLUE, borderRadius: '0 4px 4px 0' }} /></div>
                      <div style={{ fontWeight: 700, minWidth: 28, textAlign: 'right' }}>{fmt(v)}</div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
          {!current && catMix.total > 0 && (
            <div style={{ ...panel, marginBottom: 12 }}>
              <div style={{ fontWeight: 600 }}>Where the points go</div>
              <div style={{ ...MUTED, marginBottom: 8 }}>Share of points spent, by category</div>
              <div style={{ display: 'flex', gap: 2, height: 28 }}>
                {catMix.parts.map(p => (
                  <div key={p.name} title={`${p.name}: ${fmt(p.v)} pts (${p.pct}%)`} style={{ width: `${p.pct}%`, minWidth: p.pct > 0 ? 4 : 0, background: p.color, borderRadius: 4, color: '#fff', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', paddingLeft: 8, whiteSpace: 'nowrap' }}>{p.pct >= 12 ? `${p.pct}%` : ''}</div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 8, fontSize: 12 }}>
                {catMix.parts.map(p => <span key={p.name}><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: p.color, marginRight: 5 }} />{p.name}</span>)}
              </div>
            </div>
          )}
          <div style={{ ...panel, marginBottom: 12 }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
              <div style={{ marginRight: 'auto' }}><div style={{ fontWeight: 600 }}>When {current ? 'it sells' : 'things sell'}</div><div style={MUTED}>Peak: {peak(timeData)}</div></div>
              <button onClick={() => setTimeMode('hour')} style={chip(timeMode === 'hour')}>Time of day</button>
              <button onClick={() => setTimeMode('weekday')} style={chip(timeMode === 'weekday')}>Day of week</button>
            </div>
            <Bars data={timeData} unit={timeMode === 'hour' ? 'items per hour' : 'items per weekday'} />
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
