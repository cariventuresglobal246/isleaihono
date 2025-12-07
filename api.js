import { Hono } from "hono";
import { isAuthenticated } from "./login.js";
// NOTE: Removed rateLimiter import to prevent global scope error

const app = new Hono();

// Apply Auth Middleware
app.use('*', isAuthenticated);

// --- Facts ---
app.get("/facts", async (c) => {
  const supabase = c.get('supabase');
  try {
    const { count } = await supabase.from("sports").select("*", { count: "exact", head: true });
    
    if (!count) {
      const fallback = { questions: "What is the capital of Barbados?", answers: "Bridgetown" };
      return c.json(fallback);
    }

    const randomOffset = Math.floor(Math.random() * count);
    const { data } = await supabase.from("sports").select("questions, answers").range(randomOffset, randomOffset);
    return c.json(data[0] || {});
  } catch (err) {
    return c.json({ error: "Failed to fetch fact" }, 500);
  }
});

// --- Tips ---
app.get("/tips", async (c) => {
  const supabase = c.get('supabase');
  try {
    const { count } = await supabase.from("tourist_tips").select("*", { count: "exact", head: true });
    
    if (!count) {
      const defaultTip = { id: crypto.randomUUID(), tip_text: "Take a catamaran cruise to swim with turtles." };
      return c.json(defaultTip);
    }

    const randomOffset = Math.floor(Math.random() * count);
    const { data } = await supabase.from("tourist_tips").select("id, tip_text").range(randomOffset, randomOffset);
    return c.json(data[0]);
  } catch (err) {
    return c.json({ error: "Failed to fetch tip" }, 500);
  }
});

// --- Chat Save ---
app.post("/chat/save", async (c) => {
  const supabase = c.get('supabase');
  const userId = c.get('user').id;
  const { sessionId, messages, title, snippet } = await c.req.json();

  try {
    const chatData = {
      id: sessionId,
      user_id: userId,
      title: title || "Chat Session",
      snippet: snippet || "No user messages",
      messages,
      updated_at: new Date().toISOString(),
    };

    const { data: existingChat } = await supabase.from("saved_chats").select("id").eq("id", sessionId).eq("user_id", userId).single();

    if (existingChat) {
      await supabase.from("saved_chats").update(chatData).eq("id", sessionId).eq("user_id", userId);
    } else {
      await supabase.from("saved_chats").insert(chatData);
    }
    return c.json({ success: true });
  } catch (err) {
    return c.json({ error: "Failed to save chat" }, 500);
  }
});

// --- Upload Request (Signed URL) ---
app.post("/upload/request", async (c) => {
  const supabase = c.get('supabase');
  const userId = c.get('user').id;
  const { fileName, fileType, fileSize } = await c.req.json();

  if (fileSize > 10 * 1024 * 1024) return c.json({ error: "File too large" }, 400);

  try {
    const fileId = `${userId}/${crypto.randomUUID()}-${fileName}`;
    const { data, error } = await supabase.storage.from("avatars").createSignedUploadUrl(fileId, 300);
    if (error) throw error;
    return c.json({ uploadUrl: data.signedUrl, fileId });
  } catch (err) {
    return c.json({ error: "Failed to generate upload URL" }, 500);
  }
});

// --- Upload Complete ---
app.post("/upload/complete", async (c) => {
  const supabase = c.get('supabase');
  const userId = c.get('user').id;
  const { fileId, originalName } = await c.req.json();

  try {
    const { data: publicUrl } = supabase.storage.from("avatars").getPublicUrl(fileId);
    
    const { error } = await supabase.from("profiles").update({ avatar_url: fileId }).eq("id", userId);
    if (error) throw error;

    await supabase.from("notifications").insert({ user_id: userId, message: `Uploaded avatar: ${originalName}` });

    return c.json({ publicUrl: publicUrl.publicUrl });
  } catch (err) {
    return c.json({ error: "Failed to complete upload" }, 500);
  }
});

// --- Notifications ---
app.get("/notifications", async (c) => {
  const supabase = c.get('supabase');
  const userId = c.get('user').id;
  const { data } = await supabase.from("notifications").select("*").eq("user_id", userId).order("created_at", { ascending: false });
  return c.json(data || []);
});

// --- Chat History ---
app.get("/chat/saved", async (c) => {
  const supabase = c.get('supabase');
  const userId = c.get('user').id;
  const { data } = await supabase.from("saved_chats").select("*").eq("user_id", userId).order("updated_at", { ascending: false });
  return c.json(data || []);
});

export default app;