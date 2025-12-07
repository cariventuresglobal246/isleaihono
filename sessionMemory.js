// sessionMemory.js
import { createClient } from '@supabase/supabase-js'

export function createSupabase(c) {
  return createClient(c.env.SUPABASE_URL, c.env.SUPABASE_SERVICE_ROLE_KEY)
}

export async function getSessionMessages(client, userId, limit = 10) {
  const { data, error } = await client
    .from('session_chats')
    .select('role, content')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
    .limit(limit)

  if (error) throw error
  return data || []
}

export async function saveSessionMessage(client, userId, role, content) {
  const { error } = await client
    .from('session_chats')
    .insert([{ user_id: userId, role, content }])
  if (error) console.error('Error saving session message:', error)
}

export async function pruneSessionMessages(client, userId, keepLast = 10) {
  const { data } = await client
    .from('session_chats')
    .select('id')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })

  if (!data) return

  const idsToDelete = data.slice(keepLast).map(d => d.id)
  if (idsToDelete.length > 0) {
    await client
      .from('session_chats')
      .delete()
      .in('id', idsToDelete)
  }
}
