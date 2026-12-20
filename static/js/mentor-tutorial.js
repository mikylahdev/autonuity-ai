// AUTONUITY Mentor: Show Me How in the browser (founder directive, Dec 18, 2026; docs/36).
// It shows only what the server says (/api/academy/mentor/...): the plan, the learner's tutorials, the video's real
// job state and the allowance. Nothing here can make, count or grant a video. A question typed in the home page's
// box or on Mentor's page is read from this tab's sessionStorage (the same key as gateway.js and mentor.js), matched
// here, on this device, and never sent: it never goes into an address. Every word comes from the page (#smh-words) and every text is set
// with textContent.
const API = '/api/academy';
const root = document.querySelector('[data-smh]');
const wordsEl = document.getElementById('smh-words');

const QUESTION_KEY = 'autonuity.mentor.draft';
let W = {};
let status;
let app;

function t(key, vars = {}) {
  return String(W[key] || '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

function el(tag, attrs = {}, text = '') {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    node.setAttribute(k, v === true ? '' : v);
  }
  if (text) node.textContent = text;
  return node;
}

function button(label, cls = 'btn btn-ghost btn-sm', attrs = {}) {
  return el('button', { type: 'button', class: cls, ...attrs }, label);
}

async function call(method, path, body) {
  const init = { method, credentials: 'same-origin', headers: {} };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const res = await fetch(API + path, init);
  let data = null;
  try {
    data = await res.json();
  } catch (err) {
    data = null;
  }
  return { status: res.status, data: data || {} };
}

function requestId() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return 'v' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function longDate(isoText, withTime = true) {
  try {
    const opts = withTime ? { dateStyle: 'long', timeStyle: 'short' } : { dateStyle: 'long' };
    return new Intl.DateTimeFormat(undefined, opts).format(new Date(isoText));
  } catch (err) {
    return isoText;
  }
}

function say(text) {
  status.textContent = text || '';
}

function focusFirst(node) {
  const h = node.querySelector('h2, h3');
  if (h) {
    h.setAttribute('tabindex', '-1');
    h.focus();
  }
}

// ------------------------------------------------------------------------------------------------ start
async function init() {
  try {
    W = JSON.parse(wordsEl.textContent);
  } catch (err) {
    return;
  }
  status = root.querySelector('[data-smh-status]');
  app = root.querySelector('[data-smh-app]');
  const list = await call('GET', '/mentor/tutorials').catch(() => null);
  // The Academy's server isn't open here (or can't be reached): the page keeps its closed message.
  if (!list || list.status !== 200) return;
  app.hidden = false;
  say('');
  const tutorials = list.data.tutorials || [];
  if (!tutorials.length) {
    say(t('none'));
    return;
  }
  const params = new URLSearchParams(location.search);
  if (params.get('session')) return openSession(params.get('session'));
  let question = '';
  try {
    question = sessionStorage.getItem(QUESTION_KEY) || '';
  } catch (err) {
    question = '';
  }
  home(tutorials, question);
}

async function home(tutorials, question) {
  app.replaceChildren();
  const usage = await call('GET', '/mentor/video-usage');
  if (usage.status === 401) return signIn();
  const mine = await call('GET', '/mentor/tutorial-sessions');
  if (mine.status === 200 && mine.data.sessions.length) app.append(myTutorials(mine.data, tutorials, question));
  app.append(chooser(tutorials, question));
}

function signIn() {
  const box = el('div', { class: 'smh-panel' });
  box.append(el('p', {}, t('signin')));
  box.append(el('a', { class: 'btn btn-primary', href: W.signin_href }, t('signin_link')));
  app.replaceChildren(box);
}

function myTutorials(data, tutorials, question) {
  const box = el('section', { class: 'smh-panel smh-mine', 'aria-labelledby': 'smh-mine-h' });
  box.append(el('h2', { id: 'smh-mine-h' }, t('mine')));
  box.append(el('p', { class: 'smh-quiet' }, t('mine_note', { days: data.retention_days })));
  const ul = el('ul', { class: 'smh-mine-list' });
  for (const s of data.sessions) {
    const li = el('li');
    const text = el('div');
    text.append(el('strong', {}, s.title));
    text.append(el('span', {}, `${s.context_words.join(' · ')} · ${longDate(s.created_at, false)}`));
    const open = button(t('open'), 'btn btn-ghost btn-sm');
    open.addEventListener('click', () => openSession(s.id));
    const del = button(t('delete'), 'btn btn-ghost btn-sm smh-danger');
    del.addEventListener('click', () => askFirst(del, t('delete_confirm'), t('delete_yes'), async () => {
      const r = await call('DELETE', `/mentor/tutorial-sessions/${s.id}`);
      say(r.status === 200 ? t('deleted') : r.data.message || t('error'));
      if (r.status === 200) home(tutorials, question);
      return r.status === 200;
    }));
    li.append(text, el('div', { class: 'smh-row' }));
    li.lastChild.append(open, del);
    ul.append(li);
  }
  box.append(ul);
  return box;
}

/** Suggests a tutorial from the learner's own words, on this device only. */
function suggest(tutorials, question) {
  const q = ` ${question.toLowerCase()} `;
  let best = null;
  let bestScore = 0;
  for (const tu of tutorials) {
    const score = tu.keywords.filter((k) => q.includes(k.toLowerCase())).length;
    if (score > bestScore) {
      best = tu;
      bestScore = score;
    }
  }
  return bestScore >= 2 ? best : null;
}

function chooser(tutorials, question) {
  const box = el('section', { class: 'smh-panel', 'aria-labelledby': 'smh-choose-h' });
  if (question) {
    const asked = el('div', { class: 'smh-asked' });
    asked.append(el('p', { class: 'smh-quiet' }, t('you_asked')));
    asked.append(el('blockquote', {}, question.slice(0, 500)));
    asked.append(el('p', { class: 'smh-quiet' }, t('you_asked_note')));
    box.append(asked);
  }
  const hint = question ? suggest(tutorials, question) : null;
  box.append(el('h2', { id: 'smh-choose-h' }, hint ? t('suggest') : t('choose')));
  box.append(el('p', { class: 'smh-quiet' }, t('choose_note')));
  const ul = el('ul', { class: 'smh-choices' });
  for (const tu of hint ? [hint, ...tutorials.filter((x) => x !== hint)] : tutorials) {
    const li = el('li', { class: 'smh-choice' });
    li.append(el('h3', {}, tu.title));
    li.append(el('p', {}, tu.question));
    const meta = el('p', { class: 'smh-quiet' }, `${tu.audience} · ${tu.minutes} min`);
    if (tu.status !== 'approved') meta.append(' · ', el('span', { class: 'chip chip--draft' }, t('draft')));
    li.append(meta);
    const go = button(t('pick'), 'btn btn-primary btn-sm');
    go.addEventListener('click', () => intake(tu.id));
    li.append(go);
    ul.append(li);
  }
  box.append(ul);
  const not = el('p', { class: 'smh-quiet' }, t('not_listed') + ' ');
  not.append(el('a', { href: W.not_listed_href }, t('not_listed_link')));
  box.append(not);
  return box;
}

async function ensureStarted() {
  const u = await call('GET', '/mentor/usage');
  if (u.status === 200 && u.data.usage && u.data.usage.started) return true;
  return new Promise((resolve) => {
    const box = el('div', { class: 'smh-panel' });
    const id = 'smh-age';
    const label = el('label', { class: 'smh-check', for: id });
    const box2 = el('input', { type: 'checkbox', id });
    label.append(box2, ' ', t('age'));
    const go = button(t('start'), 'btn btn-primary');
    const note = el('p', { class: 'smh-quiet' }, t('age_note'));
    go.addEventListener('click', async () => {
      if (!box2.checked) return say(t('age_needed'));
      const r = await call('POST', '/mentor/start', { adult: true });
      if (r.status !== 200) return say(r.data.message || t('error'));
      say('');
      resolve(true);
    });
    box.append(label, note, go);
    app.replaceChildren(box);
    box2.focus();
  });
}

async function intake(tutorialId) {
  if (!(await ensureStarted())) return;
  const r = await call('GET', `/mentor/tutorials/${tutorialId}`);
  if (r.status !== 200) return say(r.data.message || t('error'));
  const tu = r.data.tutorial;
  const form = el('form', { class: 'smh-panel smh-intake', novalidate: true });
  form.append(el('h2', {}, t('intake_title')));
  form.append(el('p', { class: 'smh-quiet' }, t('intake_note')));
  for (const q of tu.intake) {
    const fs = el('fieldset', { class: 'smh-q' });
    fs.append(el('legend', {}, q.question));
    fs.append(el('p', { class: 'smh-quiet' }, q.why));
    for (const o of q.options) {
      const id = `smh-${q.id}-${o.id}`;
      const lab = el('label', { class: 'smh-option', for: id });
      lab.append(el('input', { type: 'radio', name: q.id, value: o.id, id, required: true }), ' ', o.label);
      fs.append(lab);
    }
    form.append(fs);
  }
  const submit = el('button', { type: 'submit', class: 'btn btn-primary' }, t('intake_submit'));
  form.append(submit);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const context = {};
    for (const q of tu.intake) {
      const v = form.querySelector(`input[name="${q.id}"]:checked`);
      if (!v) {
        say(t('intake_needed'));
        form.querySelector(`input[name="${q.id}"]`).focus();
        return;
      }
      context[q.id] = v.value;
    }
    submit.disabled = true;
    say(t('preparing'));
    const s = await call('POST', '/mentor/tutorial-sessions', { tutorial: tu.id, context });
    submit.disabled = false;
    if (s.status !== 201) return say(s.data.message || t('error'));
    say('');
    workspace(s.data.session, 'explain');
  });
  app.replaceChildren(form);
  focusFirst(form);
}

