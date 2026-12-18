/* Newsletter pop-up: offers the free Top 10 Tips guide in exchange for a newsletter sign-up.
   Sends the sign-up to a HubSpot form; HubSpot then emails the guide (set that up
   in the form's follow-up email). No dependencies. The pop-up never appears for
   people who already signed up, and stays away for a while after it is dismissed. */
(function () {
  'use strict';

  var CONFIG = {
    portalId: '247805107',
    formGuid: 'ea2bf921-b630-461c-9120-4ed75aa1d8f6',
    delayMs: 25000,            // desktop: show after this long on the page...
    scrollRatio: 0.5,          // ...or after scrolling this far down...
    exitIntent: true,          // ...or when the cursor heads for the browser's top bar
    snoozeDays: 3              // after "No thanks", wait this long before showing again
  };

  var KEY_SUBSCRIBED = 'nlp_subscribed';
  var KEY_DISMISSED = 'nlp_dismissed_at';

  /* ---------- Should we show it at all? ---------- */
  if (typeof HTMLDialogElement !== 'function') return;   // very old browsers: no pop-up
  if (read(KEY_SUBSCRIBED)) return;
  var dismissedAt = Number(read(KEY_DISMISSED));
  if (dismissedAt && Date.now() - dismissedAt < CONFIG.snoozeDays * 864e5) return;

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var isDesktop = window.matchMedia('(min-width: 900px) and (pointer: fine)').matches;

  /* ---------- Triggers ---------- */
  var shown = false;
  var timer = null;

  if (isDesktop) {
    timer = setTimeout(trigger, CONFIG.delayMs);
    if (CONFIG.exitIntent) document.addEventListener('mouseout', onMouseOut);
  }
  window.addEventListener('scroll', onScroll, { passive: true });

  function onScroll() {
    var doc = document.documentElement;
    var scrollable = doc.scrollHeight - window.innerHeight;
    if (scrollable > 0 && window.scrollY / scrollable >= CONFIG.scrollRatio) trigger();
  }

  function onMouseOut(e) {
    if (!e.relatedTarget && e.clientY <= 0) trigger();
  }

  function trigger() {
    if (shown) return;
    // Don't interrupt someone who is typing or watching something in another dialog.
    var active = document.activeElement;
    var busy = document.querySelector('dialog[open]') ||
      (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName));
    if (busy) {
      clearTimeout(timer);
      timer = setTimeout(trigger, 5000);
      return;
    }
    shown = true;
    clearTimeout(timer);
    window.removeEventListener('scroll', onScroll);
    document.removeEventListener('mouseout', onMouseOut);
    open();
  }

  /* ---------- The dialog ---------- */
  var dialog, form, statusEl, submitBtn, lastFocus;

  function open() {
    dialog = document.createElement('dialog');
    dialog.className = 'nl-popup' + (reduceMotion ? '' : ' nl-popup--animate');
    dialog.setAttribute('aria-labelledby', 'nl-popup-title');
    dialog.setAttribute('aria-describedby', 'nl-popup-desc');
    dialog.innerHTML =
      '<button class="nl-popup__close" type="button" aria-label="Close" data-nl-close>&times;</button>' +
      '<div class="nl-popup__body">' +
        '<p class="eyebrow nl-popup__eyebrow">Free guide</p>' +
        '<h2 class="nl-popup__title" id="nl-popup-title">Top 10 Tips for College Success</h2>' +
        '<p class="nl-popup__desc" id="nl-popup-desc">Join the newsletter and we’ll email you the free guide.</p>' +
        '<form class="contact-form nl-popup__form" novalidate>' +
          '<div class="field">' +
            '<label for="nl-popup-name">First name</label>' +
            '<input id="nl-popup-name" name="firstname" type="text" autocomplete="given-name">' +
          '</div>' +
          '<div class="field">' +
            '<label for="nl-popup-email">Email address <span class="field__req" aria-hidden="true">*</span></label>' +
            '<input id="nl-popup-email" name="email" type="email" autocomplete="email" required aria-required="true" placeholder="you@example.com">' +
          '</div>' +
          // Spam trap: hidden from people; bots fill it in.
          '<div class="visually-hidden" aria-hidden="true">' +
            '<label for="nl-popup-gotcha">Leave this field empty</label>' +
            '<input id="nl-popup-gotcha" name="_gotcha" type="text" tabindex="-1" autocomplete="off">' +
          '</div>' +
          '<p class="contact__status" role="status" aria-live="polite" tabindex="-1" hidden></p>' +
          '<button class="button" type="submit">Email me the guide</button>' +
          '<button class="nl-popup__decline" type="button" data-nl-close>No thanks</button>' +
          '<p class="contact-form__note nl-popup__note">You can unsubscribe at any time.</p>' +
        '</form>' +
      '</div>';

    document.body.appendChild(dialog);
    form = dialog.querySelector('form');
    statusEl = dialog.querySelector('.contact__status');
    submitBtn = form.querySelector('button[type="submit"]');

    var closers = dialog.querySelectorAll('[data-nl-close]');
    for (var i = 0; i < closers.length; i++) closers[i].addEventListener('click', dismiss);

    // Esc key
    dialog.addEventListener('cancel', function (e) { e.preventDefault(); dismiss(); });
    // Click on the backdrop (outside the box)
    dialog.addEventListener('click', function (e) { if (e.target === dialog) dismiss(); });

    form.addEventListener('submit', onSubmit);

    lastFocus = document.activeElement;
    dialog.showModal();
    dialog.querySelector('#nl-popup-name').focus();
    track('view_promotion', { promotion_name: 'top10_tips_popup' });
  }

  function dismiss() {
    if (!read(KEY_SUBSCRIBED)) write(KEY_DISMISSED, String(Date.now()));
    close();
  }

  function close() {
    dialog.close();
    dialog.remove();
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
  }

  /* ---------- Submitting to HubSpot ---------- */
  function onSubmit(e) {
    e.preventDefault();

    var email = form.elements.email.value.trim();
    var firstname = form.elements.firstname.value.trim();

    // Bots: pretend it worked, send nothing.
    if (form.elements._gotcha.value) { showDone(email); return; }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      showError('Please enter a valid email address.');
      form.elements.email.focus();
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Sending…';
    hideStatus();

    var fields = [{ name: 'email', value: email }];
    if (firstname) fields.push({ name: 'firstname', value: firstname });

    send(fields)
      .then(function (res) {
        // If the HubSpot form has no first-name field, try again with the email alone.
        if (!res.ok && fields.length > 1) return send(fields.slice(0, 1));
        return res;
      })
      .then(function (res) {
        if (!res.ok) throw new Error('HubSpot responded ' + res.status);
        write(KEY_SUBSCRIBED, '1');
        track('sign_up', { method: 'popup' });
        showDone(email);
      })
      .catch(function () {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Email me the guide';
        showError('Sorry, something went wrong. Please try again in a moment.');
      });
  }

  function send(fields) {
    var context = { pageUri: location.href, pageName: document.title };
    var hutk = cookie('hubspotutk');
    if (hutk) context.hutk = hutk;   // ties the sign-up to this visitor's history in HubSpot

    return fetch(
      'https://api.hsforms.com/submissions/v3/integration/submit/' +
        CONFIG.portalId + '/' + CONFIG.formGuid,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: fields, context: context })
      }
    );
  }

  function showDone(email) {
    var body = dialog.querySelector('.nl-popup__body');
    body.innerHTML =
      '<p class="eyebrow nl-popup__eyebrow">You’re on the list</p>' +
      '<h2 class="nl-popup__title" id="nl-popup-title" tabindex="-1">Check your inbox</h2>' +
      '<p class="nl-popup__desc" id="nl-popup-desc">Your Top 10 Tips guide is on its way to <strong></strong>. ' +
        'If you don’t see them in a few minutes, check your spam or promotions folder.</p>' +
      '<button class="button nl-popup__done" type="button">Close</button>';
    body.querySelector('strong').textContent = email;
    body.querySelector('.nl-popup__done').addEventListener('click', close);
    body.querySelector('#nl-popup-title').focus();
  }

  function showError(message) {
    statusEl.hidden = false;
    statusEl.className = 'contact__status is-error';
    statusEl.textContent = message;
  }

  function hideStatus() { statusEl.hidden = true; statusEl.textContent = ''; }

  /* ---------- Small helpers ---------- */
  function track(name, params) {
    if (typeof window.gtag === 'function') window.gtag('event', name, params);
  }

  function cookie(name) {
    var match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return match ? decodeURIComponent(match[1]) : '';
  }

  function read(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  function write(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* private mode: ignore */ }
  }
})();
