/* Cloudflare Worker · 反向代理 + 浏览器身份清洗
 *
 * 解决的问题：微信 WebView 打开内嵌页时，目标站仍能通过三个渠道检测到微信：
 *   1) HTTP 请求头 User-Agent 里带 MicroMessenger（服务端读取）
 *   2) 目标页自己读 navigator.userAgent（页内 JS 读取）
 *   3) 微信注入的 WeixinJSBridge / __wxjs_environment 等对象
 *
 * 本代理的对应处理：
 *   1) 由代理用 Chrome UA 向目标站发起请求，目标站服务端只会看到 Chrome
 *   2) 在返回 HTML 的 <head> 最前面注入清洗脚本，覆盖目标页自己的 navigator
 *   3) 同一脚本把微信注入对象置空
 *   另外剥离 X-Frame-Options / CSP 与 meta CSP，保证可内嵌且注入脚本可执行。
 *
 * 安全：带域名白名单，默认只允许 ad.muawink.cc，避免变成开放代理。
 *       可在 Worker 设置里用环境变量 ALLOW_HOSTS 覆盖（逗号分隔，支持子域）。
 *
 * 部署：Cloudflare Dashboard → Workers & Pages → Create Worker → 粘贴本文件 → Deploy
 * 接口：GET /?url=https%3A%2F%2F...   （路径不限，读 query 里的 url）
 * 健康检查：GET /health
 */
'use strict';

const VERSION = '131.0.0.0';
const FULL = '131.0.6778.85';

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

/* 生成注入到目标页 <head> 最前面的清洗脚本（在目标页自身的 JS 之前执行） */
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
  // 目标站若用 meta 标签下发 CSP，会拦住注入的内联脚本，先移除
  html = html.replace(/<meta[^>]*http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi, '');

  let injected = false;
  html = html.replace(/<head([^>]*)>/i, function (m, attrs) {
    injected = true;
    return '<head' + attrs + '>' + script;
  });
  if (!injected) html = script + html;

  // 把 HTML 里的资源/链接也改成走代理，避免子资源直连目标站泄露真实 UA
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

export { pickUA, cleanScript, rewriteHtml, toProxyUrl };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/health') {
      return new Response('ok', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }

    const raw = url.searchParams.get('url');
    if (!raw) return new Response('missing url', { status: 400 });

    let target;
    try { target = new URL(raw); } catch (e) { return new Response('bad url', { status: 400 }); }
    if (!/^https?:$/.test(target.protocol)) return new Response('bad protocol', { status: 400 });

    const allow = String(env.ALLOW_HOSTS || 'ad.muawink.cc')
      .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    const host = target.hostname.toLowerCase();
    if (!allow.some(a => host === a || host.endsWith('.' + a))) {
      return new Response('host not allowed: ' + host, { status: 403 });
    }

    const p = pickUA(request.headers.get('user-agent') || '');

    const reqHeaders = new Headers();
    reqHeaders.set('User-Agent', p.ua);
    reqHeaders.set('Accept', request.headers.get('accept') ||
      'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8');
    reqHeaders.set('Accept-Language', request.headers.get('accept-language') || 'zh-CN,zh;q=0.9,en;q=0.8');
    reqHeaders.set('Accept-Encoding', 'identity');
    reqHeaders.set('Referer', target.origin + '/');
    const cookie = request.headers.get('cookie');
    if (cookie) reqHeaders.set('Cookie', cookie);

    let upstream;
    try {
      upstream = await fetch(target.href, { headers: reqHeaders, redirect: 'manual' });
    } catch (e) {
      return new Response('upstream error: ' + e.message, { status: 502 });
    }

    const skip = new Set([
      'x-frame-options', 'content-security-policy', 'content-security-policy-report-only',
      'content-length', 'content-encoding', 'transfer-encoding', 'connection',
      'location', 'strict-transport-security'
    ]);
    const headers = new Headers();
    upstream.headers.forEach((v, k) => { if (!skip.has(k.toLowerCase())) headers.set(k, v); });
    headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    headers.set('Access-Control-Allow-Origin', '*');

    const self = url.origin + url.pathname;

    if (upstream.status >= 300 && upstream.status < 400) {
      const loc = upstream.headers.get('location');
      if (loc) {
        let abs = loc;
        try { abs = new URL(loc, target.href).href; } catch (e) { /* 保持原值 */ }
        headers.set('Location', toProxyUrl(self, abs));
      }
      return new Response(null, { status: upstream.status, headers });
    }

    const ct = (upstream.headers.get('content-type') || '').toLowerCase();
    if (ct.indexOf('text/html') >= 0) {
      const script = '<script>' + cleanScript(p) + '<\/script>';
      const html = rewriteHtml(await upstream.text(), script, self, target.href);
      headers.set('Content-Type', 'text/html; charset=utf-8');
      return new Response(html, { status: upstream.status, headers });
    }

    return new Response(upstream.body, { status: upstream.status, headers });
  }
};