async function openSession(id) {
  const r = await call('GET', `/mentor/tutorial-sessions/${id}`);
  if (r.status === 401) return signIn();
  if (r.status !== 200) {
    say(r.data.message || t('error'));
    const list = await call('GET', '/mentor/tutorials');
    return home(list.data.tutorials || [], '');
  }
  workspace(r.data.session, r.data.session.job ? 'show' : 'explain');
}

// ------------------------------------------------------------------------------------------------ the workspace
let poller = null;

function workspace(session, mode) {
  clearTimeout(poller);
  history.replaceState(null, '', `?session=${encodeURIComponent(session.id)}`);
  const wrap = el('div', { class: 'smh-work' });
  const head = el('header', { class: 'smh-head' });
  head.append(el('h2', {}, session.title));
  const chips = el('p', { class: 'smh-chips' });
  chips.append(el('span', { class: 'smh-quiet' }, `${t('made_for')}: `));
  for (const w of session.context_words) chips.append(el('span', { class: 'chip chip--plain' }, w));
  head.append(chips);
  const meta = el('p', { class: 'smh-quiet' }, t('version', { v: session.plan_version }));
  if (session.status !== 'approved') meta.append(' · ', el('span', { class: 'chip chip--draft' }, t('draft')));
  head.append(meta);
  if (!session.plan_current) head.append(el('p', { class: 'smh-warn' }, t('outdated')));
  wrap.append(head);

  const tabs = el('div', { class: 'smh-tabs', role: 'tablist', 'aria-label': session.title });
  const panel = el('div', { class: 'smh-panel smh-mode', role: 'tabpanel', tabindex: '-1' });
  const modes = [['explain', t('tab_explain')], ['show', t('tab_show')], ['walk', t('tab_walk')]];
  const tabEls = modes.map(([id, label]) => {
    const b = el('button', { type: 'button', role: 'tab', id: `smh-tab-${id}`, class: 'smh-tab', 'aria-controls': 'smh-mode-panel' }, label);
    b.addEventListener('click', () => select(id, true));
    b.addEventListener('keydown', (e) => {
      const i = modes.findIndex((m) => m[0] === id);
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const next = modes[(i + (e.key === 'ArrowRight' ? 1 : modes.length - 1)) % modes.length][0];
        select(next, false);
        document.getElementById(`smh-tab-${next}`).focus();
      }
    });
    tabs.append(b);
    return b;
  });
  panel.id = 'smh-mode-panel';

  const side = el('aside', { class: 'smh-panel smh-steps', 'aria-labelledby': 'smh-steps-h' });
  side.append(el('h3', { id: 'smh-steps-h' }, t('steps_title')));
  const ol = el('ol');
  session.steps.forEach((s) => ol.append(el('li', { 'data-step': s.id }, s.title)));
  side.append(ol);

  const grid = el('div', { class: 'smh-grid' });
  const main = el('div', { class: 'smh-main' });
  main.append(tabs, panel);
  grid.append(main, side);
  wrap.append(grid);
  wrap.append(footer(session));
  app.replaceChildren(wrap);

  function select(id, move) {
    clearTimeout(poller);
    tabEls.forEach((b, i) => {
      const on = modes[i][0] === id;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.setAttribute('tabindex', on ? '0' : '-1');
    });
    panel.setAttribute('aria-labelledby', `smh-tab-${id}`);
    panel.replaceChildren();
    if (id === 'explain') explain(session, panel);
    else if (id === 'show') show(session, panel, side);
    else walk(session, panel, side);
    if (move) panel.focus();
  }
  select(mode, false);
  focusFirst(head);
}

