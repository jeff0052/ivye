-- 爸妈运动视频：PG 模式云存储 bucket（私有，不能用公开网址直接访问）
-- 路径：<设备ID>/<dad|mom>/<日期>-<动作>-<时间>.mp4|webm|jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fitness-videos', 'fitness-videos', false, 30 * 1024 * 1024, array['video/mp4', 'video/webm', 'image/jpeg'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
-- 匿名登录的设备（anon 角色）可以上传，但对象归自己（owner_id = 本设备）
drop policy if exists fitness_videos_insert on storage.objects;
create policy fitness_videos_insert on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'fitness-videos' and auth.uid() is not null and owner_id = auth.uid());
-- 家长页要能生成签名链接播放：和 progress 表一样，打开本网站的设备都能读
drop policy if exists fitness_videos_select on storage.objects;
create policy fitness_videos_select on storage.objects for select to anon, authenticated
  using (bucket_id = 'fitness-videos');
-- 不开放改、删：只有管理员（控制台 / tcb 命令）能删
