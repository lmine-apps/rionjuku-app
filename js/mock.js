/**
 * 凛穏塾 動画視聴アプリ ── デモ用のダミーデータ
 *
 * URLの末尾に ?mock=1 を付けたときだけ使われます（GASに繋がず画面だけ確認できる）。
 * 例：index.html?mock=1 ／ admin.html?mock=1
 * ログイン：demo@example.com / demo（運営は admin@example.com / demo）
 */
(function (w) {
  'use strict';

  function d(offsetDays) {
    var t = new Date();
    t.setDate(t.getDate() + offsetDays);
    return t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2);
  }

  var BLK_SAMPLE = '[文章] 入学式のレジュメです。印刷してお使いください。\n[画像] https://placehold.jp/2ea9c4/ffffff/900x500.png?text=%E8%B3%87%E6%96%99\n[文章] 補足のボイスはこちらです。\n[音声] https://upload.wikimedia.org/wikipedia/commons/c/c8/Example.ogg';

  var VIDEOS = [
    { row: 2,  course: '凛穏塾2.5期生', chapter: '入学式', title: '入学式', url: 'https://vimeo.com/1134091134', note: '0:00:01　入学式の流れ、運営メンバー紹介\n0:13:44　オリエンテーション\n0:44:15　凛穏塾の心得、学び方', tag: '', hidden: false, start: '', end: '', blocks: BLK_SAMPLE, mark: '更新!!', hint: '' },
    { row: 3,  course: '凛穏塾2.5期生', chapter: 'オンライン講義動画', title: '第1回講義', url: 'https://vimeo.com/1132735832', note: '', tag: '', hidden: false, start: '', end: '' },
    { row: 4,  course: '凛穏塾2.5期生', chapter: 'オンライン講義動画', title: '第2回講義', url: 'https://vimeo.com/1136817063', note: '0:00:01　人生に起こるすべてのお悩み解決方法\n0:02:44　お釈迦様の教え／一切皆苦\n0:14:38　苦しみの乗り越え方', tag: '', hidden: false, start: '', end: d(5), mark: '', hint: '視聴は今月末までです！' },
    { row: 45, course: '凛穏塾2.5期生', chapter: 'ボイス講義', title: 'みこさんのボイス（音声だけの回）', url: 'assets/demo-voice.wav', note: '', tag: '', hidden: false, start: '', end: '' },
    { row: 5,  course: '凛穏塾2.5期生', chapter: 'オンライン講義動画', title: '第3回講義（公開前の見え方）', url: 'https://vimeo.com/1142023382', note: '', tag: '', hidden: false, start: d(7), end: '' },
    { row: 6,  course: '凛穏塾2.5期生', chapter: 'ゆるカフェ質問会', title: '第１回(2025年12月4日)（期限切れの見え方）', url: 'https://vimeo.com/1143697859', note: '', tag: '', hidden: false, start: '', end: d(-3) },
    { row: 7,  course: '卒業生サロン', chapter: 'サロン限定特別講義', title: '家系学【お盆と供養】2026.8.12', url: 'https://vimeo.com/1217790887', note: '0:07:50　先祖供養\n0:10:31　供養\n0:19:00　三具足', tag: '', hidden: false, start: '', end: '' },
    { row: 8,  course: '卒業生サロン', chapter: '質問交流会', title: '第８回（2026年8月1日）', url: 'https://vimeo.com/1215034887', note: '0:01:33　本物の見抜き方\n0:11:16　とあるエピソード', tag: '', hidden: false, start: '', end: '' },
    { row: 9,  course: '凛穏塾2期生', chapter: '講義動画', title: '入学式＆第１回講義', url: 'https://vimeo.com/1129083086', note: '', tag: '', hidden: false, start: '', end: '' }
  ];
  // ── 常時販売（オンライン講義）のデモ ──
  // ?mock=1&right=active|soon|expired|new で、ご購入者としての見え方を確かめられる。
  //   active … 視聴権あり／soon … 残り10日／expired … 期限切れ（延長の入口）
  //   new    … LINEだけでご購入（メールアドレスもパスワードも未登録）
  var RIGHT_DEMO = (location.search.match(/[?&]right=(\w+)/) || [])[1] || '';
  {
    VIDEOS.push(
      { row: 60, course: '凛穏オンライン講義 LEVEL1', chapter: 'LEVEL1 基礎講義', title: '伝説の500人講義', url: 'https://vimeo.com/1119403217', note: '', tag: '', hidden: false, start: '', end: '' },
      { row: 61, course: '凛穏オンライン講義 LEVEL1', chapter: 'LEVEL1 基礎講義', title: '補足ボイス', url: 'assets/demo-voice.wav', note: '', tag: '', hidden: false, start: '', end: '' },
      { row: 62, course: '凛穏オンライン講義 LEVEL2', chapter: '2Days講座', title: '第1講　永遠に幸せになれない人達の共通点', url: 'https://vimeo.com/1200889077', note: '0:00:24　講義の注意点\n0:07:47　運を自分で作る　凛穏塾理念', tag: '', hidden: false, start: '', end: '' }
    );
  }
  // ?paiddelay=N … ご購入直後のデモ。N回目の問い合わせまでは、名簿にも視聴権にもまだ居ないことにする
  var PAID_DELAY = Number((location.search.match(/[?&]paiddelay=(\d+)/) || [])[1] || 0), paidUid = 0, paidData = 0;
  function mockRight(tag) {
    if (!RIGHT_DEMO || tag !== 'L1') return null;
    if (PAID_DELAY && paidData <= PAID_DELAY) return null;
    var days = RIGHT_DEMO === 'expired' ? -2 : (RIGHT_DEMO === 'soon' ? 10 : RIGHT_DEMO === 'trial' ? 40 : RIGHT_DEMO === 'last' ? 3 : 300);
    return { active: days >= 0, endAt: d(days) + ' 23:59', daysLeft: days >= 0 ? days + 1 : null, trial: RIGHT_DEMO === 'trial' };
  }

  // ── 決済テスト（運営だけ）のデモ。設定とテスト購入は、このブラウザに覚えさせる ──
  var PRODUCTS = [
    { code: 'L1-TRIAL', name: 'LEVEL1 お試し90日', tags: ['L1'], days: 90 },
    { code: 'L1', name: 'LEVEL1 1年', tags: ['L1'], days: 365 },
    { code: 'L2', name: 'LEVEL2 1年', tags: ['L2'], days: 365 },
    { code: 'SET', name: '完全セット 1年', tags: ['L1', 'L2'], days: 365 }
  ];
  function PT() { try { return JSON.parse(localStorage.getItem('rj_mock_paytest') || '') || { on: [], rights: [] }; } catch (e) { return { on: [], rights: [] }; } }
  function savePT(v) { try { localStorage.setItem('rj_mock_paytest', JSON.stringify(v)); } catch (e) {} }
  function testRight(tag) {
    var best = null;
    PT().rights.forEach(function (r) {
      if (r.tags.indexOf(tag) < 0) return;
      if (!best || r.end > best.end) best = r;
    });
    if (!best) return null;
    var en = new Date(best.end + 'T23:59:59');
    var days = Math.ceil((en.getTime() - Date.now()) / 86400000);
    return { active: days > 0, endAt: best.end + ' 23:59', daysLeft: days > 0 ? days : null, trial: /TRIAL/.test(best.code) };
  }

  var COURSES = [
    { row: 2, name: '凛穏塾2.5期生', tag: '凛穏塾2.5期生', order: 10, published: true, desc: '2.5期生の講義アーカイブです。' },
    { row: 3, name: '凛穏塾2期生',   tag: '凛穏塾2期生',   order: 20, published: true, desc: '' },
    { row: 4, name: '卒業生サロン',   tag: '卒業生サロン',   order: 30, published: true, desc: '卒業生サロン限定の講義です。' },
    { row: 5, name: '凛穏オンライン講義 LEVEL1', tag: 'L1', order: 5, published: true, desc: '通称「伝説の500人講義」です。' },
    { row: 6, name: '凛穏オンライン講義 LEVEL2', tag: 'L2', order: 6, published: true, desc: '2Days講座＋質問回答会＋補足ボイス' }
  ];
  var STUDENTS = [
    { row: 2, name: 'デモ 受講生', email: 'demo@example.com',  pass: 'demo', tags: '凛穏塾2.5期生,卒業生サロン', status: '有効', memo: 'デモ用', joined: '2026-08-17', uid: '' },
    { row: 3, name: 'デモ 運営',   email: 'admin@example.com', pass: 'demo', tags: 'admin',                     status: '有効', memo: 'デモ用', joined: '2026-08-17', uid: 'U0123456789abcdef' },
    { row: 4, name: '山田 花子',  email: 'hanako@example.com', pass: '',     tags: '凛穏塾2.5期生',            status: '有効', memo: 'デモ用（初回設定がまだの人）', joined: '2026-08-24', uid: '' }
  ];
  var NEWS = [
    {
      row: 2, id: '2', date: d(0), title: '9月の勉強会（ゆるカフェ質問会）のご案内',
      body: '9月14日(日) 10:00〜、オンラインでゆるカフェ質問会を開催します。\nご参加の可否を下のボタンからお知らせください。\n\n当日のURLは前日にこちらのお知らせに追記します。',
      image: '', targets: ['凛穏塾2.5期生'], choices: ['参加します', '欠席します', 'あとで決めます'],
      published: true, pop: true, likes: 12
    },
    {
      row: 3, id: '1', date: d(-6), title: '動画の視聴期限についてのお願い',
      body: '一部の動画には視聴期限を設けています。⏳マークが出ているものはお早めにご視聴ください。\n詳しくは運営スタッフまで。',
      image: '', targets: [], choices: [], published: true, pop: false, likes: 34
    }
  ];
  var REPLIES = {
    '2': {
      total: 3,
      counts: { '参加します': 2, '欠席します': 1 },
      list: [
        { at: d(0) + ' 10:12:00', name: '受講生A', email: 'a@example.com', choice: '参加します' },
        { at: d(0) + ' 11:30:00', name: '受講生B', email: 'b@example.com', choice: '参加します' },
        { at: d(0) + ' 12:02:00', name: '受講生C', email: 'c@example.com', choice: '欠席します' }
      ]
    }
  };

  var WATCHED = { 2: 1 };      // デモ：入学式だけ視聴済みにしておく

  function todayStr() { return d(0); }

  /** 視聴開始／期限から状態を出す（GAS側と同じ考え方） */
  function windowState(start, end) {
    var res = { state: 'open', startAt: '', endAt: '', daysLeft: null };
    var now = new Date();
    if (start) {
      var st = new Date(start + 'T00:00:00');
      res.startAt = start + ' 00:00';
      if (now < st) { res.state = 'before'; return res; }
    }
    if (end) {
      var en = new Date(end + 'T23:59:59');
      res.endAt = end + ' 23:59';
      if (now > en) { res.state = 'expired'; return res; }
      res.daysLeft = Math.ceil((en.getTime() - now.getTime()) / 86400000);
    }
    return res;
  }

  function user(mail) {
    var s = STUDENTS.filter(function (x) { return x.email === mail; })[0];
    if (!s) return null;
    var tags = s.tags.split(',').map(function (t) { return t.trim(); }).filter(String);
    var fresh = (RIGHT_DEMO === 'new' && s.email === 'demo@example.com' && !s.setupDone);
    return { name: s.name, email: s.email, tags: tags, admin: tags.indexOf('admin') >= 0, uid: s.uid,
             noMail: fresh, hasPass: !fresh };
  }

  function buildCourses(u) {
    var out = [];
    var on = u.admin ? PT().on : [];
    COURSES.forEach(function (c) {
      var right = null;
      var guest = u.admin && on.indexOf(c.tag) >= 0;     // 決済テスト中の運営は、対象のコースだけお客様と同じ扱い
      if ((!u.admin || guest) && u.tags.indexOf(c.tag) < 0) {
        right = guest ? testRight(c.tag) : mockRight(c.tag);
        if (!right) return;
      }
      var chaps = [];
      VIDEOS.filter(function (v) { return v.course === c.name; }).forEach(function (v) {
        var win = windowState(v.start, v.end);
        if (right && win.state === 'open') {
          if (!right.active) { win.state = 'expired'; win.endAt = right.endAt; win.daysLeft = null; }
          else { win.endAt = right.endAt; win.daysLeft = right.daysLeft; }
        }
        var ch = chaps.filter(function (x) { return x.name === v.chapter; })[0];
        if (!ch) { ch = { name: v.chapter, videos: [] }; chaps.push(ch); }
        ch.videos.push({
          id: v.row, title: v.title, url: (win.state === 'open') ? v.url : '',
          note: v.note, blocks: v.blocks || '', mark: v.mark || '', hint: v.hint || '',
          state: win.state, startAt: win.startAt, endAt: win.endAt,
          daysLeft: win.daysLeft, hidden: v.hidden, byRight: !!right
        });
      });
      if (chaps.length) {
        var cm = '';
        chaps.forEach(function (ch) { ch.videos.forEach(function (x) { if (x.mark && !cm) cm = x.mark; }); });
        out.push({ name: c.name, desc: c.desc, mark: cm, chapters: chaps, right: right });
      }
    });
    return out;
  }

  function newsFor(u) {
    return NEWS.filter(function (n) {
      if (!n.published) return u.admin;
      if (!n.targets.length) return true;
      return u.admin || n.targets.some(function (t) { return u.tags.indexOf(t) >= 0; });
    });
  }

  function adminVideos() {
    return VIDEOS.map(function (v) {
      var win = windowState(v.start, v.end);
      return {
        row: v.row, course: v.course, chapter: v.chapter, title: v.title, url: v.url, note: v.note,
        tag: v.tag, hidden: v.hidden, start: v.start, end: v.end, blocks: v.blocks || '',
        mark: v.mark || '', hint: v.hint || '',
        state: win.state, startAt: win.startAt, endAt: win.endAt, daysLeft: win.daysLeft
      };
    });
  }

  w.RJ_MOCK = function (action, p) {
    p = p || {};
    return new Promise(function (resolve) {
      setTimeout(function () {
        if (action === 'ping') { resolve({ ok: true, msg: 'pong', version: 'mock' }); return; }
        if (action === 'login') {
          var u = user(String(p.email || '').trim().toLowerCase());
          var s = STUDENTS.filter(function (x) { return u && x.email === u.email; })[0];
          if (!u || !s || s.pass !== String(p.password || '').trim()) { resolve({ ok: false, error: 'bad_credentials' }); return; }
          resolve({ ok: true, token: 'mock:' + u.email, user: u });
          return;
        }
        if (action === 'uid_login') {
          if (!PAID_DELAY) { resolve({ ok: false, error: 'quick_login_off' }); return; }
          if (++paidUid <= PAID_DELAY) { resolve({ ok: false, error: 'uid_not_found' }); return; }
          resolve({ ok: true, token: 'mock:demo@example.com', user: user('demo@example.com') });
          return;
        }
        if (action === 'first_check') {
          var fm = String(p.email || '').trim().toLowerCase();
          var fs = STUDENTS.filter(function (x) { return x.email === fm; })[0];
          if (!fs) { resolve({ ok: false, error: 'not_registered' }); return; }
          if (fs.firstSet) { resolve({ ok: false, error: 'already_set' }); return; }
          resolve({ ok: true, name: fs.name, needWord: false });
          return;
        }
        if (action === 'first_password') {
          var pm = String(p.email || '').trim().toLowerCase();
          var ps = STUDENTS.filter(function (x) { return x.email === pm; })[0];
          if (!ps) { resolve({ ok: false, error: 'not_registered' }); return; }
          if (ps.firstSet) { resolve({ ok: false, error: 'already_set' }); return; }
          ps.pass = String(p.password);
          ps.firstSet = '設定済み';
          resolve({ ok: true, token: 'mock:' + ps.email, user: user(ps.email) });
          return;
        }

        var mail = String(p.token || '').replace(/^mock:/, '');
        var me = user(mail);
        if (!me) { resolve({ ok: false, error: 'unauthorized' }); return; }

        if (action === 'watch_save') {
          var wid = Number(p.id);
          if (String(p.done) === '0') delete WATCHED[wid]; else WATCHED[wid] = 1;
          resolve({ ok: true, watched: Object.keys(WATCHED).map(Number) });
          return;
        }
        if (action === 'data') {
          paidData++;
          resolve({
            ok: true, user: me, courses: buildCourses(me), news: newsFor(me),
            watched: Object.keys(WATCHED).map(Number),
            payTest: me.admin ? PT().on : [],
            // デモ用の「○名の方が視聴済み」。本番はGASが数えて返す（3名未満は渡さない）
            watchCounts: { 2: 23, 3: 11, 4: 7, 45: 5 },
            myReplies: me.email === 'demo@example.com' ? {} : {}
          });
          return;
        }
        if (action === 'opening_seen') { resolve({ ok: true }); return; }
        if (action === 'account_setup') {
          var srow = STUDENTS.filter(function (x) { return x.email === me.email; })[0];
          if (String(p.email || '').toLowerCase() === 'hanako@example.com') { resolve({ ok: false, error: 'email_exists' }); return; }
          srow.setupDone = true;
          resolve({ ok: true, token: 'mock:' + me.email, user: user(me.email) });
          return;
        }
        if (action === 'profile_save') {
          var row = STUDENTS.filter(function (x) { return x.email === me.email; })[0];
          if (p.password) {
            if (String(p.current || '') !== row.pass) { resolve({ ok: false, error: 'current_wrong' }); return; }
            row.pass = String(p.password);
          }
          if (p.name) row.name = String(p.name);
          resolve({ ok: true, user: user(me.email) });
          return;
        }
        if (action === 'news_like') {
          var n = NEWS.filter(function (x) { return x.id === String(p.id); })[0];
          if (!n) { resolve({ ok: false, error: 'not_found' }); return; }
          n.likes = Math.max(0, n.likes + (p.off ? -1 : 1));
          resolve({ ok: true, likes: n.likes });
          return;
        }
        if (action === 'news_reply') { resolve({ ok: true }); return; }
        if (action === 'line_link') { resolve({ ok: true }); return; }

        if (!me.admin) { resolve({ ok: false, error: 'forbidden' }); return; }
        if (action === 'pay_test_get') {
          var pt = PT();
          resolve({ ok: true, on: pt.on, uid: me.uid || '', products: PRODUCTS,
            courses: [{ tag: 'L1', course: '凛穏オンライン講義 LEVEL1' }, { tag: 'L2', course: '凛穏オンライン講義 LEVEL2' }],
            rights: pt.rights.map(function (r) { return { code: r.code, tags: r.tags, end: r.end, time: r.time }; }) });
          return;
        }
        if (action === 'pay_test_set') {
          var pt2 = PT();
          pt2.on = String(p.tags || '').split(',').map(function (t) { return t.trim(); }).filter(function (t) { return t === 'L1' || t === 'L2'; });
          savePT(pt2); resolve({ ok: true, on: pt2.on }); return;
        }
        if (action === 'pay_test_buy') {
          var pt3 = PT();
          var prod = PRODUCTS.filter(function (x) { return x.code.toLowerCase() === String(p.product || '').toLowerCase(); })[0];
          if (!prod) { resolve({ ok: false, error: 'unknown_product' }); return; }
          if (!prod.tags.every(function (t) { return pt3.on.indexOf(t) >= 0; })) { resolve({ ok: false, error: 'pay_test_off' }); return; }
          var trialAgain = /TRIAL/.test(prod.code) && pt3.rights.length > 0;
          var base = new Date(), extended = false;
          pt3.rights.forEach(function (r) {
            if (!prod.tags.every(function (t) { return r.tags.indexOf(t) >= 0; })) return;   // 同じ講義をまだご覧いただけるなら、続きから
            var en = new Date(r.end + 'T00:00:00');
            if (en > base) { base = en; extended = true; }
          });
          var end = new Date(base.getFullYear(), base.getMonth(), base.getDate() + prod.days);
          var ymd = end.getFullYear() + '-' + ('0' + (end.getMonth() + 1)).slice(-2) + '-' + ('0' + end.getDate()).slice(-2);
          pt3.rights.push({ code: prod.code, tags: prod.tags, end: ymd, time: d(0) + ' ' + new Date().toTimeString().slice(0, 5) });
          savePT(pt3);
          resolve({ ok: true, product: prod.code, tags: prod.tags, end: ymd, extended: extended, trialAgain: trialAgain });
          return;
        }
        if (action === 'pay_test_clear') {
          var pt4 = PT(); var n = pt4.rights.length; pt4.rights = []; savePT(pt4);
          resolve({ ok: true, removed: n }); return;
        }
        if (action === 'admin_data') {
          resolve({
            ok: true, user: me, videos: adminVideos(), courses: COURSES,
            orphanCourses: [],
            students: STUDENTS.map(function (st) {
              var u = user(st.email);
              var tot = u ? buildCourses(u).reduce(function (a, c) {
                return a + c.chapters.reduce(function (b, ch) { return b + ch.videos.length; }, 0);
              }, 0) : 0;
              var dn = Object.keys(WATCHED).length && st.email === 'demo@example.com' ? Object.keys(WATCHED).length : 0;
              return Object.assign({}, st, {
                watched: dn, watchTotal: tot, watchRate: tot ? Math.round(dn * 100 / tot) : 0
              });
            }),
            news: NEWS, replies: REPLIES, quickLogin: false
          });
          return;
        }
        resolve({ ok: false, error: 'server_error', detail: 'デモモードでは保存できません（' + action + '）' });
      }, 220);
    });
  };
  w.RJ_MOCK.today = todayStr;
})(window);
