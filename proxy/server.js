/* Node.js 零依赖反向代理 · 浏览器身份清洗
 *
 * 适用：国内云主机 / 轻量服务器 / 云函数 / 本地验证（Cloudflare Workers 国内不稳时用它）。
 * 运行：node proxy/server.js            （默认 8080 端口）
 *       PORT=9000 ALLOW_HOSTS=ad.muawink.cc node proxy/server.js
 *
 * 解决的问题与原理与 worker.js 相同：
 *   1) 代理用 Chrome UA 请求目标站 → 目标站服务端看不到微信
 *   2) 在返回 HTML 的 <head> 最前面注入清洗脚本 → 目标页 JS 看不到微信
 *   3) 清洗脚本同时置空 WeixinJSBridge / __wxjs_environment 等注入对象
 *   4) 剥离 X-Frame-Options / CSP / meta CSP，保证可内嵌且注入脚本可执行
 *
 * 接口：GET /?url=https%3A%2F%2F...    健康检查：GET /health
 * 安全：域名白名单，默认只允许 ad.muawink.cc，避免变成开放代理。
 */
'use strict';

const http = require('http');
const https = require('https');
const { URL } = require('url');

const VERSION = '131.0.0.0';
const FULL = '131.0.6778.85';
const PORT = Number(process.env.PORT || 8080);
const ALLOW = String(process.env.ALLOW_HOSTS || 'ad.muawink.cc')
  .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

function pickUA(real) {
  const u = (real || '').toLowerCase();
  if (/android/.test(u)) return {
    ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/' + VERSION + ' Mobile Safari/537.36',
    platform: 'Linux armv8l', uad: 'Android', mobile: true
  };
  if (/iphone|ipad|ipod/.test(u)) return {
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/' + VERSION + ' Mobile/15E148 Safari/604.1',
    platform: 'iPhone', uad: 'iOS', mobile: true
  };
  if (/macintosh|mac os x/.test(u)) return {
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/' + VERSION + ' Safari/537.36',
    platform: 'MacIntel', uad: 'macOS', mobile: false
  };
  return {
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/' + VERSION + ' Safari/537.36',
    platform: 'Win32', uad: 'Windows', mobile: false
  };
}

function cleanScript(p) {
  return "(function(){'use strict';" +
    "var UA=" + JSON.stringify(p.ua) + ",PLATFORM=" + JSON.stringify(p.platform) + "," +
    "UAD=" + JSON.stringify(p.uad) + ",MOBILE=" + (p.mobile ? 'true' : 'false') + ";" +
    "function d(o,k,v){try{Object.defineProperty(o,k,{get:function(){return v;},configurable:true,enumerable:true});}catch(e){}}" +
    "var P=window.Navigator?window.Navigator.prototype:null;" +
    "var m={userAgent:UA,appVersion:UA.replace(/^Mozilla\\//,''),platform:PLATFORM," +
    "vendor:'Google Inc.',appName:'Netscape',product:'Gecko',vendorSub:'',productSub:'20030107'};" +
    "Object.keys(m).forEach(function(k){if(P)d(P,k,m[k]);d(navigator,k,m[k]);});" +
    "var u={brands:[{brand:'Google Chrome',version:'131'},{brand:'Chromium',version:'131'}," +
    "{brand:'Not_A Brand',version:'24'}],mobile:MOBILE,platform:UAD," +
    "getHighEntropyValues:function(){return Promise.resolve({architecture:'arm',bitness:'64',model:''," +
    "platform:UAD,platformVersion:'14.0.0',fullVersionList:[{brand:'Google Chrome',version:'" + FULL + "'}]," +
    "uaFullVersion:'" + FULL + "'});}," +
    "toJSON:function(){return{brands:this.brands,mobile:this.mobile,platform:this.platform};}};" +
    "if(P)d(P,'userAgentData',u);d(navigator,'userAgentData',u);" +
    "try{if(!window.chrome)Object.defineProperty(window,'chrome',{value:{runtime:{}," +
    "loadTimes:function(){},csi:function(){}},configurable:true});}catch(e){}" +
    "['WeixinJSBridge','WeixinJSBridgeReady','__wxjs_environment','__wxjs_is_wkwebview','wx']." +
    "forEach(function(k){try{Object.defineProperty(window,k,{value:undefined,configurable:true," +
    "writable:true});}catch(e){}try{delete window[k];}catch(e){}});" +
    "try{window.__CHROME_UA__=UA;}catch(e){}" +
    "})();";
}

function toProxyUrl(base, absolute) {
  return base + (base.indexOf('?') >= 0 ? '&' : '?') + 'url=' + encodeURIComponent(absolute);
}

