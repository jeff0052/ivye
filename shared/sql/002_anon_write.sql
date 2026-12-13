-- 匿名登录的设备以 anon 角色访问：允许它们写入，但仍然只能写自己的行（owner_id = auth.uid()）
grant insert, update on public.progress to anon;
drop policy if exists progress_insert_own on public.progress;
create policy progress_insert_own on public.progress for insert to anon, authenticated with check (auth.uid() is not null and owner_id = auth.uid());
drop policy if exists progress_update_own on public.progress;
create policy progress_update_own on public.progress for update to anon, authenticated using (auth.uid() is not null and owner_id = auth.uid()) with check (auth.uid() is not null and owner_id = auth.uid());
