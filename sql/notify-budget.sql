-- れつうら家計簿 (retsuura-budget) — 記録プッシュ通知のDB側セットアップ
-- Run in the Supabase SQL Editor for project dylfcivhonwjtfpdeosb
-- (same project as retsuura-checklist / notify-push).
--
-- 手順:
--   1. このファイルの STEP 1 を実行する（購読テーブル作成）
--   2. STEP 2 の SELECT を実行し、既存の notify-push 用 pg_cron ジョブの
--      command に含まれる x-cron-token の値を控える
--   3. STEP 3 の <CRON_TOKEN> をその値に置き換えてから実行する
--      （トリガー作成。Edge Function `notify-budget` のデプロイ後に実行すること）

-- ============ STEP 1: 購読テーブル ============
create table if not exists public.budget_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  endpoint text unique not null,
  p256dh text not null,
  auth text not null,
  label text,
  created_at timestamptz default now()
);

alter table public.budget_push_subscriptions enable row level security;

drop policy if exists "authenticated full access" on public.budget_push_subscriptions;
create policy "authenticated full access" on public.budget_push_subscriptions
  for all to authenticated using (true) with check (true);

grant select, insert, update, delete on public.budget_push_subscriptions to authenticated, service_role;

-- ============ STEP 2: 既存CRON_TOKENの確認（値の控え用） ============
-- select jobname, command from cron.job where jobname = 'notify-push-every-minute';

-- ============ STEP 3: INSERTトリガー（pg_net経由でEdge Functionを呼ぶ） ============
create extension if not exists pg_net;

create or replace function public.notify_budget_on_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform net.http_post(
    url := 'https://dylfcivhonwjtfpdeosb.supabase.co/functions/v1/notify-budget',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-token', '<CRON_TOKEN>'
    ),
    body := jsonb_build_object(
      'type', 'INSERT',
      'table', 'transactions',
      'record', to_jsonb(NEW)
    )
  );
  return NEW;
end;
$$;

drop trigger if exists transactions_notify_budget on public.transactions;
create trigger transactions_notify_budget
  after insert on public.transactions
  for each row execute function public.notify_budget_on_insert();
