/* 管理后台：编辑配置，并通过 GitHub REST API 直接提交到仓库 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var els = {
    form: $('configForm'),
    target: $('fTarget'), proxy: $('fProxy'), title: $('fTitle'),
    desc: $('fDesc'), enabled: $('fEnabled'),
    configBadge: $('configBadge'), connBadge: $('connBadge'),
    currentTarget: $('currentTarget'), currentMeta: $('currentMeta'),
    owner: $('gOwner'), repo: $('gRepo'), branch: $('gBranch'),
    path: $('gPath'), token: $('gToken'), remember: $('gRemember'),
    toggleToken: $('toggleToken'),
    btnPublish: $('btnPublish'), btnTest: $('btnTest'),
    btnGenerate: $('btnGenerate'), btnCopy: $('btnCopy'), btnDownload: $('btnDownload'),
    jsonPreview: $('jsonPreview'),
    log: $('log'), btnClearLog: $('btnClearLog'), toast: $('toast')
  };

  var STORE_KEY = 'redirect_admin_settings_v1';
  var toastTimer = null;

  /* ---------- 通用小工具 ---------- */

  function setBadge(el, text, type) {
    el.textContent = text;
    el.className = 'badge badge-' + (type || 'muted');
  }

  function toast(msg, type) {
    clearTimeout(toastTimer);
    els.toast.textContent = msg;
    els.toast.className = 'toast toast-' + (type || 'info');
    els.toast.hidden = false;
    toastTimer = setTimeout(function () { els.toast.hidden = true; }, 4200);
  }

  function log(msg, type) {
    var empty = els.log.querySelector('.log-empty');
    if (empty) empty.remove();
    var li = document.createElement('li');
    li.className = 'log-item log-' + (type || 'info');
    var time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    li.innerHTML = '<span class="log-time"></span><span class="log-msg"></span>';
    li.querySelector('.log-time').textContent = time;
    li.querySelector('.log-msg').textContent = msg;
    els.log.insertBefore(li, els.log.firstChild);
    while (els.log.children.length > 30) els.log.removeChild(els.log.lastChild);
  }

  function safeUrl(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    try {
      var u = new URL(raw.trim());
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
    } catch (e) { /* 无效 */ }
    return null;
  }

  function readForm() {
    // 强制锁定内嵌：配置中不再写入 mode / delay，
    // 前台也不再读取它们，避免出现任何「整页跳转」的开关或残留字段。
    return {
      target: els.target.value.trim(),
      proxyBase: els.proxy.value.trim(),
      enabled: els.enabled.checked,
      title: els.title.value.trim() || '网页内嵌预览',
      description: els.desc.value.trim() || '下方正在显示由管理后台指定的网页。',
      updatedAt: new Date().toISOString()
    };
  }

  function validate(cfg) {
    if (!safeUrl(cfg.target)) {
      throw new Error('目标网址不合法，请填写完整的 http/https 地址（例如 https://example.com）');
    }
    if (cfg.proxyBase) {
      try {
        var probe = new URL(cfg.proxyBase.replace(/\{url\}/g, 'https://example.com'));
        if (probe.protocol !== 'http:' && probe.protocol !== 'https:') throw new Error('bad protocol');
      } catch (e) {
        throw new Error('反向代理地址不合法：请填完整的 http/https 地址，或留空表示不启用代理');
      }
    }
  }

  function fillForm(cfg) {
    els.target.value = cfg.target || '';
    els.proxy.value = cfg.proxyBase || '';
    els.title.value = cfg.title || '';
    els.desc.value = cfg.description || '';
    els.enabled.checked = cfg.enabled !== false;
  }

  function buildJson(cfg) { return JSON.stringify(cfg, null, 2) + '\n'; }

  function renderCurrent(cfg) {
    var url = safeUrl(cfg.target);
    els.currentTarget.textContent = url ? new URL(url).hostname : '未设置';
    els.currentTarget.href = url || '#';
    var t = cfg.updatedAt ? new Date(cfg.updatedAt) : null;
    var stamp = (t && !isNaN(t.getTime()))
      ? '更新于 ' + t.toLocaleString('zh-CN')
      : '暂无更新时间';
    els.currentMeta.textContent = stamp + (cfg.proxyBase ? ' · 走代理' : ' · 直连');
  }

  /* ---------- GitHub API ---------- */

  function ghSettings() {
    return {
      owner: els.owner.value.trim(),
      repo: els.repo.value.trim(),
      branch: els.branch.value.trim() || 'main',
      path: (els.path.value.trim() || 'config.json').replace(/^\/+/, ''),
      token: els.token.value.trim()
    };
  }

  function apiUrl(s) {
    var encodedPath = s.path.split('/').map(encodeURIComponent).join('/');
    return 'https://api.github.com/repos/' + encodeURIComponent(s.owner) + '/' +
      encodeURIComponent(s.repo) + '/contents/' + encodedPath;
  }

  function friendlyError(status, msg) {
    if (status === 401) return 'Token 无效或已过期（401）：请检查是否粘贴完整、是否已过期。';
    if (status === 403) return '权限不足或触发速率限制（403）：请确认 Token 有该仓库 Contents 读写权限。';
    if (status === 404) return '找不到仓库或文件（404）：检查用户名 / 仓库名 / 分支 / 路径；私有仓库还需 Token 具备访问权限。';
    if (status === 409) return '文件在别处被修改过（409）：请点「测试连接 / 重新读取」后再发布。';
    if (status === 422) return '提交参数有误（422）：' + msg;
    return 'GitHub API 返回 ' + status + '：' + msg;
  }

  async function ghFetch(url, options, s) {
    var headers = {
      'Accept': 'application/vnd.github+json',
      'Authorization': 'Bearer ' + s.token,
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (options && options.body) headers['Content-Type'] = 'application/json';
    var res = await fetch(url, Object.assign({}, options, { headers: headers }));
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(friendlyError(res.status, data.message || ''));
    return data;
  }

  function decodeBase64Utf8(b64) {
    var bin = atob(String(b64).replace(/\s/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  function encodeUtf8Base64(str) {
    var bytes = new TextEncoder().encode(str);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  async function fetchRemote(s) {
    var data = await ghFetch(apiUrl(s) + '?ref=' + encodeURIComponent(s.branch) + '&_=' + Date.now(), { method: 'GET' }, s);
    var text = decodeBase64Utf8(data.content || '');
    var cfg;
    try { cfg = JSON.parse(text); } catch (e) { throw new Error('仓库中的配置文件不是合法 JSON，请先手动检查该文件。'); }
    return { sha: data.sha, cfg: cfg };
  }

  function setBusy(busy, text) {
    els.btnPublish.disabled = busy;
    els.btnTest.disabled = busy;
    if (busy) {
      els.btnPublish.dataset.label = els.btnPublish.dataset.label || els.btnPublish.textContent;
      els.btnPublish.textContent = text || '处理中…';
    } else {
      els.btnPublish.textContent = els.btnPublish.dataset.label || '保存并发布';
    }
  }

  async function publish() {
    var s = ghSettings();
    if (!s.owner || !s.repo) { toast('请先填写 GitHub 用户名和仓库名', 'error'); return; }
    if (!s.token) { toast('请先填写 Personal Access Token', 'error'); return; }

    var cfg;
    try { cfg = readForm(); validate(cfg); } catch (e) { toast(e.message, 'error'); log(e.message, 'error'); return; }

    setBusy(true, '读取仓库配置…');
    try {
      var remote = await fetchRemote(s); // 先取最新 sha，避免覆盖他人改动
      setBusy(true, '提交更改…');
      var host = new URL(cfg.target).hostname;
      var body = {
        message: 'chore(portal): embed ' + host,
        content: encodeUtf8Base64(buildJson(cfg)),
        sha: remote.sha,
        branch: s.branch
      };
      await ghFetch(apiUrl(s), { method: 'PUT', body: JSON.stringify(body) }, s);
      setBadge(els.connBadge, '已连接', 'ok');
      setBadge(els.configBadge, '已发布', 'ok');
      renderCurrent(cfg);
      els.jsonPreview.value = buildJson(cfg);
      saveSettings();
      log('已发布：页面内嵌 ' + cfg.target, 'ok');
      toast('发布成功！GitHub Pages 约 1–2 分钟后生效。', 'ok');
    } catch (e) {
      log('发布失败：' + e.message, 'error');
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function testConnection() {
    var s = ghSettings();
    if (!s.owner || !s.repo || !s.token) {
      toast('请先填写用户名、仓库名和 Token', 'error');
      return;
    }
    setBusy(true, '测试中…');
    try {
      var remote = await fetchRemote(s);
      fillForm(remote.cfg);
      renderCurrent(remote.cfg);
      els.jsonPreview.value = buildJson(remote.cfg);
      setBadge(els.connBadge, '已连接', 'ok');
      setBadge(els.configBadge, '已同步', 'ok');
      saveSettings();
      log('连接成功，已同步仓库中的最新配置', 'ok');
      toast('连接成功，已读取仓库中的配置', 'ok');
    } catch (e) {
      setBadge(els.connBadge, '连接失败', 'error');
      log('连接失败：' + e.message, 'error');
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  /* ---------- 本地设置记忆 ---------- */

  function saveSettings() {
    if (!els.remember.checked) {
      localStorage.removeItem(STORE_KEY);
      return;
    }
    var s = ghSettings();
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        owner: s.owner, repo: s.repo, branch: s.branch, path: s.path, token: s.token
      }));
    } catch (e) { /* 隐私模式下可能不可用 */ }
  }

  function restoreSettings() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      var s = JSON.parse(raw);
      els.owner.value = s.owner || '';
      els.repo.value = s.repo || '';
      els.branch.value = s.branch || 'main';
      els.path.value = s.path || 'config.json';
      els.token.value = s.token || '';
      els.remember.checked = true;
      if (s.token) setBadge(els.connBadge, '待验证', 'muted');
    } catch (e) { /* 忽略损坏的数据 */ }
  }

  /* ---------- 手动模式 ---------- */

  function generate(showToast) {
    try {
      var cfg = readForm();
      validate(cfg);
      els.jsonPreview.value = buildJson(cfg);
      if (showToast) toast('配置内容已生成，可复制或下载', 'ok');
      return cfg;
    } catch (e) {
      toast(e.message, 'error');
      return null;
    }
  }

  async function copyJson() {
    if (!els.jsonPreview.value.trim()) generate(false);
    var text = els.jsonPreview.value;
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      toast('已复制到剪贴板', 'ok');
    } catch (e) {
      els.jsonPreview.select();
      var ok = document.execCommand && document.execCommand('copy');
      toast(ok ? '已复制到剪贴板' : '复制失败，请手动全选复制', ok ? 'ok' : 'error');
    }
  }

  function downloadJson() {
    var cfg = generate(false);
    if (!cfg) return;
    var blob = new Blob([buildJson(cfg)], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'config.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('config.json 已下载，上传到仓库替换原文件即可', 'ok');
  }

  /* ---------- 初始化 ---------- */

  async function loadLocal() {
    try {
      var res = await fetch('config.json?_=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var cfg = await res.json();
      fillForm(cfg);
      renderCurrent(cfg);
      setBadge(els.configBadge, '已读取线上配置', 'ok');
      log('已读取线上 config.json');
    } catch (e) {
      setBadge(els.configBadge, '读取失败', 'warn');
      log('读取 config.json 失败：' + e.message + '（可填写表单后直接发布）', 'warn');
      renderCurrent(readForm());
    }
    els.jsonPreview.value = buildJson(readForm());
  }

  // Tab 切换
  document.querySelectorAll('.tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      document.querySelectorAll('.tab').forEach(function (t) { t.classList.remove('is-active'); });
      document.querySelectorAll('.tab-panel').forEach(function (p) { p.classList.add('is-hidden'); });
      tab.classList.add('is-active');
      $('panel-' + tab.dataset.tab).classList.remove('is-hidden');
      if (tab.dataset.tab === 'manual') generate(false);
    });
  });

  els.toggleToken.addEventListener('click', function () {
    var isPwd = els.token.type === 'password';
    els.token.type = isPwd ? 'text' : 'password';
    els.toggleToken.textContent = isPwd ? '隐藏' : '显示';
  });

  function markDirty() { setBadge(els.configBadge, '有未发布的修改', 'warn'); }
  els.form.addEventListener('input', markDirty);
  els.form.addEventListener('change', markDirty);

  els.btnPublish.addEventListener('click', publish);
  els.btnTest.addEventListener('click', testConnection);
  els.btnGenerate.addEventListener('click', function () { generate(true); });
  els.btnCopy.addEventListener('click', copyJson);
  els.btnDownload.addEventListener('click', downloadJson);
  els.btnClearLog.addEventListener('click', function () {
    els.log.innerHTML = '<li class="log-empty">暂无操作</li>';
  });

  restoreSettings();
  loadLocal();
})();
