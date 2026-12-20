/* North Star: a free simulation, "What if a scam call sounds like family?" (the founder's brief, Wed Dec 16, 2026).
   A fictional call with decisions, feedback on every choice, a chance to try a decision again and a short summary.
   It keeps nothing: the choices live in this page only and are never sent. The two display options (larger text and
   higher contrast) are remembered in this browser. The text version on the page works without this script. */
(function () {
  'use strict';
  var doc = document;
  var shell = doc.querySelector('[data-ns-try]');
  var dataEl = doc.getElementById('ns-try-data');
  if (!shell || !dataEl) return;
  var data;
  try { data = JSON.parse(dataEl.textContent); } catch (e) { return; }
  var S = data.scenario;
  var rootEl = shell.querySelector('[data-ns-try-root]');
  var liveEl = shell.querySelector('[data-ns-live]');
  if (!S || !rootEl) return;

  var QUALITY = {
    best: { label: 'Strong choice', cls: 'ok' },
    acceptable: { label: 'Acceptable, with risks', cls: 'mid' },
    unsafe: { label: 'Unsafe choice', cls: 'risk' }
  };
  var DISPLAY_KEY = 'eai-ns-display';
  var run = null;      // { node, path: [{ node, choice, quality }], pending }
  var acted = false;   // focus moves only after the learner acts, never on page load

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
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function findChoice(node, id) {
    for (var i = 0; i < node.choices.length; i++) if (node.choices[i].id === id) return node.choices[i];
    return null;
  }

  /* ---------- display options: larger text and higher contrast ---------- */
  var opts = { large: false, contrast: false };
  try {
    var saved = JSON.parse(window.localStorage.getItem(DISPLAY_KEY) || '{}');
    opts.large = saved.large === true;
    opts.contrast = saved.contrast === true;
  } catch (e) { /* nothing stored, or storage is blocked */ }
  function applyDisplay() {
    shell.classList.toggle('ns--large', opts.large);
    shell.classList.toggle('ns--contrast', opts.contrast);
    var btns = shell.querySelectorAll('[data-ns-opt]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-pressed', opts[btns[i].getAttribute('data-ns-opt')] ? 'true' : 'false');
    }
  }
  shell.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-ns-opt]');
    if (!b) return;
    var k = b.getAttribute('data-ns-opt');
    opts[k] = !opts[k];
    try { window.localStorage.setItem(DISPLAY_KEY, JSON.stringify(opts)); } catch (e) { /* not remembered */ }
    applyDisplay();
    say((k === 'large' ? 'Larger text ' : 'Higher contrast ') + (opts[k] ? 'on.' : 'off.'));
  });

  /* ---------- views ---------- */
  function title(text) { return '<h2 id="ns-try-title" tabindex="-1" data-ns-focus>' + esc(text) + '</h2>'; }
  function stepLabel() {
    return 'Decision ' + (run.path.length + (run.pending ? 0 : 1)) + ': ' + S.nodes[run.node].label;
  }
  function callBox(node) {
    if (!node.call || !node.call.length) return '';
    var id = 'ns-call-' + esc(run.node);
    return '<div class="ns-log-wrap"><h3 id="' + id + '">' + esc(data.call_heading) + '</h3>' +
      '<ol class="ns-call" aria-labelledby="' + id + '">' + node.call.map(function (l) {
        return '<li><span class="ns-call-who">' + esc(l.who) + '</span> <span class="ns-call-says">' + esc(l.says) +
          '</span></li>';
      }).join('') + '</ol></div>';
  }
  function radios(choices) {
    return '<div class="choices ns-choices">' + choices.map(function (c) {
      return '<label class="choice"><input type="radio" name="ns-choice" value="' + esc(c.id) + '"> <span>' +
        esc(c.text) + '</span></label>';
    }).join('') + '</div>';
  }
  function viewIntro() {
    return title(data.intro_title) +
      '<p class="ns-meta"><span class="chip chip--plan">' + esc(data.programme_label) + '</span> <span>' +
      esc(data.meta) + '</span></p>' +
      '<p class="ns-role"><b>Your role.</b> ' + esc(S.role) + '</p>' +
      '<p class="ns-lede">' + esc(data.intro) + '</p>' +
      '<div class="actions"><button type="button" class="btn btn-primary" data-act="start">Start the simulation</button></div>';
  }
  function viewDecision() {
    var node = S.nodes[run.node];
    return '<div class="ns-decision">' + title(stepLabel()) +
      '<p class="ns-situation">' + esc(node.situation) + '</p>' + callBox(node) +
      '<form class="ns-form" novalidate><fieldset><legend>' + esc(node.question) + '</legend>' + radios(node.choices) +
      '</fieldset><div class="ns-error-slot"></div><div class="actions">' +
      '<button type="submit" class="btn btn-primary">Choose this action</button></div></form></div>';
  }
  function viewFeedback() {
    var c = findChoice(S.nodes[run.node], run.pending);
    var q = QUALITY[c.quality];
    return '<p class="ns-step-k">' + esc(stepLabel()) + '</p>' +
      '<div class="ns-feedback ns-feedback--' + q.cls + '">' + title(q.label) +
      '<p class="ns-you"><span class="ns-you-k">You chose:</span> ' + esc(c.text) + '</p><p>' + esc(c.feedback) + '</p>' +
      '<div class="actions"><button type="button" class="btn btn-primary" data-act="continue">Continue</button>' +
      (c.quality !== 'best' ? '<button type="button" class="btn btn-ghost" data-act="retry">Try this decision again</button>' : '') +
      '</div></div>';
  }
  function viewEnd() {
    var node = S.nodes[run.node];
    var strong = run.path.filter(function (x) { return x.quality === 'best'; }).length;
    var h = title(node.outcome || 'Simulation complete') +
      '<p class="ns-score">You made <b>' + plural(strong, 'strong choice', 'strong choices') + '</b> out of ' +
      plural(run.path.length, 'decision', 'decisions') + '.</p>';
    h += '<h3>Your decisions</h3><ol class="ns-summary">' + run.path.map(function (x, i) {
      var n = S.nodes[x.node], c = findChoice(n, x.choice), q = QUALITY[x.quality];
      return '<li class="is-' + q.cls + '"><b>Decision ' + (i + 1) + ': ' + esc(n.label) + '.</b> ' + esc(c.text) +
        ' <span class="ns-q ns-q--' + q.cls + '">' + esc(q.label) + '.</span></li>';
    }).join('') + '</ol>';
    h += '<h3>What to take away</h3><ul class="ticks">' + node.debrief.map(function (d) {
      return '<li>' + esc(d) + '</li>';
    }).join('') + '</ul>';
    if (data.help && data.help.length) {
      h += '<div class="ns-help"><h3>' + esc(data.help_title) + '</h3><ul>' + data.help.map(function (x) {
        return '<li><b>' + esc(x.label) + ':</b> <a href="tel:' + esc(x.tel) + '">' + esc(x.number) + '</a></li>';
      }).join('') + '</ul>' + (data.help_note ? '<p>' + esc(data.help_note) + '</p>' : '') + '</div>';
    }
    h += '<div class="actions"><button type="button" class="btn btn-primary" data-act="restart">Start again</button>' +
      (data.after || []).map(function (a) {
        return '<a class="btn ' + (a.kind === 'ghost' ? 'btn-ghost' : 'btn-line') + '" href="' + esc(a.href) + '">' +
          esc(a.label) + '</a>';
      }).join('') + '</div>';
    return h;
  }
  function render() {
    var view = !run ? 'intro' : run.pending ? 'feedback' : S.nodes[run.node].end ? 'end' : 'decision';
    rootEl.innerHTML = view === 'intro' ? viewIntro() : view === 'feedback' ? viewFeedback() :
      view === 'end' ? viewEnd() : viewDecision();
    shell.setAttribute('data-view', view);
    if (acted) {
      var t = rootEl.querySelector('[data-ns-focus]');
      if (t) t.focus();
    }
  }

  /* ---------- choices and buttons ---------- */
  rootEl.addEventListener('submit', function (ev) {
    var form = ev.target.closest('form');
    if (!form || !run) return;
    ev.preventDefault();
    acted = true;
    var checked = form.querySelector('input[type=radio]:checked');
    if (!checked) {
      var slot = form.querySelector('.ns-error-slot');
      slot.innerHTML = '<p class="ns-error" id="ns-error" role="alert">Choose an action to continue.</p>';
      var fs = form.querySelector('fieldset');
      fs.setAttribute('aria-describedby', 'ns-error');
      var first = fs.querySelector('input[type=radio]');
      if (first) first.focus();
      return;
    }
    var c = findChoice(S.nodes[run.node], checked.value);
    if (!c) return;
    run.path.push({ node: run.node, choice: c.id, quality: c.quality });
    run.pending = c.id;
    render();
  });
  rootEl.addEventListener('click', function (ev) {
    var btn = ev.target.closest('[data-act]');
    if (!btn) return;
    acted = true;
    var act = btn.getAttribute('data-act');
    if (act === 'start' || act === 'restart') {
      run = { node: S.start, path: [], pending: null };
      render();
      if (act === 'restart') say('Starting again from the beginning.');
    } else if (act === 'continue' && run && run.pending) {
      var c = findChoice(S.nodes[run.node], run.pending);
      run.node = c.next;
      run.pending = null;
      render();
    } else if (act === 'retry' && run && run.pending) {
      run.path.pop();
      run.pending = null;
      render();
    }
  });

  applyDisplay();
  render();
})();
