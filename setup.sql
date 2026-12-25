create table orders(no bigint generated always as identity primary key, key uuid not null default gen_random_uuid(), at timestamptz not null default now(),
 name text, phone text, items jsonb, total numeric, status text not null default 'New', paid boolean not null default false, paid_at timestamptz, utr text unique);
create table expenses(id bigint generated always as identity primary key, at timestamptz not null default now(), note text, amount numeric);
create table settings(id int primary key, data jsonb);
insert into settings values(1,'{"shop":"My Print Shop","upi":"","bwS":3,"bwD":5,"coS":10,"coD":18,"staple":5,"spiral":40,"budget":0}');
alter table orders enable row level security;
alter table expenses enable row level security;
alter table settings enable row level security;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('prints','prints',false,26214400,'{application/pdf,image/jpeg}');
