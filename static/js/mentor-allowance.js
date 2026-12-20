// AUTONUITY Mentor in the browser: the allowance (Subscriptions & usage, Fri Dec 18, 2026; docs/34) and, since Mentor
// runs on Anthropic's Claude API, the conversation (docs/39).
// It only shows what the server says (/api/academy/mentor/usage): the server counts, reserves and decides everything,
// and nothing here can grant a response or a plan. While the server says Mentor isn't available (today, everywhere but
// a local test), the Mentor page stays the preview and this script adds nothing. Every word comes from the page's
// data-a-* attributes; every text is set with textContent.
const API = '/api/academy';
const CONVO_KEY = 'autonuity.mentor.conversation';
const LEVEL_KEY = 'autonuity.mentor.level';
const DRAFT_KEY = 'autonuity.mentor.draft';
const mentorBox = document.querySelector('[data-mentor]');
const planBox = document.querySelector('[data-plan-page]');
if (mentorBox) initMentor(mentorBox);
if (planBox) initPlan(planBox);

function words(el) {
  const out = {};
  for (const [k, v] of Object.entries(el.dataset)) {
    if (k.startsWith('a') && k.length > 1 && k[1] === k[1].toUpperCase()) out[k[1].toLowerCase() + k.slice(2)] = v;
  }
  return out;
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
  return { status: res.status, data };
}

function el(tag, attrs = {}, text = '') {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text) node.textContent = text;
  return node;
}

function localDate(isoText) {
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeStyle: 'short' }).format(new Date(isoText));
  } catch (err) {
    return isoText;
  }
}

function requestId() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return 'r' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function moneyText(minor) {
  return '$' + (minor / 100).toFixed(2) + '/month';
}

