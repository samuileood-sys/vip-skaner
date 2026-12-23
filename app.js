/* ВИП Скенер 1.3.3: приложението на телефона за производството на ВИП Огледала.
   В този код няма ключове, адреси на сървъри и данни. Адресът и личният код идват от личния линк (след #).
   Всичко от сървъра се показва като текст (textContent), никога като HTML. */
(function () {
  'use strict';
  var VERSION = '1.3.3';   // 1.1.0 (13.12): всяко сканиране отива в „Дневник“; 1.2.0: картата веднага от телефона, търсене без месец; 1.2.1: „Назад“ на телефона; 1.2.2: снимката 1:1 с екрана; 1.3.0: чертежът в картата; 1.3.1: „Смени на …“ в цвета на статуса; 1.3.2: снимка и при „Опаковано“; 1.3.3: големият долен бутон отваря камерата, докато няма снимка
  var LS = 'vipska.';
  var MONTHS = ['ЯНУАРИ', 'ФЕВРУАРИ', 'МАРТ', 'АПРИЛ', 'МАЙ', 'ЮНИ', 'ЮЛИ', 'АВГУСТ', 'СЕПТЕМВРИ', 'ОКТОМВРИ', 'НОЕМВРИ', 'ДЕКЕМВРИ'];
  var TEST_CODE = '0000000000';
  var COUNT_MS = 15000;
  var GUARD_MIN = 30;
  var $ = function (id) { return document.getElementById(id); };
  var S = { server: '', key: '', name: '', mode: '', list: null, queue: [], qres: [], card: null, target: '', skip: false,
            photo: '', online: navigator.onLine, busy: false, deferredInstall: null, jq: [] };

  // ---------------------------------------------------------------- памет на телефона
  function lsGet(k, def) { try { var v = localStorage.getItem(LS + k); return v === null ? def : JSON.parse(v); } catch (e) { return def; } }
  function lsSet(k, v) { try { localStorage.setItem(LS + k, JSON.stringify(v)); return true; } catch (e) { return false; } }   // false = пълна памет
  function load() {
    S.server = lsGet('server', ''); S.key = lsGet('key', ''); S.name = lsGet('name', ''); S.mode = lsGet('mode', '');
    S.list = lsGet('list', null); S.queue = lsGet('queue', []); S.qres = lsGet('qres', []); S.jq = lsGet('jq', []);
  }
  function wipe(all) {
    ['list', 'queue', 'qres'].concat(all ? ['server', 'key', 'name', 'mode'] : []).forEach(function (k) { localStorage.removeItem(LS + k); });
    S.list = null; S.queue = []; S.qres = [];
    lastRefresh = 0;   // списъкът да се зареди веднага (иначе до 60 сек празен след ново активиране)
    if (all) { S.server = ''; S.key = ''; S.name = ''; S.mode = ''; S.jq = []; localStorage.removeItem(LS + 'jq'); }
  }

  // ---------------------------------------------------------------- помощни
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function newSid() {
    var a = new Uint8Array(6); crypto.getRandomValues(a);
    return Date.now().toString(36) + Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  // ---------------------------------------------------------------- „Дневник“: всяко сканиране, във фон
  /** Записва сканирането в телефона веднага и го праща във фон (без чакане; без интернет: после). */
  function jlog(req, st, note) {
    if (req.code === TEST_CODE || req.logged) return;
    var ym = req._p ? ymOf(req._p.sheet) : req.ym, num = req._p ? req._p.num : req.num;
    if (!ym || !num) return;
    req.logged = true;
    S.jq.push({ id: newSid(), t: req.t0 || Date.now(), k: req.code ? 'scan' : 'find', ym: ym, num: String(num), st: st || '', note: note || '' });
    if (S.jq.length > 500) S.jq = S.jq.slice(-500);
    lsSet('jq', S.jq);
    setTimeout(flushLog, 800);
  }
  var jBusy = false;
  function flushLog() {
    if (jBusy || !S.jq.length || !S.key) return;
    jBusy = true;
    var batch = S.jq.slice(0, 50), more = false;
    api('log', { ev: batch, now: Date.now() }, 30000).then(function (j) {
      if (!j || !j.ok) return;
      var sent = {};
      batch.forEach(function (e) { sent[e.id] = 1; });
      S.jq = S.jq.filter(function (e) { return !sent[e.id]; });
      lsSet('jq', S.jq);
      more = S.jq.length > 0;
    }).catch(function () {}).then(function () { jBusy = false; if (more) setTimeout(flushLog, 1500); });
  }
  function serverUrl(id) {
    if (/^AKfycb[A-Za-z0-9_-]{20,140}$/.test(id || '')) return 'https://script.google.com/macros/s/' + id + '/exec';
    if (id === 'local' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return 'http://' + location.hostname + ':8787/exec';
    return '';
  }
  function ymOf(sheet) {
    var up = String(sheet || ''), y = up.match(/20\d{2}/), mi = -1;
    MONTHS.forEach(function (w, i) { if (mi < 0 && up.indexOf(w) > -1) mi = i; });
    return y && mi > -1 ? y[0] + '-' + ('0' + (mi + 1)).slice(-2) : '';
  }
  function sheetOf(ym) { var m = String(ym).split('-'); return 'ПОРЪЧКИ ' + MONTHS[Number(m[1]) - 1] + '-' + m[0]; }
  function monShort(sheet) { var ym = ymOf(sheet); return ym ? MONTHS[Number(ym.slice(5)) - 1].slice(0, 3) : ''; }
  function monLabel(sheet) { return String(sheet || '').replace(/^ПОРЪЧКИ\s*/, '').replace('-', ' '); }
  /** „160 1“, „160,1“ (цифрова клавиатура), „№ 160/1“, „160–1“ → „160-1“; иначе ''. Същото като skaNum_ на сървъра. */
  function normNum(s) {
    var t = String(s || '').replace(/№/g, ' ').trim().replace(/\s*[\/_.,\-\u2010-\u2015\s]\s*/g, '-');
    var m = t.match(/^0*(\d{1,4})(?:-0*(\d{1,2}))?$/);
    if (!m || !Number(m[1]) || (m[2] !== undefined && !Number(m[2]))) return '';
    return String(Number(m[1])) + (m[2] !== undefined ? '-' + Number(m[2]) : '');
  }
  function luhn(d) {
    var sum = 0;
    for (var i = 0; i < d.length; i++) { var x = Number(d.charAt(d.length - 1 - i)); if (i % 2 === 0) { x *= 2; if (x > 9) x -= 9; } sum += x; }
    return String((10 - sum % 10) % 10);
  }
  /** Баркодът от стикера: година, месец, №, под-ред, контролна цифра → {sheet, num, ym} или null. */
  function parseCode(c) {
    var m = /^(\d)(0[1-9]|1[0-2])(\d{4})(\d{2})(\d)$/.exec(c);
    if (!m || luhn(c.slice(0, 9)) !== m[5]) return null;
    var y = new Date().getFullYear(), year = y;
    for (var k = 1; k >= -8; k--) if ((y + k) % 10 === Number(m[1])) { year = y + k; break; }
    var base = String(Number(m[3])), sub = Number(m[4]);
    return { sheet: 'ПОРЪЧКИ ' + MONTHS[Number(m[2]) - 1] + '-' + year, num: sub ? base + '-' + sub : base, ym: year + '-' + m[2] };
  }
  function daysText(l) {
    if (l == null || isNaN(l)) return '';
    if (l < 0) return (-l) + (l === -1 ? ' ден' : ' дни') + ' закъснение';
    if (l === 0) return 'днес';
    return 'остават ' + l;
  }

  // ---------------------------------------------------------------- звук и вибрация
  var actx = null;
  function audioUnlock() { if (window.VipSfx) { VipSfx.unlock(); return; } try { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) {} }
  function beep(kind) {
    if (window.VipSfx) { VipSfx.play(kind); return; }   // 1.2.1: звук за всеки статус, лека вибрация
    kind = /^(ok|scan|warn|err)$/.test(kind) ? kind : kind === 'queued' ? 'warn' : kind === 'photo' ? 'scan' : 'ok';
    try {
      audioUnlock();
      var seq = kind === 'ok' ? [[1250, 0.11]] : kind === 'scan' ? [[1650, 0.07]] : kind === 'warn' ? [[700, 0.18]] : [[320, 0.22], [240, 0.3]];
      var t = actx.currentTime;
      seq.forEach(function (s) {
        var o = actx.createOscillator(), g = actx.createGain();
        o.frequency.value = s[0]; o.connect(g); g.connect(actx.destination);
        g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + s[1]);
        o.start(t); o.stop(t + s[1]); t += s[1] + 0.06;
      });
    } catch (e) {}
    try { if (navigator.vibrate) navigator.vibrate(kind === 'err' ? [120, 80, 120] : kind === 'scan' ? 40 : 90); } catch (e) {}
  }
  document.addEventListener('touchstart', audioUnlock, { passive: true });
  document.addEventListener('click', audioUnlock);

  // ---------------------------------------------------------------- екрани
  var SCREENS = ['scrGate', 'scrHome', 'scrCard', 'scrIssue', 'scrShot', 'scrRes', 'scrToday', 'scrHelp'];
  var cur = '';
  function show(id) {
    SCREENS.forEach(function (s) { $(s).hidden = s !== id; });
    if (id !== 'scrCard') drwFullClose();
    cur = id;
    window.scrollTo(0, 0);
    if (id === 'scrHome') { startCamera(); wakeLock(true); } else if (id !== 'scrShot') { stopScan(); }
    if (id !== 'scrHome' && id !== 'scrShot' && id !== 'scrCard' && id !== 'scrIssue') stopCamera();
    if (id !== 'scrShot' && (shotStream || (shotVideo && shotVideo.srcObject))) closeShotCamera();   // 1.2.2: камерата за снимка е отделна
    renderTop();
    syncTrap();
  }
  // „Назад“ на телефона (Android: бутон или жест; iPhone: плъзгане от ръба) връща стъпка назад към началото,
  // вместо да затвори приложението. Един запис в историята стои, докато не сме на началния екран.
  var trap = false, popSkip = false;
  function syncTrap() {
    var inner = cur !== 'scrHome' && cur !== 'scrGate' && cur !== '';
    try {
      if (inner && !trap) { history.pushState({ vipska: 1 }, ''); trap = true; }
      else if (!inner && trap) { trap = false; popSkip = true; history.back(); }
    } catch (e) { /* без история: остават бутоните на екрана */ }
  }
  window.addEventListener('popstate', function () {
    trap = !!(history.state && history.state.vipska);
    if (popSkip) { popSkip = false; syncTrap(); return; }
    backStep();
    syncTrap();
  });
  /** Същото като бутона „Назад“/„Отказ“ на екрана; броенето спира, нищо не се записва. */
  function backStep() {
    if (cur === 'scrShot') $('shotBack').click();
    else if (cur === 'scrIssue') $('issueBack').click();
    else if (cur === 'scrCard') { if (!$('drwFull').hidden) drwFullClose(); else $('cancelBtn').click(); }
    else if (cur === 'scrRes') { clearTimeout(resTimer); goHome(); }
    else if (cur === 'scrToday' || cur === 'scrHelp') goHome();
  }
  function renderTop() {
    var t = S.name ? S.name + ' · ' : '';
    t += S.online ? '✓ онлайн' : '⚠ без връзка';
    $('topInfo').textContent = S.key ? t : '';
    $('hello').textContent = 'Здравей, ' + S.name + '!'; $('hello').hidden = !(S.key && S.name);   // 1.3.0: поздрав на началния екран
    $('probaBar').hidden = !(S.key && S.mode === 'proba');
    $('queueBar').hidden = !S.queue.length;
    $('queueBar').textContent = '⏳ ' + S.queue.length + (S.queue.length === 1 ? ' сканиране чака' : ' сканирания чакат') + ' връзка' +
      (S.memFull ? ' · ПАМЕТТА Е ПЪЛНА: не затваряй приложението, докато не тръгнат' : '');
  }

  // ---------------------------------------------------------------- сървърът
  function NetErr(msg) { this.message = msg; this.net = true; }
  function api(op, data, timeoutMs) {
    var url = serverUrl(S.server);
    if (!url) return Promise.reject(new NetErr('няма адрес'));
    var body = { kind: 'app', op: op, key: S.key, v: VERSION };
    Object.keys(data || {}).forEach(function (k) { body[k] = data[k]; });
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, timeoutMs || 30000);
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body),
                        redirect: 'follow', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
                        signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new NetErr('HTTP ' + r.status); return r.text(); })
      .then(function (txt) {
        var j;
        try { j = JSON.parse(txt); } catch (e) { throw new NetErr('сървърът не отговаря както трябва'); }
        setOnline(true);
        meta(j);
        return j;
      }, function (err) {
        if (!err || !err.net) { setOnline(false); throw new NetErr('няма връзка'); }
        throw err;
      })
      .finally(function () { clearTimeout(timer); });
  }
  function setOnline(v) { if (S.online !== v) { S.online = v; renderTop(); } }
  function meta(j) {
    if (j.name && j.name !== S.name) { S.name = j.name; lsSet('name', j.name); }
    if (j.mode && j.mode !== S.mode) { S.mode = j.mode; lsSet('mode', j.mode); }
    if (j.level === 'blocked') {
      wipe(!!j.revoked);
      gateBlocked(j);
      throw { handled: true };
    }
    renderTop();
  }

  // ---------------------------------------------------------------- вход: активиране, инсталиране
  var ua = navigator.userAgent || '';
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/.test(ua);
  var inApp = /Viber|FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|; wv\)/i.test(ua);
  function standalone() { return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; }

  function gate(o) {
    $('gateTitle').textContent = o.title || '';
    $('gateText').textContent = o.text || '';
    var ol = $('gateSteps'); clear(ol);
    (o.steps || []).forEach(function (s) { ol.appendChild(el('li', '', s)); });
    [['gateBtn1', o.b1], ['gateBtn2', o.b2]].forEach(function (p) {
      var b = $(p[0]); b.hidden = !p[1];
      if (p[1]) { b.textContent = p[1].t; b.onclick = p[1].f; }
    });
    $('gatePaste').hidden = !o.paste;
    $('gateNote').textContent = o.note || '';
    show('scrGate');
  }
  function gateBlocked(j) {
    gate({ title: '⛔ ' + (j.title || 'ДОСТЪПЪТ Е СПРЯН'), text: j.detail || 'Питай собственика.',
           b1: j.revoked ? null : { t: 'Опитай пак', f: function () { boot(); } },
           paste: !!j.revoked, note: j.revoked ? 'Ако имаш нов личен линк, постави го тук.' : '' });
  }
  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t);
    var ta = el('textarea'); ta.value = t; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    return Promise.resolve();
  }
  /** Личният линк (и в текст от Viber: „Ето линка: https://…#s=…&c=…“) → {s, c} или null. Никога не гърми. */
  function parseLink(s) {
    var h = String(s || ''), ms = h.match(/[#&]s=([A-Za-z0-9_-]{4,160})(?=&|\s|$)/), mc = h.match(/[#&]c=([a-f0-9]{24})(?![a-f0-9])/);
    return ms && mc ? { s: ms[1], c: mc[1] } : null;
  }
  function activate(link) {
    if (!serverUrl(link.s) || !/^[a-f0-9]{24}$/.test(link.c)) {
      gate({ title: 'ЛИНКЪТ НЕ Е ВЕРЕН', text: 'Отвори точно линка, който получи от собственика.', paste: true });
      return;
    }
    gate({ title: 'Активиране…', text: 'Свързва се със сървъра.' });
    S.server = link.s; S.key = '';
    api('activate', { code: link.c, dev: { ua: ua.slice(0, 250) } }, 30000).then(function (j) {
      if (j.level !== 'ok' || !j.key) {
        S.server = lsGet('server', ''); S.key = lsGet('key', '');
        if (S.key && serverUrl(S.server) && j.level === 'err') {   // този телефон вече е активиран: старият линк е отворен пак
          try { history.replaceState(null, '', location.pathname); } catch (e) {}
          goHome();
          return;
        }
        if (j.level === 'retry') {   // сървърът е зает: същият линк става след малко
          gate({ title: j.title || 'СЪРВЪРЪТ Е ЗАЕТ', text: 'Натисни „Опитай пак“ след няколко секунди.', b1: { t: 'Опитай пак', f: function () { activate(link); } } });
          return;
        }
        gate({ title: j.title || 'НЕ СТАНА', text: j.detail || '', paste: true, note: 'Ако имаш друг линк, постави го тук.' });
        return;
      }
      S.key = j.key; S.name = j.name; S.mode = j.mode;
      lsSet('server', S.server); lsSet('key', S.key); lsSet('name', S.name); lsSet('mode', S.mode);
      try { history.replaceState(null, '', location.pathname); } catch (e) {}
      beep('ok');
      if (!standalone() && !isIOS) {
        gate({ title: '✓ ' + j.title, text: 'Сега сложи приложението на началния екран:',
               steps: S.deferredInstall ? ['Натисни „Инсталирай“.'] : ['Натисни ⋮ горе вдясно.', 'Избери „Инсталиране на приложението“ или „Добавяне към началния екран“.'],
               b1: S.deferredInstall ? { t: 'Инсталирай', f: installNow } : null,
               b2: { t: 'Продължи тук', f: goHome } });
      } else goHome();
    }).catch(function (e) {
      if (e && e.handled) return;
      S.server = lsGet('server', ''); S.key = lsGet('key', '');
      gate({ title: 'НЯМА ВРЪЗКА', text: 'Провери интернета и опитай пак.', b1: { t: 'Опитай пак', f: function () { activate(link); } } });
    });
  }
  function installNow() {
    var p = S.deferredInstall; if (!p) return goHome();
    p.prompt();
    p.userChoice.then(function () { S.deferredInstall = null; goHome(); }, goHome);
  }
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); S.deferredInstall = e; });

  function boot() {
    load();
    var link = parseLink(location.hash);
    if (link) {
      if (inApp) {
        var full = location.href;
        gate({ title: 'Отвори в ' + (isIOS ? 'Safari' : 'Chrome'), text: 'Този линк не работи вътре във Viber.',
               steps: isIOS ? ['Натисни „Копирай линка“.', 'Отвори Safari и постави линка горе в адреса.'] :
                              ['Натисни „Отвори в Chrome“.', 'Ако не стане: копирай линка и го постави в Chrome.'],
               b1: isAndroid ? { t: 'Отвори в Chrome', f: function () {
                 location.href = 'intent://' + full.replace(/^https?:\/\//, '') + '#Intent;scheme=https;package=com.android.chrome;end';
               } } : { t: 'Копирай линка', f: function () { copyText(full).then(function () { $('gateNote').textContent = '✓ Копирано'; }); } },
               b2: isAndroid ? { t: 'Копирай линка', f: function () { copyText(full).then(function () { $('gateNote').textContent = '✓ Копирано'; }); } } : null });
        return;
      }
      if (isIOS && !standalone()) {
        // на iPhone приложението на началния екран има своя памет: активираме вътре в него
        var lk = location.href;
        gate({ title: 'Сложи го на началния екран', text: 'На iPhone първо се добавя, после се активира:',
               steps: ['Натисни „Копирай линка“.', 'Натисни „Сподели“ (квадрат със стрелка) долу.', 'Избери „Добави към начален екран“ → „Добави“.',
                       'Отвори „ВИП Скенер“ от началния екран и натисни „Постави линка“.'],
               b1: { t: 'Копирай линка', f: function () { copyText(lk).then(function () { $('gateNote').textContent = '✓ Копирано. Сега стъпка 2.'; }); } } });
        return;
      }
      activate(link);
      return;
    }
    if (S.key && serverUrl(S.server)) { goHome(); return; }
    gate({ title: 'Приложението не е активирано', text: 'Всеки работник има личен линк от собственика.',
           steps: ['Отвори личния си линк.', 'Или го копирай и натисни „Постави линка“.'],
           b1: { t: 'Постави линка', f: pasteLink }, paste: true });
  }
  function pasteLink() {
    if (navigator.clipboard && navigator.clipboard.readText) {
      navigator.clipboard.readText().then(function (t) {
        var l = parseLink(t);
        if (l) activate(l); else $('gateNote').textContent = 'В копираното няма личен линк. Постави го ръчно в полето.';
      }, function () { $('gateNote').textContent = 'Постави линка ръчно в полето (задръж пръст → Постави).'; });
    } else $('gateNote').textContent = 'Постави линка ръчно в полето (задръж пръст → Постави).';
  }
  $('pasteIn').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('pasteGo').click(); });
  $('pasteGo').onclick = function () {
    var l = parseLink($('pasteIn').value.trim());
    if (l) activate(l); else $('gateNote').textContent = 'Това не е личен линк.';
  };

  // ---------------------------------------------------------------- начало
  var listTimer = null;
  function goHome() {
    if (reloadIfNew()) return;
    show('scrHome');
    renderList();
    refresh();
    clearInterval(listTimer);
    listTimer = setInterval(function () { if (cur === 'scrHome' && !document.hidden) refresh(true); }, 180000);
    flushQueue();
  }
  var lastRefresh = 0;
  function refresh(force) {
    if (!force && Date.now() - lastRefresh < 60000) { renderList(); return Promise.resolve(); }
    lastRefresh = Date.now();
    return api('hello', {}, 25000).then(function (j) {
      if (j.level === 'update') return askUpdate(j);
      setTimeout(flushLog, 300);   // чакащи сканирания (от времето без интернет)
      if (j.list) { S.list = j.list; lsSet('list', j.list); }
      if (j.today) setTodayCount(j.today);
      renderList();
      drwPrefetch();
    }).catch(function () { renderList(); });
  }
  function setTodayCount(t) {
    var n = t.filter(function (x) { return x.act === 'статус' && !x.undone; }).length;
    $('todayCnt').textContent = n ? '(' + n + ')' : '';
  }
  function renderList() {
    var box = $('waitList'); clear(box);
    var items = (S.list && S.list.items) || [];
    var nal = items.filter(function (i) { return i.st === 'Налично'; })
      .sort(function (a, b) { return (a.l == null ? 999 : a.l) - (b.l == null ? 999 : b.l); });
    nal.slice(0, 6).forEach(function (i) {
      var b = el('button', 'li' + (i.l != null && i.l < 0 ? ' late' : i.l != null && i.l <= 5 ? ' soon' : ''));
      b.appendChild(drwThumb(i.dw, i.dir));   // 1.3.0: формата и в списъка
      b.appendChild(el('span', 't', '№' + i.n + ' ' + monShort(i.s) + ' · ' + (i.lb || '') + (/LED|ЛЕД/i.test(i.pr) || i.led ? ' · LED' : '')));
      b.appendChild(el('span', 'r', daysText(i.l)));
      b.onclick = function () { openCard({ num: i.n, ym: ymOf(i.s) }); };
      box.appendChild(b);
    });
    if (!items.length) box.appendChild(el('div', 'muted', S.list ? 'Няма огледала на „Налично“.' : 'Списъкът се зарежда…'));
    var ready = items.filter(function (i) { return i.st === 'Готово'; }).length;
    var mat = items.filter(function (i) { return ['Нова', 'Поръчано', 'МДФ/МЕТАЛ', '', '---'].indexOf(i.st) > -1; }).length;
    var parts = [];
    if (nal.length > 6) parts.push('+ ' + (nal.length - 6) + ' още');
    parts.push('Готови за опаковане: ' + ready);
    parts.push('Чакат материал: ' + mat + ' (не са в списъка)');
    if (S.list && S.list.at) parts.push('към ' + S.list.at);
    $('waitMore').textContent = parts.join(' · ');
    // месеците за ръчното търсене
    var sel = $('manMonth'), want = lastMonths(6);
    ((S.list && S.list.months) || []).forEach(function (s) { if (want.indexOf(s) === -1) want.push(s); });   // и следващият, ако вече го има
    want.sort(function (a, b) { return ymOf(a) < ymOf(b) ? -1 : 1; });
    var vals = [''].concat(want.slice().reverse().map(ymOf));   // „всички“ = търси в телефона; месец = направо в таблицата
    if (Array.prototype.map.call(sel.options, function (o) { return o.value; }).join() !== vals.join()) {
      var was = sel.value;
      clear(sel);
      var o0 = el('option', '', 'всички'); o0.value = ''; sel.appendChild(o0);
      want.slice().reverse().forEach(function (s) { var o = el('option', '', monLabel(s).split(' ')[0]); o.value = ymOf(s); sel.appendChild(o); });
      sel.value = vals.indexOf(was) > -1 ? was : '';
    }
    renderSug();   // предложенията по новия списък
  }
  function lastMonths(cnt) {
    var d = new Date(), out = [];
    for (var k = (cnt || 3) - 1; k >= 0; k--) { var x = new Date(d.getFullYear(), d.getMonth() - k, 1); out.push('ПОРЪЧКИ ' + MONTHS[x.getMonth()] + '-' + x.getFullYear()); }
    return out;
  }
  /** Поръчките от списъка в телефона с този № (160 → 160, 160-1, 160-2 във всеки месец), най-новият месец първи. */
  function listMatches(n, ym) {
    if (!n) return [];
    var exact = n.indexOf('-') > -1;
    return ((S.list && S.list.items) || []).filter(function (i) { return (exact ? i.n === n : i.n.split('-')[0] === n) && (!ym || ymOf(i.s) === ym); })
      .sort(function (a, b) {
        return ymOf(b.s) < ymOf(a.s) ? -1 : ymOf(b.s) > ymOf(a.s) ? 1 : a.n.localeCompare(b.n, 'bg', { numeric: true });
      });
  }
  function renderSug() {
    var box = $('manSug'); clear(box);
    var n = normNum($('manNum').value), ym = $('manMonth').value, m = listMatches(n, ym);
    m.slice(0, 8).forEach(function (i) {
      var b = el('button', 'li');
      b.appendChild(el('span', '', '№' + i.n + ' ' + monShort(i.s) + (i.lb ? ' · ' + i.lb : '')));
      b.appendChild(el('span', 'r', i.st || 'празно'));
      b.onclick = function () { $('manNum').blur(); openCard({ num: i.n, ym: ymOf(i.s) }); };
      box.appendChild(b);
    });
    if (m.length > 8) box.appendChild(el('div', 'muted', '+ ' + (m.length - 8) + ' още: напиши и подномера (160-2)'));
    if (n && !m.length) box.appendChild(el('div', 'muted', ym ? 'Не е сред неопакованите: „Покажи“ я търси в таблицата.'
                                                             : 'Не е сред неопакованите. Опакована или стара? Избери месеца и натисни „Покажи“.'));
    box.hidden = !box.firstChild;
  }
  $('manNum').addEventListener('input', renderSug);
  $('manMonth').addEventListener('change', renderSug);
  $('manGo').onclick = function () {
    var n = normNum($('manNum').value);
    if (!n) { $('manNum').focus(); $('manNum').value = ''; $('manNum').placeholder = 'напр. 160 или 160-1'; renderSug(); return; }
    var ym = $('manMonth').value, m = listMatches(n, ym), exact = m.filter(function (i) { return i.n === n; });
    if (exact.length === 1) { $('manNum').blur(); openCard({ num: n, ym: ymOf(exact[0].s) }); return; }
    if (m.length) { renderSug(); beep('warn'); return; }   // няколко: избира се от бутоните
    if (!ym) { renderSug(); beep('warn'); $('manMonth').focus(); return; }   // извън списъка: трябва месец
    $('manNum').blur();
    openCard({ num: n, ym: ym, man: 1 });   // опакована или стара: сървърът
  };
  $('manNum').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('manGo').click(); });
  $('todayBtn').onclick = openToday;
  $('helpBtn').onclick = function () {
    var er = lsGet('errs', []);
    $('helpVer').textContent = 'Версия ' + VERSION + (er.length ? ' · грешки в приложението: ' + er.length + ', последна ' + er[0].t + ': ' + er[0].m : '');
    show('scrHelp');
  };
  function noteErr(m) {
    m = String(m || '').slice(0, 140);
    if (!m || /^Script error|ResizeObserver/.test(m)) return;
    var er = lsGet('errs', []);
    er.unshift({ t: new Date().toTimeString().slice(0, 5) + ' ' + new Date().toLocaleDateString('bg-BG'), m: m + ' [' + cur + ']' });
    lsSet('errs', er.slice(0, 20));
  }
  window.addEventListener('error', function (e) { noteErr(e && e.message); });
  window.addEventListener('unhandledrejection', function (e) { var r = e && e.reason; if (r && (r.net || r.handled)) return; noteErr('обещание: ' + (r && (r.message || r.title) || r)); });
  $('helpBack').onclick = goHome;

  // ---------------------------------------------------------------- камера и баркод
  var stream = null, scanning = false, idleTimer = null, lastCode = '', lastCodeAt = 0, decoding = false, angleIx = 0, torchOn = false;
  var ANGLES = [0, 0, 12, -12, 24, -24, 36, -36];
  var video = $('video'), cv = $('cv'), cx = cv.getContext('2d', { willReadFrequently: true });
  var zxReady = null;
  function zx() {
    if (!zxReady) {
      zxReady = Promise.resolve().then(function () {
        if (!window.ZXingWASM) throw new Error('няма библиотека');
        return ZXingWASM.prepareZXingModule({
          overrides: { locateFile: function (p, prefix) { return /\.wasm$/.test(p) ? 'lib/zxing_reader.wasm' : prefix + p; } },
          fireImmediately: true });
      });
    }
    return zxReady;
  }
  function startCamera() {
    if (cur !== 'scrHome') return;
    $('camStart').hidden = true;
    if (stream) { video.srcObject = stream; startScan(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { camFail('Този браузър не дава камера. Ползвай „Снимай баркода“.'); return; }
    $('camMsg').textContent = 'камерата се включва…';
    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } } })
      .then(function (st) {
        stream = st;
        if (cur !== 'scrHome') { stopCamera(); return; }   // 1.2.2: снимката има своя камера
        video.srcObject = st;
        var p = video.play(); if (p && p.catch) p.catch(function () {});
        var tr = st.getVideoTracks()[0], caps = tr && tr.getCapabilities ? tr.getCapabilities() : {};
        $('torchBtn').hidden = !caps.torch;
        var adv = [];
        if (caps.focusMode && caps.focusMode.indexOf('continuous') > -1) adv.push({ focusMode: 'continuous' });
        if (caps.zoom && caps.zoom.max >= 1.5) adv.push({ zoom: Math.min(2, caps.zoom.max) });
        if (adv.length) tr.applyConstraints({ advanced: adv }).catch(function () {});
        $('camMsg').textContent = 'насочи към баркода (10-15 см)';
        startScan();
      })
      .catch(function (e) {
        camFail(e && e.name === 'NotAllowedError' ? 'Няма разрешение за камерата. Разреши я в настройките на браузъра или ползвай „Снимай баркода“.'
                                                  : 'Камерата не тръгна. Ползвай „Снимай баркода“.');
      });
  }
  function camFail(msg) { $('camMsg').textContent = msg; $('camStart').hidden = false; $('camStart').textContent = 'Опитай пак камерата'; }
  function stopCamera() {
    stopScan();
    if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    video.srcObject = null; torchOn = false; $('torchBtn').classList.remove('on');
  }
  function startScan() {
    scanning = true;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {   // батерия: 60 сек без баркод → спира
      if (cur === 'scrHome') { stopCamera(); $('camStart').hidden = false; $('camStart').textContent = 'Натисни, за да сканираш'; $('camMsg').textContent = ''; }
    }, 60000);
    zx().then(loop, function () { $('camMsg').textContent = 'Библиотеката за баркода не се зареди. Затвори и отвори приложението.'; });
  }
  function stopScan() { scanning = false; clearTimeout(idleTimer); }
  function loop() {
    if (!scanning) return;
    if (!decoding && video.readyState >= 2 && video.videoWidth) {
      decoding = true;
      decodeVideo().then(function () { decoding = false; }, function () { decoding = false; });
    }
    setTimeout(loop, 90);
  }
  function decodeVideo() {
    var vw = video.videoWidth, vh = video.videoHeight, k = angleIx++;
    var ang = ANGLES[(k >> 1) % ANGLES.length];
    if (k % 2) {   // всеки втори кадър: целият кадър (баркодът не е в средата)
      var fw = Math.min(vw, 1600), fh = Math.round(vh * fw / vw);
      return decodeFrom(video, 0, 0, vw, vh, fw, fh, ang).then(function (code) { if (code && scanning) onCode(code); });
    }
    var side = Math.round(Math.min(vw, vh) * 0.62);
    var w = Math.min(side, 1100), h = w;   // средата без смаляване: тънките черти искат всяка точка
    return decodeFrom(video, (vw - side) / 2, (vh - side) / 2, side, side, w, h, ang).then(function (code) { if (code && scanning) onCode(code); });
  }
  function decodeFrom(src, sx, sy, sw, sh, w, h, ang) {
    cv.width = w; cv.height = h;
    cx.save();
    cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h);
    cx.translate(w / 2, h / 2); if (ang) cx.rotate(ang * Math.PI / 180);
    cx.drawImage(src, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
    cx.restore();
    var img = cx.getImageData(0, 0, w, h);
    return ZXingWASM.readBarcodes(img, { formats: ['Code128'], tryHarder: true, tryRotate: true, tryInvert: false, maxNumberOfSymbols: 1 })
      .then(function (res) {
        for (var i = 0; i < res.length; i++) if (res[i].isValid && /^\d{10}$/.test(res[i].text)) return res[i].text;
        return '';
      });
  }
  $('camStart').onclick = function () { startCamera(); };
  $('torchBtn').onclick = function () {
    var tr = stream && stream.getVideoTracks()[0]; if (!tr) return;
    torchOn = !torchOn;
    tr.applyConstraints({ advanced: [{ torch: torchOn }] }).then(function () { $('torchBtn').classList.toggle('on', torchOn); }, function () { torchOn = false; });
  };
  // резерва: снимка на баркода (пълна разделителна способност)
  $('photoScanBtn').onclick = function () { $('photoScanIn').value = ''; $('photoScanIn').click(); };
  $('photoScanIn').onchange = function () {
    var f = this.files && this.files[0]; if (!f) return;
    $('camMsg').textContent = 'чете снимката…';
    Promise.all([zx(), createImageBitmap(f)]).then(function (r) {
      var bmp = r[1], k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
      var angs = [0, 15, -15, 30, -30, 45, -45], i = 0;
      var next = function () {
        if (i >= angs.length) { beep('err'); result({ level: 'err', title: 'НЕ ПРОЧЕТЕ БАРКОДА', detail: 'Снимай отблизо (10-15 см), с повече светлина, или напиши № най-долу.' }); return; }
        decodeFrom(bmp, 0, 0, bmp.width, bmp.height, w, h, angs[i++]).then(function (c) { if (c) onCode(c, true); else next(); }, next);
      };
      next();
    }, function () { result({ level: 'err', title: 'СНИМКАТА НЕ СЕ ОТВОРИ', detail: '' }); });
  };
  var quiet = {};   // баркод → до кога камерата го пропуска (току-що записан)
  function onCode(code, fromPhoto) {
    var now = Date.now();
    if (!fromPhoto && code === lastCode && now - lastCodeAt < 3000) return;
    if (!fromPhoto && quiet[code] > now) { $('camMsg').textContent = 'този баркод е записан преди малко'; return; }
    lastCode = code; lastCodeAt = now;
    stopScan();
    beep('scan');
    if (code === TEST_CODE) { openCard({ code: code }); return; }
    var p = parseCode(code);
    if (!p) { beep('err'); result({ level: 'err', title: 'НЕПОЗНАТ БАРКОД', detail: 'Това не е баркод от стикер на огледало.' }); return; }
    openCard({ code: code, _p: p });
  }
  var hiddenAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { hiddenAt = Date.now(); stopCount('броенето спря (екранът беше изключен): натисни, за да запишеш'); stopCamera(); closeShotCamera(); wakeLock(false); return; }
    checkUpdate();
    // след 10+ мин скрито: старата карта, резултатът, „Днес“ и „Помощ“ не остават на екрана (данните може да са други)
    if (hiddenAt && Date.now() - hiddenAt > 600000 && !S.busy && /^(scrCard|scrRes|scrToday|scrHelp)$/.test(cur)) { cardReq = null; clearTimeout(resTimer); goHome(); return; }
    if (cur === 'scrHome') { if (reloadIfNew()) return; startCamera(); wakeLock(true); refresh(true); }
    else if (cur === 'scrShot') openShotCamera();
  });
  var wl = null;
  function wakeLock(on) {
    try {
      if (on && !wl && navigator.wakeLock) navigator.wakeLock.request('screen').then(function (x) { wl = x; x.addEventListener('release', function () { wl = null; }); }, function () {});
      if (!on && wl) { wl.release(); wl = null; }
    } catch (e) {}
  }

  // ---------------------------------------------------------------- картата
  var cardReq = null, countT0 = 0, countRaf = 0, counting = false;
  function openCard(req) {
    cardReq = req; S.card = null; S.target = ''; S.skip = false; S.photo = ''; S.pending = false; S.waitConfirm = ''; S.flash = '';
    $('manNum').value = ''; if (!req.man) $('manMonth').value = ''; renderSug();   // избраният месец остава само при търсене по месец
    $('cardTitle').textContent = 'Зарежда…';
    $('cardSub').hidden = false;
    $('cardSub').textContent = req.code === TEST_CODE ? 'пробен стикер' : (req._p ? '№' + req._p.num + ' · ' + monLabel(req._p.sheet) : '№' + req.num);
    $('cardHd').className = 'hd grey';
    drwSig = ''; drwGen++; drwMini(null); $('cardDrw').hidden = true;   // чертежът на предишната поръчка не остава
    ['cardWarn', 'cardOrd', 'cardQ', 'cardTip', 'photoBox', 'cnt', 'otherBox', 'otherBtn'].forEach(function (id) { $(id).hidden = true; });
    clear($('cardGrid'));
    show('scrCard');
    // 1.2.0: картата веднага от списъка в телефона (всички неопаковани); сървърът проверява отзад, преди да се запише
    var quick = cachedCard(req);
    if (quick && !quick.queued) { S.pending = true; renderCard(quick, false); }
    else quick = null;
    var q = { code: req.code, num: req.num, ym: req.ym };
    req.t0 = Date.now();
    api('look', q, 20000).then(function (j) {
      if (j.level === 'update') { if (cardReq === req) { S.pending = false; stopCount(); askUpdate(j); } return; }
      if (j.card) jlog(req, j.card.st || 'празно', '');
      else if (j.level === 'err' || j.level === 'warn') jlog(req, '', j.title || '');
      if (cardReq !== req) return;
      if (!j.card) { S.pending = false; stopCount(); beep('err'); return result(j); }
      if (quick && S.card === quick) mergeCard(j.card);
      else { S.pending = false; renderCard(j.card, false); }
    }).catch(function (e) {
      if (e && e.handled) return;
      var c = quick || cachedCard(req);
      jlog(req, c ? (c.st || 'празно') : '', 'без интернет');
      if (cardReq !== req) return;
      if (quick && S.card === quick) { S.pending = false; S.waitConfirm = ''; S.offline = true; paintAction(); return; }
      if (c) renderCard(c, true);
      else { beep('err'); result({ level: 'warn', title: 'НЯМА ВРЪЗКА', detail: 'Поръчката не е в списъка в телефона. Опитай пак, щом има интернет.' }); }
    });
  }
  /** Сървърът отговори, докато се вижда бързата карта. Същият статус → данните се допълват, броенето продължава;
      ново предупреждение → броенето спира (само с натискане); друг статус → картата отначало. */
  function mergeCard(sc) {
    var qc = S.card, sug = sc.sug || {}, t = S.target;
    S.pending = false;
    var same = sc.st === qc.st && !sc.cancelled && sc.can_write !== false && sug.to === (qc.sug || {}).to &&
               (t === sug.to || (sug.opts || []).indexOf(t) > -1);
    if (!same) {   // картата отначало по таблицата; направената снимка остава, ако е за същата стъпка
      var keepT = S.target, keepP = S.photo;
      S.waitConfirm = ''; S.card = sc; S.offline = false; S.skip = false;
      S.target = sug.to || '';
      S.photo = keepP && S.target === keepT && needPhotoFor(sc.st, S.target) ? keepP : '';
      S.flash = sc.st !== qc.st ? 'Статусът в таблицата е „' + (sc.st || 'празно') + '“ (в телефона беше „' + (qc.st || 'празно') + '“).' : '';
      renderInfo(sc); paintAction();
      if (!sug.red && !sc.cancelled) beep('warn');
      return;
    }
    var skip = t !== sug.to && (sug.free || []).indexOf(t) === -1;
    var more = cardWarns(sc) > cardWarns(qc) || skip !== S.skip;
    S.card = sc; S.skip = skip;
    renderInfo(sc);
    if (more) { S.waitConfirm = ''; paintAction(); return; }   // ново предупреждение: броенето спира, иска натискане
    if (S.waitConfirm) { var a = S.waitConfirm === 'auto'; S.waitConfirm = ''; confirmSet(a); }
  }
  function cardWarns(c) {
    return (c.recent && c.recent.ago < GUARD_MIN && c.recent.to ? 1 : 0) + (c.chg || []).length + (c.addon ? 1 : 0) + ((c.sug || {}).tap ? 1 : 0);
  }
  function cachedCard(req) {
    if (req.code === TEST_CODE) return null;
    var sheet = req._p ? req._p.sheet : sheetOf(req.ym), num = req._p ? req._p.num : req.num;
    var it = ((S.list && S.list.items) || []).filter(function (i) { return i.s === sheet && i.n === num; })[0];
    if (!it) return null;
    var base = num.split('-')[0];
    var glue = /^Лепене/.test(it.pr || '');   // „Обработка“ от таблицата = classifyPrep, както на сървъра
    var c = { sheet: sheet, mon: monLabel(sheet), num: num, base: base, st: it.st, product: it.p, notes: it.nt, dir: it.dir, led: it.led,
              prep: it.pr, due: it.d, left: it.l, dw: it.dw || null, sib: [], cancelled: false, can_write: true, q: null, recent: null, glue: glue, sug: suggest(it.st, glue) };
    var q = S.queue.filter(function (x) { return x.op === 'set' && x.info && x.info.sheet === sheet && x.info.num === num; }).pop();
    if (q) { c.st = q.info.to; c.sug = suggest(c.st, glue); c.queued = q.info.to; }   // следващото сканиране продължава от чакащото
    return c;
  }
  var RANK = { '': 0, '---': 0, 'Нова': 0, 'Поръчано': 1, 'МДФ/МЕТАЛ': 1, 'Налично': 2, 'Готово': 3, 'Опаковано': 4 };
  /** Снимка при „Готово“ и при „Опаковано“ (1.3.2, 23.12: винаги, не само когато „Готово“ се прескача). Сървърът (skaNeedPhoto_) пази по-малкото:
      при „Готово“ → „Опаковано“ приема и без снимка, за да минат чакащите записи от стара версия. */
  function needPhotoFor(st, t) { return t === 'Готово' || t === 'Опаковано'; }
  function photoTip(c, t) {
    if (t === 'Опаковано' && c.addon) return 'Снимай целия пакет. Номерът да се вижда.';   // комплект, сензор…: не е огледало
    if (t === 'Опаковано' && c.st === 'Готово') return 'Снимай цялото опаковано огледало. Номерът да се вижда.';
    var led = /LED|ЛЕД/i.test(String(c.prep || '')) && !c.glue;
    return (led ? 'Включи LED и снимай' : 'Снимай') + ' цялото огледало под ъгъл' + (t === 'Опаковано' ? ', преди да го опаковаш' : '') +
           ' (да не се вижда човек в него).';
  }
  function suggest(st, glue) {   // същото като на сървъра (за картата без интернет); сървърът проверява пак
    var R = { '': 0, '---': 0, 'Нова': 0, 'Поръчано': 1, 'МДФ/МЕТАЛ': 1, 'Налично': 2, 'Готово': 3 };
    var r = R[st];
    if (r === undefined) return { to: '', stop: 'Статус „' + st + '“: нищо за правене тук.' };
    var to = r <= 1 ? 'Налично' : r === 2 ? 'Готово' : 'Опаковано';
    return { to: to, opts: ['Налично', 'Готово', 'Опаковано'].filter(function (t) { return ({ 'Налично': 2, 'Готово': 3, 'Опаковано': 4 })[t] > r; }),
             free: glue && r === 2 ? ['Опаковано'] : [],
             tap: r === 0 ? 'Поръчката е на „' + (st || 'празно') + '“: офисът не е отбелязал „Поръчано“.' : '' };
  }
  function renderCard(c, offline) {
    S.card = c; S.offline = offline;
    var sug = c.sug || {};
    S.target = sug.to || ''; S.skip = false; S.photo = ''; S.flash = '';
    renderInfo(c);
    paintAction();
    if (!c.cancelled && !sug.red && S.target && dueCls(c) === 'red') setTimeout(function () { if (S.card === c) beep('late'); }, 350);   // 1.3.0: закъсняла
  }
  /** Само данните (без избора, снимката и броенето). */
  function renderInfo(c) {
    drwShow(c);
    $('cardTitle').textContent = c.test ? 'ПРОБЕН СТИКЕР' : '№' + c.num + ' · ' + c.mon;
    // данните
    // 1.3.0: четимо отдалеч: продуктът едро, отличителните неща като цветни знаци, статусът в цветовете на таблицата
    var g = $('cardGrid'); clear(g);
    var pr = el('div', 'prod');
    var ptx = String(c.product || '(без продукт)').replace(/^Огледало\s+(?=[А-ЯA-Z])/, '').split(/\s+\/\s+/), pw = el('div', 'pw');
    pw.appendChild(el('div', 'pt', ptx[0]));   // моделът и размерът едро, останалото от същия текст под него
    if (ptx.length > 1) pw.appendChild(el('div', 'pr2', ptx.slice(1).join(' · ')));
    pr.appendChild(pw);
    pr.appendChild(miniEl());   // малката картинка до продукта (голямата е под бутоните)
    g.appendChild(pr);
    infoChips(c).forEach(function (x) {   // надпис вляво, стойността едро вдясно
      var r = el('div', 'line ' + x[0]); r.appendChild(el('b', '', x[1])); r.appendChild(el('span', '', x[2])); g.appendChild(r);
    });
    if (c.notes) {
      var nb = el('div', 'note'); nb.appendChild(el('b', '', 'Бележки')); nb.appendChild(el('span', '', c.notes)); g.appendChild(nb);
    }
    if (c.due) {
      var dd = el('div', 'line' + (c.left != null && c.left < 0 ? ' late' : c.left != null && c.left <= 5 ? ' soon' : ''));
      dd.appendChild(el('b', '', 'Срок')); dd.appendChild(el('span', '', c.due + (c.left != null ? ' · ' + daysText(c.left) : ''))); g.appendChild(dd);
    }
    var sl = el('div', 'line st'); sl.appendChild(el('b', '', 'Статус')); sl.appendChild(stPill(c.st)); g.appendChild(sl);
    var o = $('cardOrd'); clear(o); o.hidden = true; $('cardQ').hidden = true;
    if (c.sib && c.sib.length > 1) {
      o.appendChild(el('b', '', 'Поръчка №' + c.base + ': '));
      c.sib.forEach(function (s, i) {
        var w = el('span', 'sib' + (s.me ? ' me' : ''));
        w.appendChild(el('span', '', s.n + (s.me ? ' (това)' : '')));
        w.appendChild(stPill(s.st, true));
        o.appendChild(w);
      });
      o.hidden = false;
    }
    kitTip();
    if (c.q && (c.q.state || c.q.answer)) {
      $('cardQ').textContent = (c.q.state ? '❓ ' + c.q.state : '') + (c.q.answer ? '\nОтговор от офиса: ' + c.q.answer : '');
      $('cardQ').hidden = false;
    }
  }
  /** Статусът като знак в цветовете от таблицата за производство. */
  var ST_CLS = { 'Нова': 'sNew', '---': 'sNew', 'Поръчано': 'sOrd', 'МДФ/МЕТАЛ': 'sMdf', 'Налично': 'sNal', 'Готово': 'sGot', 'Опаковано': 'sOpk',
                 'Товарителница': 'sTov', 'Завършено': 'sZav', 'Отказана': 'sOtk', 'Рекламация': 'sRek' };
  function stPill(st, small) { return el('span', 'pill ' + (ST_CLS[st] || 'sNew') + (small ? ' sm' : ''), st || 'празно'); }
  /** Редовете под продукта: обработка, LED, нагревател, посока. Само от данните на реда, нищо не се допълва. */
  function infoChips(c) {
    var out = [], prod = String(c.product || ''), prep = String(c.prep || '').trim(), led = String(c.led || '').trim();
    if (prep && !/^(LED|ЛЕД)$/i.test(prep)) out.push(['prep', 'Обработка', prep]);
    var m = (led.match(/(\d{4})\s*K/i) || prod.match(/(\d{4})\s*K/i) || [])[1];
    if (m) out.push(['led ' + (+m <= 3500 ? 'warm' : +m >= 5500 ? 'cool' : 'neut'), 'LED', m + 'K']);
    else if (led) out.push(['led', 'LED', led]);
    else if (/без\s*(LED|ЛЕД)/i.test(prod)) out.push(['noled', 'LED', 'без LED']);
    else if (/LED|ЛЕД/i.test(prep) || /(^|\s)с\s*(LED|ЛЕД)/i.test(prod)) out.push(['led', 'LED', 'да']);
    if (/нагревател/i.test((prod + ' ' + (c.notes || '')).replace(/без\s+нагревател/gi, ''))) out.push(['heat', 'Нагревател', '♨ ДА']);
    if (c.dir) out.push(['dir', 'Посока', c.dir]);
    return out;
  }
  /** Заглавието, предупреждението, снимката и бутона според избраната стъпка. */
  function paintAction() {
    var c = S.card, sug = c.sug || {}, t = S.target, warn = [];
    stopCount(); kitTip();
    $('otherBox').hidden = true;
    var hd = $('cardHd');
    if (sug.red || c.cancelled) {
      hd.className = 'hd black'; subSet('⛔ ОТКАЗАНА: НЕ Я РАБОТИ');   // червеното е за закъснял срок
      showWarn(sug.stop || 'Поръчката е отказана. Питай офиса.');
      $('cnt').hidden = true; $('otherBtn').hidden = true; $('photoBox').hidden = true;
      beep('err');
      return;
    }
    if (!t) {
      hd.className = 'hd grey'; subSet('');
      showWarn(sug.stop || ''); $('cnt').hidden = true; $('otherBtn').hidden = true; $('photoBox').hidden = true;
      return;
    }
    if (c.can_write === false) {
      hd.className = 'hd grey'; subSet('');
      showWarn('Поръчката е от стар месец: само показва. Статусът се сменя от офиса.');
      $('cnt').hidden = true; $('otherBtn').hidden = true; $('photoBox').hidden = true;
      return;
    }
    hd.className = 'hd ' + dueCls(c);   // 1.3.0: цветът е по срока (като в таблицата), стъпката пише на бутона
    subSet(dueWords(c));   // 1.3.0: статусът е в реда „Статус“, на бутона пише какво се отбелязва; тук срокът с думи (жълто/червено)
    if (S.flash) warn.push(S.flash);
    if (sug.tap) warn.push(sug.tap);
    if (S.skip) warn.push('Прескача стъпка: от „' + (c.st || 'празно') + '“ направо към „' + t + '“.');
    if (c.recent && c.recent.ago < GUARD_MIN && c.recent.to) {
      warn.push('Последна промяна преди ' + c.recent.ago + ' мин: → „' + c.recent.to + '“' + (c.recent.by ? ' (' + c.recent.by + (c.recent.time ? ', ' + c.recent.time : '') + ')' : '') +
                (c.recent.proba ? ', проба' : '') + '. Наистина ли вече е ' + t.toUpperCase() + '?');
    }
    if (S.offline) warn.push('Без връзка: данните са от списъка в телефона. Записът тръгва, щом има интернет.');
    if (c.queued) warn.push('Вече е сканирано без интернет → „' + c.queued + '“ (чака връзка).');
    if (c.addon) warn.push('Това е добавка, не огледало. Смени статуса само ако си сигурен.');
    (c.chg || []).forEach(function (x) { warn.push('ОФИСЪТ ПРОМЕНИ ' + String(x.f).toUpperCase() + (x.was ? ' (преди: ' + x.was + ')' : '') + '. Провери, преди да продължиш.'); });
    showWarn(warn.join('\n'));
    $('otherBtn').hidden = !(sug.opts && sug.opts.length > 1);
    var needPhoto = needPhotoFor(c.st, t);
    $('photoBox').hidden = !needPhoto;
    if (needPhoto) {
      $('photoTip').textContent = photoTip(c, t);
      $('photoPrev').src = S.photo ? 'data:image/jpeg;base64,' + S.photo : '';
      $('photoBtn').hidden = !S.photo;   // 1.3.3: докато няма снимка, снима големият долен бутон; тук остава само „Снимай пак“
    }
    var tap = warn.length > 0;
    var shootNow = needPhoto && !S.photo;
    var b = $('cnt'); b.hidden = false; b.disabled = false; b.className = 'cnt' + (shootNow ? ' shoot' : tap ? ' tap' : '');
    $('cntTxt').textContent = shootNow ? '📷 СНИМАЙ' : '✓ ОТБЕЛЯЗВАМ ' + t.toUpperCase();
    $('cntFill').style.width = '0';
    if (shootNow) $('cntSmall').textContent = 'после се отбелязва ' + t.toUpperCase();
    else if (tap) $('cntSmall').textContent = 'само с натискане';
    else startCount();
  }
  /** Зелено: срокът е далеч. Жълто: остават до 5 дни. Червено: минал. Синьо: няма срок. Същите прагове като в таблицата. */
  function dueCls(c) { var l = c.left; return l == null || !c.due ? 'blue' : l < 0 ? 'red' : l <= 5 ? 'yel' : 'green'; }
  /** 1.3.0: при опаковане напомня за комплекта за лепене (отделен пакет, правило на собственика). */
  function kitTip() {
    var c = S.card, on = !!(c && c.kit && S.target === 'Опаковано' && !c.cancelled && !(c.sug || {}).red && c.can_write !== false);
    $('cardTip').hidden = !on;
    if (on) $('cardTip').textContent = '📦 С КОМПЛЕКТ ЗА ЛЕПЕНЕ' + (c.kit !== 'бележки' ? ' (ред №' + c.kit + ')' : '') +
      ': той е отделен пакет' + (c.kit !== 'бележки' ? ' със свой стикер' : '') + '. Не го забравяй.';
  }
  function dueWords(c) {
    var l = c.left, k = dueCls(c);
    if (k === 'red') return '⏰ ЗАКЪСНЯЛА ' + (-l) + (l === -1 ? ' ДЕН' : ' ДНИ');
    if (k === 'yel') return l === 0 ? '⏰ СРОКЪТ Е ДНЕС' : '⏰ ' + (l === 1 ? 'ОСТАВА 1 ДЕН' : 'ОСТАВАТ ' + l + ' ДНИ');
    return '';
  }
  function subSet(t) { $('cardSub').textContent = t; $('cardSub').hidden = !t; }
  function showWarn(t) { $('cardWarn').textContent = t; $('cardWarn').hidden = !t; }
  function startCount() {
    counting = true; countT0 = Date.now();
    var step = function () {
      if (!counting) return;
      var p = (Date.now() - countT0) / COUNT_MS;
      $('cntFill').style.width = Math.min(100, p * 100) + '%';
      $('cntSmall').textContent = 'записва се само след ' + Math.max(0, Math.ceil((COUNT_MS - (Date.now() - countT0)) / 1000)) + ' сек · докосни екрана, за да спре' +
                                  (S.pending ? ' · проверява' : '');
      if (p >= 1) { counting = false; confirmSet(true); return; }
      countRaf = requestAnimationFrame(step);
    };
    countRaf = requestAnimationFrame(step);
  }
  function stopCount(msg) {
    if (!counting) return;
    counting = false; cancelAnimationFrame(countRaf);
    $('cntFill').style.width = '0';
    $('cntSmall').textContent = msg || 'броенето е спряно: натисни, за да запишеш';
  }
  $('scrCard').addEventListener('pointerdown', function (e) {   // 1.3.0: чертежът (и цял екран) не спира броенето
    if (counting && !$('cnt').contains(e.target) && !$('cardDrw').contains(e.target) && !$('drwFull').contains(e.target) && !miniEl().contains(e.target)) stopCount();
  });
  $('cnt').onclick = function () {
    if (S.card && S.target && needPhotoFor(S.card.st, S.target) && !S.photo) return shoot();
    if (Date.now() - shotAt < 700) return;   // двойно докосване при снимането да не запише веднага, без да се види снимката
    stopCount(' '); confirmSet(false);
  };
  $('cancelBtn').onclick = function () { stopCount(); cardReq = null; goHome(); };
  $('otherBtn').onclick = function () {
    if (!S.card) return;   // картата още се зарежда
    var box = $('otherBox'), sug = S.card.sug || {};
    if (!box.hidden) { box.hidden = true; return; }
    clear(box);
    sug.opts.forEach(function (t) {
      if (t === S.target) return;
      var b = el('button', 'b ' + (ST_CLS[t] || 'bg'), 'Смени на ' + t.toUpperCase());   // 19.12: цветът на статуса от таблицата
      b.onclick = function () {
        S.target = t; S.skip = t !== sug.to && (sug.free || []).indexOf(t) === -1;   // лепене без LED: направо „Опаковано“ без предупреждение
        S.photo = needPhotoFor(S.card.st, t) ? S.photo : ''; paintAction();
      };
      box.appendChild(b);
    });
    box.hidden = false;
  };
  var shotAt = 0;
  $('photoBtn').onclick = shoot;
  function shoot() {
    if (!S.card || S.busy) return;
    stopCount();
    takePhoto(photoTip(S.card, S.target)).then(function (b64) { S.photo = b64; shotAt = Date.now(); show('scrCard'); paintAction(); },
                                                                   function () { show('scrCard'); paintAction(); });
  }
  function reqTarget() {
    var r = cardReq || {};
    if (r.code) return { code: r.code };
    return { num: S.card.num, ym: ymOf(S.card.sheet) };
  }
  function confirmSet(auto) {
    if (S.busy || !S.card || !S.target) return;
    if (needPhotoFor(S.card.st, S.target) && !S.photo) return;
    if (S.pending) {   // бързата карта: записът чака проверката на сървъра (обикновено 2-4 сек)
      S.waitConfirm = auto ? 'auto' : 'tap';
      $('cnt').disabled = true; $('cntSmall').textContent = 'проверява поръчката…';
      return;
    }
    var c = S.card, rq = reqTarget();
    rq.sid = newSid(); rq.expect = c.st; rq.to = S.target; rq.skip = S.skip; rq.auto = !!auto; rq.chg = (c.chg || []).length;
    if (S.photo) rq.photo = S.photo;
    send('set', rq, { num: c.num, sheet: c.sheet, from: c.st, to: S.target });
  }
  /** Звукът при успех: всеки статус свой (по-нагоре и по-пълно = по-близо до края). */
  function okSound(op, info) {
    if (op === 'undo') return 'undo';
    if (op === 'problem' || op === 'question') return 'sent';
    return ({ 'Налично': 'nal', 'Готово': 'got', 'Опаковано': 'opak' })[info && info.to] || 'ok';
  }
  /** Изпраща запис; без връзка → опашката в телефона. */
  function send(op, rq, info) {
    S.busy = true;
    $('cnt').disabled = true; $('cntSmall').textContent = 'записва се…';
    api(op, rq, rq.photo ? 60000 : 30000).then(function (j) {
      S.busy = false; lastRefresh = 0;
      if ((j.level === 'ok' || j.level === 'warn') && rq.code) quiet[rq.code] = Date.now() + 60000;
      if (j.level === 'update') return askUpdate(j);
      if (j.level === 'retry') { enqueue(op, rq, info); beep('queued'); return result({ level: 'warn', title: 'СЪРВЪРЪТ Е ЗАЕТ', detail: 'Записано в телефона. Тръгва само след малко.' }); }
      beep(j.level === 'ok' ? okSound(op, info) : j.level === 'warn' ? 'warn' : 'err');
      result(j);
    }).catch(function (e) {
      S.busy = false;
      if (e && e.handled) return;
      enqueue(op, rq, info);
      beep('queued');
      result({ level: 'warn', title: 'НЯМА ВРЪЗКА', detail: 'Записано в телефона (№' + (info.num || '') + '). Тръгва само, щом има интернет. Виж „Днес“.' });
    });
  }

  // ---------------------------------------------------------------- опашка без интернет
  var flushing = false;
  function enqueue(op, rq, info) {
    S.queue.push({ op: op, rq: rq, info: info, at: Date.now() });
    if (!lsSet('queue', S.queue)) {   // пълна памет (много снимки без интернет): държи се до затваряне на приложението
      S.memFull = true;
    }
    renderTop();
  }
  function flushQueue() {
    if (flushing || !S.queue.length || !S.key) return;
    flushing = true;
    var item = S.queue[0];
    api(item.op, item.rq, item.rq.photo ? 60000 : 30000).then(function (j) {
      flushing = false;
      if (j.level === 'retry' || j.level === 'update') return;   // остава в телефона
      S.queue.shift(); lsSet('queue', S.queue);
      S.qres.unshift({ at: item.at, info: item.info, op: item.op, level: j.level, title: j.title, detail: j.detail, sid: item.rq.sid });
      S.qres = S.qres.slice(0, 30); lsSet('qres', S.qres);
      if (j.level === 'err') beep('err');
      renderTop();
      flushQueue();
    }).catch(function () { flushing = false; });
  }
  window.addEventListener('online', function () { setOnline(true); flushQueue(); refresh(true); });
  window.addEventListener('offline', function () { setOnline(false); });
  setInterval(function () { if (S.queue.length) flushQueue(); }, 20000);

  // ---------------------------------------------------------------- резултат
  var resTimer = null;
  function result(j) {
    clearTimeout(resTimer);
    $('resOk').onclick = resOkHome;   // (и след „Обнови“: обикновеното „Добре“ не рестартира приложението)
    var lv = j.level === 'ok' ? (j.proba ? 'proba' : 'ok') : j.level === 'warn' ? 'warn' : 'err';
    $('resBox').className = 'res ' + lv;
    $('resTitle').textContent = j.title || (lv === 'ok' ? 'ГОТОВО ✓' : 'ГРЕШКА');
    $('resText').textContent = j.detail || '';
    show('scrRes');
    if (lv === 'ok' || lv === 'proba') resTimer = setTimeout(function () { if (cur === 'scrRes') goHome(); }, j.proba ? 3500 : 2500);
    if (lv === 'warn') resTimer = setTimeout(function () { if (cur === 'scrRes') goHome(); }, 6000);
  }
  function resOkHome() { clearTimeout(resTimer); goHome(); }
  $('resOk').onclick = resOkHome;
  function askUpdate(j) {
    result({ level: 'warn', title: j.title || 'ОБНОВИ ПРИЛОЖЕНИЕТО', detail: 'Натисни „Добре“: приложението ще се обнови само.' });
    clearTimeout(resTimer);   // не изчезва само: обновява се с натискане
    $('resOk').onclick = function () {
      $('resOk').onclick = resOkHome;
      var done = false, go = function () { if (!done) { done = true; location.reload(); } };
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.addEventListener('controllerchange', go);   // новата версия пое
        navigator.serviceWorker.getRegistration().then(function (r) { return r && r.update(); }).catch(function () {});
        setTimeout(go, 6000);
      } else go();
    };
  }

  // ---------------------------------------------------------------- снимка
  var shotResolve = null, shotReject = null;
  var shotVideo = $('shotVideo'), shotStream = null, shotGen = 0;
  function takePhoto(tip) {
    return new Promise(function (res, rej) {
      shotResolve = res; shotReject = rej;
      $('shotTip').textContent = tip;
      show('scrShot');
      openShotCamera();
    });
  }
  // 1.2.2 (15.12): снимката е 1:1 с екрана. Скенерът държи камерата с приближение ×2 и изрязана 16:9,
  // а снимката (ImageCapture) излизаше от целия кадър → на екрана се виждаше по-малко, отколкото се снимаше.
  // Сега: скенерът се спира, снимката има своя камера 4:3 без приближение, екранът я показва цялата (без изрязване),
  // а снимката е точно кадърът от екрана. Обратно на началния екран скенерът се включва наново с ×2.
  /** Камерата за снимка; ако не тръгне (зает, забранен достъп) → бутон за камерата на телефона (файл). */
  function openShotCamera() {
    $('shotFile').hidden = true; $('shotTake').hidden = false; $('shotTake').disabled = true;
    stopCamera(); closeShotCamera();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { shotNoCam(); return; }
    var gen = ++shotGen;
    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 }, aspectRatio: { ideal: 4 / 3 } } })
      .then(function (st) {
        if (cur !== 'scrShot' || gen !== shotGen) { st.getTracks().forEach(function (t) { t.stop(); }); return; }
        shotStream = st;
        var tr = st.getVideoTracks()[0], caps = tr && tr.getCapabilities ? tr.getCapabilities() : {}, adv = [];
        if (caps.focusMode && caps.focusMode.indexOf('continuous') > -1) adv.push({ focusMode: 'continuous' });
        if (caps.zoom) adv.push({ zoom: Math.max(caps.zoom.min, Math.min(1, caps.zoom.max)) });   // без приближение
        if (adv.length) tr.applyConstraints({ advanced: adv }).catch(function () {});
        shotVideo.srcObject = st;
        var p = shotVideo.play(); if (p && p.catch) p.catch(function () {});
      }, function () { if (gen === shotGen) shotNoCam(); });
  }
  function closeShotCamera() {
    shotGen++;
    if (shotStream) { shotStream.getTracks().forEach(function (t) { t.stop(); }); shotStream = null; }
    shotVideo.srcObject = null; $('shotTake').disabled = false;
  }
  shotVideo.addEventListener('loadeddata', function () { if (cur === 'scrShot') $('shotTake').disabled = false; });
  function shotNoCam() { $('shotTake').hidden = true; $('shotFile').hidden = false; }
  $('shotFile').onclick = function () { $('shotFileIn').value = ''; $('shotFileIn').click(); };
  $('shotFileIn').onchange = function () {
    var f = this.files && this.files[0];
    if (!f) return;
    createImageBitmap(f).then(function (bmp) {
      var k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      var c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      var b64 = c.toDataURL('image/jpeg', 0.82).split(',')[1];
      var r = shotResolve; shotResolve = shotReject = null; beep('photo'); r && r(b64);
    }, function () { alert('Снимката не се отвори. Опитай пак.'); });
  };
  $('shotBack').onclick = function () { closeShotCamera(); var r = shotReject; shotResolve = shotReject = null; if (r) r(); };
  $('shotTake').onclick = function () {
    // 1.2.2: само кадърът от екрана (без ImageCapture: тя снима по-широко от това, което се вижда)
    var w = shotVideo.videoWidth, h = shotVideo.videoHeight;
    if (!w || !h || shotVideo.readyState < 2) { alert('Камерата още се включва. Опитай пак след секунда.'); return; }
    var k = Math.min(1, 1600 / Math.max(w, h));
    var c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d').drawImage(shotVideo, 0, 0, c.width, c.height);
    var b64 = c.toDataURL('image/jpeg', 0.82).split(',')[1];
    closeShotCamera();
    var r = shotResolve; shotResolve = shotReject = null; beep('photo'); r && r(b64);
  };

  // ---------------------------------------------------------------- проблем и въпрос
  var issueOp = '', issuePhoto = '';
  var CHIPS = ['Счупено', 'Надраскано', 'Липсва материал', 'Грешен размер', 'LED не свети', 'Друго'];
  function openIssue(op) {
    stopCount();
    issueOp = op; issuePhoto = '';
    var c = S.card;
    $('issueTitle').textContent = (op === 'problem' ? '⚠️ ПРОБЛЕМ' : '❓ ВЪПРОС КЪМ ОФИСА') + ' · №' + c.num;
    $('issueSub').textContent = c.mon + (c.product ? ' · ' + c.product : '');
    $('issueHd').className = 'hd ' + (op === 'problem' ? 'orange' : 'blue');
    var ch = $('issueChips'); clear(ch); ch.hidden = op !== 'problem';
    CHIPS.forEach(function (t) {
      var b = el('button', 'chip', t);
      b.onclick = function () { b.classList.toggle('on'); };
      ch.appendChild(b);
    });
    $('issueText').value = ''; $('issueText').placeholder = 'Напиши накратко';
    $('issueText').placeholder = op === 'problem' ? 'Какво точно? (по желание)' : 'Какво питаш?';
    $('issuePhotoBox').hidden = op !== 'problem';
    $('issuePrev').src = '';
    $('issuePhotoBtn').textContent = '📷 СНИМАЙ (задължително)';
    show('scrIssue');
  }
  $('probBtn').onclick = function () { if (S.card) openIssue('problem'); };
  $('questBtn').onclick = function () { if (S.card) openIssue('question'); };
  $('issueBack').onclick = function () { show('scrCard'); paintAction(); };
  $('issuePhotoBtn').onclick = function () {
    takePhoto('Снимай проблема отблизо.').then(function (b64) {
      issuePhoto = b64; show('scrIssue'); $('issuePrev').src = 'data:image/jpeg;base64,' + b64; $('issuePhotoBtn').textContent = '📷 Снимай пак';
    }, function () { show('scrIssue'); });
  };
  $('issueSend').onclick = function () {
    if (S.busy || !S.card) return;   // двойно натискане: един сигнал до офиса, не два
    var chips = Array.prototype.filter.call($('issueChips').children, function (b) { return b.classList.contains('on'); }).map(function (b) { return b.textContent; });
    var text = chips.concat([$('issueText').value.trim()]).filter(String).join(': ');
    if (!text) { $('issueText').placeholder = 'Първо избери бутон отгоре или напиши какво има'; $('issueText').focus(); beep('warn'); return; }
    if (issueOp === 'problem' && !issuePhoto) { $('issuePhotoBtn').click(); return; }
    var rq = reqTarget(); rq.sid = newSid(); rq.text = text; if (issuePhoto) rq.photo = issuePhoto;
    send(issueOp, rq, { num: S.card.num, sheet: S.card.sheet, act: issueOp === 'problem' ? 'проблем' : 'въпрос', note: text });
  };

  // ---------------------------------------------------------------- днес
  function openToday() {
    show('scrToday');
    var box = $('todayList'); clear(box);
    box.appendChild(el('div', 'muted', 'Зарежда…'));
    api('today', {}, 20000).then(function (j) { renderToday(j.today || [], true); }, function (e) { if (!(e && e.handled)) renderToday([], false); });
  }
  function renderToday(list, ok) {
    var box = $('todayList'); clear(box);
    S.queue.forEach(function (q) { addTodayItem(box, '⏳ ' + new Date(q.at).toTimeString().slice(0, 5) + ' №' + (q.info.num || '') + ' ' + todayWhat(q.info, q.op), 'чака връзка', null); });
    S.qres.filter(function (r) { return r.level === 'err' && Date.now() - r.at < 864e5; }).forEach(function (r) {
      addTodayItem(box, '⚠️ №' + (r.info.num || '') + ' ' + todayWhat(r.info, r.op), (r.title || '') + ' ' + (r.detail || ''), null);
    });
    if (!ok) box.appendChild(el('div', 'muted', 'Няма връзка: показва само чакащите в телефона.'));
    list.forEach(function (x) {
      var what = x.act === 'статус' ? '→ ' + x.to : x.act === 'отмяна' ? '↩️ отмяна (' + x.from + ' → ' + x.to + ')' : x.act === 'проблем' ? '⚠️ ' + x.note : '❓ ' + x.note;
      var sub = x.proba ? 'проба' : '';
      if (x.act === 'статус' && !x.proba) {
        var m = String(x.mail || '').match(/(\d\d\.\d\d) (\d\d:\d\d)/);
        sub = x.undone ? 'отменено' : x.mail_sent ? 'мейлът до клиента е пратен' : m ? 'мейл до клиента в ' + m[2] : (x.mail ? 'мейлът вече беше пратен по-рано' : '');
      } else if (x.undone) sub = 'проба · отменено';
      addTodayItem(box, x.t + ' №' + x.n + ' ' + what, sub, x.can_undo ? x : null, x.undone);
    });
    if (!box.children.length) box.appendChild(el('div', 'muted', 'Днес още няма сканирани.'));
    setTodayCount(list);
  }
  function todayWhat(info, op) { return op === 'set' ? '→ ' + info.to : op === 'undo' ? 'отмяна' : op === 'problem' ? '⚠️ проблем' : '❓ въпрос'; }
  function addTodayItem(box, line, sub, undoItem, struck) {
    var it = el('div', 'it'), left = el('span', '', line);
    if (struck) left.style.textDecoration = 'line-through';
    if (sub) left.appendChild(el('i', '', sub));
    it.appendChild(left);
    if (undoItem) {
      var b = el('button', 'undo', 'Отмени');
      b.onclick = function () {
        if (!confirm('Да отменя ли №' + undoItem.n + ' → ' + undoItem.to + '?\nВръща се на „' + (undoItem.from || 'празно') + '“.')) return;
        b.disabled = true;
        api('undo', { sid: newSid(), target: undoItem.sid }, 30000).then(function (j) { beep(j.level === 'ok' ? 'undo' : 'err'); result(j); },
          function (e) { if (!(e && e.handled)) { b.disabled = false; alert('Няма връзка. Отмяната иска интернет.'); } });
      };
      it.appendChild(b);
    }
    box.appendChild(it);
  }
  $('todayBack').onclick = goHome;

  // ---------------------------------------------------------------- старт
  // Нова версия: приложение, оставено отворено с дни, иначе не я взима (браузърът проверява само при ново отваряне)
  var swReg = null, lastUpd = 0, newVer = false;
  var hadCtrl = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
  function checkUpdate() {
    if (!swReg || Date.now() - lastUpd < 1800000) return;   // най-много веднъж на 30 мин
    lastUpd = Date.now();
    try { swReg.update().catch(function () {}); } catch (e) {}
  }
  /** Новата версия е поела: презарежда само на началния екран и без чакащ запис. */
  function reloadIfNew() {
    if (!newVer || S.busy || counting) return false;
    newVer = false; location.reload(); return true;
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').then(function (r) { swReg = r; lastUpd = Date.now(); r.update(); }, function () {});
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadCtrl) { hadCtrl = true; return; }   // първото пускане: не е нова версия
      newVer = true;
      if (cur === 'scrHome' && document.activeElement !== $('manNum')) reloadIfNew();
    });
  }

  // ---------------------------------------------------------------- чертежът в картата (1.3.0)
  // Сървърът казва какво (c.dw): k = чертеж от Drive (иска се с op 'drw' и се пази в телефона), u = снимка от сайта,
  // g = правоъгълник/кръг по размера. Телефонът завърта по „вертикално/хоризонтално“ и обръща огледално по „вляво/вдясно“
  // (= страната на извивката): търси правата страна на чертежа и ако извивката е от другата страна, обръща.
  var DRW_CACHE = 'vip-drw', drwSig = '', drwGen = 0, drwPre = false;
  function drwReq(k) { return new Request('./drw/' + encodeURIComponent(k)); }
  function drwCached(k) {
    if (!window.caches) return Promise.resolve(null);
    return caches.open(DRW_CACHE).then(function (c) { return c.match(drwReq(k)); }).then(function (r) { return r ? r.blob() : null; })
      .catch(function () { return null; });
  }
  function drwFetch(k) {
    return api('drw', { k: k }, 30000).then(function (j) {
      if (j.level !== 'ok' || !j.b64) throw new Error(j.title || 'няма чертеж');
      var bin = atob(j.b64), a = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
      var blob = new Blob([a], { type: j.mime || 'image/jpeg' });
      if (window.caches) caches.open(DRW_CACHE).then(function (c) { return c.put(drwReq(k), new Response(blob)); }).catch(function () {});
      return blob;
    });
  }
  function drwBlob(k) { return drwCached(k).then(function (b) { return b || drwFetch(k); }); }
  /** Чертежите за поръчките в списъка: един по един във фон, докато сме на началния екран (после картата е веднага). */
  function drwPrefetch() {
    if (drwPre || !window.caches || !S.list) return;
    var keys = [];
    (S.list.items || []).forEach(function (i) { if (i.dw && i.dw.k && keys.indexOf(i.dw.k) < 0) keys.push(i.dw.k); });
    drwPre = true;
    var n = 0;
    (function next() {
      if (!keys.length || n >= 60 || cur !== 'scrHome' || document.hidden || !S.online) { drwPre = false; return; }
      var k = keys.shift();
      drwCached(k).then(function (b) {
        if (b) return next();
        n++;
        drwFetch(k).then(function () { setTimeout(next, 1500); }, function () { drwPre = false; });
      });
    })();
  }
  function dirWant(dir) {
    var d = String(dir || '');
    return { side: /вляво|ляво|(^|[^a-z])l([^a-z]|$)/i.test(d) ? 'L' : /вдясно|дясно|(^|[^a-z])r([^a-z]|$)/i.test(d) ? 'R' : '',
             rot: /хоризонт/i.test(d) ? 'h' : /вертикал/i.test(d) ? 'v' : '' };
  }
  /** Коя страна на чертежа е права (дълга непрекъсната вертикална линия): 'L', 'R', или '' (двете/никоя). */
  function straightSide(cv) {
    var W = cv.width, H = cv.height, d;
    try { d = cv.getContext('2d').getImageData(0, 0, W, H).data; } catch (e) { return ''; }
    var dark = function (x, y) { var i = (y * W + x) * 4; return d[i] + d[i + 1] + d[i + 2] < 480; };
    // съдържанието: първият и последният ред с тъмен пиксел
    var top = H, bot = 0, y, x;
    for (y = 0; y < H; y += 2) for (x = 0; x < W; x += 2) if (dark(x, y)) { if (y < top) top = y; if (y > bot) bot = y; break; }
    var need = Math.max(20, (bot - top) * 0.4), best = { L: 0, R: 0 };
    var edge = Math.max(2, Math.round(W * 0.025));   // пунктирът по самия ръб на някои файлове (POLUKRYG) не е част от формата
    for (x = edge; x < W - edge; x++) {
      var run = 0, gap = 0, mx = 0;
      for (y = top; y <= bot; y++) {
        if (dark(x, y) || dark(x - 1, y) || dark(x + 1, y)) { run += gap + 1; gap = 0; if (run > mx) mx = run; }
        else if (++gap > 2) { run = 0; gap = 0; }
      }
      if (mx >= need) { var side = x < W / 2 ? 'L' : 'R'; if (mx > best[side]) best[side] = mx; }
    }
    // двете страни прави (правоъгълник) или никоя (овал, кръг) → не се обръща
    if (best.L && !best.R) return 'L';
    if (best.R && !best.L) return 'R';
    return '';
  }
  /** Картинката → платно: завъртяна по „вертикално/хоризонтално“, огледална по „вляво/вдясно“. */
  function drwCanvas(img, dir, analyse) {
    var w = dirWant(dir), iw = img.naturalWidth, ih = img.naturalHeight, rot = (w.rot === 'h' && ih > iw * 1.15) || (w.rot === 'v' && iw > ih * 1.15);
    var sc = Math.min(1, 1400 / Math.max(iw, ih)), cw = Math.round(iw * sc), ch = Math.round(ih * sc);
    var cv = document.createElement('canvas'); cv.width = rot ? ch : cw; cv.height = rot ? cw : ch;
    var g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
    if (rot) { g.translate(cv.width, 0); g.rotate(Math.PI / 2); }
    g.drawImage(img, 0, 0, cw, ch);
    var flip = false;
    if (analyse && w.side) {
      var st = straightSide(cv);
      if (st) flip = (st === 'L' ? 'R' : 'L') !== w.side;   // извивката е срещу правата страна
    }
    if (!flip) return { cv: cv, flip: false, rot: rot };
    var cv2 = document.createElement('canvas'); cv2.width = cv.width; cv2.height = cv.height;
    var g2 = cv2.getContext('2d'); g2.translate(cv2.width, 0); g2.scale(-1, 1); g2.drawImage(cv, 0, 0);
    return { cv: cv2, flip: true, rot: rot };
  }
  function drwSvg(dw) {
    var w = +dw.w || 60, h = +dw.h || (dw.g === 'circle' ? w : 100), m = Math.max(w, h), W = 100 * w / m, H = 100 * h / m;
    var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '-3 -3 ' + (W + 6) + ' ' + (H + 6));
    var sh = document.createElementNS(ns, dw.g === 'circle' ? 'ellipse' : 'rect');
    if (dw.g === 'circle') { sh.setAttribute('cx', W / 2); sh.setAttribute('cy', H / 2); sh.setAttribute('rx', W / 2); sh.setAttribute('ry', H / 2); }
    else { sh.setAttribute('width', W); sh.setAttribute('height', H); }
    sh.setAttribute('fill', '#fff'); sh.setAttribute('stroke', '#222'); sh.setAttribute('stroke-width', '0.9');
    svg.appendChild(sh);
    return svg;
  }
  /** Малка картинка с удебелени линии: тънките линии на чертежа при смаляване изчезват. */
  function drwThick(cv) {
    var M = 360, sc = M / Math.max(cv.width, cv.height), w = Math.max(1, Math.round(cv.width * sc)), h = Math.max(1, Math.round(cv.height * sc));
    var t = document.createElement('canvas'); t.width = w; t.height = h;
    var g = t.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(cv, 0, 0, w, h);
    try {
      var im = g.getImageData(0, 0, w, h), d = im.data, ink = new Uint8Array(w * h), out = new Uint8Array(w * h), i, x, y, dx, dy, R = 3;
      for (i = 0; i < w * h; i++) ink[i] = d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] < 3 * 240 ? 1 : 0;   // всяка следа от линия
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) if (ink[y * w + x]) {   // удебеляване: пунктирът става плътна линия
        for (dy = -R; dy <= R; dy++) for (dx = -R; dx <= R; dx++) {
          var xx = x + dx, yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h) out[yy * w + xx] = 1;
        }
      }
      for (i = 0; i < w * h; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = out[i] ? 34 : 255; d[i * 4 + 3] = 255; }
      g.putImageData(im, 0, 0);
    } catch (e) {}
    var S2 = 120, k = S2 / Math.max(w, h), u = document.createElement('canvas');
    u.width = Math.max(1, Math.round(w * k)); u.height = Math.max(1, Math.round(h * k));
    u.getContext('2d').drawImage(t, 0, 0, u.width, u.height);
    return u.toDataURL('image/png');
  }
  /** Малката картинка в списъка: същата като в картата (завъртяна и обърната), пази се в паметта. */
  var THUMBS = {};
  function drwThumb(dw, dir) {
    var box = el('span', 'th');
    if (!dw) { box.classList.add('none'); return box; }
    if (dw.g) { box.appendChild(drwSvg(dw)); return box; }
    if (dw.u) { var p = el('img'); p.src = dw.u; p.alt = ''; p.onerror = function () { box.classList.add('none'); clear(box); }; box.appendChild(p); return box; }
    var sig = dw.k + '|' + (dir || '');
    var show = function (url, flip) { clear(box); var im = el('img'); im.src = url; im.alt = ''; box.appendChild(im); box.classList.toggle('flip', !!flip); };
    if (THUMBS[sig]) { show(THUMBS[sig].url, THUMBS[sig].flip); return box; }
    drwBlob(dw.k).then(function (b) {
      var src = URL.createObjectURL(b), img = new Image();
      img.onload = function () {
        var out = null;
        try { out = drwCanvas(img, dir, true); } catch (e) {}
        var url = src, flip = false;
        if (out) { url = drwThick(out.cv); flip = out.flip; }   // смалено и с удебелени линии
        THUMBS[sig] = { url: url, flip: flip }; show(url, flip);
        if (url !== src) URL.revokeObjectURL(src);
      };
      img.src = src;
    }, function () {});
    return box;
  }
  var drwFullSrc = null, drwMiniEl = null;
  function miniEl() { return drwMiniEl || (drwMiniEl = $('drwMini')); }   // по име не се намира, щом редовете се изчистят
  function drwMini(node, flip) {   // горе вдясно в лентата: същата картинка, малка
    var m = miniEl(); clear(m);
    m.hidden = !node; m.classList.toggle('flip', !!flip);
    if (node) m.appendChild(node);
  }
  function drwShow(c) {
    var dw = c && !c.test ? c.dw : null, box = $('cardDrw'), sig = dw ? JSON.stringify(dw) + '|' + (c.dir || '') : '';
    if (sig === drwSig && sig) return;   // същото (сървърът потвърди бързата карта): без мигане
    drwFullClose();
    drwSig = sig; drwFullSrc = null;
    var gen = ++drwGen, inner = $('drwIn');
    clear(inner); $('drwFlip').hidden = true; drwMini(null);
    if (!dw) { box.hidden = true; return; }
    box.hidden = false;
    $('drwTag').textContent = dw.t || '';
    $('drwTag').className = 'tag' + (dw.o ? ' o' : '');
    $('dfNum').textContent = '№' + c.num + ' · ' + c.mon;
    $('dfProd').textContent = String(c.product || '').split(/\s*\/\s*|,\s*(?=с LED|БЕЗ|без)/)[0].slice(0, 60);
    $('dfNote').textContent = dw.t || '';
    if (dw.g) { inner.appendChild(drwSvg(dw)); drwMini(drwSvg(dw)); drwFullSrc = { svg: dw }; return; }
    var put = function (src, analyse, revoke) {
      var img = new Image();
      img.onload = function () {
        if (gen !== drwGen) return;
        var out;
        try { out = drwCanvas(img, c.dir, analyse); } catch (e) { out = null; }
        clear(inner);
        if (out) {
          var url = out.cv.toDataURL('image/jpeg', 0.9), im = el('img'); im.src = url; im.alt = 'Чертеж';
          inner.appendChild(im); drwFullSrc = { url: url };
          var mi = el('img'); mi.src = drwThick(out.cv); mi.alt = ''; drwMini(mi, out.flip);
          $('drwFlip').hidden = !out.flip;
          if (out.flip) $('dfNote').textContent = (dw.t || '') + ' · ↔ обърнато огледално по посоката';
        } else { img.alt = 'Чертеж'; inner.appendChild(img); drwFullSrc = { url: src }; var mi2 = el('img'); mi2.src = src; drwMini(mi2); }
        if (revoke) setTimeout(function () { URL.revokeObjectURL(src); }, 1000);
      };
      img.onerror = function () { if (gen === drwGen) { clear(inner); inner.appendChild(el('div', 'drwMsg', 'Картинката не се отвори.')); } };
      img.src = src;
    };
    if (dw.u) {   // снимката от сайта: както е (без платно: сайтът е друг адрес)
      var ph = el('img'); ph.src = dw.u; ph.alt = 'Снимка от сайта';
      ph.onerror = function () { if (gen === drwGen) { clear(inner); inner.appendChild(el('div', 'drwMsg', 'Снимката ще се види, щом има интернет.')); } };
      inner.appendChild(ph); drwFullSrc = { url: dw.u };
      var pm = el('img'); pm.src = dw.u; pm.alt = ''; pm.onerror = function () { if (gen === drwGen) drwMini(null); }; drwMini(pm); return;
    }
    inner.appendChild(el('div', 'drwMsg', 'чертежът се зарежда…'));
    drwBlob(dw.k).then(function (b) { if (gen === drwGen) put(URL.createObjectURL(b), true, true); },
      function () { if (gen === drwGen) { clear(inner); inner.appendChild(el('div', 'drwMsg', S.online ? 'Чертежът не се зареди.' : 'Чертежът ще се види, щом има интернет.')); } });
  }
  function drwFullOpen() {
    if (!drwFullSrc) return;
    var pic = $('dfPic'); clear(pic);
    if (drwFullSrc.svg) pic.appendChild(drwSvg(drwFullSrc.svg));
    else { var im = el('img'); im.src = drwFullSrc.url; im.alt = 'Чертеж'; pic.appendChild(im); }
    $('drwFull').hidden = false;
  }
  function drwFullClose() { $('drwFull').hidden = true; clear($('dfPic')); }
  // сянка над закрепените бутони само когато са закрепени (мястото им в картата е под екрана)
  if (window.IntersectionObserver) new IntersectionObserver(function (en) {
    $('cardAct').classList.toggle('stuck', !en[0].isIntersecting && en[0].boundingClientRect.top > 0);
  }).observe($('actEnd'));
  $('cardDrw').onclick = drwFullOpen;
  miniEl().onclick = function (e) { e.stopPropagation(); drwFullOpen(); };
  $('dfClose').onclick = drwFullClose;

  window.addEventListener('hashchange', function () { if (parseLink(location.hash)) boot(); });
  boot();
})();
