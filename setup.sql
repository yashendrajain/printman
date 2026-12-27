begin;
-- Printman Multi-Tenant SaaS Schema
-- Run this in Supabase SQL Editor:

create extension if not exists pgcrypto;

-- 1. Shops (each shopkeeper has their own isolated shop, slug, prices, and QR link)
create table if not exists shops (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null default '',
  owner_name text not null default '',
  owner_age int,
  phone text not null default '',
  address text not null default '',
  city text not null default '',
  pincode text not null default '',
  upi text not null default '',
  bw_s numeric not null default 3,
  bw_d numeric not null default 5,
  co_s numeric not null default 10,
  co_d numeric not null default 18,
  staple numeric not null default 5,
  spiral numeric not null default 40,
  budget numeric not null default 0,
  onboarded boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 2. Shopkeeper accounts (NO public signup — created only by Super Admin or SQL)
create table if not exists shop_users (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  email text not null unique,
  password_hash text not null,
  role text not null default 'owner',
  must_reset boolean not null default false,
  created_at timestamptz not null default now()
);

-- 3. Password reset requests (handled manually by Printman Super Admin)
create table if not exists password_resets (
  id bigint generated always as identity primary key,
  email text not null,
  status text not null default 'pending',
  created_at timestamptz not null default now()
);

-- 4. Orders (strictly isolated per shop_id; customer name & phone kept for repeat-customer analytics; documents auto-delete after 15 min)
create table if not exists orders (
  no bigint generated always as identity primary key,
  key uuid not null default gen_random_uuid(),
  shop_id uuid references shops(id) on delete cascade,
  at timestamptz not null default now(),
  name text,
  phone text,
  items jsonb,
  total numeric,
  status text not null default 'New',
  paid boolean not null default false,
  paid_at timestamptz,
  utr text unique
);

-- If upgrading an existing orders table from v1, ensure SaaS & UPI verification columns exist:
alter table orders add column if not exists shop_id uuid references shops(id) on delete cascade;
alter table shops add column if not exists services jsonb not null default '{"docs":true,"passport":true,"photos":true,"pvc":true}';
alter table orders add column if not exists payment_method text not null default 'counter';
alter table orders add column if not exists pay_amount numeric;

-- 5. Expenses (strictly isolated per shop_id)
create table if not exists expenses (
  id bigint generated always as identity primary key,
  shop_id uuid references shops(id) on delete cascade,
  at timestamptz not null default now(),
  note text,
  amount numeric
);
alter table expenses add column if not exists shop_id uuid references shops(id) on delete cascade;

-- 6. Repeat-customer CRM table (saves name, phone & print stats — NEVER saves documents)
create table if not exists customers (
  id bigint generated always as identity primary key,
  shop_id uuid not null references shops(id) on delete cascade,
  name text not null,
  phone text not null,
  orders_count int not null default 0,
  pages_count int not null default 0,
  total_spent numeric not null default 0,
  last_order_at timestamptz not null default now(),
  unique(shop_id, phone)
);

-- Indexes for fast multi-tenant queries
create index if not exists idx_orders_shop_at on orders(shop_id, at desc);
create index if not exists idx_expenses_shop_at on expenses(shop_id, at desc);
create index if not exists idx_customers_shop_spent on customers(shop_id, total_spent desc);
create index if not exists idx_shops_slug on shops(slug);

-- Enable Row Level Security on every exposed table (server accesses via service_role key)
alter table shops enable row level security;
alter table shop_users enable row level security;
alter table password_resets enable row level security;
alter table orders enable row level security;
alter table expenses enable row level security;
alter table customers enable row level security;

-- Private Storage bucket for temporary print files (auto-deleted after 15 minutes)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('prints', 'prints', false, 26214400, '{application/pdf,image/jpeg}')
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

-- Optional legacy settings table kept for backward compatibility
create table if not exists settings (id int primary key, data jsonb);
alter table settings enable row level security;

-- Existing installations may predate shop address fields.
alter table shops add column if not exists address text not null default '';
alter table shops add column if not exists city text not null default '';
alter table shops add column if not exists pincode text not null default '';
alter table orders add column if not exists request_id uuid;
alter table orders add column if not exists request_hash text;
alter table orders add column if not exists gateway_id text;
alter table orders add column if not exists payment_id text;
alter table orders add column if not exists submitted_utr text;
alter table orders add column if not exists payee text;
create unique index if not exists pm_request on orders(shop_id,request_id);
create unique index if not exists pm_gateway on orders(gateway_id);
create unique index if not exists pm_payment on orders(payment_id);
create unique index if not exists pm_tracking on orders(key);
create unique index if not exists pm_customer on customers(shop_id,phone);
revoke all on shops,shop_users,orders,customers,expenses,password_resets,settings from anon,authenticated;
alter table orders add column if not exists files_until timestamptz;
alter table orders add column if not exists manual boolean not null default false;
alter table orders add column if not exists seller jsonb;
alter table orders add column if not exists received_by uuid;
alter table orders add column if not exists instrument text;
create index if not exists pm_income on orders(shop_id,paid_at) where paid;
create or replace function public.pm_snapshot() returns trigger language plpgsql set search_path='' as $$
begin
 if not new.manual then
   select min(to_timestamp((f->>'uploadedAt')::double precision/1000)+interval '15 minutes')
     into new.files_until from jsonb_array_elements(new.items) f;
 end if;
 select jsonb_build_object('name',name,'address',address,'city',city,'pincode',pincode,'phone',phone)
 into new.seller from public.shops where id=new.shop_id;
 return new;
end $$;
drop trigger if exists pm_record_seller on orders;
create trigger pm_record_seller before insert on orders for each row execute function public.pm_snapshot();
revoke execute on function pm_snapshot() from public,anon,authenticated;
-- A customer update and its order commit or roll back together.
create or replace function public.pm_customer_update() returns trigger
language plpgsql set search_path='' as $$
begin
 if coalesce(new.phone,'')='' then return new; end if;
 insert into public.customers(shop_id,name,phone,orders_count,pages_count,total_spent)
 values(new.shop_id,new.name,new.phone,1,
 (select sum((i->>'pages')::int*(i->>'copies')::int) from jsonb_array_elements(new.items) i),new.total)
 on conflict(shop_id,phone) do update set name=excluded.name,
 orders_count=customers.orders_count+1,pages_count=customers.pages_count+excluded.pages_count,
 total_spent=customers.total_spent+excluded.total_spent,last_order_at=now();
 return new;
end $$;
drop trigger if exists pm_new_order on orders;
create trigger pm_new_order after insert on orders for each row execute function public.pm_customer_update();

create or replace function public.pm_expired() returns table(name text)
language sql stable set search_path='' as $$
 select o.name from storage.objects o where bucket_id='prints'
 and created_at <= now()-interval '15 minutes' order by created_at limit 500
$$;
create or replace function public.pm_uploaded(path text) returns timestamptz
language sql stable set search_path='' as $$
 select created_at from storage.objects where bucket_id='prints' and name=path
$$;

create or replace function public.pm_stats(sid uuid) returns jsonb
language sql stable set search_path='' set timezone='Asia/Kolkata' as $$
with live as (select * from public.orders where shop_id=sid and status<>'Cancelled'),
m as (select date_trunc('month',now()) as start_at)
select jsonb_build_object(
 'cash',coalesce(sum(total) filter(where paid and payment_method='cash' and paid_at>=(select start_at from m)),0),
 'manual',coalesce(sum(total) filter(where paid and manual and paid_at>=(select start_at from m)),0),
 'today',coalesce(sum(total) filter(where paid and paid_at>=current_date),0),
 'inc',coalesce(sum(total) filter(where paid and paid_at>=(select start_at from m)),0),
 'dues',coalesce(sum(total) filter(where not paid),0),
 'pagesMonth',coalesce((select sum((i->>'pages')::int*(i->>'copies')::int) from live l cross join lateral jsonb_array_elements(l.items) i where l.at>=(select start_at from m)),0),
 'exp',coalesce((select sum(amount) from public.expenses where shop_id=sid and at>=(select start_at from m)),0),
 'repeats',(select count(*) from public.customers where shop_id=sid and orders_count>=2),
 'customers',(select count(*) from public.customers where shop_id=sid),
 'days',(select jsonb_object_agg(day,amount) from
 (select paid_at::date as day,sum(total) as amount from live where paid and paid_at>=current_date-6 group by 1) d)
) from live
$$;

create index if not exists pm_review on public.orders(shop_id,no desc)
 where not paid and payment_method in ('upi','cashfree','razorpay') and submitted_utr is not null and status<>'Cancelled';
create or replace function public.pm_orders(sid uuid,term text,skip_rows int,period text)
returns jsonb language sql stable set search_path='' as $$
 with bounds as (select date_trunc('day',now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' as midnight),
 page_rows as (
 select no,name,phone,at,status,items,manual,paid,paid_at,total,pay_amount,payment_method,
 gateway_id is not null as checkout_started,coalesce(utr,submitted_utr) as utr,
 (not paid and payment_method in ('upi','cashfree','razorpay') and submitted_utr is not null and status<>'Cancelled') as review
 from public.orders cross join bounds where shop_id=sid
 and (term='' or strpos(lower(concat_ws(' ',name,phone,'#'||no,submitted_utr,utr)),lower(term))>0)
 and (period in ('all','review') or at>=midnight-case period when 'yesterday' then interval '24 hours'
 when '3d' then interval '48 hours' when '7d' then interval '144 hours' when '30d' then interval '696 hours' else interval '0' end)
 and (period<>'yesterday' or at<midnight)
 and (period<>'review' or (not paid and payment_method in ('upi','cashfree','razorpay') and submitted_utr is not null and status<>'Cancelled'))
 order by review desc,(status in ('Delivered','Cancelled')),no desc limit 26 offset greatest(0,skip_rows))
 select jsonb_build_object('orders',coalesce((select jsonb_agg(p) from page_rows p),'[]'),
 'reviews',(select count(*) from public.orders where shop_id=sid and not paid and payment_method in ('upi','cashfree','razorpay') and submitted_utr is not null and status<>'Cancelled'))
$$;
revoke execute on function public.pm_orders(uuid,text,int,text) from public,anon,authenticated;
grant execute on function public.pm_orders(uuid,text,int,text) to service_role;

create or replace function public.pm_page(sid uuid,kind text,term text,skip_rows int)
returns jsonb language plpgsql stable set search_path='' as $$
begin
 if kind='orders' then
 return (select coalesce(jsonb_agg(t),'[]') from (
 select no,name,phone,at,status,items,manual,paid,paid_at,total,pay_amount,payment_method,(gateway_id is not null) checkout_started,coalesce(utr,submitted_utr) utr
 from public.orders where shop_id=sid and (term='' or strpos(lower(name||' '||phone||' #'||no),lower(term))>0)
 order by (status in ('Delivered','Cancelled')),no desc limit 26 offset skip_rows) t);
 elsif kind='customers' then
 return (select coalesce(jsonb_agg(t),'[]') from (
 select * from public.customers where shop_id=sid and (term='' or strpos(lower(name||' '||phone),lower(term))>0)
 order by total_spent desc,id desc limit 26 offset skip_rows) t);
 else
 return (select coalesce(jsonb_agg(t),'[]') from (
 select * from public.expenses where shop_id=sid order by id desc limit 26 offset skip_rows) t);
 end if;
end $$;

create or replace function public.pm_shop(code text,title text,login text,pwh text) returns public.shops
language plpgsql set search_path='' as $$
declare s public.shops;
begin
 insert into public.shops(slug,name) values(code,title) returning * into s;
 insert into public.shop_users(shop_id,email,password_hash) values(s.id,login,pwh);
 return s;
end $$;
revoke execute on function pm_expired(),pm_uploaded(text),pm_stats(uuid),pm_page(uuid,text,text,int),pm_shop(text,text,text,text),pm_customer_update() from public,anon,authenticated;
grant execute on function pm_expired(),pm_uploaded(text),pm_stats(uuid),pm_page(uuid,text,text,int),pm_shop(text,text,text,text) to service_role;
-- Retire old RPCs without dropping historical order data.
drop function if exists public.pm_queue(uuid);
drop function if exists public.pm_ahead(uuid,bigint);
drop function if exists public.pm_report(uuid,text);
commit;
