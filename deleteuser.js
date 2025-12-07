import { Hono } from 'hono';
import { createClient } from '@supabase/supabase-js';

const deleteUserApp = new Hono();

// Define routes inside the context that has `env`
deleteUserApp.post('/delete-user', async (c) => {
  const env = c.env; // 👈 Cloudflare Worker env bindings

  const SUPABASE_URL = env.SUPABASE_URL;
  const SUPABASE_SERVICE_ROLE_KEY = env.SUPABASE_SERVICE_ROLE_KEY;

  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return c.json(
      { error: 'Missing required environment variables: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' },
      500
    );
  }

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  const reqBody = await c.req.json();
  console.log('✅ Received delete user request:', reqBody);

  const { userId } = reqBody;
  const authHeader = c.req.header('Authorization') || '';
  const userAccessToken = authHeader.startsWith('Bearer ')
    ? authHeader.split(' ')[1]
    : null;

  if (!userId || !userAccessToken) {
    return c.json({ error: 'Missing userId or authorization header.' }, 400);
  }

  try {
    // Verify JWT token
    const {
      data: { user },
      error: authError,
    } = await supabaseAdmin.auth.getUser(userAccessToken);

    if (authError) {
      return c.json({ error: 'Authentication failed: Invalid token.' }, 401);
    }

    if (!user || user.id !== userId) {
      return c.json({ error: 'Authorization failed: User ID mismatch or unauthorized.' }, 403);
    }

    // Delete related data
    const tablesToClear = ['user_packages', 'active_user_package', 'messages', 'saved_chats'];
    for (const table of tablesToClear) {
      const { error } = await supabaseAdmin.from(table).delete().eq('user_id', userId);
      if (error) {
        console.warn(`⚠️ Failed to delete from ${table} for user ${userId}:`, error.message);
      }
    }

    // Delete user from auth.users
    const { error: deleteUserError } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (deleteUserError) {
      return c.json({ error: `Failed to delete user: ${deleteUserError.message}` }, 500);
    }

    return c.json({ message: 'Account deleted successfully.' }, 200);
  } catch (err) {
    console.error('❌ Unexpected error:', err);
    return c.json({ error: `Unexpected error: ${err.message}` }, 500);
  }
});

export default deleteUserApp;
