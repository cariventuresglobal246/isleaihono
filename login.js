import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
// NOTE: Removed rateLimiter import to prevent global scope error

const app = new Hono();

// Auth Middleware
export const isAuthenticated = async (c, next) => {
  const userId = getCookie(c, 'user_id');
  if (userId) {
    // Attach simple user object to context
    c.set('user', { id: userId });
    return next();
  }
  return c.json({ error: 'Unauthorized', message: 'Authentication required' }, 401);
};

// Login Route
app.post('/login', async (c) => {
  // Get the Supabase client injected by server.js
  const supabase = c.get('supabase'); 
  const { email, password } = await c.req.json();

  if (!email || !password) return c.json({ error: 'Missing credentials' }, 400);

  // 1. Supabase Auth
  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password
  });

  if (authError || !authData?.user) {
    return c.json({ message: 'Invalid email or password' }, 401);
  }

  // 2. Fetch Profile
  const { data: profile } = await supabase
    .from('profiles')
    .select('id, email, username, is_first_time_user')
    .eq('id', authData.user.id)
    .single();

  if (!profile) return c.json({ error: 'Profile not found' }, 500);

  // 3. Set Cookie
  setCookie(c, 'user_id', profile.id, {
    httpOnly: true,
    secure: true,
    sameSite: 'None',
    maxAge: 86400, // 1 day
    path: '/',
  });

  return c.json({
    success: true,
    user: profile,
    message: 'Login successful'
  });
});

// Logout Route
app.post('/logout', (c) => {
  deleteCookie(c, 'user_id');
  return c.json({ success: true, message: 'Logged out successfully' });
});

// Me Route
app.get('/me', isAuthenticated, async (c) => {
  const supabase = c.get('supabase');
  const userId = c.get('user').id;

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, email, username, is_first_time_user')
    .eq('id', userId)
    .single();

  return c.json({ user: profile });
});

export default app;