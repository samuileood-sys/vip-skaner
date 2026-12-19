/* ВИП Скенер: звуци и вибрация (14.12.2026).
   Собствени звуци, синтезирани в телефона (Web Audio): без файлове, без чужди записи.
   Стил: меки, кратки тонове от една тоналност (ми мажор). Трите статуса се различават на слух отстрани
   (14.12, собственикът: „сходни са, мога да ги бъркам“) по брой удари, звучене и дължина:
   Налично = 1 дървен удар, Готово = 2 стъклени звънчета, Опаковано = бърза стълбичка от 4 тона + акорд.
   Сканиране = бийп като на истински скенер, омекотен. Тонове над 500 Hz: високоговорителят на телефона не свири ниско.
   Вибрацията е лека (10-35 мс), само на Android: iPhone не дава вибрация на уеб приложения. */
(function () {
  'use strict';
  var ctx = null, out = null, noise = null;
  var N = { B5: 987.77, E5: 659.25, Gs5: 830.61, A5: 880, C5: 523.25, Fs5: 739.99,
            E6: 1318.51, Gs6: 1661.22, B6: 1975.53, E7: 2637.02 };

  function init() {
    try {
      if (ctx) { if (ctx.state !== 'running') ctx.resume(); return ctx; }
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      var comp = ctx.createDynamicsCompressor();   // пази от изкривяване, когато звучат няколко тона заедно
      comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.002; comp.release.value = 0.15;
      out = ctx.createGain(); out.gain.value = 0.9;
      out.connect(comp); comp.connect(ctx.destination);
      if (ctx.state !== 'running') ctx.resume();
      return ctx;
    } catch (e) { return null; }
  }
  /** Удар с мека палка: основен тон + обертони 2x и ~4x (като маримба), гаснат бързо. bright 0-1 = колко „звънко“. */
  function mallet(t, f, len, vol, bright) {
    if (bright == null) bright = 1;
    [[1, 1, len], [2, 0.16 * bright, len * 0.45], [3.98, 0.3 * bright, len * 0.2]].forEach(function (p) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(f * p[0], t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * p[1]), t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + p[2]);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + p[2] + 0.03);
    });
  }
  /** „Балонче“: тон, който се плъзга от f0 до f1. */
  function pop(t, f0, f1, len, vol) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + len + 0.03);
  }
  /** Звънче от стъкло: нехармонични обертони (1 : 2,76 : 5,4 : 8,93) звучат „кристално“, не като дърво. */
  function bell(t, f, len, vol) {
    [[1, 1, len], [2.76, 0.42, len * 0.5], [5.4, 0.22, len * 0.25], [8.93, 0.1, len * 0.12]].forEach(function (p) {
      if (f * p[0] > 12000) return;
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(f * p[0], t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * p[1]), t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + p[2]);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + p[2] + 0.03);
    });
  }
  /** Бийп на ръчен скенер (около 3 kHz), омекотен (14.12, собственикът: „леко анимирай, да не е толкова остър“):
      тонът се плъзга леко нагоре в началото, звукът се отваря постепенно и затихва, вместо да е равен и рязък. */
  function piezo(t, f, len, vol) {
    var fl = ctx.createBiquadFilter(), g = ctx.createGain();
    fl.type = 'lowpass'; fl.Q.value = 0.7;
    fl.frequency.setValueAtTime(2600, t); fl.frequency.linearRampToValueAtTime(4200, t + 0.03);
    [['triangle', 1], ['square', 0.22]].forEach(function (w) {
      var o = ctx.createOscillator(), og = ctx.createGain();
      o.type = w[0];
      o.frequency.setValueAtTime(f * 0.88, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.025);
      og.gain.value = w[1]; o.connect(og); og.connect(fl); o.start(t); o.stop(t + len + 0.04);
    });
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(vol * 0.3, t + len - 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.025);
    fl.connect(g); g.connect(out);
  }
  /** Кратко щракване (затвор на камера). */
  function click(t, vol) {
    if (!noise) {
      noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.05), ctx.sampleRate);
      var d = noise.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    }
    var s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; f.type = 'bandpass'; f.frequency.value = 3200; f.Q.value = 0.9; g.gain.value = vol;
    s.connect(f); f.connect(g); g.connect(out); s.start(t);
  }

  // Звуците: [описание за пробната страница, функция, вибрация (мс)]
  var SOUNDS = {
    scan:   ['Прочетен баркод (като скенер)', function (t) { piezo(t, 2950, 0.1, 0.3); }, 10],
    nal:    ['→ НАЛИЧНО: 1 дървен удар', function (t) { pop(t, 1700, 900, 0.018, 0.35); mallet(t + 0.004, N.Gs5, 0.42, 1.15, 0.45); }, 14],
    got:    ['→ ГОТОВО: 2 стъклени звънчета', function (t) { bell(t, N.E6, 0.4, 0.42); bell(t + 0.11, N.B6, 0.55, 0.42); }, [10, 45, 10]],
    opak:   ['→ ОПАКОВАНО: стълбичка + акорд', function (t) {
              pop(t, 760, 420, 0.06, 0.32);                                                          // „затваря кашона“
              [N.E5, N.B5, N.E6, N.Gs6].forEach(function (f, i) { mallet(t + 0.05 + i * 0.045, f, 0.3, 0.38, 0.8); });   // бърза стълбичка нагоре
              [N.E6, N.Gs6, N.B6].forEach(function (f) { mallet(t + 0.23, f, 0.8, 0.26, 0.7); });   // акорд
              bell(t + 0.3, N.E7, 0.5, 0.12);                                                       // искрица
            }, [10, 45, 10, 45, 18]],
    undo:   ['Отмяна (статусът се връща)', function (t) { mallet(t, N.E6, 0.28, 0.4, 0.6); mallet(t + 0.09, N.B5, 0.45, 0.42, 0.6); }, 14],
    sent:   ['Проблем или въпрос е пратен', function (t) { pop(t, 620, 1400, 0.12, 0.3); mallet(t + 0.11, N.Gs6, 0.45, 0.4, 0.8); }, 14],
    queued: ['Без интернет: записано в телефона', function (t) { pop(t, 1350, 650, 0.09, 0.4); pop(t + 0.12, 1350, 650, 0.09, 0.3); }, [12, 80, 12]],
    warn:   ['Внимание: прочети, преди да натиснеш', function (t) { mallet(t, N.A5, 0.22, 0.5, 0.5); mallet(t + 0.16, N.A5, 0.3, 0.5, 0.5); }, [22, 90, 22]],
    err:    ['Грешка или отказ (НЕ работи)', function (t) { mallet(t, N.Fs5, 0.2, 0.55, 0.4); mallet(t + 0.15, N.C5, 0.42, 0.6, 0.4); }, [35, 70, 35]],
    late:   ['Закъсняла поръчка: 3 бързи удара', function (t) { [0, 0.11, 0.22].forEach(function (d) { mallet(t + d, N.C5, 0.16, 0.6, 0.55); }); }, [30, 60, 30, 60, 30]],
    photo:  ['Снимка', function (t) { click(t, 0.8); click(t + 0.055, 0.55); }, 10],
    ok:     ['Успех (общ: активиране)', function (t) { mallet(t, N.E6, 0.45, 0.75); }, 14],
  };

  function play(kind) {
    var s = SOUNDS[kind] || SOUNDS.ok;
    if (init()) { try { s[1](ctx.currentTime + 0.01); } catch (e) {} }
    try { if (navigator.vibrate) navigator.vibrate(s[2]); } catch (e) {}
  }
  window.VipSfx = { play: play, unlock: init, list: SOUNDS };
})();
