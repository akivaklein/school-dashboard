import { supabase } from '../supabaseClient'
import { mergePermissionsForRole, type PermissionMatrix } from '../utils/permissions'

async function throwFunctionError(error: unknown, fallback: string): Promise<never> {
  const candidate = error as { message?: string; context?: Response }
  if (candidate?.context) {
    try {
      const body = await candidate.context.clone().json()
      if (body?.error) throw new Error(String(body.error))
    } catch (contextError) {
      if (contextError instanceof Error && contextError.message !== 'Unexpected end of JSON input') throw contextError
    }
  }
  throw new Error(candidate?.message || fallback)
}

export type ManagedDashboardUser = {
  id: string
  email: string
  displayName: string
  role: string
  active: boolean
  permissions: PermissionMatrix
  classIds?: string[]
  invitedAt: string | null
  createdAt: string | null
  lastSignInAt: string | null
}

export async function listDashboardUsers(): Promise<ManagedDashboardUser[]> {
  const { data, error } = await supabase.functions.invoke('manage-dashboard-user', {
    body: { action: 'list' },
  })

  if (error) await throwFunctionError(error, 'Unable to load users.')
  if (data?.error) throw new Error(String(data.error))
  return Array.isArray(data) ? data : []
}

export type InviteEmailResult = { emailSent: boolean; method: string; message: string }

export async function inviteDashboardUser(input: {
  displayName: string
  email: string
  role: string
  permissions: PermissionMatrix
  classIds?: string[]
  resend?: boolean
}): Promise<InviteEmailResult> {
  const role = input.role
  const { data, error } = await supabase.functions.invoke('manage-dashboard-user', {
    body: {
      action: input.resend ? 'resend' : 'invite',
      displayName: input.displayName,
      email: input.email,
      role,
      classIds: input.classIds,
      permissions: mergePermissionsForRole(role, input.permissions),
    },
  })

  if (error) await throwFunctionError(error, 'Unable to invite user.')
  if (data?.error) throw new Error(String(data.error))
  return {
    emailSent: data?.emailSent === true,
    method: String(data?.method || 'unknown'),
    message: String(data?.message || `Invite processed for ${input.email.trim()}.`),
  }
}

export async function updateDashboardUser(input: {
  userId: string
  displayName: string
  role: string
  active: boolean
  permissions: PermissionMatrix
  classIds?: string[]
}) {
  const { data, error } = await supabase.functions.invoke('manage-dashboard-user', {
    body: {
      action: 'update',
      userId: input.userId,
      displayName: input.displayName,
      role: input.role,
      classIds: input.classIds,
      active: input.active,
      permissions: mergePermissionsForRole(input.role, input.permissions),
    },
  })

  if (error) await throwFunctionError(error, 'Unable to update user.')
  if (data?.error) throw new Error(String(data.error))
  return data
}

export async function listDashboardClasses(): Promise<{ id: string; name: string }[]> {
  const { data, error } = await supabase.from('classes').select('id, name').order('name')
  if (error) throw new Error(error.message)
  return data ?? []
}

export async function createClassroomUser(input: {
  displayName: string
  username: string
  password: string
  role: string
  classIds: string[]
  permissions: PermissionMatrix
}): Promise<void> {
  const { data, error } = await supabase.functions.invoke('manage-dashboard-user', {
    body: { action: 'create-classroom-user', ...input },
  })
  if (error) await throwFunctionError(error, 'Unable to create classroom account.')
  if (data?.error) throw new Error(String(data.error))
}

export async function setClassroomUserPassword(userId: string, password: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke('manage-dashboard-user', {
    body: { action: 'set-password', userId, password },
  })
  if (error) await throwFunctionError(error, 'Unable to set password.')
  if (data?.error) throw new Error(String(data.error))
}
