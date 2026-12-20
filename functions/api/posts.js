async function ensureTable(db) {
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL, likes INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')))"
  ).run();
  try { await db.prepare("ALTER TABLE posts ADD COLUMN owner TEXT").run(); } catch (e) {}
}
export async function onRequestGet(context) {
  const db = context.env.DB;
  await ensureTable(db);
  const { results } = await db.prepare(
    "SELECT id, body, likes, created_at, owner FROM posts ORDER BY id DESC LIMIT 100"
  ).all();
  return Response.json(results.map(p => ({ id: p.id, body: p.body, likes: p.likes, created_at: p.created_at, owner: p.owner ? p.owner.slice(0, 8) : null })));
}
export async function onRequestPost(context) {
  const db = context.env.DB;
  await ensureTable(db);
  let data;
  try { data = await context.request.json(); } catch (e) {
    return Response.json({ error: "bad json" }, { status: 400 });
  }
  const key = String(data.key || "");
  if (data.action === "post") {
    const body = String(data.body || "").trim();
    if (!body || body.length > 500 || key.length < 16) {
      return Response.json({ error: "bad body" }, { status: 400 });
    }
    await db.prepare("INSERT INTO posts (body, owner) VALUES (?, ?)").bind(body, key).run();
    return Response.json({ ok: true });
  }
  if (data.action === "like") {
    const id = Number(data.id);
    if (!Number.isInteger(id)) return Response.json({ error: "bad id" }, { status: 400 });
    await db.prepare("UPDATE posts SET likes = likes + 1 WHERE id = ?").bind(id).run();
    return Response.json({ ok: true });
  }
  if (data.action === "edit" || data.action === "delete") {
    const id = Number(data.id);
    if (!Number.isInteger(id) || key.length < 16) return Response.json({ error: "bad" }, { status: 400 });
    const row = await db.prepare("SELECT owner FROM posts WHERE id = ?").bind(id).first();
    if (!row || row.owner !== key) return Response.json({ error: "not owner" }, { status: 403 });
    if (data.action === "delete") {
      await db.prepare("DELETE FROM posts WHERE id = ?").bind(id).run();
    } else {
      const body = String(data.body || "").trim();
      if (!body || body.length > 500) return Response.json({ error: "bad body" }, { status: 400 });
      await db.prepare("UPDATE posts SET body = ? WHERE id = ?").bind(body, id).run();
    }
    return Response.json({ ok: true });
  }
  return Response.json({ error: "bad action" }, { status: 400 });
}