function sourcesList(sources) {
  const ul = el('ul', { class: 'smh-sources' });
  for (const s of sources) {
    const li = el('li');
    if (s.own) {
      li.append(el('a', { href: s.url }, `${t('own_source')}: ${s.title}`));
    } else {
      li.append(el('a', { href: s.url, rel: 'noopener noreferrer', target: '_blank' }, s.title));
      li.append(` (${s.publisher}), ${t('checked', { date: longDate(`${s.checked}T12:00:00Z`, false) })}`);
    }
    ul.append(li);
  }
  return ul;
}

function explain(session, panel) {
  panel.append(el('h3', {}, t('objective')));
  panel.append(el('p', {}, session.objective));
  if (session.prerequisites.length) {
    panel.append(el('h4', {}, t('before')));
    const ul = el('ul');
    session.prerequisites.forEach((p) => ul.append(el('li', {}, p)));
    panel.append(ul);
  }
  const ol = el('ol', { class: 'smh-explain' });
  for (const s of session.steps) {
    const li = el('li', { id: `smh-step-${s.id}` });
    li.append(el('h4', {}, s.title));
    li.append(el('p', {}, s.action));
    const dl = el('dl');
    dl.append(el('dt', {}, t('why')), el('dd', {}, s.why));
    dl.append(el('dt', {}, t('expect')), el('dd', {}, s.expected));
    if (s.caution) dl.append(el('dt', { class: 'smh-careful' }, t('careful')), el('dd', {}, s.caution));
    li.append(dl);
    const det = el('details');
    det.append(el('summary', {}, `${t('sources')} (${s.sources.length})`));
    det.append(sourcesList(s.sources));
    li.append(det);
    ol.append(li);
  }
  panel.append(ol);
  panel.append(el('h4', {}, t('scope')));
  panel.append(el('p', {}, session.scope.does_not_cover));
  panel.append(el('p', { class: 'smh-quiet' }, session.closing.help));
}

