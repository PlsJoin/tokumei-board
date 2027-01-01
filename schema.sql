-- 新規DB用。既存DBへの列追加は functions/api/posts.js の ensure() が行う。
create table if not exists posts (
  id integer primary key autoincrement,
  owner text,
  name text,
  body text,
  image text,
  avatar text,
  anon integer default 0,
  likes integer default 0,
  created_at text,
  edited_at text
);

create table if not exists comments (
  id integer primary key autoincrement,
  post_id integer not null,
  parent_id integer,
  owner text,
  name text,
  body text,
  avatar text,
  anon integer default 0,
  created_at text,
  edited_at text
);

create table if not exists likes (
  post_id integer not null,
  owner text not null,
  primary key (post_id, owner)
);

create table if not exists profiles (
  owner text primary key,
  name text,
  avatar text,
  anon integer default 0,
  bio text
);

create table if not exists logs (
  id integer primary key autoincrement,
  type text,
  post_id integer,
  comment_id integer,
  owner text,
  name text,
  anon integer default 0,
  body text,
  detail text,
  actor_admin integer default 0,
  created_at text
);

create table if not exists rate_events (
  bucket text not null,
  at integer not null
);

create index if not exists idx_rate_bucket_at on rate_events (bucket, at);
create index if not exists idx_rate_at on rate_events (at);
create index if not exists idx_comments_post on comments (post_id, id);
create index if not exists idx_comments_parent on comments (parent_id);

create table if not exists accounts (
  login_id text primary key,
  owner text not null,
  pw_salt text not null,
  pw_hash text not null,
  iterations integer not null,
  created_at text,
  is_admin integer default 0,
  display_id text
);

create table if not exists register_ips (
  ip_hash text primary key,
  login_id text,
  created_at text
);

create table if not exists account_sessions (
  token_hash text primary key,
  login_id text not null,
  expires_at integer not null
);

create table if not exists notifications (
  id integer primary key autoincrement,
  login_id text not null,
  type text not null,
  actor_owner text,
  actor_name text,
  actor_id text,
  post_id integer,
  comment_id integer,
  body text,
  is_read integer default 0,
  created_at text
);

create index if not exists idx_notif_login on notifications (login_id, id);
create index if not exists idx_notif_unread on notifications (login_id, is_read);