// ------------------------------------------------------------------------------------------------ Mentor page
async function initMentor(box) {
  const live = box.querySelector('[data-mentor-live]');
  if (!live) return;
  const body = live.querySelector('[data-mentor-live-body]');
  const w = words(box);
  let usage;
  try {
    const r = await call('GET', '/mentor/usage');
    usage = r.data && r.data.usage;
  } catch (err) {
    return;
  }
  // Not available (no provider, paused, or no server): the preview stays as it is.
  if (!usage || !usage.available) return;
  live.hidden = false;
  showLive();
  render();

  // Mentor is open here: the page's preview words give way to the live ones, and the library search, the waitlist and
  // the "before it opens" cards step aside (they stay in the page for when Mentor is closed or paused).
  function showLive() {
    const hero = document.querySelector('main .page-hero');
    if (hero) {
      const h1 = hero.querySelector('h1');
      const lede = hero.querySelector('.lede');
      if (h1 && w.liveHeroTitle) h1.textContent = w.liveHeroTitle;
      if (lede && w.liveHeroLede) lede.textContent = w.liveHeroLede;
      const chips = hero.querySelector('.chips');
      if (chips) chips.hidden = true;
    }
    const head = box.closest('section') && box.closest('section').querySelector('.section-head');
    if (head) head.hidden = true;
    for (const sel of ['[data-mentor-form]', '[data-mentor-results]']) {
      const n = box.querySelector(sel);
      if (n) n.hidden = true;
    }
    for (const sid of (w.hideWhenLive || '').split(',')) {
      const n = sid.trim() && document.getElementById(sid.trim());
      if (n) n.hidden = true;
    }
    document.body.classList.add('mentor-is-live');
  }

  function render() {
    body.replaceChildren();
    if (!usage.signed_in) {
      body.append(el('p', {}, w.signin), el('a', { class: 'btn btn-primary', href: '/academy/start/' }, w.signinLink));
      return;
    }
    if (!usage.started) {
      const form = el('form', { class: 'mentor-start' });
      const label = el('label', { class: 'check-row' });
      const box18 = el('input', { type: 'checkbox', required: '' });
      label.append(box18, ' ', w.age);
      const msg = el('p', { role: 'status', 'aria-live': 'polite' });
      form.append(label, el('button', { class: 'btn btn-primary', type: 'submit' }, w.start), msg);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!box18.checked) {
          msg.textContent = w.ageNeeded;
          box18.focus();
          return;
        }
        const r = await call('POST', '/mentor/start', { adult: true });
        if (r.data && r.data.usage) usage = r.data.usage;
        render();
      });
      body.append(form);
      return;
    }
    body.append(meter());
    if (usage.exhausted) {
      body.append(exhaustedPanel());
      return;
    }
    body.append(conversation());
  }

  // ---------------------------------------------------------------------------------------------- the conversation
  // The conversation lives in this browser tab only (sessionStorage) and is sent back with each question so Mentor can
  // follow up; the server stores none of it. Answers are plain text: paragraphs, and "- " lines become a list.
  function loadTurns() {
    try {
      const t = JSON.parse(sessionStorage.getItem(CONVO_KEY) || '[]');
      return Array.isArray(t) ? t.filter((x) => x && (x.role === 'user' || x.role === 'assistant') && typeof x.text === 'string') : [];
    } catch (err) {
      return [];
    }
  }
  function saveTurns(turns) {
    try {
      sessionStorage.setItem(CONVO_KEY, JSON.stringify(turns.slice(-16)));
    } catch (err) {
      // Storage is off: the conversation lasts until the page is closed.
    }
  }
  function answerNodes(text) {
    const out = [];
    let list = null;
    for (const raw of text.split(/\n+/)) {
      const line = raw.trim();
      if (!line) continue;
      if (/^[-•]\s+/.test(line)) {
        if (!list) {
          list = el('ul');
          out.push(list);
        }
        list.append(el('li', {}, line.replace(/^[-•]\s+/, '')));
      } else {
        list = null;
        out.push(el('p', {}, line));
      }
    }
    return out;
  }

  function conversation() {
    const wrap = el('div', { class: 'mentor-convo' });
    let turns = loadTurns();
    let level = '';
    try {
      level = sessionStorage.getItem(LEVEL_KEY) || '';
    } catch (err) {
      level = '';
    }
    const log = el('ol', { class: 'mentor-log', 'aria-label': w.logLabel });
    const followBox = el('div', { class: 'mentor-follow', hidden: '' });
    const form = el('form', { class: 'mentor-ask' });
    const id = 'mentor-ask-q';
    const input = el('textarea', { id, class: 'mentor-input', rows: '3', maxlength: '1000', autocomplete: 'off', 'aria-describedby': 'mentor-ai-note' });
    const levelId = 'mentor-level';
    const levelSel = el('select', { id: levelId, class: 'mentor-level' });
    for (const [v, t] of [['', w.levelAny], ['new', w.levelNew], ['some', w.levelSome], ['confident', w.levelConfident]]) {
      const o = el('option', { value: v }, t);
      if (v === level) o.selected = true;
      levelSel.append(o);
    }
    levelSel.addEventListener('change', () => {
      level = levelSel.value;
      try {
        sessionStorage.setItem(LEVEL_KEY, level);
      } catch (err) {
        // Storage is off: the choice lasts for this page.
      }
    });
    const status = el('p', { role: 'status', 'aria-live': 'polite', class: 'mentor-status' });
    const send = el('button', { class: 'btn btn-primary', type: 'submit' }, w.submit);
    const again = el('button', { class: 'btn btn-ghost', type: 'button', hidden: '' }, w.again);
    const fresh = el('button', { class: 'btn btn-ghost', type: 'button' }, w.newConvo);
    const row = el('div', { class: 'mentor-row' });
    row.append(send, again, fresh);
    const levelRow = el('div', { class: 'mentor-level-row' });
    levelRow.append(el('label', { for: levelId }, w.levelLabel), levelSel);
    const askLabel = el('label', { for: id, class: 'mentor-label' }, turns.length ? w.followLabel : w.label);
    form.append(askLabel, input, levelRow, row,
      el('p', { class: 'mentor-note', id: 'mentor-ai-note' }, w.aiNote), status);
    wrap.append(log, followBox, form);

    function drawTurn(t, note) {
      const li = el('li', { class: 'mentor-turn mentor-turn--' + t.role });
      li.append(el('p', { class: 'mentor-who' }, t.role === 'user' ? w.you : w.mentor));
      const content = el('div', { class: 'mentor-turn-text' });
      if (t.role === 'user') content.append(el('p', {}, t.text));
      else content.append(...answerNodes(t.text));
      li.append(content);
      if (note) li.append(el('p', { class: 'mentor-note' }, note));
      log.append(li);
      return li;
    }
    function drawFollowUps(list) {
      followBox.replaceChildren();
      if (!list || !list.length) {
        followBox.hidden = true;
        return;
      }
      followBox.append(el('p', { class: 'mentor-follow-k' }, w.followUps));
      for (const q of list) {
        const b = el('button', { class: 'chip-btn', type: 'button' }, q);
        b.addEventListener('click', () => {
          input.value = q;
          ask(false);
        });
        followBox.append(b);
      }
      followBox.hidden = false;
    }
    for (const t of turns) drawTurn(t);
    log.hidden = !turns.length;
    again.hidden = !turns.length || turns[turns.length - 1].role !== 'assistant';
    // A question typed on the home page waits here; it is sent only when the learner presses Ask.
    try {
      const draft = sessionStorage.getItem(DRAFT_KEY);
      if (draft && !input.value) {
        input.value = draft.slice(0, 1000);
        sessionStorage.removeItem(DRAFT_KEY);
      }
    } catch (err) {
      // Storage is off.
    }

    let busy = false;
    async function ask(regenerate) {
      if (busy) return;
      let question = input.value.trim();
      let history = turns;
      if (regenerate) {
        const lastUser = [...turns].reverse().find((t) => t.role === 'user');
        if (!lastUser) return;
        question = lastUser.text;
        history = turns.slice(0, turns.lastIndexOf(lastUser));
      }
      if (!question) {
        status.textContent = w.empty;
        input.focus();
        return;
      }
      busy = true;
      send.disabled = true;
      again.disabled = true;
      status.textContent = w.asking;
      let r;
      try {
        r = await call('POST', '/mentor/ask', { request_id: requestId(), question, history, level: level || undefined, regenerate: regenerate || undefined });
      } catch (err) {
        r = { status: 0, data: null };
      }
      busy = false;
      send.disabled = false;
      again.disabled = false;
      const d = r.data || {};
      if (d.usage) usage = { ...usage, ...d.usage };
      if (r.status === 200 && d.answer && d.answer.text) {
        if (regenerate) {
          turns = history.slice();
          log.replaceChildren();
          for (const t of turns) drawTurn(t);
        }
        const q = { role: 'user', text: question };
        const a = { role: 'assistant', text: d.answer.text };
        drawTurn(q);
        const note = d.counted ? '' : d.outcome === 'refused' ? w.refused : d.outcome === 'partial' ? w.incomplete : w.notCounted;
        const li = drawTurn(a, note);
        // Only a complete answer joins the conversation Mentor sees next time.
        if (d.answer.complete) {
          turns = [...turns, q, a];
          saveTurns(turns);
        }
        log.hidden = false;
        input.value = '';
        status.textContent = '';
        drawFollowUps(d.answer.follow_ups);
        askLabel.textContent = w.followLabel;
        again.hidden = !d.answer.complete;
        li.setAttribute('tabindex', '-1');
        li.focus({ preventScroll: false });
      } else if (r.status === 200) {
        status.textContent = d.outcome === 'partial' ? w.incomplete : w.notCounted;
      } else {
        status.textContent = d.message || w.error;
      }
      if (usage.exhausted) {
        render();
        return;
      }
      const m = body.querySelector('.mentor-meter');
      if (m) m.replaceWith(meter());
    }

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      ask(false);
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        ask(false);
      }
    });
    again.addEventListener('click', () => ask(true));
    fresh.addEventListener('click', () => {
      turns = [];
      saveTurns(turns);
      log.replaceChildren();
      log.hidden = true;
      drawFollowUps([]);
      again.hidden = true;
      status.textContent = w.cleared;
      askLabel.textContent = w.label;
      input.focus();
    });
    return wrap;
  }

  function meter() {
    const wrap = el('div', { class: 'mentor-meter' });
    if (usage.warning) {
      wrap.append(el('p', { class: 'mentor-remaining', role: 'status' },
        usage.remaining === 1 ? w.remainingOne : w.remaining.replace('{n}', String(usage.remaining))));
    }
    wrap.append(el('a', { class: 'text-link', href: w.planHref }, w.planLink));
    return wrap;
  }

  function exhaustedPanel() {
    const panel = el('div', { class: 'mentor-exhausted', role: 'region', 'aria-label': w.exhausted.replace('{total}', String(usage.allowance)) });
    panel.append(el('p', { class: 'mentor-exhausted-title' }, w.exhausted.replace('{total}', String(usage.allowance))),
      el('p', {}, w.renews.replace('{date}', localDate(usage.resets_at))), el('p', {}, w.keeps));
    const list = el('ul');
    for (const item of usage.keeps_after_allowance || []) list.append(el('li', {}, item));
    panel.append(list);
    const actions = el('div', { class: 'mentor-row' });
    const up = usage.upgrade;
    if (up && up.available) {
      const btn = el('button', { class: 'btn btn-primary', type: 'button' }, w.upgrade.replace('{price}', up.price_text));
      btn.addEventListener('click', () => showTerms(panel, up));
      actions.append(btn);
    } else if (up && up.price_text && !(up.reasons || []).includes('already-paid') && w.invite) {
      // The upgrade invitation (docs/39): the price and the plans page, while checkout itself isn't open yet.
      panel.append(el('p', { class: 'mentor-invite' }, w.invite.replace('{price}', up.price_text)));
      actions.append(el('a', { class: 'btn btn-primary', href: w.inviteHref }, w.inviteLink));
    } else {
      panel.append(el('p', { class: 'mentor-note' }, w.noUpgrade));
    }
    actions.append(el('a', { class: 'btn btn-ghost', href: w.continueHref }, w.continue));
    panel.append(actions);
    return panel;
  }

  function showTerms(panel, up) {
    const terms = el('div', { class: 'mentor-terms', role: 'group' });
    terms.append(el('p', {}, w.terms.replace('{price}', up.price_text).replace('{allowance}', String(up.allowance))));
    if (up.test) terms.append(el('p', { class: 'mentor-note' }, w.termsTest));
    const go = el('button', { class: 'btn btn-primary', type: 'button' }, w.confirm);
    const no = el('button', { class: 'btn btn-ghost', type: 'button' }, w.cancel);
    const msg = el('p', { role: 'status', 'aria-live': 'polite' });
    go.addEventListener('click', async () => {
      go.disabled = true;
      const r = await call('POST', '/mentor/checkout', { plan: up.plan, request_id: requestId() });
      if (r.status === 201 && r.data && r.data.url) window.location.assign(r.data.url);
      else {
        msg.textContent = (r.data && r.data.message) || w.error;
        go.disabled = false;
      }
    });
    no.addEventListener('click', () => terms.remove());
    terms.append(go, ' ', no, msg);
    panel.append(terms);
    go.focus();
  }
}

