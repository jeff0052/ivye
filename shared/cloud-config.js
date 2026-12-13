// 腾讯云 云开发 CloudBase 设置。env 留空时不同步，网站照常只在本机保存。
// env:    云开发环境 ID（控制台「环境」列表里，形如 study-1a2b3c4d）
// region: 环境所在地域，控制台环境详情里能看到；默认上海 ap-shanghai，广州为 ap-guangzhou
window.CLOUD_CONFIG = {
  env: 'wasteful-pheasant-d8dhwp4f036195',
  region: 'ap-shanghai',
  collection: 'progress',
  // 网站的正式地址（云开发自带的静态网站托管，已在安全域名里）。只有在这个地址打开时才会同步。
  home: 'https://wasteful-pheasant-d8dhwp4f036195-1559183155.tcloudbaseapp.com'
};
