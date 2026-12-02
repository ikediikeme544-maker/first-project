-- KOUTOR Store Supabase Schema
-- Run this in your Supabase SQL Editor to create products, orders, and storage policies.

create table if not exists public.products (
  id text primary key,
  code text not null,
  name text not null,
  short_name text not null,
  subtitle text not null default 'KOUTOR Drop',
  culture_tag text not null default 'KOUTOR HERITAGE',
  price_ngn integer not null,
  price_usd integer not null,
  stock integer not null default 20,
  fabric text not null default '320 GSM Combed Nigerian Cotton',
  motif text not null default 'KOUTOR Crowned Eagle',
  silhouette text not null default 'tee',
  image text not null default 'assets/koutor-crest.jpg',
  sizes jsonb not null default '["S","M","L","XL"]'::jsonb,
  story text not null default '',
  swatches jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id text primary key,
  reference text unique not null,
  customer_name text not null,
  customer_email text not null,
  customer_phone text,
  customer_address text,
  customer_city text,
  items jsonb not null,
  currency text not null default 'NGN',
  total numeric not null,
  payment_status text not null default 'pending',
  fulfillment_status text not null default 'awaiting_payment',
  paystack_channel text,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.store_settings (
  id integer primary key default 1,
  currency text not null default 'NGN',
  paystack_public_key text not null default ''
);

insert into public.store_settings (id, currency, paystack_public_key)
values (1, 'NGN', '')
on conflict (id) do nothing;

-- Enable Row Level Security
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.store_settings enable row level security;

-- Public storefront can read products and public settings
create policy "Public read products"
  on public.products for select
  using (true);

create policy "Public read store settings"
  on public.store_settings for select
  using (true);

-- Anyone can create a pending checkout order
create policy "Public create pending order"
  on public.orders for insert
  with check (payment_status = 'pending');

-- Authenticated Admin users (configured in Supabase Auth) can manage products, orders, and settings
create policy "Authenticated manage products"
  on public.products for all
  to authenticated
  using (true)
  with check (true);

create policy "Authenticated manage orders"
  on public.orders for select
  to authenticated
  using (true);

create policy "Authenticated update orders"
  on public.orders for update
  to authenticated
  using (true)
  with check (true);

create policy "Authenticated manage settings"
  on public.store_settings for update
  to authenticated
  using (true)
  with check (true);
