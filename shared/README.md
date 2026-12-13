# 学习进度云同步

`hanzi/`、`english/` 两个网站练习后，把进度上传到腾讯云「云开发 CloudBase」；`parent/` 是家长查看页。

- `cloud-config.js`：填写云开发**环境 ID**（`env`）和地域（`region`）。`env` 为空时完全不同步，网站照常只在本机保存。
- `cloud.js`：上传/读取逻辑。匿名登录，每台设备一个文档（`<设备ID>-hanzi-kid1`、`<设备ID>-english`），家长页把同一个人在多台设备上的记录合并显示。
- `cloudbase.min.js`：腾讯云 `@cloudbase/js-sdk` 3.11.1（app + auth + database）打包成的浏览器版本，Apache-2.0（见 `CLOUDBASE-LICENSE`）。随网站一起发布，不访问外部 CDN。

腾讯云控制台需要：开启匿名登录；WEB 安全域名添加 `jeff0052.github.io`；数据库建集合 `progress`，权限规则 `{"read": true, "write": "auth != null"}`。
