-- Printman Multi-Tenant SaaS Schema
-- Run this in Supabase SQL Editor:
-- https://supabase.com/dashboard/project/vkbqetqiwdfugblsnioy/sql/new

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
on conflict (id) do nothing;

-- Optional legacy settings table kept for backward compatibility
create table if not exists settings (id int primary key, data jsonb);
alter table settings enable row level security;
