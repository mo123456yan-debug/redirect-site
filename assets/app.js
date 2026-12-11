/* 前台逻辑：读取 config.json -> 按 mode 选择「页面内嵌」或「整页跳转」 */
(function () {
  'use strict';

  // config.json 读取失败时的兜底配置（例如本地以 file:// 直接打开）
  var DEFAULT_CONFIG = {
    target: 'https://example.com',
    mode: 'embed',
    enabled: true,
    delay: 3,
    title: '网页内嵌预览',
    description: '下方正在显示由管理后台指定的网页。',
    updatedAt: ''
  };

  var RING_LENGTH = 2 * Math.PI * 52;
  var $ = function (id) { return document.getElementById(id); };
  var els = {
    embedView: $('embedView'),
    jumpStage: $('jumpStage'),
    barTitle: $('barTitle'), barHost: $('barHost'),
    btnReload: $('btnReload'), btnNewTab: $('btnNewTab'), btnToggleMode: $('btnToggleMode'),
    frame: $('siteFrame'), loading: $('frameLoading'),
    placeholder: $('framePlaceholder'), phTitle: $('phTitle'), phDesc: $('phDesc'),
    tip: $('frameTip'), btnCloseTip: $('btnCloseTip'),
    badge: $('statusBadge'),
    countdown: $('countdown'), ring: $('ring'), countNum: $('countNum'),
    title: $('jumpTitle'), desc: $('jumpDesc'),
    chip: $('targetChip'), host: $('targetHost'),
    notice: $('notice'), goNow: $('goNow'), cancel: $('cancelBtn'), hint: $('hint')
  };

  var targetUrl = '';
  var timer = null;
  var remaining = 0;
  var total = 0;

  // 只接受 http/https，避免 javascript: 等危险协议
  function safeUrl(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    try {
      var url = new URL(raw.trim());
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
    } catch (e) { /* 无效 URL */ }
    return null;
  }

  function param(name) {
    var m = new RegExp('(?:^|[?&])' + name + '=([^&]*)').exec(location.search);
    return m ? decodeURIComponent(m[1]) : null;
  }

  function setBadge(text, type) {
    els.badge.textContent = text;
    els.badge.className = 'badge badge-' + (type || 'loading');
  }

  function showNotice(text, type) {
    els.notice.hidden = false;
    els.notice.className = 'notice notice-' + (type || 'info');
    els.notice.textContent = text;
  }

  function showPlaceholder(title, descHtml) {
    els.frame.removeAttribute('src');
    els.loading.classList.add('is-hidden');
    els.tip.classList.add('is-hidden');
    els.placeholder.classList.remove('is-hidden');
    els.phTitle.textContent = title;
    els.phDesc.innerHTML = descHtml;
  }

  /* ---------- 模式一：页面内嵌 ---------- */

  function renderEmbed(cfg) {
    var host = new URL(targetUrl).hostname;
    document.title = (cfg.title || '网页内嵌预览') + ' · ' + host;
    els.barTitle.textContent = cfg.title || '网页内嵌预览';
    els.barHost.textContent = host;
    els.btnNewTab.href = targetUrl;

    els.loading.classList.remove('is-hidden');
    els.placeholder.classList.add('is-hidden');

    // iframe 的 load 在跨域/被拒绝时也可能触发，所以只用来收起 loading，
    // 是否真的显示成功由常驻提示条告知用户（浏览器不允许 JS 跨域判断）。
    els.frame.onload = function () {
      els.loading.classList.add('is-hidden');
      els.tip.classList.remove('is-hidden');
    };
    els.frame.src = targetUrl;

    // 兜底：若 load 迟迟不触发（被策略直接拦下），也要收起 loading 并给出提示
    setTimeout(function () {
      els.loading.classList.add('is-hidden');
      els.tip.classList.remove('is-hidden');
    }, 3500);
  }

  /* ---------- 模式二：整页跳转（保留原能力） ---------- */

  function hideCountdown() { els.countdown.classList.add('is-hidden'); }

  function go() {
    if (!targetUrl) return;
    clearInterval(timer);
    timer = null;
    setBadge('正在前往', 'ok');
    location.replace(targetUrl);
  }

  function cancel(byUser) {
    clearInterval(timer);
    timer = null;
    setBadge('已取消', 'muted');
    els.ring.style.strokeDashoffset = String(RING_LENGTH);
    els.countNum.textContent = '—';
    els.cancel.disabled = true;
    els.cancel.textContent = '已取消';
    els.hint.textContent = byUser
      ? '自动跳转已取消，可点击「立即前往」手动打开目标站点。'
      : '自动跳转已停止。';
  }

  function tick() {
    remaining -= 1;
    els.countNum.textContent = String(Math.max(0, remaining));
    els.ring.style.strokeDashoffset = String(RING_LENGTH * (1 - Math.max(0, remaining) / total));
    if (remaining <= 0) go();
  }

  function startCountdown(seconds) {
    total = seconds;
    remaining = seconds;
    els.countNum.textContent = String(seconds);
    els.ring.style.strokeDasharray = String(RING_LENGTH);
    els.ring.style.strokeDashoffset = '0';
    setBadge(seconds + ' 秒后跳转', 'loading');
    timer = setInterval(tick, 1000);
  }

  function renderJump(cfg) {
    document.title = (cfg.title || '正在跳转') + '…';
    els.title.textContent = cfg.title || '正在为你跳转';
    els.desc.textContent = cfg.description || '页面即将带你前往目标站点，请稍候。';
    els.host.textContent = new URL(targetUrl).hostname;
    els.chip.href = targetUrl;
  }

  function runJump(cfg) {
    renderJump(cfg);

    // 调试开关：?nojump=1 时不自动跳转，方便检查页面
    var skip = param('nojump') === '1' || location.hash === '#nojump';
    if (skip) {
      cancel(false);
      showNotice('调试模式：已暂停自动跳转（地址中带 nojump=1）。', 'info');
      return;
    }

    var delay = Number(cfg.delay);
    if (!isFinite(delay) || delay < 0) delay = 3;
    delay = Math.min(30, Math.floor(delay));

    if (delay === 0) { go(); return; }
    startCountdown(delay);
  }

  /* ---------- 配置载入与分发 ---------- */

  async function loadConfig() {
    try {
      var res = await fetch('config.json?_=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var data = await res.json();
      return Object.assign({}, DEFAULT_CONFIG, data);
    } catch (err) {
      // 内嵌模式下用占位区提示；跳转模式下用 notice 提示
      return DEFAULT_CONFIG;
    }
  }

  async function main() {
    var cfg = await loadConfig();
    targetUrl = safeUrl(cfg.target);

    // URL 参数可临时覆盖配置中的模式，方便测试和救急
    var forced = param('mode');
    var mode = (forced === 'embed' || forced === 'redirect')
      ? forced
      : (cfg.mode === 'redirect' ? 'redirect' : 'embed');

    if (cfg.enabled === false) {
      els.jumpStage.hidden = true;
      showPlaceholder('显示已暂停', '管理员暂时关闭了目标网页显示，可在管理后台重新开启（<code>enabled</code> 设为 true）。');
      return;
    }

    if (!targetUrl) {
      els.jumpStage.hidden = true;
      showPlaceholder('还没有设置目标网址', '请打开管理后台，或直接编辑仓库中的 <code>config.json</code>，填写完整的 http/https 地址。');
      return;
    }

    if (mode === 'redirect') {
      els.embedView.hidden = true;
      els.jumpStage.hidden = false;
      runJump(cfg);
      return;
    }

    els.jumpStage.hidden = true;
    renderEmbed(cfg);
  }

  els.btnReload.addEventListener('click', function () {
    if (!targetUrl) return;
    els.loading.classList.remove('is-hidden');
    els.frame.src = targetUrl + (targetUrl.indexOf('?') >= 0 ? '&' : '?') + '_r=' + Date.now();
  });
  els.btnToggleMode.addEventListener('click', function () {
    location.href = 'index.html?mode=redirect';
  });
  els.btnCloseTip.addEventListener('click', function () { els.tip.classList.add('is-hidden'); });
  els.goNow.addEventListener('click', go);
  els.cancel.addEventListener('click', function () { cancel(true); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && timer) cancel(true);
  });

  main();
})();
