# 部署方法：家庭学习 / 健康小应用（国内可用 + 家长查看）

这份文档总结了「每日识字」「十分钟英语」「家长查看」三个网站的做法，新做的应用（比如给父母的运动应用）照着做即可。

## 1. 整体结构

```
仓库 jeff0052/ivye
├── hanzi/      每日识字（静态网页）
├── english/    十分钟英语（静态网页）
├── parent/     家长查看页（读全部进度）
├── shared/     公共代码
│   ├── cloud-config.js   环境 ID、地域、正式网址
│   ├── cloud.js          CloudSync：上传 / 读取进度、从旧网址搬家
│   ├── cloudbase.min.js  腾讯云 JS SDK（本地打包，不走外部 CDN）
│   └── sql/              数据库建表与权限 SQL（已执行）
└── DEPLOY.md   本文件
```

- **正式网址（国内）**：`https://wasteful-pheasant-d8dhwp4f036195-1559183155.tcloudbaseapp.com/<应用目录>/`
  —— 腾讯云 CloudBase 环境自带的「静态网站托管」，服务器在上海。
- **备份网址**：GitHub Pages `https://jeff0052.github.io/ivye/<应用目录>/`（推到 `main` 自动发布）。
  github.io 页面**不能同步**（免费套餐不允许把它加入安全域名），只用来提示「搬到新地址」。
- **云端**：CloudBase 环境 `wasteful-pheasant-d8dhwp4f036195`，地域 `ap-shanghai`，**免费体验版**，有效期到 2027-06-13，到期前一个月内在控制台手动续 6 个月（不会自动续费）。

## 2. 硬性规则（都是踩过的坑）

1. **国内可用**：页面里不能引用任何国外资源——不用 Google Fonts、不用 jsdelivr/unpkg 等 CDN。第三方库下载后放进仓库（如 `hanzi/vendor/`），字体用系统字体栈。上线前用测试把所有站外请求拦掉，确认 0 个外部请求。
2. **数据库是 PostgreSQL 模式**（不是旧的文档型数据库）：网页用 `app.rdb().from(表).upsert/select`，不要用 `app.database()/collection()`。`tcb db nosql` 命令在这个环境里不可用。
3. **匿名登录的设备是 `anon` 角色**（不是 `authenticated`）：GRANT 和 RLS 策略要写给 `anon, authenticated` 两个角色。
4. **权限模型**（`shared/sql/`）：表 `public.progress(id text pk, owner_id text default auth.uid(), app text, data jsonb, updated_at)`；所有人可读；每台设备只能 insert/update 自己的行（`owner_id = auth.uid()`）。已实测：别的设备改不了这一行。
5. **只能在托管网址上同步**：免费套餐不能新增安全域名（`tcb cors add` 返回「当前套餐无法执行此操作」）。托管网址本身已在安全域名里。`cloud.js` 只在该网址（或 localhost 测试）启用同步。
6. **记录按设备分行**：行 id = `<设备ID>-<应用>-<学习者>`；同一个人用多台设备时，家长页负责合并（`parent/index.html` 的 `learners()`）。
7. **打开就登记**：应用一打开就上传一次（哪怕还没练），家长页才能列出这个人并显示「今天还没练」。
8. **浏览器存储按网址隔离**：换网址会丢本机记录，所以旧网址要提供「搬家」按钮（`CloudSync.moveUrl(KEY)`，记录放在 URL 的 `#` 后面带过去，新网址 `cloud.js` 自动导入）。
9. **微信内置浏览器会清数据**：检测 `MicroMessenger`，提示用 Safari 打开并「添加到主屏幕」；页面带 `manifest.json` 和 `apple-touch-icon`。
10. **iPhone 朗读**：静音开关打开时网页朗读没声音；读音必须在点按的同一刻开始（`speechSynthesis`，不要先异步再播）。

## 3. 新增一个应用的步骤

1. **建目录** `fitness/`（举例），写 `index.html` + `app.js`（纯静态，数据先存 `localStorage`）。
2. **接同步**：在 `app.js` 之前引入
   ```html
   <script src="../shared/cloud-config.js"></script>
   <script src="../shared/cloud.js"></script>
   ```
   每次保存后调用 `CloudSync.push('<应用>-<人>', { app: '<应用>', name, ...进度, updated: Date.now() })`，启动后 1.5 秒也调用一次。`CloudSync.enabled` 为 false 时什么都不做。
3. **家长页**：家长页按科目分开，不混在一起：`parent/?app=hanzi`（华文）、`parent/?app=english`（英文）。新应用在 `parent/index.html` 的 `VIEWS` 里加一项（如 `fitness`），并在 `learners()` / `card()` 里加上这个 `app` 类型的合并与展示；入口页（不带 `?app=`）加一个对应按钮。
4. **本地测试**（Playwright）：
   - 用 `context.route('<托管网址>/**', …)` 把本地文件当成托管网址提供，这样能连真实云端而不用先上传；
   - 拦截所有站外请求，确认没有外部依赖；
   - 测完用 SQL 只删测试设备的行：`delete from public.progress where id like '<测试设备ID>-%'`（**不要删真实用户的行**）。
5. **上传到托管**：
   ```bash
   export NODE_USE_ENV_PROXY=1 NODE_NO_WARNINGS=1
   tcb hosting deploy ./fitness fitness
   tcb hosting deploy ./parent parent      # 家长页有改动时
   tcb hosting list                        # 核对文件
   ```
6. **线上验收**：不做路由，直接打开托管网址跑一遍，确认同步 `status: ok`、家长页出现新卡片；再删测试行。
7. **提交**：commit → push 开发分支 → 快进合并到 `main`（GitHub Pages 备份自动更新）。

## 4. 在 Claude Code 云端会话里操作腾讯云

- 会话环境用 **「ivye」**（已允许：`jeff0052.github.io`、`docs.cloudbase.net`、`tcb-api.cloud.tencent.com`、`tcb.tencentcloudapi.com`、环境的两个 API 网关、托管网址和托管存储桶）。
- 安装 CLI：`npm i -g @cloudbase/cli`
- **所有 `tcb` 命令前加 `NODE_USE_ENV_PROXY=1`**，否则部分请求绕过代理，报 `ENOTFOUND`。
- 登录：`NODE_USE_ENV_PROXY=1 tcb login`（放后台跑），把输出的授权链接和用户码发给用户，用户在浏览器里确认后即登录成功；然后 `tcb env use wasteful-pheasant-d8dhwp4f036195`。登录只在当前会话有效。
- 常用命令：
  - SQL：`tcb db execute --sql "…"`（默认管理员身份；`--role postgres` 在这个环境不可用）
  - 登录方式：`tcb env login get` / `tcb env login set --anonymous-login true`
  - 安全域名：`tcb cors list`
  - 托管：`tcb hosting deploy|list|delete`
- 文档：`https://docs.cloudbase.net/llms.txt` 是索引；单篇文档地址末尾加 `.md` 才能拿到正文（如 `…/api-reference/webv2/postgresql/upsert.md`）。`tcb docs search` 依赖被拦截的站点，不可用。
- 不要向用户要 SecretId / SecretKey；需要密钥时让用户在授权页操作。
