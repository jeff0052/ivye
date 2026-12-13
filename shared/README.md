# 学习进度云同步

`hanzi/`、`english/`、`fitness/` 三个网站练习后，把进度上传到腾讯云「云开发 CloudBase」；`parent/` 是家长查看页。

- `cloud-config.js`：填写云开发**环境 ID**（`env`）和地域（`region`）。`env` 为空时完全不同步，网站照常只在本机保存。
- `cloud.js`：上传/读取逻辑。匿名登录，每台设备一个文档（`<设备ID>-hanzi-kid1`、`<设备ID>-english`），家长页把同一个人在多台设备上的记录合并显示。
- `cloudbase-storage.min.js`：同一 SDK 的云存储模块（`@cloudbase/js-sdk/storage`，用 esbuild 单独打包），PG 模式 bucket 上传 / 签名链接用。只在 `cloud.js` 标签带 `data-storage` 的页面加载，并且在 `init()` 之前注册。`CloudSync.upload(bucket, name, blob)` 存到 `<设备ID>/<name>`，`CloudSync.fileUrls(bucket, paths)` 返回 3 小时有效的播放链接。
- `cloudbase.min.js`：腾讯云 `@cloudbase/js-sdk` 3.11.1（app + auth + database）打包成的浏览器版本，Apache-2.0（见 `CLOUDBASE-LICENSE`）。随网站一起发布，不访问外部 CDN。

腾讯云控制台需要：开启匿名登录；WEB 安全域名添加 `jeff0052.github.io`；PostgreSQL 表 `progress` 及权限见 `sql/001_progress.sql`、`002_anon_write.sql`；爸妈运动视频的 bucket `fitness-videos` 及权限见 `sql/003_fitness_storage.sql`（都已在环境中执行）。
