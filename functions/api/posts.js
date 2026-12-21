const ADMIN_HASH='ca88c894883c96f943198401418d626381a9baa04b0a3dc359ec31419840fa42';
const NG_WORDS=[
  '死ね','殺す','殺してやる','自殺しろ','消えろ','うざい死ね',
  'きちがい','気違い','キチガイ','穢多','支那人','黒んぼ','ニガー',
  'ちんこ','まんこ','エッチしよう','援交','売春','風俗嬢',
  '住所晒す','個人情報晒す','晒してやる','特定してやる','爆破予告','爆弾作る','テロ起こす'
];
const NG_PATTERNS=[
  /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/,
  /0\d{1,4}[-\s]?\d{1,4}[-\s]?\d{3,4}/
];
const NG_SHORT=['しね','ころす','えた','きえろ'];
function ngShortCheck(norm){
  const stripped=norm.replace(/[\s、。！？!?・…ー~〜「」『』（）()]/g,'');
  for(const w of NG_SHORT){
    if(stripped===w)return true;
    let i=norm.indexOf(w);
    while(i>=0){
      const prev=i>0?norm[i-1]:'';
      const next=norm[i+w.length]||'';
      const prevBoundary=!prev||/[\s、。！？!?・…「」『』（）()]/.test(prev);
      const nextBoundary=!next||/[\s、。！？!?・…「」『』（）()ぞよな]/.test(next);
      if(w==='えた'){
        if(prevBoundary&&nextBoundary)return true;
      }else if(w==='しね'){
        if(prevBoundary)return true;
        if(nextBoundary&&!/[すたかし]/.test(prev))return true;
      }else{
        if(prevBoundary)return true;
        if(nextBoundary&&!/[と]/.test(prev))return true;
      }
      i=norm.indexOf(w,i+1);
    }
  }
  return false;
}
function ngCheck(text){
  const t=String(text||'');
  if(!t)return false;
  for(const re of NG_PATTERNS){if(re.test(t))return true}
  const urls=t.match(/https?:\/\//gi);
  if(urls&&urls.length>=3)return true;
  const norm=t.normalize('NFKC').toLowerCase();
  if(ngShortCheck(norm))return true;
  const isKana=c=>/[ァ-ヶ]/.test(c||'');
  const isJa=c=>/[ぁ-んァ-ヶ一-龠]/.test(c||'');
  for(const w of NG_WORDS){
    const nw=w.normalize('NFKC').toLowerCase();
    let i=norm.indexOf(nw);
    while(i>=0){
      const prev=i>0?norm[i-1]:'';
      const next=norm[i+nw.length]||'';
      const kataWord=/^[ァ-ヶー]+$/.test(nw);
      const insideKata=kataWord&&(isKana(prev)||isKana(next));
      const shortInside=nw.length<=2&&/^[ぁ-んァ-ヶー]+$/.test(nw)&&(isJa(prev)||isJa(next));
      if(!insideKata&&!shortInside)return true;
      i=norm.indexOf(nw,i+1);
    }
  }
  return false;
}
function ngError(){return json({error:'ngword',message:'NGワードが含まれているため投稿できません'},400)}
const json=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'content-type':'application/json','cache-control':'no-store'}});

async function hash(k){
  const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(k));
  return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
}

function jst(){
  return new Date(Date.now()+9*3600*1000).toISOString().slice(0,16).replace('T',' ');
}

async function addLog(db,type,postId,commentId,owner,name,anon,body,detail,actorAdmin){
  try{await db.prepare('insert into logs (type,post_id,comment_id,owner,name,anon,body,detail,actor_admin,created_at) values (?,?,?,?,?,?,?,?,?,?)').bind(type,postId||null,commentId||null,owner||'',name||'',anon?1:0,String(body||'').slice(0,1000),String(detail||'').slice(0,1000),actorAdmin?1:0,jst()).run()}catch(e){}
}
async function ensure(db){
  await db.prepare("create table if not exists posts (id integer primary key autoincrement, owner text, name text, body text, image text, likes integer default 0, created_at text)").run();
  for(const c of ["owner text","name text","image text","avatar text","anon integer default 0","edited_at text"]){try{await db.prepare("alter table posts add column "+c).run()}catch(e){}}
  await db.prepare("create table if not exists comments (id integer primary key autoincrement, post_id integer not null, owner text, name text, body text, created_at text)").run();
  for(const c of ["parent_id integer","avatar text","anon integer default 0","edited_at text"]){try{await db.prepare("alter table comments add column "+c).run()}catch(e){}}
  await db.prepare("create table if not exists sessions (token_hash text primary key, expires_at integer not null)").run();
  await db.prepare("create table if not exists login_fails (id integer primary key autoincrement, ip text, at integer not null)").run();
  await db.prepare("create table if not exists likes (post_id integer not null, owner text not null, primary key (post_id, owner))").run();
  await db.prepare("create table if not exists profiles (owner text primary key, name text, avatar text, anon integer default 0, bio text)").run();
  try{await db.prepare("alter table profiles add column bio text").run()}catch(e){}
  await db.prepare("create table if not exists logs (id integer primary key autoincrement, type text, post_id integer, comment_id integer, owner text, name text, anon integer default 0, body text, detail text, actor_admin integer default 0, created_at text)").run();
}

