import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { csrf } from 'hono/csrf';
import { secureHeaders } from 'hono/secure-headers';
import { createClient } from '@supabase/supabase-js';

// ---------- Routes Imports ----------
import profileRoutes from './profile.js';
import apiRoutes from './api.js';
import loginRoutes, { isAuthenticated } from './login.js';
import tourismOnboardingRoutes from './tourismOnboarding.js';
import notificationsRoutes from './notify.js';

// ---------- Constants ----------
const COUNTRY_CODE_MAP = {
  Barbados: 'BB',
  'Trinidad and Tobago': 'TT',
  Jamaica: 'JM',
  'Saint Lucia': 'LC',
  'Saint Kitts and Nevis': 'KN',
  Grenada: 'GD',
  Dominica: 'DM',
  'Saint Vincent and the Grenadines': 'VC',
  'Antigua and Barbuda': 'AG',
  'The Bahamas': 'BS',
  Bahamas: 'BS',
  Belize: 'BZ',
  Guyana: 'GY',
  Suriname: 'SR',
  Haiti: 'HT',
  'Dominican Republic': 'DO',
  Cuba: 'CU',
  'Puerto Rico': 'PR',
};

function getCountryCodeFromName(name) {
  if (!name || typeof name !== 'string') return null;
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(COUNTRY_CODE_MAP)) {
    if (k.toLowerCase() === lower) return v;
  }
  return null;
}

const app = new Hono();

// ---------- 1. CORS ----------
const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:5174',
  'https://isleai.pages.dev',
];

