/* AUTONUITY: North Star, the AUTONUITY Simulator: the website's learning experience.
   Runs entirely in this browser. No account, no cookies, no tracking, and nothing is sent anywhere.
   Progress (answers, scenario choices and the optional name on the record) is kept in this browser's
   localStorage under one key, and "Clear my progress" deletes it. The demonstration keeps nothing.
   The programme itself (modules, demonstration, assessments and scenarios) comes from the page's #ns-data
   block, built from content/northstar.json in the shared format northstar/0.1 (docs/18-north-star-specification.md).
   Views have their own addresses (#ns-start, #ns-demo, #ns-baseline, #ns-s01, #ns-post, #ns-record), so the
   Back button works; every other address on the page is left alone. */
(function () {
  'use strict';

  var doc = document;
  var shell = doc.querySelector('[data-northstar]');
  var dataEl = doc.getElementById('ns-data');
  if (!shell || !dataEl) return;
  var data;
  try { data = JSON.parse(dataEl.textContent); } catch (e) { return; }

  var rootEl = shell.querySelector('[data-ns-root]');
  var liveEl = shell.querySelector('[data-ns-live]');
  var P = data.programme;
  var KEY = P.storage_key || 'eai-northstar';
  var A = data.assessments;
  var DEMO = data.demonstration || null;
  var MODULES = {};
  data.modules.forEach(function (m) { MODULES[m.id] = m; });
  var SCEN = {};
  data.scenarios.forEach(function (s) { SCEN[s.id] = s; });
  var QUALITY = {
    best: { label: 'Strong choice', cls: 'ok', score: 1 },
    acceptable: { label: 'Acceptable, with risks', cls: 'mid', score: 0.5 },
    unsafe: { label: 'Unsafe choice', cls: 'risk', score: 0 }
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function say(text) {
    if (!liveEl) return;
    liveEl.textContent = '';
    window.setTimeout(function () { liveEl.textContent = text; }, 60);
  }
  function longDate(iso) {
    try { return new Date(iso).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' }); }
    catch (e) { return String(iso || '').slice(0, 10); }
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function moduleName(id) { var m = MODULES[id]; return m ? 'Module ' + m.number + ' · ' + m.title : ''; }

  /* ---------- progress, kept only in this browser ---------- */
  var storageWorks = true;
  function blank() { return { v: 1, baseline: null, post: null, scenarios: {}, draft: null, run: null, name: '' }; }
  function load() {
    try {
      var raw = window.localStorage.getItem(KEY);
      if (!raw) return blank();
      var s = JSON.parse(raw);
      if (!s || s.v !== 1 || typeof s.scenarios !== 'object') return blank();
      return s;
    } catch (e) { storageWorks = false; return blank(); }
  }
  var state = load();
  var demoResult = null;   // the demonstration's result stays on this page: it is not part of your progress
  function save() {
    try { window.localStorage.setItem(KEY, JSON.stringify(state)); storageWorks = true; }
    catch (e) { storageWorks = false; }
  }
  function hasProgress() {
    return !!(state.baseline || state.post || state.draft || state.run || state.name || Object.keys(state.scenarios).length);
  }

  function doneIds() {
    return data.scenarios.filter(function (s) { return state.scenarios[s.id] && state.scenarios[s.id].done; })
      .map(function (s) { return s.id; });
  }
  function allScenariosDone() { return doneIds().length === data.scenarios.length; }
  function nextScenario(after) {
    var ids = data.scenarios.map(function (s) { return s.id; });
    var start = after ? ids.indexOf(after) + 1 : 0;
    for (var i = 0; i < ids.length; i++) {
      var id = ids[(start + i) % ids.length];
      if (!(state.scenarios[id] && state.scenarios[id].done)) return id;
    }
    return null;
  }
  function opens(view) {
    if (view === 'start' || view === 'baseline') return true;
    if (view === 'demo') return !!DEMO;
    if (SCEN[view]) return !!state.baseline;
    if (view === 'post') return !!state.baseline && (allScenariosDone() || !!state.post);
    if (view === 'record') return !!state.post;
    return false;
  }

  /* ---------- small pieces ---------- */
  function chip(text, kind) { return '<span class="chip chip--' + kind + '">' + esc(text) + '</span>'; }
  function navBtn(view, label, kind) {
    return '<a class="btn btn-' + (kind || 'primary') + '" href="#ns-' + view + '">' + esc(label) + '</a>';
  }
  function backLink() {
    return '<p class="ns-back"><a class="text-link" href="#ns-start">Back to your learning path</a></p>';
  }
  function heading(text, focus) {
    return '<h2 id="ns-app-title" tabindex="-1"' + (focus ? ' data-ns-focus' : '') + '>' + esc(text) + '</h2>';
  }
  function track(active) {
    var n = data.scenarios.length, d = doneIds().length;
    var stages = [
      { key: 'baseline', label: 'Baseline', done: !!state.baseline },
      { key: 'scenarios', label: 'Scenarios', done: d === n, note: d + ' of ' + n },
      { key: 'post', label: 'Post-training', done: !!state.post },
      { key: 'record', label: 'Record', done: !!state.post }
    ];
    return '<ol class="ns-track" aria-label="Your progress">' + stages.map(function (s, i) {
      var cur = s.key === active;
      var status = s.done ? 'done' : (s.note && d ? s.note + ' done' : 'not started');
      return '<li class="ns-track-step' + (s.done ? ' is-done' : '') + (cur ? ' is-current' : '') + '"' +
        (cur ? ' aria-current="step"' : '') + '><span class="ns-track-dot" aria-hidden="true"></span>' +
        '<span class="ns-track-label">' + (i + 1) + '. ' + esc(s.label) + '</span> ' +
        '<span class="ns-track-status">' + esc(status) + '</span></li>';
    }).join('') + '</ol>';
  }
  function radios(name, options, checked, lettered) {
    return '<div class="choices ns-choices">' + options.map(function (o, i) {
      return '<label class="choice"><input type="radio" name="' + name + '" value="' + esc(o.id) + '"' +
        (checked === o.id ? ' checked' : '') + '> <span>' +
        (lettered ? '<span class="ns-letter">' + 'ABCDE'.charAt(i) + '.</span> ' : '') + esc(o.text) + '</span></label>';
    }).join('') + '</div>';
  }
  function optionText(it, id, lettered) {
    for (var i = 0; i < it.options.length; i++) {
      if (it.options[i].id === id) return (lettered ? 'ABCDE'.charAt(i) + '. ' : '') + it.options[i].text;
    }
    return '';
  }

  /* ---------- the learning path ---------- */
  function viewStart() {
    var b = state.baseline, p = state.post, n = data.scenarios.length, d = doneIds().length;
    var h = track(null) + heading('Your learning path');
    h += '<p class="ns-lede">Practise supervising AI agents in safe, fictional situations. There are no time limits: ' +
      'stop whenever you like, and pick up where you left off.</p>';
    if (DEMO && !b) {
      h += '<div class="ns-demo-cta"><div><h3>New to North Star?</h3><p>Try the ' + esc(DEMO.title) + ' first: ' +
        plural(DEMO.items.length, 'short scenario', 'short scenarios') + ', about ' + DEMO.minutes +
        ' minutes. It is not part of your learning path, and nothing is saved.</p></div>' +
        '<div class="ns-scn-act">' + navBtn('demo', 'Try the demonstration', 'ghost') + '</div></div>';
    }
    h += '<ol class="ns-steps">';

    // 1. Baseline
    var bText, bAct;
    if (b) {
      bText = 'Done: ' + b.correct + ' of ' + b.total + ' answered correctly. This is your starting point.';
      bAct = navBtn('baseline', 'See your answers', 'ghost');
    } else if (state.draft && state.draft.kind === 'baseline') {
      bText = 'In progress: question ' + (state.draft.i + 1) + ' of ' + A.baseline.items.length + '.';
      bAct = navBtn('baseline', 'Continue the baseline');
    } else {
      bText = plural(A.baseline.items.length, 'question', 'questions') + ', about ' + A.baseline.minutes +
        ' minutes. Your starting point, before any practice.';
      bAct = navBtn('baseline', 'Start the baseline');
    }
    h += step(1, A.baseline.title, b ? 'done' : 'open', bText, bAct);

    // 2. Scenarios
    var list = '<ul class="ns-scenarios">' + data.scenarios.map(function (s) {
      var r = state.scenarios[s.id];
      var going = state.run && state.run.id === s.id && !state.run.finished;
      var status = r && r.done ? 'Done: ' + plural(r.strong, 'strong choice', 'strong choices') + ' out of ' +
        plural(r.decisions, 'decision', 'decisions') + '.' : going ? 'In progress.' : 'Not started.';
      var act = '';
      if (b) act = navBtn(s.id, r && r.done ? 'Replay' : going ? 'Continue' : 'Start', r && r.done ? 'ghost' : 'primary');
      return '<li class="ns-scn"><div><h4>' + esc(s.title) + '</h4><p class="ns-meta">' +
        esc(moduleName(s.module)) + ' · about ' + s.minutes + ' minutes</p><p class="ns-status">' + esc(status) +
        '</p></div>' + (act ? '<div class="ns-scn-act">' + act + '</div>' : '') + '</li>';
    }).join('') + '</ul>';
    var sText = b ? 'Each puts you in a fictional situation with an AI agent and asks what you would do. ' + d + ' of ' + n + ' done.'
      : 'They open after the baseline assessment, so that it measures where you started.';
    h += step(2, 'Practice scenarios', d === n ? 'done' : (b ? 'open' : 'locked'), sText, '', list);

    // 3. Post-training assessment
    var pText, pAct = '';
    if (p) {
      pText = 'Done: ' + p.correct + ' of ' + p.total + ' answered correctly' +
        (b ? ', compared with ' + b.correct + ' of ' + b.total + ' at the start.' : '.');
      pAct = navBtn('post', 'See your results', 'ghost');
    } else if (opens('post')) {
      pText = plural(A.post.items.length, 'new question', 'new questions') + ' on the same modules, about ' + A.post.minutes + ' minutes.';
      pAct = navBtn('post', state.draft && state.draft.kind === 'post' ? 'Continue the assessment' : 'Start the assessment');
    } else {
      pText = 'Opens when you have finished all ' + n + ' scenarios.';
    }
    h += step(3, A.post.title, p ? 'done' : (opens('post') ? 'open' : 'locked'), pText, pAct);

    // 4. Record
    h += step(4, 'Your record of completion', p ? 'open' : 'locked',
      p ? 'Ready to print or save, with your name if you would like it on the record.' : 'Ready once you finish the post-training assessment.',
      p ? navBtn('record', 'View your record') : '');
    h += '</ol>';

    // Storage, the demonstration and clearing
    h += '<div class="ns-foot"><p class="small muted">' + (storageWorks
      ? 'Your progress is saved in this browser only. Nothing is sent to AUTONUITY.'
      : 'This browser is not saving your progress, so it will be lost when you leave this page. Nothing is sent to AUTONUITY.') + '</p>';
    if (DEMO && b) h += '<p class="small"><a class="text-link" href="#ns-demo">Try the ' + esc(DEMO.title) + ' demonstration</a></p>';
    if (hasProgress()) {
      h += '<button type="button" class="btn btn-ghost btn-sm" data-act="clear">Clear my progress</button>' +
        '<div class="ns-confirm" data-ns-confirm hidden><p id="ns-confirm-text"><b>Clear your progress?</b> This deletes your answers, ' +
        'choices and results from this browser, and cannot be undone.</p><div class="actions">' +
        '<button type="button" class="btn btn-primary btn-sm" data-act="clear-yes" aria-describedby="ns-confirm-text">Clear my progress</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="clear-no">Keep my progress</button></div></div>';
    }
    return h + '</div>';
  }
  function step(n, title, status, text, act, extra) {
    var label = { done: 'Done', open: '', locked: 'Not open yet' }[status];
    return '<li class="ns-step ns-step--' + status + '"><div class="ns-step-head"><span class="ns-step-n" aria-hidden="true">' + n +
      '</span><h3>' + esc(title) + '</h3>' + (label ? ' ' + chip(label, status === 'done' ? 'ok' : 'plan') : '') +
      '</div><p>' + esc(text) + '</p>' + (extra || '') + (act ? '<div class="actions">' + act + '</div>' : '') + '</li>';
  }

  /* ---------- the demonstration: four scenarios on one screen, then the key ---------- */
  function viewDemo() {
    var n = DEMO.items.length;
    var h = heading(DEMO.title, !demoResult) + '<p class="ns-meta">Interactive demonstration · ' +
      plural(n, 'scenario', 'scenarios') + ' · about ' + DEMO.minutes + ' minutes</p>';
    if (!demoResult) {
      h += '<p class="ns-lede">' + esc(DEMO.intro) + ' It is not part of your learning path, and nothing is saved.</p>' +
        '<form class="ns-form ns-demo" data-ns-form="demo" novalidate>' + DEMO.items.map(function (it, i) {
          return '<fieldset class="ns-demo-q" data-demo-q="' + esc(it.id) + '"><legend><span class="ns-demo-title">' +
            pad2(i + 1) + ' ' + esc(it.title) + '</span> <span class="ns-demo-prompt">' + esc(it.prompt) + '</span></legend>' +
            radios('ns-demo-' + it.id, it.options, null, true) + '</fieldset>';
        }).join('') + '<div class="ns-error-slot"></div><div class="actions">' +
        '<button type="submit" class="btn btn-primary">Check my answers</button></div></form>';
      return h + backLink();
    }
    var r = demoResult;
    h += '<p class="ns-score" tabindex="-1" data-ns-focus><b>' + r.correct + ' of ' + n + '</b> correct (' +
      Math.round(100 * r.correct / n) + '%).</p><h3>Answer key and explanatory feedback</h3><ol class="ns-answers">' +
      DEMO.items.map(function (it) {
        var mine = r.answers[it.id], right = mine === it.answer;
        return '<li><p class="ns-answer-q"><b>' + esc(it.title) + '.</b> ' + esc(it.prompt) + '</p><p><b>' +
          (right ? 'Correct.' : 'Not quite.') + '</b> You chose ' + esc(optionText(it, mine, true)) +
          (right ? '' : ' The answer: ' + esc(optionText(it, it.answer, true))) + '</p><p class="muted">' +
          esc(it.explanation) + '</p></li>';
      }).join('') + '</ol><p class="small muted">' + esc(P.notice) + '.</p><div class="actions">' +
      navBtn('start', state.baseline ? 'Back to your learning path' : 'Start your learning path') +
      '<button type="button" class="btn btn-ghost" data-act="demo-again">Try it again</button></div>';
    return h;
  }

  /* ---------- assessments ---------- */
  function viewAssessment(kind) {
    var a = A[kind];
    if (state[kind]) return viewResult(kind);
    if (!state.draft || state.draft.kind !== kind) { state.draft = { kind: kind, i: 0, answers: {} }; save(); }
    var dr = state.draft;
    var it = a.items[dr.i];
    var last = dr.i === a.items.length - 1;
    var h = track(kind) + heading(a.title, dr.i === 0);
    h += '<p class="ns-meta" id="ns-q-meta"' + (dr.i > 0 ? ' tabindex="-1" data-ns-focus' : '') + '>Question ' + (dr.i + 1) + ' of ' +
      a.items.length + ' · ' + esc(moduleName(it.module)) + '</p>';
    if (dr.i === 0) h += '<p class="ns-lede">' + esc(a.intro) + '</p>';
    h += '<form class="ns-form" data-ns-form="answer" novalidate><fieldset><legend>' + esc(it.prompt) + '</legend>' +
      radios('ns-answer', it.options, dr.answers[it.id]) + '</fieldset><div class="ns-error-slot"></div><div class="actions">' +
      '<button type="submit" class="btn btn-primary">' + (last ? 'Finish the assessment' : 'Next question') + '</button>' +
      (dr.i > 0 ? '<button type="button" class="btn btn-ghost" data-act="prev">Previous question</button>' : '') +
      '</div></form>';
    return h + backLink();
  }
  function score(kind, answers) {
    var a = A[kind], byModule = {}, correct = 0;
    a.items.forEach(function (it) {
      var ok = answers[it.id] === it.answer;
      if (ok) correct++;
      var t = byModule[it.module] || (byModule[it.module] = [0, 0]);
      t[0] += ok ? 1 : 0; t[1] += 1;
    });
    return { answers: answers, correct: correct, total: a.items.length, byModule: byModule, at: new Date().toISOString() };
  }
  function viewResult(kind) {
    var a = A[kind], r = state[kind], b = state.baseline;
    var h = track(kind) + heading(kind === 'baseline' ? 'Baseline complete' : 'Post-training assessment complete', true);
    h += '<p class="ns-score"><b>' + r.correct + ' of ' + r.total + '</b> answered correctly.</p>';
    if (kind === 'post' && b) {
      h += '<div class="table-wrap"><table class="data-table ns-table"><caption>Before and after, by module</caption>' +
        '<thead><tr><th scope="col">Module</th><th scope="col">Baseline</th><th scope="col">Post-training</th></tr></thead><tbody>' +
        data.modules.map(function (m) {
          var x = b.byModule[m.id], y = r.byModule[m.id];
          if (!x && !y) return '';
          return '<tr><th scope="row">' + esc(m.number + ' ' + m.title) + '</th><td>' + (x ? x[0] + ' of ' + x[1] : 'None') + '</td><td>' +
            (y ? y[0] + ' of ' + y[1] : 'None') + '</td></tr>';
        }).join('') + '<tr class="ns-total"><th scope="row">All modules</th><td>' + b.correct + ' of ' + b.total + '</td><td>' +
        r.correct + ' of ' + r.total + '</td></tr></tbody></table></div>' +
        '<p class="small muted">Two short sets of questions are not a precise measure. Use them as a sign of what changed, and of what to practise next.</p>';
    } else {
      h += '<ul class="ns-modules">' + data.modules.map(function (m) {
        var x = r.byModule[m.id];
        return x ? '<li><b>' + esc(m.number + ' ' + m.title) + ':</b> ' + x[0] + ' of ' + x[1] + '</li>' : '';
      }).join('') + '</ul>';
    }
    h += '<h3>The answers</h3><ol class="ns-answers">' + a.items.map(function (it) {
      var mine = r.answers[it.id], right = mine === it.answer;
      return '<li><p class="ns-answer-q">' + esc(it.prompt) + '</p><p><b>' + (right ? 'Correct.' : 'Not quite.') + '</b> You answered: ' +
        esc(optionText(it, mine) || 'no answer') + (right ? '' : ' The best answer: ' + esc(optionText(it, it.answer))) + '</p><p class="muted">' +
        esc(it.explanation) + '</p></li>';
    }).join('') + '</ol>';
    if (kind === 'baseline') {
      var nx = nextScenario();
      h += '<div class="actions">' + (nx ? navBtn(nx, 'Start the first scenario') : navBtn('start', 'Back to your learning path')) + '</div>';
    } else {
      h += '<div class="actions">' + navBtn('record', 'View your record') + '</div>';
    }
    return h + backLink();
  }

  /* ---------- scenarios ---------- */
  function viewScenario(id) {
    var s = SCEN[id];
    var run = state.run && state.run.id === id ? state.run : null;
    if (!run) { run = state.run = { id: id, node: s.start, path: [], pending: null }; save(); }
    var node = s.nodes[run.node];
    var fresh = !run.path.length && !run.pending;
    var h = track('scenarios') + heading(s.title, fresh);
    h += '<p class="ns-meta">' + chip(moduleName(s.module), 'plan') + ' <span>Practice scenario · about ' + s.minutes +
      ' minutes · fictional</span></p><p class="ns-role"><b>Your role.</b> ' + esc(s.role) + '</p>';
    if (node.end) return h + viewEnd(s, run, node) + backLink();
    if (run.pending) return h + viewFeedback(s, run, node) + backLink();
    h += '<div class="ns-decision"><h3' + (fresh ? '' : ' tabindex="-1" data-ns-focus') + '>Decision ' + (run.path.length + 1) +
      '</h3><p class="ns-situation">' + esc(node.situation) + '</p>';
    if (node.log && node.log.length) {
      h += '<div class="ns-log-wrap"><h4 id="ns-log-' + esc(run.node) + '">Activity log</h4><ol class="ns-log" aria-labelledby="ns-log-' +
        esc(run.node) + '">' + node.log.map(function (e) {
          return '<li><span class="ns-log-time">' + esc(e.time) + '</span> <span class="ns-log-actor">' + esc(e.actor) +
            '</span> <span class="ns-log-text">' + esc(e.text) + '</span></li>';
        }).join('') + '</ol></div>';
    }
    h += '<form class="ns-form" data-ns-form="choice" novalidate><fieldset><legend>' + esc(node.question) + '</legend>' +
      radios('ns-choice', node.choices, null) + '</fieldset><div class="ns-error-slot"></div><div class="actions">' +
      '<button type="submit" class="btn btn-primary">Choose this action</button></div></form></div>';
    return h + backLink();
  }
  function findChoice(node, id) {
    for (var i = 0; i < node.choices.length; i++) if (node.choices[i].id === id) return node.choices[i];
    return null;
  }
  function viewFeedback(s, run, node) {
    var c = findChoice(node, run.pending);
    var q = QUALITY[c.quality];
    return '<div class="ns-feedback ns-feedback--' + q.cls + '"><h3 tabindex="-1" data-ns-focus>' + esc(q.label) + '</h3>' +
      '<p class="ns-you"><span class="ns-you-k">You chose:</span> ' + esc(c.text) + '</p><p>' + esc(c.feedback) + '</p>' +
      '<div class="actions"><button type="button" class="btn btn-primary" data-act="continue">Continue</button></div></div>';
  }
  function viewEnd(s, run, node) {
    var strong = run.path.filter(function (x) { return x.quality === 'best'; }).length;
    var first = state.scenarios[s.id];
    var replay = first && first.at !== run.finishedAt;
    var nx = nextScenario(s.id);
    var h = '<div class="ns-end"><h3 tabindex="-1" data-ns-focus>' + esc(node.outcome || 'Scenario complete.') + '</h3>' +
      '<p class="ns-score">You made <b>' + plural(strong, 'strong choice', 'strong choices') + '</b> out of ' +
      plural(run.path.length, 'decision', 'decisions') + '.</p>' +
      (replay ? '<p class="small muted">This was a replay. Your first run is kept as your result: ' +
        plural(first.strong, 'strong choice', 'strong choices') + ' out of ' + plural(first.decisions, 'decision', 'decisions') + '.</p>' : '') +
      '<h4>What to take away</h4><ul class="ticks">' + node.debrief.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ul>' +
      '<div class="actions">';
    if (nx) h += navBtn(nx, 'Next scenario');
    else if (!state.post) h += navBtn('post', 'Start the post-training assessment');
    else h += navBtn('record', 'View your record');
    h += '<button type="button" class="btn btn-ghost" data-act="replay">Replay this scenario</button></div></div>';
    return h;
  }

  /* ---------- the record of completion ---------- */
  function viewRecord() {
    var b = state.baseline, p = state.post;
    var h = track('record') + heading('Your record of completion', true);
    h += '<p class="ns-lede">Add your name if you would like it on the record. It stays in this browser, like the rest of your progress.</p>' +
      '<div class="field ns-name"><label for="ns-name">Name on your record <span class="req">(optional)</span></label>' +
      '<input class="input" id="ns-name" type="text" autocomplete="name" maxlength="80" value="' + esc(state.name) + '"></div>';
    h += '<article class="ns-record" aria-labelledby="ns-record-title"><p class="ns-record-kicker">AUTONUITY · Academy</p>' +
      '<h3 id="ns-record-title">Record of completion</h3><p class="ns-record-name" data-ns-name>' + esc(state.name || 'Learner') + '</p>' +
      '<p>completed the learning activities of <b>' + esc(P.title) + '</b>, the ' + esc(P.subtitle) + ': the baseline assessment, ' +
      plural(data.scenarios.length, 'practice scenario', 'practice scenarios') + ' and the post-training assessment.</p>' +
      '<dl class="kv"><div><dt>Completed</dt><dd>' + esc(longDate(p.at)) + '</dd></div>' +
      '<div><dt>Baseline</dt><dd>' + b.correct + ' of ' + b.total + ' correct</dd></div>' +
      '<div><dt>Post-training</dt><dd>' + p.correct + ' of ' + p.total + ' correct</dd></div>' +
      '<div><dt>Scenarios</dt><dd>' + data.scenarios.map(function (s) { return esc(s.title); }).join('; ') + '</dd></div>' +
      '<div><dt>Programme</dt><dd>' + esc(P.title) + ', version ' + esc(P.version) + '</dd></div></dl>' +
      '<p class="ns-record-note">This record shows that the learning activities were completed in this browser. North Star is an ' +
      'educational prototype: this is not a professional certification or a qualification, and AUTONUITY has not checked it.' +
      (P.status === 'sample' ? ' Completed with sample content, written to test the simulator.' : '') + '</p></article>';
    h += '<div class="actions"><button type="button" class="btn btn-primary" data-act="print">Print or save as PDF</button>' +
      navBtn('start', 'Back to your learning path', 'ghost') + '</div>';
    return h;
  }

  /* ---------- rendering and addresses ---------- */
  var VIEWS = { start: 1, demo: 1, baseline: 1, post: 1, record: 1 };
  function viewOf(hash) {
    var v = String(hash || '').replace(/^#/, '');
    if (v === '') return 'start';
    if (v.indexOf('ns-') !== 0) return null;          // the page's own anchors, such as the skip link
    v = v.slice(3);
    return VIEWS[v] || SCEN[v] ? v : 'start';
  }
  function render(view, focus) {
    var html;
    if (view === 'baseline' || view === 'post') html = viewAssessment(view);
    else if (view === 'demo') html = viewDemo();
    else if (view === 'record') html = viewRecord();
    else if (SCEN[view]) html = viewScenario(view);
    else html = viewStart();
    rootEl.innerHTML = html;
    shell.setAttribute('data-view', SCEN[view] ? 'scenario' : view);
    if (focus) {
      var target = rootEl.querySelector('[data-ns-focus]') || rootEl.querySelector('h2');
      if (target) target.focus();
    }
  }
  function route(focus) {
    var view = viewOf(window.location.hash);
    if (view === null) return;
    if (!opens(view)) {
      render('start', focus);
      say(SCEN[view] ? 'The scenarios open after the baseline assessment.' : 'That step is not open yet.');
      return;
    }
    render(view, focus);
  }
  window.addEventListener('hashchange', function () { route(true); });

  /* ---------- answers, choices and buttons ---------- */
  function showError(form, text, fieldsets) {
    var slot = form.querySelector('.ns-error-slot');
    slot.innerHTML = '<p class="ns-error" id="ns-error" role="alert">' + esc(text) + '</p>';
    var sets = fieldsets || [form.querySelector('fieldset')];
    sets.forEach(function (fs) { fs.setAttribute('aria-describedby', 'ns-error'); });
    var first = sets[0] && sets[0].querySelector('input[type=radio]');
    if (first) first.focus();
  }
  function submitDemo(form) {
    var answers = {}, missing = [], missingSets = [];
    DEMO.items.forEach(function (it, i) {
      var fs = form.querySelector('[data-demo-q="' + it.id + '"]');
      var checked = fs.querySelector('input[type=radio]:checked');
      fs.removeAttribute('aria-describedby');
      if (checked) answers[it.id] = checked.value;
      else { missing.push(pad2(i + 1) + ' ' + it.title); missingSets.push(fs); }
    });
    if (missing.length) {
      showError(form, 'Choose an answer for every scenario to check your answers. Not answered yet: ' + missing.join(', ') + '.', missingSets);
      return;
    }
    var correct = DEMO.items.filter(function (it) { return answers[it.id] === it.answer; }).length;
    demoResult = { answers: answers, correct: correct };
    render('demo', true);
  }
  rootEl.addEventListener('submit', function (ev) {
    var form = ev.target.closest('[data-ns-form]');
    if (!form) return;
    ev.preventDefault();
    var kind = form.getAttribute('data-ns-form');
    if (kind === 'demo') { submitDemo(form); return; }
    var checked = form.querySelector('input[type=radio]:checked');
    if (!checked) { showError(form, kind === 'answer' ? 'Choose an answer to continue.' : 'Choose an action to continue.'); return; }
    if (kind === 'answer') {
      var dr = state.draft, a = A[dr.kind];
      dr.answers[a.items[dr.i].id] = checked.value;
      if (dr.i < a.items.length - 1) { dr.i++; save(); render(dr.kind, true); return; }
      state[dr.kind] = score(dr.kind, dr.answers);
      var done = dr.kind;
      state.draft = null;
      save();
      render(done, true);
      return;
    }
    var run = state.run, s = SCEN[run.id], node = s.nodes[run.node];
    var c = findChoice(node, checked.value);
    if (!c) return;
    run.path.push({ node: run.node, choice: c.id, quality: c.quality });
    run.pending = c.id;
    save();
    render(run.id, true);
  });
  rootEl.addEventListener('input', function (ev) {
    if (ev.target.id !== 'ns-name') return;
    state.name = ev.target.value.slice(0, 80);
    var out = rootEl.querySelector('[data-ns-name]');
    if (out) out.textContent = state.name || 'Learner';
    save();
  });
  rootEl.addEventListener('click', function (ev) {
    var btn = ev.target.closest('[data-act]');
    if (!btn) return;
    var act = btn.getAttribute('data-act');
    if (act === 'prev' && state.draft && state.draft.i > 0) {
      state.draft.i--; save(); render(state.draft.kind, true);
    } else if (act === 'continue' && state.run && state.run.pending) {
      var run = state.run, s = SCEN[run.id], c = findChoice(s.nodes[run.node], run.pending);
      run.node = c.next; run.pending = null;
      if (s.nodes[run.node].end) {
        var strong = run.path.filter(function (x) { return x.quality === 'best'; }).length;
        var total = run.path.reduce(function (n, x) { return n + QUALITY[x.quality].score; }, 0);
        run.finished = true;
        run.finishedAt = new Date().toISOString();
        if (!(state.scenarios[s.id] && state.scenarios[s.id].done)) {
          state.scenarios[s.id] = { done: true, strong: strong, decisions: run.path.length,
            score: Math.round(100 * total / run.path.length) / 100, path: run.path, at: run.finishedAt };
        }
      }
      save();
      render(run.id, true);
    } else if (act === 'replay' && state.run) {
      var id = state.run.id;
      state.run = null; save(); render(id, true);
      say('Replaying from the beginning. Your first result is kept.');
    } else if (act === 'demo-again') {
      demoResult = null; render('demo', true);
    } else if (act === 'clear') {
      var box = rootEl.querySelector('[data-ns-confirm]');
      if (box) { box.hidden = false; btn.hidden = true; box.querySelector('[data-act="clear-no"]').focus(); }
    } else if (act === 'clear-no') {
      var conf = rootEl.querySelector('[data-ns-confirm]'), clr = rootEl.querySelector('[data-act="clear"]');
      if (conf) conf.hidden = true;
      if (clr) { clr.hidden = false; clr.focus(); }
    } else if (act === 'clear-yes') {
      state = blank();
      try { window.localStorage.removeItem(KEY); } catch (e) { /* nothing was stored */ }
      if (window.location.hash && window.location.hash !== '#ns-start') {
        window.history.replaceState(null, '', window.location.pathname + window.location.search + '#ns-start');
      }
      render('start', true);
      say('Your progress has been cleared from this browser.');
    } else if (act === 'print') {
      doc.documentElement.classList.add('ns-printing');
      window.print();
    }
  });
  window.addEventListener('afterprint', function () { doc.documentElement.classList.remove('ns-printing'); });

  route(false);
})();