function safeEq(a,b){
  if(a.length!==b.length)return false;
  let x=0;
  for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);
  return x===0;
}
async function isAdmin(request,env){
  const t=request.headers.get('x-admin-token')||'';
  if(t.length<32)return false;
  const th=await hash(t);
  const row=await env.DB.prepare('select token_hash from sessions where token_hash=? and expires_at>?').bind(th,Date.now()).first();
  return !!row;
}
async function isAdminBody(d,env){
  const t=String(d.admin_token||'');
  if(t.length<32)return false;
  const th=await hash(t);
  const row=await env.DB.prepare('select token_hash from sessions where token_hash=? and expires_at>?').bind(th,Date.now()).first();
  return !!row;
}
export async function onRequestGet({request,env}){
  await ensure(env.DB);
  const admin=await isAdmin(request,env);
  const k=request.headers.get('x-owner-key')||'';
  const me=k.length>=16?await hash(k):'';
  const posts=(await env.DB.prepare('select id,owner,name,body,image,avatar,anon,likes,created_at,edited_at from posts order by id desc limit 100').all()).results;
  const ids=posts.map(p=>p.id);
  let comments=[];
  if(ids.length){
    comments=(await env.DB.prepare('select id,post_id,parent_id,owner,name,body,avatar,anon,created_at,edited_at from comments where post_id in ('+ids.map(()=>'?').join(',')+') order by id asc').bind(...ids).all()).results;
  }
  const liked=me?new Set((await env.DB.prepare('select post_id from likes where owner=?').bind(me).all()).results.map(r=>r.post_id)):new Set();
  const owners=[...new Set([...posts.map(p=>p.owner),...comments.map(c=>c.owner)].filter(Boolean))];
  const profiles={};
  if(owners.length){
    const rows=(await env.DB.prepare('select owner,name,avatar,anon,bio from profiles where owner in ('+owners.map(()=>'?').join(',')+')').bind(...owners).all()).results;
    for(const r of rows)profiles[r.owner]=r;
  }
  const disp=r=>{
    const prof=r.owner?profiles[r.owner]:null;
    if(prof)return {name:prof.anon?'匿名':(prof.name||r.name||'匿名'),avatar:prof.anon?'':(prof.avatar||''),anon:!!prof.anon,bio:prof.anon?'':(prof.bio||'')};
    return {name:r.anon?'匿名':(r.name||'匿名'),avatar:r.anon?'':(r.avatar||''),anon:!!r.anon,bio:''};
  };
  let meAnon=null;
  let meProfile=null;
  if(me){
    const mine=await env.DB.prepare('select name,avatar,anon,bio from profiles where owner=?').bind(me).first();
    if(mine){meAnon=!!mine.anon;meProfile={name:mine.name||'匿名',avatar:mine.avatar||'',bio:mine.bio||'',anon:!!mine.anon}}
  }
  const build=(list,parentId)=>{
    return list.filter(c=>(c.parent_id||null)===parentId).map(c=>{const d=disp(c);return {
      id:c.id,
      name:d.name,
      body:c.body,
      avatar:d.avatar,
      anon:d.anon,
      bio:d.bio,
      created_at:c.created_at,
      edited:!!c.edited_at,
      edited_at:c.edited_at||'',
      mine:!!me&&c.owner===me,
      replies:build(list,c.id)
    }});
  };
  const countAll=list=>list.reduce((a,c)=>a+1+countAll(c.replies||[]),0);
  const out=posts.map(p=>{
    const cs=build(comments.filter(c=>c.post_id===p.id),null);
    const d=disp(p);
    return {
      id:p.id,
      name:d.name,
      body:p.body||'',
      image:p.image||'',
      avatar:d.avatar,
      anon:d.anon,
      bio:d.bio,
      likes:p.likes||0,
      created_at:p.created_at,
      edited:!!p.edited_at,
      edited_at:p.edited_at||'',
      mine:!!me&&p.owner===me,
      liked:liked.has(p.id),
      comment_count:countAll(cs),
      comments:cs
    };
  });
  return json({admin,me_anon:meAnon,me_profile:meProfile,posts:out});
}

