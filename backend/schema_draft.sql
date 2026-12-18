-- MINI GT Collection Pro バックエンド スキーマ案（Supabase / PostgreSQL）
-- 状態：設計案。どのデータベースにも適用しておらず、動作確認もしていない。Phase 4 で検証してから使うこと。
--
-- 方針
-- * 商品マスタ（products 以下）はバックエンドが正。誰でも読めるが、書けるのは service_role（定期ジョブ）だけ。
-- * 個人データ（所有・欲しい・売却）は端末が正。バックエンドに置く場合は本人だけが読める（RLS）。
-- * API キーは Edge Functions の環境変数（supabase secrets）に置き、アプリには入れない。

create extension if not exists pgcrypto;

-- ===== 商品マスタ =====
create table products (
  product_id        uuid primary key default gen_random_uuid(),
  product_number    text not null,
  normalized_number text not null unique,          -- -L / -R は別キー
  jan               text,                           -- 一意にしない（重複は review_queue へ）
  name              text not null,
  manufacturer      text not null default '',
  car_model         text not null default '',
  color             text not null default '',
  series            text not null default '',
  is_lbwk           boolean not null default false,
  steering          text not null default 'unknown' check (steering in ('lhd','rhd','unknown')),
  status            text not null default 'unverified',
  catalog_state     text not null default 'candidate' check (catalog_state in ('confirmed','provisional','candidate')),
  scale_confirmed   boolean not null default false,
  release_date      date,
  limited_info      text,
  collab_info       text,
  official_url      text,
  revision          integer not null default 1,     -- 端末側 masterRevision と比較
  merged_into       uuid references products(product_id),  -- 統合済みなら統合先
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint confirmed_needs_scale check (catalog_state <> 'confirmed' or scale_confirmed)
);
create index products_jan_idx on products (jan);

-- 商品情報の出典（公式と店舗を分ける）。1商品に複数
create table product_sources (
  id            bigserial primary key,
  product_id    uuid not null references products(product_id),
  source_kind   text not null check (source_kind in ('official','authorized_dealer','store','manual')),
  source_name   text not null,
  source_url    text,
  fields        text[] not null default '{}',     -- この出典で確認した項目
  verified_at   timestamptz not null
);

create table product_images (
  id            bigserial primary key,
  product_id    uuid not null references products(product_id),
  image_url     text not null,
  source_name   text not null,
  source_url    text,
  checked_number_match boolean not null default false,  -- 商品番号と画像の一致を確認したか
  fetched_at    timestamptz not null
);

-- 新商品候補・JAN 重複など、人が確認するもの
create table review_queue (
  id            bigserial primary key,
  kind          text not null check (kind in ('new_candidate','jan_duplicate','number_conflict','scale_unknown')),
  product_id    uuid references products(product_id),
  payload       jsonb not null,
  detected_from text not null,
  created_at    timestamptz not null default now(),
  resolved_at   timestamptz,
  resolution    text
);

-- ===== 店舗・価格 =====
create table stores (
  store_id        uuid primary key default gen_random_uuid(),
  name            text not null unique,
  url             text not null,
  country         text not null,
  currency        text not null,
  is_domestic     boolean not null,
  integration     text not null check (integration in ('auto','api','manual','search_link','paused')),
  shipping_flat   numeric,            -- null = 不明
  free_over       numeric,            -- 送料無料条件
  terms_checked_at timestamptz,       -- 利用規約を確認した日
  last_fetched_at timestamptz,
  next_fetch_at   timestamptz
);

create table offers (
  id            bigserial primary key,
  product_id    uuid not null references products(product_id),
  store_id      uuid not null references stores(store_id),
  match_type    text not null check (match_type in ('jan','number','variation','candidate','user_confirmed')),
  condition     text not null check (condition in ('new','used')),
  price         numeric not null,
  currency      text not null,
  shipping      numeric,                 -- null = 送料未確認（0 にしない）
  extra_fees    numeric,
  fx_rate_to_jpy numeric,
  fx_fetched_at timestamptz,
  stock         text not null check (stock in ('inStock','low','preorder','backorder','outOfStock','endOfSale','unknown')),
  item_url      text,
  fetched_at    timestamptz not null,
  unique (product_id, store_id, condition, item_url)
);

