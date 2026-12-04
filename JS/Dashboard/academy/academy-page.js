/**
 * Dungeon Master Academy (Dashboard → Academy).
 *
 * Routes (hash): #academy · #academy/stage/<n> · #academy/lesson/<id> · #academy/quiz/<id> · #academy/practice/<id>
 * Content: Assets/Data/academy/*.json, built from docs/academy/ by tools/build-academy.mjs (the Markdown is the source).
 * Progress: kept in this browser per account (lessons done, best quiz scores, where you stopped). No server data yet.
 */
(function (global) {
  'use strict';

  var script = document.currentScript;
  var DATA = script && script.src ? new URL('../../../Assets/Data/academy/', script.src).href : '../Assets/Data/academy/';
  var cache = { catalog: null, stages: {}, practice: null };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function getJson(name) {
    return fetch(DATA + name, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('The Academy content could not be loaded (' + r.status + ').');
      return r.json();
    });
  }
  function catalog() { return cache.catalog ? Promise.resolve(cache.catalog) : getJson('catalog.json').then(function (c) { cache.catalog = c; return c; }); }
  function stageData(n) { return cache.stages[n] ? Promise.resolve(cache.stages[n]) : getJson('stage-' + n + '.json').then(function (d) { cache.stages[n] = d; return d; }); }
  function practiceData() { return cache.practice ? Promise.resolve(cache.practice) : getJson('practice.json').then(function (d) { cache.practice = d; return d; }); }

  // ------------------------------------------------------------------------------------------------ progress
  function progressKey() {
    var acc = global.FogAccount && global.FogAccount.getAccount && global.FogAccount.getAccount();
    return 'fod_academy_v1_' + (acc && acc.id ? acc.id : 'guest');
  }
  function readProgress() {
    try { var p = JSON.parse(localStorage.getItem(progressKey()) || 'null'); if (p && p.v === 1) return p; } catch (e) { /* fresh */ }
    return { v: 1, done: {}, quiz: {}, last: null };
  }
  function writeProgress(p) { try { localStorage.setItem(progressKey(), JSON.stringify(p)); } catch (e) { /* storage full or blocked: progress just isn't kept */ } }

  // ------------------------------------------------------------------------------------------------ lookups
  function allLessons(cat) {
    var out = [];
    cat.stages.forEach(function (s) { s.modules.forEach(function (m) { m.lessons.forEach(function (l) { out.push({ stage: s, module: m, lesson: l }); }); }); });
    return out;
  }
  function findLesson(cat, id) { return allLessons(cat).find(function (x) { return x.lesson.id === id; }) || null; }
  function findQuiz(cat, id) {
    for (var i = 0; i < cat.stages.length; i++) for (var j = 0; j < cat.stages[i].modules.length; j++) {
      var m = cat.stages[i].modules[j];
      if (m.quiz && m.quiz.id === id) return { stage: cat.stages[i], module: m, quiz: m.quiz };
    }
    return null;
  }
  // The study order of a stage: each module's lessons, then its knowledge check.
  function stageSteps(stage) {
    var steps = [];
    stage.modules.forEach(function (m) {
      m.lessons.forEach(function (l) { steps.push({ kind: 'lesson', id: l.id, title: l.title, module: m }); });
      if (m.quiz) steps.push({ kind: 'quiz', id: m.quiz.id, title: m.quiz.title, module: m });
    });
    return steps;
  }
  function stepDone(p, step) { return step.kind === 'lesson' ? !!p.done[step.id] : !!p.quiz[step.id]; }
  function stageProgress(p, stage) {
    var steps = stageSteps(stage);
    var done = steps.filter(function (s) { return stepDone(p, s); }).length;
    return { done: done, total: steps.length, pct: steps.length ? Math.round(done / steps.length * 100) : 0 };
  }
  function href(view, id) { return '#academy' + (view ? '/' + view + (id != null ? '/' + encodeURIComponent(id) : '') : ''); }

  // What a FOD feature named in a lesson opens in the app (lessons always work without FOD too).
  var FEATURES = [
    [/character|guide|tips/i, '#characters', 'Characters'],
    [/bestiary|monster|spell/i, '#bestiary-spells', 'Monsters & Spells'],
    [/original|marketplace/i, '#marketplace/originals', 'FOD Originals'],
    [/adventure|reader/i, '#adventures', 'Adventures'],
    [/homebrew/i, '#grimoire', 'Homebrew'],
    [/foggy/i, '#foggy', 'Foggy'],
    [/music|sound/i, '#music', 'Music'],
    [/campaign|meeting|combat|logbook|members|session|encounter/i, '#campaigns', 'Your campaigns'],
  ];
  function featureLink(name) {
    var f = FEATURES.find(function (x) { return x[0].test(name); });
    return f ? { href: f[1], label: f[2] } : null;
  }

  var ICON = {
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/>',
    quiz: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14"/><line x1="12" y1="17" x2="12" y2="17.01"/>',
    sheet: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/>',
    map: '<polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/>',
    dice: '<polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2"/><polyline points="3 7 12 12 21 7"/><line x1="12" y1="12" x2="12" y2="22"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    arrow: '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
    back: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
    print: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    play: '<polygon points="6 4 20 12 6 20 6 4"/>',
  };
  function icon(n, cls) { return '<svg class="ac-ico' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (ICON[n] || '') + '</svg>'; }
  var KIND = { adventure: ['map', 'Adventure'], characters: ['users', 'Characters'], worksheet: ['sheet', 'Worksheet'], drills: ['dice', 'Scenario drills'], music: ['music', 'Music cues'], guide: ['book', 'Guide'] };
  function ring(pct) {
    var c = 2 * Math.PI * 18;
    return '<svg class="ac-ring" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18" class="ac-ring-bg"/><circle cx="22" cy="22" r="18" class="ac-ring-fg" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + (c * (1 - pct / 100)).toFixed(1) + '"/></svg><span class="ac-ring-pct">' + pct + '%</span>';
  }

  // ------------------------------------------------------------------------------------------------ views
  function homeView(cat, p) {
    var last = p.last && (findLesson(cat, p.last) || (findQuiz(cat, p.last) ? { quizRef: findQuiz(cat, p.last) } : null));
    var started = Object.keys(p.done).length + Object.keys(p.quiz).length > 0;
    var cont = '';
    if (last && last.lesson) {
      cont = '<a class="ac-continue" href="' + href('lesson', last.lesson.id) + '"><span class="ac-continue-kicker">Continue where you stopped</span><strong>' + esc(last.lesson.title) + '</strong><span class="ac-muted">Stage ' + last.stage.n + ' · Module ' + esc(last.module.id) + '</span>' + icon('arrow', 'ac-continue-arrow') + '</a>';
    } else if (last && last.quizRef) {
      cont = '<a class="ac-continue" href="' + href('quiz', last.quizRef.quiz.id) + '"><span class="ac-continue-kicker">Continue where you stopped</span><strong>' + esc(last.quizRef.quiz.title) + '</strong><span class="ac-muted">Stage ' + last.quizRef.stage.n + '</span>' + icon('arrow', 'ac-continue-arrow') + '</a>';
    }
    var first = cat.stages[0] && cat.stages[0].modules[0] && cat.stages[0].modules[0].lessons[0];
    var s2 = cat.stages[1];
    var path = cat.stages.map(function (s) {
      var pr = stageProgress(p, s);
      var status = !s.available ? (s.writing ? 'Being written (' + s.lessons + ' of ' + s.expected + ' lessons so far)' : 'Coming later') : pr.done === pr.total && pr.total ? 'Completed' : pr.done ? 'In progress' : 'Available';
      return '<li class="ac-stage' + (s.available ? '' : ' is-locked') + (pr.done && pr.done === pr.total ? ' is-done' : '') + '">' +
        '<div class="ac-stage-mark">' + (s.available ? ring(pr.pct) : icon('lock')) + '</div>' +
        '<div class="ac-stage-body"><p class="ac-stage-kicker">Stage ' + s.n + ' · <span>' + esc(status) + '</span></p>' +
        '<h3>' + (s.available ? '<a href="' + href('stage', s.n) + '">' + esc(s.title) + '</a>' : esc(s.title)) + '</h3>' +
        '<p class="ac-stage-goal">' + esc(s.goal) + '</p><p class="ac-muted">' + esc(s.outcome) + '</p>' +
        (s.available ? '<p class="ac-stage-meta">' + icon('book') + s.modules.length + ' modules · ' + s.lessons + ' lessons' + icon('clock') + 'about ' + Math.round(s.minutes / 60 * 2) / 2 + ' h of reading</p>' : '') +
        '</div>' + (s.available ? '<a class="btn btn-secondary btn-sm ac-stage-go" href="' + href('stage', s.n) + '">' + (pr.done ? 'Open' : 'Start') + '</a>' : '') + '</li>';
    }).join('');
    var practice = cat.practice.filter(function (x) { return x.stage === 1; });
    return '<header class="ac-hero">' +
        '<p class="ac-eyebrow">Dungeon Master Academy</p>' +
        '<h1 class="ac-title">Learn to run sessions your players won\'t forget.</h1>' +
        '<p class="ac-lead">A practical course for new and growing Dungeon Masters: short lessons, real examples, exercises, and a first session you actually run. Fog of the Dragon\'s tools help along the way, but the craft comes first.</p>' +
        (cont || (first ? '<div class="ac-hero-cta"><a class="btn btn-primary" href="' + href('lesson', first.id) + '">Start with lesson 1</a><a class="ac-link" href="' + href('stage', 1) + '">See Stage 1</a></div>' : '')) +
      '</header>' +
      (started ? '' : '<section class="ac-start" aria-labelledby="ac-start-title"><h2 id="ac-start-title" class="ac-h2">Where should you start?</h2><div class="ac-start-grid">' +
        '<a class="ac-start-card" href="' + href('stage', 1) + '"><strong>I\'ve never run a game</strong><span>Begin with Stage 1. It takes you from zero to your first session.</span></a>' +
        '<a class="ac-start-card" href="' + (first ? href('lesson', cat.stages[0].modules[3] && cat.stages[0].modules[3].lessons[0] ? cat.stages[0].modules[3].lessons[0].id : first.id) : '#academy') + '"><strong>I play, but I\'ve never been the DM</strong><span>Skim Stage 1\'s rules module and start properly at Module 1.4, preparing your first session.</span></a>' +
        '<a class="ac-start-card" href="' + (s2 && s2.available ? href('stage', 2) : href('stage', 1)) + '"><strong>I\'ve run a few sessions</strong><span>' + (s2 && s2.available ? 'Go to Stage 2, Confident DM.' : 'Stage 2 is being written. Meanwhile the drills and worksheets in Stage 1 are a quick refresher.') + '</span></a>' +
      '</div></section>') +
      '<section aria-labelledby="ac-path-title"><h2 id="ac-path-title" class="ac-h2">Your path</h2><ol class="ac-path">' + path + '</ol></section>' +
      (practice.length ? '<section aria-labelledby="ac-prac-title"><h2 id="ac-prac-title" class="ac-h2">Table kit</h2><p class="ac-muted ac-sub">The starter adventure, ready-made characters and printable worksheets the lessons use.</p><div class="ac-kit">' + practice.map(kitCard).join('') + '</div></section>' : '');
  }
  function kitCard(x) {
    var k = KIND[x.kind] || KIND.guide;
    return '<a class="ac-kit-card is-' + esc(x.kind) + '" href="' + href('practice', x.id) + '">' + icon(k[0]) + '<span class="ac-kit-kind">' + esc(k[1]) + '</span><strong>' + esc(x.title) + '</strong></a>';
  }

  function stageView(cat, p, n) {
    var s = cat.stages.find(function (x) { return String(x.n) === String(n); });
    if (!s || !s.available) return notFound('That stage isn\'t available yet.');
    var pr = stageProgress(p, s);
    var steps = stageSteps(s);
    var next = steps.find(function (st) { return !stepDone(p, st); });
    var mods = s.modules.map(function (m) {
      var lessons = m.lessons.map(function (l) {
        var done = !!p.done[l.id];
        return '<li class="ac-row' + (done ? ' is-done' : '') + '"><a href="' + href('lesson', l.id) + '"><span class="ac-row-check" aria-label="' + (done ? 'Completed' : 'Not completed') + '">' + (done ? icon('check') : l.n) + '</span>' +
          '<span class="ac-row-title">' + esc(l.title) + '</span><span class="ac-row-meta">' + l.minutes + ' min</span></a></li>';
      }).join('');
      var q = m.quiz ? p.quiz[m.quiz.id] : null;
      var quizRow = m.quiz ? '<li class="ac-row ac-row-quiz' + (q ? ' is-done' : '') + '"><a href="' + href('quiz', m.quiz.id) + '"><span class="ac-row-check">' + (q ? icon('check') : icon('quiz')) + '</span><span class="ac-row-title">Knowledge check</span><span class="ac-row-meta">' + (q ? 'Best ' + q.best + '/' + q.total : m.quiz.questions + ' questions') + '</span></a></li>' : '';
      var mDone = m.lessons.every(function (l) { return p.done[l.id]; }) && (!m.quiz || p.quiz[m.quiz.id]);
      return '<section class="ac-module' + (mDone ? ' is-done' : '') + '"><header class="ac-module-head"><span class="ac-module-no">' + esc(m.id) + '</span><h3>' + esc(m.title) + '</h3></header><ol class="ac-rows">' + lessons + quizRow + '</ol></section>';
    }).join('');
    var practice = cat.practice.filter(function (x) { return x.stage === s.n; });
    return crumbs([['Academy', href()], ['Stage ' + s.n]]) +
      '<header class="ac-stage-head"><div><p class="ac-eyebrow">Stage ' + s.n + '</p><h1 class="ac-title ac-title-sm">' + esc(s.title) + '</h1><p class="ac-lead">' + esc(s.goal) + ' ' + esc(s.outcome) + '</p></div>' +
        '<div class="ac-stage-progress">' + ring(pr.pct) + '<p><strong>' + pr.done + ' of ' + pr.total + '</strong> steps done</p>' +
        (next ? '<a class="btn btn-primary btn-sm" href="' + href(next.kind, next.id) + '">' + (pr.done ? 'Continue' : 'Start') + '</a>' : '<p class="ac-done-note">Stage complete. Well played!</p>') + '</div></header>' +
      '<div class="ac-modules">' + mods + '</div>' +
      (practice.length ? '<section><h2 class="ac-h2">Table kit for this stage</h2><div class="ac-kit">' + practice.map(kitCard).join('') + '</div></section>' : '');
  }

  function lessonView(cat, data, p, id) {
    var ref = findLesson(cat, id);
    var body = data.lessons[id];
    if (!ref || !body) return notFound('That lesson doesn\'t exist.');
    var steps = stageSteps(ref.stage);
    var i = steps.findIndex(function (s) { return s.kind === 'lesson' && s.id === id; });
    var prev = steps[i - 1];
    var next = steps[i + 1];
    var done = !!p.done[id];
    var l = ref.lesson;
    var outline = ref.module.lessons.map(function (x) {
      return '<li class="' + (x.id === id ? 'is-current' : '') + (p.done[x.id] ? ' is-done' : '') + '"><a href="' + href('lesson', x.id) + '"' + (x.id === id ? ' aria-current="page"' : '') + '><span class="ac-out-check">' + (p.done[x.id] ? icon('check') : x.n) + '</span>' + esc(x.title) + '</a></li>';
    }).join('') + (ref.module.quiz ? '<li class="' + (p.quiz[ref.module.quiz.id] ? 'is-done' : '') + '"><a href="' + href('quiz', ref.module.quiz.id) + '"><span class="ac-out-check">' + (p.quiz[ref.module.quiz.id] ? icon('check') : icon('quiz')) + '</span>Knowledge check</a></li>' : '');
    var fod = (l.fod || []).map(function (f) {
      var lk = featureLink(f);
      return lk ? '<a class="ac-chip" href="' + lk.href + '" title="Open ' + esc(lk.label) + ' in Fog of the Dragon">' + esc(f) + '</a>' : '<span class="ac-chip">' + esc(f) + '</span>';
    }).join('');
    var toc = (body.headings || []).filter(function (h) { return h.level === 2; }).map(function (h) { return '<li><a href="#" data-ac-jump="' + esc(h.id) + '">' + esc(h.text) + '</a></li>'; }).join('');
    return crumbs([['Academy', href()], ['Stage ' + ref.stage.n, href('stage', ref.stage.n)], ['Module ' + ref.module.id]]) +
      '<div class="ac-lesson-layout">' +
        '<aside class="ac-side" aria-label="Module ' + esc(ref.module.id) + '"><details class="ac-side-box" open><summary><span class="ac-module-no">' + esc(ref.module.id) + '</span> ' + esc(ref.module.title) + '</summary><ol class="ac-outline">' + outline + '</ol></details>' +
          (toc ? '<nav class="ac-side-box ac-toc" aria-label="In this lesson"><p class="ac-side-title">In this lesson</p><ol>' + toc + '</ol></nav>' : '') + '</aside>' +
        '<article class="ac-lesson">' +
          '<header class="ac-lesson-head"><p class="ac-eyebrow">Module ' + esc(ref.module.id) + ' · Lesson ' + l.n + '</p><h1 class="ac-title ac-title-sm">' + esc(l.title) + '</h1>' +
            '<p class="ac-lesson-meta">' + icon('clock') + 'About ' + l.minutes + ' minutes' + (done ? '<span class="ac-done-pill">' + icon('check') + 'Completed</span>' : '') + '</p>' +
            (l.objectives.length ? '<div class="ac-objectives"><p class="ac-side-title">By the end of this lesson you can</p><ul>' + l.objectives.map(function (o) { return '<li>' + esc(o) + '</li>'; }).join('') + '</ul></div>' : '') +
            (fod ? '<p class="ac-fod"><span>Used in Fog of the Dragon (optional):</span> ' + fod + '</p>' : '') +
          '</header>' +
          '<div class="ac-prose">' + body.html + '</div>' +
          '<footer class="ac-lesson-foot">' +
            '<button type="button" class="btn ' + (done ? 'btn-secondary' : 'btn-primary') + ' ac-complete" data-ac="toggle" data-id="' + esc(id) + '" aria-pressed="' + done + '">' + icon('check') + (done ? 'Completed' : 'Mark as complete') + '</button>' +
            '<nav class="ac-pager" aria-label="Lessons">' +
              (prev ? '<a class="ac-pager-link" href="' + href(prev.kind, prev.id) + '">' + icon('back') + '<span><small>Previous</small>' + esc(prev.kind === 'quiz' ? 'Knowledge check' : prev.title) + '</span></a>' : '<span></span>') +
              (next ? '<a class="ac-pager-link is-next" href="' + href(next.kind, next.id) + '" data-ac="next" data-id="' + esc(id) + '"><span><small>Next</small>' + esc(next.kind === 'quiz' ? 'Knowledge check: Module ' + next.module.id : next.title) + '</span>' + icon('arrow') + '</a>'
                : '<a class="ac-pager-link is-next" href="' + href('stage', ref.stage.n) + '"><span><small>Finished</small>Back to Stage ' + ref.stage.n + '</span>' + icon('arrow') + '</a>') +
            '</nav>' +
          '</footer>' +
        '</article>' +
      '</div>';
  }

  function quizView(cat, data, p, id) {
    var ref = findQuiz(cat, id);
    var qz = data.quizzes[id];
    if (!ref || !qz) return notFound('That knowledge check doesn\'t exist.');
    var best = p.quiz[id];
    var steps = stageSteps(ref.stage);
    var i = steps.findIndex(function (s) { return s.kind === 'quiz' && s.id === id; });
    var next = steps[i + 1];
    return crumbs([['Academy', href()], ['Stage ' + ref.stage.n, href('stage', ref.stage.n)], ['Module ' + ref.module.id]]) +
      '<article class="ac-quiz" data-quiz="' + esc(id) + '">' +
        '<header class="ac-lesson-head"><p class="ac-eyebrow">Module ' + esc(ref.module.id) + ' · Knowledge check</p><h1 class="ac-title ac-title-sm">' + esc(ref.module.title) + '</h1>' +
          '<div class="ac-prose ac-quiz-intro">' + qz.introHtml + '</div>' + (best ? '<p class="ac-muted">Your best so far: <strong>' + best.best + ' of ' + best.total + '</strong>.</p>' : '') + '</header>' +
        '<ol class="ac-questions">' + qz.questions.map(function (q, qi) {
          return '<li class="ac-question" data-q="' + qi + '"><fieldset><legend><span class="ac-q-no">' + (qi + 1) + '</span>' + q.html + '</legend><div class="ac-choices">' +
            q.choices.map(function (c) { return '<button type="button" class="ac-choice" data-ac="answer" data-q="' + qi + '" data-key="' + esc(c.key) + '"><span class="ac-choice-key">' + esc(c.key) + '</span><span>' + c.html + '</span></button>'; }).join('') +
            '</div><div class="ac-why" hidden></div></fieldset></li>';
        }).join('') + '</ol>' +
        '<footer class="ac-quiz-foot" hidden><p class="ac-score" role="status"></p><div class="ac-quiz-actions"><button type="button" class="btn btn-secondary btn-sm" data-ac="retry">Try again</button>' +
          (next ? '<a class="btn btn-primary btn-sm" href="' + href(next.kind, next.id) + '">Next: ' + esc(next.kind === 'quiz' ? 'Knowledge check' : next.title) + '</a>' : '<a class="btn btn-primary btn-sm" href="' + href('stage', ref.stage.n) + '">Back to Stage ' + ref.stage.n + '</a>') + '</div></footer>' +
      '</article>';
  }

  function practiceView(cat, data, id) {
    var meta = cat.practice.find(function (x) { return x.id === id; });
    var body = data[id];
    if (!meta || !body) return notFound('That material doesn\'t exist.');
    var k = KIND[meta.kind] || KIND.guide;
    return crumbs([['Academy', href()], ['Table kit']]) +
      '<article class="ac-lesson ac-practice is-' + esc(meta.kind) + '">' +
        '<header class="ac-lesson-head ac-practice-head"><div><p class="ac-eyebrow">' + icon(k[0]) + esc(k[1]) + '</p><h1 class="ac-title ac-title-sm">' + esc(meta.title) + '</h1>' +
          '<p class="ac-lesson-meta">' + icon('clock') + 'About ' + meta.minutes + ' minutes to read</p></div>' +
          '<div class="ac-practice-actions">' + (/starter-one-shot$/.test(id) ? '<a class="btn btn-primary btn-sm" href="#marketplace/original/fod-lantern-thief-of-brindle-ford">' + icon('play') + 'Get it in Fog of the Dragon (free)</a>' : '') +
          '<button type="button" class="btn btn-secondary btn-sm" data-ac="print">' + icon('print') + 'Print</button></div></header>' +
        '<div class="ac-prose">' + body.html + '</div>' +
      '</article>';
  }

  function crumbs(list) {
    return '<nav class="ac-crumbs" aria-label="Breadcrumb"><ol>' + list.map(function (c, i) {
      return '<li>' + (c[1] && i < list.length - 1 ? '<a href="' + c[1] + '">' + esc(c[0]) + '</a>' : '<span aria-current="page">' + esc(c[0]) + '</span>') + '</li>';
    }).join('') + '</ol></nav>';
  }
  function notFound(msg) { return '<div class="ac-empty"><h2>' + esc(msg) + '</h2><p><a class="btn btn-secondary btn-sm" href="' + href() + '">Back to the Academy</a></p></div>'; }

  // ------------------------------------------------------------------------------------------------ page
  function init(container, params) {
    var root = container.querySelector('#academy-root');
    var alive = true;
    var view = (params && params.view) || 'home';
    var id = params && params.id;
    root.innerHTML = '<p class="ac-loading" role="status">Opening the Academy…</p>';

    function render() {
      var p = readProgress();
      catalog().then(function (cat) {
        if (!alive) return null;
        if (view === 'home') return homeView(cat, p);
        if (view === 'stage') return stageView(cat, p, id);
        if (view === 'practice') return practiceData().then(function (d) { return practiceView(cat, d, id); });
        if (view === 'lesson' || view === 'quiz') {
          var ref = view === 'lesson' ? findLesson(cat, id) : findQuiz(cat, id);
          if (!ref) return notFound('That page doesn\'t exist.');
          if (p.last !== id) { p.last = id; writeProgress(p); }
          return stageData(ref.stage.n).then(function (d) { return view === 'lesson' ? lessonView(cat, d, p, id) : quizView(cat, d, p, id); });
        }
        return notFound('That page doesn\'t exist.');
      }).then(function (html) {
        if (!alive || html == null) return;
        root.innerHTML = '<div class="ac-page ac-view-' + esc(view) + '">' + html + '</div>';
        global.scrollTo(0, 0);
        var h = root.querySelector('h1');
        if (h && view !== 'home') { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
      }).catch(function (e) {
        if (alive) root.innerHTML = '<div class="ac-empty"><h2>The Academy couldn\'t open</h2><p>' + esc(e.message) + '</p><p><button type="button" class="btn btn-secondary btn-sm" data-ac="reload">Try again</button></p></div>';
      });
    }

    var answers = {};
    function onClick(e) {
      var b = e.target.closest('[data-ac], [data-ac-jump]');
      if (!b || !root.contains(b)) return;
      if (b.hasAttribute('data-ac-jump')) {
        e.preventDefault();
        var t = root.querySelector('#' + CSS.escape(b.getAttribute('data-ac-jump')));
        if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      var a = b.getAttribute('data-ac');
      var p = readProgress();
      if (a === 'reload') { cache.catalog = null; render(); return; }
      if (a === 'toggle') {
        var lid = b.getAttribute('data-id');
        if (p.done[lid]) delete p.done[lid]; else p.done[lid] = new Date().toISOString();
        writeProgress(p);
        render();
        return;
      }
      if (a === 'next') {
        // Going on marks the lesson as read.
        var nid = b.getAttribute('data-id');
        if (!p.done[nid]) { p.done[nid] = new Date().toISOString(); writeProgress(p); }
        return;
      }
      if (a === 'print') { global.print(); return; }
      if (a === 'answer') {
        var quizEl = b.closest('[data-quiz]');
        var qid = quizEl.getAttribute('data-quiz');
        var qi = Number(b.getAttribute('data-q'));
        if (answers[qi] != null) return;
        var ref = cache.catalog && findQuiz(cache.catalog, qid);
        var qz = ref && cache.stages[ref.stage.n] && cache.stages[ref.stage.n].quizzes[qid];
        if (!qz) return;
        var q = qz.questions[qi];
        var key = b.getAttribute('data-key');
        answers[qi] = key;
        var li = b.closest('.ac-question');
        li.classList.add(key === q.answer ? 'is-right' : 'is-wrong');
        li.querySelectorAll('.ac-choice').forEach(function (c) {
          c.disabled = true;
          if (c.getAttribute('data-key') === q.answer) c.classList.add('is-answer');
          else if (c === b) c.classList.add('is-picked');
        });
        var why = li.querySelector('.ac-why');
        why.innerHTML = '<p class="ac-why-verdict">' + (key === q.answer ? icon('check') + 'Right.' : 'Not quite. The answer is ' + esc(q.answer) + '.') + '</p>' + q.whyHtml;
        why.hidden = false;
        if (Object.keys(answers).length === qz.questions.length) {
          var right = qz.questions.filter(function (x, i) { return answers[i] === x.answer; }).length;
          var prevBest = p.quiz[qid];
          p.quiz[qid] = { best: Math.max(right, prevBest ? prevBest.best : 0), total: qz.questions.length, at: new Date().toISOString() };
          writeProgress(p);
          var foot = quizEl.querySelector('.ac-quiz-foot');
          foot.querySelector('.ac-score').innerHTML = '<strong>' + right + ' of ' + qz.questions.length + '</strong> right. ' +
            (right === qz.questions.length ? 'Perfect. You\'re ready for the next module.' : right >= qz.questions.length * 0.7 ? 'Solid. Skim the explanations for the ones you missed.' : 'Worth a second look: reread the lessons behind the ones you missed, then try again.');
          foot.hidden = false;
        }
        return;
      }
      if (a === 'retry') { answers = {}; render(); }
    }
    root.addEventListener('click', onClick);
    render();
    return function cleanup() { alive = false; root.removeEventListener('click', onClick); };
  }

  global.FogPageInits = global.FogPageInits || {};
  global.FogPageInits.academy = init;
  global.FogAcademy = { markdownSafeBase: DATA, readProgress: readProgress };
})(window);
