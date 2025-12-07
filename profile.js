import { Hono } from 'hono';
import { isAuthenticated } from './login.js';
// NOTE: Removed rateLimiter import to prevent global scope error

const app = new Hono();
app.use('*', isAuthenticated);

// --- Get Profile ---
app.get('/profile', async (c) => {
  const supabase = c.get('supabase');
  const userId = c.get('user').id;

  try {
    const { data: profile } = await supabase
      .from('profiles')
      .select('id, email, username, avatar_url')
      .eq('id', userId)
      .single();

    if (!profile) return c.json({ error: 'Profile not found' }, 404);

    return c.json({
      id: profile.id,
      name: profile.username || 'User',
      email: profile.email || '',
      initials: profile.username ? profile.username.charAt(0).toUpperCase() : 'U',
      avatarUrl: profile.avatar_url,
    });
  } catch (err) {
    console.error(err);
    return c.json({ error: 'Server error' }, 500);
  }
});

// --- Upload Avatar ---
app.post('/profile/avatar', async (c) => {
  const supabase = c.get('supabase');
  const userId = c.get('user').id;

  try {
    const body = await c.req.parseBody();
    const file = body['file']; 

    if (!file) return c.json({ error: 'No file uploaded' }, 400);
    if (file.size > 5 * 1024 * 1024) return c.json({ error: 'File too large' }, 400);

    const ext = file.name.split('.').pop();
    const filePath = `avatars/${userId}/${Date.now()}.${ext}`;
    
    // Workers use ArrayBuffer
    const fileBuffer = await file.arrayBuffer();

    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(filePath, fileBuffer, { contentType: file.type, upsert: true });

    if (uploadError) throw uploadError;

    const { data } = supabase.storage.from('avatars').getPublicUrl(filePath);
    const avatarUrl = data.publicUrl;

    await supabase.from('profiles').update({ avatar_url: avatarUrl }).eq('id', userId);

    return c.json({ avatarUrl });
  } catch (err) {
    console.error(err);
    return c.json({ error: 'Upload failed' }, 500);
  }
});

export default app;