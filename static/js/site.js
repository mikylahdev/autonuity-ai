/* AUTONUITY: progressive enhancement for the AUTONUITY website
   Everything works without this file: pages are pre-rendered, forms post normally,
   and the library lists every item. This script adds motion, menus, search,
   filtering and inline form handling. No third-party code, no cookies, no tracking.
   The only things stored: the background motion setting (localStorage, on this device)
   and whether the home page's opening sequence has played this visit (sessionStorage).
   North Star's learning progress is kept by static/js/northstar.js, also on this device only. */
(function () {
  'use strict';

  var doc = document;
  var root = doc.documentElement;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  function $(sel, ctx) { return (ctx || doc).querySelector(sel); }
  function $$(sel, ctx) { return Array.prototype.slice.call((ctx || doc).querySelectorAll(sel)); }
  function on(el, type, fn, opts) { if (el) el.addEventListener(type, fn, opts || false); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  }

  /* ---------- Background motion: Full, Calm or Off (shared with the HQ design system) ---------- */
  var AMB_KEY = 'eai-ambience';
  var MODES = ['full', 'calm', 'off'];
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  function storedMode() {
    try { var m = localStorage.getItem(AMB_KEY); return MODES.indexOf(m) > -1 ? m : null; } catch (e) { return null; }
  }
  function defaultMode() { return mqReduce.matches ? 'off' : 'full'; }
  function currentMode() {
    var m = root.getAttribute('data-ambience');
    return MODES.indexOf(m) > -1 ? m : defaultMode();
  }
  var lastMoving = currentMode() === 'off' ? 'full' : currentMode();
  function syncMotionControls() {
    var mode = currentMode();
    if (mode !== 'off') lastMoving = mode;
    $$('[data-ambience-control] [data-mode]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-mode') === mode));
    });
    // The header button is a toggle: pressed means the background is paused
    $$('[data-motion-toggle]').forEach(function (b) { b.setAttribute('aria-pressed', String(mode === 'off')); });
    $$('[data-motion-note]').forEach(function (n) { n.hidden = !mqReduce.matches; });
    root.classList.toggle('os-reduce', mqReduce.matches);
  }
  function setMode(mode, persist) {
    if (MODES.indexOf(mode) < 0) return;
    var amb = $('.ambient');
    var apply = function () {
      root.setAttribute('data-ambience', mode);
      if (persist !== false) { try { localStorage.setItem(AMB_KEY, mode); } catch (e) { /* storage blocked: keep it for this page */ } }
      syncMotionControls();
    };
    if (amb && !mqReduce.matches && mode !== currentMode()) {
      // A short fade hides the jump when the drift speed changes (HQ)
      amb.classList.add('is-switching');
      setTimeout(function () { apply(); requestAnimationFrame(function () { amb.classList.remove('is-switching'); }); }, 240);
    } else {
      apply();
    }
  }
  $$('[data-ambience-control]').forEach(function (group) {
    on(group, 'click', function (e) {
      var b = e.target.closest && e.target.closest('[data-mode]');
      if (b) setMode(b.getAttribute('data-mode'));
    });
  });
  $$('[data-motion-toggle]').forEach(function (b) {
    on(b, 'click', function () { setMode(currentMode() === 'off' ? lastMoving : 'off'); });
  });
  var onReduceChange = function () { if (!storedMode()) setMode(defaultMode(), false); else syncMotionControls(); };
  if (mqReduce.addEventListener) mqReduce.addEventListener('change', onReduceChange);
  syncMotionControls();

  // Every animation pauses while the page is hidden (HQ)
  on(doc, 'visibilitychange', function () { root.classList.toggle('is-hidden', doc.hidden); });

  // Animated figures pause while they are off screen
  var anims = $$('[data-anim]');
  if (anims.length && 'IntersectionObserver' in window) {
    var animIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) { entry.target.classList.toggle('is-offscreen', !entry.isIntersecting); });
    }, { rootMargin: '80px 0px' });
    anims.forEach(function (el) { animIO.observe(el); });
  }

  /* ---------- Opening sequence (home page, once per visit; the head script decides) ---------- */
  var launch = $('[data-launch-screen]');
  if (launch) {
    if (!root.classList.contains('is-launching')) {
      launch.parentNode.removeChild(launch);
    } else {
      var closeLaunch = function () {
        if (!launch.parentNode || launch.classList.contains('is-out')) return;
        launch.classList.add('is-out');
        root.classList.remove('is-launching');
        removeEventListener('keydown', closeLaunch);
        setTimeout(function () { if (launch.parentNode) launch.parentNode.removeChild(launch); }, reduceMotion ? 0 : 800);
      };
      setTimeout(closeLaunch, reduceMotion ? 300 : 2900);
      on(launch, 'click', closeLaunch);
      addEventListener('keydown', closeLaunch);
    }
  }

  /* ---------- Header state ---------- */
  var header = $('[data-header]');
  var lastScrolled = null;
  function onScroll() {
    var scrolled = window.scrollY > 8;
    if (scrolled !== lastScrolled && header) {
      header.classList.toggle('is-scrolled', scrolled);
      lastScrolled = scrolled;
    }
  }
  on(window, 'scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- Header fit ---------- */
  // Above 1200px the full navigation shows. Larger text, text spacing (WCAG 1.4.12) or zoom can make that row wider
  // than the window, so the header is measured and switches to the menu button whenever the full row would not fit.
  var headerRow = $('.header-inner');
  function rowOverflows() {
    // Nothing in the row shrinks, so a row that is too narrow pushes its last item past the content edge.
    var style = getComputedStyle(headerRow);
    var limit = headerRow.getBoundingClientRect().right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
    var right = 0;
    for (var i = 0; i < headerRow.children.length; i++) {
      var box = headerRow.children[i].getBoundingClientRect();
      if (box.width && box.right > right) right = box.right;
    }
    return right > limit + 1;
  }
  function fitHeader() {
    root.classList.remove('nav-compact');
    if (rowOverflows()) root.classList.add('nav-compact');
  }
  if (headerRow) {
    fitHeader();
    if ('ResizeObserver' in window) {
      // The row's own width follows the window; the brand name's width follows text size and spacing.
      // Neither changes when the class is switched, so this cannot loop.
      var fitWatch = new ResizeObserver(function () { fitHeader(); });
      fitWatch.observe(headerRow);
      var brandName = $('.brand-name');
      if (brandName) fitWatch.observe(brandName);
    } else {
      on(window, 'resize', fitHeader);
    }
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(fitHeader);
  }

  /* ---------- Desktop navigation (disclosure pattern) ---------- */
  var navItems = $$('[data-nav-item]');
  var closeTimer = null;
  function closeAll(except) {
    navItems.forEach(function (item) {
      if (item === except) return;
      item.classList.remove('is-open');
      var b = $('[data-nav-toggle]', item);
      if (b) b.setAttribute('aria-expanded', 'false');
    });
  }
  function openItem(item) {
    closeAll(item);
    item.classList.add('is-open');
    var b = $('[data-nav-toggle]', item);
    if (b) b.setAttribute('aria-expanded', 'true');
  }
  navItems.forEach(function (item) {
    var btn = $('[data-nav-toggle]', item);
    if (!btn) return;
    on(btn, 'click', function () {
      if (item.classList.contains('is-open')) { closeAll(); } else { openItem(item); }
    });
    if (finePointer) {
      on(item, 'mouseenter', function () { clearTimeout(closeTimer); openItem(item); });
      on(item, 'mouseleave', function () {
        clearTimeout(closeTimer);
        closeTimer = setTimeout(function () { item.classList.remove('is-open'); btn.setAttribute('aria-expanded', 'false'); }, 180);
      });
    }
    on(item, 'focusout', function (e) {
      if (!item.contains(e.relatedTarget)) { item.classList.remove('is-open'); btn.setAttribute('aria-expanded', 'false'); }
    });
    on(item, 'keydown', function (e) {
      if (e.key === 'Escape' && item.classList.contains('is-open')) {
        item.classList.remove('is-open');
        btn.setAttribute('aria-expanded', 'false');
        btn.focus();
      }
    });
  });
  on(doc, 'click', function (e) {
    if (!e.target.closest('[data-nav-item]')) closeAll();
  });

  /* A light that glides between the main navigation items */
  var primaryNav = $('.primary-nav');
  if (primaryNav && finePointer) {
    var navInd = doc.createElement('span');
    navInd.className = 'nav-ind';
    navInd.setAttribute('aria-hidden', 'true');
    primaryNav.appendChild(navInd);
    primaryNav.classList.add('has-ind');
    var moveInd = function (link) {
      var r = link.getBoundingClientRect(), p = primaryNav.getBoundingClientRect();
      navInd.style.setProperty('--x', Math.round(r.left - p.left) + 'px');
      navInd.style.setProperty('--w', Math.round(r.width) + 'px');
      navInd.classList.add('is-on');
    };
    $$('.nav-link', primaryNav).forEach(function (link) {
      on(link, 'pointerenter', function () { moveInd(link); });
      on(link, 'focus', function () { moveInd(link); });
    });
    on(primaryNav, 'pointerleave', function () {
      var open = $('.nav-item.is-open > .nav-link', primaryNav);
      if (open) moveInd(open); else navInd.classList.remove('is-on');
    });
    on(primaryNav, 'focusout', function (e) {
      if (!primaryNav.contains(e.relatedTarget)) navInd.classList.remove('is-on');
    });
  }

  /* ---------- Mobile navigation ---------- */
  var menuBtn = $('[data-menu-toggle]');
  var mobileNav = $('[data-mobile-nav]');
  var inertTargets = [$('.skip-link'), $('main'), $('.site-footer'), $('.proto-bar')].filter(Boolean);
  function setMenu(open) {
    if (!menuBtn || !mobileNav) return;
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    if (open) {
      // Start the menu right under the header, wherever the header is (the prototype bar can sit above it).
      var header = $('[data-header]');
      if (header) root.style.setProperty('--menu-top', Math.max(0, Math.round(header.getBoundingClientRect().bottom)) + 'px');
    }
    mobileNav.hidden = !open;
    root.classList.toggle('menu-open', open);
    inertTargets.forEach(function (el) { if (open) { el.setAttribute('inert', ''); } else { el.removeAttribute('inert'); } });
    if (open) {
      var first = $('a, summary, button', mobileNav);
      if (first) first.focus();
    }
  }
  on(menuBtn, 'click', function () { setMenu(menuBtn.getAttribute('aria-expanded') !== 'true'); });
  // A click on the dimmed page beside the menu closes it (wide windows show the menu as a panel)
  on(doc, 'click', function (e) {
    if (!menuBtn || menuBtn.getAttribute('aria-expanded') !== 'true') return;
    if (mobileNav.contains(e.target) || menuBtn.contains(e.target)) return;
    setMenu(false);
  });
  /* The menu's "Find a page": narrows the groups as you type; a group with no match steps aside */
  var menuFind = $('[data-menu-find]');
  var menuFindStatus = $('[data-menu-find-status]');
  if (menuFind && mobileNav) {
    var fold = function (t) { return (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); };
    on(menuFind, 'input', function () {
      var words = fold(menuFind.value).split(/\s+/).filter(Boolean);
      var shown = 0;
      $$('[data-menu-group]', mobileNav).forEach(function (group) {
        var any = false;
        $$('li', group).forEach(function (li) {
          var text = fold(li.textContent);
          var hit = words.every(function (w) { return text.indexOf(w) !== -1; });
          li.hidden = !hit;
          if (hit) { any = true; shown++; }
        });
        group.hidden = !any;
      });
      if (menuFindStatus) {
        menuFindStatus.textContent = !words.length ? '' : shown === 0 ? 'No page matches. Try the full search.' :
          (shown === 1 ? '1 page matches.' : shown + ' pages match.');
      }
    });
  }
  on(mobileNav, 'click', function (e) { if (e.target.closest('a')) setMenu(false); });
  on(doc, 'keydown', function (e) {
    if (e.key === 'Escape' && menuBtn && menuBtn.getAttribute('aria-expanded') === 'true') { setMenu(false); menuBtn.focus(); }
  });
  on(window, 'resize', function () {
    // Close the menu once its button is gone (the window grew wide enough for the full navigation)
    if (menuBtn && menuBtn.getAttribute('aria-expanded') === 'true' && !menuBtn.getClientRects().length) setMenu(false);
  });

  /* ---------- Decorative pictures that fail to load ---------- */
  // The night sky and the compass are decoration (empty alt text). If a file cannot be loaded, the picture steps aside so
  // no broken-image frame shows; the words stay on the plain Midnight background (Option 3, Dec 14, 2026).
  $$('.sky-img img, .sky-star img, .brand-mark img').forEach(function (img) {
    function hide() { (img.closest('picture') || img).setAttribute('hidden', ''); }
    if (img.complete && !img.naturalWidth && img.currentSrc) hide(); else on(img, 'error', hide);
  });

  /* ---------- Reveal on scroll ---------- */
  var reveals = $$('.reveal');
  if (reveals.length) {
    reveals.forEach(function (el) {
      var d = el.getAttribute('data-delay');
      if (d) el.style.setProperty('--d', d + 'ms');
    });
    // Motion off (the site's own setting) or reduced (the system's): everything is shown at once, with no delay
    // (Round 2 revised review, Dec 15, 2026; docs/27). The stylesheet removes the transitions as well.
    var still = reduceMotion || document.documentElement.getAttribute('data-ambience') === 'off';
    if (still || !('IntersectionObserver' in window)) {
      reveals.forEach(function (el) { el.style.removeProperty('--d'); el.classList.add('is-in'); });
    } else {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) { entry.target.classList.add('is-in'); io.unobserve(entry.target); }
        });
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
      reveals.forEach(function (el) { io.observe(el); });
    }
  }

  /* ---------- Card glow follows the pointer ---------- */
  if (finePointer && !reduceMotion) {
    var raf = null;
    on(doc, 'pointermove', function (e) {
      var card = e.target.closest && e.target.closest('.card, .explore-tile');
      if (!card || raf) return;
      raf = requestAnimationFrame(function () {
        raf = null;
        var r = card.getBoundingClientRect();
        card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
        card.style.setProperty('--my', (e.clientY - r.top) + 'px');
      });
    }, { passive: true });
  }

  /* ---------- Table of contents highlight ---------- */
  var tocLinks = $$('.toc a');
  if (tocLinks.length && 'IntersectionObserver' in window) {
    var map = {};
    tocLinks.forEach(function (a) { map[a.getAttribute('href').slice(1)] = a; });
    var headings = Object.keys(map).map(function (id) { return doc.getElementById(id); }).filter(Boolean);
    var tocIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          tocLinks.forEach(function (a) { a.classList.remove('is-active'); });
          var link = map[entry.target.id];
          if (link) link.classList.add('is-active');
        }
      });
    }, { rootMargin: '-15% 0px -70% 0px' });
    headings.forEach(function (h) { tocIO.observe(h); });
  }

  /* ---------- Site search (dialog) ---------- */
  var dialog = $('[data-search-dialog]');
  var searchInput = dialog ? $('input', dialog) : null;
  var resultsEl = dialog ? $('[data-search-results]', dialog) : null;
  var statusEl = dialog ? $('[data-search-status]', dialog) : null;
  var indexData = null;
  var indexPromise = null;
  var activeIndex = -1;

  function loadIndex() {
    if (indexData) return Promise.resolve(indexData);
    if (!indexPromise) {
      indexPromise = fetch('/search-index.json', { credentials: 'same-origin' })
        .then(function (r) { if (!r.ok) throw new Error('index'); return r.json(); })
        .then(function (data) {
          indexData = data.map(function (d) {
            d._t = norm(d.t); d._s = norm(d.s); d._x = norm((d.g || []).join(' ') + ' ' + (d.x || ''));
            return d;
          });
          return indexData;
        });
    }
    return indexPromise;
  }
  function score(item, terms) {
    var total = 0;
    for (var i = 0; i < terms.length; i++) {
      var t = terms[i];
      var s = 0;
      if (item._t.indexOf(t) === 0) s = 12;
      else if (item._t.indexOf(' ' + t) > -1) s = 9;
      else if (item._t.indexOf(t) > -1) s = 7;
      else if (item._s.indexOf(t) > -1) s = 4;
      else if (item._x.indexOf(t) > -1) s = 2;
      if (!s) return 0;
      total += s;
    }
    return total + (item.w || 0);
  }
  function highlight(text, terms) {
    var out = esc(text);
    terms.forEach(function (t) {
      if (t.length < 2) return;
      var re = new RegExp('(' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig');
      out = out.replace(re, '<mark>$1</mark>');
    });
    return out;
  }
  // Screen readers hear search results through one polite live region: the count, "no results" and
  // "unavailable", and the highlighted result while the arrow keys move through the list.
  function announce(text) {
    var live = dialog ? $('[data-search-live]', dialog) : null;
    if (live) live.textContent = text;
  }
  function renderResults(q) {
    if (!resultsEl) return;
    var terms = norm(q).split(/\s+/).filter(Boolean);
    activeIndex = -1;
    if (!terms.length) {
      resultsEl.innerHTML = '';
      statusEl.textContent = '';
      statusEl.hidden = false;
      statusEl.className = 'search-hint';
      statusEl.textContent = 'Try “oversight”, “glossary”, “scam check” or “agentic AI”.';
      announce('');
      return;
    }
    loadIndex().then(function (data) {
      var ranked = data.map(function (d) { return { d: d, s: score(d, terms) }; })
        .filter(function (r) { return r.s > 0; })
        .sort(function (a, b) { return b.s - a.s; })
        .slice(0, 12);
      if (!ranked.length) {
        resultsEl.innerHTML = '';
        statusEl.hidden = false;
        statusEl.className = 'search-empty';
        statusEl.textContent = 'No results for “' + q + '”. Try a broader word, or browse the resource library.';
        announce(statusEl.textContent);
        return;
      }
      statusEl.hidden = true;
      resultsEl.innerHTML = ranked.map(function (r, i) {
        return '<li><a href="' + esc(r.d.u) + '" id="sr-' + i + '"><span class="kind">' + esc(r.d.k) + '</span>' +
          '<span class="t">' + highlight(r.d.t, terms) + '</span><span class="s">' + highlight(r.d.s || '', terms) + '</span></a></li>';
      }).join('');
      announce(ranked.length + (ranked.length === 1 ? ' result' : ' results'));
    }).catch(function () {
      statusEl.hidden = false;
      statusEl.className = 'search-empty';
      statusEl.textContent = 'Search is unavailable right now. Browse the resource library instead.';
      announce(statusEl.textContent);
    });
  }
  function moveActive(delta) {
    var links = $$('a', resultsEl);
    if (!links.length) return;
    activeIndex = (activeIndex + delta + links.length) % links.length;
    links.forEach(function (a, i) { a.classList.toggle('is-active', i === activeIndex); });
    links[activeIndex].scrollIntoView({ block: 'nearest' });
    var title = $('.t', links[activeIndex]);
    announce((activeIndex + 1) + ' of ' + links.length + ': ' + (title ? title.textContent : links[activeIndex].textContent));
  }
  function openSearch() {
    if (!dialog || typeof dialog.showModal !== 'function') { window.location.href = '/resources/'; return; }
    if (!dialog.open) dialog.showModal();
    loadIndex().catch(function () {});
    renderResults(searchInput.value);
    searchInput.focus();
    searchInput.select();
  }
  $$('[data-search-open]').forEach(function (b) { on(b, 'click', openSearch); });
  if (dialog) {
    on(searchInput, 'input', function () { renderResults(searchInput.value); });
    on(searchInput, 'keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
      else if (e.key === 'Enter') {
        var links = $$('a', resultsEl);
        var target = links[activeIndex >= 0 ? activeIndex : 0];
        if (target) { e.preventDefault(); window.location.href = target.href; }
      }
    });
    on(dialog, 'click', function (e) { if (e.target === dialog) dialog.close(); });
    $$('[data-search-close]', dialog).forEach(function (b) { on(b, 'click', function () { dialog.close(); }); });
  }
  on(doc, 'keydown', function (e) {
    var tag = (e.target.tagName || '').toLowerCase();
    var typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
    if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) { e.preventDefault(); openSearch(); }
  });

  /* ---------- Resource library filtering ---------- */
  var library = $('[data-library]');
  if (library) {
    var items = $$('[data-item]', library);
    var qInput = $('[data-filter-q]');
    var topicBtns = $$('[data-filter-topic]');
    var levelSel = $('[data-filter-level]');
    var formatSel = $('[data-filter-format]');
    var countEl = $('[data-results-count]');
    var resetBtn = $('[data-filter-reset]');
    var emptyEl = $('[data-library-empty]');
    var state = { q: '', topic: 'all', level: 'all', format: 'all' };
    var params = new URLSearchParams(window.location.search);
    ['q', 'topic', 'level', 'format'].forEach(function (k) { if (params.get(k)) state[k] = params.get(k); });

    function apply(pushUrl) {
      var terms = norm(state.q).split(/\s+/).filter(Boolean);
      var shown = 0, entering = 0;
      items.forEach(function (el) {
        var hay = norm(el.getAttribute('data-search'));
        var ok = (state.topic === 'all' || el.getAttribute('data-topic') === state.topic) &&
          (state.level === 'all' || el.getAttribute('data-level') === state.level) &&
          (state.format === 'all' || el.getAttribute('data-format') === state.format) &&
          terms.every(function (t) { return hay.indexOf(t) > -1; });
        var wasHidden = el.hidden;
        el.hidden = !ok;
        if (ok) {
          shown++;
          if (pushUrl && wasHidden && !reduceMotion) {
            el.classList.remove('is-filter-in');
            void el.offsetWidth;
            el.style.setProperty('--fi', Math.min(entering++, 10) * 40 + 'ms');
            el.classList.add('is-filter-in');
          }
        }
      });
      if (countEl) countEl.textContent = shown === items.length ? 'Showing all ' + shown + ' resources' : 'Showing ' + shown + ' of ' + items.length + ' resources';
      if (emptyEl) emptyEl.hidden = shown !== 0;
      if (resetBtn) resetBtn.hidden = state.q === '' && state.topic === 'all' && state.level === 'all' && state.format === 'all';
      topicBtns.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-filter-topic') === state.topic ? 'true' : 'false'); });
      if (pushUrl && window.history && history.replaceState) {
        var p = new URLSearchParams();
        Object.keys(state).forEach(function (k) { if (state[k] && state[k] !== 'all') p.set(k, state[k]); });
        var qs = p.toString();
        history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : '') + window.location.hash);
      }
    }
    if (qInput) { qInput.value = state.q; on(qInput, 'input', function () { state.q = qInput.value.trim(); apply(true); }); }
    /* Enter in the search above the library filters in place: no reload, focus stays in the field, and the
       results are brought into view when they sit below the screen (the count beside them is announced). */
    on($('[data-library-search]'), 'submit', function (e) {
      e.preventDefault();
      if (qInput) { state.q = qInput.value.trim(); apply(true); }
      if (countEl && countEl.getBoundingClientRect().top > window.innerHeight - 80) {
        var still = reduceMotion || currentMode() === 'off';
        countEl.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
      }
    });
    if (levelSel) { levelSel.value = state.level; on(levelSel, 'change', function () { state.level = levelSel.value; apply(true); }); }
    if (formatSel) { formatSel.value = state.format; on(formatSel, 'change', function () { state.format = formatSel.value; apply(true); }); }
    topicBtns.forEach(function (b) {
      on(b, 'click', function () { state.topic = b.getAttribute('data-filter-topic'); apply(true); });
    });
    on(resetBtn, 'click', function () {
      state = { q: '', topic: 'all', level: 'all', format: 'all' };
      if (qInput) qInput.value = '';
      if (levelSel) levelSel.value = 'all';
      if (formatSel) formatSel.value = 'all';
      apply(true);
      if (qInput) qInput.focus();
    });
    apply(false);
  }

  /* ---------- Glossary filter ---------- */
  var glossary = $('[data-glossary]');
  if (glossary) {
    var gInput = $('[data-glossary-q]');
    var terms = $$('[data-term]', glossary);
    var groups = $$('[data-group]', glossary);
    var gCount = $('[data-glossary-count]');
    on(gInput, 'input', function () {
      var t = norm(gInput.value.trim());
      var n = 0;
      terms.forEach(function (el) {
        var ok = !t || norm(el.getAttribute('data-term')).indexOf(t) > -1 || norm(el.textContent).indexOf(t) > -1;
        el.hidden = !ok;
        if (ok) n++;
      });
      groups.forEach(function (g) { g.hidden = !$$('[data-term]', g).some(function (el) { return !el.hidden; }); });
      if (gCount) gCount.textContent = t ? n + (n === 1 ? ' term matches' : ' terms match') : '';
    });
  }

  /* ---------- Preselect choices from links and the address bar ---------- */
  function preselect(name, value) {
    var input = doc.querySelector('input[name="' + name + '"][value="' + (window.CSS && CSS.escape ? CSS.escape(value) : value) + '"]');
    if (input) { input.checked = true; input.dispatchEvent(new Event('change', { bubbles: true })); }
    return input;
  }
  var urlParams = new URLSearchParams(window.location.search);
  ['role', 'type', 'interest', 'topic'].forEach(function (k) { if (urlParams.get(k)) preselect(k, urlParams.get(k)); });
  $$('[data-preselect]').forEach(function (a) {
    on(a, 'click', function () {
      var parts = a.getAttribute('data-preselect').split('=');
      var input = preselect(parts[0], parts[1]);
      if (input) setTimeout(function () { input.focus({ preventScroll: true }); }, 450);
    });
  });

  /* ---------- Forms: validation and inline submission ---------- */
  var startedAt = Date.now();
  var MESSAGES = {
    required: 'This field is required.',
    email: 'Enter an email address in the format name@example.com.',
    url: 'Enter a full web address, starting with https://',
    tooLong: 'Please shorten this to {max} characters or fewer.',
    choose: 'Choose at least one option.',
    consent: 'Please confirm to continue.'
  };
  function fieldOf(el) { return el.closest('[data-field]'); }
  function clearError(field) {
    if (!field) return;
    field.classList.remove('has-error');
    var err = $('.error-msg', field);
    if (err) err.remove();
    $$('input, select, textarea', field).forEach(function (i) {
      i.removeAttribute('aria-invalid');
      var ids = (i.getAttribute('aria-describedby') || '').split(' ').filter(function (x) { return x && x.indexOf('-err') === -1; });
      if (ids.length) i.setAttribute('aria-describedby', ids.join(' ')); else i.removeAttribute('aria-describedby');
    });
  }
  function setError(field, msg) {
    clearError(field);
    field.classList.add('has-error');
    var id = (field.getAttribute('data-field') || 'f') + '-err';
    var p = doc.createElement('p');
    p.className = 'error-msg';
    p.id = id;
    p.textContent = msg;
    var anchor = $('.hint', field);
    var controls = $$('input, select, textarea', field);
    if (anchor && anchor.nextSibling) field.insertBefore(p, anchor.nextSibling);
    else field.appendChild(p);
    controls.forEach(function (i) {
      i.setAttribute('aria-invalid', 'true');
      var ids = (i.getAttribute('aria-describedby') || '').split(' ').filter(Boolean);
      ids.push(id);
      i.setAttribute('aria-describedby', ids.join(' '));
    });
  }
  function validateField(field) {
    var kind = field.getAttribute('data-kind');
    var controls = $$('input:not([type=hidden]), select, textarea', field);
    if (!controls.length) return null;
    if (kind === 'checkboxes' || kind === 'radios') {
      var min = parseInt(field.getAttribute('data-min') || '0', 10);
      var checked = controls.filter(function (c) { return c.checked; }).length;
      if (field.hasAttribute('data-required') && checked < Math.max(1, min)) return field.getAttribute('data-msg') || (kind === 'radios' ? MESSAGES.required.replace('This field is', 'A choice is') : MESSAGES.choose);
      return null;
    }
    if (kind === 'consent') {
      if (field.hasAttribute('data-required') && !controls[0].checked) return field.getAttribute('data-msg') || MESSAGES.consent;
      return null;
    }
    var c = controls[0];
    var v = (c.value || '').trim();
    // A number or date the browser could not read arrives as an empty value with validity.badInput.
    if (c.validity && c.validity.badInput) return c.getAttribute('data-msg-range') || c.getAttribute('data-msg-required') || MESSAGES.required;
    if (c.required && !v) return c.getAttribute('data-msg-required') || MESSAGES.required;
    if (v && c.type === 'email' && !/^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/.test(v)) return c.getAttribute('data-msg-email') || MESSAGES.email;
    if (v && c.type === 'number') {
      var n = Number(v);
      if (!/^\d+$/.test(v) || (c.min !== '' && n < Number(c.min)) || (c.max !== '' && n > Number(c.max))) return c.getAttribute('data-msg-range') || MESSAGES.required;
    }
    if (v && c.type === 'url' && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(v)) return MESSAGES.url;
    var max = parseInt(c.getAttribute('maxlength') || '0', 10);
    if (max && v.length > max) return MESSAGES.tooLong.replace('{max}', max);
    return null;
  }
  function serialize(form) {
    var data = {};
    var fd = new FormData(form);
    fd.forEach(function (value, key) {
      if (Object.prototype.hasOwnProperty.call(data, key)) {
        if (!Array.isArray(data[key])) data[key] = [data[key]];
        data[key].push(value);
      } else {
        var multi = form.querySelector('[data-field] [name="' + key + '"][type="checkbox"]');
        var group = multi && fieldOf(multi) && fieldOf(multi).getAttribute('data-kind') === 'checkboxes';
        data[key] = group ? [value] : value;
      }
    });
    data._elapsed = Date.now() - startedAt;
    return data;
  }
  function showSummary(form, errors) {
    var box = $('[data-error-summary]', form);
    if (!box) return;
    if (!errors.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.innerHTML = '<h3 tabindex="-1">Please check ' + (errors.length === 1 ? 'one thing' : errors.length + ' things') + '</h3><ul>' +
      errors.map(function (e) { return '<li><a href="#' + esc(e.id) + '">' + esc(e.label) + ': ' + esc(e.msg) + '</a></li>'; }).join('') + '</ul>';
    box.hidden = false;
    var h = $('h3', box);
    if (h) h.focus();
  }
  function firstControlId(field) {
    var c = $('input:not([type=hidden]), select, textarea', field);
    return c ? c.id : '';
  }
  function fieldLabel(field) {
    var l = $('label, legend, .label-text', field);
    return l ? l.textContent.replace(/\(required\)|\(optional\)/gi, '').trim() : 'Field';
  }

  /* The confirmation every form shows once the server has saved what was sent, and only then. */
  function successPanel(b) {
    var paras = Array.isArray(b.paragraphs) && b.paragraphs.length ? b.paragraphs : [b.message || ''];
    var panel = doc.createElement('div');
    panel.className = 'form-success';
    panel.setAttribute('role', 'status');
    panel.setAttribute('tabindex', '-1');
    var message = paras.map(function (t) { return '<p>' + esc(t) + '</p>'; }).join('') +
      (b.closing ? '<p class="fs-closing">' + esc(b.closing) + '</p>' : '');
    // The private preview says plainly, first, that the request stayed on this computer (review of Dec 14, 2026).
    // Its only status is "Saved locally"; the launched site's message is shown as a labelled example, never as
    // what happened here (Round 2 revised review, Dec 15, 2026: the form said nothing was sent, then "Message sent").
    var local = b.local_only === true ? '<p class="fs-local" role="note"><strong>Private preview: nothing was sent.</strong> ' +
      esc(b.note || 'This request was saved only on this computer.') + '</p>' : '';
    panel.innerHTML = local ? local + '<h3>Saved locally</h3>' +
      (b.reference ? '<p class="fs-meta">Local reference: <span class="ref">' + esc(b.reference) + '</span></p>' : '') +
      '<div class="fs-example" role="group" aria-label="What customers will see after launch"><p class="fs-example-k">What customers will see after launch</p>' +
      '<p class="fs-example-h">' + esc(b.title || 'Thank you. We received it.') + '</p>' + message + '</div>'
      : '<h3>' + esc(b.title || 'Thank you. We received it.') + '</h3>' + message +
      (b.reference ? '<p class="fs-meta">Your reference: <span class="ref">' + esc(b.reference) + '</span></p>' : '') +
      (b.note && !local ? '<p class="fs-meta small muted">' + esc(b.note) + '</p>' : '');
    return panel;
  }

  $$('form[data-form]').forEach(function (form) {
    form.setAttribute('novalidate', '');
    $$('[data-field]', form).forEach(function (field) {
      on(field, 'change', function () { if (field.classList.contains('has-error') && !validateField(field)) clearError(field); });
      on(field, 'input', function () { if (field.classList.contains('has-error') && !validateField(field)) clearError(field); });
    });
    on(form, 'submit', function (e) {
      e.preventDefault();
      var errors = [];
      $$('[data-field]', form).forEach(function (field) {
        var msg = validateField(field);
        if (msg) { setError(field, msg); errors.push({ id: firstControlId(field), label: fieldLabel(field), msg: msg }); }
        else clearError(field);
      });
      if (errors.length) { showSummary(form, errors); return; }
      showSummary(form, []);
      var btn = $('button[type=submit]', form);
      if (btn) { btn.classList.add('is-loading'); btn.setAttribute('aria-disabled', 'true'); }
      fetch(form.getAttribute('action'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(serialize(form))
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (body) { return { status: r.status, body: body }; });
      }).then(function (res) {
        if (btn) { btn.classList.remove('is-loading'); btn.removeAttribute('aria-disabled'); }
        if (res.status === 200 && res.body.ok) {
          // Shown only after the server has confirmed it recorded the submission (status 200 and ok).
          var panel = successPanel(res.body);
          form.replaceWith(panel);
          panel.focus();
          return;
        }
        if (res.status === 400 && res.body.errors) {
          var list = [];
          Object.keys(res.body.errors).forEach(function (name) {
            var control = form.querySelector('[name="' + name + '"]');
            var field = control && fieldOf(control);
            if (field) { setError(field, res.body.errors[name]); list.push({ id: firstControlId(field), label: fieldLabel(field), msg: res.body.errors[name] }); }
          });
          if (!list.length) list.push({ id: '', label: 'Form', msg: res.body.message || 'Please review the form.' });
          showSummary(form, list);
          return;
        }
        var msg = res.status === 429 ? 'Too many attempts in a short time. Please wait a few minutes and try again.'
          : (res.body && res.body.message) || 'Something went wrong on our side. Your answers are still here. Please try again.';
        showSummary(form, [{ id: firstControlId($('[data-field]', form)), label: 'Not sent', msg: msg }]);
      }).catch(function () {
        if (btn) { btn.classList.remove('is-loading'); btn.removeAttribute('aria-disabled'); }
        showSummary(form, [{ id: firstControlId($('[data-field]', form)), label: 'Not sent', msg: 'We could not reach the server. Check your connection; your answers are still here.' }]);
      });
    });
  });

  /* ---------- Workshop requests (workshop.enquiry.v1; docs/28, 28.3 and 28.5) ----------
     The same checks as every form, and what a booking request also needs (2027 prompt):
     - one key per set of answers: pressing the button again, or trying again after a timeout, finds the first request
       on the server instead of making a second one, and changing an answer makes a new request;
     - nothing while a request is on its way: a second press does nothing;
     - a time limit, an offline message and a polite status line, with every answer kept;
     - "received" only once the server has saved the request (status 200 or 201, with its reference). */
  var KEY_ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function enquiryKey() {
    var bytes = new Uint8Array(22);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    var out = '';
    for (var j = 0; j < bytes.length; j++) out += KEY_ABC.charAt(bytes[j] % 64);
    return out;
  }
  function isoDay(d) {
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  $$('form[data-enquiry]').forEach(function (form) {
    var texts = {};
    try { texts = JSON.parse(($('.enq-texts', form) || {}).textContent || '{}'); } catch (err) { texts = {}; }
    var statusLine = $('.enq-status', form);
    var btn = $('button[type=submit]', form);
    var key = null;
    var keyFor = null;
    var busy = false;
    form.setAttribute('novalidate', '');
    // Suggested dates run from tomorrow to two years ahead. The server checks again, in Toronto time.
    var now = new Date();
    $$('input[type=date]', form).forEach(function (input) {
      input.min = isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
      input.max = isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 730));
    });
    $$('[data-field]', form).forEach(function (field) {
      on(field, 'change', function () { if (field.classList.contains('has-error') && !validateField(field)) clearError(field); });
      on(field, 'input', function () { if (field.classList.contains('has-error') && !validateField(field)) clearError(field); });
    });
    function settle() {
      busy = false;
      if (btn) { btn.classList.remove('is-loading'); btn.removeAttribute('aria-disabled'); }
      if (statusLine) statusLine.textContent = '';
    }
    function fail(msg, label) {
      var first = $('[data-field]', form);
      showSummary(form, [{ id: first ? firstControlId(first) : '', label: label || 'Not sent', msg: msg }]);
    }
    on(form, 'submit', function (e) {
      e.preventDefault();
      if (busy) return;
      var errors = [];
      $$('[data-field]', form).forEach(function (field) {
        var msg = validateField(field);
        if (msg) { setError(field, msg); errors.push({ id: firstControlId(field), label: fieldLabel(field), msg: msg }); }
        else clearError(field);
      });
      // Two suggested dates must differ (the server applies the same rule).
      var d1 = form.querySelector('[name="date_1"]');
      var d2 = form.querySelector('[name="date_2"]');
      var f2 = d2 && fieldOf(d2);
      if (d1 && f2 && d1.value && d2.value === d1.value && !f2.classList.contains('has-error')) {
        var twice = texts.date_twice || 'Please choose two different dates, or leave the second one blank.';
        setError(f2, twice);
        errors.push({ id: firstControlId(f2), label: fieldLabel(f2), msg: twice });
      }
      if (errors.length) { showSummary(form, errors); return; }
      if (navigator.onLine === false) { fail(texts.offline || 'You seem to be offline. Your answers are still here.'); return; }
      showSummary(form, []);
      var data = serialize(form);
      var answers = JSON.stringify(Object.keys(data).filter(function (k) { return k !== '_elapsed'; }).sort()
        .map(function (k) { return [k, data[k]]; }));
      if (!key || keyFor !== answers) { key = enquiryKey(); keyFor = answers; }
      data.idempotency_key = key;
      busy = true;
      if (btn) { btn.classList.add('is-loading'); btn.setAttribute('aria-disabled', 'true'); }
      if (statusLine) statusLine.textContent = texts.sending || 'Sending your request…';
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var timedOut = false;
      var timer = setTimeout(function () {
        timedOut = true;
        if (ctrl) { ctrl.abort(); return; }
        settle();
        fail(texts.timeout || 'We could not confirm that your request was saved. Please try again.', 'Not confirmed');
      }, parseInt(form.getAttribute('data-timeout') || '20000', 10));
      fetch(form.getAttribute('action'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(data),
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (body) { return { status: r.status, body: body }; });
      }).then(function (res) {
        clearTimeout(timer);
        settle();
        var b = res.body || {};
        if ((res.status === 200 || res.status === 201) && b.ok === true && b.reference) {
          var panel = successPanel(b);
          form.replaceWith(panel);
          panel.focus();
          return;
        }
        if (res.status === 400 && b.errors) {
          var list = [];
          Object.keys(b.errors).forEach(function (name) {
            var control = name === '_form' ? null : form.querySelector('[name="' + name + '"]');
            var field = control && fieldOf(control);
            if (field) { setError(field, b.errors[name]); list.push({ id: firstControlId(field), label: fieldLabel(field), msg: b.errors[name] }); }
            else list.push({ id: firstControlId($('[data-field]', form)), label: 'Form', msg: b.errors[name] });
          });
          showSummary(form, list);
          return;
        }
        if (res.status === 409 && b.reference) {
          fail((b.message || texts.review || 'We already have a request with these details.') + ' Reference: ' + b.reference + '.', 'Already received');
          return;
        }
        fail(b.message || texts.unavailable || 'Nothing was saved. Please try again in a few minutes.');
      }).catch(function () {
        clearTimeout(timer);
        if (timedOut && !ctrl) return;
        settle();
        // The request may or may not have reached the server, so the page says it is not confirmed; trying again is
        // safe, because the same answers carry the same key.
        if (!timedOut && navigator.onLine === false) fail(texts.offline || 'You seem to be offline. Your answers are still here.');
        else fail(texts.timeout || 'We could not confirm that your request was saved. Please try again.', 'Not confirmed');
      });
    });
  });

  /* ---------- Interactive diagram: the agent loop (tabs, arrow keys, Home and End) ---------- */
  $$('[data-loop]').forEach(function (loop) {
    var tabs = $$('[data-loop-tab]', loop);
    var views = $$('[data-loop-view]', loop);
    if (!tabs.length) return;
    views.forEach(function (v) {
      var id = v.getAttribute('data-loop-view');
      v.setAttribute('role', 'tabpanel');
      v.setAttribute('aria-labelledby', 'loop-tab-' + id);
      v.setAttribute('tabindex', '0');
    });
    function select(tab, focus) {
      var id = tab.getAttribute('data-loop-tab');
      tabs.forEach(function (t) {
        var isOn = t === tab;
        t.setAttribute('aria-selected', String(isOn));
        t.setAttribute('tabindex', isOn ? '0' : '-1');
      });
      views.forEach(function (v) {
        var show = v.getAttribute('data-loop-view') === id;
        if (show && v.hidden && !reduceMotion) {
          v.classList.remove('is-entering'); void v.offsetWidth; v.classList.add('is-entering');
        }
        v.hidden = !show;
      });
      loop.setAttribute('data-active', id);
      // How far along the rail the selection is, for the rail's track and the stops already passed
      // (CSSOM, which the site's style-src 'self' allows), so the rails work for any number of stops.
      var at = tabs.indexOf(tab);
      tabs.forEach(function (t, k) { t.classList.toggle('is-past', k < at); });
      loop.style.setProperty('--loop-progress', tabs.length > 1 ? String(at / (tabs.length - 1)) : '0');
      if (focus) tab.focus();
    }
    tabs.forEach(function (tab, i) {
      on(tab, 'click', function () { select(tab, false); });
      on(tab, 'keydown', function (e) {
        var next = null;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = tabs[(i + 1) % tabs.length];
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = tabs[(i - 1 + tabs.length) % tabs.length];
        else if (e.key === 'Home') next = tabs[0];
        else if (e.key === 'End') next = tabs[tabs.length - 1];
        if (next) { e.preventDefault(); select(next, true); }
      });
    });
    loop.style.setProperty('--loop-count', String(tabs.length));
    select(tabs[0], false);
    loop.classList.add('is-ready');
  });

  /* ---------- Research map: areas light up with their cards and labels ---------- */
  var areasMap = $('[data-areas-map]');
  if (areasMap) {
    var lit = null;
    var light = function (id) {
      if (id === lit) return;
      lit = id;
      $$('.is-on', areasMap).forEach(function (el) { el.classList.remove('is-on'); });
      $$('.card.is-linked').forEach(function (el) { el.classList.remove('is-linked'); });
      if (!id) return;
      $$('.am-' + id, areasMap).forEach(function (el) { el.classList.add('is-on'); });
      $$('[data-area="' + id + '"]').forEach(function (el) { el.classList.add(el.classList.contains('card') ? 'is-linked' : 'is-on'); });
    };
    $$('[data-area]').forEach(function (el) {
      var id = el.getAttribute('data-area');
      if (!/^[a-z-]+$/.test(id)) return;
      on(el, 'pointerenter', function () { light(id); });
      on(el, 'pointerleave', function () { light(null); });
      on(el, 'focus', function () { light(id); });
      on(el, 'blur', function () { light(null); });
    });
  }

  /* ---------- The Household Pass gift card: prints the card alone; nothing typed into it leaves the page ---------- */
  $$('[data-print-gift]').forEach(function (btn) {
    btn.hidden = false;
    $$('[data-print-gift-fallback]').forEach(function (note) { note.hidden = true; });  // the no-script hint, shown until now
    on(btn, 'click', function () {
      var root = doc.documentElement;
      var done = function () { root.classList.remove('gift-printing'); window.removeEventListener('afterprint', done); };
      root.classList.add('gift-printing');
      window.addEventListener('afterprint', done);
      window.print();
    });
  });

  /* ---------- Privacy-respecting video facade (no YouTube request until click) ---------- */
  $$('[data-video]').forEach(function (box) {
    var btn = $('button', box);
    on(btn, 'click', function () {
      var id = box.getAttribute('data-video');
      if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) return;
      var iframe = doc.createElement('iframe');
      iframe.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0';
      iframe.title = box.getAttribute('data-title') || 'Video';
      iframe.allow = 'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture';
      iframe.allowFullscreen = true;
      iframe.loading = 'lazy';
      box.innerHTML = '';
      box.appendChild(iframe);
    });
  });
})();
