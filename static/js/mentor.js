// AUTONUITY Mentor's preview page (Prompt 03, Fri Dec 18, 2026). Mentor isn't connected to any AI service. This script
// keeps the visitor's question in this browser tab only (sessionStorage) and looks for related pages in the site's own
// search index (/search-index.json, the file the site search reads), on the visitor's device. It never sends the
// question anywhere and never writes an answer.
const KEY = 'autonuity.mentor.draft';
const MAX = 500;
const STOP = new Set(('a about an and any are as at be but by can could did do does for from get had has have how i if in ' +
  'into is it its just me my no not of on or our should so some than that the their them then there these they this ' +
  'to was we were what when where which who why will with would you your').split(' '));
// Everyday words that point to the same lesson, so a question in plain words still finds the page that teaches it. A
// plain list, not a language model: a word in the question also counts as the others in its group, at half weight.
const RELATED = [
  'call calls caller phone voice voicemail',
  'family grandson granddaughter grandchild grandchildren grandparent grandparents grandmother grandfather grandma ' +
    'grandpa son daughter relative nephew niece',
  'scam scams fraud fake trick phishing impersonation impostor',
  'real genuine authentic legit legitimate verify check trust',
  'message messages text texts texted texting email emails sms',
  'deepfake deepfakes clone cloned cloning synthetic',
  'money payment pay transfer bank',
  'child children kid kids teen teens teenager youth student students',
  'agent agents agentic autonomous',
  'chatbot chatbots assistant assistants',
  'privacy private personal data',
  'job work workplace employer employee career professional',
  'school schools teacher teachers classroom educator educators',
  'older senior seniors elderly retired retirement',
].map((group) => group.split(' ').map(stem));
const root = document.querySelector('[data-mentor]');
if (root) init(root);

function init(box) {
  const form = box.querySelector('[data-mentor-form]');
  const input = box.querySelector('[data-mentor-input]');
  const status = box.querySelector('[data-mentor-status]');
  const out = box.querySelector('[data-mentor-results]');
  const clear = box.querySelector('[data-mentor-clear]');
  const say = (text) => { status.textContent = text || ''; };
  let draft = '';
  try {
    draft = sessionStorage.getItem(KEY) || '';
  } catch (err) {
    draft = '';
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const question = input.value.trim().slice(0, MAX);
    if (!question) {
      say(box.dataset.empty);
      input.focus();
      return;
    }
    try {
      sessionStorage.setItem(KEY, question);
    } catch (err) {
      // Storage is off: the search still runs, and nothing is kept.
    }
    lookup(question);
  });
  clear.addEventListener('click', () => {
    try {
      sessionStorage.removeItem(KEY);
    } catch (err) {
      // nothing was kept
    }
    input.value = '';
    out.hidden = true;
    out.replaceChildren();
    say(box.dataset.cleared);
    input.focus();
  });
  if (draft) {
    input.value = draft.slice(0, MAX);
    lookup(input.value);
  }

  async function lookup(question) {
    say(box.dataset.looking);
    let index;
    try {
      const response = await fetch('/search-index.json', { credentials: 'same-origin' });
      if (!response.ok) throw new Error('index');
      index = await response.json();
    } catch (err) {
      say(box.dataset.offline);
      return;
    }
    const prepared = prepare(index.filter((d) => d.u !== window.location.pathname));
    const groups = query(question);
    const scored = prepared.docs
      .map((doc) => [score(doc, groups, prepared), doc.d])
      .filter(([s]) => s > 0)
      .sort((a, b) => b[0] - a[0] || (b[1].w || 0) - (a[1].w || 0));
    // Weak matches are left out: a page must score at least a third of the best one.
    const best = scored.length ? scored[0][0] : 0;
    const found = scored.filter(([s]) => s >= best / 3).slice(0, 6).map(([, d]) => d);
    render(found);
    say(found.length ? box.dataset.found.replace('{n}', String(found.length)) : box.dataset.none);
  }

  function render(found) {
    out.replaceChildren();
    const heading = document.createElement('h3');
    heading.className = 'mentor-results-title';
    heading.textContent = box.dataset.heading;
    const note = document.createElement('p');
    note.className = 'mentor-results-note';
    note.textContent = box.dataset.disclaimer;
    out.append(heading, note);
    if (found.length) {
      const list = document.createElement('ul');
      list.className = 'mentor-list';
      for (const d of found) {
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.href = d.u;
        link.textContent = d.t;
        item.append(link);
        if (d.k) {
          const kind = document.createElement('span');
          kind.className = 'mentor-kind';
          kind.textContent = d.k;
          item.append(' ', kind);
        }
        if (d.s) {
          const summary = document.createElement('p');
          summary.textContent = d.s;
          item.append(summary);
        }
        list.append(item);
      }
      out.append(list);
    } else {
      const none = document.createElement('p');
      none.textContent = box.dataset.none;
      out.append(none);
    }
    out.hidden = false;
  }
}

function norm(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^a-z0-9\s-]/g, ' ');
}

function stem(word) {
  return word.length > 4 && word.endsWith('s') ? word.slice(0, -1) : word;
}

function tokens(text) {
  return new Set(norm(text).split(/\s+/).filter((w) => w.length > 1).map(stem));
}

/** The question's words, each with its related words: [[word, weight], ...] per word, at most 12 words. */
function query(question) {
  const own = [...new Set(norm(question).split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)).map(stem))].slice(0, 12);
  return own.map((w) => {
    const group = new Map([[w, 1]]);
    for (const related of RELATED) {
      if (related.includes(w)) for (const r of related) if (!group.has(r)) group.set(r, 0.5);
    }
    return [...group];
  });
}

/** Each page's words, by where they appear, and how many pages hold each word (rarer words count for more). */
function prepare(index) {
  const docs = index.map((d) => ({ d, title: tokens(d.t), summary: tokens(d.s),
    extra: tokens(`${(d.g || []).join(' ')} ${d.x || ''} ${d.k || ''}`) }));
  const df = new Map();
  for (const doc of docs) {
    for (const w of new Set([...doc.title, ...doc.summary, ...doc.extra])) df.set(w, (df.get(w) || 0) + 1);
  }
  return { docs, df, n: docs.length };
}

/** Whole words only. Each word of the question adds its best match: a title counts 3, a summary 2, anything else 1. */
function score(doc, groups, prepared) {
  let total = 0;
  for (const group of groups) {
    let best = 0;
    for (const [w, weight] of group) {
      const place = doc.title.has(w) ? 3 : doc.summary.has(w) ? 2 : doc.extra.has(w) ? 1 : 0;
      if (place) best = Math.max(best, place * weight * Math.log(1 + prepared.n / (1 + (prepared.df.get(w) || 0))));
    }
    total += best;
  }
  return total;
}
