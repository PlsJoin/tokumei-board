async function ensureTable(db) {
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL, likes INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now', '+9 hours')))"
  ).run();
}

export async function onRequestGet(context) {
  const db = context.env.DB;
  await ensureTable(db);
  const { results } = await db.prepare(
    "SELECT id, body, likes, created_at FROM posts ORDER BY id DESC LIMIT 100"
  ).all();
  return Response.json(results);
}

export async function onRequestPost(context) {
  const db = context.env.DB;
  await ensureTable(db);
  let data;
  try {
    data = await context.request.json();
  } catch (e) {
    return Response.json({ error: "bad json" }, { status: 400 });
  }
  if (data.action === "post") {
    const body = String(data.body || "").trim();
    if (!body || body.length > 500) {
      return Response.json({ error: "bad body" }, { status: 400 });
    }
    await db.prepare("INSERT INTO posts (body) VALUES (?)").bind(body).run();
    return Response.json({ ok: true });
  }
  if (data.action === "like") {
    const id = Number(data.id);
    if (!Number.isInteger(id)) {
      return Response.json({ error: "bad id" }, { status: 400 });
    }
    await db.prepare("UPDATE posts SET likes = likes + 1 WHERE id = ?").bind(id).run();
    return Response.json({ ok: true });
  }
  return Response.json({ error: "bad action" }, { status: 400 });
}
