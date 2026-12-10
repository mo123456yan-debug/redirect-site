/* 前台跳转逻辑：读取 config.json -> 校验目标 -> 倒计时 -> 跳转 */
(function () {
  'use strict';

  // 当 config.json 读取失败时的兜底配置（例如本地以 file:// 直接打开）
  var DEFAULT_CONFIG = {
    target: 'https://github.com',
    enabled: true,
    delay: 3,
    title: '正在为你跳转',
    description: '页面即将带你前往目标站点，请稍候。',
    updatedAt: ''
  };

  var RING_LENGTH = 2 * Math.PI * 52;
  var $ = function (id) { return document.getElementById(id); };
  var els = {
    badge: $('statusBadge'),
    countdown: $('countdown'),
    ring: $('ring'),
    countNum: $('countNum'),
    title: $('jumpTitle'),
    desc: $('jumpDesc'),
    chip: $('targetChip'),
    host: $('targetHost'),
    notice: $('notice'),
    goNow: $('goNow'),
    cancel: $('cancelBtn'),
    hint: $('hint')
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

  function setBadge(text, type) {
    els.badge.textContent = text;
    els.badge.className = 'badge badge-' + (type || 'loading');
  }

  function showNotice(text, type) {
    els.notice.hidden = false;
    els.notice.className = 'notice notice-' + (type || 'info');
    els.notice.textContent = text;
  }

  function hideCountdown() {
    els.countdown.classList.add('is-hidden');
  }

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

  function render(cfg) {
    document.title = (cfg.title || '正在跳转') + '…';
    els.title.textContent = cfg.title || '正在为你跳转';
    els.desc.textContent = cfg.description || '页面即将带你前往目标站点。';
    if (targetUrl) {
      els.host.textContent = new URL(targetUrl).hostname;
      els.chip.href = targetUrl;
    } else {
      els.host.textContent = '尚未设置目标网址';
      els.chip.removeAttribute('href');
    }
  }

  async function loadConfig() {
    try {
      var res = await fetch('config.json?_=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var data = await res.json();
      return Object.assign({}, DEFAULT_CONFIG, data);
    } catch (err) {
      showNotice('未能读取 config.json，已使用内置默认配置。若是在本地双击打开本文件，请改用本地服务器预览（见 README）。', 'warn');
      return DEFAULT_CONFIG;
    }
  }

  async function main() {
    var cfg = await loadConfig();
    targetUrl = safeUrl(cfg.target);

    if (cfg.enabled === false) {
      render(Object.assign({}, cfg, { title: '跳转已暂停' }));
      hideCountdown();
      setBadge('已暂停', 'muted');
      els.goNow.disabled = true;
      els.cancel.disabled = true;
      els.hint.textContent = '管理员暂时关闭了自动跳转，请稍后再试。';
      showNotice('当前跳转已暂停（config.json 中 enabled 为 false），可在管理后台重新开启。', 'warn');
      return;
    }

    if (!targetUrl) {
      hideCountdown();
      setBadge('未配置', 'error');
      els.goNow.disabled = true;
      els.cancel.disabled = true;
      els.host.textContent = '尚未设置目标网址';
      els.title.textContent = '还没有设置跳转目标';
      els.desc.textContent = '请打开管理后台，或直接编辑仓库中的 config.json。';
      els.hint.innerHTML = '<a href="admin.html">前往管理后台设置 →</a>';
      showNotice('config.json 中的 target 为空或不是合法的 http/https 网址。', 'error');
      return;
    }

    render(cfg);

    // 调试开关：?nojump=1 或 #nojump 时不自动跳转，方便检查页面
    var skip = /(?:^|[?&])nojump=1(?:&|$)/.test(location.search) || location.hash === '#nojump';
    if (skip) {
      cancel(false);
      showNotice('调试模式：已暂停自动跳转（地址中带 nojump=1）。', 'info');
      return;
    }

    var delay = Number(cfg.delay);
    if (!isFinite(delay) || delay < 0) delay = 3;
    delay = Math.min(30, Math.floor(delay));

    if (delay === 0) {
      go();
      return;
    }
    startCountdown(delay);
  }

  els.goNow.addEventListener('click', go);
  els.cancel.addEventListener('click', function () { cancel(true); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && timer) cancel(true);
  });

  main();
})();