// ------------------------------------------------------------------------------------------------ show me how
function stateWord(state) {
  return t(`state_${state}`) || state;
}

function show(session, panel, side) {
  panel.append(el('h3', {}, t('tab_show')));
  const job = session.job;
  const v = session.video;
  if (job && job.state === 'ready') return player(session, panel, side);
  if (job && ['queued', 'generating', 'rendering'].includes(job.state)) return progress(session, panel, job);
  panel.append(el('p', {}, t('show_intro')));
  if (job && job.state === 'failed') panel.append(el('p', { class: 'smh-warn' }, t('failed')));
  const label = el('p', { class: 'smh-quiet' });
  label.append(el('strong', {}, `${t('will_get')} `), v.output_label);
  panel.append(label);
  panel.append(el('p', { class: 'smh-quiet' }, t('visual_note')));
  if (!v.available) {
    panel.append(el('p', { class: 'smh-warn' }, v.unavailable.message));
    return panel.append(fallback(session));
  }
  const once = v.per === 'account';
  // Nothing left: say so plainly, with the ways that always work, and no button the server would refuse.
  if (v.remaining === 0) {
    panel.append(el('p', { class: 'smh-warn' }, once ? t('used_up_account') : t('used_up_month', { date: longDate(v.resets_at) })));
    return panel.append(fallback(session));
  }
  panel.append(el('p', {}, once ? t('allowance_account', { total: v.allowance, left: v.remaining })
    : t('allowance', { total: v.allowance, left: v.remaining, date: longDate(v.resets_at) })));
  panel.append(el('p', { class: 'smh-quiet' }, t('separate')));
  if (v.test) panel.append(el('p', { class: 'smh-quiet' }, t('allowance_test')));
  const go = button(job && job.state === 'failed' ? t('retry') : t('generate'), 'btn btn-primary');
  go.addEventListener('click', () => confirmMake(session, panel, t(once ? 'confirm_account' : 'confirm', { left: v.remaining }), false, go));
  panel.append(go);
}

