/* 浏览器识别伪装：把「本页 JS 上下文」中的浏览器标识统一为 Google Chrome。
 *
 * 作用范围（务必了解）：
 *  - 生效：本页所有脚本读取 navigator.userAgent / userAgentData / vendor / platform
 *          以及 window.chrome 时，得到的都是 Chrome 的值。
 *  - 不生效：浏览器实际发出的 HTTP User-Agent 请求头（含 iframe 加载目标页的请求），
 *            以及跨域 iframe 内部页面自己的 navigator —— 这些由浏览器内核决定，
 *            任何前端 JS 都无法改写。要真正改请求头，必须使用服务端反向代理。
 *
 * 本脚本必须在 <head> 中最早同步加载，才能在其他脚本之前完成伪装。
 */
(function () {
  'use strict';

  var VERSION = '131.0.0.0';
  var FULL = '131.0.6778.85';

  // 先读真实 UA 判断平台（此时尚未覆盖），再生成对应平台的 Chrome UA，
  // 避免把移动端访客伪装成桌面导致目标页布局错乱。
  var real = (navigator.userAgent || '') + ' ' + (navigator.platform || '');
  var kind = /Android/i.test(real) ? 'android'
    : /iPhone|iPad|iPod/i.test(real) ? 'ios'
      : /Mac/i.test(real) ? 'mac' : 'win';

  var UA = {
    win: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/' + VERSION + ' Safari/537.36',
    mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/' + VERSION + ' Safari/537.36',
    android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/' + VERSION + ' Mobile Safari/537.36',
    ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/' + VERSION + ' Mobile/15E148 Safari/604.1'
  }[kind];

  var PLATFORM = { win: 'Win32', mac: 'MacIntel', android: 'Linux armv8l', ios: 'iPhone' }[kind];
  var UAD_PLATFORM = { win: 'Windows', mac: 'macOS', android: 'Android', ios: 'iOS' }[kind];
  var APP_VERSION = UA.replace(/^Mozilla\//, '');

  function fake(obj, prop, value) {
    if (!obj) return;
    try {
      Object.defineProperty(obj, prop, {
        get: function () { return value; },
        configurable: true,
        enumerable: true
      });
    } catch (e) { /* 属性不可配置时跳过 */ }
  }

  var proto = window.Navigator ? window.Navigator.prototype : null;
  var values = {
    userAgent: UA,
    appVersion: APP_VERSION,
    platform: PLATFORM,
    vendor: 'Google Inc.',
    appName: 'Netscape',
    product: 'Gecko',
    productSub: '20030107',
    vendorSub: ''
  };

  Object.keys(values).forEach(function (k) {
    fake(proto, k, values[k]);      // 原型
    fake(navigator, k, values[k]);  // 实例（部分浏览器直接挂在实例上）
  });

  // Chrome 特有的 navigator.userAgentData
  var uaData = {
    brands: [
      { brand: 'Google Chrome', version: '131' },
      { brand: 'Chromium', version: '131' },
      { brand: 'Not_A Brand', version: '24' }
    ],
    mobile: kind === 'android' || kind === 'ios',
    platform: UAD_PLATFORM,
    getHighEntropyValues: function () {
      return Promise.resolve({
        architecture: kind === 'win' || kind === 'mac' ? 'x86' : 'arm',
        bitness: '64',
        model: '',
        platform: UAD_PLATFORM,
        platformVersion: kind === 'win' ? '15.0.0' : '14.0.0',
        fullVersionList: [{ brand: 'Google Chrome', version: FULL }],
        uaFullVersion: FULL
      });
    },
    toJSON: function () {
      return { brands: this.brands, mobile: this.mobile, platform: this.platform };
    }
  };
  fake(proto, 'userAgentData', uaData);
  fake(navigator, 'userAgentData', uaData);

  // window.chrome 运行时对象（很多站点以此判定 Chrome）
  if (!window.chrome) {
    try {
      Object.defineProperty(window, 'chrome', {
        value: { runtime: {}, loadTimes: function () {}, csi: function () {} },
        configurable: true
      });
    } catch (e) { /* 忽略 */ }
  }

  // 供调试：window.__CHROME_UA__ 可查看当前伪装值
  try { window.__CHROME_UA__ = UA; } catch (e) { /* 忽略 */ }
})();
