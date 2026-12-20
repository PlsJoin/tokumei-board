create table if not exists posts (
  id integer primary key autoincrement,
  owner text,
  name text,
  body text,
  image text,
  likes integer default 0,
  created_at text
);

alter table posts add column name text;
alter table posts add column image text;

create table if not exists comments (
  id integer primary key autoincrement,
  post_id integer not null,
  owner text,
  name text,
  body text,
  created_at text
);

create table if not exists likes (
  post_id integer not null,
  owner text not null,
  primary key (post_id, owner)
);
