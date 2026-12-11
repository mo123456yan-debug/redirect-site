/* 前台逻辑（强制锁定内嵌版）
 *  - 只做一件事：读取 config.json，把目标网页装进 iframe。
 *  - 不提供整页跳转、不提供新窗口打开、不读取任何 mode 参数。
 *  - 浏览器识别分两层：
 *      · 父页面由 assets/chrome-ua.js 伪装为 Chrome（只影响本页 JS）；
 *      · 配了 proxyBase 时改走服务端反向代理，由代理改写 HTTP 请求头 UA，
 *        并注入脚本清洗目标页自己的 navigator 与微信注入对象。
 *    proxyBase 留空 = 直连目标网址，行为与纯静态版完全一致。
 */
(function () {
  'use strict';

  var DEFAULT_CONFIG = {
    target: 'https://example.com',
    proxyBase: '',
    enabled: true,
    title: '网页内嵌预览',
    description: '下方正在显示由管理后台指定的网页。',
    updatedAt: ''
  };

  var $ = function (id) { return document.getElementById(id); };
  var els = {
    badge: $('statusBadge'),
    barTitle: $('barTitle'), barHost: $('barHost'),
    btnReload: $('btnReload'),
    frame: $('siteFrame'), loading: $('frameLoading'),
    placeholder: $('framePlaceholder'), phTitle: $('phTitle'), phDesc: $('phDesc')
  };

  var targetUrl = '';
  var frameUrl = '';

  function safeUrl(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    try {
      var url = new URL(raw.trim());
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
    } catch (e) { /* 无效 URL */ }
    return null;
  }

  /* 生成 iframe 实际加载的地址。
   * 支持两种写法：
   *   https://proxy.example.com/                  → 追加 ?url=<编码后的目标>
   *   https://proxy.example.com/p?url={url}      → 替换 {url} 占位符
   * 非法或非 http(s) 的 proxyBase 一律忽略，退回直连，避免注入风险。
   */
  function buildFrameUrl(target, base) {
    if (typeof base !== 'string' || !base.trim()) return target;
    var b = base.trim();
    try {
      var probe = new URL(b.replace(/\{url\}/g, 'https://example.com'));
      if (probe.protocol !== 'http:' && probe.protocol !== 'https:') return target;
    } catch (e) { return target; }
    var enc = encodeURIComponent(target);
    if (b.indexOf('{url}') >= 0) return b.replace(/\{url\}/g, enc);
    return b + (b.indexOf('?') >= 0 ? '&' : '?') + 'url=' + enc;
  }

  function showPlaceholder(title, descHtml) {
    els.frame.removeAttribute('src');
    els.loading.classList.add('is-hidden');
    els.placeholder.classList.remove('is-hidden');
    els.phTitle.textContent = title;
    els.phDesc.innerHTML = descHtml;
  }

  function setBadge(text, type) {
    els.badge.textContent = text;
    els.badge.className = 'badge badge-' + (type || 'ok');
  }

  function render(cfg) {
    var host = new URL(targetUrl).hostname;
    document.title = (cfg.title || '网页内嵌预览') + ' · ' + host;
    els.barTitle.textContent = cfg.title || '网页内嵌预览';
    els.barHost.textContent = host;

    frameUrl = buildFrameUrl(targetUrl, cfg.proxyBase);
    var viaProxy = frameUrl !== targetUrl;

    els.loading.classList.remove('is-hidden');
    els.placeholder.classList.add('is-hidden');
    setBadge(viaProxy ? '已锁定内嵌 · 代理' : '已锁定内嵌', 'ok');

    // iframe 的 load 在跨域或被嵌入策略拒绝时也可能触发，
    // 浏览器不允许 JS 判断跨域 iframe 内部是否渲染成功，因此只用来收起加载态。
    els.frame.onload = function () { els.loading.classList.add('is-hidden'); };
    els.frame.src = frameUrl;

    setTimeout(function () { els.loading.classList.add('is-hidden'); }, 3500);
  }

  async function loadConfig() {
    try {
      var res = await fetch('config.json?_=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var data = await res.json();
      return Object.assign({}, DEFAULT_CONFIG, data);
    } catch (err) {
      return DEFAULT_CONFIG;
    }
  }

  async function main() {
    var cfg = await loadConfig();
    targetUrl = safeUrl(cfg.target);

    if (cfg.enabled === false) {
      showPlaceholder('显示已暂停', '管理员暂时关闭了目标网页显示，可在管理后台重新开启（<code>enabled</code> 设为 true）。');
      setBadge('已暂停', 'muted');
      return;
    }

    if (!targetUrl) {
      showPlaceholder('还没有设置目标网址', '请打开管理后台，或直接编辑仓库中的 <code>config.json</code>，填写完整的 http/https 地址。');
      setBadge('未配置', 'error');
      return;
    }

    render(cfg);
  }

  els.btnReload.addEventListener('click', function () {
    if (!frameUrl) return;
    els.loading.classList.remove('is-hidden');
    els.frame.src = frameUrl + (frameUrl.indexOf('?') >= 0 ? '&' : '?') + '_r=' + Date.now();
  });

  main();
})();