-- 価格履歴（出品価格と成約価格を種別で分ける）
create table price_points (
  id            bigserial primary key,
  product_id    uuid not null references products(product_id),
  source        text not null,
  kind          text not null check (kind in ('store_price','listing_new','listing_used','sold')),
  price         numeric not null,
  shipping      numeric,
  currency      text not null,
  fx_rate_to_jpy numeric,
  observed_at   timestamptz not null,
  unique (product_id, source, kind, observed_at)
);

-- ===== ジョブ記録・API 利用制限 =====
create table fetch_runs (
  id            bigserial primary key,
  job           text not null,            -- 'official_new_items', 'rakuten_prices' など
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  status        text not null default 'running' check (status in ('running','success','partial','failed')),
  items_seen    integer default 0,
  items_changed integer default 0,
  error         text
);

create table api_quotas (
  provider      text primary key,         -- 'rakuten', 'yahoo', 'ebay'
  window_start  timestamptz not null,
  calls_used    integer not null default 0,
  calls_limit   integer not null,
  next_allowed_at timestamptz
);

-- ===== 個人データ（端末が正。バックアップ同期用） =====
create table owned_units (
  unit_id        uuid primary key,
  owner_id       uuid not null default auth.uid() references auth.users(id),
  product_id     uuid not null,             -- 統合後も merged_into をたどって解決
  purchase_price integer, purchase_shipping integer, purchased_at date,
  purchase_store text not null default '', condition text not null default 'unknown',
  storage_location text not null default '', memo text not null default '',
  updated_at     timestamptz not null default now()
);

create table sale_records (
  sale_id        uuid primary key,
  owner_id       uuid not null default auth.uid() references auth.users(id),
  unit_id        uuid references owned_units(unit_id),
  sale_price integer not null, sold_at date not null, channel text not null default '',
  fee integer, shipping integer, memo text not null default '',
  cancelled_at   timestamptz,
  updated_at     timestamptz not null default now()
);

create table wish_items (
  owner_id      uuid not null default auth.uid() references auth.users(id),
  product_id    uuid not null,
  target_price  integer, priority integer not null default 2, memo text not null default '',
  updated_at    timestamptz not null default now(),
  primary key (owner_id, product_id)
);

-- ===== RLS =====
alter table products        enable row level security;
alter table product_sources enable row level security;
alter table product_images  enable row level security;
alter table stores          enable row level security;
alter table offers          enable row level security;
alter table price_points    enable row level security;
alter table review_queue    enable row level security;
alter table fetch_runs      enable row level security;
alter table api_quotas      enable row level security;
alter table owned_units     enable row level security;
alter table sale_records    enable row level security;
alter table wish_items      enable row level security;

-- マスタ・価格：ログインユーザーは読むだけ。書き込みは service_role（RLS を通らない）のみ
create policy read_products on products        for select to authenticated using (true);
create policy read_sources  on product_sources for select to authenticated using (true);
create policy read_images   on product_images  for select to authenticated using (true);
create policy read_stores   on stores          for select to authenticated using (true);
create policy read_offers   on offers          for select to authenticated using (true);
create policy read_prices   on price_points    for select to authenticated using (true);
create policy read_runs     on fetch_runs      for select to authenticated using (true);
-- review_queue / api_quotas は service_role のみ（ポリシーなし = 一般ユーザーは不可）

-- 個人データ：本人だけ
create policy own_units  on owned_units  for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy own_sales  on sale_records for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy own_wishes on wish_items   for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
-- 売却記録は削除させない（取り消しは cancelled_at）
revoke delete on sale_records from authenticated;
