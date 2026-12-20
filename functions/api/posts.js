const json=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'content-type':'application/json','cache-control':'no-store'}});

async function hash(k){
  const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(k));
  return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
}

function jst(){
  return new Date(Date.now()+9*3600*1000).toISOString().slice(0,16).replace('T',' ');
}

async function ensure(db){
  await db.prepare("create table if not exists posts (id integer primary key autoincrement, owner text, name text, body text, image text, likes integer default 0, created_at text)").run();
  for(const c of ["owner text","name text","image text"]){try{await db.prepare("alter table posts add column "+c).run()}catch(e){}}
  await db.prepare("create table if not exists comments (id integer primary key autoincrement, post_id integer not null, owner text, name text, body text, created_at text)").run();
  await db.prepare("create table if not exists likes (post_id integer not null, owner text not null, primary key (post_id, owner))").run();
}
export async function onRequestGet({request,env}){
  await ensure(env.DB);
  const k=request.headers.get('x-owner-key')||'';
  const me=k.length>=16?await hash(k):'';
  const posts=(await env.DB.prepare('select id,owner,name,body,image,likes,created_at from posts order by id desc limit 100').all()).results;
  const ids=posts.map(p=>p.id);
  let comments=[];
  if(ids.length){
    comments=(await env.DB.prepare('select id,post_id,owner,name,body,created_at from comments where post_id in ('+ids.map(()=>'?').join(',')+') order by id asc').bind(...ids).all()).results;
  }
  const liked=me?new Set((await env.DB.prepare('select post_id from likes where owner=?').bind(me).all()).results.map(r=>r.post_id)):new Set();
  const out=posts.map(p=>({
    id:p.id,
    name:p.name||'匿名',
    body:p.body||'',
    image:p.image||'',
    likes:p.likes||0,
    created_at:p.created_at,
    mine:!!me&&p.owner===me,
    liked:liked.has(p.id),
    comments:comments.filter(c=>c.post_id===p.id).map(c=>({
      id:c.id,
      name:c.name||'匿名',
      body:c.body,
      created_at:c.created_at,
      mine:!!me&&c.owner===me
    }))
  }));
  return json(out);
}

export async function onRequestPost({request,env}){
  await ensure(env.DB);
  let d;
  try{d=await request.json()}catch(e){return json({error:'bad json'},400)}
  const k=String(d.key||'');
  if(k.length<16)return json({error:'key'},400);
  const me=await hash(k);
  const name=String(d.name||'').trim().slice(0,20)||'匿名';
  const id=Number(d.id);
  const db=env.DB;
  const recount=()=>db.prepare('update posts set likes=(select count(*) from likes where post_id=?) where id=?').bind(id,id);

  if(d.action==='post'){
    const body=String(d.body||'').trim().slice(0,500);
    const image=String(d.image||'');
    if(!body&&!image)return json({error:'empty'},400);
    if(image&&(!image.startsWith('data:image/')||image.length>1500000))return json({error:'image'},400);
    await db.prepare('insert into posts (owner,name,body,image,likes,created_at) values (?,?,?,?,0,?)').bind(me,name,body,image,jst()).run();
    return json({ok:true});
  }

  if(d.action==='edit'){
    const body=String(d.body||'').trim().slice(0,500);
    const row=await db.prepare('select image from posts where id=? and owner=?').bind(id,me).first();
    if(!row)return json({error:'forbidden'},403);
    if(!body&&!row.image)return json({error:'empty'},400);
    await db.prepare('update posts set body=? where id=? and owner=?').bind(body,id,me).run();
    return json({ok:true});
  }

  if(d.action==='delete'){
    const row=await db.prepare('select id from posts where id=? and owner=?').bind(id,me).first();
    if(!row)return json({error:'forbidden'},403);
    await db.batch([
      db.prepare('delete from comments where post_id=?').bind(id),
      db.prepare('delete from likes where post_id=?').bind(id),
      db.prepare('delete from posts where id=? and owner=?').bind(id,me)
    ]);
    return json({ok:true});
  }

  if(d.action==='like'){
    await db.batch([
      db.prepare('insert or ignore into likes (post_id,owner) values (?,?)').bind(id,me),
      recount()
    ]);
    return json({ok:true});
  }

  if(d.action==='unlike'){
    await db.batch([
      db.prepare('delete from likes where post_id=? and owner=?').bind(id,me),
      recount()
    ]);
    return json({ok:true});
  }

  if(d.action==='comment'){
    const body=String(d.body||'').trim().slice(0,300);
    if(!body)return json({error:'empty'},400);
    const row=await db.prepare('select id from posts where id=?').bind(id).first();
    if(!row)return json({error:'notfound'},404);
    await db.prepare('insert into comments (post_id,owner,name,body,created_at) values (?,?,?,?,?)').bind(id,me,name,body,jst()).run();
    return json({ok:true});
  }

  if(d.action==='delcomment'){
    await db.prepare('delete from comments where id=? and owner=?').bind(id,me).run();
    return json({ok:true});
  }

  if(d.action==='rename'){
    await db.batch([
      db.prepare('update posts set name=? where owner=?').bind(name,me),
      db.prepare('update comments set name=? where owner=?').bind(name,me)
    ]);
    return json({ok:true});
  }

  return json({error:'unknown'},400);
}
