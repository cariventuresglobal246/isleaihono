import { Hono } from 'hono';
import { isAuthenticated } from './login.js';

const app = new Hono();
app.use('*', isAuthenticated);

app.get('/status', async (c) => {
  try {
    const supabase = c.get('supabase');
    const userId = c.get('user').id;
    const country = c.req.query('country') || 'Barbados';

    const { data, error } = await supabase
      .from('tourism_onboarding')
      .select('id, has_completed_onboarding, session_id, country, budget, start_date, end_date, want_reminder, stay_option, interests, want_bucket_list')
      .eq('user_id', userId)
      .eq('country', country)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) throw error;

    return c.json({
      hasCompletedOnboarding: data ? !!data.has_completed_onboarding : false,
      onboarding: data || null,
    });
  } catch (err) {
    console.error('Error in /status:', err);
    return c.json({ error: 'Failed to fetch onboarding status' }, 500);
  }
});

app.post('/complete', async (c) => {
  try {
    const supabase = c.get('supabase');
    const userId = c.get('user').id;
    const body = await c.req.json();

    const { sessionId, country, budget, startDate, endDate, wantReminder, stayOption, interests, wantBucket } = body || {};
    if (!sessionId) return c.json({ error: 'sessionId is required' }, 400);

    const payload = {
      user_id: userId,
      session_id: sessionId,
      country: country || 'Barbados',
      budget: budget || null,
      start_date: startDate || null,
      end_date: endDate || null,
      want_reminder: !!wantReminder,
      stay_option: stayOption || null,
      interests: Array.isArray(interests) ? interests : [],
      want_bucket_list: !!wantBucket,
      has_completed_onboarding: true,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('tourism_onboarding')
      .upsert(payload, { onConflict: 'user_id,session_id,country' })
      .select()
      .single();

    if (error) throw error;

    return c.json({ message: 'Onboarding saved successfully', onboarding: data });
  } catch (err) {
    console.error('Error in /complete:', err);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

export default app;