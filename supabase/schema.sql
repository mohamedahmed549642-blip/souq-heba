-- ============================================================
-- Souq Heba — Supabase (PostgreSQL) schema
-- Replaces Firebase Firestore (4 collections) after migration.
--
-- Column names use quoted camelCase to map 1:1 with the existing
-- JS data model (products, orders, settings, categories) so the
-- Express API and React frontend keep working without field mapping.
--
-- Security model:
--   * RLS is ENABLED on all tables with NO public policies.
--     → the anon key cannot read/write anything.
--   * The Express server uses the service-role key (bypasses RLS).
--   * The frontend never touches these tables directly — it only
--     talks to the Express API and to Supabase Auth (anon key).
-- ============================================================

-- ---------- PRODUCTS ----------
create table if not exists public.products (
  id                  text primary key,
  sku                 text not null default '',
  name                text not null,
  "nameEn"            text not null default '',
  category            text not null default 'عام',
  price               numeric not null default 0,
  "salePrice"         numeric,
  "costPrice"         numeric,
  stock               integer not null default 0,
  "lowStockThreshold" integer not null default 5,
  rating              numeric not null default 5.0,
  "reviewsCount"      integer not null default 1,
  description         text not null default '',
  image               text not null default '',
  images              text[] not null default '{}',
  status              text not null default 'active',
  "shippingType"      text not null default 'paid',
  "createdAt"         timestamptz,
  "updatedAt"         timestamptz
);

create index if not exists products_created_at_idx on public.products ("createdAt" desc);
create index if not exists products_category_idx on public.products (category);

alter table public.products enable row level security;

-- ---------- ORDERS ----------
create table if not exists public.orders (
  id               text primary key,
  "trackingNumber" text not null default '',
  customer         jsonb not null default '{}',
  governorate      text not null default '',
  items            jsonb not null default '[]',
  subtotal         numeric not null default 0,
  discount         numeric not null default 0,
  "bundleDiscount" numeric not null default 0,
  shipping         numeric not null default 0,
  total            numeric not null default 0,
  "paymentMethod"  text not null default 'الدفع عند الاستلام',
  status           text not null default 'قيد الانتظار',
  notes            text not null default '',
  "createdAt"      timestamptz,
  "updatedAt"      timestamptz
);

create index if not exists orders_created_at_idx on public.orders ("createdAt" desc);
create index if not exists orders_tracking_idx on public.orders ("trackingNumber");

alter table public.orders enable row level security;

-- ---------- SETTINGS (singleton row, id = 1) ----------
create table if not exists public.settings (
  id                   integer primary key default 1 check (id = 1),
  "adminPhone"         text not null default '01000000000',
  "telegramBotToken"  text not null default '',
  "telegramChatId"    text not null default '',
  "notifyOnNewOrder"   boolean not null default true,
  "enableSoundAlerts"  boolean not null default true,
  "heroDiscountPercent" integer not null default 45,
  "offerPopupEnabled"  boolean not null default false,
  "offerPopupText"     text not null default 'خصومات قوية على مجموعة مختارة من المنتجات لفترة محدودة — اطلب الآن قبل نفاد الكمية!',
  "offerPopupImage"    text not null default '',
  "bundleOfferEnabled" boolean not null default false,
  "bundleProductIds"   text[] not null default '{}',
  "bundlePrice"        numeric not null default 0,
  "bundleQuantity"     integer not null default 3,
  "bundleShowInPopup"  boolean not null default false
);

alter table public.settings enable row level security;

-- ---------- CATEGORIES (singleton row, id = 1) ----------
create table if not exists public.categories (
  id    integer primary key default 1 check (id = 1),
  items text[] not null default '{}'
);

alter table public.categories enable row level security;

-- ---------- STORAGE BUCKETS ----------
-- Public buckets: anyone can VIEW images via the public URL (needed by the
-- storefront <img> tags), but only the service-role key can upload/delete
-- (uploads go through the Express /api/upload route).
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('popup-images', 'popup-images', true)
on conflict (id) do nothing;

-- Public read policy for the buckets (required for object access even on
-- "public" buckets when going through the storage API).
create policy "Public read product images"
on storage.objects for select
using (bucket_id = 'product-images');

create policy "Public read popup images"
on storage.objects for select
using (bucket_id = 'popup-images');

-- ---------- ROLE PRIVILEGES ----------
-- Required when the schema is applied via the Management API SQL endpoint
-- (it does not run as the `postgres` role, so Supabase's default grants are
-- missing). RLS still blocks anon/authenticated from reading any data —
-- these grants only let queries reach the tables at all.
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
