/* ВИП Скенер 1.6.0: приложението на телефона за производството на ВИП Огледала.
   В този код няма ключове, адреси на сървъри и данни. Адресът и личният код идват от личния линк (след #).
   Всичко от сървъра се показва като текст (textContent), никога като HTML. */
(function () {
  'use strict';
  var VERSION = '1.6.0';   // 1.1.0 (13.12): всяко сканиране отива в „Дневник“; 1.2.0: картата веднага от телефона, търсене без месец; 1.2.1: „Назад“ на телефона; 1.2.2: снимката 1:1 с екрана; 1.3.0: чертежът в картата; 1.3.1: „Смени на …“ в цвета на статуса; 1.3.2: снимка и при „Опаковано“; 1.3.3: големият долен бутон отваря камерата, докато няма снимка; 1.4.0 (23.12): второ сканиране веднага след запис дава следващия статус (до 60 сек: с две натискания), другите огледала от поръчката са бутони, „← Назад“ горе и долу; 1.5.0 (26.12): рамките: „Готови рамки: сканирай поред“, готова ли е рамката при приемане и в картата
  var LS = 'vipska.';
  var MONTHS = ['ЯНУАРИ', 'ФЕВРУАРИ', 'МАРТ', 'АПРИЛ', 'МАЙ', 'ЮНИ', 'ЮЛИ', 'АВГУСТ', 'СЕПТЕМВРИ', 'ОКТОМВРИ', 'НОЕМВРИ', 'ДЕКЕМВРИ'];
  var TEST_CODE = '0000000000';
  var COUNT_MS = 15000;
  var GUARD_MIN = 30;
  var $ = function (id) { return document.getElementById(id); };
  var S = { server: '', key: '', name: '', mode: '', list: null, queue: [], qres: [], card: null, target: '', skip: false,
            photo: '', online: navigator.onLine, busy: false, deferredInstall: null, jq: [] };

  /** 1.4.0: страницата и кодът са от различни версии (обновяване по средата) → взима ги наново, вместо да остане празен екран. */
  if (document.documentElement.getAttribute('data-v') !== VERSION) {
    var mix = 9;
    try { mix = Number(sessionStorage.getItem('vipska.mix') || 0); sessionStorage.setItem('vipska.mix', String(mix + 1)); } catch (e) {}
    var mt = $('gateTitle'), mg = $('scrGate');
    if (mg) mg.hidden = false;
    if (mt) mt.textContent = mix < 4 ? 'Приложението се обновява…' : 'Затвори приложението и го отвори пак след 10 минути';
    if (mix < 4) setTimeout(function () {
      var drop = navigator.serviceWorker ? navigator.serviceWorker.getRegistration().then(function (r) { return r && r.unregister(); }) : Promise.resolve();
      drop.then(function () { return window.caches ? caches.keys() : []; })
        .then(function (k) { return Promise.all(k.filter(function (x) { return x.indexOf('vip-skaner-') === 0; }).map(function (x) { return caches.delete(x); })); })
        .then(function () { return Promise.all(['./', 'index.html', 'app.js', 'style.css'].map(function (u) { return fetch(u, { cache: 'reload' }); })); })
        .catch(function () {}).then(function () { location.reload(); });
    }, mix ? 5000 : 200);
    return;
  }
  try { sessionStorage.removeItem('vipska.mix'); } catch (e) {}

  // ---------------------------------------------------------------- памет на телефона
  function lsGet(k, def) { try { var v = localStorage.getItem(LS + k); return v === null ? def : JSON.parse(v); } catch (e) { return def; } }
  function lsSet(k, v) { try { localStorage.setItem(LS + k, JSON.stringify(v)); return true; } catch (e) { return false; } }   // false = пълна памет
  function load() {
    S.server = lsGet('server', ''); S.key = lsGet('key', ''); S.name = lsGet('name', ''); S.mode = lsGet('mode', '');
    S.list = lsGet('list', null); S.queue = lsGet('queue', []); S.qres = lsGet('qres', []); S.jq = lsGet('jq', []); S.shift = lsGet('shift', null);
  }
  function wipe(all) {
    // 1.4.0: чакащите записи (със снимките) остават в телефона и тръгват, щом достъпът се върне (досега се губеха)
    ['list'].concat(all ? ['server', 'key', 'name', 'mode'] : []).forEach(function (k) { localStorage.removeItem(LS + k); });
    S.list = null;
    lastRefresh = 0;   // списъкът да се зареди веднага (иначе до 60 сек празен след ново активиране)
    if (all) { S.server = ''; S.key = ''; S.name = ''; S.mode = ''; S.jq = []; localStorage.removeItem(LS + 'jq'); setShift(null); }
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
  /** 1.5.0: стикерът на рамката: същият код с месец + 20 (първа рамка) или + 40 (втора, „на две части“) → { code: кодът на огледалото, part, p } или null. */
  function parseFrame(c) {
    var m = /^(\d)(\d{2})(\d{6})(\d)$/.exec(c || '');
    if (!m || luhn(c.slice(0, 9)) !== m[4]) return null;
    var mm = Number(m[2]), part = mm > 40 && mm <= 52 ? 2 : mm > 20 && mm <= 32 ? 1 : 0;
    if (!part) return null;
    var body = m[1] + ('0' + (mm - 20 * part)).slice(-2) + m[3], code = body + luhn(body), p = parseCode(code);
    return p ? { code: code, part: part, p: p } : null;
  }
  /** 1.5.0: рамките на огледало (карта или ред от списъка): { n: колко трябват, ok: колко са готови, parts, by, at, x: стикерът ѝ е без баркод и никой не я е отбелязал }.
      Отбелязаните в телефона, които още чакат да се запишат, се броят. null = без LED или сървърът не знае: нищо не се показва. */
  function frState(x) {
    var fr = x && x.fr; if (!fr || !fr.n) return null;
    var key = (x.sheet || x.s) + '|' + (x.num || x.n), parts = {}, mine = false;
    String(fr.p || '').split('').forEach(function (k) { parts[k] = 1; });
    S.queue.map(function (q) { return q.op === 'frame' && q.info; }).concat(S.busyOp === 'frame' ? S.busyInfo : null).forEach(function (i) {
      if (i && infoKey(i) === key && i.part <= fr.n && !parts[i.part]) { parts[i.part] = 1; mine = true; }
    });
    // o: готова е била, но после офисът е сменил продукта, посоката или LED: не се брои, докато не се провери
    var old = String(fr.o || '').split('').some(function (k) { return k && !parts[k]; });
    return { n: fr.n, two: twoPart(x.product || x.lb), ok: Object.keys(parts).length, parts: parts, old: old, x: !!fr.x && !old && !Object.keys(parts).length, by: mine ? S.name : fr.by || '', at: mine ? 'сега' : fr.at || '' };
  }
  function frReady(f) { return !f || f.ok >= f.n; }
  function frMiss(f) { return !f.parts[1] ? 1 : 2; }   // коя рамка да се отбележи, когато няма баркод
  /** Текстът на лентата: готова / още не / 1 от 2. */
  function frCls(f) { return f.x ? 'g' : frReady(f) ? 'y' : 'n'; }
  function frText(f) { return f.x ? (f.two ? 'РАМКИ БЕЗ БАРКОД: ВИЖ ГИ' : 'РАМКА БЕЗ БАРКОД: ВИЖ Я') : f.old ? 'ПРОВЕРИ РАМКАТА' : frReady(f) ? (f.two ? 'И ДВЕТЕ РАМКИ СА ГОТОВИ' : 'РАМКАТА Е ГОТОВА') : f.ok ? 'ГОТОВА Е 1 ОТ 2 РАМКИ' : f.two ? 'ДВЕТЕ РАМКИ ОЩЕ НЕ СА ГОТОВИ' : 'РАМКАТА ОЩЕ НЕ Е ГОТОВА'; }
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
  var SCREENS = ['scrGate', 'scrHome', 'scrCard', 'scrIssue', 'scrShot', 'scrRes', 'scrToday', 'scrHelp', 'scrCrew', 'scrMgr', 'scrMord', 'scrMper', 'scrWork'];
  var cur = '';
  function show(id) {
    if (id !== 'scrHome') hushMsgOff();
    if (id === 'scrHome') rootCard = null; else { S.findNum = ''; $('missBox').hidden = true; if (S.bulk) bulkOff(); }
    SCREENS.forEach(function (s) { $(s).hidden = s !== id; });
    if (id !== 'scrCard') { drwFullClose(); $('leaveBox').hidden = true; }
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
    var inner = cur !== 'scrHome' && cur !== 'scrGate' && cur !== '' || cur === 'scrHome' && (!!S.bulk || !$('missBox').hidden);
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
  /** Същото като бутона „← Назад“ на екрана; броенето спира, нищо не се записва. */
  function backStep() {
    if (!$('leaveBox').hidden) $('leaveBox').hidden = true;   // „Назад“ на телефона: остава на картата
    else if (!$('missBox').hidden) missClose();
    else if (S.bulk && cur === 'scrHome') bulkEnd();
    else if (cur === 'scrShot') $('shotBack').click();
    else if (cur === 'scrIssue') $('issueBack').click();
    else if (cur === 'scrCard') { if (!$('drwFull').hidden) drwFullClose(); else cardBack(); }
    else if (cur === 'scrRes') { clearTimeout(resTimer); goHome(); }
    else if (cur === 'scrToday' || cur === 'scrHelp' || cur === 'scrCrew' || cur === 'scrMgr') goHome();
    else if (cur === 'scrMord' || cur === 'scrMper') mgrBack();
    else if (cur === 'scrWork') { if (S.mgr) mperOpen(WK.who); else openCrew(); }
  }
  $('topBack').onclick = function () { backStep(); };   // и докато се записва: записът продължава отзад
  function renderTop() {
    // 1.4.0: „← Назад“ горе вляво на всеки вътрешен екран (същото като „Назад“ на телефона); от друго огледало на поръчката връща към сканираното
    var inner = /^(scrCard|scrIssue|scrToday|scrHelp|scrRes|scrCrew|scrMgr|scrMord|scrMper|scrWork)$/.test(cur) || cur === 'scrHome' && !!S.bulk;
    $('topBack').hidden = !inner; $('topName').hidden = inner;
    $('topBack').textContent = '← Назад' + (cur === 'scrCard' && rootCard ? ' към №' + rootCard.card.num : '');
    var t = S.name ? S.name + ' · ' : '';
    t += S.online ? '✓ онлайн' : '⚠ без връзка';
    $('topInfo').textContent = S.key ? t : '';
    $('hello').textContent = 'Здравей, ' + S.name + '!'; $('hello').hidden = !(S.key && S.name) || !!S.bulk;
    var sh = S.shift; $('shiftAt').hidden = !(sh && sh.st === 'open' && sh.at) || !!S.bulk; $('shiftAt').textContent = sh && sh.at ? 'Започна смяната в ' + sh.at : '';   // 1.6.0
    lateShow($('lateN'), $('shiftAt').hidden ? null : S.late); dayBtns();
    // 1.3.0: поздрав на началния екран
    $('probaBar').hidden = !(S.key && S.mode === 'proba');
    // 1.4.0: какво става отзад: чакащи записи, запис в ход (човекът вече е на друг екран), току-що записано
    var n = S.queue.length, bg = S.busy && S.card !== S.busyCard || S.busy && cur !== 'scrCard' && cur !== 'scrIssue', qt = '';
    if (n) qt = '⏳ ' + n + (n === 1 ? ' сканиране чака' : ' сканирания чакат') + (S.online ? (n === 1 ? ' да се запише' : ' да се запишат') : ' връзка') +
                (S.memFull ? ' · ПАМЕТТА Е ПЪЛНА: не затваряй приложението, докато не тръгнат' : '');
    else if (bg) qt = '⏳ №' + ((S.busyInfo || {}).num || '') + ' се записва…';
    else if (S.note) qt = S.note;
    $('queueBar').hidden = !qt; $('queueBar').textContent = qt;
    var bad = missList();
    $('badBar').hidden = !(bad.length && S.key && cur === 'scrHome' && !S.bulk);
    $('badBar').textContent = bad.length === 1 ? '⚠️ №' + ((bad[0].info || {}).num || '') + ' НЕ Е ЗАПИСАНО. Натисни тук.' : '⚠️ ' + bad.length + ' НЕ СА ЗАПИСАНИ. Натисни тук.';
  }

  $('badBar').onclick = function () { missOpen(missList()[0]); };

  // ---------------------------------------------------------------- „НЕ СЕ ЗАПИСА“: прозорец какво да се направи (1.4.0, 24.12)
  // Отказан запис не изчезва: прозорецът казва с прости думи какво да се повтори, червената лента стои, докато огледалото не бъде
  // отбелязано наистина (или работникът натисне „Разбрах“, когато няма какво да сканира). Не прекъсва картата и приемането: излиза на началния екран.
  var missShown = {}, missCur = null;
  function missList() { return S.qres.filter(function (r) { return r.level === 'err' && !r.fixed && Date.now() - r.at < 6048e5; }).reverse(); }
  function pastSt(st, to) { return /^(Товарителница|Завършено)$/.test(st || '') || RANK[st] !== undefined && RANK[to] !== undefined && RANK[st] >= RANK[to]; }
  /** Какво да направи работникът: { title, why, steps, scan }. scan = трябва ново сканиране; иначе само „Разбрах“. */
  function missHelp(r) {
    var i = r.info || {}, n = '№' + (i.num || ''), to = String(i.to || '').toUpperCase(), t = String(r.title || ''), mon = monLabel(i.sheet || '');
    var again = ['Иди при огледало ' + n + (mon ? ' (' + mon + ')' : '') + '.', 'Сканирай стикера му пак.'];
    var press = needPhotoFor('', i.to) ? 'Снимай го и натисни „ОТБЕЛЯЗВАМ ' + to + '“.' : 'Натисни „ОТБЕЛЯЗВАМ ' + to + '“.';
    if (r.op === 'problem' || r.op === 'question') return { title: 'ОФИСЪТ НЕ ВИДЯ ' + (r.op === 'problem' ? 'ПРОБЛЕМА' : 'ВЪПРОСА') + ' ЗА ' + n, why: 'Съобщението ти не стигна до офиса.',
      steps: again.concat(['Натисни „' + (r.op === 'problem' ? 'Има проблем' : 'Въпрос към офиса') + '“ и го изпрати пак.']), scan: true };
    if (r.op === 'frame') {   // 1.5.0
      var ft = 'РАМКАТА НА ' + n + ' НЕ Е ОТБЕЛЯЗАНА';
      if (/ОТКАЗАНА/.test(t)) return { title: n + ' Е ОТКАЗАНА', why: 'Клиентът се е отказал. Рамката не е отбелязана.', steps: ['Не работи повече по ' + n + '.', 'Остави рамката настрана.', 'Кажи на офиса, че е при теб.'] };
      if (/ОФИСЪТ ПРОМЕНИ/.test(t)) return { title: ft, why: 'Офисът е сменил нещо по тази поръчка.', steps: ['Сканирай рамката на ' + n + ' от началния екран.', 'Прочети жълтото поле: какво е сменено.', 'Рамката такава ли е? Натисни „РАМКАТА Е ГОТОВА“.', 'Не е такава? Натисни „Въпрос към офиса“.'], scan: true };
      if (/БЕЗ LED/.test(t)) return { title: ft, why: 'В таблицата огледалото е без LED.', steps: ['Кажи на офиса: „' + n + (mon ? ', ' + mon : '') + ' има рамка с LED“.'] };
      if (/СТАР МЕСЕЦ|НЕ СЕ ПРОМЕНЯ|НЯМА Я|НЯМА ЛИСТ|НЯМА ТАКЪВ МЕСЕЦ|МАСТЕРЪТ/.test(t)) return { title: ft, why: 'Телефонът не може да я отбележи.', steps: ['Кажи на офиса: „Рамката на ' + n + (mon ? ', ' + mon : '') + ' е готова“.'] };
      return { title: ft, why: 'Таблицата не го прие.', steps: ['Натисни „Готови рамки: сканирай поред“.', 'Сканирай рамката на ' + n + ' пак.', 'Ако пак не стане, кажи на офиса.'], scan: true };
    }
    var head = n + ' НЕ СТАНА „' + to + '“';
    if (/ОТКАЗАНА/.test(t)) return { title: n + ' Е ОТКАЗАНА', why: 'Клиентът се е отказал. Нищо не е записано.', steps: ['Не работи повече по ' + n + '.', 'Остави огледалото настрана.', 'Кажи на офиса, че е при теб.'] };
    if (/СТАР МЕСЕЦ|НЕ СЕ ПРОМЕНЯ|НЕПОЗВОЛЕН|НАЗАД НЕ МОЖЕ|НЯМА Я|НЯМА ЛИСТ|НЯМА ТАКЪВ МЕСЕЦ|МАСТЕРЪТ|ДРУГ ЛИСТ/.test(t)) return { title: head, why: 'Телефонът не може да смени този статус. Може само офисът.', steps: ['Кажи на офиса: „' + n + (mon ? ', ' + mon : '') + ' е ' + to + '“.'] };
    if (/ОФИСЪТ ПРОМЕНИ/.test(t)) return { title: head, why: 'Офисът е сменил нещо по тази поръчка.', steps: again.concat(['Прочети жълтото поле: какво е сменено.', 'Огледалото такова ли е? ' + press, 'Не е такова? Натисни „Въпрос към офиса“.']), scan: true };
    if (/СТАТУСЪТ Е СМЕНЕН/.test(t)) return { title: head, why: 'Някой друг е сменил статуса преди теб' + (r.now ? ': сега е „' + r.now + '“.' : '.'), steps: again.concat(['Виж какво пише на големия бутон. Вярно ли е? Натисни го.']), scan: true };
    if (/СНИМКА/.test(t)) return { title: head, why: 'Снимката липсва.', steps: again.concat([press]), scan: true };
    return { title: head, why: 'Таблицата не го прие.', steps: again.concat([press, 'Ако пак не стане, кажи на офиса.']), scan: true };
  }
  function missOpen(r) {
    if (!r) return;
    missCur = r; missShown[r.sid] = 1;
    var h = missHelp(r), d = new Date(r.at), day = d.toDateString() === new Date().toDateString() ? '' : ('0' + d.getDate()).slice(-2) + '.' + ('0' + (d.getMonth() + 1)).slice(-2) + ' ';
    $('missTitle').textContent = '⚠️ ' + h.title;
    $('missWhy').textContent = (r.op === 'set' ? 'Сканира го ' : r.op === 'frame' ? 'Отбеляза я ' : 'Прати го ') + (day ? 'на ' : 'в ') + day + d.toTimeString().slice(0, 5) + '. ' + h.why;
    var ol = $('missSteps'); clear(ol); h.steps.forEach(function (s) { ol.appendChild(el('li', '', s)); });
    var more = missList().length - 1;
    $('missMore').hidden = more < 1; $('missMore').textContent = more === 1 ? 'После има още 1 такова.' : 'После има още ' + more + ' такива.';
    $('missGo').textContent = h.scan ? '📷 ОТИВАМ ДА ГО СКАНИРАМ' : 'РАЗБРАХ';
    $('missLater').hidden = !h.scan;
    $('missBox').hidden = false;
    if (cur === 'scrHome') stopCamera();
    beep('err'); syncTrap();
  }
  function missClose() { $('missBox').hidden = true; missCur = null; renderTop(); syncTrap(); if (cur === 'scrHome') startCamera(); }
  /** Първото, за което още не е питано; веднъж на отваряне на приложението (после стои червената лента). */
  function missAsk() {
    if (cur !== 'scrHome' || S.bulk || S.lock || !$('missBox').hidden || !S.key) return;
    var m = missList().filter(function (r) { return !missShown[r.sid]; })[0];
    if (m) missOpen(m);
  }
  /** Огледалото вече е на този статус (или по-напред): няма какво да се повтаря. */
  function missFix(test) {
    var ch = false;
    S.qres.forEach(function (r) { if (r.level === 'err' && !r.fixed && test(r)) { r.fixed = 1; ch = true; } });
    if (!ch) return;
    lsSet('qres', S.qres);
    if (missCur && missCur.fixed) missClose(); else renderTop();
  }
  $('missGo').onclick = function () {
    var r = missCur; if (!r) return;
    if (!missHelp(r).scan) { r.fixed = 1; lsSet('qres', S.qres); missClose(); missAsk(); return; }
    missClose();
    if (cur !== 'scrHome') goHome();
    S.findNum = '№' + r.info.num + (r.op === 'frame' ? ' (на РАМКАТА)' : ''); findMsg();
  };
  $('missLater').onclick = function () { missClose(); };
  /** Надписът на камерата казва кое огледало се търси. */
  function findMsg() { if (!S.findNum || cur !== 'scrHome') return; var m = $('camMsg'); clearTimeout(msgTimer); m.className = 'camMsg say'; m.textContent = 'Сега сканирай стикера на ' + S.findNum; }
  var noteTimer = null;
  function note(t) { S.note = t; renderTop(); clearTimeout(noteTimer); noteTimer = setTimeout(function () { S.note = ''; renderTop(); }, 5000); }

  // ---------------------------------------------------------------- сървърът
  function NetErr(msg) { this.message = msg; this.net = true; }
  function api(op, data, timeoutMs) {
    var url = serverUrl(S.server);
    if (!url) return Promise.reject(new NetErr('няма адрес'));
    var body = { kind: 'app', op: op, key: S.key, v: VERSION, now: Date.now() };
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
    if (j.level !== 'blocked' && S.blocked) { S.blocked = 0; setTimeout(flushQueue, 50); }   // достъпът е върнат: чакащите тръгват веднага
    if (j.name && j.name !== S.name) { S.name = j.name; lsSet('name', j.name); }
    if (j.mode && j.mode !== S.mode) { S.mode = j.mode; lsSet('mode', j.mode); }
    if (j.level === 'blocked') {
      wipe(!!j.revoked); S.blocked = Date.now();
      gateBlocked(j);
      throw { handled: true };
    }
    var keep = false;   // отговор след края, а поръчката е отворена: довършва се (до 10 мин), после затваря таймерът
    if (j.shift && j.shift.st === 'after' && S.shift && S.shift.st === 'open' && (S.bulk || /^(scrCard|scrShot|scrIssue)$/.test(cur))) {
      S.shift.off = j.shift.now - Date.now(); keep = !locked(GRACE);
    }
    if (keep && j.level === 'shift') throw { handled: true };
    if (j.name && !keep) setShift(j.shift);
    if (j.level === 'shift') { S.hold = Date.now(); lockShow(j.shift.st); if (j.shift.st === 'after' && cur === 'scrGate') dayPaint($('gateDay'), j.day, true); throw { handled: true }; }
    if (S.lock && !locked()) { unlock(); setTimeout(goHome, 0); }
    renderTop();
  }

  // ---------------------------------------------------------------- 1.6.0 (28.12): работно време
  // „С карта“: приложението работи от сканирането на личната карта до края на работния ден. Решава сървърът; тук е само екранът.
  var GRACE = 600000;   // започнатото преди края се довършва до 10 мин
  function setShift(s) {
    if (s) s.off = s.now - Date.now();   // разликата с часа на сървъра
    S.shift = s || null;
    if (s) lsSet('shift', s); else localStorage.removeItem(LS + 'shift');
  }
  function locked(extra) { var s = S.shift; return !!s && (s.st !== 'open' || Date.now() + s.off >= s.until + (extra || 0)); }
  function unlock() { S.lock = ''; S.hold = 0; document.body.classList.remove('lock'); }
  /** st: card = камерата за картата; wait = пита сървъра; early / after / weekend / net = само текст. */
  function lockShow(st) {
    if (S.lock === st && (st === 'card' ? cur === 'scrHome' : cur === 'scrGate')) return;
    if (S.bulk) bulkOff();
    clearTimeout(resTimer);
    S.lock = st; S.list = null; localStorage.removeItem(LS + 'list');   // извън работното време поръчките не стоят в телефона
    document.body.classList.add('lock');
    if (st === 'card') {
      $('lockT').textContent = (new Date().getHours() < 10 ? 'Добро утро, ' : 'Добър ден, ') + S.name + '!';
      show('scrHome');
      return;
    }
    var n = S.queue.length, again = { t: 'Опитай пак', f: function () { goHome(); } };
    gate(st === 'wait' ? { title: 'Момент…' } :
         st === 'net' ? { title: 'НЯМА ВРЪЗКА', text: 'Провери интернета и опитай пак.', b1: again } :
         st === 'early' ? { title: 'Още е рано', text: 'Личният баркод се сканира от ' + ((S.shift && S.shift.from) || '07:30') + '.', b1: again } :
         st === 'weekend' ? { title: 'Почивен ден', text: 'Приложението работи от понеделник до петък.', b1: again, note: 'На работа ли си? Кажи на офиса, оттам ще те пуснат.' } :
         { title: 'Работният ден приключи', text: n ? 'Още ' + (n === 1 ? '1 запис чака' : n + ' записа чакат') + ' да се изпратят. Остави приложението отворено, докато има интернет.' : 'Всичко, което си отбелязал, е записано. До утре!',
           b1: again, note: 'Оставаш по-дълго? Кажи на офиса да ти удължи времето.' });
  }
  function lockCheck() {
    api('hello', {}, 25000).then(function (j) { if (j.level === 'update') return askUpdate(j); takeHello(j); }).catch(function (e) {
      if (e && e.handled || S.lock !== 'wait') return;
      lockShow(S.shift && S.shift.st === 'open' && new Date(S.shift.until).toDateString() === new Date().toDateString() ? 'after' : 'net');
    });
  }
  function takeHello(j) {
    if (j.list) { S.list = j.list; lsSet('list', j.list); lastRefresh = Date.now(); }
    S.crew = !!j.has_crew; S.mgr = !!j.mgr; S.late = j.late || null; renderTop();
    if (j.today) setTodayCount(j.today);
  }
  var lockBusy = false, lockT = 0;
  function lockSay(t) { var m = $('camMsg'); clearTimeout(msgTimer); m.className = 'camMsg say'; m.textContent = t; }
  /** Пред камерата е баркод, докато се чака картата. */
  function lockCode(code) {
    if (lockBusy || Date.now() - lockT < 2500) return;
    lockT = Date.now(); idleArm();
    if (!/^777\d{7}$/.test(code)) { beep('err'); lockSay('Това не е личен баркод.'); return; }
    lockBusy = true; beep('scan'); lockSay('Проверява баркода…');
    api('start', { code: code }, 25000).then(function (j) {
      lockBusy = false; lockT = Date.now();
      if (j.level === 'update') return askUpdate(j);
      if (j.level === 'ok') { beep('ok'); hush(code, 60000); hushMsgOff(); takeHello(j); return; }   // отваря се от meta()
      beep('err'); lockSay((j.title || 'НЕ СТАНА') + '. ' + (j.detail || ''));
    }).catch(function (e) { lockBusy = false; lockT = Date.now(); if (e && e.handled) return; beep('err'); lockSay('Няма връзка. Провери интернета и сканирай пак.'); });
  }
  var lockPoll = 0;
  setInterval(function () {
    if (document.hidden || !S.key) return;
    if (S.lock === 'card') { if (++lockPoll % 3 === 0 && !lockBusy) lockCheck(); return; }   // Ива може да го е пуснала
    if (S.lock) { if (++lockPoll % 30 === 0) lockCheck(); return; }
    if (!S.busy && locked(S.bulk || /^(scrCard|scrShot|scrIssue)$/.test(cur) ? GRACE : 0)) goHome();
  }, 10000);

  // „Кой е на работа“: само при хората без ограничение
  function openCrew() {
    show('scrCrew');
    var box = $('crewList'); clear(box); box.appendChild(el('div', 'muted', 'Зарежда…'));
    api('crew', {}, 20000).then(function (j) { crewPaint(j.crew || []); }, function (e) { if (!(e && e.handled)) { clear(box); box.appendChild(el('div', 'muted', 'Няма връзка.')); } });
  }
  function crewPaint(list, box) {
    box = box || $('crewList'); clear(box);
    list.forEach(function (p) {
      var r = el('div', 'cr'), a = el('div'), b = el('button', 'b ' + (p.st === 'open' ? 'bg' : 'bk'), p.st === 'open' ? 'Удължи' : 'Пусни');
      a.appendChild(el('b', '', p.n));
      a.appendChild(el('i', '', p.at ? (p.by ? 'пуснат от ' + p.by : 'дойде') + ' ' + p.at + ' · ' + (p.st === 'open' ? 'до ' : 'приключи ') + p.until : p.st === 'weekend' ? 'почивен ден' : 'не е сканирал'));
      b.onclick = function () {
        b.disabled = true;
        api('allow', { who: p.n, had: p.ms }, 25000).then(function (j) { beep(j.crew ? 'ok' : 'err'); if (j.crew) crewPaint(j.crew, box); else { b.disabled = false; alert(j.title || 'Не стана. Опитай пак.'); } },
          function (e) { if (!(e && e.handled)) { b.disabled = false; alert('Няма връзка. Опитай пак.'); } });
      };
      r.appendChild(a); r.appendChild(b); box.appendChild(r);
      if (p.owed || (p.plan || []).length) { var w = el('button', 'b vh wide', '📅 За отработване ' + p.owed + ' мин: ' + (p.plan.length ? planTxt(p.plan) : 'избери ден')); w.onclick = function () { workOpen(p.n); }; box.appendChild(w); }
    });
    if (!list.length) box.appendChild(el('div', 'muted', 'Няма хора с личен баркод.'));
  }
  // ---------------------------------------------------------------- 1.6.0 (28.12): „Управление“ (собственикът)
  var MG = { back: 0, f: '', items: null, crew: [], y: 0, gen: 0, ord: 0 };
  function stCls(s) { return ({ 'Налично': 'sNal', 'Готово': 'sGot', 'Опаковано': 'sOpk' })[s] || ''; }
  function mgWho(m) { return m.src === 'скенер' ? 'скенерът' : (m.who || 'в таблицата') + (m.src === 'на ръка' && m.who ? ', в таблицата' : m.src === 'управление' ? ', от управлението' : ''); }
  function mgFail(box, e, again) {
    if (e && e.handled) return;
    clear(box); box.appendChild(el('div', 'muted', 'Няма връзка.'));
    var b = el('button', 'b bk big', 'Опитай пак'); b.onclick = again; box.appendChild(b);
  }
  function openMgr() {
    var sel = $('mgMonth');
    if (!sel.options.length) lastMonths(6).slice().sort(function (a, b) { return ymOf(a) < ymOf(b) ? 1 : -1; }).forEach(function (s) { var o = el('option', '', monLabel(s).split(' ')[0]); o.value = ymOf(s); sel.appendChild(o); });
    MG.f = ''; show('scrMgr'); mgrLoad();
  }
  function mgrBack() { show('scrMgr'); mgrPaint(); window.scrollTo(0, MG.y); if (MG.dirty) mgrLoad(true); }
  function mgrLoad(quiet) {
    var gen = ++MG.gen; MG.dirty = false;
    if (!quiet) { MG.items = null; mgrPaint(); }
    api('mlist', { back: MG.back }, 40000).then(function (j) {
      if (gen !== MG.gen) return;
      if (j.level !== 'ok') { clear($('mgList')); $('mgList').appendChild(el('div', 'muted', j.title || 'Не стана.')); return; }
      MG.items = j.items || []; MG.crew = j.crew || []; mgrPaint();
    }, function (e) { if (gen === MG.gen) mgFail($('mgList'), e, function () { mgrLoad(); }); });
  }
  function mgHas(it, f) { return !f || it.mv.some(function (m) { return m[f]; }); }
  function mgrPaint() {
    var all = MG.items || [];
    Array.prototype.forEach.call($('mgDays').children, function (b) { b.classList.toggle('on', Number(b.dataset.b) === MG.back); });
    Array.prototype.forEach.call($('mgFlt').children, function (b) {
      var f = b.dataset.f, n = all.filter(function (i) { return mgHas(i, f); }).length;
      b.textContent = ({ '': 'Всички', ns: 'Без сканиране', pic: 'Със снимка' })[f] + (MG.items ? ' ' + n : ''); b.classList.toggle('on', f === MG.f);
    });
    mgCrewPaint();
    var box = $('mgList'); clear(box);
    if (!MG.items) { box.appendChild(el('div', 'muted', 'Зарежда…')); return; }
    var list = all.filter(function (i) { return mgHas(i, MG.f); });
    list.forEach(function (i) {
      var b = el('button', 'li mg'), t = el('span', 't');
      t.appendChild(el('b', '', '№' + i.n + ' ' + monShort(i.s))); t.appendChild(document.createTextNode(i.lb ? ' · ' + i.lb : ''));
      i.mv.slice(0, 3).forEach(function (m) {
        t.appendChild(el('i', m.ns && m.src !== 'на ръка' ? 'ns' : '', (MG.back === 7 ? m.d + ' ' : '') + m.t + ' ' + (m.from || 'празно') + ' → ' + m.to + ' · ' + mgWho(m) + (m.ns && m.src !== 'на ръка' ? ' · без сканиране' : '') + (m.pic ? ' 📷' : '')));
      });
      if (i.mv.length > 3) t.appendChild(el('i', '', '+ ' + (i.mv.length - 3) + ' по-ранни'));
      b.appendChild(t); b.appendChild(el('span', 'r ' + stCls(i.st), i.st || '?'));
      b.onclick = function () { mordOpen(i.n, ymOf(i.s)); };
      box.appendChild(b);
    });
    if (!list.length) box.appendChild(el('div', 'muted', MG.f ? 'Няма такива.' : 'Няма движение.'));
  }
  // ---- 1.6.0: закъснения, хората, резултатите за деня
  function lateShow(e, l) { e.hidden = !(l && l.txt); e.className = 'lateN ' + (l ? l.k : ''); e.textContent = l ? l.txt || '' : ''; }
  // обедната почивка (30 мин, и на части) и краят на деня: часът е на сървъра
  var lunchWas = 0;
  function dayBtns() {
    var s = S.shift, now = s ? Date.now() + s.off : 0, open = !!s && s.st === 'open' && !!s.br && !S.bulk && !S.lock;
    var run = open && s.br.on > 0, left = run ? s.br.on - now : 0, x = Math.floor(Math.abs(left) / 1000), over = run && left < 0;
    $('lunchBox').hidden = !run; $('lunchBox').classList.toggle('ov', over);
    if (run) { $('lunchT').textContent = (over ? '+' : '') + Math.floor(x / 60) + ':' + ('0' + x % 60).slice(-2); $('lunchL').textContent = over ? 'Над ' + (s.br.ext ? 45 : 30) + '-те минути' : 'Почивка, остават'; }
    $('lunchMore').hidden = !(run && !s.br.ext);
    if (lunchWas > 0 && over && lunchWas < 3000) beep('warn');   // 30 мин минаха
    lunchWas = run ? left : 0;
    $('lunchBtn').hidden = !(open && !run && now < s.end);   // 29.12: през целия работен ден, наведнъж или на части
    $('lunchBtn').textContent = open && s.br.left < 60000 ? (s.br.ext ? '☕ Почивка (над 45 мин: за отработване)' : '☕ Още 15 мин почивка (за петък)') : '☕ Почивка' + (open && s.br.left < 1770000 ? ' (остават ' + Math.round(s.br.left / 60000) + ' мин)' : ' 30 мин');
    $('finBtn').hidden = !(open && now >= s.end);
  }
  setInterval(function () { if (cur === 'scrHome' && !document.hidden) dayBtns(); }, 500);
  function dayDo(b, op, arg) {
    b.disabled = true;
    api(op, arg, 25000).then(function (j) { b.disabled = false; if (j.level !== 'ok') { beep('err'); alert((j.title || 'Не стана') + '\n' + (j.detail || '')); } else { beep('ok'); if (j.late) S.late = j.late; window.scrollTo(0, 0); } renderTop(); },
      function (e) { b.disabled = false; if (!(e && e.handled)) alert('Няма връзка. Опитай пак.'); });
  }
  function askMore() { return confirm('Да добавя ли 15 минути към почивката? Ползваното над 30 минути се отработва в петък.'); }
  $('lunchBtn').onclick = function () {
    var b = S.shift && S.shift.br, more = !!b && b.left < 60000 && !b.ext;   // 30-те минути са ползвани
    if (more && !askMore()) return;
    dayDo($('lunchBtn'), 'lunch', more ? { on: 1, ext: 1 } : { on: 1 });
  };
  $('lunchMore').onclick = function () { if (askMore()) dayDo($('lunchMore'), 'lunch', { on: 1, ext: 1 }); };
  $('lunchEnd').onclick = function () { dayDo($('lunchEnd'), 'lunch', { on: 0 }); };
  $('finBtn').onclick = function () { if (confirm('Да приключа ли смяната ти за днес?')) dayDo($('finBtn'), 'finish', {}); };
  function secText(s) { return s < 60 ? s + ' сек' : s < 5400 ? Math.round(s / 60) + ' мин' : Math.floor(s / 3600) + ' ч ' + Math.round(s % 3600 / 60) + ' мин'; }
  function numBg(n) { return String(n).replace('.', ','); }
  /** end: екранът в края на смяната (с похвала). Рекордът и „над обичайното“ са спрямо самия човек. */
  function dayPaint(box, d, end) {
    clear(box); box.hidden = !d || !(d.n || d.ns || end); if (box.hidden) return;
    box.appendChild(el('div', 'big', d.n ? (end ? 'Браво, ' + S.name + '! Днес: ' : 'Днес: ') + d.n + (d.n === 1 ? ' отметнато' : ' отметнати') : 'Днес няма сканирани.'));
    d.rows.forEach(function (r) {
      var x = el('div', 'dr'), s = el('span', '', r.t);
      x.appendChild(el('b', '', String(r.n))); if (r.sec) s.appendChild(el('i', '', 'средно за ' + secText(r.sec))); if (r.avg) s.appendChild(el('i', '', 'обичайно ' + numBg(r.avg) + ' на ден')); x.appendChild(s);
      x.appendChild(el('em', '', r.best && r.n > r.best ? '🏆 нов рекорд' : r.avg && r.n > r.avg ? '▲ над обичайното' : r.best && r.best - r.n < 3 && r.n <= r.best ? 'рекорд ' + r.best : ''));
      box.appendChild(x);
    });
    if (d.ns) box.appendChild(el('p', '', 'По № без сканиране: ' + d.ns + ' (не се броят)'));
    d.team.forEach(function (t) { box.appendChild(el('p', '', 'Екипът, ' + t.t + ': ' + t.l.map(function (w, i) { return (i + 1) + '. ' + w[0] + ' ' + w[1]; }).join(' · '))); });
    if (d.owed) box.appendChild(el('p', '', 'За отработване: ' + d.owed + ' мин общо'));
    if (d.streak > 1) box.appendChild(el('p', '', 'Навреме ' + d.streak + ' дни поред'));
  }
  function mgCrewPaint() {
    $('mgCrewBox').hidden = !MG.crew.length;
    [['on', 'mgOn'], ['off', 'mgOff'], ['free', 'mgFree']].forEach(function (g) {
      var box = $(g[1]), L = MG.crew.filter(function (p) { return p.g === g[0]; }); clear(box);
      if (g[0] !== 'on') $(g[1] + 'Box').hidden = !L.length;
      else if (!L.length) box.appendChild(el('div', 'muted', 'Никой не е на работа.'));
      L.forEach(function (p) {
        var r = el('div', 'cr' + (p.late && p.late.k !== 'ok' ? ' ' + p.late.k : '') + (p.act ? '' : ' no')), a = el('div', p.g === 'free' ? '' : 'go');
        a.appendChild(el('b', '', p.n)); a.appendChild(el('i', '', crewSub(p)));
        if (p.g !== 'free') a.onclick = function () { mperOpen(p.n); };
        r.appendChild(a); r.appendChild(blkBtn(p, function () { mgCrewPaint(); })); box.appendChild(r);
      });
    });
    $('mgAll').hidden = !MG.crew.some(function (p) { return p.g !== 'free' && p.act; });
  }
  function crewSub(p) {
    if (!p.act) return 'блокиран';
    if (p.g === 'free') return '';
    var t = p.at ? (p.by ? 'пуснат от ' + p.by : 'започна') + ' ' + p.at + (p.st === 'open' ? ' · до ' + p.until : ' · приключи ' + p.until) : p.st === 'weekend' ? 'почивен ден' : 'не е сканирал';
    if (p.br) t = 'почивка до ' + p.br;
    return t + (p.late ? ' · ' + p.late.txt.replace(/^Закъснение/, 'закъснение') : '');
  }
  function mgDo(b, op, arg, ok) {
    b.disabled = true;
    api(op, arg, 30000).then(function (j) { b.disabled = false; beep(j.level === 'ok' ? 'ok' : 'err'); if (j.level === 'ok') ok(j); else alert((j.title || 'Не стана') + '\n' + (j.detail || '')); },
      function (e) { b.disabled = false; if (!(e && e.handled)) alert('Няма връзка. Опитай пак.'); });
  }
  function blkBtn(p, done) {
    var b = el('button', 'b bg' + (p.act ? ' blk' : ''), p.act ? 'Блокирай' : 'Отблокирай');
    b.onclick = function () {
      if (!confirm(p.act ? 'Да спра ли достъпа на ' + p.n + ' до приложението?' : 'Да пусна ли отново достъпа на ' + p.n + '?')) return;
      mgDo(b, 'mblk', { who: p.n, on: p.act ? 0 : 1 }, function (j) { MG.crew = j.crew || []; done(); });
    };
    return b;
  }
  $('mgAll').onclick = function () {
    if (confirm('Да спра ли достъпа на всички с личен баркод? После се пускат един по един.')) mgDo($('mgAll'), 'mblk', { who: '*', on: 0 }, function (j) { MG.crew = j.crew || []; mgCrewPaint(); });
  };
  function mperOpen(who) {
    if (cur === 'scrMgr') MG.y = window.scrollY;
    MG.per = who; $('mpN').textContent = who; $('mpS').textContent = 'Зарежда…';
    ['mpBtns', 'mpMon', 'mpDay'].forEach(function (i) { clear($(i)); }); $('mpLate').hidden = $('mpDay').hidden = true;
    show('scrMper');
    api('mper', { who: who }, 40000).then(function (j) {
      if (cur !== 'scrMper' || MG.per !== who) return;
      if (j.per) mperPaint(j.per); else $('mpS').textContent = j.title || 'Не стана';
    }, function (e) { if (cur === 'scrMper' && MG.per === who) { $('mpS').textContent = ''; mgFail($('mpMon'), e, function () { mperOpen(who); }); } });
  }
  function mperPaint(x) {
    var p = x.p, box = $('mpBtns'), who = p.n, again = function () { MG.dirty = true; mperOpen(who); };
    $('mpS').textContent = crewSub({ act: p.act, g: p.g, at: p.at, by: p.by, st: p.st, until: p.until, br: p.br }); lateShow($('mpLate'), p.late);
    clear(box);
    if (p.act) {
      var a = el('button', 'b bk', p.st === 'open' ? 'Удължи с 1 час' : 'Пусни без сканиране');
      a.onclick = function () { mgDo(a, 'allow', { who: who, had: p.ms }, again); }; box.appendChild(a);
    }
    box.appendChild(blkBtn(p, again));
    if (p.act && (p.owed || p.plan.length)) { var w = el('button', 'b vh wide', '📅 Отработване: ' + (p.plan.length ? planTxt(p.plan) : 'избери ден')); w.onclick = function () { workOpen(who); }; box.appendChild(w); }
    dayPaint($('mpDay'), x.day);
    var m = $('mpMon'); clear(m);
    x.months.forEach(function (o, i) {
      if (i && !o.days.length) return;
      m.appendChild(el('h3', '', 'Закъснения, ' + MONTHS[Number(o.ym.slice(5)) - 1].toLowerCase() + ': ' + (o.n ? o.n + ' · ' + o.sum + ' мин' : 'няма') + (i ? '' : ' · за отработване общо ' + o.owed + ' мин')));
      o.days.forEach(function (d) {
        var when = d.d.slice(8) + '.' + d.d.slice(5, 7);
        function line(txt, cls, ex, l) {
          var r = el('div', 'cr ' + cls); r.appendChild(el('div', '', when + ' ' + txt));
          if (l !== null) { var b = el('button', 'b bg', ex ? 'Върни' : 'Оправдай'); b.onclick = function () { mgDo(b, 'mexc', { who: who, d: d.d, on: ex ? 0 : 1, l: l }, function (j) { MG.dirty = true; mperPaint(j.per); }); }; r.appendChild(b); }
          m.appendChild(r);
        }
        if (d.p) line('отработени ' + d.c + ' от ' + d.p + ' мин', '', '', null);
        if (d.l || d.ln) line('почивка' + (d.l ? ' +' + d.l + ' мин' : '') + (d.ln ? ' (' + d.ln + ')' : '') + (d.lx ? ' · оправдано' : ''), d.lx || !d.l ? '' : 'y', d.lx, d.l ? 1 : null);
        if (d.m) line('в ' + d.t + ' · ' + d.m + ' мин' + (d.ex ? ' · оправдано' : ''), d.ex ? '' : d.k, d.ex, 0);
      });
    });
  }
  // Отработване: собственикът и Ива избират деня; човекът вижда само общия сбор
  var WK = { who: '', m: 0 }, WD = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  function dayTxt(d) { return WD[new Date(d + 'T12:00:00').getDay()] + ' ' + d.slice(8) + '.' + d.slice(5, 7); }
  function planTxt(L) { return L.map(function (x) { return dayTxt(x.d) + ', ' + x.m + ' мин'; }).join(' · '); }
  function workOpen(who) {
    WK = { who: who, m: 0 }; $('wkN').textContent = who; $('wkS').textContent = 'Зарежда…'; clear($('wkBox')); show('scrWork'); window.scrollTo(0, 0);
    api('wplan', { who: who }, 30000).then(function (j) { if (cur !== 'scrWork' || WK.who !== who) return; if (j.work) workPaint(j.work); else $('wkS').textContent = j.title || 'Не стана'; },
      function (e) { if (!(e && e.handled) && cur === 'scrWork') $('wkS').textContent = 'Няма връзка. Върни се и опитай пак.'; });
  }
  function workPaint(w) {
    var box = $('wkBox'), P = {}, top = Math.min(w.free, w.max), seg = el('div', 'seg'), opts = [15, 30, 45, 60].filter(function (x) { return x < top; }).concat(top ? [top] : []);
    clear(box); w.plan.forEach(function (x) { P[x.d] = x; });
    $('wkS').textContent = w.owed ? 'за отработване ' + w.owed + ' мин' + '. По правило: в петък, след ' + w.end : 'няма за отработване';
    if (opts.indexOf(WK.m) === -1) WK.m = top;
    if (top) {
      box.appendChild(el('h3', '', '1. Колко минути'));
      opts.forEach(function (x) { var b = el('button', x === WK.m ? 'on' : '', x + ' мин'); b.onclick = function () { WK.m = x; workPaint(w); }; seg.appendChild(b); }); box.appendChild(seg);
    }
    box.appendChild(el('h3', '', top ? '2. Друг ден вместо петък' : 'Избрани дни'));
    var L = el('div', 'crew'), days = w.days.concat(w.plan.map(function (x) { return x.d; }).filter(function (d) { return w.days.indexOf(d) === -1; })).sort();
    days.forEach(function (d) {
      var x = P[d]; if (!x && !top) return;
      var r = el('div', 'cr' + (x ? ' g' : '')), a = el('div'), b = el('button', 'b ' + (x ? 'bg' : 'bk'), x ? 'Махни' : 'Избери');
      a.appendChild(el('b', '', dayTxt(d))); a.appendChild(el('i', '', x ? (x.auto ? 'по правило: ' : '') + 'отработва ' + x.m + ' мин, до ' + hmAdd(w.end, x.m) : 'до ' + hmAdd(w.end, WK.m)));
      b.onclick = function () { mgDo(b, 'wplan', { who: w.n, d: d, m: x ? 0 : WK.m }, function (j) { MG.dirty = true; workPaint(j.work); }); };
      r.appendChild(a); r.appendChild(b); L.appendChild(r);
    });
    if (!L.children.length) L.appendChild(el('div', 'muted', 'Няма.'));
    box.appendChild(L);
    if (w.plan.length) box.appendChild(el('p', 'muted', '„Махни“ при петък: минутите минават за следващия. Телефонът на ' + w.n + ' показва кой ден отработва.'));
  }
  function hmAdd(hm, m) { var t = Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)) + m; return Math.floor(t / 60) + ':' + ('0' + t % 60).slice(-2); }
  $('mgrBtn').onclick = openMgr;
  $('mgDays').onclick = function (e) { var b = e.target.closest('button'); if (b) { MG.back = Number(b.dataset.b); mgrLoad(); } };
  $('mgFlt').onclick = function (e) { var b = e.target.closest('button'); if (b) { MG.f = b.dataset.f; mgrPaint(); } };
  $('mgGo').onclick = function () { var n = normNum($('mgNum').value); if (!n) { $('mgNum').focus(); return; } $('mgNum').blur(); mordOpen(n, $('mgMonth').value); };
  $('mgNum').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('mgGo').click(); });
  function mordOpen(n, ym) {
    if (cur === 'scrMgr') MG.y = window.scrollY;
    var gen = ++MG.ord;
    $('moHd').className = 'hd grey'; $('moN').textContent = '№' + n; $('moS').textContent = 'Зарежда…';
    ['moInfo', 'moSet', 'moPics', 'moMv'].forEach(function (i) { clear($(i)); }); $('moMail').hidden = true; $('moSetBox').hidden = true;
    show('scrMord');
    api('mord', { num: n, ym: ym }, 40000).then(function (j) {
      if (gen !== MG.ord || cur !== 'scrMord') return;
      if (!j.ord) { $('moS').textContent = (j.title || 'Не стана') + '. ' + (j.detail || ''); return; }
      mordPaint(j.ord, ym, gen);
    }, function (e) { if (gen !== MG.ord || cur !== 'scrMord') return; $('moS').textContent = ''; mgFail($('moInfo'), e, function () { mordOpen(n, ym); }); });
  }
  function mordPaint(c, ym, gen) {
    $('moHd').className = 'hd ' + (c.cancelled ? 'red' : stCls(c.st) || 'grey');
    $('moN').textContent = '№' + c.num + ' ' + c.mon; $('moS').textContent = c.cancelled ? 'ОТКАЗАНА' : (c.st || 'празно').toUpperCase();
    var inf = $('moInfo'); clear(inf); inf.appendChild(el('div', 'moProd', c.product));
    [[c.prep, c.dir, c.led].filter(String).join(' · '), c.notes, c.due ? 'Срок ' + c.due + (c.left != null ? ' (' + daysText(c.left) + ')' : '') : ''].forEach(function (x) { if (x) inf.appendChild(el('div', 'moSub', x)); });
    $('moMail').hidden = !c.mail; $('moMail').textContent = c.mail ? 'Мейл до клиента тръгва ' + c.mail + '. Ако върнеш статуса назад, спира.' : '';
    var box = $('moSet'); clear(box); $('moSetBox').hidden = false;
    (c.to || []).forEach(function (to) {
      var bk = RANK[to] < RANK[c.st || ''], b = el('button', 'b big ' + (stCls(to) || 'bg'), (bk ? '← ' : '→ ') + to);
      b.onclick = function () {
        if (!confirm('№' + c.num + ': ' + (c.st || 'празно') + ' → ' + to + '?')) return;
        Array.prototype.forEach.call(box.children, function (x) { x.disabled = true; });
        api('mset', { sid: newSid(), num: c.num, ym: ym, to: to, expect: c.st }, 60000).then(function (j) {
          beep(j.level === 'ok' ? 'ok' : 'err'); MG.dirty = true; lastRefresh = 0;
          if (gen !== MG.ord || cur !== 'scrMord') return;
          if (j.detail || j.level !== 'ok') alert((j.title || '') + '\n' + (j.detail || ''));
          mordOpen(c.num, ym);
        }, function (e) { if (e && e.handled) return; MG.dirty = true; alert('Няма отговор. Виж статуса и опитай пак.'); if (gen === MG.ord && cur === 'scrMord') mordOpen(c.num, ym); });
      };
      box.appendChild(b);
    });
    if (!(c.to || []).length) box.appendChild(el('div', 'muted', 'Тази поръчка се променя само в таблицата.'));
    var pics = $('moPics'), mv = $('moMv'); clear(pics); clear(mv);
    (c.mv || []).forEach(function (m) {
      var it = el('div', 'it'), l = el('span', '', m.d.slice(0, 5) + ' ' + m.t + ' ' + (m.from || 'празно') + ' → ' + m.to);
      l.appendChild(el('i', '', mgWho(m) + (m.ns && m.src !== 'на ръка' ? ' · без сканиране' : ''))); it.appendChild(l); mv.appendChild(it);
      if (!m.pic) return;
      var p = el('div'), cap = el('p', '', 'Снимката се зарежда…'); p.appendChild(cap); pics.appendChild(p);
      api('mpic', { id: m.pic }, 40000).then(function (j) {
        if (gen !== MG.ord) return;
        cap.textContent = m.to + ' · ' + m.d.slice(0, 5) + ' ' + m.t + ' · ' + mgWho(m) + (j.b64 ? '' : ': снимката не се отвори');
        if (j.b64) { var im = el('img'); im.alt = 'Снимка ' + m.to; im.src = 'data:image/jpeg;base64,' + j.b64; p.insertBefore(im, cap); }
      }, function (e) { if (!(e && e.handled) && gen === MG.ord) cap.textContent = 'Снимката не се отвори: няма връзка.'; });
    });
    if (!(c.mv || []).length) mv.appendChild(el('div', 'muted', 'Няма записано движение.'));
  }
  $('crewBtn').onclick = openCrew;
  $('crewBack').onclick = function () { goHome(); };

  // ---------------------------------------------------------------- вход: активиране, инсталиране
  var ua = navigator.userAgent || '';
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/.test(ua);
  var inApp = /Viber|FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|; wv\)/i.test(ua);
  function standalone() { return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; }

  function gate(o) {
    $('gateTitle').textContent = o.title || '';
    $('gateText').textContent = o.text || ''; $('gateDay').hidden = true;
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
      S.key = j.key; S.name = j.name; S.mode = j.mode; S.blocked = 0;
      S.queue = S.queue.filter(function (x) { return !x.who || x.who === j.name; }); lsSet('queue', S.queue);   // телефонът е минал към друг човек: чуждите записи не тръгват от негово име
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
    if (S.key && serverUrl(S.server)) { goHome(); if (!S.lock) draftAsk(); return; }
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
    if (locked()) { lockShow(S.shift.st === 'card' ? 'card' : 'wait'); lockCheck(); return; }
    if (S.lock) unlock();
    show('scrHome');
    renderList();
    refresh();
    clearInterval(listTimer);
    listTimer = setInterval(function () { if (cur === 'scrHome' && !document.hidden) refresh(true); }, 180000);
    flushQueue();
    missAsk(); syncTrap();
  }
  var lastRefresh = 0;
  function refresh(force) {
    if (!force && Date.now() - lastRefresh < 60000) { renderList(); return Promise.resolve(); }
    lastRefresh = Date.now();
    return api('hello', {}, 25000).then(function (j) {
      if (j.level === 'update') return askUpdate(j);
      setTimeout(flushLog, 300);   // чакащи сканирания (от времето без интернет)
      if (j.list) {
        S.list = j.list; lsSet('list', j.list);
        var by = {}, byFr = {}; (j.list.items || []).forEach(function (i) { by[i.s + '|' + i.n] = i.st; byFr[i.s + '|' + i.n] = i.fr; });
        missFix(function (r) {   // оправено от друг (офисът, скенерът на бюрото): не се иска пак
          if (r.op === 'frame') { var bf = byFr[infoKey(r.info)], bs = by[infoKey(r.info)]; return bs !== undefined && (pastSt(bs, 'Готово') || !!bf && String(bf.p).indexOf(String(r.info.part)) > -1); }
          if (r.op !== 'set' || !missHelp(r).scan) return false;
          var st = by[infoKey(r.info)];
          return st === undefined ? !!missShown[r.sid] : pastSt(st, r.info.to);
        });
      }
      S.crew = !!j.has_crew; S.mgr = !!j.mgr; S.late = j.late || null; renderTop();
      if (j.today) setTodayCount(j.today);
      renderList();
      drwPrefetch();
    }).catch(function () { renderList(); });
  }
  function setTodayCount(t) {
    var n = t.filter(function (x) { return (x.act === 'статус' || x.act === 'рамка') && !x.undone; }).length;
    $('todayCnt').textContent = n ? '(' + n + ')' : '';
  }
  function renderList() {
    var box = $('waitList'); clear(box);
    var items = (S.list && S.list.items) || [];
    var nal = items.filter(function (i) { return i.st === 'Налично'; })
      .sort(function (a, b) { return (a.l == null ? 999 : a.l) - (b.l == null ? 999 : b.l); });
    // 1.5.0: „Може да се сглобява“ (без LED или с готова рамка) и „Стъклото е тук, чака рамка“
    var two = !!(S.list && S.list.frames), noCode = function (i) { return !!(frState(i) || {}).x; };
    var wait2 = two ? nal.filter(function (i) { return !frReady(frState(i)) && !noCode(i); }) : [], wait3 = two ? nal.filter(noCode) : [];   // wait3: преходът, изчезва сам, щом старите поръчки минат
    var ready1 = two ? nal.filter(function (i) { return frReady(frState(i)); }) : nal;
    $('waitH').textContent = two ? 'Може да се сглобява: ' + ready1.length : 'Чакат изработка (стъклото е тук)';
    $('waitH2').textContent = 'Стъклото е тук, чака рамка: ' + wait2.length;
    $('waitH2').hidden = !wait2.length || !!S.bulk; $('waitList2').hidden = !wait2.length || !!S.bulk;
    $('waitH3').textContent = 'Стъклото е тук, рамката е без баркод (виж я): ' + wait3.length;
    $('waitH3').hidden = !wait3.length || !!S.bulk; $('waitList3').hidden = !wait3.length || !!S.bulk;
    $('frameBtn').hidden = !two || !!S.bulk;
    $('crewBtn').hidden = !S.crew || S.mgr || !!S.bulk; $('mgrBtn').hidden = !S.mgr || !!S.bulk;
    var row = function (box, i) {
      var b = el('button', 'li' + (i.l != null && i.l < 0 ? ' late' : i.l != null && i.l <= 5 ? ' soon' : ''));
      b.appendChild(drwThumb(i.dw, i.dir));   // 1.3.0: формата и в списъка
      b.appendChild(el('span', 't', '№' + i.n + ' ' + monShort(i.s) + ' · ' + (i.lb || '') + (/LED|ЛЕД/i.test(i.pr) || i.led ? ' · LED' : '')));
      b.appendChild(el('span', 'r', daysText(i.l)));
      b.onclick = function () { openCard({ num: i.n, ym: ymOf(i.s) }); };
      box.appendChild(b);
    };
    ready1.slice(0, 6).forEach(function (i) { row(box, i); });
    if (two && ready1.length > 6) box.appendChild(el('div', 'muted', '+ ' + (ready1.length - 6) + ' още'));
    if (two && nal.length && !ready1.length) box.appendChild(el('div', 'muted', wait3.length ? 'Няма отбелязани.' : 'Няма: на всички им трябва рамка.'));
    var box2 = $('waitList2'); clear(box2);
    wait2.slice(0, 6).forEach(function (i) {
      row(box2, i);
      var f = frState(i); if (f.old) box2.lastChild.querySelector('.t').appendChild(el('i', 'sub', 'офисът е сменил нещо след рамката: провери я'));
      else if (f.ok) box2.lastChild.querySelector('.t').appendChild(el('i', 'sub', 'готова е 1 от 2 рамки'));
    });
    if (wait2.length > 6) box2.appendChild(el('div', 'muted', '+ ' + (wait2.length - 6) + ' още'));
    var box3 = $('waitList3'); clear(box3);
    wait3.slice(0, 6).forEach(function (i) { row(box3, i); });
    if (wait3.length > 6) box3.appendChild(el('div', 'muted', '+ ' + (wait3.length - 6) + ' още'));
    if (!items.length || two && !nal.length) box.appendChild(el('div', 'muted', S.list ? 'Няма огледала на „Налично“.' : 'Списъкът се зарежда…'));
    var ready = items.filter(function (i) { return i.st === 'Готово'; }).length;
    var mat = items.filter(function (i) { return ['Нова', 'Поръчано', 'МДФ/МЕТАЛ', '', '---'].indexOf(i.st) > -1; }).length;
    var parts = [];
    if (!two && nal.length > 6) parts.push('+ ' + (nal.length - 6) + ' още');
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
    if (S.bulk) { if (S.bulk.kind === 'frame') frameSug(box, n); box.hidden = !box.firstChild; return; }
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
    if (S.bulk) { renderSug(); beep('warn'); return; }   // 1.5.0: рамка по №: избира се от бутоните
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
    if (!$('missBox').hidden) return;
    if (stream) { video.srcObject = stream; findMsg(); startScan(); return; }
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
        $('camMsg').textContent = 'насочи към баркода (10-15 см)'; findMsg();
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
  function idleArm() {   // батерия: 60 сек без баркод → спира
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {
      if (cur === 'scrHome') { stopCamera(); $('camStart').hidden = false; $('camStart').textContent = 'Натисни, за да сканираш'; $('camMsg').textContent = ''; }
    }, 60000);
  }
  function startScan() {
    scanning = true; scanT0 = Date.now();
    idleArm();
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
        if (i >= angs.length && S.bulk) { beep('warn'); bulkSay('Не прочете баркода. Снимай по-отблизо.'); return; }
        if (i >= angs.length) { beep('err'); result({ level: 'err', title: 'НЕ ПРОЧЕТЕ БАРКОДА', detail: 'Снимай отблизо (10-15 см), с повече светлина, или напиши № най-долу.' }); return; }
        decodeFrom(bmp, 0, 0, bmp.width, bmp.height, w, h, angs[i++]).then(function (c) { if (c) onCode(c, true); else next(); }, next);
      };
      next();
    }, function () { result({ level: 'err', title: 'СНИМКАТА НЕ СЕ ОТВОРИ', detail: '' }); });
  };
  /** 1.4.0 (23.12): второ ИСТИНСКО сканиране на току-що записан баркод отваря картата. Досега камерата го пропускаше 60 сек и „Готово“ → „Опаковано“ не ставаше.
      След „Готово“ картата се отваря веднага (телефонът вече е бил отдръпнат за снимката). След запис без снимка и след „Назад“ стикерът може още да е
      пред камерата: чака се да излезе от кадъра за AWAY_MS, иначе същата карта би се отваряла сама. quiet: баркод → { until, seen, rec }. */
  var quiet = {}, AWAY_MS = 2500, scanT0 = 0, msgTimer = null;
  function hush(code, ms, rec) { if (code && code !== TEST_CODE) quiet[code] = { until: Date.now() + ms, seen: Date.now(), rec: rec }; }
  function hushMsg(code, rec) {
    var fc = parseFrame(code), p = parseCode(code) || (fc && fc.p), m = $('camMsg');
    m.className = 'camMsg say';
    m.textContent = (p ? (fc ? 'Рамка ' : '') + '№' + p.num : 'Баркодът') + (rec ? (fc ? ' е записана ✓ За' : ' е записано ✓ За') : ': за') + ' ново сканиране отдръпни телефона и опитай пак.';
    clearTimeout(msgTimer); msgTimer = setTimeout(hushMsgOff, 3000);
  }
  function hushMsgOff() { clearTimeout(msgTimer); var m = $('camMsg'); if (!m.classList.contains('say')) return; m.className = 'camMsg'; m.textContent = 'насочи към баркода (10-15 см)'; }
  function onCode(code, fromPhoto) {
    var now = Date.now();
    if (S.lock) return lockCode(code);
    if (S.bulk) return bulkCode(code, fromPhoto);
    if (!fromPhoto && code === lastCode && now - lastCodeAt < 3000) return;
    var qt = quiet[code];
    if (!fromPhoto && qt && qt.until > now) {
      var away = now - Math.max(qt.seen, scanT0);
      qt.seen = now;
      if (away < AWAY_MS) { if (!/^777/.test(code)) hushMsg(code, qt.rec); return; }   // картата още е пред камерата след отключване: тихо
    }
    delete quiet[code];
    lastCode = code; lastCodeAt = now;
    stopScan();
    beep('scan');
    if (code === TEST_CODE) { openCard({ code: code }); return; }
    var p = parseCode(code), fc = p ? null : parseFrame(code);
    if (fc) { openCard({ code: fc.code, _p: fc.p, part: fc.part, raw: code }); return; }   // 1.5.0: рамка от началния екран: карта с един бутон, нищо не става само
    if (/^777/.test(code)) { result({ level: 'warn', title: 'ТОВА Е ЛИЧЕН БАРКОД', detail: 'Сканира се само при започване на работа. Нищо не е записано.' }); return; }
    if (!p) { beep('err'); result({ level: 'err', title: 'НЕПОЗНАТ БАРКОД', detail: 'Това не е баркод от стикер на огледало.' }); return; }
    openCard({ code: code, _p: p });
  }
  var hiddenAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { hiddenAt = Date.now(); draftSave(); stopCount('броенето спря (екранът беше изключен): натисни, за да запишеш'); stopCamera(); closeShotCamera(); wakeLock(false); return; }
    checkUpdate();
    draftDrop();   // приложението е живо: картата и снимката са си на екрана
    // след 10+ мин скрито: старата карта, резултатът, „Днес“ и „Помощ“ не остават на екрана (данните може да са други)
    if (cur === 'scrCard' && S.photo && S.target && !S.busy) { if ($('leaveBox').hidden) leaveAsk(); return; }   // снимка без запис: пита
    if (hiddenAt && Date.now() - hiddenAt > 600000 && !S.busy && /^(scrCard|scrRes|scrToday|scrHelp)$/.test(cur)) { cardReq = null; clearTimeout(resTimer); goHome(); return; }
    if (S.lock && cur === 'scrGate') { goHome(); return; }   // нов ден: пита сървъра
    if (cur === 'scrHome') { if (reloadIfNew()) return; startCamera(); wakeLock(true); refresh(true); missAsk(); }
    else if (cur === 'scrShot') openShotCamera();
  });
  var wl = null;
  function wakeLock(on) {
    try {
      if (on && !wl && navigator.wakeLock) navigator.wakeLock.request('screen').then(function (x) { wl = x; x.addEventListener('release', function () { wl = null; }); }, function () {});
      if (!on && wl) { wl.release(); wl = null; }
    } catch (e) {}
  }

  // ---------------------------------------------------------------- приемане: много „Налично“ поред (1.4.0, 24.12, собственикът: „харесва ми, да“)
  // Всеки прочетен стикер отива веднага в опашката и се записва отзад; камерата не спира. Записва се само „Поръчано“ → „Налично“;
  // всичко друго се показва в списъка и не се пипа. Сървърът проверява както при обикновено сканиране.
  function bulkStart(kind) {   // 1.5.0: kind 'frame' = „Готови рамки“, иначе „Приемане“
    S.bulk = { rows: [], by: {}, kind: kind === 'frame' ? 'frame' : 'nal' }; S.findNum = ''; hushMsgOff(); $('manNum').value = '';
    bulkView(); startCamera(); syncTrap();
  }
  function bulkOff() { S.bulk = null; bulkView(); }
  function bulkEnd() { bulkOff(); goHome(); }
  function bulkView() {
    var on = !!S.bulk;
    var fr = on && S.bulk.kind === 'frame';
    ['homeTop2', 'bulkBtn', 'waitH', 'waitList', 'waitMore'].forEach(function (id) { $(id).hidden = on; });
    if (on) ['frameBtn', 'crewBtn', 'mgrBtn', 'waitH2', 'waitList2', 'waitH3', 'waitList3'].forEach(function (id) { $(id).hidden = true; });   // обратно ги връща renderList
    $('manBox').hidden = on && !fr; $('manMonth').hidden = fr; $('manGo').hidden = fr;
    $('manLbl').textContent = fr ? 'Баркодът на рамката не се чете? Напиши №:' : 'Баркодът не се чете? Потърси поръчката:';
    $('manBox').classList.toggle('up', fr); renderSug();
    $('bulkBox').hidden = !on; $('bulkHd').hidden = !on;
    $('bulkHd').className = 'hd ' + (fr ? 'vh' : 'bulkHd');
    $('bulkHdN').textContent = fr ? 'ГОТОВИ РАМКИ' : 'ПРИЕМАНЕ';
    $('bulkHdS').textContent = fr ? 'Всяка рамка, която сканираш, става ГОТОВА. Само с монтирана LED лента.' : 'Всяко огледало, което сканираш, става НАЛИЧНО.';
    clearTimeout(bulkTimer); $('camMsg').className = 'camMsg';
    renderTop(); if (on) bulkPaint();
  }
  var bulkTimer = null;
  /** 1.5.0: f = рамката на сканираното огледало: цветна лента под съобщението (зелено готова, оранжево още не). */
  function bulkSay(t, f) {
    var m = $('camMsg'); m.className = 'camMsg say' + (f ? ' two' : ''); m.textContent = f ? '' : t;
    if (f) { m.appendChild(el('div', '', t)); m.appendChild(el('div', 'fb ' + frCls(f), frText(f))); }
    clearTimeout(bulkTimer); bulkTimer = setTimeout(function () { m.className = 'camMsg'; m.textContent = 'насочи към следващия стикер'; }, f ? 3500 : 2200);
  }
  function bulkRow(num, text, st, note) { var r = { num: num, text: text || '', st: st, note: note || '' }; S.bulk.rows.unshift(r); return r; }
  function bulkCode(code, fromPhoto) {
    var B = S.bulk, now = Date.now(), fr = B.kind === 'frame', fc = parseFrame(code), p = parseCode(code) || (fc && fc.p), was = B.by[code];
    if (was) {   // същият стикер още е пред камерата, или е сканиран втори път
      if (now - was.seen > 2000) { beep('warn'); bulkSay((p ? (fc ? 'Рамка ' : '') + '№' + p.num : 'Този стикер') + ' вече го сканира. Продължи със следващия.'); }
      was.seen = now; return;
    }
    idleArm();
    B.by[code] = { seen: now };
    if (code === TEST_CODE) { beep('scan'); bulkRow('', 'Пробен стикер', 'skip', 'нищо не се записва'); return bulkPaint(); }
    if (!p) { beep('err'); bulkRow('', 'Непознат баркод', 'bad', fr ? 'това не е стикер на рамка' : 'това не е стикер на огледало'); return bulkPaint(); }
    // 1.5.0: стикерът е от другото: рамка при приемане на стъкла или огледало при рамките → нищо не се записва
    if (!!fc !== fr) {
      beep('err'); bulkRow(p.num, fr ? 'Това е стикерът на огледалото' : 'Това е рамка, не огледало', 'bad', fr ? 'сканирай стикера с думата РАМКА' : 'сканирай стикера на огледалото');
      bulkSay(fr ? '№' + p.num + ': това е ОГЛЕДАЛО. Сканирай стикера на рамката.' : '№' + p.num + ': това е РАМКА. Сканирай стикера на огледалото.');
      return bulkPaint();
    }
    var req = { code: fc ? fc.code : code, _p: p, t0: now, part: fc ? fc.part : 0, raw: code }, c = cachedCard(req), take = fr ? frameTake : bulkTake;
    if (c) return take(req, c, bulkRow(p.num, bulkName(c), 'wait'));
    // не е в списъка на телефона: пита се сървърът, камерата продължава
    var row = bulkRow(p.num, monLabel(p.sheet), 'wait', 'търси се…');
    beep('scan'); bulkSay('№' + p.num + ': търси се…'); bulkPaint();
    api('look', { code: req.code }, 20000).then(function (j) {
      if (S.bulk !== B) { if (j.card) jlog(req, j.card.st || 'празно', (fr ? 'рамки' : 'приемане') + ' поред, без запис'); return; }
      if (!j.card) { row.st = 'bad'; row.note = tempErr(j) ? 'сканирай го пак' : (/НЯМА/.test(j.title || '') ? 'няма такава поръчка: кажи на офиса' : String(j.title || 'не може').toLowerCase()); if (tempErr(j)) delete B.by[code]; beep('err'); return bulkPaint(); }
      row.text = bulkName(j.card); take(req, j.card, row, true);
    }).catch(function (e) {
      if (e && e.handled || S.bulk !== B) return;
      row.st = 'bad'; row.note = 'не е в телефона, а няма връзка: сканирай го пак после'; delete B.by[code]; beep('err'); bulkPaint();
    });
  }
  function bulkName(c) { return String(c.product || '').replace(/^Огледало\s+(?=[А-ЯA-Z])/, '').split(/\s+\/\s+/)[0].slice(0, 60); }
  /** „Поръчано“ → в опашката като „Налично“. Останалото не се пипа: казва защо. */
  function bulkTake(req, c, row, late) {
    var sug = c.sug || {}, r = RANK[c.st], no = '';
    if (sug.red || c.cancelled) no = 'ОТКАЗАНА: остави го настрана и кажи на офиса';
    else if (c.can_write === false) no = 'от стар месец: кажи на офиса';
    else if (pastSt(c.st, 'Налично')) no = 'вече е „' + c.st + '“';
    else if (r !== 1) no = 'на „' + (c.st || 'празно') + '“ е: сканирай го отделно';
    else if ((c.chg || []).length) no = 'офисът е сменил нещо: сканирай го отделно';
    jlog(req, c.st || 'празно', 'приемане поред');
    row.fr = !c.cancelled && !sug.red && !pastSt(c.st, 'Готово') ? frState(c) : null;   // 1.5.0: готова ли е рамката (само с LED)
    if (no) {
      row.st = /^вече/.test(no) ? 'skip' : 'bad'; row.note = no;
      beep(row.st === 'skip' ? 'warn' : 'err'); bulkSay('№' + c.num + ': ' + no, row.st === 'skip' ? row.fr : null); return bulkPaint();
    }
    row.sid = newSid(); row.note = '';
    enqueue('set', { code: req.code, sid: row.sid, expect: c.st, to: 'Налично', skip: false, auto: false, chg: 0 }, { num: c.num, sheet: c.sheet, from: c.st, to: 'Налично' });
    if (!late) { beep('nal'); bulkSay('№' + c.num + (twoPart(c.product) ? ' ✓ И двете части са тук, нали?' : ' ✓ Следващият'), row.fr); }
    bulkPaint(); setTimeout(flushQueue, 50);
  }
  /** 1.5.0: защо рамката не може да се отбележи; „вече“ = няма какво да се прави. '' = може. */
  function frameNo(c, part) {
    var sug = c.sug || {}, f = frState(c);
    if (sug.red || c.cancelled) return 'поръчката е ОТКАЗАНА: остави рамката и кажи на офиса';
    if (pastSt(c.st, 'Готово')) return 'вече е „' + c.st + '“: рамката е в огледалото';
    if (RANK[c.st] === undefined) return 'поръчката е „' + c.st + '“: кажи на офиса';
    if (c.can_write === false) return 'от стар месец: кажи на офиса';
    if (!f) return 'в таблицата е без LED: кажи на офиса';
    if (f.parts[Math.min(part, f.n)]) return 'вече е отбелязана' + (f.by ? ' (' + f.by + (f.at ? ', ' + f.at : '') + ')' : '');
    if ((c.chg || []).length || f.old) return 'офисът е сменил нещо: сканирай я от началния екран';
    return '';
  }
  /** Рамката става готова: в опашката и веднага на екрана. */
  function frameTake(req, c, row, late) {
    var part = req.part || 1, no = frameNo(c, part), f = frState(c), two = f && f.n > 1;
    jlog(req, c.st || 'празно', 'рамки поред');
    if (two) row.text += ' · рамка ' + Math.min(part, 2) + ' от 2'; else if (f && f.two) row.text += ' · двете рамки';
    if (no) {
      row.st = /^вече/.test(no) ? 'skip' : 'bad'; row.note = no;
      beep(row.st === 'skip' ? 'warn' : 'err'); bulkSay('Рамка №' + c.num + ': ' + no); return bulkPaint();
    }
    part = Math.min(part, f.n); row.sid = newSid();
    var rq = { sid: row.sid, chg: 0 };
    if (req.raw) rq.code = req.raw; else { rq.num = c.num; rq.ym = ymOf(c.sheet); rq.part = part; }
    enqueue('frame', rq, { num: c.num, sheet: c.sheet, part: part, n: f.n });
    var left = f.n - f.ok - 1;
    row.note = left > 0 ? 'остава още една рамка' : c.st === 'Налично' ? 'стъклото е тук: може да се сглобява' : 'стъклото още не е дошло';
    if (!late) { beep('ok'); bulkSay(f.two ? 'Двете рамки на №' + c.num + ' ✓ Следващата' : 'Рамка №' + c.num + (two ? ' (' + part + ' от 2)' : '') + ' ✓ Следващата'); }
    bulkPaint(); setTimeout(flushQueue, 50);
  }
  /** Рамка без баркод (стикери отпреди 1.5.0): № → бутон за всяка неготова рамка с LED. */
  function frameSug(box, n) {
    if (!n) return;
    var m = listMatches(n, '').filter(function (i) { return frState(i) && !pastSt(i.st, 'Готово'); }), open = m.filter(function (i) { return !frReady(frState(i)); });
    open.slice(0, 8).forEach(function (i) {
      var f = frState(i), b = el('button', 'li');
      b.appendChild(el('span', 't', '№' + i.n + ' ' + monShort(i.s) + (i.lb ? ' · ' + i.lb : '') + (f.n > 1 ? ' · рамка ' + frMiss(f) + ' от 2' : '')));
      b.appendChild(el('span', 'r go', '✓ Готова е'));
      b.onclick = function () {
        var rq = { num: i.n, ym: ymOf(i.s), part: frMiss(frState(i)), t0: Date.now() }, c = cachedCard(rq);
        $('manNum').value = ''; $('manNum').blur();
        if (c) frameTake(rq, c, bulkRow(i.n, bulkName(c), 'wait'));
        renderSug(); window.scrollTo(0, 0);
      };
      box.appendChild(b);
    });
    if (!open.length) box.appendChild(el('div', 'muted', m.length ? 'Рамката на №' + n + ' вече е отбелязана като готова.' : 'Няма огледало с LED с този №, което да чака рамка.'));
  }
  /** Сървърът отговори за ред от списъка. */
  function bulkMark(sid, j) {
    if (!S.bulk) return;
    var row = S.bulk.rows.filter(function (r) { return r.sid === sid; })[0]; if (!row) return;
    row.st = j.level === 'err' ? 'bad' : 'ok'; row.note = j.level === 'err' ? 'НЕ се записа: като натиснеш „Назад“, пише какво да направиш' : S.bulk.kind === 'frame' ? row.note : '';
    bulkPaint();
  }
  function bulkPaint() {
    if (!S.bulk) return;
    var rows = S.bulk.rows, n = function (s) { return rows.filter(function (r) { return r.st === s; }).length; }, ok = n('ok'), w = n('wait'), bad = n('bad');
    var fr = S.bulk.kind === 'frame', what = fr ? (ok + w === 1 ? ' готова рамка' : ' готови рамки') : (ok + w === 1 ? ' огледало' : ' огледала') + ' на „Налично“';
    $('bulkCnt').textContent = ok + w ? (ok + w) + what + (w ? ' · ' + w + (w === 1 ? ' се записва' : ' се записват') : ' · всички са записани ✓') + (bad ? ' · ' + bad + ' за проверка' : '')
                                      : bad ? bad + ' за проверка' : fr ? 'Сканирай първата рамка.' : 'Сканирай първото огледало.';
    var box = $('bulkList'); clear(box);
    rows.forEach(function (r) {
      var b = el('div', 'li bk-' + r.st), t = el('span', 't', (r.num ? '№' + r.num + ' · ' : '') + r.text);
      if (r.note) t.appendChild(el('i', '', r.note));
      b.appendChild(t); if (r.fr) b.appendChild(el('span', 'fk ' + frCls(r.fr), r.fr.x ? 'ВИЖ РАМКАТА' : frReady(r.fr) ? 'РАМКА ✓' : r.fr.old ? 'ПРОВЕРИ' : r.fr.ok ? 'РАМКА 1 от 2' : 'БЕЗ РАМКА'));   // 1.5.0
      b.appendChild(el('span', 'r', r.st === 'ok' ? '✓' : r.st === 'wait' ? '⏳' : r.st === 'bad' ? '⚠️' : '')); box.appendChild(b);
    });
  }
  $('bulkBtn').onclick = function () { bulkStart('nal'); };
  $('frameBtn').onclick = function () { bulkStart('frame'); };
  $('bulkEnd').onclick = bulkEnd;

  // ---------------------------------------------------------------- картата
  var cardReq = null, countT0 = 0, countRaf = 0, counting = false;
  /** 1.4.0: другите огледала от поръчката са бутони. Сканираната карта чака (със снимката ѝ) и „← Назад“ я връща такава, каквато беше. */
  var rootCard = null;
  function openSib(num) {
    if (busyHere() || S.pending || !S.card) return;
    if (rootCard && rootCard.card.num === num) { backToRoot(); return; }
    var sheet = S.card.sheet;
    stopCount();
    if (!rootCard) rootCard = { req: cardReq, card: S.card, target: S.target, skip: S.skip, photo: S.photo, offline: S.offline, flash: S.flash, dbl: S.dbl };
    openCard({ num: num, ym: ymOf(sheet), sib: true });
  }
  function backToRoot() {
    var r = rootCard; if (!r) return;
    stopCount();
    rootCard = null; cardReq = r.req; S.card = r.card; S.target = r.target; S.skip = r.skip; S.photo = r.photo; S.offline = r.offline; S.flash = r.flash; S.dbl = r.dbl;
    S.pending = false; S.waitConfirm = '';
    renderInfo(S.card); paintAction(); stopCount();   // без ново броене: натиска се
    show('scrCard');
  }
  function openCard(req) {
    if (!req.sib) rootCard = null;
    cardReq = req; S.card = null; S.target = ''; S.skip = false; S.photo = ''; S.pending = false; S.waitConfirm = ''; S.flash = ''; S.dbl = false;
    $('manNum').value = ''; if (!req.man) $('manMonth').value = ''; renderSug();   // избраният месец остава само при търсене по месец
    $('cardTitle').textContent = 'Зарежда…';
    $('cardSub').hidden = false;
    $('cardSub').textContent = req.code === TEST_CODE ? 'пробен стикер' : (req._p ? '№' + req._p.num + ' · ' + monLabel(req._p.sheet) : '№' + req.num);
    $('cardHd').className = 'hd grey';
    drwSig = ''; drwGen++; drwMini(null); $('cardDrw').hidden = true;   // чертежът на предишната поръчка не остава
    ['cardFr', 'cardWarn', 'cardOrd', 'cardQ', 'cardTip', 'photoBox', 'photoTip', 'cnt', 'otherBox', 'otherBtn'].forEach(function (id) { $(id).hidden = true; });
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
      if (!j.card && tempErr(j)) throw new NetErr('сървърът не отговори');   // 1.4.0: временна грешка на Google = както без връзка
      if (j.card) jlog(req, j.card.st || 'празно', req.part ? 'рамката' : '');
      else if (j.level === 'err' || j.level === 'warn') jlog(req, '', j.title || '');
      if (cardReq !== req) return;
      if (j.card) missFix(function (r) { return r.op === 'set' && infoKey(r.info) === infoKey(j.card) && pastSt(j.card.st, r.info.to); });
      if (!j.card) { S.pending = false; stopCount(); beep('err'); return result(j); }
      withPending(j.card);
      if (quick && S.card === quick) mergeCard(j.card);
      else { S.pending = false; renderCard(j.card, false); }
    }).catch(function (e) {
      if (e && e.handled) return;
      var c = quick || cachedCard(req);
      jlog(req, c ? (c.st || 'празно') : '', S.online ? 'сървърът не отговори' : 'без интернет');
      if (cardReq !== req) return;
      if (quick && S.card === quick) { S.pending = false; S.waitConfirm = ''; S.offline = true; paintAction(); return; }
      if (c) renderCard(c, true);
      else { beep('err'); result(S.online ? { level: 'warn', title: 'СЪРВЪРЪТ НЕ ОТГОВОРИ', detail: 'Сканирай пак след малко.' }
                                        : { level: 'warn', title: 'НЯМА ВРЪЗКА', detail: 'Поръчката не е в списъка в телефона. Опитай пак, щом има интернет.' }); }
    });
  }
  /** 1.4.0: статусът е сменен в последните 60 сек → бутонът за следващия иска две натискания. От този телефон времето е точно;
      от друг телефон или от офиса „Лог“ дава само минутата, затова там се пита до около 2 мин (да не се изпусне). */
  var lastSet = {}, sureAt = 0, sureTimer = null;
  function justChanged(c) {
    var l = lastSet[c.sheet + '|' + c.num];
    if (l && l.to === c.st) return Date.now() - l.at < 60000;
    return !!(c.recent && c.recent.to && !c.recent.proba && c.recent.ago <= 2);
  }
  function sureOn() {
    sureAt = Date.now();
    $('cnt').className = 'cnt sure'; $('cntTxt').textContent = 'НАТИСНИ ОЩЕ ВЕДНЪЖ';
    $('cntSmall').textContent = 'току-що стана „' + S.card.st + '“. Наистина ли вече е ' + S.target.toUpperCase() + '?';
    clearTimeout(sureTimer); sureTimer = setTimeout(function () { if (sureAt) { sureAt = 0; if (cur === 'scrCard' && !busyHere() && !S.waitConfirm) paintAction(); } }, 6000);
  }
  function sureOff() { sureAt = 0; clearTimeout(sureTimer); }
  /** Сървърът отговори, докато се вижда бързата карта. Същият статус → данните се допълват, броенето продължава;
      ново предупреждение → броенето спира (само с натискане); друг статус → картата отначало. */
  function mergeCard(sc) {
    var qc = S.card, sug = sc.sug || {}, t = S.target;
    S.pending = false;
    if (isFrame()) {   // 1.5.0: сканирана е рамка: данните се допълват; ново предупреждение → иска ново натискане
      var had = (qc.chg || []).length, go = S.waitConfirm; S.waitConfirm = ''; S.card = sc; S.offline = false;
      renderInfo(sc); paintAction();
      if (go && (sc.chg || []).length === had && !$('cnt').hidden) frameConfirm();
      return;
    }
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
    var more = cardWarns(sc) > cardWarns(qc) || skip !== S.skip, ask0 = frAsk(), old0 = !!(frState(qc) || {}).old;
    S.card = sc; S.skip = skip;
    // 1.5.0: рамката според сървъра (друг я е отбелязал или офисът е сменил нещо след нея)
    if (frAsk() && !ask0 || (frState(sc) || {}).old && !old0) more = true; else if (ask0 && !frAsk() && !S.waitConfirm) paintAction(); else frStrip();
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
    var c = { sheet: sheet, mon: monLabel(sheet), num: num, base: base, st: it.st, product: it.p, notes: it.nt, dir: it.dir, led: it.led, fr: it.fr || null,
              prep: it.pr, due: it.d, left: it.l, dw: it.dw || null, sib: [], cancelled: false, can_write: true, q: null, recent: null, glue: glue, sug: suggest(it.st, glue) };
    return withPending(c);
  }
  /** Има запис за това огледало, който още чака или се записва в момента → следващото сканиране продължава от него (1.4.0: и при карта от сървъра). */
  function withPending(c) {
    var key = c.sheet + '|' + c.num;
    var q = S.queue.filter(function (x) { return x.op === 'set' && infoKey(x.info) === key; }).pop();
    if (!q && S.busy && S.busyInfo && S.busyInfo.to && infoKey(S.busyInfo) === key) q = { info: S.busyInfo };
    if (q && !c.cancelled && RANK[q.info.to] > (RANK[c.st] === undefined ? 9 : RANK[c.st])) { c.st = q.info.to; c.sug = suggest(c.st, c.glue); c.queued = q.info.to; c.recent = null; }
    return c;
  }
  var RANK = { '': 0, '---': 0, 'Нова': 0, 'Поръчано': 1, 'МДФ/МЕТАЛ': 1, 'Налично': 2, 'Готово': 3, 'Опаковано': 4 };
  /** Снимка при „Готово“ и при „Опаковано“ (1.3.2, 23.12: винаги, не само когато „Готово“ се прескача). Сървърът (skaNeedPhoto_) пази по-малкото:
      при „Готово“ → „Опаковано“ приема и без снимка, за да минат чакащите записи от стара версия. */
  function needPhotoFor(st, t) { return t === 'Готово' || t === 'Опаковано'; }
  function twoPart(p) { return /(две|2)\s*части/i.test(String(p || '')); }
  function photoTip(c, t) {
    if (t === 'Опаковано' && c.addon) return 'Снимай целия пакет. Номерът да се вижда.';   // комплект, сензор…: не е огледало
    if (t === 'Опаковано' && c.st === 'Готово') return (twoPart(c.product) ? 'Снимай и двете части' : 'Снимай цялото огледало') + ' върху бъбъла, преди да ' + (twoPart(c.product) ? 'ги' : 'го') + ' увиеш. Номерът да се вижда.';
    var led = /LED|ЛЕД/i.test(String(c.prep || '')) && !c.glue;
    return (led ? 'Включи LED и снимай' : 'Снимай') + ' цялото огледало под ъгъл' + (t === 'Опаковано' ? ', преди да го опаковаш' : '') +
           ' (да не се вижда човек в него). Номерът да се чете.';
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
    S.target = isFrame() ? '' : sug.to || ''; S.skip = false; S.photo = ''; S.flash = '';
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
      // 1.4.0 (23.12, собственикът): малки бутони в цвета на статуса; натискаш и виждаш изработката и статуса на това огледало
      o.appendChild(el('span', 'ordT', 'Поръчка №' + c.base + ':'));
      c.sib.forEach(function (s) {
        var b = el('button', 'sib ' + (ST_CLS[s.st] || 'sNew') + (s.me ? ' me' : ''));
        b.type = 'button';
        b.appendChild(el('b', '', s.n)); b.appendChild(el('span', '', s.st || 'празно'));
        if (s.me) { b.disabled = true; b.setAttribute('aria-current', 'true'); } else { b.appendChild(el('i', '', '›')); b.onclick = function () { openSib(s.n); }; }
        o.appendChild(b);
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
  // ---- 1.5.0: рамката
  function isFrame() { return !!(cardReq && cardReq.part); }
  /** Рамката още не е отбелязана, а огледалото ще стане „Готово“ (или направо „Опаковано“). */
  function frAsk() { var c = S.card, f = c && frState(c); return !!(f && !frReady(f) && !f.x && !isFrame() && (S.target === 'Готово' || S.target === 'Опаковано') && !pastSt(c.st, 'Готово')); }
  function frWas(c) { return 'Рамката е правена, преди офисът да смени поръчката' + (c.fr && c.fr.was ? ' (тогава: ' + c.fr.was + ')' : '') + '. Рамката такава ли е, каквато пише долу?'; }
  /** Лентата под горното поле: само за LED огледало, което още не е „Готово“. */
  function frStrip() {
    var c = S.card, f = c && !c.test && !c.cancelled && !(c.sug || {}).red && RANK[c.st] < 3 && c.can_write !== false ? frState(c) : null, b = $('cardFr');
    b.hidden = !f; if (!f) return;
    b.className = 'strip ' + frCls(f);
    b.textContent = (frReady(f) ? '✓ ' : '') + frText(f) + (frReady(f) && f.by ? ' · ' + f.by + (f.at ? ', ' + f.at : '') : '');
  }
  /** Сканиран е стикерът на рамка от началния екран: един бутон, статусът на огледалото не се пипа. */
  function paintFrame() {
    var c = S.card, f = frState(c), part = f ? Math.min(cardReq.part, f.n) : 1, no = frameNo(c, cardReq.part), warn = [];
    if (/^офисът/.test(no)) no = '';   // тук промяната се вижда и се решава
    $('cardHd').className = 'hd violet';
    $('cardTitle').textContent = 'РАМКА №' + c.num + ' · ' + c.mon;
    subSet(f && f.n > 1 ? 'Рамка ' + part + ' от 2 (огледало на две части)' : f && f.two ? 'Огледало на две части: натисни, когато и двете рамки са готови' : '');
    ['otherBtn', 'otherBox', 'photoBox', 'photoTip', 'cardOrd'].forEach(function (id) { $(id).hidden = true; });
    if (no && !(f && frReady(f) && /^вече е отбелязана/.test(no))) warn.push(no.charAt(0).toUpperCase() + no.slice(1) + '.');
    if (S.offline) warn.push((S.online ? 'Сървърът не отговори' : 'Без връзка') + ': данните са от списъка в телефона. Записът тръгва сам' + (S.online ? ' след малко.' : ', щом има интернет.'));
    if (f && f.old) warn.push(frWas(c));
    (c.chg || []).forEach(function (x) { warn.push('ОФИСЪТ ПРОМЕНИ ' + String(x.f).toUpperCase() + (x.was ? ' (преди: ' + x.was + ')' : '') + '. Рамката такава ли е?'); });
    showWarn(warn.join('\n'));
    var b = $('cnt'); b.hidden = !!no; b.disabled = false; b.className = 'cnt fr';
    $('cntTxt').textContent = f && f.two ? '✓ ДВЕТЕ РАМКИ СА ГОТОВИ' : '✓ РАМКАТА Е ГОТОВА'; $('cntFill').style.width = '0';
    $('cntSmall').textContent = f && f.two ? 'и на двете е сложена LED лентата' : 'сложена е LED лентата';
    if (/ОТКАЗАНА/.test(no)) { $('cardHd').className = 'hd black'; beep('err'); }
  }
  function frameConfirm() {
    if (busyHere() || !S.card) return;
    if (S.pending) { S.waitConfirm = 'tap'; $('cnt').disabled = true; $('cntSmall').textContent = 'проверява поръчката…'; return; }
    var c = S.card, f = frState(c); if (!f) return;
    send('frame', { sid: newSid(), code: cardReq.raw, chg: (c.chg || []).length }, { num: c.num, sheet: c.sheet, part: Math.min(cardReq.part, f.n), n: f.n });
  }
  /** Заглавието, предупреждението, снимката и бутона според избраната стъпка. */
  function paintAction() {
    var c = S.card, sug = c.sug || {}, t = S.target, warn = [];
    stopCount(); sureOff(); kitTip(); frStrip();
    if (isFrame()) return paintFrame();
    $('otherBox').hidden = true; $('photoTip').hidden = true;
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
    if ((cardReq || {}).sib) warn.push('Отворено от списъка, НЕ е сканирано. Провери №' + c.num + ' на стикера, преди да отбележиш.');   // 1.4.0: без броене
    var ask = frAsk() && !!S.photo, fo = frState(c);   // 1.5.0: пита веднъж, след снимката; дотогава стига лентата
    if (fo && fo.old && !$('cardFr').hidden) warn.push(frWas(c));
    if (ask && !fo.old) warn.push('Рамката на №' + c.num + ' не е отбелязана като готова. Огледалото наистина ли е ' + t.toLowerCase() + '?');
    if (sug.tap) warn.push(sug.tap);
    if (S.skip) warn.push('Прескача стъпка: от „' + (c.st || 'празно') + '“ направо към „' + t + '“.');
    if (c.recent && c.recent.ago < GUARD_MIN && c.recent.to) {
      warn.push('Последна промяна ' + (c.recent.ago < 1 ? 'току-що' : 'преди ' + c.recent.ago + ' мин') + ': → „' + c.recent.to + '“' + (c.recent.by ? ' (' + c.recent.by + (c.recent.time ? ', ' + c.recent.time : '') + ')' : '') +
                (c.recent.proba ? ', проба' : '') + '. Наистина ли вече е ' + t.toUpperCase() + '?');
    }
    if (S.offline) warn.push((S.online ? 'Сървърът не отговори' : 'Без връзка') + ': данните са от списъка в телефона. Записът тръгва сам' + (S.online ? ' след малко.' : ', щом има интернет.'));
    if (c.queued) warn.push('Вече е отбелязано „' + c.queued + '“ (още чака да се запише).');
    if (c.addon) warn.push('Това е добавка, не огледало. Смени статуса само ако си сигурен.');
    (c.chg || []).forEach(function (x) { warn.push('ОФИСЪТ ПРОМЕНИ ' + String(x.f).toUpperCase() + (x.was ? ' (преди: ' + x.was + ')' : '') + '. Провери, преди да продължиш.'); });
    showWarn(warn.join('\n'));
    $('otherBtn').hidden = !(sug.opts && sug.opts.length > 1);
    var needPhoto = needPhotoFor(c.st, t);
    $('photoBox').hidden = !(needPhoto && S.photo);
    $('photoTip').hidden = !needPhoto || !!S.photo;   // 1.4.0: указанието е между „СНИМАЙ“ и „Назад“
    if (needPhoto) {
      $('photoTip').textContent = photoTip(c, t);
      $('photoPrev').src = S.photo ? 'data:image/jpeg;base64,' + S.photo : '';
      $('photoBtn').hidden = !S.photo;   // 1.3.3: докато няма снимка, снима големият долен бутон; тук остава само „Снимай пак“
    }
    S.dbl = S.dbl || justChanged(c);   // веднъж открито, остава до затваряне на картата (снимката отнема време)
    var tap = warn.length > 0 || S.dbl;
    var shootNow = needPhoto && !S.photo;
    var b = $('cnt'); b.hidden = false; b.disabled = false; b.className = 'cnt' + (shootNow ? ' shoot' : ask ? ' sure' : tap ? ' tap' : '');
    $('cntTxt').textContent = shootNow ? '📷 СНИМАЙ' : ask ? 'ДА, ' + t.toUpperCase() + ' Е (и рамката)' : '✓ ОТБЕЛЯЗВАМ ' + t.toUpperCase();
    $('cntFill').style.width = '0';
    if (shootNow) $('cntSmall').textContent = 'после се отбелязва ' + t.toUpperCase();
    else if (tap) $('cntSmall').textContent = S.dbl ? 'натиска се два пъти' : 'само с натискане';
    else if (S.photo) startCount();   // 24.12, собственикът: без снимка статусът се сменя само с натискане (сканира се и само за справка)
    else $('cntSmall').textContent = 'натисни, за да се запише';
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
    if (isFrame()) return frameConfirm();   // 1.5.0
    if (S.card && S.target && needPhotoFor(S.card.st, S.target) && !S.photo) return shoot();
    if (Date.now() - shotAt < 700) return;   // двойно докосване при снимането да не запише веднага, без да се види снимката
    if (S.dbl && !S.waitConfirm) {
      if (!sureAt) return sureOn();
      if (Date.now() - sureAt < 500) return;   // бързо двойно докосване не е потвърждение
    }
    sureOff(); stopCount(' '); confirmSet(false);
  };
  /** „← Назад“ (долу, горе и на телефона): от друго огледало към сканираното, иначе към началото. */
  function cardBack() {
    if (S.photo && S.target && !busyHere() && !S.waitConfirm) return leaveAsk();
    leaveCard();
  }
  /** 1.4.0 (24.12): снимката е направена, но не е записано → пита, вместо да я изгуби мълчаливо. */
  function leaveAsk() {
    stopCount(); sureOff();
    var to = S.target.toUpperCase();
    $('leaveTitle').textContent = '№' + S.card.num + ' ОЩЕ НЕ Е „' + to + '“';
    $('leaveSave').textContent = '✓ ЗАПИШИ ' + to + (frAsk() ? ' (и рамката)' : '');
    $('leaveBox').hidden = false; beep('warn');
  }
  $('leaveSave').onclick = function () { $('leaveBox').hidden = true; confirmSet(false); };
  $('leaveNo').onclick = function () { $('leaveBox').hidden = true; S.photo = ''; leaveCard(); };
  /** Телефонът е заключен или е отворено друго приложение след снимката: НИЩО не се записва (24.12, собственикът), при връщане пита.
      Картата и снимката се пазят и в телефона: ако междувременно приложението бъде затворено, пита при следващото отваряне. */
  function draftSave() {
    if (cur !== 'scrCard' || !S.photo || !S.card || !S.target) return;
    var r = cardReq || {};
    lsSet('draft', { at: Date.now(), who: S.name, req: r.code ? { code: r.code } : { num: S.card.num, ym: ymOf(S.card.sheet), sib: r.sib },
                     card: S.card, target: S.target, skip: S.skip, photo: S.photo, dbl: S.dbl });
  }
  function draftDrop() { try { localStorage.removeItem(LS + 'draft'); } catch (e) {} }
  /** При ново отваряне: последната снимка без запис (до 12 часа, само на същия човек). */
  function draftAsk() {
    var d = lsGet('draft', null); draftDrop();
    if (!d || !d.card || !d.photo || d.who !== S.name || Date.now() - d.at > 432e5) return false;
    cardReq = d.req; S.card = d.card; S.target = d.target; S.skip = d.skip; S.photo = d.photo; S.dbl = d.dbl;
    S.pending = false; S.waitConfirm = ''; S.flash = ''; S.offline = false;
    renderInfo(S.card); paintAction(); show('scrCard'); leaveAsk();
    return true;
  }
  function leaveCard() {
    if (rootCard) return backToRoot();
    stopCount(); sureOff();
    if (cardReq && cardReq.code) hush(cardReq.raw || cardReq.code, 15000, false);
    cardReq = null; goHome();
  }
  $('cancelBtn').onclick = cardBack;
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
    if (!S.card || busyHere()) return;
    stopCount();
    takePhoto(photoTip(S.card, S.target)).then(function (b64) { S.photo = b64; shotAt = Date.now(); show('scrCard'); paintAction(); },
                                                                   function () { show('scrCard'); paintAction(); });
  }
  function reqTarget() {
    var r = cardReq || {};
    if (r.code) return { code: r.code };
    return { num: S.card.num, ym: ymOf(S.card.sheet) };
  }
  function setReq(auto) {
    var c = S.card, rq = reqTarget();
    rq.sid = newSid(); rq.expect = c.st; rq.to = S.target; rq.skip = S.skip; rq.auto = !!auto; rq.chg = (c.chg || []).length;
    if (S.photo) rq.photo = S.photo;
    return rq;
  }
  function confirmSet(auto) {
    if (busyHere() || !S.card || !S.target) return;
    if (needPhotoFor(S.card.st, S.target) && !S.photo) return;
    if (S.pending) {   // бързата карта: записът чака проверката на сървъра (обикновено 2-4 сек)
      S.waitConfirm = auto ? 'auto' : 'tap';
      $('cnt').disabled = true; $('cntSmall').textContent = 'проверява поръчката…';
      return;
    }
    var c = S.card, rq = setReq(auto);
    send('set', rq, { num: c.num, sheet: c.sheet, from: c.st, to: S.target });
  }
  /** Звукът при успех: всеки статус свой (по-нагоре и по-пълно = по-близо до края). */
  function okSound(op, info) {
    if (op === 'undo') return 'undo';
    if (op === 'frame') return 'ok';
    if (op === 'problem' || op === 'question') return 'sent';
    return ({ 'Налично': 'nal', 'Готово': 'got', 'Опаковано': 'opak' })[info && info.to] || 'ok';
  }
  /** 1.4.0: новият статус влиза веднага и в списъка на телефона (иначе бързата карта показва стария до опресняване). */
  function listSet(sheet, num, to) {
    if (!S.list || !S.list.items) return;
    S.list.items = S.list.items.filter(function (i) {
      if (i.s !== sheet || i.n !== num) return true;
      i.st = to; return to !== 'Опаковано';
    });
    lsSet('list', S.list);
  }
  /** 1.5.0: рамката е записана: влиза веднага в списъка на телефона. */
  function listFrame(info, j) {
    ((S.list && S.list.items) || []).forEach(function (i) {
      if (i.s !== info.sheet || i.n !== info.num || !i.fr) return;
      if (j.fr) i.fr = j.fr;
      else if (String(i.fr.p).indexOf(info.part) < 0) i.fr = { n: i.fr.n, p: (String(i.fr.p) + info.part).split('').sort().join(''), by: S.name, at: '' };
    });
    if (S.list) lsSet('list', S.list);
  }
  /** 1.4.0: временна грешка (Google не отговори, сървърът е зает, твърде бързо): записът не се отказва, опитва се пак. */
  function tempErr(j) { return j.level === 'retry' || (j.level === 'err' && (!!j.retry || /^ТВЪРДЕ (МНОГО ЗАЯВКИ|БЪРЗО)/.test(j.title || ''))); }
  function infoKey(i) { return i ? i.sheet + '|' + i.num : ''; }
  /** Записва се точно картата, която е на екрана. */
  function busyHere() { return S.busy && S.card === S.busyCard; }
  /** Сървърът прие записа (направо или от опашката). */
  function saved(op, rq, info, j) {
    if (op === 'set') draftDrop();
    if (rq.code) { if (op === 'set' && info.to === 'Готово') delete quiet[rq.code]; else hush(rq.code, 60000, true); }
    var fam = function (o) { return o === 'set' || o === 'frame' ? o : 'issue'; };
    missFix(function (r) {
      if (infoKey(r.info) !== infoKey(info)) return false;
      if (op === 'set' && r.op === 'frame') return pastSt(info.to, 'Готово');   // 1.5.0: готовото огледало носи и рамката
      return fam(r.op) === fam(op) && (op !== 'set' || pastSt(info.to, r.info.to)) && (op !== 'frame' || r.info.part === info.part);
    });
    if (op === 'frame' && !j.proba) listFrame(info, j);
    if (op === 'set' && !j.proba && !j.test) { listSet(info.sheet, info.num, info.to); lastSet[infoKey(info)] = { at: Date.now(), to: info.to }; }
  }
  /** Изпраща запис; без връзка или при временна грешка → опашката в телефона. Ако човекът вече е на друг екран, резултатът не го прекъсва. */
  function send(op, rq, info) {
    rq.t = rq.t || Date.now();   // 1.6.0: кога е направено (без интернет тръгва по-късно)
    var card = S.card, done = function (j) {
      var here = (cur === 'scrCard' || cur === 'scrIssue') && S.card === card;
      if (j.level === 'err') { addRes(op, rq, info, j, Date.now()); if (here || cur === 'scrHome') goHome(); else { beep('err'); renderTop(); } return; }   // прозорецът казва какво да се направи
      if (here && op !== 'set' && S.photo && S.target) {   // сигналът е пратен, а снимката за статуса още не е записана
        note('✓ Изпратено до офиса'); show('scrCard'); paintAction(); return leaveAsk();
      }
      if (here) return result(j);
      note(j.level === 'ok' ? '✓ ' + String(j.title || '').replace(/ ✓$/, '') : '');
      if (cur === 'scrHome') renderList();
    };
    // друг запис още върви или чака за същото огледало → на опашката, в реда на сканиране
    if (S.busy || S.queue.some(function (x) { return infoKey(x.info) === infoKey(info); })) {
      enqueue(op, rq, info); beep('queued'); setTimeout(flushQueue, 50);
      return result({ level: 'warn', title: '№' + (info.num || '') + ': ЧАКА РЕДА СИ', detail: 'Записано в телефона. Тръгва само след предишния запис.' });
    }
    S.busy = true; S.busyCard = card; S.busyInfo = info; S.busyOp = op;
    var free = function () { S.busy = false; S.busyCard = null; S.busyInfo = null; S.busyOp = ''; setTimeout(flushQueue, 50); };
    $('cnt').disabled = true; $('cntSmall').textContent = 'записва се…';
    api(op, rq, rq.photo ? 60000 : 30000).then(function (j) {
      free(); lastRefresh = 0;
      if (j.level === 'update') { enqueue(op, rq, info); return askUpdate(j); }   // записът чака обновяването, не се губи
      if (tempErr(j)) { enqueue(op, rq, info); beep('queued'); return done({ level: 'warn', title: 'СЪРВЪРЪТ Е ЗАЕТ', detail: 'Записано в телефона (№' + (info.num || '') + '). Тръгва само след малко.' }); }
      if (j.level === 'err' && op === 'set' && j.now_st && pastSt(j.now_st, rq.to)) j = { level: 'ok', title: '№' + info.num + ' ВЕЧЕ Е „' + j.now_st.toUpperCase() + '“ ✓', detail: 'Записано е от по-рано.' };
      if (j.level === 'ok' || j.level === 'warn') saved(op, rq, info, j);
      if (j.level !== 'err') beep(j.level === 'ok' ? okSound(op, info) : 'warn');
      done(j);
    }).catch(function (e) {
      free();
      enqueue(op, rq, info);
      if (e && e.handled) return;   // спрян достъп: записът остава в телефона
      beep('queued');
      done({ level: 'warn', title: S.online ? 'СЪРВЪРЪТ НЕ ОТГОВОРИ' : 'НЯМА ВРЪЗКА', detail: 'Записано в телефона (№' + (info.num || '') + '). Тръгва само' + (S.online ? ' след малко' : ', щом има интернет') + '. Виж „Днес“.' });
    });
  }

  // ---------------------------------------------------------------- опашка без интернет
  var flushing = false, QWAIT = [5, 15, 30, 60, 120, 300];   // сек до следващия опит след временна грешка
  function enqueue(op, rq, info) {
    rq.t = rq.t || Date.now();
    if (op === 'set') draftDrop();   // вече е в опашката на телефона
    S.queue.push({ op: op, rq: rq, info: info, at: Date.now(), who: S.name });
    if (!lsSet('queue', S.queue)) {   // пълна памет (много снимки без интернет): държи се до затваряне на приложението
      S.memFull = true;
    }
    renderTop();
  }
  function addRes(op, rq, info, j, at) {
    S.qres.unshift({ at: at, info: info, op: op, level: j.level, title: j.title, detail: j.detail, now: j.now_st || '', sid: rq.sid });
    var k = 0; S.qres = S.qres.filter(function (r) { return r.level === 'err' && !r.fixed ? true : k++ < 30; }).slice(0, 80);   // незаписаните не се изместват от другите
    lsSet('qres', S.qres);
  }
  /** Първият запис, на който му е време; записите за едно огледало вървят по ред. */
  function nextItem() {
    var now = Date.now(), held = {};
    if (S.busy) held[infoKey(S.busyInfo)] = 1;
    for (var i = 0; i < S.queue.length; i++) {
      var it = S.queue[i], k = infoKey(it.info);
      if (!held[k] && !(it.next > now && it.next < now + 600000)) return it;
      held[k] = 1;
    }
    return null;
  }
  function flushQueue() {
    if (flushing || !S.queue.length || !S.key || (S.blocked && Date.now() - S.blocked < 300000) || (S.hold && Date.now() - S.hold < 300000)) return;
    var item = nextItem(); if (!item) return;
    flushing = true;
    api(item.op, item.rq, item.rq.photo ? 60000 : 30000).then(function (j) {
      flushing = false;
      if (j.level === 'update') return;   // остава в телефона
      if (tempErr(j)) {
        item.tries = (item.tries || 0) + 1;
        var w = QWAIT[Math.min(item.tries, QWAIT.length) - 1] * 1000;
        item.next = Date.now() + w; lsSet('queue', S.queue);
        setTimeout(flushQueue, w + 100); renderTop();
        flushQueue();   // другите записи не чакат този
        return;
      }
      S.queue = S.queue.filter(function (x) { return x !== item; });
      if (lsSet('queue', S.queue)) S.memFull = false;
      // статусът вече е точно този (отговорът на първия опит се е изгубил или офисът го е сложил): не е грешка
      if (j.level === 'err' && item.op === 'set' && j.now_st && pastSt(j.now_st, item.rq.to)) j = { level: 'ok', title: '№' + item.info.num + ' вече е „' + j.now_st + '“', detail: '' };
      if (j.level === 'ok' || j.level === 'warn') saved(item.op, item.rq, item.info, j);
      addRes(item.op, item.rq, item.info, j, item.at);
      bulkMark(item.rq.sid, j);
      if (j.level === 'err' && !(cur === 'scrHome' && !S.bulk)) beep('err');   // на началния екран звукът идва с прозореца
      lastRefresh = 0;
      if (cur === 'scrHome') renderList();
      if (S.lock && cur === 'scrGate' && !S.queue.length) { var lk = S.lock; S.lock = ''; lockShow(lk); }   // „всичко е записано“
      renderTop();
      missAsk();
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
    if (busyHere() || !S.card) return;   // двойно натискане: един сигнал до офиса, не два
    var chips = Array.prototype.filter.call($('issueChips').children, function (b) { return b.classList.contains('on'); }).map(function (b) { return b.textContent; });
    var text = chips.concat([$('issueText').value.trim()]).filter(String).join(': ');
    if (!text) { $('issueText').placeholder = 'Първо избери бутон отгоре или напиши какво има'; $('issueText').focus(); beep('warn'); return; }
    if (issueOp === 'problem' && !issuePhoto) { $('issuePhotoBtn').click(); return; }
    var rq = reqTarget(); rq.sid = newSid(); rq.text = text; if (issuePhoto) rq.photo = issuePhoto;
    send(issueOp, rq, { num: S.card.num, sheet: S.card.sheet, act: issueOp === 'problem' ? 'проблем' : 'въпрос', note: text });
  };

  // ---------------------------------------------------------------- днес
  function openToday() {
    show('scrToday'); $('todayDay').hidden = true;
    var box = $('todayList'); clear(box);
    box.appendChild(el('div', 'muted', 'Зарежда…'));
    api('today', {}, 20000).then(function (j) { renderToday(j.today || [], true); dayPaint($('todayDay'), j.day); }, function (e) { if (!(e && e.handled)) renderToday([], false); });
  }
  function renderToday(list, ok) {
    var box = $('todayList'); clear(box);
    S.queue.forEach(function (q) { addTodayItem(box, '⏳ ' + new Date(q.at).toTimeString().slice(0, 5) + ' №' + (q.info.num || '') + ' ' + todayWhat(q.info, q.op), S.online ? 'чака да се запише' : 'чака връзка', null); });
    missList().forEach(function (r) {
      addTodayItem(box, '⚠️ №' + (r.info.num || '') + ' ' + todayWhat(r.info, r.op), (r.title || '') + ' ' + (r.detail || ''), null);
    });
    if (!ok) box.appendChild(el('div', 'muted', 'Няма връзка: показва само чакащите в телефона.'));
    list.forEach(function (x) {
      var what = x.act === 'рамка' ? '→ рамката е готова' + (x.note ? ' (' + x.note.replace(/^рамка /, '') + ')' : '') : x.act === 'статус' ? '→ ' + x.to : x.act === 'отмяна' ? '↩️ отмяна (' + x.from + ' → ' + x.to + ')' : x.act === 'проблем' ? '⚠️ ' + x.note : '❓ ' + x.note;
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
  function todayWhat(info, op) { return op === 'frame' ? '→ рамката е готова' + (info.n > 1 ? ' (' + info.part + ' от 2)' : '') : op === 'set' ? '→ ' + info.to : op === 'undo' ? 'отмяна' : op === 'problem' ? '⚠️ проблем' : '❓ въпрос'; }
  function addTodayItem(box, line, sub, undoItem, struck) {
    var it = el('div', 'it'), left = el('span', '', line);
    if (struck) left.style.textDecoration = 'line-through';
    if (sub) left.appendChild(el('i', '', sub));
    it.appendChild(left);
    if (undoItem) {
      var b = el('button', 'undo', 'Отмени');
      b.onclick = function () {
        if (!confirm(undoItem.act === 'рамка' ? 'Да отменя ли, че рамката на №' + undoItem.n + ' е готова?' : 'Да отменя ли №' + undoItem.n + ' → ' + undoItem.to + '?\nВръща се на „' + (undoItem.from || 'празно') + '“.')) return;
        b.disabled = true;
        api('undo', { sid: newSid(), target: undoItem.sid }, 30000).then(function (j) { beep(j.level === 'ok' ? 'undo' : 'err'); lastRefresh = 0; result(j); },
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
    if (!newVer || S.busy || counting || S.bulk || !$('missBox').hidden) return false;
    newVer = false; location.reload(); return true;
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').then(function (r) { swReg = r; lastUpd = Date.now(); r.update().catch(function () {}); }, function () {});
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