export async function onRequestPost({request,env}){
  await ensure(env.DB);
  let d;
  try{d=await request.json()}catch(e){return json({error:'bad json'},400)}

  const db0=env.DB;
  if(d.action==='admin_login'){
    const ip=request.headers.get('cf-connecting-ip')||'unknown';
    const now=Date.now();
    await db0.prepare('delete from login_fails where at<?').bind(now-15*60*1000).run();
    const fails=await db0.prepare('select count(*) as c from login_fails where ip=? and at>?').bind(ip,now-15*60*1000).first();
    if(fails&&fails.c>=5)return json({error:'locked'},429);
    const pw=String(d.password||'');
    const ph=pw?await hash(pw):'';
    if(!safeEq(ph,ADMIN_HASH)){
      await db0.prepare('insert into login_fails (ip,at) values (?,?)').bind(ip,now).run();
      return json({error:'forbidden'},403);
    }
    await db0.prepare('delete from login_fails where ip=?').bind(ip).run();
    const token=[...crypto.getRandomValues(new Uint8Array(32))].map(b=>b.toString(16).padStart(2,'0')).join('');
    const th=await hash(token);
    await db0.prepare('delete from sessions where expires_at<?').bind(now).run();
    await db0.prepare('insert into sessions (token_hash,expires_at) values (?,?)').bind(th,now+7*24*3600*1000).run();
    return json({ok:true,token});
  }
  if(d.action==='admin_logout'){
    const t=String(d.admin_token||request.headers.get('x-admin-token')||'');
    if(t){const th=await hash(t);await db0.prepare('delete from sessions where token_hash=?').bind(th).run();}
    return json({ok:true});
  }
  if(d.action==='admin_logs'){
    if(!(await isAdminBody(d,env))&&!(await isAdmin(request,env)))return json({error:'forbidden'},403);
    const q=String(d.q||'').trim().slice(0,100);
    const types=String(d.types||d.type||'').split(',').map(x=>x.trim()).filter(x=>/^[a-z_]{1,40}$/.test(x)).slice(0,8);
    const from=String(d.from||'').trim().slice(0,16);
    const to=String(d.to||'').trim().slice(0,16);
    const limit=Math.min(200,Math.max(1,Number(d.limit)||50));
    const offset=Math.max(0,Number(d.offset)||0);
    const cond=[];const binds=[];
    if(types.length){cond.push('type in ('+types.map(()=>'?').join(',')+')');binds.push(...types)}
    if(q){cond.push('(name like ? or body like ? or detail like ?)');binds.push('%'+q+'%','%'+q+'%','%'+q+'%')}
    if(from){cond.push('created_at>=?');binds.push(from)}
    if(to){cond.push('created_at<=?');binds.push(to.length===10?to+' 23:59':to)}
    const where=cond.length?' where '+cond.join(' and '):'';
    const rows=(await db0.prepare('select id,type,post_id,comment_id,owner,name,anon,body,detail,actor_admin,created_at from logs'+where+' order by id desc limit ? offset ?').bind(...binds,limit,offset).all()).results;
    return json({ok:true,logs:rows});
  }
  if(d.action==='admin_delete_post'||d.action==='admin_delete_comment'){
    if(!(await isAdminBody(d,env))&&!(await isAdmin(request,env)))return json({error:'forbidden'},403);
    const aid=Number(d.id);
    if(!Number.isInteger(aid))return json({error:'id'},400);
    if(d.action==='admin_delete_post'){
      const row=await db0.prepare('select id,owner,name,body,image,anon from posts where id=?').bind(aid).first();
      const cs=(await db0.prepare('select id,owner,name,body,anon from comments where post_id=?').bind(aid).all()).results;
      if(row)await addLog(db0,'admin_delete_post',aid,null,row.owner,row.name,row.anon,row.body,row.image?'画像あり':'',1);
      for(const c of cs)await addLog(db0,'admin_delete_comment',aid,c.id,c.owner,c.name,c.anon,c.body,'投稿削除に伴う',1);
      await db0.batch([
        db0.prepare('delete from comments where post_id=?').bind(aid),
        db0.prepare('delete from likes where post_id=?').bind(aid),
        db0.prepare('delete from posts where id=?').bind(aid)
      ]);
    }else{
      const cs=(await db0.prepare('with recursive tree(id) as (select id from comments where id=? union all select c.id from comments c join tree t on c.parent_id=t.id) select c.id,c.post_id,c.owner,c.name,c.body,c.anon from comments c where c.id in (select id from tree)').bind(aid).all()).results;
      for(const c of cs)await addLog(db0,'admin_delete_comment',c.post_id,c.id,c.owner,c.name,c.anon,c.body,'',1);
      await db0.prepare('with recursive tree(id) as (select id from comments where id=? union all select c.id from comments c join tree t on c.parent_id=t.id) delete from comments where id in (select id from tree)').bind(aid).run();
    }
    return json({ok:true});
  }
  if(d.action==='admin_reset_owner'){
    if(!(await isAdminBody(d,env))&&!(await isAdmin(request,env)))return json({error:'forbidden'},403);
    const target=String(d.target_owner||'');
    if(!/^[0-9a-f]{64}$/.test(target))return json({error:'target'},400);
    const prof=await db0.prepare('select owner,name,avatar,anon,bio from profiles where owner=?').bind(target).first();
    const pc=await db0.prepare('select count(*) as c from posts where owner=?').bind(target).first();
    const cc=await db0.prepare('select count(*) as c from comments where owner=?').bind(target).first();
    const lc=await db0.prepare('select count(*) as c from likes where owner=?').bind(target).first();
    const postCount=pc?pc.c:0;
    const commentCount=cc?cc.c:0;
    const likeCount=lc?lc.c:0;
    if(!prof&&!postCount&&!commentCount&&!likeCount)return json({error:'notfound'},404);
    let dispName=prof?(prof.anon?'匿名':(prof.name||'匿名')):'';
    let dispAvatar=prof?(prof.anon?'':(prof.avatar||'')):'';
    let dispAnon=prof?(prof.anon?1:0):null;
    if(!prof){
      const latest=await db0.prepare('select name,anon from posts where owner=? order by id desc limit 1').bind(target).first()
        ||await db0.prepare('select name,anon from comments where owner=? order by id desc limit 1').bind(target).first();
      dispName=latest?(latest.anon?'匿名':(latest.name||'匿名')):'匿名';
      dispAnon=latest?(latest.anon?1:0):0;
    }
    const orphan=await hash([...crypto.getRandomValues(new Uint8Array(32))].map(b=>b.toString(16).padStart(2,'0')).join(''));
    const stmts=[];
    if(prof){
      stmts.push(db0.prepare('update posts set owner=?, name=?, avatar=?, anon=? where owner=?').bind(orphan,dispName,dispAvatar,dispAnon,target));
      stmts.push(db0.prepare('update comments set owner=?, name=?, avatar=?, anon=? where owner=?').bind(orphan,dispName,dispAvatar,dispAnon,target));
    }else{
      stmts.push(db0.prepare('update posts set owner=? where owner=?').bind(orphan,target));
      stmts.push(db0.prepare('update comments set owner=? where owner=?').bind(orphan,target));
    }
    stmts.push(db0.prepare('update likes set owner=? where owner=?').bind(orphan,target));
    stmts.push(db0.prepare('delete from profiles where owner=?').bind(target));
    await db0.batch(stmts);
    await addLog(db0,'admin_reset_owner',null,null,target,dispName,dispAnon,'','引き継ぎコードをリセット（投稿'+postCount+'件・コメント'+commentCount+'件）',1);
    return json({ok:true,name:dispName,posts:postCount,comments:commentCount});
  }
  const k=String(d.key||'');
  if(k.length<16)return json({error:'key'},400);
  const me=await hash(k);
  const anon=d.anon?1:0;
  const realName=String(d.name||'').trim().slice(0,20)||'匿名';
  const realAvatar=String(d.avatar||'');
  const bio=String(d.bio||'').trim().slice(0,100);
  const name=realName;
  const avatar=realAvatar;
  const syncsProfile=['post','comment','rename','set_anon'].includes(d.action);
  if(syncsProfile&&(ngCheck(realName)||ngCheck(bio)))return ngError();
  if(syncsProfile&&realAvatar&&(!realAvatar.startsWith('data:image/')||realAvatar.length>80000))return json({error:'avatar'},400);
  const id=Number(d.id);
  const db=env.DB;
  const recount=()=>db.prepare('update posts set likes=(select count(*) from likes where post_id=?) where id=?').bind(id,id);
  const syncProfile=()=>db.prepare('insert into profiles (owner,name,avatar,anon,bio) values (?,?,?,?,?) on conflict(owner) do update set name=excluded.name, avatar=excluded.avatar, anon=excluded.anon, bio=excluded.bio').bind(me,realName,realAvatar,anon,bio).run();
  const ensureProfile=()=>db.prepare('insert into profiles (owner,name,avatar,anon,bio) values (?,?,?,?,?) on conflict(owner) do nothing').bind(me,realName,realAvatar,anon,bio).run();
  const syncAnon=()=>db.prepare('insert into profiles (owner,name,avatar,anon,bio) values (?,?,?,?,?) on conflict(owner) do update set anon=excluded.anon').bind(me,realName,realAvatar,anon,bio).run();

  if(d.action==='set_anon'){
    await syncAnon();
    return json({ok:true,anon:!!anon});
  }

  if(d.action==='post'){
    const body=String(d.body||'').trim().slice(0,500);
    const image=String(d.image||'');
    if(!body&&!image)return json({error:'empty'},400);
    if(ngCheck(body))return ngError();
    if(image&&(!image.startsWith('data:image/')||image.length>1500000))return json({error:'image'},400);
    await ensureProfile();
    const ins=await db.prepare('insert into posts (owner,name,body,image,avatar,anon,likes,created_at) values (?,?,?,?,?,?,0,?) returning id').bind(me,name,body,image,avatar,anon,jst()).first();
    await addLog(db,'post',ins?ins.id:null,null,me,name,anon,body,image?'画像あり':'',0);
    return json({ok:true});
  }

  if(d.action==='edit'){
    const body=String(d.body||'').trim().slice(0,500);
    const row=await db.prepare('select image,body,name,anon from posts where id=? and owner=?').bind(id,me).first();
    if(!row)return json({error:'forbidden'},403);
    if(!body&&!row.image)return json({error:'empty'},400);
    if(ngCheck(body))return ngError();
    await db.prepare('update posts set body=?, edited_at=? where id=? and owner=?').bind(body,jst(),id,me).run();
    await addLog(db,'edit',id,null,me,row.name,row.anon,body,'変更前: '+(row.body||''),0);
    return json({ok:true});
  }

  if(d.action==='delete'){
    const row=await db.prepare('select id,owner,name,body,image,anon from posts where id=? and owner=?').bind(id,me).first();
    if(!row)return json({error:'forbidden'},403);
    const dcs=(await db.prepare('select id,owner,name,body,anon from comments where post_id=?').bind(id).all()).results;
    await addLog(db,'delete',id,null,me,row.name,row.anon,row.body,row.image?'画像あり':'',0);
    for(const c of dcs)await addLog(db,'delcomment',id,c.id,c.owner,c.name,c.anon,c.body,'投稿削除に伴う',0);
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
    if(ngCheck(body))return ngError();
    const row=await db.prepare('select id from posts where id=?').bind(id).first();
    if(!row)return json({error:'notfound'},404);
    const parentId=d.parent_id==null?null:Number(d.parent_id);
    if(parentId!==null){
      if(!Number.isInteger(parentId))return json({error:'parent'},400);
      const parent=await db.prepare('select id from comments where id=? and post_id=?').bind(parentId,id).first();
      if(!parent)return json({error:'parent'},404);
    }
    await ensureProfile();
    const cins=await db.prepare('insert into comments (post_id,parent_id,owner,name,body,avatar,anon,created_at) values (?,?,?,?,?,?,?,?) returning id').bind(id,parentId,me,name,body,avatar,anon,jst()).first();
    await addLog(db,parentId?'reply':'comment',id,cins?cins.id:null,me,name,anon,body,parentId?'返信先コメントID '+parentId:'',0);
    return json({ok:true});
  }

  if(d.action==='delcomment'){
    const row=await db.prepare('select id from comments where id=? and owner=?').bind(id,me).first();
    if(row){
      const cs=(await db.prepare('with recursive tree(id) as (select id from comments where id=? union all select c.id from comments c join tree t on c.parent_id=t.id) select c.id,c.post_id,c.owner,c.name,c.body,c.anon from comments c where c.id in (select id from tree)').bind(id).all()).results;
      for(const c of cs)await addLog(db,'delcomment',c.post_id,c.id,c.owner,c.name,c.anon,c.body,'',0);
      await db.prepare('with recursive tree(id) as (select id from comments where id=? union all select c.id from comments c join tree t on c.parent_id=t.id) delete from comments where id in (select id from tree)').bind(id).run();
    }
    return json({ok:true});
  }

  if(d.action==='rename'){
    if(ngCheck(realName)||ngCheck(bio))return ngError();
    await syncProfile();
    await db.batch([
      db.prepare('update posts set name=?, avatar=? where owner=?').bind(realName,realAvatar,me),
      db.prepare('update comments set name=?, avatar=? where owner=?').bind(realName,realAvatar,me)
    ]);
    return json({ok:true});
  }

  return json({error:'unknown'},400);
}