/** An inline yes-or-no question beside the button that asked it; no browser dialog. */
function askFirst(trigger, question, yesWord, act) {
  const box = el('div', { class: 'smh-confirm', role: 'group', 'aria-label': question });
  box.append(el('p', {}, question));
  const yes = button(yesWord, 'btn btn-primary btn-sm smh-danger');
  const no = button(t('delete_no'), 'btn btn-ghost btn-sm');
  box.append(el('div', { class: 'smh-row' }));
  box.lastChild.append(yes, no);
  const where = trigger.closest('.smh-row') || trigger;
  where.after(box);
  trigger.hidden = true;
  no.focus();
  const close = () => {
    box.remove();
    trigger.hidden = false;
    trigger.focus();
  };
  no.addEventListener('click', close);
  yes.addEventListener('click', async () => {
    yes.disabled = true;
    if (!(await act())) close();
  });
}

function confirmMake(session, panel, question, again, trigger) {
  const box = el('div', { class: 'smh-confirm', role: 'group', 'aria-label': question });
  box.append(el('p', {}, question));
  const yes = button(t('confirm_yes'), 'btn btn-primary btn-sm');
  const no = button(t('confirm_no'), 'btn btn-ghost btn-sm');
  box.append(el('div', { class: 'smh-row' }));
  box.lastChild.append(yes, no);
  trigger.after(box);
  trigger.hidden = true;
  yes.focus();
  no.addEventListener('click', () => {
    box.remove();
    trigger.hidden = false;
    trigger.focus();
  });
  yes.addEventListener('click', async () => {
    yes.disabled = true;
    const r = await call('POST', `/mentor/tutorial-sessions/${session.id}/video`, { request_id: requestId(), confirm: true, again });
    if (![200, 201].includes(r.status)) {
      say(r.data.message || t('error'));
      box.remove();
      trigger.hidden = false;
      return;
    }
    say('');
    const fresh = await call('GET', `/mentor/tutorial-sessions/${session.id}`);
    workspace(fresh.data.session, 'show');
  });
}

function progress(session, panel, job) {
  const bar = el('div', { class: 'smh-progress', role: 'progressbar', 'aria-label': t('progress_label'), 'aria-valuemin': '0', 'aria-valuemax': '100' });
  const fill = el('span');
  bar.append(fill);
  // The state is announced when it changes; the percentage is on the bar (and shown), not read out every second.
  const words = el('p', { class: 'smh-state', 'aria-live': 'polite' });
  const pct = el('p', { class: 'smh-quiet', 'aria-hidden': 'true' });
  panel.append(words, bar, pct, el('p', { class: 'smh-quiet' }, t('leave_note')));
  const cancel = button(t('cancel'), 'btn btn-ghost btn-sm');
  panel.append(cancel);
  let lastState = '';
  const paint = (j) => {
    fill.style.width = `${Math.max(2, j.progress)}%`;
    bar.setAttribute('aria-valuenow', String(j.progress));
    if (j.state !== lastState) words.textContent = stateWord(j.state);
    pct.textContent = `${j.progress}%`;
    lastState = j.state;
  };
  paint(job);
  cancel.addEventListener('click', async () => {
    cancel.disabled = true;
    const r = await call('POST', `/mentor/tutorial-jobs/${job.id}/cancel`, {});
    if (r.status === 200 && r.data.canceled) say(t('canceled'));
    const fresh = await call('GET', `/mentor/tutorial-sessions/${session.id}`);
    workspace(fresh.data.session, 'show');
  });
  const tick = async () => {
    const r = await call('GET', `/mentor/tutorial-jobs/${job.id}`).catch(() => null);
    if (!r || r.status !== 200) {
      poller = setTimeout(tick, 4000);
      return;
    }
    const j = r.data.job;
    if (['queued', 'generating', 'rendering'].includes(j.state)) {
      paint(j);
      poller = setTimeout(tick, 1500);
      return;
    }
    const fresh = await call('GET', `/mentor/tutorial-sessions/${session.id}`);
    workspace(fresh.data.session, 'show');
  };
  poller = setTimeout(tick, 1200);
}

