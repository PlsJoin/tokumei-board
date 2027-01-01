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
let ensured=false;
async function ensure(db){
  if(ensured)return;
  await db.prepare("create table if not exists posts (id integer primary key autoincrement, owner text, name text, body text, image text, likes integer default 0, created_at text)").run();
  for(const c of ["owner text","name text","image text","avatar text","anon integer default 0","edited_at text"]){try{await db.prepare("alter table posts add column "+c).run()}catch(e){}}
  await db.prepare("create table if not exists comments (id integer primary key autoincrement, post_id integer not null, owner text, name text, body text, created_at text)").run();
  for(const c of ["parent_id integer","avatar text","anon integer default 0","edited_at text"]){try{await db.prepare("alter table comments add column "+c).run()}catch(e){}}
  await db.prepare("create table if not exists likes (post_id integer not null, owner text not null, primary key (post_id, owner))").run();
  await db.prepare("create table if not exists profiles (owner text primary key, name text, avatar text, anon integer default 0, bio text)").run();
  try{await db.prepare("alter table profiles add column bio text").run()}catch(e){}
  await db.prepare("create table if not exists logs (id integer primary key autoincrement, type text, post_id integer, comment_id integer, owner text, name text, anon integer default 0, body text, detail text, actor_admin integer default 0, created_at text)").run();
  for(const c of ["type text","post_id integer","comment_id integer","owner text","name text","anon integer default 0","body text","detail text","actor_admin integer default 0","created_at text"]){try{await db.prepare("alter table logs add column "+c).run()}catch(e){}}
  await db.prepare("create table if not exists rate_events (bucket text not null, at integer not null)").run();
  await db.prepare("create table if not exists register_ips (ip_hash text primary key, login_id text, created_at text)").run();
  try{await db.prepare("insert or ignore into register_ips (ip_hash,login_id,created_at) select substr(bucket,17),'',datetime(at/1000,'unixepoch','+9 hours') from rate_events where bucket like 'register_day:ip:%'").run()}catch(e){}
  await db.prepare("create table if not exists accounts (login_id text primary key, owner text not null, pw_salt text not null, pw_hash text not null, iterations integer not null, created_at text, is_admin integer default 0)").run();
  try{await db.prepare("alter table accounts add column is_admin integer default 0").run()}catch(e){}
  try{await db.prepare("alter table accounts add column display_id text").run()}catch(e){}
  try{await db.prepare("update accounts set display_id=login_id where display_id is null or display_id=''").run()}catch(e){}
  try{await db.prepare("update accounts set display_id='Doldo' where login_id='doldo' and (display_id is null or display_id='' or display_id='doldo')").run()}catch(e){}
  try{await db.prepare("update accounts set is_admin=1 where login_id='doldo' and created_at<='2026-12-22 23:59'").run()}catch(e){}
  await db.prepare("create table if not exists account_sessions (token_hash text primary key, login_id text not null, expires_at integer not null)").run();
  await db.prepare("create table if not exists notifications (id integer primary key autoincrement, login_id text not null, type text not null, actor_owner text, actor_name text, actor_id text, post_id integer, comment_id integer, body text, is_read integer default 0, created_at text)").run();
  await db.prepare("create index if not exists idx_notif_login on notifications (login_id, id)").run();
  await db.prepare("create index if not exists idx_notif_unread on notifications (login_id, is_read)").run();
  await db.prepare("create index if not exists idx_rate_bucket_at on rate_events (bucket, at)").run();
  await db.prepare("create index if not exists idx_rate_at on rate_events (at)").run();
  await db.prepare("create index if not exists idx_comments_post on comments (post_id, id)").run();
  await db.prepare("create index if not exists idx_comments_parent on comments (parent_id)").run();
  ensured=true;
}

const MAX_IMAGE_BYTES=300*1024;
const MAX_AVATAR_BYTES=30*1024;
const MAX_COMMENT_DEPTH=5;
const COMMENTS_PER_POST=200;
function validateImageDataUrl(value,maxBytes){
  const s=String(value||'');
  const m=s.match(/^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/);
  if(!m)return null;
  const b64=m[2];
  if(b64.length%4!==0)return null;
  const approx=Math.floor(b64.length*3/4)-(b64.endsWith('==')?2:b64.endsWith('=')?1:0);
  if(approx>maxBytes)return null;
  let head;
  try{head=atob(b64.slice(0,24))}catch(e){return null}
  const b=i=>head.charCodeAt(i);
  const type=m[1];
  let ok=false;
  if(type==='jpeg')ok=b(0)===0xFF&&b(1)===0xD8&&b(2)===0xFF;
  else if(type==='png')ok=b(0)===0x89&&b(1)===0x50&&b(2)===0x4E&&b(3)===0x47&&b(4)===0x0D&&b(5)===0x0A&&b(6)===0x1A&&b(7)===0x0A;
  else if(type==='gif')ok=head.slice(0,6)==='GIF87a'||head.slice(0,6)==='GIF89a';
  else if(type==='webp')ok=head.slice(0,4)==='RIFF'&&head.slice(8,12)==='WEBP';
  return ok?type:null;
}
function dataUrlResponse(value){
  const m=String(value||'').match(/^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i);
  if(!m)return new Response('not found',{status:404});
  let bin;
  try{bin=atob(m[2])}catch(e){return new Response('not found',{status:404})}
  const bytes=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
  return new Response(bytes,{headers:{
    'content-type':m[1].toLowerCase(),
    'cache-control':'public, max-age=86400, immutable',
    'x-content-type-options':'nosniff',
    'content-security-policy':"default-src 'none'; sandbox"
  }});
}
async function avatarToken(owner,avatar){
  if(!avatar)return '';
  return (await hash(String(owner||'')+'\n'+avatar)).slice(0,32);
}
async function checkRate(db,rules){
  const now=Date.now();
  await db.prepare('delete from rate_events where at<?').bind(now-25*3600*1000).run();
  for(const r of rules){
    const row=await db.prepare('select count(*) as c, min(at) as oldest from rate_events where bucket=? and at>?').bind(r.bucket,now-r.windowMs).first();
    if(row&&row.c>=r.limit){
      const wait=Math.max(1,Math.ceil(((row.oldest||now)+r.windowMs-now)/1000));
      return {wait,label:r.label};
    }
  }
  await db.batch(rules.map(r=>db.prepare('insert into rate_events (bucket,at) values (?,?)').bind(r.bucket,now)));
  return null;
}
function rateError(hit){
  const waitText=hit.wait>=3600?Math.ceil(hit.wait/3600)+'時間':hit.wait>=60?Math.ceil(hit.wait/60)+'分':hit.wait+'秒';
  return json({error:'rate_limited',message:hit.label+'の回数が多すぎます。あと'+waitText+'ほど待ってからもう一度試してください',retry_after:hit.wait},429);
}

