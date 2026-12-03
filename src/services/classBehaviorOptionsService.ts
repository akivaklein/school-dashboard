import { supabase } from '../supabaseClient'

export type ClassBehaviorOption = {
  id: string
  class_id: string
  label: string
  points: number
  sort_order: number
  enabled: boolean
  version: number
}

export type ClassroomPointOption = { behavior?: ClassBehaviorOption; manual?: boolean }

export async function loadClassBehaviors(classId: string, teacher = false): Promise<ClassBehaviorOption[]> {
  const { data, error } = teacher
    ? await supabase.rpc('teacher_classroom_behavior_options', { p_class_id: classId })
    : await supabase.from('class_behavior_options').select('*')
      .eq('class_id', classId).is('archived_at', null).order('sort_order').order('id')
  if (error) throw error
  return data ?? []
}

type BehaviorFields = Pick<ClassBehaviorOption, 'label' | 'points' | 'sort_order' | 'enabled'>
export async function saveClassBehavior(classId: string, fields: BehaviorFields, existing?: ClassBehaviorOption, archive = false) {
  const table = supabase.from('class_behavior_options')
  const { data, error } = existing
    ? await table.update(archive ? { archived_at: new Date().toISOString(), enabled: false } : fields)
      .eq('class_id', classId).eq('id', existing.id).eq('version', existing.version).is('archived_at', null).select('id').maybeSingle()
    : await table.insert({ ...fields, class_id: classId }).select('id').single()
  if (error) throw error
  if (!data) throw new Error('This behavior changed. Reload the list and try again.')
}