function player(session, panel, side) {
  const out = session.job.output;
  panel.append(el('p', { class: 'smh-quiet' }, out.label));
  const video = el('video', { class: 'smh-video', controls: true, preload: 'metadata', playsinline: true,
    'aria-label': `${t('ready_label')}: ${session.title}` });
  video.src = out.video;
  const track = el('track', { kind: 'captions', srclang: 'en', label: 'English', default: true });
  track.src = out.captions;
  video.append(track);
  panel.append(video);

  const controls = el('div', { class: 'smh-row smh-controls' });
  const speedLabel = el('label', { for: 'smh-speed' }, `${t('speed')} `);
  const speed = el('select', { id: 'smh-speed' });
  for (const r of [0.75, 1, 1.25, 1.5]) {
    const o = el('option', { value: String(r) }, `${r}×`);
    if (r === 1) o.selected = true;
    speed.append(o);
  }
  speed.addEventListener('change', () => { video.playbackRate = Number(speed.value); });
  speedLabel.append(speed);
  const cc = button(t('captions_on'), 'btn btn-ghost btn-sm', { 'aria-pressed': 'true' });
  cc.addEventListener('click', () => {
    const on = cc.getAttribute('aria-pressed') !== 'true';
    cc.setAttribute('aria-pressed', on ? 'true' : 'false');
    cc.textContent = on ? t('captions_on') : t('captions_off');
    if (video.textTracks[0]) video.textTracks[0].mode = on ? 'showing' : 'hidden';
  });
  controls.append(speedLabel, cc);
  panel.append(controls);

  const chapters = el('nav', { class: 'smh-chapters', 'aria-label': t('chapters') });
  chapters.append(el('h4', {}, t('chapters')));
  const ol = el('ol');
  const chapterButtons = out.chapters.map((c) => {
    const b = button(c.title, 'smh-chapter');
    b.addEventListener('click', () => {
      video.currentTime = c.start + 0.01;
      video.play().catch(() => {});
    });
    const li = el('li');
    li.append(b);
    ol.append(li);
    return b;
  });
  chapters.append(ol);
  panel.append(chapters);

  const det = el('details', { class: 'smh-transcript' });
  det.append(el('summary', {}, t('transcript')));
  for (const p of out.transcript) {
    const sec = el('div');
    sec.append(el('h5', {}, p.title));
    sec.append(el('p', {}, p.text));
    det.append(sec);
  }
  panel.append(det);

  // The current chapter, marked in the chapter list and in the steps beside the video.
  video.addEventListener('timeupdate', () => {
    let current = 0;
    out.chapters.forEach((c, i) => { if (video.currentTime + 0.05 >= c.start) current = i; });
    chapterButtons.forEach((b, i) => b.setAttribute('aria-current', i === current ? 'step' : 'false'));
    const stepId = out.chapters[current].step_id;
    side.querySelectorAll('li').forEach((li) => li.classList.toggle('is-current', li.dataset.step === stepId));
  });
  // Captions on unless the learner turns them off.
  video.addEventListener('loadedmetadata', () => { if (video.textTracks[0]) video.textTracks[0].mode = 'showing'; });

  // Nothing left (Free's one video, or the month's): no button that could only be refused.
  if (session.video.remaining === 0) return panel.append(el('p', { class: 'smh-quiet' }, t('again_none')));
  const again = button(t('again'), 'btn btn-ghost btn-sm');
  again.addEventListener('click', () => {
    if (!session.video.available) return say(session.video.unavailable.message);
    confirmMake(session, panel, t(session.video.per === 'account' ? 'again_confirm_account' : 'again_confirm'), true, again);
  });
  panel.append(again);
}

