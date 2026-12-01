import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../supabaseClient'

export default function ClassroomConsequenceRecipients() {
  const [recipients, setRecipients] = useState<string[]>([])
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let current = true
    void supabase.from('classroom_consequence_recipients').select('email').order('email').then(({ data, error }) => {
      if (!current) return
      if (error) setError('Unable to load consequence recipients.')
      else {
        setRecipients((data ?? []).map(row => row.email))
        setLoaded(true)
      }
    })
    return () => { current = false }
  }, [])

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const address = email.trim().toLowerCase()
    if (busy || !address) return
    setBusy(true)
    setError('')
    const { error } = await supabase.from('classroom_consequence_recipients').insert({ email: address })
    setBusy(false)
    if (error) {
      setError(error.code === '23505' ? 'This address is already on the list.' : 'Unable to add this address.')
      return
    }
    setRecipients(previous => [...previous, address].sort())
    setEmail('')
  }

  async function remove(address: string) {
    if (busy) return
    setBusy(true)
    setError('')
    const { data, error } = await supabase.from('classroom_consequence_recipients').delete().eq('email', address).select('email')
    setBusy(false)
    if (error || !data?.length) {
      setError('Unable to remove this address. Refresh to check the current list.')
      return
    }
    setRecipients(previous => previous.filter(item => item !== address))
  }

  return (
    <details className="hadran-class-access" style={{ marginBottom: 14, padding: 12 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 800 }}>Classroom consequence emails</summary>
      <form onSubmit={add} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
        <input type="email" aria-label="Recipient email" placeholder="Recipient email" autoComplete="off" required value={email} onChange={event => setEmail(event.target.value)} />
        <button type="submit" disabled={!loaded || busy}>Add recipient</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {loaded && (recipients.length ? <ul>
        {recipients.map(address => (
          <li key={address} style={{ paddingBlock: 3 }}>
            {address}{' '}
            <button type="button" aria-label={`Remove ${address}`} disabled={busy} onClick={() => void remove(address)}>Remove</button>
          </li>
        ))}
      </ul> : <p>No consequence email recipients configured.</p>)}
    </details>
  )
}
