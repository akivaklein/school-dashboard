import { STAFF } from '../components/dashboardData'
import { supabase } from '../supabaseClient'

// Adds the admin-managed Support Staff names (BT, PT, OT, Speech...) to the shared STAFF list
// so the classroom "leave" popup and the dashboard can show them like any other staff member.
export async function loadSupportStaffIntoStaff(): Promise<void> {
  try {
    const { data, error } = await supabase.from('support_staff_names').select('id,name,title')
    if (error || !data) return
    const list = STAFF as unknown as Array<{ id: string; name: string; role: string }>
    for (const r of data as Array<{ id: string; name: string; title: string }>) {
      const id = 'sp-' + r.id
      const existing = list.find(s => s.id === id)
      if (existing) { existing.name = r.name; existing.role = r.title } else list.push({ id, name: r.name, role: r.title })
    }
    window.dispatchEvent(new Event('support-staff-loaded'))
  } catch (e) {
    console.error('Could not load support staff names', e)
  }
}

supabase.auth.getSession().then(({ data }) => { if (data.session) void loadSupportStaffIntoStaff() })
supabase.auth.onAuthStateChange((_e, session) => { if (session) void loadSupportStaffIntoStaff() })
