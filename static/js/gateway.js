// The home page's question box (Prompt 03, Fri Dec 18, 2026). The question is kept in this browser tab only
// (sessionStorage) and the visitor goes on to /mentor/. It never goes into an address and is never sent anywhere.
const KEY = 'autonuity.mentor.draft';
const MAX = 500;
const form = document.querySelector('[data-ask]');

if (form) {
  const input = form.querySelector('[data-ask-input]');
  const status = form.querySelector('[data-ask-status]');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const question = input.value.trim().slice(0, MAX);
    if (!question) {
      status.textContent = form.dataset.empty || '';
      input.focus();
      return;
    }
    try {
      sessionStorage.setItem(KEY, question);
    } catch (err) {
      // Storage is off: Mentor's page asks for the question again.
    }
    window.location.assign(form.getAttribute('action'));
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (typeof form.requestSubmit === 'function') form.requestSubmit();
      else form.dispatchEvent(new Event('submit', { cancelable: true }));
    }
  });
  input.addEventListener('input', () => {
    if (status.textContent) status.textContent = '';
  });
}

// When the server says Mentor is open (docs/39), its "Not open yet" note gives way to the live one. Only the note
// changes, never what the question box does: the question still waits on Mentor's page until the learner asks.
const liveNote = document.querySelector('[data-live-note]');
if (liveNote) {
  fetch('/api/academy/mentor/usage', { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (d && d.usage && d.usage.available) liveNote.textContent = liveNote.dataset.liveNote;
    })
    .catch(() => {});
}
