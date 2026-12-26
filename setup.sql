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
alter table shops add column if not exists services jsonb not null default '{"docs":true,"passport":false,"photos":true}';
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
alter table shops add column if not exists costs jsonb not null default '{}';
alter table orders add column if not exists files_until timestamptz;
alter table orders add column if not exists manual boolean not null default false;
alter table orders add column if not exists direct_cost numeric;
alter table orders add column if not exists seller jsonb;
alter table orders add column if not exists received_by uuid;
alter table orders add column if not exists instrument text;
create index if not exists pm_shop_queue on orders(shop_id,no) where status in ('New','Printing','Ready');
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
 'direct',coalesce(sum(direct_cost) filter(where paid and paid_at>=(select start_at from m)),0),
 'uncosted',count(*) filter(where paid and direct_cost is null and paid_at>=(select start_at from m)),
 'cash',coalesce(sum(total) filter(where paid and payment_method='cash' and paid_at>=(select start_at from m)),0),
 'manual',coalesce(sum(total) filter(where paid and manual and paid_at>=(select start_at from m)),0),
 'today',coalesce(sum(total) filter(where paid and paid_at>=current_date),0),
 'inc',coalesce(sum(total) filter(where paid and paid_at>=(select start_at from m)),0),
 'dues',coalesce(sum(total) filter(where not paid),0),
 'activeOrders',count(*) filter(where status<>'Delivered' and (status<>'New' or manual or coalesce(files_until,at+interval '15 minutes')>now()) and (payment_method<>'razorpay' or paid)),
 'pagesMonth',coalesce((select sum((i->>'pages')::int*(i->>'copies')::int) from live l cross join lateral jsonb_array_elements(l.items) i where l.at>=(select start_at from m)),0),
 'exp',coalesce((select sum(amount) from public.expenses where shop_id=sid and at>=(select start_at from m)),0),
 'repeats',(select count(*) from public.customers where shop_id=sid and orders_count>=2),
 'customers',(select count(*) from public.customers where shop_id=sid),
 'days',(select jsonb_object_agg(day,amount) from
 (select paid_at::date as day,sum(total) as amount from live where paid and paid_at>=current_date-6 group by 1) d)
) from live
$$;

create or replace function public.pm_page(sid uuid,kind text,term text,skip_rows int)
returns jsonb language plpgsql stable set search_path='' as $$
begin
 if kind='orders' then
 return (select coalesce(jsonb_agg(t),'[]') from (
 select no,name,phone,at,status,items,manual,paid,paid_at,total,pay_amount,payment_method,(gateway_id is not null) checkout_started,coalesce(utr,submitted_utr) utr
 from public.orders where shop_id=sid and (term='' or strpos(lower(name||' '||phone||' #'||no),lower(term))>0)
 order by (status in ('Delivered','Cancelled') or (status='New' and not manual and coalesce(files_until,at+interval '15 minutes')<=now() and not paid)),
 (status='New' and payment_method='razorpay' and not paid),case when status in ('New','Printing','Ready') then no end,no desc limit 26 offset skip_rows) t);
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
create or replace function public.pm_ahead(sid uuid, ticket bigint) returns bigint
language sql stable set search_path='' as $$
 select count(*) from public.orders where shop_id=sid and no<ticket and status in ('New','Printing')
 and (status<>'New' or manual or coalesce(files_until,at+interval '15 minutes')>now())
 and (payment_method<>'razorpay' or paid)
$$;
create or replace function public.pm_queue(sid uuid) returns jsonb
language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(q order by no),'[]') from (
 select no,status,at,(payment_method='razorpay' and not paid) waiting
 from public.orders where shop_id=sid and status in ('New','Printing','Ready')
 and (status<>'New' or manual or coalesce(files_until,at+interval '15 minutes')>now())
 and (payment_method<>'razorpay' or paid)
 order by no limit 200) q
$$;
revoke execute on function pm_ahead(uuid,bigint),pm_queue(uuid) from public,anon,authenticated;
grant execute on function pm_ahead(uuid,bigint),pm_queue(uuid) to service_role;
create or replace function public.pm_report(sid uuid,period text) returns jsonb
language sql stable set search_path='' set timezone='Asia/Kolkata' as $$
with dates as (select case period when 'day' then current_date::timestamptz
 when 'week' then date_trunc('week',now()) when 'year' then date_trunc('year',now())
 else date_trunc('month',now()) end since),
 sales as (select * from public.orders where shop_id=sid and paid and status<>'Cancelled' and paid_at>=(select since from dates))
select jsonb_build_object(
 'inc',coalesce(sum(total),0),'direct',coalesce(sum(direct_cost),0),
 'uncosted',count(*) filter(where direct_cost is null),
 'exp',coalesce((select sum(amount) from public.expenses where shop_id=sid and at>=(select since from dates)),0),
 'manual',coalesce(sum(total) filter(where manual),0),
 'cash',coalesce(sum(total) filter(where payment_method='cash'),0),
 'upi',coalesce(sum(total) filter(where payment_method='upi'),0),
 'gateway',coalesce(sum(total) filter(where payment_method='razorpay'),0),
 'average',coalesce(round(avg(total),2),0),'count',count(*)
) from sales
$$;
revoke execute on function pm_report(uuid,text) from public,anon,authenticated;
grant execute on function pm_report(uuid,text) to service_role;
commit;