function safeEq(a,b){
  if(a.length!==b.length)return false;
  let x=0;
  for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);
  return x===0;
}
async function isAdmin(request,env){
  const account=await accountFromToken(env.DB,request.headers.get('x-account-token')||'');
  return !!(account&&account.is_admin);
}
async function isAdminBody(d,env){
  const account=await accountFromToken(env.DB,d.account_token||'');
  return !!(account&&account.is_admin);
}
const PBKDF2_ITERATIONS=100000;
function hex(bytes){return [...bytes].map(b=>b.toString(16).padStart(2,'0')).join('')}
function unhex(h){const a=new Uint8Array(h.length/2);for(let i=0;i<a.length;i++)a[i]=parseInt(h.substr(i*2,2),16);return a}
async function pwHash(password,saltHex,iterations){
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:unhex(saltHex),iterations,hash:'SHA-256'},key,256);
  return hex(new Uint8Array(bits));
}
async function accountFromToken(db,token){
  const t=String(token||'');
  if(t.length<32)return null;
  const th=await hash(t);
  const row=await db.prepare('select a.login_id as login_id, a.display_id as display_id, a.owner as owner, a.is_admin as is_admin from account_sessions s join accounts a on a.login_id=s.login_id where s.token_hash=? and s.expires_at>?').bind(th,Date.now()).first();
  return row||null;
}
async function createAccountSession(db,loginId){
  const token=hex(crypto.getRandomValues(new Uint8Array(32)));
  const th=await hash(token);
  await db.prepare('delete from account_sessions where expires_at<?').bind(Date.now()).run();
  await db.prepare('insert into account_sessions (token_hash,login_id,expires_at) values (?,?,?)').bind(th,loginId,Date.now()+30*24*3600*1000).run();
  return token;
}
async function loadProfiles(db,owners){
  const profiles={};
  const uniq=[...new Set(owners.filter(Boolean))];
  if(uniq.length){
    const rows=(await db.prepare('select owner,name,avatar,anon,bio from profiles where owner in ('+uniq.map(()=>'?').join(',')+')').bind(...uniq).all()).results;
    for(const r of rows)profiles[r.owner]=r;
  }
  return profiles;
}
async function loadAccountsByOwner(db,owners){
  const map={};
  const uniq=[...new Set(owners.filter(Boolean))];
  if(uniq.length){
    const rows=(await db.prepare('select login_id,display_id,owner from accounts where owner in ('+uniq.map(()=>'?').join(',')+')').bind(...uniq).all()).results;
    for(const r of rows)map[r.owner]=r;
  }
  return map;
}
async function loadMentions(db,texts){
  const ids=new Set();
  for(const t of texts){
    for(const m of String(t||'').matchAll(/(?<![A-Za-z0-9_@.])@([A-Za-z0-9_]{3,20})(?![A-Za-z0-9_])/g))ids.add(m[1].toLowerCase());
  }
  const out={};
  if(!ids.size)return out;
  const list=[...ids].slice(0,50);
  const rows=(await db.prepare('select a.login_id as login_id,a.display_id as display_id,a.owner as owner,p.name as name,p.avatar as avatar,p.anon as anon,p.bio as bio from accounts a left join profiles p on p.owner=a.owner where a.login_id in ('+list.map(()=>'?').join(',')+')').bind(...list).all()).results;
  for(const r of rows){
    const anon=!!r.anon;
    out[r.login_id]={id:r.display_id||r.login_id,name:anon?'匿名':(r.name||'匿名'),avatar:(!anon&&r.avatar)?'/api/posts?avatar='+(await avatarToken(r.owner,r.avatar)):'',bio:anon?'':(r.bio||''),anon};
  }
  return out;
}
function mentionIdsIn(body){
  const text=String(body||'').replace(/```[\s\S]*?```/g,'').replace(/`[^`\n]*`/g,'');
  const ids=new Set();
  for(const m of text.matchAll(/(?<![A-Za-z0-9_@.])@([A-Za-z0-9_]{3,20})(?![A-Za-z0-9_])/g))ids.add(m[1].toLowerCase());
  return [...ids].slice(0,20);
}
const NOTIF_PRIORITY={reply:3,comment:2,mention:1,like:0};
async function notify(db,actor,events){
  try{
    const byOwner=new Map();
    for(const ev of events){
      if(!ev.owner||ev.owner===actor.owner)continue;
      const cur=byOwner.get(ev.owner);
      if(!cur||NOTIF_PRIORITY[ev.type]>NOTIF_PRIORITY[cur.type])byOwner.set(ev.owner,ev);
    }
    if(!byOwner.size)return;
    const accounts=await loadAccountsByOwner(db,[...byOwner.keys()]);
    for(const [owner,ev] of byOwner){
      const acc=accounts[owner];
      if(!acc)continue;
      if(ev.type==='like'){
        const dup=await db.prepare('select id from notifications where login_id=? and type=? and post_id=? and actor_owner=? and is_read=0').bind(acc.login_id,'like',ev.postId,actor.owner).first();
        if(dup)continue;
      }
      await db.prepare('insert into notifications (login_id,type,actor_owner,actor_name,actor_id,post_id,comment_id,body,is_read,created_at) values (?,?,?,?,?,?,?,?,0,?)')
        .bind(acc.login_id,ev.type,actor.owner,actor.name,actor.id||'',ev.postId||null,ev.commentId||null,String(ev.body||'').slice(0,200),jst()).run();
      await db.prepare('delete from notifications where login_id=? and id not in (select id from notifications where login_id=? order by id desc limit 200)').bind(acc.login_id,acc.login_id).run();
    }
  }catch(e){}
}
async function mentionEvents(db,body,postId,commentId){
  const ids=mentionIdsIn(body);
  if(!ids.length)return [];
  const rows=(await db.prepare('select login_id,owner from accounts where login_id in ('+ids.map(()=>'?').join(',')+')').bind(...ids).all()).results;
  return rows.map(r=>({owner:r.owner,type:'mention',postId,commentId,body}));
}
async function displayOf(r,profiles,accounts){
  const prof=r.owner?profiles[r.owner]:null;
  if(prof){
    const anon=!!prof.anon;
    const acc=accounts?accounts[r.owner]:null;
    return {name:anon?'匿名':(prof.name||r.name||'匿名'),author_id:anon||!acc?'':(acc.display_id||acc.login_id),avatar:anon?'':'/api/posts?avatar='+(await avatarToken(r.owner,prof.avatar||'')),hasAvatar:!anon&&!!prof.avatar,anon,bio:anon?'':(prof.bio||'')};
  }
  const anon=!!r.anon;
  const acc=accounts?accounts[r.owner]:null;
  return {name:anon?'匿名':(r.name||'匿名'),author_id:anon||!acc?'':(acc.display_id||acc.login_id),avatar:anon?'':'/api/posts?avatar='+(await avatarToken(r.owner,r.avatar||'')),hasAvatar:!anon&&!!r.avatar,anon,bio:''};
}
function buildCommentTree(rows,dispMap,me){
  const nodes=new Map();
  for(const c of rows){
    const d=dispMap.get(c.id);
    nodes.set(c.id,{
      id:c.id,parent_id:c.parent_id||null,name:d.name,author_id:d.author_id||'',body:c.body,
      avatar:d.hasAvatar?d.avatar:'',anon:d.anon,bio:d.bio,
      created_at:c.created_at,edited:!!c.edited_at,edited_at:c.edited_at||'',
      mine:!!me&&c.owner===me,replies:[],depth:1
    });
  }
  const roots=[];
  const depthOf=new Map();
  const sorted=[...rows].sort((a,b)=>a.id-b.id);
  for(const c of sorted){
    const node=nodes.get(c.id);
    let parent=c.parent_id?nodes.get(c.parent_id):null;
    let depth=parent?(depthOf.get(parent.id)||1)+1:1;
    if(parent&&depth>MAX_COMMENT_DEPTH){
      let anc=parent;
      while(anc&&depthOf.get(anc.id)>MAX_COMMENT_DEPTH)anc=anc.parent_id?nodes.get(anc.parent_id):null;
      parent=anc||null;
      depth=parent?MAX_COMMENT_DEPTH+1:1;
    }
    depthOf.set(c.id,depth);
    node.depth=Math.min(depth,MAX_COMMENT_DEPTH+1);
    if(parent)parent.replies.push(node);else roots.push(node);
  }
  return roots;
}

export async function onRequestGet({request,env}){
  const url=new URL(request.url);
  const db=env.DB;
  if(url.searchParams.has('image')){
    const id=Number(url.searchParams.get('image'));
    if(!Number.isInteger(id))return new Response('not found',{status:404});
    const row=await db.prepare('select image from posts where id=?').bind(id).first();
    if(!row||!row.image)return new Response('not found',{status:404});
    return dataUrlResponse(row.image);
  }
  if(url.searchParams.has('avatar')){
    const token=String(url.searchParams.get('avatar')||'');
    if(!/^[0-9a-f]{32}$/.test(token))return new Response('not found',{status:404});
    const profs=(await db.prepare("select owner,avatar from profiles where avatar is not null and avatar<>''").all()).results;
    for(const r of profs){
      if((await avatarToken(r.owner,r.avatar))===token)return dataUrlResponse(r.avatar);
    }
    const legacy=(await db.prepare("select owner,avatar from posts where avatar is not null and avatar<>'' union select owner,avatar from comments where avatar is not null and avatar<>''").all()).results;
    for(const r of legacy){
      if((await avatarToken(r.owner,r.avatar))===token)return dataUrlResponse(r.avatar);
    }
    return new Response('not found',{status:404});
  }
  await ensure(db);
  if(url.searchParams.has('mention_search')){
    const q=String(url.searchParams.get('mention_search')||'').trim().slice(0,20);
    if(!q||/[@\s]/.test(q))return json({ok:true,users:[]});
    const rawIp=request.headers.get('cf-connecting-ip')||String(request.headers.get('x-forwarded-for')||'').split(',')[0].trim()||'unknown';
    const ipHash=(await hash(rawIp)).slice(0,24);
    const hit=await checkRate(db,[{bucket:'mention_search:ip:'+ipHash,limit:120,windowMs:60*1000,label:'メンション候補の検索'}]);
    if(hit)return rateError(hit);
    const escLike=v=>v.replace(/[\\%_]/g,c=>'\\'+c);
    const ql=q.toLowerCase();
    const prefix=escLike(ql)+'%';
    const contains='%'+escLike(ql)+'%';
    const nameContains='%'+escLike(q)+'%';
    const rows=(await db.prepare("select a.login_id as login_id,a.display_id as display_id,a.owner as owner,p.name as name,p.avatar as avatar,p.bio as bio from accounts a left join profiles p on p.owner=a.owner where coalesce(p.anon,0)=0 and (a.login_id like ? escape '\\' or lower(coalesce(a.display_id,'')) like ? escape '\\' or coalesce(p.name,'') like ? escape '\\') order by case when a.login_id like ? escape '\\' then 0 when lower(coalesce(a.display_id,'')) like ? escape '\\' then 1 else 2 end, a.login_id limit 8").bind(contains,contains,nameContains,prefix,prefix).all()).results;
    const users=[];
    for(const r of rows){
      users.push({id:r.display_id||r.login_id,login_id:r.login_id,name:r.name||'匿名',avatar:r.avatar?'/api/posts?avatar='+(await avatarToken(r.owner,r.avatar)):'',bio:String(r.bio||'').slice(0,60)});
    }
    return json({ok:true,users});
  }
  const k=request.headers.get('x-owner-key')||'';
  let me=k.length>=16?await hash(k):'';
  const account=await accountFromToken(db,request.headers.get('x-account-token')||'');
  if(url.searchParams.has('notifications')){
    if(!account)return json({error:'login_required',message:'通知はログインが必要です'},401);
    const rows=(await db.prepare('select id,type,actor_name,actor_id,post_id,comment_id,body,is_read,created_at from notifications where login_id=? order by id desc limit 50').bind(account.login_id).all()).results;
    const un=await db.prepare('select count(*) as c from notifications where login_id=? and is_read=0').bind(account.login_id).first();
    return json({ok:true,unread:un?un.c:0,notifications:rows.map(r=>({id:r.id,type:r.type,actor_name:r.actor_name||'匿名',actor_id:r.actor_id||'',post_id:r.post_id,comment_id:r.comment_id,body:r.body||'',read:!!r.is_read,created_at:r.created_at}))});
  }
  const admin=(await isAdmin(request,env))||!!(account&&account.is_admin);
  if(account)me=account.owner;
  if(url.searchParams.has('comments')){
    const postId=Number(url.searchParams.get('comments'));
    if(!Number.isInteger(postId))return json({error:'id'},400);
    const post=await db.prepare('select id from posts where id=?').bind(postId).first();
    if(!post)return json({error:'notfound'},404);
    const totalRow=await db.prepare('select count(*) as c from comments where post_id=?').bind(postId).first();
    const total=totalRow?totalRow.c:0;
    const rows=(await db.prepare('select id,post_id,parent_id,owner,name,body,avatar,anon,created_at,edited_at from comments where post_id=? order by id desc limit ?').bind(postId,COMMENTS_PER_POST).all()).results.reverse();
    const profiles=await loadProfiles(db,rows.map(c=>c.owner));
    const accounts=await loadAccountsByOwner(db,rows.map(c=>c.owner));
    const dispMap=new Map();
    for(const c of rows)dispMap.set(c.id,await displayOf(c,profiles,accounts));
    const mentions=await loadMentions(db,rows.flatMap(c=>[c.body,dispMap.get(c.id).bio]));
    return json({ok:true,post_id:postId,total,truncated:total>rows.length,mentions,comments:buildCommentTree(rows,dispMap,me)});
  }
  if(url.searchParams.has('post')){
    const postId=Number(url.searchParams.get('post'));
    if(!Number.isInteger(postId))return json({error:'id'},400);
    const p=await db.prepare("select id,owner,name,body,avatar,anon,likes,created_at,edited_at,(image is not null and image<>'') as has_image from posts where id=?").bind(postId).first();
    if(!p)return json({error:'notfound'},404);
    const cnt=await db.prepare('select count(*) as c from comments where post_id=?').bind(postId).first();
    const likedRow=me?await db.prepare('select post_id from likes where post_id=? and owner=?').bind(postId,me).first():null;
    const profiles=await loadProfiles(db,[p.owner]);
    const accounts=await loadAccountsByOwner(db,[p.owner]);
    const d=await displayOf(p,profiles,accounts);
    const post={id:p.id,name:d.name,author_id:d.author_id||'',body:p.body||'',image:'',image_url:p.has_image?'/api/posts?image='+p.id:'',avatar:d.hasAvatar?d.avatar:'',anon:d.anon,bio:d.bio,likes:p.likes||0,created_at:p.created_at,edited:!!p.edited_at,edited_at:p.edited_at||'',mine:!!me&&p.owner===me,liked:!!likedRow,comment_count:cnt?cnt.c:0,comments:[]};
    const mentions=await loadMentions(db,[post.body,post.bio]);
    return json({ok:true,mentions,post});
  }
  const posts=(await db.prepare("select id,owner,name,body,avatar,anon,likes,created_at,edited_at,(image is not null and image<>'') as has_image from posts order by id desc limit 100").all()).results;
  const ids=posts.map(p=>p.id);
  const counts={};
  if(ids.length){
    const rows=(await db.prepare('select post_id,count(*) as c from comments where post_id in ('+ids.map(()=>'?').join(',')+') group by post_id').bind(...ids).all()).results;
    for(const r of rows)counts[r.post_id]=r.c;
  }
  const liked=me?new Set((await db.prepare('select post_id from likes where owner=?').bind(me).all()).results.map(r=>r.post_id)):new Set();
  const profiles=await loadProfiles(db,posts.map(p=>p.owner));
  const accounts=await loadAccountsByOwner(db,posts.map(p=>p.owner));
  let meAnon=null;
  let meProfile=null;
  if(account&&me){
    const mine=await db.prepare('select name,avatar,anon,bio from profiles where owner=?').bind(me).first();
    if(mine){meAnon=!!mine.anon;meProfile={name:mine.name||'匿名',avatar:mine.avatar||'',bio:mine.bio||'',anon:!!mine.anon}}
  }
  const out=[];
  for(const p of posts){
    const d=await displayOf(p,profiles,accounts);
    out.push({
      id:p.id,
      name:d.name,
      author_id:d.author_id||'',
      body:p.body||'',
      image:'',
      image_url:p.has_image?'/api/posts?image='+p.id:'',
      avatar:d.hasAvatar?d.avatar:'',
      anon:d.anon,
      bio:d.bio,
      likes:p.likes||0,
      created_at:p.created_at,
      edited:!!p.edited_at,
      edited_at:p.edited_at||'',
      mine:!!me&&p.owner===me,
      liked:liked.has(p.id),
      comment_count:counts[p.id]||0,
      comments:[]
    });
  }
  const mentions=await loadMentions(db,out.flatMap(p=>[p.body,p.bio]));
  let notifUnread=0;
  if(account){const un=await db.prepare('select count(*) as c from notifications where login_id=? and is_read=0').bind(account.login_id).first();notifUnread=un?un.c:0}
  return json({admin,me_admin:!!(account&&account.is_admin),me_anon:meAnon,me_profile:meProfile,me_account:account?account.login_id:null,me_account_display:account?(account.display_id||account.login_id):null,notif_unread:notifUnread,mentions,posts:out});
}

export async function onRequestPost({request,env}){
  await ensure(env.DB);
  let d;
  try{d=await request.json()}catch(e){return json({error:'bad json'},400)}

  const db0=env.DB;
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
    const rows=(await db0.prepare('select id,type,post_id,comment_id,name,anon,body,detail,actor_admin,created_at from logs'+where+' order by id desc limit ? offset ?').bind(...binds,limit,offset).all()).results;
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
        db0.prepare('delete from notifications where post_id=?').bind(aid),
        db0.prepare('delete from posts where id=?').bind(aid)
      ]);
    }else{
      const cs=(await db0.prepare('with recursive tree(id) as (select id from comments where id=? union all select c.id from comments c join tree t on c.parent_id=t.id) select c.id,c.post_id,c.owner,c.name,c.body,c.anon from comments c where c.id in (select id from tree)').bind(aid).all()).results;
      for(const c of cs)await addLog(db0,'admin_delete_comment',c.post_id,c.id,c.owner,c.name,c.anon,c.body,'',1);
      await db0.prepare('with recursive tree(id) as (select id from comments where id=? union all select c.id from comments c join tree t on c.parent_id=t.id) delete from notifications where comment_id in (select id from tree)').bind(aid).run();
      await db0.prepare('with recursive tree(id) as (select id from comments where id=? union all select c.id from comments c join tree t on c.parent_id=t.id) delete from comments where id in (select id from tree)').bind(aid).run();
    }
    return json({ok:true});
  }
  if(d.action==='account_register'||d.action==='account_login'||d.action==='account_logout'){
    const rawIp0=request.headers.get('cf-connecting-ip')||String(request.headers.get('x-forwarded-for')||'').split(',')[0].trim()||'unknown';
    const ipHash0=(await hash('ip:'+rawIp0)).slice(0,32);
    if(d.action==='account_logout'){
      const t=String(d.account_token||request.headers.get('x-account-token')||'');
      if(t){const th=await hash(t);await db0.prepare('delete from account_sessions where token_hash=?').bind(th).run();}
      return json({ok:true});
    }
    const rawLoginId=String(d.login_id||'').trim();
    const loginId=rawLoginId.toLowerCase();
    const password=String(d.password||'');
    if(!/^[a-z0-9_]{3,20}$/.test(loginId))return json({error:'login_id',message:'ログインIDは英数字と_で3〜20字です'},400);
    if(password.length<8||password.length>128)return json({error:'password',message:'パスワードは8字以上です'},400);
    if(d.action==='account_register'){
      const key0=String(d.key||'');
      if(key0.length<16)return json({error:'key'},400);
      const owner0=await hash(key0);
      const regAdmin=(await isAdminBody(d,env))||(await isAdmin(request,env));
      const regIpLimited=!regAdmin&&rawIp0!=='unknown';
      if(regIpLimited){
        const ipRow=await db0.prepare('select ip_hash from register_ips where ip_hash=?').bind(ipHash0).first();
        if(ipRow)return json({error:'register_limit',message:'この回線からはすでにアカウントが登録されています（同じ回線からは1件までです）'},429);
      }
      const hit=await checkRate(db0,[
        {bucket:'register:ip:'+ipHash0,limit:5,windowMs:3600*1000,label:'アカウント登録'},
        {bucket:'register:owner:'+owner0,limit:3,windowMs:3600*1000,label:'アカウント登録'}
      ]);
      if(hit)return rateError(hit);
      const exists=await db0.prepare('select login_id from accounts where login_id=?').bind(loginId).first();
      if(exists)return json({error:'exists',message:'そのログインIDはすでに使われています。別のIDにしてください'},409);
      const bound=await db0.prepare('select login_id from accounts where owner=?').bind(owner0).first();
      if(bound)return json({error:'bound',message:'この垢はすでにアカウントに紐付いています'},409);
      const salt=hex(crypto.getRandomValues(new Uint8Array(16)));
      const ph=await pwHash(password,salt,PBKDF2_ITERATIONS);
      if(regIpLimited){
        try{
          await db0.prepare('insert into register_ips (ip_hash,login_id,created_at) values (?,?,?)').bind(ipHash0,loginId,jst()).run();
        }catch(e){
          return json({error:'register_limit',message:'この回線からはすでにアカウントが登録されています（同じ回線からは1件までです）'},429);
        }
      }
      try{
        await db0.prepare('insert into accounts (login_id,display_id,owner,pw_salt,pw_hash,iterations,created_at) values (?,?,?,?,?,?,?)').bind(loginId,rawLoginId,owner0,salt,ph,PBKDF2_ITERATIONS,jst()).run();
      }catch(e){
        if(regIpLimited)try{await db0.prepare('delete from register_ips where ip_hash=? and login_id=?').bind(ipHash0,loginId).run()}catch(e2){}
        return json({error:'exists',message:'そのログインIDはすでに使われています。別のIDにしてください'},409);
      }
      const token=await createAccountSession(db0,loginId);
      await addLog(db0,'account_register',null,null,owner0,loginId,0,'@'+rawLoginId,'アカウント登録'+(regAdmin?'（管理者）':''),0);
      return json({ok:true,login_id:loginId,display_id:rawLoginId,token,is_admin:false});
    }
    const now0=Date.now();
    const failBuckets=['loginfail:ip:'+ipHash0,'loginfail:id:'+loginId];
    const failLimits=[20,10];
    for(let i=0;i<failBuckets.length;i++){
      const row=await db0.prepare('select count(*) as c from rate_events where bucket=? and at>?').bind(failBuckets[i],now0-15*60*1000).first();
      if(row&&row.c>=failLimits[i])return json({error:'locked',message:'ログイン失敗が続いたため一時的にロックされています。15分ほど待ってください'},429);
    }
    const acc=await db0.prepare('select login_id,display_id,owner,pw_salt,pw_hash,iterations,is_admin from accounts where login_id=?').bind(loginId).first();
    const ph=await pwHash(password,acc?acc.pw_salt:'00000000000000000000000000000000',acc?acc.iterations:PBKDF2_ITERATIONS);
    if(!acc||!safeEq(ph,acc.pw_hash)){
      await db0.batch(failBuckets.map(b=>db0.prepare('insert into rate_events (bucket,at) values (?,?)').bind(b,now0)));
      const row=await db0.prepare('select count(*) as c from rate_events where bucket=? and at>?').bind(failBuckets[1],now0-15*60*1000).first();
      if(row&&row.c===10)await addLog(db0,'account_login_fail',null,null,'',loginId,0,'','ログイン失敗が15分で10回に達しました',0);
      return json({error:'forbidden',message:'ログインIDかパスワードが違います'},403);
    }
    await db0.batch(failBuckets.map(b=>db0.prepare('delete from rate_events where bucket=?').bind(b)));
    if(!acc.is_admin&&rawIp0!=='unknown')try{await db0.prepare('insert or ignore into register_ips (ip_hash,login_id,created_at) values (?,?,?)').bind(ipHash0,loginId,jst()).run()}catch(e){}
    const token=await createAccountSession(db0,loginId);
    return json({ok:true,login_id:loginId,display_id:acc.display_id||loginId,token,is_admin:!!acc.is_admin});
  }
  const k=String(d.key||'');
  if(k.length<16)return json({error:'key'},400);
  let me=await hash(k);
  const account=await accountFromToken(db0,d.account_token||request.headers.get('x-account-token')||'');
  if(['rename','set_anon','transfer','notifications_read'].includes(d.action)&&!account)return json({error:'login_required',message:'この操作はログインが必要です'},401);
  if(account)me=account.owner;
  const anon=account?(d.anon?1:0):1;
  const realName=account?(String(d.name||'').trim().slice(0,20)||'匿名'):'匿名';
  const realAvatar=account?String(d.avatar||''):'';
  const bio=account?String(d.bio||'').trim().slice(0,100):'';
  const name=realName;
  const avatar=realAvatar;
  const syncsProfile=['post','comment','rename','set_anon'].includes(d.action);
  if(syncsProfile&&(ngCheck(realName)||ngCheck(bio)))return ngError();
  if(syncsProfile&&realAvatar&&!validateImageDataUrl(realAvatar,MAX_AVATAR_BYTES)){
    const existing=await db0.prepare('select avatar from profiles where owner=?').bind(me).first();
    if(!existing||existing.avatar!==realAvatar)return json({error:'avatar',message:'プロフィール画像は30KBまでです'},400);
  }
  const id=Number(d.id);
  const db=env.DB;
  const recount=()=>db.prepare('update posts set likes=(select count(*) from likes where post_id=?) where id=?').bind(id,id);
  const syncProfile=()=>db.prepare('insert into profiles (owner,name,avatar,anon,bio) values (?,?,?,?,?) on conflict(owner) do update set name=excluded.name, avatar=excluded.avatar, anon=excluded.anon, bio=excluded.bio').bind(me,realName,realAvatar,anon,bio).run();
  const ensureProfile=()=>db.prepare('insert into profiles (owner,name,avatar,anon,bio) values (?,?,?,?,?) on conflict(owner) do nothing').bind(me,realName,realAvatar,anon,bio).run();
  const syncAnon=()=>db.prepare('insert into profiles (owner,name,avatar,anon,bio) values (?,?,?,?,?) on conflict(owner) do update set anon=excluded.anon').bind(me,realName,realAvatar,anon,bio).run();
  const adminExempt=(await isAdminBody(d,env))||(await isAdmin(request,env));
  const rawIp=request.headers.get('cf-connecting-ip')||String(request.headers.get('x-forwarded-for')||'').split(',')[0].trim()||'unknown';
  const ipHash=(await hash('ip:'+rawIp)).slice(0,32);
  const rate=async rules=>{
    if(adminExempt)return null;
    return checkRate(db,rules);
  };

  if(d.action==='transfer'){
    const hit=await rate([
      {bucket:'transfer:ip:'+ipHash,limit:5,windowMs:3600*1000,label:'引き継ぎ'}
    ]);
    if(hit)return rateError(hit);
    const source=await hash(k);
    const bound=await db.prepare('select login_id from accounts where owner=?').bind(source).first();
    if(bound&&bound.login_id!==account.login_id)return json({error:'forbidden',message:'この引き継ぎコードは別のアカウントに紐付いています'},403);
    const prof=await db.prepare('select name,anon from profiles where owner=?').bind(source).first();
    const ownProf=source===account.owner?prof:await db.prepare('select name,anon from profiles where owner=?').bind(account.owner).first();
    const pc=await db.prepare('select count(*) as c from posts where owner=?').bind(source).first();
    const cc=await db.prepare('select count(*) as c from comments where owner=?').bind(source).first();
    const lc=await db.prepare('select count(*) as c from likes where owner=?').bind(source).first();
    const newKey=[...crypto.getRandomValues(new Uint8Array(16))].map(b=>b.toString(16).padStart(2,'0')).join('');
    const newOwner=await hash(newKey);
    const stmts=[
      db.prepare('update posts set owner=? where owner in (?,?)').bind(newOwner,source,account.owner),
      db.prepare('update comments set owner=? where owner in (?,?)').bind(newOwner,source,account.owner),
      db.prepare('insert or ignore into likes (post_id,owner) select post_id,? from likes where owner in (?,?)').bind(newOwner,source,account.owner),
      db.prepare('delete from likes where owner in (?,?)').bind(source,account.owner)
    ];
    if(prof){
      if(source!==account.owner)stmts.push(db.prepare('delete from profiles where owner=?').bind(account.owner));
      stmts.push(db.prepare('update profiles set owner=? where owner=?').bind(newOwner,source));
    }else if(ownProf){
      stmts.push(db.prepare('update profiles set owner=? where owner=?').bind(newOwner,account.owner));
    }
    await db.batch(stmts);
    await db.prepare('update accounts set owner=? where login_id=?').bind(newOwner,account.login_id).run();
    await addLog(db,'account_delete',null,null,source,prof?prof.name:realName,prof?prof.anon:anon,'@'+(account.display_id||account.login_id),'引き継ぎに伴う旧垢削除 投稿'+(pc?pc.c:0)+'件 コメント'+(cc?cc.c:0)+'件 いいね'+(lc?lc.c:0)+'件 プロフィール'+(prof?'あり':'なし')+'（@'+(account.display_id||account.login_id)+'へ付け替え）',0);
    return json({ok:true,new_key:newKey});
  }

  if(d.action==='notifications_read'){
    if(d.all){
      await db.prepare('update notifications set is_read=1 where login_id=? and is_read=0').bind(account.login_id).run();
    }else{
      const nid=Number(d.id);
      if(!Number.isInteger(nid))return json({error:'id'},400);
      await db.prepare('update notifications set is_read=1 where id=? and login_id=?').bind(nid,account.login_id).run();
    }
    const un=await db.prepare('select count(*) as c from notifications where login_id=? and is_read=0').bind(account.login_id).first();
    return json({ok:true,unread:un?un.c:0});
  }
  const makeActor=async()=>{
    if(!account||anon)return {owner:me,name:'匿名',id:''};
    const prof=await db.prepare('select name,anon from profiles where owner=?').bind(me).first();
    if(prof&&prof.anon)return {owner:me,name:'匿名',id:''};
    return {owner:me,name:(prof&&prof.name)||name,id:account.display_id||account.login_id};
  };

  if(d.action==='set_anon'){
    await syncAnon();
    return json({ok:true,anon:!!anon});
  }

  if(d.action==='post'){
    const body=String(d.body||'').trim().slice(0,500);
    const image=String(d.image||'');
    if(image&&!adminExempt)return json({error:'image_forbidden',message:'画像投稿は管理者のみです'},400);
    if(!body&&!image)return json({error:'empty'},400);
    if(ngCheck(body))return ngError();
    if(image&&!validateImageDataUrl(image,MAX_IMAGE_BYTES))return json({error:'image',message:'画像はJPEG・PNG・WebP・GIFの300KBまでです'},400);
    const rules=[
      {bucket:'post:owner:'+me,limit:1,windowMs:30*1000,label:'投稿'},
      {bucket:'post:ip:'+ipHash,limit:5,windowMs:60*1000,label:'投稿'}
    ];
    if(image){
      rules.push({bucket:'image:owner:'+me,limit:20,windowMs:24*3600*1000,label:'画像付き投稿'});
      rules.push({bucket:'image:ip:'+ipHash,limit:60,windowMs:24*3600*1000,label:'画像付き投稿'});
    }
    const hit=await rate(rules);
    if(hit)return rateError(hit);
    if(account)await ensureProfile();
    const ins=await db.prepare('insert into posts (owner,name,body,image,avatar,anon,likes,created_at) values (?,?,?,?,?,?,0,?) returning id').bind(me,name,body,image,avatar,anon,jst()).first();
    await addLog(db,'post',ins?ins.id:null,null,me,name,anon,body,image?'画像あり':'',0);
    if(ins)await notify(db,await makeActor(),await mentionEvents(db,body,ins.id,null));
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
      db.prepare('delete from notifications where post_id=?').bind(id),
      db.prepare('delete from posts where id=? and owner=?').bind(id,me)
    ]);
    return json({ok:true});
  }

  if(d.action==='like'||d.action==='unlike'){
    const hit=await rate([
      {bucket:'like:owner:'+me,limit:30,windowMs:60*1000,label:'いいね操作'},
      {bucket:'like:ip:'+ipHash,limit:120,windowMs:60*1000,label:'いいね操作'}
    ]);
    if(hit)return rateError(hit);
  }

  if(d.action==='like'){
    const already=await db.prepare('select post_id from likes where post_id=? and owner=?').bind(id,me).first();
    await db.batch([
      db.prepare('insert or ignore into likes (post_id,owner) values (?,?)').bind(id,me),
      recount()
    ]);
    if(!already){
      const post=await db.prepare('select owner,body from posts where id=?').bind(id).first();
      if(post)await notify(db,await makeActor(),[{owner:post.owner,type:'like',postId:id,commentId:null,body:post.body||''}]);
    }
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
    const row=await db.prepare('select id,owner from posts where id=?').bind(id).first();
    if(!row)return json({error:'notfound'},404);
    const parentId=d.parent_id==null?null:Number(d.parent_id);
    let parentOwner=null;
    if(parentId!==null){
      if(!Number.isInteger(parentId))return json({error:'parent'},400);
      const parent=await db.prepare('select id,owner from comments where id=? and post_id=?').bind(parentId,id).first();
      if(parent)parentOwner=parent.owner;
      if(!parent)return json({error:'parent'},404);
      const depthRow=await db.prepare('with recursive anc(id,parent_id,depth) as (select id,parent_id,1 from comments where id=? union all select c.id,c.parent_id,anc.depth+1 from comments c join anc on c.id=anc.parent_id where anc.depth<10) select max(depth) as depth from anc').bind(parentId).first();
      if(depthRow&&depthRow.depth>=MAX_COMMENT_DEPTH)return json({error:'depth',message:'返信は'+MAX_COMMENT_DEPTH+'段までです'},400);
    }
    const hit=await rate([
      {bucket:'comment:owner:'+me,limit:1,windowMs:10*1000,label:'コメント'},
      {bucket:'comment:ip:'+ipHash,limit:20,windowMs:60*1000,label:'コメント'}
    ]);
    if(hit)return rateError(hit);
    if(account)await ensureProfile();
    const cins=await db.prepare('insert into comments (post_id,parent_id,owner,name,body,avatar,anon,created_at) values (?,?,?,?,?,?,?,?) returning id').bind(id,parentId,me,name,body,avatar,anon,jst()).first();
    await addLog(db,parentId?'reply':'comment',id,cins?cins.id:null,me,name,anon,body,parentId?'返信先コメントID '+parentId:'',0);
    if(cins){
      const events=await mentionEvents(db,body,id,cins.id);
      if(parentId&&parentOwner)events.push({owner:parentOwner,type:'reply',postId:id,commentId:cins.id,body});
      if(row.owner&&row.owner!==parentOwner)events.push({owner:row.owner,type:'comment',postId:id,commentId:cins.id,body});
      await notify(db,await makeActor(),events);
    }
    return json({ok:true});
  }

  if(d.action==='delcomment'){
    const row=await db.prepare('select id from comments where id=? and owner=?').bind(id,me).first();
    if(row){
      const cs=(await db.prepare('with recursive tree(id) as (select id from comments where id=? union all select c.id from comments c join tree t on c.parent_id=t.id) select c.id,c.post_id,c.owner,c.name,c.body,c.anon from comments c where c.id in (select id from tree)').bind(id).all()).results;
      for(const c of cs)await addLog(db,'delcomment',c.post_id,c.id,c.owner,c.name,c.anon,c.body,'',0);
      await db.prepare('with recursive tree(id) as (select id from comments where id=? union all select c.id from comments c join tree t on c.parent_id=t.id) delete from notifications where comment_id in (select id from tree)').bind(id).run();
      await db.prepare('with recursive tree(id) as (select id from comments where id=? union all select c.id from comments c join tree t on c.parent_id=t.id) delete from comments where id in (select id from tree)').bind(id).run();
    }
    return json({ok:true});
  }

  if(d.action==='rename'){
    if(ngCheck(realName)||ngCheck(bio))return ngError();
    const hit=await rate([
      {bucket:'rename:owner:'+me,limit:5,windowMs:60*1000,label:'プロフィール変更'},
      {bucket:'rename:ip:'+ipHash,limit:20,windowMs:60*1000,label:'プロフィール変更'}
    ]);
    if(hit)return rateError(hit);
    await syncProfile();
    await db.batch([
      db.prepare('update posts set name=?, avatar=? where owner=?').bind(realName,realAvatar,me),
      db.prepare('update comments set name=?, avatar=? where owner=?').bind(realName,realAvatar,me)
    ]);
    return json({ok:true});
  }

  return json({error:'unknown'},400);
}
