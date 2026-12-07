// Small progressive enhancements. Everything works without JavaScript too.
(function () {
  'use strict';

  var dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  function formatDuration(ms) {
    var m = 60000, h = 60 * m, d = 24 * h;
    ms = Math.max(0, ms);
    if (ms >= d) return Math.floor(ms / d) + 'd ' + Math.floor((ms % d) / h) + 'h';
    if (ms >= h) return Math.floor(ms / h) + 'h ' + Math.floor((ms % h) / m) + 'm';
    return Math.max(1, Math.ceil(ms / m)) + 'm';
  }

  // <time data-local datetime="..."> -> visitor's local time
  document.querySelectorAll('time[data-local]').forEach(function (el) {
    var date = new Date(el.getAttribute('datetime'));
    if (!isNaN(date)) el.textContent = dateFormat.format(date);
  });

  // <span data-countdown="ISO"> -> "3d 4h", updated every 30 seconds
  function tick() {
    var now = Date.now();
    document.querySelectorAll('[data-countdown]').forEach(function (el) {
      var left = new Date(el.getAttribute('data-countdown')).getTime() - now;
      el.textContent = left > 0 ? formatDuration(left) : 'now';
    });
  }
  tick();
  setInterval(tick, 30000);

  // Deadline inputs: let the server know the visitor's timezone,
  // and show stored UTC values in local time.
  document.querySelectorAll('input[name="tz_offset"]').forEach(function (el) {
    el.value = String(new Date().getTimezoneOffset());
  });
  document.querySelectorAll('input[type="datetime-local"][data-utc]').forEach(function (el) {
    var date = new Date(el.getAttribute('data-utc'));
    if (isNaN(date)) return;
    var local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    el.value = local.toISOString().slice(0, 16);
  });
  document.querySelectorAll('input[type="datetime-local"][data-min-now]').forEach(function (el) {
    var soon = new Date(Date.now() + 60 * 60000);
    el.min = new Date(soon.getTime() - soon.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });

  // Ask before irreversible actions.
  document.querySelectorAll('form[data-confirm]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      if (!window.confirm(form.getAttribute('data-confirm'))) e.preventDefault();
    });
  });
})();
