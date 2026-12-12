/*! first-party visit counter — privacy: no fingerprinting, respects DNT/GPC. See /privacy */
(function () {
  try {
    var w = window, d = document, n = navigator, ls = w.localStorage;
    // Respect Do Not Track / Global Privacy Control, the owner opt-out, and automation.
    if (n.doNotTrack === '1' || w.doNotTrack === '1' || n.globalPrivacyControl === true) return;
    if (ls.getItem('nt') === '1' || /(?:^|;\s*)nt=1(?:;|$)/.test(d.cookie)) return;
    if (n.webdriver) return;

    var uuid = function () {
      if (w.crypto && crypto.randomUUID) return crypto.randomUUID();
      return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, function (c) {
        return (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16);
      });
    };

    // Random first-party ids: visitor (persistent) and session (30 min of inactivity).
    var v = ls.getItem('vid');
    if (!v) { v = uuid(); ls.setItem('vid', v); }
    var s = null;
    try { s = JSON.parse(ls.getItem('sid')); } catch (e) {}
    if (!s || !s.i || Date.now() - s.l > 18e5) s = { i: uuid(), l: 0 };

    var send = function (o) {
      o.v = v; o.s = s.i; o.p = location.pathname;
      s.l = Date.now();
      try { ls.setItem('sid', JSON.stringify(s)); } catch (e) {}
      var b = JSON.stringify(o);
      try {
        if (n.sendBeacon && n.sendBeacon('/api/track', b)) return;
      } catch (e) {}
      if (w.fetch) fetch('/api/track', { method: 'POST', body: b, keepalive: true, credentials: 'same-origin' }).catch(function () {});
    };

    var q = new URLSearchParams(location.search).get('utm_source');
    send({ t: 'pageview', r: d.referrer || undefined, u: q || undefined });

    // Visible time + scroll depth.
    var vis = 0, sent = 0, sc = 0, engaged = 0;
    var since = d.visibilityState === 'visible' ? Date.now() : 0;
    var tick = function () { if (since) { var t = Date.now(); vis += t - since; since = t; } };
    var scroll = function () {
      var h = d.documentElement, max = h.scrollHeight - h.clientHeight;
      var p = max > 0 ? Math.round(((w.scrollY || h.scrollTop) / max) * 100) : 100;
      if (p > sc) sc = Math.min(100, p);
    };
    scroll();
    w.addEventListener('scroll', scroll, { passive: true });

    var timer = setInterval(function () {
      tick();
      if (!engaged && vis >= 3000) { engaged = 1; send({ t: 'engaged', ms: vis, sc: sc }); clearInterval(timer); }
    }, 1000);

    var flush = function () {
      tick();
      var delta = vis - sent;
      if (delta >= 1000) { sent = vis; send({ t: 'engagement', ms: delta, sc: sc }); }
    };
    d.addEventListener('visibilitychange', function () {
      if (d.visibilityState === 'hidden') { flush(); since = 0; } else { since = Date.now(); }
    });
    w.addEventListener('pagehide', flush);

    // CTA clicks: elements marked with data-track / data-track-target.
    d.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('[data-track]') : null;
      if (!a) return;
      var k = a.getAttribute('data-track'), tg = a.getAttribute('data-track-target');
      send({ t: 'click', k: tg ? k + ':' + tg : k });
    }, true);
  } catch (e) {
    /* tracking must never break the page */
  }
})();
