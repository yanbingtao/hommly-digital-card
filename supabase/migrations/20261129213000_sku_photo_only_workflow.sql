-- Additive migration for simplified photo-only SKU batches.
alter table public.sku_image_batches
  add column if not exists workflow text not null default 'excel_legacy',
  add column if not exists theme text,
  add column if not exists name_sticker_text text,
  add column if not exists source_count integer;

alter table public.sku_image_batches
  drop constraint if exists sku_image_batches_workflow_check;

alter table public.sku_image_batches
  add constraint sku_image_batches_workflow_check
  check (workflow in ('excel_legacy', 'photo_only'));

alter table public.sku_image_jobs
  drop constraint if exists sku_image_jobs_variant_check;

alter table public.sku_image_jobs
  add constraint sku_image_jobs_variant_check
  check (variant in ('with-sticker', 'without-sticker', 'photo-only'));

