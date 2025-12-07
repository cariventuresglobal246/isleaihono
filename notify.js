import { Hono } from 'hono'
import { createClient } from '@supabase/supabase-js'

const notifyApp = new Hono()

notifyApp.get('/', async (c) => {
  const supabase = createClient(
    c.env.SUPABASE_URL,
    c.env.SUPABASE_SERVICE_ROLE_KEY
  )

  try {
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .order('created_at', { ascending: false })

    if (error) {
      console.error('❌ Supabase REST API failed:', error)
      return c.json({ error: 'Database error', details: error.message }, 500)
    }

    return c.json(data)
  } catch (err) {
    console.error('❌ Error in /notifications:', err)
    return c.json({ error: 'Failed to fetch notifications', details: err.message }, 500)
  }
})

export default notifyApp;
