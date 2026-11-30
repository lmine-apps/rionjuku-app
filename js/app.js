/**
 * 凛穏塾 動画視聴アプリ ── 受講生画面
 *
 * 画面の流れ：
 *   ログイン → （コースが1つならそのまま視聴画面／複数ならコース選択）→ 視聴
 *   左サイドバー＝選択中コースの「章＋レッスン」（章タップで開閉）
 */
(function () {
  'use strict';
  var api = RJ.api, store = RJ.store, esc = RJ.esc;

  var state = {
    watchCounts: {},
    user: null, courses: [], news: [], myReplies: {},
    ci: -1,          // 選択中のコース
    flat: [],        // 表示順に並べたレッスン
    vi: -1,          // 視聴中のレッスン
    player: null,
    openChaps: {},   // 章の開閉状態
    watched: {}      // 観た動画のID（サーバーの「視聴状況」と同じ中身）
  };
  var WATCH_KEY = 'rj_watched', READ_KEY = 'rj_news_read', LIKE_KEY = 'rj_news_liked', ORDER_KEY = 'rj_order';
  var RATE_KEY = 'rj_rate';        // 再生速度（この端末だけが覚える）
  var uid = RJ.pickUid();

  var $ = function (id) { return document.getElementById(id); };
  function ls(key) { try { return JSON.parse(localStorage.getItem(key) || '{}'); } catch (e) { return {}; } }
  function lsSave(key, obj) { try { localStorage.setItem(key, JSON.stringify(obj)); } catch (e) {} }
  function order() { try { return localStorage.getItem(ORDER_KEY) || 'new'; } catch (e) { return 'new'; } }
  function setOrder(v) { try { localStorage.setItem(ORDER_KEY, v); } catch (e) {} }

  // ---------- この端末で続きから見る ----------
  // メール・デモ/本番ごとに分離。動画URL・トークンは記録しない。
  var RESUME_PREFIX = 'rj_resume:v1:', resumeSession = null, resumeView = 0;
  function resumeStorageKey() {
    var mail = state.user && state.user.email;
    return mail ? RESUME_PREFIX + (RJ.MOCK ? 'demo:' : 'live:') + String(mail).trim().toLowerCase() : '';
  }
  function validResume(r) {
    return r && typeof r.course === 'string' && typeof r.id === 'string' && typeof r.media === 'string'
      && typeof r.seconds === 'number' && isFinite(r.seconds) && r.seconds >= 5
      && typeof r.duration === 'number' && isFinite(r.duration) && r.duration > r.seconds + 3
      && typeof r.at === 'number' && isFinite(r.at) && r.at > Date.now() - 180 * 86400000;
  }
  function sameResume(a, b) { return a.course === b.course && a.id === b.id && a.media === b.media; }
  function readResume(key) {
    if (!key) return [];
    try {
      var data = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(data) ? data.filter(validResume).sort(function (a, b) { return b.at - a.at; }).slice(0, 30) : [];
    } catch (e) { return []; }
  }
  function writeResume(key, record, remove) {
    if (!key) return;
    var list = readResume(key).filter(function (r) { return !sameResume(r, record); });
    if (!remove && validResume(record)) list.unshift(record);
    try { localStorage.setItem(key, JSON.stringify(list.slice(0, 30))); } catch (e) {}
  }
  function resumeIdentity(v, course) {
    var vm = v && RJ.parseVimeo(v.url);
    return vm ? { course: course, id: String(v.id), media: vm.id } : null;
  }
  function findResumeVideo(record) {
    var found = null;
    state.courses.some(function (c, ci) {
      if (c.name !== record.course) return false;
      return c.chapters.some(function (ch) {
        return ch.videos.some(function (v) {
          var identity = resumeIdentity(v, c.name);
          if (v.state !== 'open' || !identity || !sameResume(identity, record)) return false;
          found = { ci: ci, v: v };
          return true;
        });
      });
    });
    return found;
  }
  function resumeTime(seconds) {
    var n = Math.floor(seconds), h = Math.floor(n / 3600), m = Math.floor(n % 3600 / 60), s = n % 60;
    return (h ? h + '時間' : '') + (m ? m + '分' : '') + (s || (!h && !m) ? s + '秒' : '');
  }
  function resumePanel(id, before) {
    var panel = $(id);
    if (!panel) {
      panel = document.createElement('section');
      panel.id = id; panel.className = 'resume-card hidden';
      panel.setAttribute('aria-label', '前回の続き');
      before.parentNode.insertBefore(panel, before);
    }
    return panel;
  }
  function paintResume(panel, record, video) {
    if (!record || !video) { panel.classList.add('hidden'); panel.innerHTML = ''; return; }
    panel.classList.remove('hidden');
    panel.innerHTML = '<h2 class="resume-heading">前回の続き</h2>'
      + '<p class="resume-course">' + esc(record.course) + '</p>'
      + '<p class="resume-title">' + esc(video.title || '（無題）') + '</p>'
      + '<div class="resume-actions"><button class="btn" type="button" data-resume>'
      + esc(resumeTime(record.seconds)) + 'から再開</button>'
      + '<button class="btn ghost" type="button" data-restart>はじめから見る</button></div>'
      + '<p class="resume-note">この端末での再生位置です。</p>'
      + '<p class="resume-msg" role="status" aria-live="polite"></p>';
    panel.querySelector('[data-resume]').onclick = function () { resumeFrom(record, false, panel); };
    panel.querySelector('[data-restart]').onclick = function () { resumeFrom(record, true, panel); };
  }
  function renderResumePicker() {
    var panel = resumePanel('resumePicker', $('pickerList')), records = readResume(resumeStorageKey()), match = null, record = null;
    records.some(function (r) { match = findResumeVideo(r); if (match) { record = r; return true; } return false; });
    paintResume(panel, record, match && match.v);
  }
  function renderResumeWatch() {
    var panel = resumePanel('resumeWatch', $('player').parentNode), item = state.flat[state.vi];
    var c = state.courses[state.ci], record = null;
    if (item && c && !(resumeSession && resumeSession.played)) {
      var identity = resumeIdentity(item.v, c.name);
      if (identity) record = readResume(resumeStorageKey()).filter(function (r) { return sameResume(r, identity); })[0];
      if (record && !findResumeVideo(record)) record = null;
    }
    paintResume(panel, record, item && item.v);
  }
  function resumeFrom(record, fromStart, panel) {
    var key = resumeStorageKey(), view = resumeView, msg = panel.querySelector('.resume-msg');
    var buttons = panel.querySelectorAll('button');
    Array.prototype.forEach.call(buttons, function (b) { b.disabled = true; });
    msg.textContent = '視聴できるか確認しています…';
    // 控えの一覧だけでは再開しない。最新の権限・期限・動画の同一性を確認する。
    api('data', { token: store.token(), uid: uid }).then(function (res) {
      if (view !== resumeView || key !== resumeStorageKey()) return;
      if (!res || !res.ok) {
        if (res && (res.error === 'unauthorized' || res.error === 'stopped' || res.error === 'device_limit')) {
          store.clear(); showLogin(RJ.errMsg(res)); return;
        }
        throw new Error('確認できませんでした。通信状態をご確認のうえ、もう一度お試しください。');
      }
      applyData(res); saveDataCache(res);
      var found = findResumeVideo(record);
      if (!found) { msg.textContent = 'この動画は現在視聴できません。別の動画をお選びください。'; return; }
      endResumeSession();
      if (fromStart) writeResume(key, record, true);
      openCourse(found.ci, { id: record.id, media: record.media, seconds: fromStart ? 0 : record.seconds });
      closeDrawer();
      $('vTitle').setAttribute('tabindex', '-1');
      $('vTitle').focus({ preventScroll: true });
    }).catch(function (e) {
      if (view === resumeView && key === resumeStorageKey()) msg.textContent = e.message;
    }).then(function () {
      Array.prototype.forEach.call(buttons, function (b) { b.disabled = false; });
    });
  }
  function flushResume() {
    if (resumeSession && resumeSession.pending) {
      writeResume(resumeSession.key, resumeSession.pending, false);
      resumeSession.pending = null; resumeSession.savedAt = Date.now();
    }
  }
  function endResumeSession() {
    if (!resumeSession) return;
    flushResume();
    var session = resumeSession;
    resumeSession = null;
    Object.keys(session.handlers).forEach(function (name) {
      try { session.player.off(name, session.handlers[name]); } catch (e) {}
    });
  }
  function trackResume(v) {
    var player = state.player, c = state.courses[state.ci], identity = c && resumeIdentity(v, c.name);
    if (!player || !player.on || !identity || v.state !== 'open') return;
    var session = {
      player: player, key: resumeStorageKey(), played: false, finished: false,
      pending: null, savedAt: 0, handlers: {}
    };
    resumeSession = session;
    function active() { return resumeSession === session; }
    function position(d, force) {
      if (!active() || !session.played || session.finished || !d
        || typeof d.seconds !== 'number' || typeof d.duration !== 'number'
        || !isFinite(d.seconds) || !isFinite(d.duration) || d.seconds < 0 || d.duration <= 0) return;
      var record = {
        course: identity.course, id: identity.id, media: identity.media,
        seconds: Math.floor(d.seconds), duration: d.duration, at: Date.now()
      };
      // 終端付近を再開候補に残さない（「視聴済み」の90%判定とは別）。
      if (d.duration - d.seconds <= 3) { session.pending = null; writeResume(session.key, record, true); return; }
      if (!validResume(record)) return;
      session.pending = record;
      if (force || Date.now() - session.savedAt >= 5000) flushResume();
    }
    session.handlers.play = function () {
      if (!active()) return;
      session.played = true; session.finished = false;
      if ($('resumeWatch')) $('resumeWatch').classList.add('hidden');
    };
    session.handlers.timeupdate = function (d) { position(d, false); };
    session.handlers.pause = function (d) { position(d, true); flushResume(); };
    session.handlers.seeked = function (d) { position(d, true); };
    session.handlers.ended = function () {
      if (!active()) return;
      session.finished = true; session.pending = null;
      writeResume(session.key, identity, true);
    };
    try {
      Object.keys(session.handlers).forEach(function (name) { player.on(name, session.handlers[name]); });
    } catch (e) { endResumeSession(); }
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden) flushResume(); });
  window.addEventListener('pagehide', flushResume);
  // ---------- 視聴済み ----------
  // 記録はスプレッドシート（「視聴状況」タブ）が正。端末には画面をすぐ描くための控えを置く。
  // state.watched は「観た動画のID」の集合。
  function watchKey(v) { return v.id + '|' + v.title; }
  function isWatched(v) { return !!(v && state.watched[v.id]); }

  /** 印を付ける／外す。画面はすぐ変えて、サーバーへは裏で送る */
  function setWatched(v, on) {
    if (!v) return;
    if (on) state.watched[v.id] = 1; else delete state.watched[v.id];
    saveWatchCache();
    api('watch_save', { token: store.token(), id: v.id, done: on ? 1 : 0 })
      .catch(function () {});          // 通信が切れていても画面は進める
  }
  function toggleWatched(v) { setWatched(v, !isWatched(v)); return isWatched(v); }

  /** 端末の控え（ログインした人ごとに分ける） */
  function watchCacheKey() {
    return WATCH_KEY + ':' + ((state.user && state.user.email) || '');
  }
  function saveWatchCache() {
    try { localStorage.setItem(watchCacheKey(), Object.keys(state.watched).join(',')); } catch (e) {}
  }
  function loadWatchCache() {
    try {
      var raw = localStorage.getItem(watchCacheKey()) || '';
      raw.split(',').forEach(function (x) { if (x) state.watched[Number(x)] = 1; });
    } catch (e) {}
  }

  /**
   * 旧version（端末だけに持っていた頃）の記録をサーバーへ引き継ぐ。
   * 1回だけ実行し、済んだら印を付けて二度と走らせない。
   */
  function migrateOldWatched() {
    var done = 'rj_watch_moved:' + ((state.user && state.user.email) || '');
    try { if (localStorage.getItem(done)) return; } catch (e) { return; }
    var old = ls(WATCH_KEY);                 // { "12|タイトル": 1, ... }
    var ids = Object.keys(old).map(function (k) { return Number(String(k).split('|')[0]); })
      .filter(function (n) { return n > 0 && !state.watched[n]; });
    try { localStorage.setItem(done, '1'); } catch (e) {}
    if (!ids.length) return;
    ids.forEach(function (id) { state.watched[id] = 1; });
    saveWatchCache();
    ids.forEach(function (id) {
      api('watch_save', { token: store.token(), id: id, done: 1 }).catch(function () {});
    });
  }

  /** 進捗（観た本数／観られる本数） */
  function progress() {
    var total = 0, done = 0;
    state.courses.forEach(function (c) {
      c.chapters.forEach(function (ch) {
        ch.videos.forEach(function (v) { total++; if (isWatched(v)) done++; });
      });
    });
    return { done: done, total: total, rate: total ? Math.round(done * 100 / total) : 0 };
  }
  function courseProgress(c) {
    var total = 0, done = 0;
    c.chapters.forEach(function (ch) {
      ch.videos.forEach(function (v) { total++; if (isWatched(v)) done++; });
    });
    return { done: done, total: total, rate: total ? Math.round(done * 100 / total) : 0 };
  }
  function bar(pr) {
    return '<span class="pg"><span class="pg-bar"><i style="width:' + pr.rate + '%"></i></span>'
      + '<span class="pg-txt">' + pr.done + ' / ' + pr.total + '本</span></span>';
  }

  // ---------- ログイン ----------
  $('loginForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var btn = $('loginBtn'), msg = $('loginMsg');
    msg.className = 'msg'; msg.textContent = '';
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> 確認中…';
    api('login', { email: $('email').value, password: $('pass').value, uid: uid })
      .then(function (res) {
        if (!res || !res.ok) { msg.className = 'msg err'; msg.textContent = RJ.errMsg(res); return; }
        store.save(res.token, res.user);
        $('pass').value = '';
        start();
      })
      .catch(function (e) { msg.className = 'msg err'; msg.textContent = e.message; })
      .then(function () { btn.disabled = false; btn.textContent = 'ログイン'; });
  });

  // ---------- パスワードの設定（はじめての方／お忘れの方）----------
  //   入口は2つですが、やることは同じです。
  //   「初回」か「お忘れの再設定」かは、GAS側が閲覧者一覧を見て決めます。
  function openPasswordSetup(forgot) {
    RJ.modal(forgot ? 'パスワードを決め直す' : 'はじめての方（パスワードの設定）',
      (forgot && !uid
        ? '<div class="msg err" style="margin:0 0 14px">'
          + '凛穏塾のLINEから、このページを開いてください。<br>'
          + 'ご本人のご確認にLINEを使っているため、こちらからではお手続きができません。<br>'
          + 'LINEからお入りになれない場合は、運営スタッフまでお問い合わせください。</div>'
        : '')
      + '<p style="margin-top:0;font-size:14px">凛穏塾にご登録のメールアドレスを入力してください。<br>'
      + 'ご本人の確認ができたら、その場でパスワードをお決めいただけます。</p>'
      + '<div class="field"><label>メールアドレス</label>'
      + '<input id="fsEmail" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com"></div>',
      function (close, setMsg) {
        var mail = $('fsEmail').value.trim();
        if (!mail) { setMsg('メールアドレスを入力してください。'); return; }
        return api('first_check', { email: mail, uid: uid }).then(function (res) {
          if (!res || !res.ok) { setMsg(RJ.errMsg(res)); return; }
          close();
          firstStep2(mail, res);
        });
      }, { saveText: '次へ' });
  }
  // LINEでかんたんログイン（2026-11-16）
  // ログイン画面にも置く。メニューの「LINE連携」はログイン中の方しか見られないため、
  // ログアウトされた方・機種を変えられた方が、ここからステップを動かせるようにする。
  if (RJ.CFG.LINE_LINK_URL && RJ.CFG.LINE_QUICK_LOGIN) {
    $('lineLoginBox').classList.remove('hidden');
    $('lineLoginBtn').addEventListener('click', function () {
      RJ.modal('LINEでかんたんログイン',
        '<p style="margin-top:0">LINEが開きます。そのまま進んでいただくと、'
        + '<b>ログイン用のURL</b>がトークに届きます。</p>'
        + '<p>届いたURLを開いてください。'
        + '<b>連携がお済みの方は、そのままお入りいただけます。</b></p>'
        + '<p class="guide-caption">はじめての方は、一度だけメールアドレスとパスワードの入力をお願いします。'
        + 'それで連携が済み、次からは開くだけになります。</p>',
        function (close) {
          window.open(RJ.CFG.LINE_LINK_URL, '_blank', 'noopener');
          close();
        },
        { saveText: 'LINEを開く', cancelText: 'あとで' });
    });
  }

  $('firstLink').addEventListener('click', function () { openPasswordSetup(false); });
  $('forgotLink').addEventListener('click', function () { openPasswordSetup(true); });

  function firstStep2(mail, info) {
    var reset = (info && info.mode === 'reset');
    RJ.modal(reset ? ((info.name || '') + ' さん、パスワードの再設定')
                   : ((info.name || '') + ' さん、ようこそ'),
      '<p style="margin-top:0;font-size:14px">' + (reset
        ? '新しいパスワードを決めてください。<br>今までのパスワードは使えなくなります。'
        : 'これからお使いいただくパスワードを決めてください。') + '</p>'
      + (info.needWord
        ? '<div class="field"><label>合言葉（ご案内に記載しています）</label><input id="fsWord" type="text"></div>' : '')
      + '<div class="field"><label>新しいパスワード（4文字以上）</label>'
      + '<input id="fsPass" type="password" autocomplete="new-password"></div>'
      + '<div class="field"><label>もう一度入力してください</label>'
      + '<input id="fsPass2" type="password" autocomplete="new-password"></div>'
      + '<div class="hint">次回からは、このメールアドレスと'
      + (reset ? '新しいパスワード' : 'パスワード') + 'でログインします。<br>'
      + '凛穏塾のLINEからこのページを開けば、パスワードを入れずにお入りいただけます。</div>',
      function (close, setMsg) {
        var w = $('fsWord') ? $('fsWord').value.trim() : '';
        var p1 = $('fsPass').value.trim(), p2 = $('fsPass2').value.trim();
        if (info.needWord && !w) { setMsg('合言葉を入力してください。'); return; }
        if (p1.length < 4) { setMsg('パスワードは4文字以上にしてください。'); return; }
        if (p1 !== p2) { setMsg('パスワードが一致していません。'); return; }
        return api('first_password', { email: mail, password: p1, word: w, uid: uid }).then(function (res) {
          if (!res || !res.ok) { setMsg(RJ.errMsg(res)); return; }
          store.save(res.token, res.user);
          close();
          start();
        });
      }, { saveText: '設定して入る' });
  }

  // ---------- アカウントメニュー ----------
  $('acctBtn').addEventListener('click', function (ev) {
    ev.stopPropagation();
    $('acctMenu').classList.toggle('hidden');
  });
  document.addEventListener('click', function () { $('acctMenu').classList.add('hidden'); });
  $('acctMenu').addEventListener('click', function (ev) {
    var act = ev.target && ev.target.dataset ? ev.target.dataset.act : '';
    if (!act) return;
    $('acctMenu').classList.add('hidden');
    if (act === 'logout') { endResumeSession(); store.clear(); location.reload(); return; }
    if (act === 'admin') { location.href = 'admin.html' + (RJ.MOCK ? '?mock=1' : ''); return; }
    if (act === 'newnews') { location.href = 'admin.html?open=news' + (RJ.MOCK ? '&mock=1' : ''); return; }
    if (act === 'newvideo') { location.href = 'admin.html?open=video' + (RJ.MOCK ? '&mock=1' : ''); return; }
    if (act === 'linelink') showLineLink();
    if (act === 'name') editName();
    if (act === 'pass') editPassword();
    if (act === 'guide') showGuide();
    if (act === 'opening') showOpening(false);
    if (act === 'buy') showBuy(false);
    if (act === 'push') showPush();
    if (act === 'skin') showSkin();
    if (act === 'copy') copyUrl();
    if (act === 'update') updateApp();
    if (act === 'terms') window.open(RJ.CFG.TERMS_URL, '_blank', 'noopener');
    if (act === 'privacy') window.open(RJ.CFG.PRIVACY_URL, '_blank', 'noopener');
  });

  /* ---------- 配色を変える ----------
   * 見やすさの好みは人それぞれなので、4つの組み合わせから選べるようにする。
   * 選んだ色はその端末が覚える（サーバーには送らない）。
   * 背景・項目・文字色がセットで変わるので、読めない組み合わせにはならない。
   */
  var SKIN_KEY = 'rj_skin';
  var SKINS = [
    { id: '',      name: '標準',     desc: '濃紺とスカイブルー' },
    { id: 'soft',  name: 'やわらか', desc: '生成りの紙のような色。白がまぶしい方に' },
    { id: 'clear', name: 'くっきり', desc: '背景の写真を消して、文字と枠をはっきり' },
    { id: 'night', name: '夜',       desc: '暗い画面。暗いお部屋で観るときに' }
  ];
  function skin() {
    var v;
    try { v = localStorage.getItem(SKIN_KEY) || ''; } catch (e) { v = ''; }
    return /^(soft|clear|night)$/.test(v) ? v : '';
  }
  function applySkin(v) {
    if (v) document.documentElement.setAttribute('data-skin', v);
    else document.documentElement.removeAttribute('data-skin');
  }
  function setSkin(v) {
    try { if (v) localStorage.setItem(SKIN_KEY, v); else localStorage.removeItem(SKIN_KEY); } catch (e) {}
    applySkin(v);
  }
  applySkin(skin());   // 念のため（index.html の先頭でも当てている）
  // 確認用の裏口。?mock=1 のときだけ ?skin=soft|clear|night|std で切り替えられる
  (function () {
    if (!RJ.MOCK) return;
    var q = location.search.match(/[?&]skin=(soft|clear|night|std)/);
    if (q) applySkin(q[1] === 'std' ? '' : q[1]);
  })();

  function showSkin() {
    function list() {
      var now = skin();
      return '<div class="skin-list">' + SKINS.map(function (k) {
        return '<button class="skin' + (k.id === now ? ' on' : '') + '" data-skin-pick="' + k.id + '" type="button">'
          + '<span class="skin-sw sw-' + (k.id || 'std') + '"></span>'
          + '<span class="skin-t">' + esc(k.name) + '<small>' + esc(k.desc) + '</small></span>'
          + '<span class="skin-ck">✓</span></button>';
      }).join('') + '</div>'
      + '<p class="hint" style="margin-bottom:0">押すとすぐに切り替わります。'
      + 'この設定はこの端末だけのもので、ほかの方の画面は変わりません。</p>';
    }
    var m = RJ.modal('配色を変える', list(), null, { cancelText: '閉じる' });
    m.host.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-skin-pick]') : null;
      if (!b) return;
      setSkin(b.dataset.skinPick);
      Array.prototype.forEach.call(m.host.querySelectorAll('.skin'), function (x) {
        x.classList.toggle('on', x.dataset.skinPick === skin());
      });
    });
  }

  /* ---------- 最新の状態に更新 ----------
   * 新しい動画やお知らせが出てこない、というときの逃げ道。
   * 端末に控えてある一覧を捨てて、読み込み直す。
   * ★ログイン情報（トークン）・視聴済み・配色・再生速度は消さない。
   *   消すとログアウトしてしまい、かえって困らせるため。
   * ★通知のサービスワーカーにも触れない。通知が止まってしまうため。
   */
  function updateApp() {
    var body = '<p style="margin-top:0;font-size:14px">'
      + '新しい動画やお知らせが出てこないときに使ってください。<br>'
      + '画面を読み込み直して、最新の状態にします。</p>'
      + '<p style="font-size:13px;margin-bottom:0;color:var(--text-mid)">'
      + 'ログインしたままですので、パスワードの入力は要りません。<br>'
      + '視聴済みのチェックや配色の設定も、そのまま残ります。</p>';

    RJ.modal('最新の状態に更新', body, function () {
      // 端末に控えてある一覧だけを捨てる
      try {
        for (var i = localStorage.length - 1; i >= 0; i--) {
          var k = localStorage.key(i);
          if (k && k.indexOf(DATA_KEY) === 0) localStorage.removeItem(k);
        }
      } catch (e) {}

      function go() {
        // 同じURLだと古い画面が使い回されることがあるので、毎回ちがうURLにして開き直す
        location.replace(location.origin + location.pathname
          + (RJ.MOCK ? '?mock=1&r=' : '?r=') + Date.now());
      }
      if (window.caches && caches.keys) {
        return caches.keys()
          .then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); })
          .catch(function () {})
          .then(go);
      }
      go();
      return new Promise(function () {});   // 画面が切り替わるまで待たせる
    }, { saveText: '更新する', cancelText: '閉じる' });
  }

  // ---------- パソコンで見る（URLをコピー） ----------
  function copyUrl() {
    var url = RJ.CFG.PUBLIC_URL || (location.origin + location.pathname);
    function body(state) {
      return '<p style="margin-top:0;font-size:14px">パソコンでご覧になる場合は、'
        + 'このアドレスをパソコンのブラウザに貼り付けてください。</p>'
        + '<div class="url-box">' + esc(url) + '</div>'
        + '<div class="hint">' + state + '</div>'
        + '<p style="font-size:13px;margin-bottom:0">メールやLINEでご自身宛に送っておくと、あとから開きやすくなります。</p>';
    }
    var m = RJ.modal('パソコンで見る', body('コピーの準備をしています…'), null, { cancelText: '閉じる' });
    var hintEl = m.host.querySelector('.hint');
    function done(msg) { if (hintEl) hintEl.textContent = msg; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url)
        .then(function () { done('✓ コピーしました'); })
        .catch(function () { done('上のアドレスを長押し（PCは選択）してコピーしてください。'); });
    } else {
      done('上のアドレスを長押し（PCは選択）してコピーしてください。');
    }
  }

  // ---------- 通知の設定（Webプッシュ） ----------
  var PUSH_KEY = 'rj_push';        // '1'=オン '0'=本人が明示オフ
  function pushPref() { try { return localStorage.getItem(PUSH_KEY) || ''; } catch (e) { return ''; } }
  function setPushPref(v) { try { localStorage.setItem(PUSH_KEY, v); } catch (e) {} }

  function pushSupported() {
    return !!(RJ.CFG.PUSH_READY && RJ.CFG.FIREBASE && RJ.CFG.FIREBASE.projectId
      && 'Notification' in window && 'serviceWorker' in navigator);
  }
  /** iPhoneはホーム画面に追加していないと通知を受け取れない（判定は参考情報として使う） */
  function isIos() { return /iPad|iPhone|iPod/.test(navigator.userAgent); }
  function isStandalone() {
    return window.navigator.standalone === true
      || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  }
  /** この端末で通知そのものが使えるか（推測ではなく実際の機能で判断する） */
  function canNotify() { return ('Notification' in window) && ('serviceWorker' in navigator); }

  var fbLoading = null;
  function loadFirebase() {
    if (window.firebase && window.firebase.messaging) return Promise.resolve();
    if (fbLoading) return fbLoading;
    function one(src) {
      return new Promise(function (ok, ng) {
        var s = document.createElement('script');
        s.src = src; s.onload = ok; s.onerror = function () { ng(new Error('読み込みに失敗しました')); };
        document.head.appendChild(s);
      });
    }
    fbLoading = one('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js')
      .then(function () { return one('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js'); })
      .then(function () { firebase.initializeApp(RJ.CFG.FIREBASE); });
    return fbLoading;
  }

  /** 通知を有効にして、端末のトークンをスプシへ登録する */
  function pushEnable() {
    if (!pushSupported()) return Promise.reject(new Error('この端末では通知を利用できません。'));
    return loadFirebase()
      .then(function () { return Notification.requestPermission(); })
      .then(function (perm) {
        if (perm !== 'granted') throw new Error('通知が許可されませんでした。端末の設定からも変更できます。');
        var q = new URLSearchParams(RJ.CFG.FIREBASE).toString();
        // アプリと同じバージョンを渡す。URLが変わることで、新しいSWがすぐ使われる
        var sv = (document.querySelector('script[src*="app.js"]') || {}).src || '';
        var mv = sv.match(/[?&]v=(\d+)/);
        return navigator.serviceWorker.register(
          'firebase-messaging-sw.js?' + q + (mv ? '&v=' + mv[1] : ''));
      })
      .then(function (reg) {
        return firebase.messaging().getToken({ vapidKey: RJ.CFG.VAPID_KEY, serviceWorkerRegistration: reg });
      })
      .then(function (token) {
        if (!token) throw new Error('通知の登録に失敗しました。時間をおいてお試しください。');
        return api('push_reg', { token: store.token(), fcm: token });
      })
      .then(function (res) {
        if (!res || !res.ok) throw new Error(RJ.errMsg(res));
        setPushPref('1');
        return true;
      });
  }
  function pushDisable() {
    setPushPref('0');
    if (!window.firebase || !firebase.messaging) return Promise.resolve();
    return firebase.messaging().getToken({ vapidKey: RJ.CFG.VAPID_KEY })
      .then(function (t) { return api('push_unreg', { token: store.token(), fcm: t }); })
      .catch(function () { });
  }
  /** 一度オンにした人は、起動のたびに黙ってトークンを更新しておく */
  function pushRefresh() {
    if (pushPref() !== '1' || !pushSupported() || Notification.permission !== 'granted') return;
    pushEnable().catch(function () { });
  }

  function showPush() {
    if (!RJ.CFG.PUSH_READY) {
      RJ.modal('通知の設定',
        '<p style="margin-top:0;font-size:14px">新しい講義動画やお知らせが追加されたときに、'
        + 'スマホへお知らせが届く機能を準備しています。</p>'
        + '<div class="notice-box">🔔 <b>ただいま準備中です</b><br>'
        + '使えるようになりましたら、このページでご案内します。</div>'
        + '<p style="font-size:13px">それまでは、アプリを開いたときに'
        + '<b>「お知らせ」ボタンの赤いバッジ</b>で新着が分かります。</p>',
        null, { cancelText: '閉じる' });
      return;
    }

    var on = (pushPref() === '1' && 'Notification' in window && Notification.permission === 'granted');
    var body =
      '<p style="margin-top:0;font-size:14px">新しいお知らせが届いたときに、'
      + 'スマホの通知でお知らせします。</p>'
      + '<div class="notice-box"><b>いまの状態：</b>'
      + (on ? '<span style="color:#1f7a5c">🔔 オン</span>' : '<span style="color:#61768a">🔕 オフ</span>')
      + '<br><span class="hint">通知の機能：' + (canNotify() ? '使えます' : '見つかりません')
      + '／ホーム画面から起動：' + (isStandalone() ? 'はい' : 'いいえ')
      + (('Notification' in window) ? '／許可の状態：' + Notification.permission : '')
      + '</span></div>'
      + (!canNotify() && isIos()
        ? '<div class="notice-box"><b>iPhoneをお使いの方へ</b><br>'
          + 'この開き方では通知を受け取れません。<b>Safari</b>で開いて「共有」→<b>ホーム画面に追加</b>し、'
          + '追加されたアイコンから開いてからお試しください。<br>'
          + '<span class="hint">※iOS 16.4より前のiPhoneは通知に対応していません。</span></div>'
        : '')
      + '<div class="hint" id="pushMsg">'
      + (canNotify() ? '' : 'この端末では通知の機能が見つかりませんでした。')
      + '</div>';

    var m = RJ.modal('通知の設定', body,
      function (close, setMsg) {
        if (on) {
          return pushDisable().then(function () { close(); showPush(); });
        }
        if (!canNotify()) {
          setMsg(isIos()
            ? 'この開き方では通知を使えません。Safariで「ホーム画面に追加」し、そのアイコンから開いてお試しください。'
            : 'お使いのブラウザが通知に対応していないようです。');
          return;
        }
        return pushEnable().then(function () {
          close();
          RJ.modal('通知をオンにしました', '<p style="margin:0">新しいお知らせが届いたときにお知らせします。</p>',
            null, { cancelText: '閉じる' });
        }, function (e) { setMsg(e.message); });
      },
      { saveText: on ? '通知をオフにする' : '通知をオンにする', cancelText: '閉じる' });
    return m;
  }

  // ---------- 使い方ガイド ----------
  var GUIDE = [
    { t: '動画を見てみましょう', label: '視聴の仕方', icon: '▶', b:
      '<p class="guide-lead">見たい講義を選び、ご自分のペースで学べます。</p>'
      + '<ol class="guide-ol"><li><b>受講コースを選びます</b><br>コースが1つの方は、動画の画面から始まります。</li>'
      + '<li><b>「目次」から動画を選びます</b><br>スマホは画面左の「目次」、パソコンは左側の一覧を開きます。</li>'
      + '<li><b>動画の ▶ を押して再生します</b><br>止めたいときは、動画内の一時停止ボタンを押します。</li></ol>' },
    { t: '続きから、好きな場面から', label: '便利な見方', icon: '↻', b:
      '<div class="guide-tip"><b>前回の続き</b><p>「○分から再開」で、前回止めたところから。「はじめから見る」も選べます。</p></div>'
      + '<p>再生位置は<b>同じ端末・同じブラウザ</b>に保存されます。</p>'
      + '<p>動画の下にある<b>目次の時刻</b>を押すと、その場面へ移動できます。</p>'
      + '<p>約9割まで見ると<b>視聴済みの ✓</b>が付きます。「視聴済みにする」ボタンでも切り替えられます。</p>' },
    { t: 'ホーム画面からすぐ開けます', label: 'アプリの開き方', icon: '⌂', b:
      '<p class="guide-lead">スマホのホーム画面に、凛穏塾のアイコンを置きましょう。</p>'
      + '<div class="guide-tab" aria-label="端末を選択"><button class="gt on" data-os="ios" aria-pressed="true" type="button">iPhone</button><button class="gt" data-os="and" aria-pressed="false" type="button">Android</button></div>'
      + '<div id="guideOsIos"><ol class="guide-ol"><li><b>Safari</b>でこのページを開きます。</li><li><b>共有（□に↑）→「ホーム画面に追加」</b>を選びます。</li><li>「Webアプリとして開く」がある場合はオンにして<b>「追加」</b>。追加したアイコンから開きます。</li><li><b>そこで一度だけログインしてください</b><br>これが最後です。次からはそのまま開きます。</li></ol></div>'
      + '<div id="guideOsAnd" class="hidden"><ol class="guide-ol"><li><b>Chrome</b>でこのページを開きます。</li><li><b>右上の︙ →「ホーム画面に追加」</b>を選びます。</li><li>「インストール」または「追加」の案内に沿って進み、アイコンから開きます。</li><li><b>そこで一度だけログインしてください</b><br>これが最後です。次からはそのまま開きます。</li></ol></div>'
      + '<div class="guide-tip"><b>LINEから開く画面とは別々です</b>'
      + '<p>LINEでログインされても、ホーム画面のアイコンには引き継がれません（入れ物が別のためです）。'
      + 'アイコンのほうは一度だけメールアドレスとパスワードでログイン、'
      + 'LINEから開くときはパスワード不要。どちらもお使いの方は、それぞれ一度ずつお願いします。</p></div>'
      + '<p class="guide-caption">表示名やボタンの位置は、端末によって異なります。</p>' },
    { t: '通知を受け取るには', label: '通知設定', icon: '🔔', b:
      '<p class="guide-lead">新しいお知らせに気づけるよう、通知を設定できます。</p>'
      + '<div class="guide-tab" aria-label="端末を選択"><button class="gt on" data-os="ios" aria-pressed="true" type="button">iPhone</button><button class="gt" data-os="and" aria-pressed="false" type="button">Android</button></div>'
      + '<div id="guideOsIos"><p class="guide-tip"><b>先にホーム画面へ追加</b><br>追加した凛穏塾のアイコンから開いてください。iOS 16.4以降に対応しています。</p></div>'
      + '<div id="guideOsAnd" class="hidden"><p class="guide-tip"><b>Chromeで開いて設定</b><br>端末側でChromeの通知がオフになっていないかも確認してください。</p></div>'
      + '<ol class="guide-ol"><li>右上の<b>メニュー（☰／お名前）</b>を開きます。</li><li><b>「通知の設定」→「通知をオンにする」</b>を押します。</li><li>許可を求められたら<b>「許可」</b>を選びます。</li></ol>'
      + '<p class="guide-caption">以前「許可しない」を選んだ場合は、端末やブラウザの通知設定を確認してください。通知を使わなくても、画面上の「お知らせ」から読めます。</p>' },
    { t: '困ったときも、このガイドへ', label: 'いつでも読み直せます', icon: '?', b:
      '<div class="guide-tip"><b>右上のメニュー →「使い方ガイド」</b><p>「今後表示しない」を選んだ後も、ここから読み直せます。</p></div>'
      + '<p><b>動画が見られないとき</b><br>通信状態と、動画の公開日・視聴期限をご確認ください。</p>'
      + '<p><b>ログインできないとき</b><br>運営スタッフへお問い合わせください。</p>'
      + '<p class="guide-caption">「スキップ」は今回だけ閉じます。「今後表示しない」は、この端末・ブラウザでの自動表示を止めます。</p>' }
  ];
  var SHOOTING = RJ.MOCK && /[?&]shot=/.test(location.search);
  var guideTimer = null, guideStartupShown = false, guideClose = null;
  // 旧rj_guideは「閉じた」だけでも保存されていたため、明示的な非表示設定と区別する。
  function guideKey() {
    return 'rj_guide_hide:v2:' + (RJ.MOCK ? 'demo:' : 'live:')
      + String(state.user && state.user.email || '').trim().toLowerCase();
  }
  function guideSeen() { try { return localStorage.getItem(guideKey()) === '1'; } catch (e) { return false; } }
  function markGuideSeen() {
    try { localStorage.setItem(guideKey(), '1'); return true; } catch (e) { return false; }
  }
  function scheduleGuide() {
    if (SHOOTING || guideStartupShown) return;
    guideStartupShown = true;
    if (guideSeen()) { if (!popupNews()) popupMarked(); return; }
    guideTimer = setTimeout(function () {
      guideTimer = null;
      if (!$('scApp').classList.contains('hidden') && !document.querySelector('.modal')) showGuide(0, true);
    }, 1900);
  }
  function showGuide(page, auto) {
    clearTimeout(guideTimer);
    guideStartupShown = true;
    if (guideClose) guideClose(false);
    var i = Math.max(0, Math.min(GUIDE.length - 1, Number(page) || 0));
    var previousFocus = document.activeElement, previousOverflow = document.body.style.overflow;
    var backgrounds = [$('scApp'), $('scLogin')].filter(Boolean).map(function (el) {
      var inert = el.inert; el.inert = true; return { el: el, inert: inert };
    });
    var host = document.createElement('div'); host.className = 'guide-host';
    host.innerHTML = '<div class="modal-bg"><section class="modal guide-book" role="dialog" aria-modal="true" aria-labelledby="guideTitle">'
      + '<header class="guide-top"><span>凛穏塾の使い方</span><span id="guideCount"></span></header>'
      + '<div class="guide-scroll"><div class="guide-emblem" aria-hidden="true"></div><p class="guide-section"></p>'
      + '<h2 id="guideTitle" tabindex="-1"></h2><div class="guide-body"></div></div>'
      + '<footer class="guide-footer"><div class="guide-dots" aria-hidden="true"></div>'
      + '<div class="guide-nav"><button class="btn ghost" data-guide-back type="button">戻る</button><button class="btn" data-guide-next type="button">次へ</button></div>'
      + '<div class="guide-dismiss"><button type="button" data-guide-skip>スキップ</button><button type="button" data-guide-hide>今後表示しない</button></div>'
      + '<p class="guide-error" role="status" aria-live="polite"></p></footer></section></div>';
    document.body.appendChild(host); document.body.style.overflow = 'hidden';
    function q(selector) { return host.querySelector(selector); }
    function close(notify) {
      if (!host.parentNode) return;
      host.parentNode.removeChild(host); document.body.style.overflow = previousOverflow;
      backgrounds.forEach(function (b) { b.el.inert = b.inert; });
      guideClose = null;
      var focusTarget = previousFocus && previousFocus.isConnected && previousFocus.getClientRects().length ? previousFocus : acctBtn;
      if (focusTarget) focusTarget.focus({ preventScroll: true });
      if (auto && notify !== false && !$('scApp').classList.contains('hidden')) popupNews();
    }
    guideClose = close;
    function paint() {
      var g = GUIDE[i];
      q('#guideCount').textContent = (i + 1) + ' / ' + GUIDE.length;
      q('.guide-section').textContent = g.label;
      q('.guide-emblem').textContent = g.icon;
      if (i === 3) q('.guide-emblem').innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 7 3 7 3 8H3c0-1 3-1 3-8Z"/><path d="M9 20a3 3 0 0 0 6 0"/></svg>';
      q('#guideTitle').textContent = g.t;
      q('.guide-body').innerHTML = g.b;
      if (i === 3 && !RJ.CFG.PUSH_READY) {
        q('.guide-body').innerHTML = '<p class="guide-tip"><b>通知機能はただいま準備中です。</b><br>利用できるようになりましたら、右上のメニュー「通知の設定」でご案内します。</p><p>現在は、画面上の「お知らせ」から新着をご確認ください。</p>';
      }
      q('[data-guide-back]').disabled = i === 0;
      q('[data-guide-next]').textContent = i === GUIDE.length - 1 ? '動画ページへ' : '次へ';
      q('.guide-dots').innerHTML = GUIDE.map(function (_, k) { return '<span class="' + (k === i ? 'on' : '') + '"></span>'; }).join('');
      q('.guide-scroll').scrollTop = 0;
      q('.guide-error').textContent = '';
      q('#guideTitle').focus({ preventScroll: true });
      var tabs = host.querySelectorAll('.gt');
      function selectOs(os) {
        Array.prototype.forEach.call(tabs, function (b) {
          var selected = b.dataset.os === os;
          b.classList.toggle('on', selected); b.setAttribute('aria-pressed', String(selected));
        });
        q('#guideOsIos').classList.toggle('hidden', os !== 'ios');
        q('#guideOsAnd').classList.toggle('hidden', os !== 'and');
      }
      Array.prototype.forEach.call(tabs, function (b) { b.onclick = function () { selectOs(b.dataset.os); }; });
      if (tabs.length) selectOs(/Android/i.test(navigator.userAgent) ? 'and' : 'ios');
    }
    q('[data-guide-back]').onclick = function () { if (i > 0) { i--; paint(); } };
    q('[data-guide-next]').onclick = function () { if (i < GUIDE.length - 1) { i++; paint(); } else close(); };
    q('[data-guide-skip]').onclick = function () { close(); };
    q('[data-guide-hide]').onclick = function () {
      if (markGuideSeen()) close();
      else q('.guide-error').textContent = 'このブラウザでは設定を保存できませんでした。「スキップ」で閉じられます。';
    };
    host.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') { ev.preventDefault(); close(); return; }
      if (ev.key !== 'Tab') return;
      var buttons = Array.prototype.filter.call(host.querySelectorAll('button:not([disabled])'), function (b) { return b.getClientRects().length; });
      var first = buttons[0], last = buttons[buttons.length - 1];
      if (ev.shiftKey && (document.activeElement === first || document.activeElement === q('#guideTitle'))) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    });
    paint();
  }
  function editName() {
    RJ.modal('お名前を変更',
      '<div class="field"><label>アプリ内で表示されるお名前</label>'
      + '<input id="pfName" type="text" value="' + esc(state.user.name) + '" maxlength="30"></div>',
      function (close, setMsg) {
        var name = $('pfName').value.trim();
        if (!name) { setMsg('お名前を入力してください。'); return; }
        return api('profile_save', { token: store.token(), name: name }).then(function (res) {
          if (!res || !res.ok) { setMsg(RJ.errMsg(res)); return; }
          state.user = res.user;
          store.save(store.token(), res.user);
          $('who').textContent = state.user.name + ' さん';
          close();
        });
      });
  }

  /**
   * 講義の追加購入（2026-11-23・常時販売）
   *
   * 凛穏オンライン講義をお求めの方に、まだお持ちでない講義（または期間が終わった講義）をご案内する。
   * ・出すのは、視聴権（ご購入）でコースをお持ちの方だけ。受講生・サロン生・運営には出さない
   * ・商品は設定（RJ.CFG.BUY.PRODUCTS）に持つ。その方がお持ちのコースと見比べて、要るものだけ並べる
   * ・決済ページは「?uid=（プロラインのユーザーID）」で、どなたのご購入かを見分ける。
   *   uidが分かっている方はそのまま決済へ、分からない方はLINEを経由する（LINEから ?open=buy 付きで戻ってくる）
   * ・BUY.VIA_LINE を true にすると、全員がLINEを経由する
   */
  var buyAsked = false, dataFresh = false;   // 控え（古いかもしれない内容）では購入画面を出さない
  function buyOffers() {
    var cfg = RJ.CFG.BUY;
    if (!cfg || !cfg.PRODUCTS || !state.user || (state.user.admin && !testing())) return [];
    var cs = state.courses || [];
    if (!cs.some(function (c) { return !!c.right; })) return [];      // ご購入の方だけ
    return cfg.PRODUCTS.filter(function (p) {
      return !state.user.admin || inTest(p.tag);                     // 決済テスト中の運営には、対象のコースの商品だけ
    }).map(function (p) {
      var c = cs.filter(function (x) { return x.name === p.course; })[0];
      if (!c) return { p: p, renew: false };                          // まだお持ちでない
      if (c.right && !c.right.active) return { p: p, renew: true };   // 期間が終わった
      return null;                                                    // 視聴できる（ご購入中、または受講生としてお持ち）
    }).filter(Boolean);
  }
  /**
   * ご視聴期間の延長（2026-11-29）
   *
   * いまご覧いただいている講義を、期限の前に延長できるようにする。
   * ・期限は、いまの期限の続きから延びる（GASの purchaseCore_ が計算する。お試し中に1年をお求めのときも同じ）
   * ・入口は、メニュー・コース一覧の期限の行・期限が近い方への帯（#rightBar）
   * ・帯は、残り RIGHT_SOON 日を切った方と、お試しでご覧の方に出す。LINEのステップは使わない
   */
  var RIGHT_SOON = 30;
  function extendOffers() {
    var cfg = RJ.CFG.BUY;
    if (!cfg || !cfg.PRODUCTS || !state.user || (state.user.admin && !testing())) return [];
    var cs = state.courses || [];
    return cfg.PRODUCTS.filter(function (p) {
      return !state.user.admin || inTest(p.tag);
    }).map(function (p) {
      var c = cs.filter(function (x) { return x.name === p.course; })[0];
      var r = c && c.right;
      if (!r || !r.active || r.daysLeft == null) return null;         // 無期限・受講生としてお持ちの方には出さない
      return { p: p, extend: true, right: r };
    }).filter(Boolean);
  }
  function allOffers() { return buyOffers().concat(extendOffers()); }
  function shortName(p) { return String(p.name || p.course).split(/[\s　]+/)[0]; }
  function leftText(r) { return r.daysLeft <= 1 ? '本日まで' : 'あと' + r.daysLeft + '日'; }
  /** メニューの「購入」と、期限が近い方への帯を、いまの内容に合わせる */
  function paintBuyEntries() {
    var buy = buyOffers().length, ext = extendOffers().length;
    $('mBuy').classList.toggle('hidden', !buy && !ext);
    $('mBuy').textContent = buy && ext ? '🛒 講義の購入・延長' : (ext ? '🛒 ご視聴期間を延長' : '🛒 講義を追加で購入');
    paintRightBar();
  }
  function rightBarKey() {
    var d = new Date(), u = state.user || {};
    return 'rj_rightbar_closed:' + (RJ.MOCK ? 'demo:' : 'live:') + String(u.uid || u.email || '').trim().toLowerCase()
      + ':' + d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  function paintRightBar() {
    var bar = $('rightBar');
    if (!bar) return;
    var list = (dataFresh && !SHOOTING) ? extendOffers().filter(function (o) {
      return o.right.trial || o.right.daysLeft <= RIGHT_SOON;
    }) : [];
    var closed = false;
    try { closed = localStorage.getItem(rightBarKey()) === '1'; } catch (e) {}
    if (!list.length || closed) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
    list.sort(function (a, b) { return a.right.daysLeft - b.right.daysLeft; });
    var o = list[0], r = o.right;
    bar.className = 'right-bar' + (r.daysLeft <= 7 ? ' soon' : '');
    bar.innerHTML = '<span class="right-bar__txt">'
      + (r.trial
        ? esc(shortName(o.p)) + ' のお試し期間は <b>' + leftText(r) + '</b>です'
        : esc(shortName(o.p)) + ' のご視聴期限は <b>' + leftText(r) + '</b>です')
      + '<small>' + esc(RJ.jpDate(r.endAt)) + 'まで' + (list.length > 1 ? '・ほか' + (list.length - 1) + '講義' : '') + '</small></span>'
      + '<button class="right-bar__go" type="button">' + (r.trial ? '1年プランを見る' : '延長する') + '</button>'
      + '<button class="right-bar__x" type="button" aria-label="今日は閉じる">×</button>';
    bar.querySelector('.right-bar__go').addEventListener('click', function () { showBuy(false, true); });
    bar.querySelector('.right-bar__x').addEventListener('click', function () {
      try { localStorage.setItem(rightBarKey(), '1'); } catch (e) {}
      bar.classList.add('hidden'); bar.innerHTML = '';
    });
  }
  function yen(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '円'; }
  function buyCardsHtml() {
    var offers = buyOffers();
    if (!offers.length) return '';
    return offers.map(function (o) {
      return '<button class="pick pick-buy" data-buy="' + esc(o.p.code) + '" type="button">'
        + '<span class="pick-buy__tag">' + (o.renew ? 'ご視聴期間が終了しました' : 'まだお持ちでない講義') + '</span>'
        + '<span class="pick-name">' + esc(o.p.course) + '</span>'
        + (o.p.desc ? '<span class="pick-desc">' + esc(o.p.desc) + '</span>' : '')
        + '<span class="pick-buy__go">' + (o.renew ? 'もう一度購入する' : '追加で購入する') + '　&rsaquo;</span>'
        + '</button>';
    }).join('');
  }
  /** LINEから「?open=buy」付きで開かれたとき、入ってすぐ購入画面を出す（一度だけ） */
  /** 決済テスト中の運営にだけ、画面の上に帯を出す（お客様の画面と取り違えないように） */
  function paintPayTestBar() {
    var bar = $('payTestBar');
    if (!testing()) { if (bar) bar.parentNode.removeChild(bar); return; }
    var names = (state.payTest || []).map(function (t) {
      var p = (RJ.CFG.BUY && RJ.CFG.BUY.PRODUCTS || []).filter(function (x) { return String(x.tag).toLowerCase() === String(t).toLowerCase(); })[0];
      return p ? p.course : t;
    });
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'payTestBar'; bar.className = 'paytest-bar';
      document.body.insertBefore(bar, document.body.firstChild);
    }
    bar.innerHTML = '🧪 <b>決済テスト中</b>：' + names.map(esc).join('・') + ' は未購入の扱いです'
      + '<a href="admin.html' + (RJ.MOCK ? '?mock=1' : '') + '">運営ページで切り替え</a>';
  }
  function buyPending() { return !buyAsked && !SHOOTING && /[?&]open=buy(&|$)/.test(location.search); }
  function scheduleBuy() {
    if (!dataFresh || !buyPending()) return false;
    buyAsked = true;
    showBuy(true);
    return true;
  }
  function showBuy(fromLine, extFirst) {
    var cfg = RJ.CFG.BUY || {};
    var offers = extFirst ? extendOffers().concat(buyOffers()) : allOffers();   // 帯から開いたときは、延長を先に
    var nExt = offers.filter(function (o) { return o.extend; }).length;
    if (!offers.length) {
      RJ.modal('講義のご購入', '<p style="margin-top:0">ただいま、追加でお求めいただける講義はありません。</p>',
        null, { cancelText: '閉じる' });
      return;
    }
    var payUid = String((state.user && state.user.uid) || uid || '').trim();
    var test = testing();
    // LINEから戻ってきたときは、かならずそのまま決済へ（もう一度LINEへ回さない）
    var direct = !!payUid && (fromLine || !cfg.VIA_LINE);
    var html = '<p style="margin-top:0;font-size:14px">'
      + (nExt === offers.length ? 'ご視聴期間を、期限の前に延長いただけます。'
        : nExt ? '講義の追加と、ご視聴期間の延長ができます。'
        : 'お持ちでない講義を、追加でお求めいただけます。') + '</p>'
      + offers.map(function (o) {
        var p = o.p;
        return '<div class="buy-item">'
          + '<div class="buy-item__name">' + esc(p.name) + '</div>'
          + (p.desc ? '<div class="buy-item__desc">' + esc(p.desc) + '</div>' : '')
          + '<div class="buy-item__meta"><b>' + yen(p.price) + '</b><small>（税込・一回払い）</small>'
          + '<span>ご視聴期間 ' + esc(p.term || '') + '</span></div>'
          + (o.extend
            ? '<div class="buy-item__ext">' + (o.right.trial ? 'お試しの終了日' : 'いまのご視聴期限')
              + '（' + esc(RJ.jpDate(o.right.endAt)) + '）の続きから、' + esc(p.term || '') + '延びます。</div>'
            : '')
          + (test
            ? '<button class="btn buy-item__go" data-testbuy="' + esc(p.code) + '" type="button">テスト購入（決済なし）</button>'
            : direct
            ? '<a class="btn buy-item__go" target="_blank" rel="noopener" href="' + esc(cfg.PD_BASE + p.pd + '?uid=' + encodeURIComponent(payUid)) + '">'
              + (o.extend ? (o.right.trial ? '1年プランを購入する' : '延長の手続きへ') : o.renew ? 'もう一度購入する' : '購入手続きへ') + '</a>'
            : '')
          + '</div>';
      }).join('')
      + (test ? '<p class="buy-test">🧪 決済テスト中です。決済はせず、購入した扱いで次へ進みます（LINEの購入メッセージは届きません）。</p>'
        : direct ? ''
        : (cfg.LINE_URL
          ? '<a class="btn buy-line" target="_blank" rel="noopener" href="' + esc(cfg.LINE_URL) + '">LINEで購入手続きへ</a>'
            + '<p class="hint">凛穏塾のLINEが開き、ご購入ページのご案内が届きます。</p>'
          : '<p class="hint">ご購入は、凛穏塾の公式LINEからお手続きいただけます。</p>'))
      + '<p class="buy-note">ご視聴いただけるのは、ご購入者ご本人のみです。内容の転用・転売・共有はご遠慮ください。</p>'
      + '<p class="hint">ご購入が済みましたら、右上のメニュー「最新の状態に更新」を押すと、'
      + (nExt === offers.length ? 'ご視聴期限が新しくなります。' : nExt ? 'コースの追加・ご視聴期限に反映されます。' : 'コースが追加されます。') + '</p>';
    var m = RJ.modal(nExt === offers.length ? 'ご視聴期間の延長' : '講義のご購入', html, null, { cancelText: '閉じる' });
    Array.prototype.forEach.call(m.host.querySelectorAll('[data-testbuy]'), function (b) {
      b.addEventListener('click', function () { testBuy(b, m); });
    });
  }
  /**
   * テスト購入：本番の決済と同じ受け口（GASの purchaseCore_）で視聴権を出し、
   * 決済後のLINEメッセージのボタンと同じご案内ページ（start-online.html）へ進む。
   */
  function testBuy(btn, m) {
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> テスト購入中…';
    api('pay_test_buy', { token: store.token(), product: btn.dataset.testbuy }).then(function (res) {
      if (!res || !res.ok) { m.setMsg(RJ.errMsg(res)); btn.disabled = false; btn.textContent = 'テスト購入（決済なし）'; return; }
      try { localStorage.removeItem(dataCacheKey()); } catch (e) {}
      var u = String((state.user && state.user.uid) || uid || '').trim();
      location.href = 'start-online.html' + (u ? '?uid=' + encodeURIComponent(u) : '');
    }).catch(function (e) { m.setMsg(e.message); btn.disabled = false; btn.textContent = 'テスト購入（決済なし）'; });
  }

  /**
   * オープニング（2026-11-23・常時販売）
   *
   * 凛穏オンライン講義をお求めの方に、いちばん最初に一度だけご覧いただく動画（受講方法と注意事項）。
   * ・出すのは、視聴権（ご購入）でコースをお持ちの方だけ。受講生・サロン生・運営には出さない
   * ・「一度だけ」は、この端末の控えと、サーバーの印（user.opSeen）の両方で見る
   * ・閉じたあとに、使い方ガイド → メールアドレスとパスワードのご登録 の順で続く
   * ・あとから見返すときは、右上のメニュー「オープニングを見る」
   */
  var openingOpen = false, openingClose = null;
  /** 決済テスト中の運営か（運営ページの「決済テスト」で対象のコースを選んだ人だけ） */
  function testing() { return !!(state.user && state.user.admin && (state.payTest || []).length); }
  function inTest(tag) {
    var t = String(tag || '').toLowerCase();
    return (state.payTest || []).some(function (x) { return String(x).toLowerCase() === t; });
  }
  function isBuyer() {
    if (!RJ.CFG.OPENING_VIMEO || !state.user || (state.user.admin && !testing())) return false;
    return (state.courses || []).some(function (c) { return c.right && c.right.active; });
  }
  function openingKey() {
    var u = state.user || {};
    return 'rj_opening_seen:v1:' + (RJ.MOCK ? 'demo:' : 'live:') + String(u.uid || u.email || '').trim().toLowerCase();
  }
  function openingSeen() {
    if (state.user && state.user.opSeen === true) return true;
    try { return localStorage.getItem(openingKey()) === '1'; } catch (e) { return false; }
  }
  function markOpeningSeen() {
    try { localStorage.setItem(openingKey(), '1'); } catch (e) {}
    if (state.user) state.user.opSeen = true;
    // サーバーにも残す（別の端末・ブラウザで開いたときに、もう一度出さないため）。失敗しても何もしない
    try { api('opening_seen', { token: store.token() }, { quiet: true }).catch(function () {}); } catch (e) {}
  }
  function scheduleOpening() {
    if (SHOOTING || openingOpen || !isBuyer() || openingSeen()) return false;
    showOpening(true);
    return true;
  }
  function showOpening(first) {
    if (openingOpen || !RJ.CFG.OPENING_VIMEO) return;
    openingOpen = true;
    if (guideTimer) { clearTimeout(guideTimer); guideTimer = null; if (first) guideStartupShown = false; }   // 使い方ガイドは、閉じたあとに出し直す
    var previousOverflow = document.body.style.overflow;
    var app = $('scApp'), wasInert = app.inert;
    var host = document.createElement('div');
    host.className = 'op-host';
    host.setAttribute('role', 'dialog'); host.setAttribute('aria-modal', 'true'); host.setAttribute('aria-labelledby', 'opTitle');
    host.innerHTML = '<div class="op-shell">'
      + '<div class="op-kicker">WELCOME TO RINONJUKU</div>'
      + '<h2 class="op-title" id="opTitle" tabindex="-1"><span>運を自分で創る</span>凛穏塾へようこそ</h2>'
      + '<p class="op-lead">' + (first
          ? '受講を始める前に、まずはこちらのオープニング動画をご覧ください。<br>受講方法と大切な注意事項をお伝えしています。'
          : '受講方法と大切な注意事項をお伝えしています。') + '</p>'
      + '<div class="op-video"><div class="op-video__in"><iframe id="opFrame" title="凛穏塾 オープニング" '
      + 'allow="autoplay; fullscreen; picture-in-picture" allowfullscreen '
      + 'src="https://player.vimeo.com/video/' + encodeURIComponent(RJ.CFG.OPENING_VIMEO)
      + '?title=0&amp;byline=0&amp;portrait=0&amp;badge=0&amp;playsinline=1"></iframe></div></div>'
      + '<div class="op-actions">'
      + (first
          ? '<button class="op-btn op-next" id="opNext" type="button" hidden>講義へ進む<small>ご視聴ありがとうございました</small></button>'
            + '<button class="op-btn op-skip" id="opSkip" type="button">スキップして講義へ</button>'
          : '<button class="op-btn op-skip" id="opSkip" type="button">閉じる</button>')
      + '</div>'
      + '<p class="op-hint">' + (first
          ? 'この動画は、右上のお名前のメニュー「オープニングを見る」から、いつでもご覧いただけます。'
          : '') + '</p>'
      + '</div>';
    document.body.appendChild(host);
    document.body.style.overflow = 'hidden';
    app.inert = true;
    requestAnimationFrame(function () { host.classList.add('is-show'); });

    var player = null;
    try {
      if (window.Vimeo && window.Vimeo.Player) {
        player = new Vimeo.Player(host.querySelector('#opFrame'));
        player.on('ended', function () {
          if (!first) return;
          markOpeningSeen();
          var n = host.querySelector('#opNext'), k = host.querySelector('#opSkip');
          if (n) { n.hidden = false; n.focus({ preventScroll: true }); }
          if (k) k.hidden = true;
        });
      }
    } catch (e) { player = null; }

    function close(silent) {
      if (!openingOpen) return;
      openingOpen = false; openingClose = null;
      if (first && silent !== true) markOpeningSeen();
      if (player) { try { player.pause().catch(function () {}); } catch (e) {} }
      host.classList.remove('is-show'); host.classList.add('is-hide');
      document.body.style.overflow = previousOverflow;
      app.inert = wasInert;
      setTimeout(function () { if (host.parentNode) host.parentNode.removeChild(host); }, 600);
      // 起動時の続き（使い方ガイド → ご登録のご案内）
      if (first && silent !== true && !$('scApp').classList.contains('hidden')) {
        if (!scheduleBuy()) { scheduleGuide(); scheduleAccountSetup(); }
      }
    }
    openingClose = close;
    var nx = host.querySelector('#opNext'), sk = host.querySelector('#opSkip');
    if (nx) nx.onclick = function () { close(); };
    if (sk) sk.onclick = function () { close(); };
    host.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && !first) { ev.preventDefault(); close(); } });
    host.querySelector('#opTitle').focus({ preventScroll: true });
  }

  /**
   * メールアドレスとパスワードのご登録（2026-11-20・常時販売）
   *
   * LINEからお入りになった方は、パスワードを決めなくてもすぐご覧いただけます。
   * ただ、それだけだとパソコンや別の端末からは入れないので、起動のたびに一度だけお声がけします。
   * 「あとで」で閉じられます。ご登録が済んだら二度と出ません。
   */
  var setupAsked = false;
  function needSetup() {
    var u = state.user || {};
    return u.noMail === true || u.hasPass === false;   // 古い控えには印が無いので、はっきり分かるときだけ
  }
  function scheduleAccountSetup() {
    if (openingOpen) return;            // オープニングのあいだは出さない（閉じたときに呼び直す）
    if (SHOOTING || setupAsked || !needSetup()) return;
    setupAsked = true;
    (function wait(n) {
      setTimeout(function () {
        if ($('scApp').classList.contains('hidden') || !needSetup()) return;
        // 使い方ガイドやお知らせが出ているあいだは待つ（重ねて出さない）
        if (guideTimer || guideClose || document.querySelector('.modal')) { if (n < 80) wait(n + 1); return; }
        showAccountSetup(true);
      }, n ? 1500 : 2600);
    })(0);
  }
  function showAccountSetup(auto) {
    var u = state.user || {};
    var needMail = (u.noMail === true), needPass = (u.hasPass === false);
    if (!needMail && !needPass) return;
    RJ.modal(needMail ? 'メールアドレスとパスワードのご登録' : 'パスワードのご登録',
      '<p style="margin-top:0;font-size:14px">ご登録いただくと、<b>ホーム画面のアイコンから</b>すぐ開けるようになります。'
      + 'LINEをたどらなくても、パソコンや別のスマートフォンからもご覧いただけます。</p>'
      + (needMail
        ? '<div class="field"><label>メールアドレス</label>'
          + '<input id="asMail" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com"></div>'
        : '<p class="hint" style="margin-top:0">ご登録のメールアドレス：' + esc(u.email) + '</p>')
      + (needPass
        ? '<div class="field"><label>パスワード（4文字以上）</label>'
          + '<input id="asPass" type="password" autocomplete="new-password"></div>'
          + '<div class="field"><label>もう一度入力してください</label>'
          + '<input id="asPass2" type="password" autocomplete="new-password"></div>'
          + '<div class="hint">覚えやすいもので大丈夫です。</div>'
        : ''),
      function (close, setMsg) {
        var mail = needMail ? $('asMail').value.trim() : '';
        var p1 = needPass ? $('asPass').value.trim() : '', p2 = needPass ? $('asPass2').value.trim() : '';
        if (needMail && !mail) { setMsg('メールアドレスを入力してください。'); return; }
        if (needPass && p1.length < 4) { setMsg('パスワードは4文字以上にしてください。'); return; }
        if (needPass && p1 !== p2) { setMsg('パスワードが一致していません。'); return; }
        return api('account_setup', { token: store.token(), email: mail, password: p1 }).then(function (res) {
          if (!res || !res.ok) { setMsg(RJ.errMsg(res)); return; }
          store.save(res.token, res.user);
          state.user = res.user;
          close();
          // ご登録の直後が、ホーム画面に置いていただく一番よい機会（すでにアイコンから開いている方には出さない）
          var inLine = /\bLine\//i.test(navigator.userAgent);
          var thanks = '<p>次からは、<b>' + esc(res.user.email) + '</b> とパスワードでもお入りいただけます。</p>';
          if (isStandalone()) {
            RJ.modal('ご登録ありがとうございます',
              thanks + '<p class="hint">凛穏塾のLINEからは、これまでどおり開くだけでご覧いただけます。</p>',
              null, { cancelText: '閉じる' });
          } else {
            RJ.modal('ご登録ありがとうございます',
              thanks + '<p>つづけて、<b>ホーム画面に凛穏塾のアイコン</b>を置いておきませんか。'
              + '次からはLINEをたどらず、アイコンひとつで開けます。</p>'
              + (inLine
                ? '<p class="hint">いまはLINEの中で開いています。LINEの画面からは追加できないため、'
                  + 'メニューから「ブラウザで開く」を選んでから、手順にお進みください。</p>'
                : '')
              + '<p class="hint">アイコンから開いた最初の一度だけ、いまのメールアドレスとパスワードでログインします。</p>',
              function (closeThanks) { closeThanks(); showGuide(2, false); },
              { saveText: '置き方を見る', cancelText: 'あとで' });
          }
          start();                    // 控えの見出し（メールアドレス）が変わるので、読み直す
        });
      }, { saveText: '登録する', cancelText: auto ? 'あとで' : 'キャンセル' });
  }

  function editPassword() {
    // まだパスワードをお決めでない方（LINEからお入りの方）は、ご登録の画面へ
    if (needSetup()) { showAccountSetup(false); return; }
    RJ.modal('パスワードを変更',
      '<div class="field"><label>今のパスワード</label><input id="pfCur" type="password" autocomplete="current-password"></div>'
      + '<div class="field"><label>新しいパスワード（4文字以上）</label><input id="pfNew" type="password" autocomplete="new-password"></div>'
      + '<div class="field"><label>新しいパスワード（確認）</label><input id="pfNew2" type="password" autocomplete="new-password"></div>'
      + '<div class="hint">お忘れになった場合は、凛穏塾のLINEからこのページを開いて、'
      + 'ログイン画面の「パスワードを決め直す」からご自身で設定していただけます。</div>',
      function (close, setMsg) {
        var cur = $('pfCur').value.trim(), np = $('pfNew').value.trim(), np2 = $('pfNew2').value.trim();
        if (!cur || !np) { setMsg('すべて入力してください。'); return; }
        if (np.length < 4) { setMsg('新しいパスワードは4文字以上にしてください。'); return; }
        if (np !== np2) { setMsg('新しいパスワードが一致していません。'); return; }
        return api('profile_save', { token: store.token(), current: cur, password: np }).then(function (res) {
          if (!res || !res.ok) { setMsg(RJ.errMsg(res)); return; }
          close();
          RJ.modal('パスワードを変更しました', '<p>次回のログインから新しいパスワードをお使いください。</p>', null, { cancelText: '閉じる' });
        });
      });
  }

  // ---------- 起動 ----------
  /**
   * 前回の一覧を端末に控えておき、次からは「まず控えを出す → 裏で最新に差し替える」。
   * 待ち時間のほとんどはGASの起動と通信なので、これだけで体感がかなり変わる。
   */
  var DATA_KEY = 'rj_data';
  function dataCacheKey() { return DATA_KEY + ':' + (store.user() ? store.user().email : ''); }
  function saveDataCache(res) {
    try {
      localStorage.setItem(dataCacheKey(), JSON.stringify({
        at: Date.now(), user: res.user, courses: res.courses, news: res.news, myReplies: res.myReplies, payTest: res.payTest
      }));
    } catch (e) {}                      // 容量オーバーなどは黙って諦める（次回は普通に読む）
  }
  function loadDataCache() {
    try {
      var raw = localStorage.getItem(dataCacheKey());
      if (!raw) return null;
      var d = JSON.parse(raw);
      if (!d || !d.courses) return null;
      if (Date.now() - (d.at || 0) > 7 * 86400000) return null;   // 1週間より古ければ使わない
      return d;
    } catch (e) { return null; }
  }
  /**
   * メニューの「LINE連携」（2026-11-16）
   *
   * ★なにをするもの？
   *   LINEから開くだけでお入りいただけるようにするための、結びつけです。
   *   手順をお読みいただいたうえで、プロラインのステップを着火します。
   *   届いたURLを開いていただくと、そこで一度だけログインが必要になり、
   *   そのときにLINEのUIDが名簿（H列）に記録されます。
   *
   * ★「もう入っているのに、なぜもう一度？」への答えを本文に入れてあります。
   *   LINEのトークから開くと別のブラウザになるため、そちらでは初めましてになります。
   */
  function showLineLink() {
    var url = RJ.CFG.LINE_LINK_URL;
    RJ.modal('LINE連携（かんたんログイン）',
      '<p style="margin-top:0">連携すると、<b>凛穏塾のLINEから開くだけ</b>でお入りいただけるようになります。'
      + 'パスワードを入れる必要がなくなります。</p>'
      + '<ol class="guide-ol">'
      + '<li><b>下のボタンを押します</b><br>LINEが開き、ログイン用のURLがトークに届きます。</li>'
      + '<li><b>届いたURLを開きます</b></li>'
      + '<li><b>ログイン画面が出たら、一度だけ入力します</b><br>'
      + 'メールアドレスとパスワードです。<b>必要なのはこの一度だけ</b>です。<br>'
      + 'そのままお入りになれた場合は、それで完了です。</li>'
      + '</ol>'
      + '<div class="guide-tip"><b>次からは</b><p>LINEからこのページを開くだけでお入りいただけます。</p></div>'
      + '<p class="guide-caption">スマートフォンでLINEをお使いの方向けです。'
      + 'パソコンからは、これまでどおりメールアドレスとパスワードでお入りください。</p>',
      function (close) {
        window.open(url, '_blank', 'noopener');
        close();
      },
      { saveText: 'LINEを開いて連携する', cancelText: 'あとで' });
  }

  /**
   * LINEから来てくださった方に、連携のお願いをお出しする（2026-11-16）
   * 出るのは「LINEのUIDがまだ名簿に無い方」だけ。一度ログインしていただければ
   * UIDが記録されるので、次からは出ません。
   */
  function lineLinkNotice() {
    RJ.modal('LINEとの連携を行います',
      '<p style="margin-top:0">このあと一度だけ、<b>メールアドレスとパスワード</b>をご入力ください。</p>'
      + '<p>LINEとこのページを結びつけるための操作で、<b>必要なのは今回だけ</b>です。</p>'
      + '<p>次からは、LINEからこのページを開くだけでお入りいただけます。'
      + 'パスワードは必要ありません。</p>'
      + '<p class="hint">パスワードが思い出せない方は、凛穏塾のLINEにそのままご返信ください。</p>',
      null, { cancelText: 'わかりました' });
  }

  /**
   * ご購入直後の待ち受け（2026-11-30）
   *
   * 決済完了の画面のボタンから「?uid=…&paid=SET」のように開かれたときの動き。
   * 視聴権は、決済のあとプロラインのステップ移動から作られるので、完了直後に開くと
   * 「まだ名簿にいない」「まだ講義が開いていない」数秒に当たることがある。
   * そのあいだはログイン画面や鍵つきの一覧を見せず、「確認しています」とお伝えして待つ。
   * ・paid の値は SET / L1 / L2 / TRIAL（どの講義が開けば済みかの目印）。それ以外は「どれか1つ開けば済み」
   * ・PAID_EVERY ミリ秒おきに PAID_MAX 回まで確かめ、だめならLINEのメッセージへご案内する
   */
  var PAID_TAGS = { set: ['L1', 'L2'], l1: ['L1'], l2: ['L2'], trial: ['L1'] };
  var PAID_EVERY = 3000, PAID_MAX = 20;
  var paidKey = ((location.search.match(/[?&]paid=([A-Za-z0-9_-]+)/) || [])[1] || '').toLowerCase();
  var paidHost = null;
  function paidShow() {
    if (paidHost) return;
    paidHost = document.createElement('div');
    paidHost.className = 'paid-wait';
    paidHost.setAttribute('role', 'status');
    paidHost.innerHTML = '<div class="paid-wait__box"><div class="spinner"></div>'
      + '<p class="paid-wait__t">ご購入を確認しています</p>'
      + '<p class="paid-wait__d">まもなく講義がひらきます。<br>このまま少しだけお待ちください。</p></div>';
    document.body.appendChild(paidHost);
  }
  /** 待ち受けを終える。開き直したときにもう一度待たないよう、アドレスの目印も外す */
  function paidClear() {
    paidKey = '';
    if (paidHost) { paidHost.parentNode.removeChild(paidHost); paidHost = null; }
    try {
      var q = location.search.replace(/([?&])paid=[^&]*(&|$)/, function (m, a, b) { return b ? a : ''; });
      history.replaceState(null, '', location.pathname + q + location.hash);
    } catch (e) {}
  }
  function paidReflected() {
    var u = state.user;
    if (!u || (u.admin && !testing())) return true;          // 運営は全部見えるので待たない
    var cs = state.courses || [];
    var tags = PAID_TAGS[paidKey];
    if (!tags) return cs.some(function (c) { return c.right && c.right.active; });
    return tags.every(function (t) {
      var p = ((RJ.CFG.BUY && RJ.CFG.BUY.PRODUCTS) || []).filter(function (x) { return x.tag === t; })[0];
      var c = p && cs.filter(function (x) { return x.name === p.course; })[0];
      return !!c && (!c.right || c.right.active);
    });
  }
  function paidGiveUp() {
    paidClear();
    RJ.modal('ご購入の確認に時間がかかっています',
      '<p style="margin-top:0">お支払いは完了しています。ご安心ください。</p>'
      + '<p>お手数ですが、<b>LINEに届くメッセージの「講義を見る」ボタン</b>から、もう一度おひらきください。</p>'
      + '<p class="hint">それでもひらけないときは、凛穏塾のLINEにそのままご返信ください。</p>',
      null, { cancelText: 'わかりました' });
  }
  /** まだ名簿にいない方：名簿に載る（＝LINEだけで入れるようになる）まで確かめ直す */
  function paidLogin(n) {
    paidShow();
    setTimeout(function () {
      api('uid_login', { uid: uid }, { quiet: true })
        .then(function (res) {
          if (res && res.ok) { store.save(res.token, res.user); start(); return; }
          if (n + 1 >= PAID_MAX || !(res && res.error === 'uid_not_found')) { start(); paidGiveUp(); return; }
          paidLogin(n + 1);
        })
        .catch(function () { if (n + 1 >= PAID_MAX) { start(); paidGiveUp(); } else paidLogin(n + 1); });
    }, PAID_EVERY);
  }
  /** 入れたけれど講義がまだ開いていない方：視聴権が届くまで確かめ直す */
  function paidPoll(n) {
    paidShow();
    setTimeout(function () {
      api('data', { token: store.token(), uid: uid }, { quiet: true })
        .then(function (res) {
          if (res && res.ok) {
            applyData(res);
            if (paidReflected()) {
              saveDataCache(res);
              paidClear();
              renderApp();
              if (guideClose) guideClose(false);     // 待っているあいだに出た使い方ガイドは閉じ、オープニングから始める
              if (!document.querySelector('.modal')) scheduleOpening();
              return;
            }
          }
          if (n + 1 >= PAID_MAX) { paidGiveUp(); return; }
          paidPoll(n + 1);
        })
        .catch(function () { if (n + 1 >= PAID_MAX) paidGiveUp(); else paidPoll(n + 1); });
    }, PAID_EVERY);
  }

  function applyData(res) {
    // 開くたびにログインの期限を延ばす（2026-11-16）。
    // 控え（localStorage）から読んだときは res.token が無いので、そのときは触らない。
    if (res.token) store.save(res.token, res.user);
    state.user = res.user;
    state.courses = res.courses || [];
    state.news = res.news || [];
    state.watchCounts = res.watchCounts || {};
    state.payTest = res.payTest || [];   // 決済テスト中の運営だけ、対象のコースのタグが入る
    state.myReplies = res.myReplies || {};
    if (res.watched) {
      state.watched = {};
      res.watched.forEach(function (id) { state.watched[id] = 1; });
      saveWatchCache();
    }
  }

  function start() {
    if (!store.token()) { showLogin(); return; }

    // ① 控えがあれば、待たずに描く
    var cached = loadDataCache();
    var shown = false;
    if (cached) {
      applyData(cached);
      loadWatchCache();
      renderApp();
      shown = true;
    }

    // ② 裏で最新を取りにいく
    api('data', { token: store.token(), uid: uid }, { quiet: shown })
      .then(function (res) {
        if (!res || !res.ok) {
          if (res && (res.error === 'unauthorized' || res.error === 'stopped' || res.error === 'device_limit')) {
            store.clear();
            try { localStorage.removeItem(dataCacheKey()); } catch (e) {}
            showLogin(RJ.errMsg(res));
            return;
          }
          if (!shown) showLogin(RJ.errMsg(res));   // 控えを出せているなら黙って諦める
          return;
        }
        applyData(res);
        dataFresh = true;
        saveDataCache(res);
        migrateOldWatched();
        if (shown) reRender(); else renderApp();
        if (paidKey) { if (paidReflected()) paidClear(); else paidPoll(0); }
        // 控えを先に出したときは、最新の内容が届いてから判断する（ご購入の直後は、控えにまだコースが無い）
        if (shown && !guideClose && !document.querySelector('.modal')) { if (!scheduleOpening()) scheduleBuy(); }
        scheduleAccountSetup();
      })
      .catch(function (e) { if (!shown) showLogin(e.message); });
  }

  /** 最新データで今の画面を描き直す（見ている場所は保つ） */
  function reRender() {
    if (!$('scWatch').classList.contains('hidden') && state.vi >= 0) {
      var cur = state.flat[state.vi];
      renderSideChapters();
      if (cur) renderChapList(cur.chapter);
      paintProgress();
      renderResumeWatch();
    } else if (!$('scPicker').classList.contains('hidden')) {
      showPicker();
    } else {
      renderApp();
    }
    renderNewsBadge();
    $('mOpening').classList.toggle('hidden', !isBuyer());
    paintBuyEntries();
    paintPayTestBar();
  }

  function showLogin(message) {
    endResumeSession(); resumeView++;
    clearTimeout(guideTimer);
    if (guideClose) guideClose(false);
    if (openingClose) openingClose(true);
    $('scApp').classList.add('hidden');
    $('scLogin').classList.remove('hidden');
    if (message) { $('loginMsg').className = 'msg err'; $('loginMsg').textContent = message; }
  }

  function renderApp() {
    $('scLogin').classList.add('hidden');
    $('scApp').classList.remove('hidden');
    $('who').textContent = state.user.name + ' さん';
    if (state.user.admin) {
      Array.prototype.forEach.call($('acctMenu').querySelectorAll('.adminonly'), function (el) {
        el.classList.remove('hidden');
      });
    }
    // 「LINE連携」は、まだ結びついていない方にだけお出しする（2026-11-16）。
    // 済んだ方のメニューには出さない（済んだかどうかは名簿のH列＝user.uid で分かる）。
    $('mLineLink').classList.toggle('hidden',
      !RJ.CFG.LINE_LINK_URL || !RJ.CFG.LINE_QUICK_LOGIN || !!state.user.uid);
    renderNewsBadge();
    playGate();
    pushRefresh();

    if (!state.courses.length) {
      show('scEmpty');
      $('side').classList.add('empty-side');
      $('sideHead').innerHTML = '';
      $('sideBody').innerHTML = '';
    } else if (state.courses.length === 1 && !buyOffers().length) {
      openCourse(0);                 // コースが1つなら、そのまま視聴画面へ（追加でお求めいただける講義がある方は一覧へ）
    } else {
      showPicker();                  // 複数ならコース選択
    }
    $('mOpening').classList.toggle('hidden', !isBuyer());
    paintBuyEntries();
    paintPayTestBar();
    // 凛穏オンライン講義をお求めの方には、いちばん最初にオープニングをご覧いただく（閉じたあとに下の2つへ進む）
    if (scheduleOpening()) return;
    if (scheduleBuy()) return;      // LINEから「購入画面」を直接ひらいたとき
    if (buyPending()) return;       // 控えで先に描いたときは、最新の内容が届くまで待つ（ガイドやお知らせを先に出さない）
    // 起動ごとに一度だけ。スキップは次回も表示、非表示は本人が選んだときだけ。
    scheduleGuide();
    scheduleAccountSetup();
  }

  /** 画面の切り替え */
  function show(id) {
    resumeView++;
    if (id !== 'scWatch') endResumeSession();
    ['scPicker', 'scWatch', 'scNews', 'scEmpty'].forEach(function (s) {
      $(s).classList.toggle('hidden', s !== id);
    });
    if (id !== 'scWatch') {
      if (state.player) { try { state.player.pause(); } catch (e) {} }
      $('player').src = 'about:blank';
    }
    window.scrollTo(0, 0);
    setTimeout(function () { reveal($(id)); }, 10);
  }

  // ---------- コース選択 ----------
  function showPicker() {
    state.ci = -1;
    show('scPicker');
    $('pickerList').innerHTML = state.courses.map(function (c, i) {
      var pr = courseProgress(c);
      return '<button class="pick" data-i="' + i + '" type="button">'
        + '<span class="pick-name">' + esc(c.name) + (c.mark ? '<span class="mk">' + esc(c.mark) + '</span>' : '') + '</span>'
        + (c.desc ? '<span class="pick-desc">' + esc(c.desc) + '</span>' : '')
        + '<span class="pick-meta">全' + pr.total + '本'
        + (pr.done ? '　視聴済み ' + pr.done + '本' : '') + '</span>'
        + rightLine(c)
        + bar(pr)
        + '</button>';
    }).join('') + buyCardsHtml();
    Array.prototype.forEach.call($('pickerList').querySelectorAll('.pick[data-i]'), function (b) {
      b.addEventListener('click', function () { openCourse(Number(b.dataset.i)); });
    });
    Array.prototype.forEach.call($('pickerList').querySelectorAll('[data-buy]'), function (b) {
      b.addEventListener('click', function () { showBuy(false); });
    });
    renderSideCourses();
    renderResumePicker();
  }

  /** 左：コース一覧（選択前） */
  function renderSideCourses() {
    $('sideHead').innerHTML = '<h2>あなたのコース</h2>';
    $('sideBody').innerHTML = state.courses.map(function (c, i) {
      var n = c.chapters.reduce(function (a, ch) { return a + ch.videos.length; }, 0);
      return '<button class="course-btn" data-i="' + i + '" type="button">'
        + esc(c.name) + '<small>全' + n + '本</small></button>';
    }).join('');
    Array.prototype.forEach.call($('sideBody').querySelectorAll('.course-btn'), function (b) {
      b.addEventListener('click', function () { openCourse(Number(b.dataset.i)); closeDrawer(); });
    });
  }

  // ---------- コースを開く ----------
  function openCourse(i, resume) {
    state.ci = i;
    var c = state.courses[i];
    if (!c) return;

    // 表示順（新しい順＝スプシと逆）にレッスンを並べる。章の並びはシートのまま。
    state.flat = [];
    c.chapters.forEach(function (ch) {
      var vids = ch.videos.slice();
      if (order() === 'new') vids.reverse();
      vids.forEach(function (v) { state.flat.push({ v: v, chapter: ch.name }); });
    });
    // 章はすべて開いた状態から始める／章ごとの色を並び順で決める
    state.openChaps = {};
    state.chapColors = {};
    c.chapters.forEach(function (ch, k) {
      state.openChaps[ch.name] = true;
      state.chapColors[ch.name] = 'cc' + (k % 8);
    });

    renderSideChapters();
    if (resume) {
      var target = state.flat.findIndex(function (item) {
        var vm = RJ.parseVimeo(item.v.url);
        return item.v.state === 'open' && String(item.v.id) === resume.id && vm && vm.id === resume.media;
      });
      if (target >= 0) { openVideo(target, resume.seconds); return; }
    }
    // 前回の動画を開くだけにとどめ、再生位置の復元は本人の操作を待つ。
    var previous = readResume(resumeStorageKey()).filter(function (r) {
      return r.course === c.name && findResumeVideo(r);
    })[0];
    if (previous) {
      var previousIndex = state.flat.findIndex(function (item) {
        var vm = RJ.parseVimeo(item.v.url);
        return String(item.v.id) === previous.id && vm && vm.id === previous.media;
      });
      if (previousIndex >= 0) { openVideo(previousIndex); return; }
    }
    // 記録がなければ従来どおり、最初の視聴可能な動画を開く。
    var first = state.flat.filter(function (f) { return f.v.url; })[0];
    if (first) openVideo(state.flat.indexOf(first));
    else openVideo(0);
  }

  /** 左：章＋レッスン（章タップで開閉） */
  /** 進捗の表示だけ更新する（一覧を作り直さずに済ませる） */
  function paintProgress() {
    var el = $('sideProgress');
    if (el && state.ci >= 0 && state.courses[state.ci]) {
      el.innerHTML = bar(courseProgress(state.courses[state.ci]));
    }
  }

  /**
   * 凛穏オンライン講義（LEVEL1・LEVEL2…）の切り替えボタン（並びは config の BUY.PRODUCTS の順）。
   * ・両方お持ちの方：「コースを変更」に戻らずに、講義どうしを行き来できる
   * ・片方だけの方：お持ちでない講義の場所に「＋ 追加購入」を出す（押すと購入画面）
   */
  function seriesSwitchHtml(c) {
    var prods = (RJ.CFG.BUY && RJ.CFG.BUY.PRODUCTS) || [];
    var offers = buyOffers();
    var items = prods.map(function (p) {
      var i = state.courses.findIndex(function (x) { return x.name === p.course; });
      if (i >= 0) return { i: i, p: p };
      var canBuy = offers.some(function (o) { return o.p.code === p.code && !o.renew; });
      return canBuy ? { i: -1, p: p } : null;
    }).filter(Boolean);
    if (items.length < 2 || !items.some(function (m) { return m.i === state.ci; })) return '';
    return '<div class="series-switch" role="group" aria-label="講義の切り替え">'
      + items.map(function (m) {
        var parts = String(m.p.name || m.p.course).split(/[\s　]+/);
        if (m.i < 0) {
          return '<button class="ss-btn ss-buy" data-ssbuy="' + esc(m.p.code) + '" type="button">'
            + '<b>' + esc(parts[0]) + '</b><span>＋ 追加購入</span></button>';
        }
        var on = m.i === state.ci;
        return '<button class="ss-btn' + (on ? ' on' : '') + '" data-ss="' + m.i + '" type="button"'
          + (on ? ' aria-current="true"' : '') + '>'
          + '<b>' + esc(parts[0]) + '</b>' + (parts.length > 1 ? '<span>' + esc(parts.slice(1).join(' ')) + '</span>' : '')
          + '</button>';
      }).join('') + '</div>';
  }
  function bindSeriesSwitch(root) {
    Array.prototype.forEach.call(root.querySelectorAll('[data-ss]'), function (b) {
      b.addEventListener('click', function () {
        var i = Number(b.dataset.ss);
        closeDrawer();
        if (i !== state.ci) openCourse(i);
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-ssbuy]'), function (b) {
      b.addEventListener('click', function () { closeDrawer(); showBuy(false); });
    });
  }

  function renderSideChapters() {
    var c = state.courses[state.ci];
    var sw = seriesSwitchHtml(c);
    var vs = $('vSwitch');
    if (vs) { vs.innerHTML = sw; vs.classList.toggle('hidden', !sw); bindSeriesSwitch(vs); }
    $('sideHead').innerHTML =
      (state.courses.length > 1
        ? '<button class="side-back" id="toPicker" type="button">← コースを変更</button>' : '')
      + '<h2 class="side-course">' + esc(c.name) + '</h2>'
      + rightLine(c)
      + '<div class="side-progress" id="sideProgress">' + bar(courseProgress(c)) + '</div>'
      + '<div class="side-order">'
      + '<button class="ord' + (order() === 'new' ? ' on' : '') + '" data-ord="new" type="button">新しい順</button>'
      + '<button class="ord' + (order() === 'old' ? ' on' : '') + '" data-ord="old" type="button">古い順</button>'
      + '</div>';

    var chapters = c.chapters.slice();
    $('sideBody').innerHTML = chapters.map(function (ch) {
      var vids = ch.videos.slice();
      if (order() === 'new') vids.reverse();
      var open = state.openChaps[ch.name] !== false;
      // この章に「目印」つきの動画があるか。あれば章の帯にも印を出して、ここだと分かるようにする
      var mk = '';
      ch.videos.some(function (v) { if (v.mark && v.state === 'open') { mk = v.mark; return true; } return false; });
      return '<div class="chap-block ' + chapColor(ch.name) + (mk ? ' has-mark' : '') + '">'
        + '<button class="chap-h' + (open ? ' open' : '') + (mk ? ' has-mark' : '') + '" data-ch="' + esc(ch.name) + '" type="button">'
        + '<span class="tw">' + (open ? '▾' : '▸') + '</span>'
        + '<span class="chap-name">' + esc(ch.name) + (mk ? '<span class="mk mk--chap">' + esc(mk) + '</span>' : '') + '</span>'
        + chapLimitBadge(ch)
        + '<span class="cnt">' + vids.length + '</span></button>'
        + '<div class="chap-items"' + (open ? '' : ' style="display:none"') + '>'
        + vids.map(function (v) {
          var idx = state.flat.findIndex(function (f) { return f.v.id === v.id; });
          var locked = (v.state !== 'open');
          return '<button class="side-lesson' + (idx === state.vi ? ' on' : '') + (locked ? ' locked' : '') + '"'
            + ' data-i="' + idx + '" type="button"' + (locked || !v.url ? ' disabled' : '') + '>'
            + (isWatched(v) ? '<span class="chk">✓</span>' : (locked ? '<span class="chk">🔒</span>' : '<span class="chk"></span>'))
            + '<span class="ln">' + esc(v.title || '（無題）') + voiceBadge(v) + markBadge(v) + lessonLimitBadge(v) + '</span></button>';
        }).join('')
        + '</div></div>';
    }).join('');

    var back = $('toPicker');
    if (back) back.addEventListener('click', function () { showPicker(); closeDrawer(); });

    Array.prototype.forEach.call($('sideHead').querySelectorAll('.ord'), function (b) {
      b.addEventListener('click', function () {
        setOrder(b.dataset.ord);
        var cur = state.flat[state.vi];
        openCourse(state.ci);
        if (cur) {
          var again = state.flat.findIndex(function (f) { return f.v.id === cur.v.id; });
          if (again >= 0) openVideo(again);
        }
      });
    });
    Array.prototype.forEach.call($('sideBody').querySelectorAll('.chap-h'), function (b) {
      b.addEventListener('click', function () {
        var name = b.dataset.ch;
        state.openChaps[name] = (state.openChaps[name] === false);
        renderSideChapters();
      });
    });
    Array.prototype.forEach.call($('sideBody').querySelectorAll('.side-lesson:not([disabled])'), function (b) {
      b.addEventListener('click', function () { openVideo(Number(b.dataset.i)); closeDrawer(); });
    });
  }

  /** 章ごとに色を割り当てる（コース内で並び順に配色。隣り合う章が同じ色にならない） */
  function chapColor(name) {
    return (state.chapColors && state.chapColors[name]) || 'cc0';
  }

  /** 章の中の視聴期限をまとめて1つのバッジにする */
  function chapLimit(ch) {
    var soonest = null, before = 0, expired = 0, open = 0;
    ch.videos.forEach(function (v) {
      if (v.state === 'before') { before++; return; }
      if (v.state === 'expired') { expired++; return; }
      open++;
      if (v.daysLeft != null && (soonest === null || v.daysLeft < soonest)) soonest = v.daysLeft;
    });
    if (soonest !== null && soonest <= 30) return { cls: (soonest <= 3 ? 'urgent' : 'soon'), text: '残り' + soonest + '日' };
    if (before && !open) return { cls: 'wait', text: '公開前' };
    if (before) return { cls: 'wait', text: '一部公開前' };
    if (expired && !open) return { cls: 'gone', text: '終了' };
    if (expired) return { cls: 'gone', text: '一部終了' };
    return null;
  }
  function chapLimitBadge(ch) {
    var l = chapLimit(ch);
    return l ? '<span class="lim ' + l.cls + '">' + esc(l.text) + '</span>' : '';
  }
  /** レッスン1本ぶんの期限バッジ */
  /** スプシ K列「目印」に書いた文字を、そのままバッジにする（例：更新!!） */
  function markBadge(v) {
    return v && v.mark ? '<span class="mk">' + esc(v.mark) + '</span>' : '';
  }

  function lessonLimitBadge(v) {
    if (v.state === 'before') return '<em class="lim wait">' + esc(RJ.jpDate(v.startAt)) + ' 公開</em>';
    if (v.state === 'expired') return '<em class="lim gone">視聴期間 終了</em>';
    if (v.daysLeft != null && v.daysLeft <= 30) {
      return '<em class="lim ' + (v.daysLeft <= 3 ? 'urgent' : 'soon') + '">⏳ '
        + esc(RJ.jpDate(v.endAt)) + 'まで（残り' + v.daysLeft + '日）</em>';
    }
    return '';
  }

  // ---------- 視聴 ----------
  function lockLabel(v) {
    if (v.state === 'before') return '🔒 ' + RJ.jpDate(v.startAt) + ' 公開';
    if (v.state === 'expired') return '🔒 視聴期間が終了しました';
    return '';
  }

  /** 視聴権の期限が切れた方へのご案内（延長の入口） */
  function extendHtml() {
    return '<span>🔒 ご視聴期間が終了しました。</span>'
      + (RJ.CFG.EXTEND_URL
        ? '<a class="extend-btn" href="' + esc(RJ.CFG.EXTEND_URL) + '" target="_blank" rel="noopener">延長はこちら</a>'
        : (buyOffers().length
          ? '<button class="extend-btn" data-rebuy type="button">もう一度購入する</button>'
          : '<span class="extend-note">延長をご希望の方は、凛穏塾のLINEからお手続きいただけます。</span>'));
  }
  /** コースの視聴期限を1行で（常時販売でお求めの方だけ。受講生には何も出ない） */
  function rightLine(c) {
    var r = c && c.right;
    if (!r) return '';
    if (!r.active) return '<span class="pick-right gone">ご視聴期間が終了しました（延長できます）</span>';
    if (r.daysLeft == null) return '';
    return '<span class="pick-right' + (r.daysLeft <= 14 ? ' soon' : '') + '">ご視聴期限：'
      + esc(RJ.jpDate(r.endAt)) + 'まで（残り' + r.daysLeft + '日）'
      + (r.daysLeft <= RIGHT_SOON && extendOffers().some(function (o) { return o.right === r; }) ? '・延長できます' : '') + '</span>';
  }

  function openVideo(i, resumeSeconds) {
    var item = state.flat[i];
    if (!item) return;
    endResumeSession();
    state.vi = i;
    var v = item.v;
    var vm = RJ.parseVimeo(v.url);
    var am = vm ? null : RJ.parseAudio(v.url);

    show('scWatch');
    $('vTitle').innerHTML = esc(v.title || '（無題）') + markBadge(v);
    var hint = $('vHint');
    if (v.hint) { hint.innerHTML = RJ.linkify(v.hint); hint.classList.remove('hidden'); }
    else { hint.classList.add('hidden'); }
    $('vCrumb').textContent = state.courses[state.ci].name + '　＞　' + item.chapter;

    var limit = $('vLimit');
    if (v.state !== 'open') {
      limit.className = 'limit-bar soon';
      // 常時販売でお求めの方の期限切れは、延長の入口をいっしょに出す
      if (v.state === 'expired' && v.byRight) {
        limit.className += ' extend'; limit.innerHTML = extendHtml();
        var rb = limit.querySelector('[data-rebuy]');
        if (rb) rb.addEventListener('click', function () { showBuy(false); });
      }
      else limit.textContent = lockLabel(v);
      limit.classList.remove('hidden');
    } else if (v.daysLeft != null) {
      limit.className = 'limit-bar' + (v.daysLeft <= 1 ? ' soon' : '');
      limit.textContent = '⏳ この動画は ' + RJ.jpDate(v.endAt) + ' まで視聴できます（残り' + v.daysLeft + '日）';
      limit.classList.remove('hidden');
    } else {
      limit.classList.add('hidden');
    }

    var frame = $('player');
    var vbox = $('videoFrame'), abox = $('audioCard'), ael = $('aplayer');
    // ユーザーが再開を選んだ場合だけ、Vimeo公式の開始位置パラメーターを付ける。
    // ブラウザが自動再生を制限しても、再生ボタンからこの位置で始められる。
    var resumeAt = typeof resumeSeconds === 'number' && isFinite(resumeSeconds) && resumeSeconds >= 5
      ? Math.floor(resumeSeconds) : 0;

    // 前の回の音声が鳴り続けないよう、切り替える前に必ず止める
    if (ael) { try { ael.pause(); } catch (e) {} }

    if (am) {
      // ボイス講義（音声だけの回）
      if (vbox) vbox.classList.add('hidden');
      frame.src = 'about:blank';
      if (abox) abox.classList.remove('hidden');
      if (ael) {
        if (ael.getAttribute('src') !== am.src) { ael.src = am.src; try { ael.load(); } catch (e) {} }
        state.player = audioPlayer(ael);
      } else { state.player = null; }
    } else {
      if (abox) abox.classList.add('hidden');
      if (ael) { ael.removeAttribute('src'); try { ael.load(); } catch (e) {} }
      if (vbox) vbox.classList.remove('hidden');
      frame.src = vm ? vm.embed + (resumeAt ? '&autoplay=1#t=' + resumeAt + 's' : '') : 'about:blank';
      state.player = null;
      if (vm && window.Vimeo && window.Vimeo.Player) {
        try { state.player = new Vimeo.Player(frame); } catch (e) { state.player = null; }
      }
    }
    paintSeekTools(!!state.player);
    paintRateTools(!!state.player);
    paintPipBtn(!!state.player && !state.player.isAudio);   // 音声に小窓はない
    applyRate();
    // ※Vimeo側が「埋め込み限定」設定のため、vimeo.comで開くリンクは置いていない

    // 目次・補足
    var parsed = RJ.parseMarks(v.note);
    if (parsed.marks.length) {
      $('markCard').classList.remove('hidden');
      $('marks').innerHTML = parsed.marks.map(function (m, k) {
        return '<button class="mark" data-k="' + k + '" type="button"><time>' + esc(m.time) + '</time>'
          + '<span>' + esc(m.label) + '</span></button>';
      }).join('');
      Array.prototype.forEach.call($('marks').querySelectorAll('.mark'), function (b) {
        b.addEventListener('click', function () { seek(parsed.marks[Number(b.dataset.k)].sec, vm); });
      });
    } else {
      $('markCard').classList.add('hidden'); $('marks').innerHTML = '';
    }
    if (parsed.rest) {
      $('noteCard').classList.remove('hidden');
      $('noteText').innerHTML = RJ.linkify(parsed.rest);
    } else {
      $('noteCard').classList.add('hidden'); $('noteText').innerHTML = '';
    }

    // 追加コンテンツ（文章・画像・音声）
    renderBlocks(v.blocks);

    // 動画の下：同じ章の一覧
    renderChapList(item.chapter);

    var done = $('doneBtn');
    function paintDone() {
      var on = isWatched(v);
      done.textContent = on ? '✓ 視聴済み' : '□ 視聴済みにする';
      done.className = on ? 'on' : '';
    }
    paintDone();
    done.onclick = function () {
      toggleWatched(v);
      paintDone();
      renderSideChapters();
      renderChapList(item.chapter);
    };

    // 9割まで観たら自動で「視聴済み」にする（本人が外すこともできる）
    paintWatchers(v);
    if (v.mark) addMarkSeen([v.id]);   // 一度開いたら、その動画のお知らせは出さない
    watchAuto(v);
    trackResume(v);
    renderResumeWatch();

    $('prevBtn').disabled = (i <= 0);
    $('nextBtn').disabled = (i >= state.flat.length - 1);
    renderSideChapters();
    window.scrollTo(0, 0);
  }

  /**
   * 10秒もどす／10秒すすむ
   * ・Vimeoの再生位置を読み書きする。プレイヤーが無いときはボタンを押せなくする
   * ・動画の長さを超えないように丸める
   */
  function seekBy(sec) {
    var p = state.player;
    if (!p || !p.getCurrentTime) return;
    var btn = sec < 0 ? $('back10') : $('fwd10');
    if (btn) { btn.classList.add('hit'); setTimeout(function () { btn.classList.remove('hit'); }, 220); }
    Promise.all([p.getCurrentTime(), p.getDuration()])
      .then(function (r) {
        var now = r[0] || 0, dur = r[1] || 0;
        var to = now + sec;
        if (to < 0) to = 0;
        if (dur && to > dur - 0.5) to = Math.max(0, dur - 0.5);
        return p.setCurrentTime(to);
      })
      .catch(function () {});          // 操作できない環境でも黙って何もしない
  }

  /* ---------- ボイス講義（音声だけの回） ----------
   * <audio> を Vimeo のプレーヤーと同じ書き方で扱えるようにする包み。
   * こうしておくと、10秒ボタン・再生速度・9割で自動チェックが、
   * 動画のときのコードのまま音声にも効く。
   */
  function audioPlayer(el) {
    function done(v) { return Promise.resolve(v); }
    var onTime = null;
    return {
      isAudio: true,
      ready: function () { return done(); },
      play: function () { var r = el.play(); return (r && r.then) ? r : done(); },
      pause: function () { el.pause(); return done(); },
      getPaused: function () { return done(!!el.paused); },
      getCurrentTime: function () { return done(el.currentTime || 0); },
      getDuration: function () { return done(isFinite(el.duration) ? el.duration : 0); },
      setCurrentTime: function (t) { try { el.currentTime = t; } catch (e) {} return done(t); },
      setPlaybackRate: function (r) { el.playbackRate = r; return done(r); },
      getPlaybackRate: function () { return done(el.playbackRate || 1); },
      setVolume: function (v) { el.volume = v; return done(v); },
      on: function (name, cb) {
        if (name !== 'timeupdate') return;
        onTime = function () {
          var d = el.duration;
          cb({
            seconds: el.currentTime || 0,
            duration: (isFinite(d) ? d : 0),
            percent: (d && isFinite(d) && d > 0) ? ((el.currentTime || 0) / d) : 0
          });
        };
        el.addEventListener('timeupdate', onTime);
      },
      off: function (name) {
        if (name !== 'timeupdate' || !onTime) return;
        el.removeEventListener('timeupdate', onTime);
        onTime = null;
      }
    };
  }

  /** 一覧で「これは音声の回です」と分かるようにする */
  function voiceBadge(v) {
    return (v && !RJ.parseVimeo(v.url) && RJ.parseAudio(v.url))
      ? '<span class="voice-tag">♪ ボイス</span>' : '';
  }

  /* ---------- 「○名の方が視聴済み」 ----------
   * ほかの方も観ている、と分かると見てみようという気持ちになりやすい。
   * ただし人数が少ないうちは出さない（サーバー側で3名未満は渡していない）。
   * 自分が何人目かは出さない。誰が観たかも渡していない。
   */
  function paintWatchers(v) {
    var box = $('vWatchers');
    if (!box) return;
    var n = v && state.watchCounts ? Number(state.watchCounts[v.id] || 0) : 0;
    if (!n) { box.classList.add('hidden'); box.textContent = ''; return; }
    box.textContent = n + '名の方が視聴済み';
    box.classList.remove('hidden');
  }

  /** 再生できる動画のときだけ、10秒ボタンを押せるようにする */
  function paintSeekTools(canPlay) {
    var box = $('seekTools');
    if (!box) return;
    box.classList.toggle('hidden', !canPlay);
    ['back10', 'fwd10'].forEach(function (id) {
      var b = $(id); if (b) b.disabled = !canPlay;
    });
  }

  if ($('back10')) $('back10').addEventListener('click', function () { seekBy(-10); });
  if ($('fwd10')) $('fwd10').addEventListener('click', function () { seekBy(10); });

  /* ---------- 再生速度 ----------
   * ・0.75 / 1 / 1.25 / 1.5 の4段階。選んだ速度はこの端末が覚えて、次の動画にも引き継ぐ
   * ・Vimeoは端末や動画の設定によって速度変更を断ることがある。
   *   そのときは黙って失敗させず、「変えられません」と出して表示を実際の速度に戻す
   */
  var RATES = [0.75, 1, 1.25, 1.5];
  function rate() {
    var v;
    try { v = Number(localStorage.getItem(RATE_KEY)); } catch (e) { v = 0; }
    return RATES.indexOf(v) >= 0 ? v : 1;
  }
  function setRate(v) { try { localStorage.setItem(RATE_KEY, String(v)); } catch (e) {} }

  function paintRateTools(canPlay) {
    var box = $('rateTools');
    if (!box) return;
    box.classList.toggle('hidden', !canPlay);
    var now = rate();
    Array.prototype.forEach.call(box.querySelectorAll('.rate'), function (b) {
      b.classList.toggle('on', Number(b.dataset.rate) === now);
      b.disabled = !canPlay;
    });
    if (canPlay) rateMsg(false);
  }
  function rateMsg(show) {
    var m = $('rateMsg'); if (m) m.classList.toggle('hidden', !show);
  }

  /** いまのプレーヤーに、覚えている速度をあてる（動画を開くたびに呼ぶ） */
  function applyRate() {
    var p = state.player;
    if (!p || !p.setPlaybackRate) return;
    var want = rate();
    p.ready()
      .then(function () { return p.setPlaybackRate(want); })
      .then(function () { rateMsg(false); })
      .catch(function () {
        // 変えられない端末。表示を実際の速度に戻して、理由を出す
        rateMsg(true);
        if (p.getPlaybackRate) {
          p.getPlaybackRate().then(function (r) {
            var box = $('rateTools'); if (!box) return;
            Array.prototype.forEach.call(box.querySelectorAll('.rate'), function (b) {
              b.classList.toggle('on', Number(b.dataset.rate) === Number(r));
            });
          }).catch(function () {});
        }
      });
  }

  /* ---------- 小窓（ピクチャ・イン・ピクチャ） ----------
   * 動画を小窓にすると、ほかのアプリを使っている間も再生が続く（＝ながら聴き）。
   * ※iPhoneは画面を消すと止まる。これはiOSの仕様で、こちらからは変えられない。
   * 再生前や対応していない端末では、押しても何も起きないと不安になるので理由を出す。
   */
  function pipMsg(text) {
    var m = $('pipMsg');
    if (!m) return;
    m.textContent = text || '';
    m.classList.toggle('hidden', !text);
  }
  function paintPipBtn(canPlay) {
    var b = $('pipBtn');
    if (!b) return;
    b.classList.toggle('hidden', !canPlay);
    pipMsg('');
  }
  /* どんな入れ物で開いているかを見る。
     小窓にできない原因のほとんどは端末ではなく「開き方」なので、
     理由と次の一手まで出せるようにしておく。 */
  function viewEnv() {
    var ua = navigator.userAgent || '';
    var standalone = (window.navigator.standalone === true)
      || !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    return {
      line: /\bLine\//i.test(ua),                        // LINEの中のブラウザ
      inApp: /FBAN|FBAV|Instagram|Twitter|MicroMessenger/i.test(ua),
      ios: /iPhone|iPad|iPod/.test(ua),
      standalone: standalone
    };
  }

  /** 小窓にできなかったとき、何をすればよいかを伝える */
  function pipWhy() {
    var e = viewEnv();
    if (e.line) {
      return 'LINEの中で開いているため小窓にできません。'
        + '右下の「…」などから' + (e.ios ? '「Safariで開く」' : '「Chromeで開く」') + 'を選んでお試しください。';
    }
    if (e.inApp) {
      return 'アプリの中のブラウザでは小窓にできません。'
        + (e.ios ? 'Safari' : 'Chrome') + 'で開いてからお試しください。';
    }
    if (e.ios && e.standalone) {
      return 'ホーム画面から開いたときは小窓にできないことがあります。Safariで開いてお試しください。';
    }
    return 'この端末では小窓にできません。';
  }

  function pipGo() {
    var p = state.player;
    if (!p || !p.requestPictureInPicture) { pipMsg(pipWhy()); return; }
    var settled = false;
    // 押しても無反応のまま終わる端末があるので、少し待って答えがなければ理由を出す
    var timer = setTimeout(function () { if (!settled) pipMsg(pipWhy()); }, 2500);
    function done(msg) { settled = true; clearTimeout(timer); pipMsg(msg); }
    p.getPaused()
      .then(function (paused) {
        if (paused) { done('先に動画を再生してから押してください'); return null; }
        return p.requestPictureInPicture();
      })
      .then(function (r) { if (r !== null) done(''); })
      .catch(function () { done(pipWhy()); });
  }
  if ($('pipBtn')) $('pipBtn').addEventListener('click', pipGo);

  if ($('rateTools')) {
    $('rateTools').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.rate') : null;
      if (!b || b.disabled) return;
      setRate(Number(b.dataset.rate));
      paintRateTools(true);
      applyRate();
    });
  }

  /**
   * 9割まで再生されたら、自動で「視聴済み」にする。
   * ・Vimeoの再生位置を purcent で受け取る（player.js が読み込めていないときは何もしない）
   * ・一度付けたら、その動画では二度と送らない
   * ・本人が手で外した場合は、同じ再生中はもう付け直さない（お節介にしない）
   */
  function watchAuto(v) {
    var p = state.player;
    if (!p || !p.on) return;
    var fired = false;
    try {
      p.off('timeupdate');                 // 前の動画の監視が残らないように
      p.on('timeupdate', function (d) {
        if (fired || !d || !d.percent) return;
        if (d.percent < 0.9) return;
        fired = true;
        if (isWatched(v)) return;
        setWatched(v, true);
        var btn = $('doneBtn');
        if (btn) { btn.textContent = '✓ 視聴済み'; btn.className = 'on'; }
        renderSideChapters();
        var item = state.flat[state.vi];
        if (item) renderChapList(item.chapter);
      });
    } catch (e) {}                          // 監視できない環境でも視聴そのものは妨げない
  }

  /** 運営が並べた「文章・画像・音声」をそのまま順番に出す */
  function renderBlocks(raw) {
    var list = RJ.parseBlocks(raw);
    if (!list.length) { $('blockCard').classList.add('hidden'); $('blockBody').innerHTML = ''; return; }
    $('blockCard').classList.remove('hidden');
    $('blockBody').innerHTML = list.map(function (b) {
      if (b.type === 'image') {
        return '<figure class="bk-img"><img src="' + esc(RJ.fixDriveUrl(b.value, 'image')) + '" alt="" loading="lazy"></figure>';
      }
      if (b.type === 'audio') {
        return '<div class="bk-audio"><audio controls preload="none" src="'
          + esc(RJ.fixDriveUrl(b.value, 'audio')) + '"></audio></div>';
      }
      return '<div class="bk-text">' + RJ.linkify(b.value) + '</div>';
    }).join('');
  }

  function renderChapList(chapter) {
    var items = state.flat
      .map(function (f, i) { return { f: f, i: i }; })
      .filter(function (x) { return x.f.chapter === chapter; });
    var chObj = (state.courses[state.ci].chapters || []).filter(function (x) { return x.name === chapter; })[0];
    $('chapListTitle').innerHTML = esc(chapter)
      + '<span class="sub">（' + (order() === 'new' ? '新しい順' : '古い順') + '・全' + items.length + '本）</span>'
      + (chObj ? chapLimitBadge(chObj) : '');
    var card = $('chapListTitle').parentNode;
    card.className = 'card ' + chapColor(chapter) + (card.classList.contains('is-visible') ? ' is-visible' : '');
    $('chapList').innerHTML = items.map(function (x) {
      var v = x.f.v;
      var locked = (v.state !== 'open');
      return '<button class="lesson' + (x.i === state.vi ? ' on' : '') + (locked || !v.url ? ' nolink' : '') + '"'
        + ' data-i="' + x.i + '" type="button"' + (locked || !v.url ? ' disabled' : '') + '>'
        + '<span class="num">' + (locked ? '🔒' : (items.indexOf(x) + 1)) + '</span>'
        + '<span class="ttl">' + esc(v.title || '（無題）') + voiceBadge(v)
        + (locked ? '<em>' + esc(lockLabel(v)) + '</em>'
          : (v.daysLeft != null && v.daysLeft <= 14 ? '<em>⏳ ' + esc(RJ.jpDate(v.endAt)) + 'まで（残り' + v.daysLeft + '日）</em>' : ''))
        + '</span>'
        + '<span class="done">' + (isWatched(v) ? '✓' : '') + '</span></button>';
    }).join('');
    Array.prototype.forEach.call($('chapList').querySelectorAll('.lesson:not([disabled])'), function (b) {
      b.addEventListener('click', function () { openVideo(Number(b.dataset.i)); });
    });
  }

  function seek(sec, vm) {
    if (state.player) {
      state.player.setCurrentTime(sec)
        .then(function () { return state.player.play(); })
        .catch(function () { hardSeek(sec, vm); });
    } else { hardSeek(sec, vm); }
  }
  function hardSeek(sec, vm) {
    if (!vm) return;
    $('player').src = vm.embed + '&autoplay=1#t=' + sec + 's';
  }

  $('prevBtn').addEventListener('click', function () { if (state.vi > 0) openVideo(state.vi - 1); });
  $('nextBtn').addEventListener('click', function () { if (state.vi < state.flat.length - 1) openVideo(state.vi + 1); });

  // ---------- お知らせ ----------
  function unreadCount() {
    var read = ls(READ_KEY);
    return state.news.filter(function (n) { return !read[n.id]; }).length;
  }
  function renderNewsBadge() {
    var n = unreadCount(), b = $('newsBadge');
    if (n > 0) { b.textContent = n; b.classList.remove('hidden'); } else { b.classList.add('hidden'); }
  }
  function markRead(id) { var r = ls(READ_KEY); r[id] = 1; lsSave(READ_KEY, r); renderNewsBadge(); }

  $('newsBtn').addEventListener('click', function () { showNews(); });

  function showNews(focusId) {
    show('scNews');
    $('newsLead').textContent = state.news.length ? '運営からのご連絡です。' : '';
    if (!state.news.length) {
      $('newsList').innerHTML = '<div class="empty">お知らせはまだありません。</div>';
      return;
    }
    var read = ls(READ_KEY), liked = ls(LIKE_KEY);
    $('newsList').innerHTML = state.news.map(function (n) {
      var mine = state.myReplies[n.id] || '';
      return '<article class="news' + (read[n.id] ? '' : ' unread') + '" id="news-' + esc(n.id) + '">'
        + '<div class="news-head"><time>' + esc(RJ.jpDate(n.date) || n.date) + '</time>'
        + (read[n.id] ? '' : '<span class="new">NEW</span>')
        + (n.published === false ? '<span class="draft">非公開（運営のみ）</span>' : '') + '</div>'
        + '<h3>' + esc(n.title) + '</h3>'
        + (n.image ? '<img class="news-img" src="' + esc(n.image) + '" alt="">' : '')
        + '<div class="news-body">' + RJ.linkify(n.body) + '</div>'
        + (n.choices && n.choices.length
          ? '<div class="poll"><div class="poll-q">ご回答をお願いします</div>'
            + n.choices.map(function (c) {
              return '<button class="poll-btn' + (mine === c ? ' on' : '') + '" data-poll="' + esc(n.id) + '" data-choice="' + esc(c) + '" type="button">' + esc(c) + '</button>';
            }).join('')
            + '<div class="poll-msg" data-pollmsg="' + esc(n.id) + '">' + (mine ? '「' + esc(mine) + '」で受け付けています（変更できます）' : '') + '</div></div>'
          : '')
        + '<div class="news-foot"><button class="like' + (liked[n.id] ? ' on' : '') + '" data-like="' + esc(n.id) + '" type="button">'
        + (liked[n.id] ? '♥' : '♡') + ' <span>' + n.likes + '</span></button></div></article>';
    }).join('');

    Array.prototype.forEach.call($('newsList').querySelectorAll('[data-like]'), function (b) {
      b.addEventListener('click', function () { like(b); });
    });
    Array.prototype.forEach.call($('newsList').querySelectorAll('[data-poll]'), function (b) {
      b.addEventListener('click', function () { reply(b); });
    });

    state.news.forEach(function (n) { markRead(n.id); });
    if (focusId) {
      var el = $('news-' + focusId);
      if (el) el.scrollIntoView({ block: 'start' });
    }
  }

  function like(btn) {
    var id = btn.dataset.like, liked = ls(LIKE_KEY), off = !!liked[id];
    btn.disabled = true;
    api('news_like', { token: store.token(), id: id, off: off ? '1' : '' })
      .then(function (res) {
        if (!res || !res.ok) return;
        if (off) delete liked[id]; else liked[id] = 1;
        lsSave(LIKE_KEY, liked);
        btn.className = 'like' + (liked[id] ? ' on' : '');
        btn.innerHTML = (liked[id] ? '♥' : '♡') + ' <span>' + res.likes + '</span>';
        var n = state.news.filter(function (x) { return x.id === id; })[0];
        if (n) n.likes = res.likes;
      })
      .catch(function () {})
      .then(function () { btn.disabled = false; });
  }

  function reply(btn) {
    var id = btn.dataset.poll, choice = btn.dataset.choice;
    var msg = $('newsList').querySelector('[data-pollmsg="' + id + '"]');
    if (msg) msg.textContent = '送信中…';
    api('news_reply', { token: store.token(), id: id, choice: choice })
      .then(function (res) {
        if (!res || !res.ok) { if (msg) msg.textContent = RJ.errMsg(res); return; }
        state.myReplies[id] = choice;
        Array.prototype.forEach.call($('newsList').querySelectorAll('[data-poll="' + id + '"]'), function (b) {
          b.className = 'poll-btn' + (b.dataset.choice === choice ? ' on' : '');
        });
        if (msg) msg.textContent = '「' + choice + '」で受け付けました（変更できます）';
      })
      .catch(function (e) { if (msg) msg.textContent = e.message; });
  }

  function popupNews() {
    var read = ls(READ_KEY);
    var target = state.news.filter(function (n) { return n.pop && n.published !== false && !read[n.id]; })[0];
    if (!target) return false;
    var body = String(target.body || '');
    var short = body.length > 160 ? body.slice(0, 160) + '…' : body;
    RJ.modal(target.title,
      '<div class="hint" style="margin-bottom:8px">' + esc(RJ.jpDate(target.date) || target.date) + '</div>'
      + (target.image ? '<img class="news-img" src="' + esc(target.image) + '" alt="">' : '')
      + '<div class="news-body">' + RJ.linkify(short) + '</div>',
      function (close) { close(); showNews(target.id); },
      { saveText: 'お知らせを見る', cancelText: 'あとで' });
    return true;
  }

  /* ---------- 目印のついた動画のお知らせ ----------
   * スプシのF列（目印）に文字を入れた動画を「オススメ」として、入ったときに一度だけ案内する。
   * ・一度でもその動画を開いたら、以後その動画では出さない
   * ・新しく目印が付いた動画が増えたら、また出る
   * ・「あとで」を押したときは消さない（次に入ったときにまた声をかける）
   */
  var MARK_KEY = 'rj_mark_seen';
  function markSeenKey() {
    return MARK_KEY + ':' + (RJ.MOCK ? 'demo:' : 'live:')
      + String(state.user && state.user.email || '').trim().toLowerCase();
  }
  function markSeen() {
    try { return (localStorage.getItem(markSeenKey()) || '').split(',').filter(Boolean); }
    catch (e) { return []; }
  }
  function addMarkSeen(ids) {
    try {
      var all = markSeen();
      ids.forEach(function (id) { if (all.indexOf(String(id)) < 0) all.push(String(id)); });
      localStorage.setItem(markSeenKey(), all.join(','));
    } catch (e) {}
  }
  /** いま観られる「目印つき」の動画を、コースの並び順に集める */
  function markedVideos() {
    var out = [];
    state.courses.forEach(function (c, ci) {
      c.chapters.forEach(function (ch) {
        ch.videos.forEach(function (v) {
          if (v.mark && v.state === 'open' && v.url) out.push({ ci: ci, cname: c.name, v: v });
        });
      });
    });
    return out;
  }
  function popupMarked() {
    var seen = markSeen();
    var fresh = markedVideos().filter(function (x) { return seen.indexOf(String(x.v.id)) < 0; });
    if (!fresh.length) return false;
    var first = fresh[0];
    var rest = fresh.length - 1;
    RJ.modal('オススメコンテンツ',
      '<p style="margin-top:0;font-size:14px">新しいコンテンツがアップされています。</p>'
      + '<div class="pop-mark">'
      + '<span class="pop-mark__c">' + esc(first.cname || '') + '</span>'
      + '<span class="pop-mark__t">' + esc(first.v.title || '（無題）')
      + (first.v.mark ? '<span class="mk">' + esc(first.v.mark) + '</span>' : '') + '</span></div>'
      + (rest > 0 ? '<p class="hint" style="margin-bottom:0">ほかにも ' + rest + ' 件あります。</p>' : ''),
      function (close) {
        close();
        addMarkSeen(fresh.map(function (x) { return x.v.id; }));
        openCourse(first.ci);
        var i = state.flat.findIndex(function (f) { return f.v.id === first.v.id; });
        if (i >= 0) openVideo(i);
      },
      { saveText: '開く', cancelText: 'あとで' });
    return true;
  }

  // ---------- 演出 ----------
  /** ログイン直後に一度だけ、扉が開く演出 */
  function playGate() {
    try { if (sessionStorage.getItem('rj_gate') === '1') return; sessionStorage.setItem('rj_gate', '1'); } catch (e) {}
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var g = document.createElement('div');
    g.className = 'gate';
    g.innerHTML = '<div class="gate-panel gate-l"></div><div class="gate-panel gate-r"></div>'
      + '<div class="gate-light"></div>'
      + '<div class="gate-copy"><span>RINONJUKU</span><strong>凛穏塾</strong></div>';
    document.body.appendChild(g);
    setTimeout(function () { if (g.parentNode) g.parentNode.removeChild(g); }, 1900);
  }

  /** カードがスクロールで入ってきたら、ふわっと出す */
  var revealObserver = null;
  function reveal(scope) {
    var targets = (scope || document).querySelectorAll('.card, .pick, .news, .frame');
    if (!targets.length) return;
    function showAll() {
      Array.prototype.forEach.call(targets, function (el) { el.classList.add('is-visible'); });
    }
    // 検知が使えない／画面が非表示のときは、演出なしで確実に表示する
    if (!('IntersectionObserver' in window) || document.hidden) { showAll(); return; }
    // 保険：1.5秒経っても出ていない要素は強制的に表示する（透明のまま残さない）
    setTimeout(showAll, 1500);
    if (!revealObserver) {
      revealObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          en.target.classList.add('is-visible');
          revealObserver.unobserve(en.target);
        });
      }, { threshold: .12, rootMargin: '0px 0px -5% 0px' });
    }
    Array.prototype.forEach.call(targets, function (el) {
      if (el.classList.contains('is-visible')) return;
      el.classList.add('reveal');
      revealObserver.observe(el);
    });
  }

  // ---------- スマホのドロワー ----------
  function openDrawer() { $('side').classList.add('open'); $('backdrop').classList.remove('hidden'); }
  function closeDrawer() { $('side').classList.remove('open'); $('backdrop').classList.add('hidden'); }
  $('drawerTab').addEventListener('click', function () {
    if ($('side').classList.contains('open')) closeDrawer(); else openDrawer();
  });
  $('backdrop').addEventListener('click', closeDrawer);

  // ---------- 開始 ----------
  if (!RJ.CFG.GAS_URL && !RJ.MOCK) {
    $('loginMsg').className = 'msg err';
    $('loginMsg').textContent = 'セットアップ未完了：js/config.js の GAS_URL を設定してください。';
  } else {
    if (RJ.MOCK) {
      $('loginMsg').className = 'msg ok';
      $('loginMsg').textContent = 'デモモード：demo@example.com / demo でお試しいただけます。';
    }
    if (uid && !store.token() && RJ.CFG.LINE_QUICK_LOGIN) {
      api('uid_login', { uid: uid })
        .then(function (res) {
          if (res && res.ok) { store.save(res.token, res.user); start(); return; }
          if (paidKey && res && res.error === 'uid_not_found') { paidLogin(0); return; }   // ご購入直後：名簿に載るまで待つ
          start();
          // LINEから開いてくださったのに、まだ結びついていない方（2026-11-16）。
          // 黙ってログイン画面を出すと「LINEから来たのに入れない」と見えてしまうので、
          // 理由と「今回だけ」であることをお伝えする。
          if (res && res.error === 'uid_not_found') lineLinkNotice();
        })
        .catch(function () { start(); });
    } else {
      start();
      if (paidKey && !store.token()) paidGiveUp();
    }
  }

  // ---------- マニュアル用の画面キャプチャ（デモモードのときだけ動く） ----------
  // 例）index.html?mock=1&shot=first
  //   login / first / firstpass / picker / menu / watch / voice の7種類。
  //   本番（?mock=1が無いとき）は、この中に一切入らない。
  (function () {
    if (!RJ.MOCK) return;
    var m = location.search.match(/[?&]shot=([a-z]+)/);
    if (!m) return;
    var what = m[1];
    document.documentElement.classList.add('shooting');   // デモの帯などを隠す
    function wait(fn, ms) { setTimeout(fn, ms || 500); }
    function save() { return document.querySelector('.modal [data-save]'); }

    if (what === 'first' || what === 'firstpass') {
      wait(function () {
        $('firstLink').click();
        if (what === 'first') {
          wait(function () { $('fsEmail').value = 'hanako@example.com'; }, 200);
          return;
        }
        wait(function () {
          $('fsEmail').value = 'hanako@example.com';
          save().click();
          wait(function () {
            if ($('fsPass')) { $('fsPass').value = 'sakura2026'; $('fsPass2').value = 'sakura2026'; }
          }, 500);
        }, 200);
      });
      return;
    }

    if (what === 'picker' || what === 'menu' || what === 'watch' || what === 'voice' || what === 'colors') {
      wait(function () {
        api('login', { email: 'demo@example.com', password: 'demo' }).then(function (res) {
          if (!res || !res.ok) return;
          store.save(res.token, res.user);
          // 撮影中の自動ガイド抑止はSHOOTINGで行う（非表示設定は変更しない）。
          start();
          if (what === 'menu') wait(function () { $('acctBtn').click(); }, 900);
          if (what === 'colors') wait(function () { showSkin(); }, 900);
          if (what === 'watch') wait(function () {
            openCourse(0);
            wait(function () { openVideo(2); }, 400);
          }, 700);
          if (what === 'voice') wait(function () {
            openCourse(0);
            wait(function () {
              var i = -1;
              state.flat.some(function (f, k) {
                if (!RJ.parseVimeo(f.v.url) && RJ.parseAudio(f.v.url)) { i = k; return true; }
                return false;
              });
              if (i >= 0) openVideo(i);
            }, 400);
          }, 700);
        });
      });
    }
  })();
})();