function fallback(session) {
  const box = el('div', { class: 'smh-row' });
  box.append(el('span', { class: 'smh-quiet' }, t('no_video_fallback')));
  const a = button(t('tab_explain'));
  a.addEventListener('click', () => document.getElementById('smh-tab-explain').click());
  const b = button(t('tab_walk'));
  b.addEventListener('click', () => document.getElementById('smh-tab-walk').click());
  box.append(a, b);
  return box;
}

// ------------------------------------------------------------------------------------------------ walk me through it
function walk(session, panel, side) {
  const steps = session.steps;
  const i = session.walk.step;
  side.querySelectorAll('li').forEach((li, n) => li.classList.toggle('is-current', n === i));
  if (i >= steps.length) {
    panel.append(el('h3', {}, t('walk_end')));
    if (!session.outcome) {
      panel.append(el('p', {}, t('walk_helped_q')));
      const row = el('div', { class: 'smh-row' });
      for (const [val, label] of [['helped', t('walk_yes')], ['not-yet', t('walk_not_yet')]]) {
        const b = button(label, val === 'helped' ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm');
        b.addEventListener('click', async () => {
          const r = await call('POST', `/mentor/tutorial-sessions/${session.id}/outcome`, { outcome: val });
          if (r.status === 200) rerender(r.data.session, 'walk');
        });
        row.append(b);
      }
      panel.append(row);
    } else {
      panel.append(el('p', {}, session.outcome === 'helped' ? t('walk_thanks_yes') : t('walk_thanks_no')));
    }
    const again = button(t('walk_again'));
    again.addEventListener('click', async () => {
      const r = await call('POST', `/mentor/tutorial-sessions/${session.id}/restart-walk`, {});
      if (r.status === 200) rerender(r.data.session, 'walk');
    });
    panel.append(again);
    return;
  }
  const s = steps[i];
  panel.append(el('p', { class: 'smh-eyebrow' }, t('walk_step', { n: i + 1, total: steps.length })));
  panel.append(el('h3', {}, s.title));
  panel.append(el('p', { class: 'smh-action' }, s.action));
  const dl = el('dl');
  dl.append(el('dt', {}, t('why')), el('dd', {}, s.why));
  dl.append(el('dt', {}, t('expect')), el('dd', {}, s.expected));
  if (s.caution) dl.append(el('dt', { class: 'smh-careful' }, t('careful')), el('dd', {}, s.caution));
  panel.append(dl);
  const reply = el('div', { class: 'smh-reply', 'aria-live': 'polite' });
  const row = el('div', { class: 'smh-row' });
  const answers = [['done', t('walk_done'), 'btn btn-primary btn-sm'], ['different', t('walk_different')],
    ['simpler', t('walk_simpler')], ['stuck', t('walk_stuck')]];
  for (const [answer, label, cls] of answers) {
    const b = button(label, cls || 'btn btn-ghost btn-sm');
    b.addEventListener('click', async () => {
      const r = await call('POST', `/mentor/tutorial-sessions/${session.id}/walk`, { step: i, answer });
      if (r.status !== 200) {
        say(r.data.message || t('error'));
        if (r.status === 409) openSession(session.id);
        return;
      }
      if (answer === 'done') return rerender(r.data.session, 'walk');
      reply.replaceChildren();
      if (answer === 'different') reply.append(el('p', {}, t('walk_different_reply', { expected: s.expected })));
      if (answer === 'simpler') reply.append(el('p', {}, t('walk_simpler_reply', { simpler: s.simpler })));
      if (answer === 'stuck') {
        reply.append(el('p', {}, t('walk_stuck_reply', { simpler: s.simpler })));
        const tell = button(t('walk_tell'));
        tell.addEventListener('click', async () => {
          const f = await call('POST', `/mentor/tutorial-sessions/${session.id}/feedback`, { kind: 'still-stuck', step_id: s.id });
          if (f.status === 201) tell.replaceWith(el('p', { class: 'smh-quiet' }, t('walk_told')));
        });
        reply.append(tell);
      }
    });
    row.append(b);
  }
  panel.append(row, reply);
  const det = el('details');
  det.append(el('summary', {}, `${t('sources')} (${s.sources.length})`), sourcesList(s.sources));
  panel.append(det);
}

function rerender(session, mode) {
  workspace(session, mode);
  const tab = document.getElementById(`smh-tab-${mode}`);
  if (tab) tab.focus();
}

// ------------------------------------------------------------------------------------------------ report, delete, back
function footer(session) {
  const foot = el('div', { class: 'smh-foot' });
  const report = button(t('report'));
  const del = button(t('delete'), 'btn btn-ghost btn-sm smh-danger');
  const back = button(t('back'));
  const row = el('div', { class: 'smh-row' });
  row.append(report, del, back);
  foot.append(row);
  report.addEventListener('click', () => {
    report.disabled = true;
    foot.append(reportForm(session, () => { report.disabled = false; }));
  });
  del.addEventListener('click', () => askFirst(del, t('delete_confirm'), t('delete_yes'), async () => {
    const r = await call('DELETE', `/mentor/tutorial-sessions/${session.id}`);
    if (r.status !== 200) {
      say(r.data.message || t('error'));
      return false;
    }
    clearTimeout(poller);
    say(t('deleted'));
    history.replaceState(null, '', location.pathname);
    const list = await call('GET', '/mentor/tutorials');
    home(list.data.tutorials || [], '');
    return true;
  }));
  back.addEventListener('click', async () => {
    clearTimeout(poller);
    history.replaceState(null, '', location.pathname);
    const list = await call('GET', '/mentor/tutorials');
    home(list.data.tutorials || [], '');
  });
  return foot;
}

function reportForm(session, done) {
  const form = el('form', { class: 'smh-panel smh-report', novalidate: true });
  form.append(el('h3', {}, t('report_title')));
  const stepLabel = el('label', { for: 'smh-r-step' }, t('report_step'));
  const step = el('select', { id: 'smh-r-step' });
  step.append(el('option', { value: '' }, t('report_any')));
  session.steps.forEach((s, i) => step.append(el('option', { value: s.id }, `${i + 1}. ${s.title}`)));
  form.append(stepLabel, step);
  const fs = el('fieldset');
  fs.append(el('legend', {}, t('report_reason')));
  for (const r of ['wrong-step', 'unclear', 'out-of-date', 'unsafe', 'other']) {
    const id = `smh-r-${r}`;
    const lab = el('label', { class: 'smh-option', for: id });
    lab.append(el('input', { type: 'radio', name: 'reason', value: r, id }), ' ', t(`reason_${r}`));
    fs.append(lab);
  }
  form.append(fs);
  const noteLabel = el('label', { for: 'smh-r-note' }, t('report_note'));
  const note = el('textarea', { id: 'smh-r-note', maxlength: '500', rows: '3', 'aria-describedby': 'smh-r-hint' });
  form.append(noteLabel, note, el('p', { class: 'smh-quiet', id: 'smh-r-hint' }, t('report_note_hint')));
  const send = el('button', { type: 'submit', class: 'btn btn-primary btn-sm' }, t('report_send'));
  form.append(send);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const reason = form.querySelector('input[name="reason"]:checked');
    if (!reason) {
      form.querySelector('input[name="reason"]').focus();
      return say(t('report_reason_needed'));
    }
    send.disabled = true;
    const r = await call('POST', `/mentor/tutorial-sessions/${session.id}/feedback`, { kind: 'report', reason: reason.value,
      step_id: step.value || null, note: note.value });
    if (r.status !== 201) {
      send.disabled = false;
      return say(r.data.message || t('error'));
    }
    form.replaceChildren(el('p', {}, t('report_sent')));
    done();
  });
  setTimeout(() => step.focus(), 0);
  return form;
}

// Started last, once every declaration above exists.
if (root && wordsEl) init();