app.use('*', cors({
  origin: (origin, c) => {
    if (!origin || allowedOrigins.includes(origin) || origin === c.env.FRONTEND_URL) {
      return origin;
    }
    return null;
  },
  credentials: true,
  allowMethods: ['GET', 'POST', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token'],
}));

// ---------- 2. Middleware: Inject Supabase & Env ----------
app.use('*', async (c, next) => {
  if (!c.env.SUPABASE_URL || !c.env.SUPABASE_SERVICE_ROLE_KEY) {
    return c.json({ error: 'Server Config Error: Missing Env Vars' }, 500);
  }
  const supabase = createClient(c.env.SUPABASE_URL, c.env.SUPABASE_SERVICE_ROLE_KEY);
  c.set('supabase', supabase);
  await next();
});

// ---------- 3. Security Headers & CSRF ----------
app.use('*', secureHeaders({
  contentSecurityPolicy: {
    defaultSrc: ["'self'"],
    baseUri: ["'self'"],
    fontSrc: ["'self'", 'https:', 'data:'],
    formAction: ["'self'"],
    frameAncestors: ["'self'"],
    imgSrc: ["'self'", 'data:', 'https://*.supabase.co', 'https://maps.googleapis.com', 'https://www.google.com', 'https://*.gstatic.com'],
    objectSrc: ["'none'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'", 'https:'],
    frameSrc: ["'self'", 'https://www.google.com', 'https://maps.googleapis.com'],
    upgradeInsecureRequests: [],
  },
}));

app.use('*', csrf({ origin: allowedOrigins }));

// ---------- CSRF Token Endpoint ----------
app.get('/api/csrf-token', (c) => {
  return c.json({ csrfToken: 'origin-verified' });
});

// ---------- Route Mounting ----------
app.route('/auth', loginRoutes);
app.route('/api', profileRoutes);
app.route('/api', apiRoutes);
app.route('/api', notificationsRoutes);
app.route('/api/tourism-onboarding', tourismOnboardingRoutes);

// ---------- /ask (AI Core) ----------
// Note: Temporarily unprotected for testing. Add 'isAuthenticated' back when ready.
app.post('/ask', async (c) => {
  try {
    const { prompt, userId, countryName } = await c.req.json();
    const supabase = c.get('supabase');

    if (!prompt) return c.json({ error: 'Prompt is required' }, 400);
    if (!c.env.GOOGLE_API_KEY) return c.json({ error: 'AI service not configured' }, 500);

    // Analytics (Non-blocking)
    c.executionCtx.waitUntil((async () => {
      try {
        const { data } = await supabase.from('prompts_count').select('id, count').eq('user_id', userId).single();
        if (data) {
          await supabase.from('prompts_count').update({ count: data.count + 1 }).eq('id', data.id);
        } else {
          await supabase.from('prompts_count').insert({ user_id: userId, count: 1 });
        }
      } catch (e) { console.error('Analytics error', e); }
    })());

    // ---- Tourism Map Intent detection ----
    const lowerPrompt = prompt.toLowerCase();
    const isTourism = lowerPrompt.includes('tourism:');
    const isMapIntent =
      /\bmap\b/.test(lowerPrompt) ||
      /where is\b/.test(lowerPrompt) ||
      /location of\b/.test(lowerPrompt) ||
      /directions to\b/.test(lowerPrompt) ||
      /show me\b.*\bmap\b/.test(lowerPrompt);

    if (isTourism && isMapIntent) {
      const lastColonIndex = prompt.lastIndexOf(':');
      const rawUser = lastColonIndex !== -1 ? prompt.slice(lastColonIndex + 1).trim() : prompt.trim();
      
      let placeQuery = null;

      const tryExtract = (regex) => {
        if (placeQuery) return;
        const m = regex.exec(rawUser);
        if (m && m[1]) {
          placeQuery = m[1].split(/[?.!,]/)[0].trim();
        }
      };

      tryExtract(/map of (.+)/i);
      tryExtract(/map for (.+)/i);
      tryExtract(/where is (.+)/i);
      tryExtract(/location of (.+)/i);
      tryExtract(/directions to (.+)/i);
      tryExtract(/show me (.+) on the map/i);

      if (!placeQuery) {
        placeQuery = rawUser;
      }

      // Handle Country Logic
      const countryLabel = countryName && typeof countryName === 'string' ? countryName.trim() : null;
      
      if (countryLabel) {
        const lowerPlace = placeQuery.toLowerCase();
        const lowerCountry = countryLabel.toLowerCase();
        if (!lowerPlace.includes(lowerCountry)) {
          placeQuery = `${placeQuery}, ${countryLabel}`;
        }
      }

      const countryCode = getCountryCodeFromName(countryLabel);
      const geocodeKey = c.env.GOOGLE_MAPS_EMBED_API_KEY || c.env.GOOGLE_API_KEY;

      let resolvedLat = null;
      let resolvedLng = null;

      // 1. Try Geocoding
      if (geocodeKey && countryCode) {
        try {
          const geoUrl = new URL('https://maps.googleapis.com/maps/api/geocode/json');
          geoUrl.searchParams.set('address', placeQuery);
          geoUrl.searchParams.set('components', `country:${countryCode}`);
          geoUrl.searchParams.set('key', geocodeKey);
          
          const geoResp = await fetch(geoUrl.toString());
          const geoData = await geoResp.json();
          const location = geoData?.results?.[0]?.geometry?.location;
          
          if (location) {
            resolvedLat = location.lat;
            resolvedLng = location.lng;
          }
        } catch (e) { 
          console.error('Geocode error', e); 
        }
      }

      // 2. Build Embed URL
      let mapEmbedUrl;
      const mapsKey = c.env.GOOGLE_MAPS_EMBED_API_KEY;

      if (resolvedLat && resolvedLng) {
        if (mapsKey) {
            // FIX: Added '$' signs correctly
            mapEmbedUrl = `https://www.google.com/maps/embed/v1/view?key=${mapsKey}&center=${resolvedLat},${resolvedLng}&zoom=15`;
        } else {
            mapEmbedUrl = `https://maps.google.com/maps?q=${resolvedLat},${resolvedLng}&z=15&output=embed`;
        }
      } else {
        const q = encodeURIComponent(placeQuery);
        if (mapsKey) {
            // FIX: Added '$' signs correctly
            mapEmbedUrl = `https://www.google.com/maps/embed/v1/search?key=${mapsKey}&q=${q}`;
        } else {
            mapEmbedUrl = `https://maps.google.com/maps?q=${q}&output=embed`;
        }
      }

      return c.json({
        responseType: 'map',
        title: placeQuery,
        mapEmbedUrl,
        text: `Here’s ${placeQuery} on the map.`,
      });
    }

    // ---- Gemini Text Mode ----
    // CHANGE: Use 1.5-flash for stability and rate limits
    const MODEL = 'gemini-1.5-flash';
    const aiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${c.env.GOOGLE_API_KEY}`;
    
    const aiResp = await fetch(aiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt.trim() }] }] })
    });

    if (!aiResp.ok) throw new Error(`Gemini API Error: ${aiResp.status}`);
    const aiData = await aiResp.json();
    const text = aiData?.candidates?.[0]?.content?.parts?.[0]?.text ?? 'No response';

    return c.json({ responseType: 'text', response: text });
  } catch (err) {
    return c.json({ error: 'LLM call failed', detail: err.message }, 500);
  }
});

app.onError((err, c) => {
    console.error(err);
    return c.json({ error: 'Internal Server Error', details: err.message }, 500);
});

export default app;