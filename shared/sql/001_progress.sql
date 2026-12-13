-- 学习进度表：每台设备、每个学习者一行（id 例如 d8x2k1abc-hanzi-kid1）
create table if not exists public.progress (
  id         text primary key,
  owner_id   text not null default auth.uid(),   -- 写入这一行的匿名设备身份，由数据库填写
  app        text not null,                       -- 'hanzi' | 'english'
  data       jsonb not null,                      -- 进度本身（历史、字卡/生词、文章…）
  updated_at timestamptz not null default now()
);
grant select on public.progress to anon, authenticated;
grant insert, update on public.progress to authenticated;
alter table public.progress enable row level security;
-- 家长查看页可以读全部；每台设备只能新建/更新自己的行
drop policy if exists progress_read_all on public.progress;
create policy progress_read_all on public.progress for select to anon, authenticated using (true);
drop policy if exists progress_insert_own on public.progress;
create policy progress_insert_own on public.progress for insert to authenticated with check (owner_id = auth.uid());
drop policy if exists progress_update_own on public.progress;
create policy progress_update_own on public.progress for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
