/* AUTONUITY: the home page's moving landscape (Fri Dec 18, 2026, from the founder's screensaver; generator/layout.py,
   moving_scenery). The still picture under the video is its first frame, so the page looks the same until the video
   plays, and it keeps that still whenever motion is not welcome: Reduce motion, the site's Off setting (the header's
   pause button, or Full, Calm and Off in the menu), Save-Data, a slow connection, forced colours, a hidden tab or the
   sky scrolled out of sight. Nothing is downloaded until the video may play (preload="none"). When the window turns
   between portrait and landscape, it chooses its file again (Fri Dec 18, 2026, night). And when the browser will
   not start it by itself (Safari on a Mac, iPhone or iPad in Low Power Mode starts a video only after a click, a
   tap or a key), the still stays and the first click, tap or key press on the page starts it. */
(function () {
  'use strict';
  var video = document.querySelector('[data-sky-video]');
  if (!video || typeof video.play !== 'function') return;
  var root = document.documentElement;
  var query = function (q) { return window.matchMedia ? window.matchMedia(q) : { matches: false }; };
  var reduce = query('(prefers-reduced-motion: reduce)');
  var forced = query('(forced-colors: active)');
  var conn = navigator.connection || {};
  var inView = true;
  var refused = false;   // the browser said no to starting it by itself

  function welcome() {
    if (reduce.matches || forced.matches) return false;
    if (root.getAttribute('data-ambience') === 'off') return false;
    if (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || '')) return false;
    return !document.hidden && inView;
  }
  function update() {
    if (welcome()) {
      if (video.paused) {
        video.muted = true;
        var started = video.play();
        if (started && typeof started.catch === 'function') started.catch(function (e) {
          if (e && e.name === 'NotAllowedError') refused = true;   // the still stays until a click, tap or key
        });
      }
    } else if (!video.paused) {
      video.pause();   // it keeps its frame: nothing jumps back
    }
  }
  // A click, tap or key press lets a browser start a video it would not start by itself: try again then, once
  function retry() {
    if (!refused) return;
    refused = false;
    update();
  }
  ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach(function (type) {
    document.addEventListener(type, retry, { capture: true, passive: true });
  });
  // Fade in once frames are really showing (static/css/site.css, .sky-video.is-playing)
  video.addEventListener('playing', function () { video.classList.add('is-playing'); });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      inView = entries[entries.length - 1].isIntersecting;
      update();
    }).observe(video);
  }
  // A video chooses among its sources once. When the window turns between portrait and landscape (a tablet rotated,
  // a window resized), it chooses again, by the tall sources' own media query; the still under it follows by itself
  // and shows until the new file plays.
  var tall = video.querySelector('source[media]');
  var shape = tall ? query(tall.getAttribute('media')) : null;
  function reshape() {
    video.classList.remove('is-playing');
    video.load();   // choose again; with preload="none" nothing downloads until it may play
    update();
  }
  if (shape && shape.addEventListener) shape.addEventListener('change', reshape);
  else if (shape && shape.addListener) shape.addListener(reshape);
  if ('MutationObserver' in window) {
    new MutationObserver(update).observe(root, { attributes: true, attributeFilter: ['data-ambience'] });
  }
  [reduce, forced].forEach(function (mq) {
    if (mq.addEventListener) mq.addEventListener('change', update);
    else if (mq.addListener) mq.addListener(update);
  });
  if (conn.addEventListener) conn.addEventListener('change', update);
  document.addEventListener('visibilitychange', update);
  update();
})();