function rewriteHtml(html, script, base, target) {
  html = html.replace(/<meta[^>]*http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi, '');
  let injected = false;
  html = html.replace(/<head([^>]*)>/i, function (m, attrs) {
    injected = true;
    return '<head' + attrs + '>' + script;
  });
  if (!injected) html = script + html;

  html = html.replace(/\b(src|href|action|poster|data-src)\s*=\s*(["'])(.*?)\2/gi,
    function (m, attr, quote, value) {
      const v = value.trim();
      if (!v || /^(javascript:|data:|mailto:|tel:|sms:|about:|#)/i.test(v)) return m;
      try {
        const abs = new URL(v, target).href;
        if (!/^https?:$/.test(new URL(abs).protocol)) return m;
        return attr + '=' + quote + toProxyUrl(base, abs) + quote;
      } catch (e) { return m; }
    });
  return html;
}

const SKIP = new Set([
  'x-frame-options', 'content-security-policy', 'content-security-policy-report-only',
  'content-length', 'content-encoding', 'transfer-encoding', 'connection',
  'location', 'strict-transport-security'
]);

const server = http.createServer(function (req, res) {
  let url;
  try {
    url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  } catch (e) {
    res.writeHead(400); return res.end('bad request');
  }

  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('ok');
  }

  const raw = url.searchParams.get('url');
  if (!raw) { res.writeHead(400); return res.end('missing url'); }

  let target;
  try { target = new URL(raw); } catch (e) { res.writeHead(400); return res.end('bad url'); }
  if (!/^https?:$/.test(target.protocol)) { res.writeHead(400); return res.end('bad protocol'); }

  const host = target.hostname.toLowerCase();
  if (!ALLOW.some(a => host === a || host.endsWith('.' + a))) {
    res.writeHead(403); return res.end('host not allowed: ' + host);
  }

  const p = pickUA(req.headers['user-agent'] || '');
  const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const self = proto + '://' + (req.headers.host || 'localhost') + url.pathname;

  const mod = target.protocol === 'https:' ? https : http;
  const upstream = mod.request({
    hostname: target.hostname,
    port: target.port || (target.protocol === 'https:' ? 443 : 80),
    path: target.pathname + target.search,
    method: 'GET',
    headers: {
      'Host': target.host,
      'User-Agent': p.ua,
      'Accept': req.headers.accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': req.headers['accept-language'] || 'zh-CN,zh;q=0.9,en;q=0.8',
      'Accept-Encoding': 'identity',
      'Referer': target.origin + '/',
      'Cookie': req.headers.cookie || ''
    }
  }, function (up) {
    const chunks = [];
    up.on('data', c => chunks.push(c));
    up.on('end', function () {
      const buf = Buffer.concat(chunks);
      const headers = {};

      Object.keys(up.headers).forEach(function (k) {
        const lk = k.toLowerCase();
        if (SKIP.has(lk)) return;
        if (lk === 'set-cookie') {
          headers['set-cookie'] = up.headers[k].map(c => c
            .replace(/;\s*domain=[^;]+/gi, '')
            .replace(/;\s*secure/gi, '')
            .replace(/;\s*samesite=none/gi, '; SameSite=Lax'));
          return;
        }
        headers[k] = up.headers[k];
      });
      headers['cache-control'] = 'no-store, no-cache, must-revalidate';
      headers['access-control-allow-origin'] = '*';

      if (up.statusCode >= 300 && up.statusCode < 400 && up.headers.location) {
        let abs = up.headers.location;
        try { abs = new URL(up.headers.location, target.href).href; } catch (e) { /* 保持原值 */ }
        headers.location = toProxyUrl(self, abs);
        res.writeHead(up.statusCode, headers);
        return res.end();
      }

      const ct = String(up.headers['content-type'] || '').toLowerCase();
      if (ct.indexOf('text/html') >= 0) {
        const script = '<script>' + cleanScript(p) + '<\/script>';
        const out = rewriteHtml(buf.toString('utf8'), script, self, target.href);
        headers['content-type'] = 'text/html; charset=utf-8';
        res.writeHead(up.statusCode, headers);
        return res.end(Buffer.from(out, 'utf8'));
      }

      res.writeHead(up.statusCode, headers);
      res.end(buf);
    });
  });

  upstream.on('error', function (err) {
    res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('upstream error: ' + err.message);
  });
  upstream.setTimeout(20000, function () { upstream.destroy(new Error('upstream timeout')); });
  upstream.end();
});

if (require.main === module) {
  server.listen(PORT, function () {
    console.log('proxy listening on http://localhost:' + PORT);
    console.log('allow hosts:', ALLOW.join(', '));
    console.log('health: http://localhost:' + PORT + '/health');
  });
}

module.exports = { server, pickUA, cleanScript, rewriteHtml, toProxyUrl };