// ------------------------------------------------------------------------------------------------ plan page
async function initPlan(box) {
  const w = words(box);
  const status = box.querySelector('[data-plan-status]');
  const facts = box.querySelector('[data-plan-facts]');
  const actions = box.querySelector('[data-plan-actions]');
  const after = new URLSearchParams(window.location.search).get('checkout');
  status.textContent = w.loading;
  let usage;
  try {
    const r = await call('GET', '/mentor/usage');
    usage = r.data && r.data.usage;
  } catch (err) {
    usage = null;
  }
  if (!usage) {
    status.textContent = w.closed;
    return;
  }
  if (!usage.signed_in) {
    status.textContent = w.signin;
    actions.append(el('a', { class: 'btn btn-primary', href: w.signinHref }, w.signinLink));
    return;
  }
  const lines = [];
  if (after === 'done') lines.push(w.done);
  if (after === 'canceled') lines.push(w.canceled);
  if (!usage.started) lines.push(w.notStarted);
  status.textContent = lines.join(' ');
  const add = (k, v) => facts.append(el('dt', {}, k), el('dd', {}, v));
  add(w.plan, usage.plan_name);
  if (usage.started) {
    add(w.used, `${usage.used} / ${usage.allowance}`);
    add(w.renews, localDate(usage.resets_at));
  }
  facts.hidden = false;
  if (usage.allowance_pending) box.insertBefore(el('p', { class: 'mentor-note' }, w.pending), actions);
  const e = usage.entitlement;
  if (e && e.cancel_at_period_end && e.current_period_end) box.insertBefore(el('p', {}, w.ending.replace('{date}', localDate(e.current_period_end))), actions);
  if (e && e.status === 'past_due') box.insertBefore(el('p', { role: 'alert' }, w.pastDue), actions);
  if (e && e.source === 'subscription') {
    const btn = el('button', { class: 'btn btn-primary', type: 'button' }, w.billing);
    btn.addEventListener('click', async () => {
      const r = await call('POST', '/mentor/billing', {});
      if (r.data && r.data.url) window.location.assign(r.data.url);
      else status.textContent = (r.data && r.data.message) || w.error;
    });
    actions.append(btn, ' ');
  }
  actions.append(el('a', { class: 'btn btn-ghost', href: w.compareHref }, w.compare));
}
