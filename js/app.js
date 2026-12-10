/* Rendering and interaction only; source text, additions and rules are separate. */
(function () {
  'use strict';
  const S = window.TorottHidStory, A = window.TorottHidAdaptations;
  const R = window.TorottHidReflections, E = window.TorottHidEngine, N = window.TorottHidNavigation;
  const U = window.TorottHidRevisions;
  const D = window.TorottHidDebug, F = window.TorottHidFeedback;
  const C = window.TorottHidComics || { scenes: {}, consequences: {} };
  const main = document.getElementById('main-content');
  if (!S || !A || !R || !E || !N || !U || !D || !F) {
    main.textContent = 'A történet egyik fájlja nem töltődött be. Frissítsd az oldalt.';
    return;
  }
  const version = window.TorottHidVersion.displayVersion;
  const status = window.TorottHidVersion.status;
  document.title = S.title + ' · v' + version + ' · ' + status;
  const params = new URLSearchParams(window.location.search);
  const debug = params.get('debug') === '1' ? D.create({
    engine: E, story: S, initialTarget: params.get('target'), initialEnding: params.get('ending')
  }) : null;
  let storage = null;
  if (!debug) {
    try { storage = window.sessionStorage; } catch (_) { /* The story still works in memory. */ }
  }
  const loaded = debug ? null : E.load(storage, S);
  let storageAvailable = loaded?.storageAvailable, recovered = loaded?.recovered, migrated = !!loaded?.migrated;
  const navigation = debug ? null : N.create({ engine: E, story: S, storage, initialState: loaded.state, recovered });
  let state = (debug || navigation).current;
  const RECEIPT_KEY = 'torott_hid_feedback_receipt_v1';
  let receipt = debug ? null : loadReceipt();
  let submitting = false, submissionFailed = false;
  const sendingMessage = 'Válaszok küldése...';
  const successMessage = 'A válaszaid sikeresen megérkeztek. Köszönjük, hogy végigjátszottad a történetet!';
  const failureMessage = 'A válaszok beküldése nem sikerült. Kérjük, próbáld újra!';
  const debugPanel = document.getElementById('debug-navigation');
  const debugTarget = document.getElementById('debug-target');
  if (debug) {
    for (const target of debug.targets) {
      const label = target === 'start' ? 'Kezdőlap' : target === 'reflection' ? 'Visszajelzés' :
        /^R/.test(target) ? target + ' · ' + R[target].title : target + '. jelenet · ' + S.scenes[Number(target)].title;
      debugTarget.add(new Option(label, target));
    }
    debugPanel.hidden = false;
    debugTarget.addEventListener('change', () => jumpDebug(debugTarget.value));
  }
  const HISTORY_MARKER = 'torott-hid-navigation-v2';
  let browserHistoryAvailable = true;
  const dialog = document.getElementById('reset-dialog');
  const comicDialog = document.getElementById('comic-dialog');
  const comicViewerImage = document.getElementById('comic-viewer-image');
  const comicCanvas = document.getElementById('comic-canvas');
  const comicScroll = comicDialog.querySelector('.comic-viewer-scroll');
  const comicEntries = Object.values(C.scenes).concat(Object.values(C.consequences).flatMap(Object.values), Object.values(C.sceneVariants || {}).flatMap(Object.values));
  const comicById = new Map(comicEntries.map(entry => [entry.id, entry]));
  let comicZoom = 1, comicOpener = null, comicReturnScroll = null, originalBodyOverflow = '';
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const paras = items => items.map(text => '<p>' + esc(text) + '</p>').join('');
  const button = (text, action, secondary, disabled) => '<button type="button" class="btn ' + (secondary ? 'btn-secondary' : 'btn-primary') + '" data-action="' + action + '"' + (disabled ? ' disabled' : '') + '>' + esc(text) + '</button>';
  const heading = (eyebrow, title) => '<header class="screen-heading"><p class="eyebrow">' + esc(eyebrow) + '</p><h1 id="screen-title" tabindex="-1">' + esc(title) + '</h1></header>';
  const scene = () => S.scenes[state.scene];
  const choiceFor = (number, id) => Object.assign({}, S.scenes[number].choices.find(choice => choice.id === id), (U.choiceOverrides[number] || {})[id]);
  const reflectionQuestions = [
    'Mit tanultál ebből a történetből?',
    'Mi segíthet abban, hogy egy kapcsolat ne siettetve, hanem biztonságosan épüljön újra?',
    'Mi a különbség a megbocsátás és a kibékülés között?'
  ];
  function blocksHTML(blocks) {
    return blocks.map(block => {
      const speakerName = ({ 'Osztálytárs 1': 'Lara', 'Osztálytárs 2': 'Niki' })[block.speaker] || block.speaker || (block.type === 'thought' ? 'Nóra' : '');
      const speaker = block.type === 'thought' ? 'Nóra · belső gondolat' : speakerName;
      return '<article class="story-block ' + esc(block.type) + '"' + (speakerName ? ' data-speaker="' + esc(speakerName) + '"' : '') + (block.channel ? ' data-channel="' + esc(block.channel) + '"' : '') + '>' +
        (speaker ? '<p class="speaker">' + esc(speaker) + (block.channel === 'message' ? ' · üzenet' : '') + '</p>' : '') +
        '<p class="block-text">' + esc(block.text) + '</p></article>';
    }).join('');
  }
  function comicHTML(entry, sourceBlocks) {
    // Put a trailing scene description before the dialogue it introduces.
    // Narration between individual utterances keeps its original position.
    const end = entry.transcript.findLastIndex(block => block.type !== 'narration') + 1;
    const ordered = entry.transcript.slice(end).concat(entry.transcript.slice(0, end));
    const firstVoice = ordered.findIndex(block => block.type !== 'narration');
    const split = firstVoice < 0 ? ordered.length : firstVoice;
    const transcript = ordered.slice(0, split).concat(
      entry.layout === 'illustrated-consequence' ? sourceBlocks : [], ordered.slice(split));
    return '<section class="comic" data-comic-id="' + esc(entry.id) + '">' +
      '<figure class="comic-media"><button type="button" class="comic-image-button" data-action="open-comic" data-comic-id="' + esc(entry.id) + '" aria-label="Képregény nagyítása: ' + esc(entry.title) + '">' +
      '<img class="comic-image" src="' + esc(entry.src) + '" width="' + entry.width + '" height="' + entry.height + '" alt="' + esc(entry.alt) + '" loading="lazy" decoding="async">' +
      '<span class="comic-zoom-hint">Képregény nagyítása</span></button><figcaption>' + esc(entry.title) + '</figcaption></figure>' +
      '<details class="comic-transcript"><summary class="transcript-label">Szöveg</summary><div>' + blocksHTML(transcript) + '</div></details>' +
      '<p class="comic-fallback-message" role="status" hidden>A kép most nem tölthető be. A történet szöveges változatával folytathatod.</p>' +
      '<div class="comic-source-fallback" tabindex="-1" hidden>' + blocksHTML(entry.layout === 'illustrated-consequence' ? transcript : sourceBlocks) + '</div></section>';
  }
  function sceneContent(blocks) {
    const variants = (C.sceneVariants || {})[state.scene];
    const entry = variants && E.facts(state).noContact ? variants.noContact : C.scenes[state.scene];
    if (!entry) return blocksHTML(blocks);
    const beforeIds = entry.beforeBlockIds || [], afterLines = entry.afterSourceLines || [];
    const before = blocks.filter(block => beforeIds.includes(block.id));
    const after = blocks.filter(block => block.source && afterLines.includes(block.source.line));
    const covered = blocks.filter(block => !before.includes(block) && !after.includes(block));
    return blocksHTML(before) + comicHTML(entry, covered) + blocksHTML(after);
  }
  function revealComicFallback(id) {
    const frame = Array.from(main.querySelectorAll('.comic')).find(node => node.dataset.comicId === id);
    if (!frame) return;
    const focused = document.activeElement;
    const hiddenAreas = [frame.querySelector('.comic-media'), frame.querySelector('.comic-transcript'), frame.querySelector('.comic-accompanying-text')];
    const restoreFocus = hiddenAreas.some(node => node && node.contains(focused));
    frame.dataset.failed = 'true';
    frame.querySelector('.comic-media').hidden = true;
    frame.querySelector('.comic-transcript').hidden = true;
    const accompanying = frame.querySelector('.comic-accompanying-text');
    if (accompanying) accompanying.hidden = true;
    frame.querySelector('.comic-source-fallback').hidden = false;
    frame.querySelector('.comic-fallback-message').hidden = false;
    if (restoreFocus && !comicDialog.open) frame.querySelector('.comic-source-fallback').focus({ preventScroll: true });
  }
  function bridgeHTML(id) {
    const entry = C.bridges && C.bridges[id];
    if (!entry) return '';
    return '<figure class="bridge-illustration" data-bridge-id="' + esc(id) + '"><img class="bridge-image" src="' + esc(entry.src) + '" width="' + entry.width + '" height="' + entry.height + '" alt="' + esc(entry.alt) + '" loading="lazy" decoding="async">' +
      '<figcaption class="bridge-fallback" role="status" hidden>' + esc(entry.alt) + '</figcaption></figure>';
  }
  function setComicZoom(value) {
    comicZoom = Math.max(1, Math.min(4, value));
    comicCanvas.style.width = (comicZoom * 100) + '%';
    document.getElementById('comic-zoom-status').textContent = Math.round(comicZoom * 100) + '%';
    if (comicZoom === 1) { comicScroll.scrollLeft = 0; comicScroll.scrollTop = 0; }
  }
  function openComic(id, opener) {
    const entry = comicById.get(id);
    if (!entry || comicDialog.open) return;
    comicOpener = opener;
    comicReturnScroll = { x: window.scrollX, y: window.scrollY };
    originalBodyOverflow = document.body.style.overflow;
    document.getElementById('comic-title').textContent = entry.title;
    comicDialog.dataset.comicId = id;
    comicViewerImage.alt = entry.alt;
    comicViewerImage.src = entry.src;
    setComicZoom(1);
    document.body.style.overflow = 'hidden';
    comicDialog.showModal();
    comicScroll.scrollLeft = 0; comicScroll.scrollTop = 0;
  }
  comicDialog.addEventListener('close', () => {
    document.body.style.overflow = originalBodyOverflow;
    comicViewerImage.removeAttribute('src');
    if (comicOpener && comicOpener.isConnected) {
      if (comicOpener.getClientRects().length) comicOpener.focus({ preventScroll: true });
      else {
        const frame = comicOpener.closest('.comic');
        if (frame) frame.querySelector('.comic-source-fallback').focus({ preventScroll: true });
      }
      if (comicReturnScroll) window.scrollTo({ left: comicReturnScroll.x, top: comicReturnScroll.y, behavior: 'instant' });
    }
    comicOpener = null; comicReturnScroll = null;
  });
  comicDialog.addEventListener('click', event => { if (event.target === comicDialog) comicDialog.close(); });
  comicDialog.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const nodes = comicDialog.querySelectorAll('button:not([disabled]), [tabindex="0"]');
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
  document.addEventListener('error', event => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement)) return;
    if (image.matches('img.comic-image')) revealComicFallback(image.closest('.comic').dataset.comicId);
    else if (image.matches('img.bridge-image')) {
      image.hidden = true;
      image.closest('.bridge-illustration').querySelector('.bridge-fallback').hidden = false;
    } else if (image === comicViewerImage && comicDialog.open) {
      revealComicFallback(comicDialog.dataset.comicId);
      comicDialog.close();
    }
  }, true);
  function startScreen() {
    return '<section class="hero"><div class="hero-copy"><p class="release-badge">v' + esc(version) + ' · ' + esc(status) + '</p>' +
      '<p class="eyebrow">XI. osztály · Református vallás</p><h1 id="screen-title" tabindex="-1">' + esc(S.title) + '</h1>' +
      '<p class="lead">' + esc(A.ui.intro) + '</p><p>' + esc(A.ui.role) + '</p><div class="actions">' + button('Belépek Nóra történetébe', 'start') + '</div>' +
      '</div><aside class="hero-aside">' + bridgeHTML('H0') + '<h2>Harag és megbocsátás</h2><p>Morális dilemmák az emberi kapcsolatokban.</p></aside></section>' +
      '<section class="review-note"><p>' + esc(A.ui.care) + '</p><p>A haladás ezen a böngészőlapon újratöltés után is megmarad. A lap bezárásával a munkamenet véget ér.</p></section>';
  }
  function sceneScreen() {
    const item = scene();
    const narrative = heading(state.scene + '. jelenet', item.title) +
      '<section class="scene-card"><p class="scene-time">' + esc(item.time) + '</p>' + sceneContent(U.sceneBlocks(state, A.blocksForScene(state, S, E))) + '</section>';
    if (!item.choices.length) return narrative + '<div class="actions">' + button('Tovább a történetben', 'next') + '</div>';
    return narrative + '<section class="choice-panel"><h2 class="choice-question">' + esc(item.question) + '</h2><div class="choice-list">' +
      item.choices.map(original => choiceFor(item.id, original.id)).map(choice => '<button type="button" class="choice-card" id="choice-' + choice.id + '" data-action="select" data-value="' + choice.id + '"' + (E.canChoose(state, choice.id, S) ? '' : ' disabled aria-disabled="true"') + '><span class="choice-letter" aria-hidden="true">' + choice.id + '</span><span class="choice-text">' + esc(choice.label) + '</span></button>').join('') +
      '</div></section>';
  }
  function feedbackScreen() {
    const item = scene(), choice = choiceFor(state.scene, state.decisions[state.scene]);
    const entry = (C.consequences[state.scene] || {})[choice.id];
    const feedback = U.feedbackBlocks(state, A.feedbackBlocks(state, S, E));
    return heading(state.scene + '. jelenet · A történet folytatódik', item.title) + '<section class="consequence-card">' +
      (entry ? comicHTML(entry, feedback) : '<p class="selected-answer">' + esc(choice.label) + '</p><div class="consequence-body">' + blocksHTML(feedback) + '</div>') +
      '</section><div class="actions">' + button(state.scene === 6 ? 'A híd állapota' : 'Tovább a történetben', 'next') + '</div>';
  }
  function historyHTML() {
    return '<ol class="route-list">' + Object.entries(state.decisions).map(([number, id]) => {
      const item = S.scenes[Number(number)], choice = choiceFor(Number(number), id);
      let note = '';
      if (number === '5' && id === 'D') note = U.publicationFact;
      if (number === '5' && state.publications[5] && state.corrected) note += ' Később visszavontad, és vállaltad érte a felelősséget.';
      return '<li><p class="route-scene">' + esc(number + '. ' + item.title) + '</p><p class="route-choice">' + esc(choice.label) + '</p>' + (note ? '<p class="summary-note">' + esc(note) + '</p>' : '') + '</li>';
    }).join('') + '</ol>';
  }
  function endingScreen() {
    const ending = E.ending(state), item = R[ending];
    return '<header class="ending-header"><p class="eyebrow">7. jelenet · A híd állapota</p><h1 id="screen-title" tabindex="-1">' + esc(item.title) + '</h1><p class="ending-subtitle">' + esc(item.subtitle) + '</p>' + bridgeHTML(ending) + '</header>' +
      '<section class="reflection-card"><h2>Mi történt a te történetedben?</h2>' + paras(U.summary(state, A.summary(state, E), E)) + '<blockquote class="reflection-quote">' + esc(item.quote) + '</blockquote></section>' +
      '<section class="reflection-card"><h2>Mit tanulhatunk ebből?</h2>' + paras(item.moral) + '</section>' +
      '<section class="reflection-card"><h2>Bibliai iránytű</h2><div class="scripture-list">' + item.scriptures.map(verse => '<article><h3>' + esc(verse.reference) + ' – ' + esc(verse.label) + '</h3><details class="scripture-verse"><summary aria-label="Az igevers elolvasása: ' + esc(verse.reference) + '">Az igevers elolvasása</summary><blockquote class="scripture-quote">' + esc(verse.quote) + '</blockquote></details>' + paras(verse.explanation.paragraphs) + '</article>').join('') + '</div></section>' +
      '<section class="reflection-card"><details class="route-details"><summary>A döntési útvonalad</summary>' + historyHTML() + '</details></section><section class="ending-narration">' +
      blocksHTML(S.scenes[7].blocks) + '<p>' + esc(A.ui.finish) + '</p></section><div class="actions">' +
      button('Tovább a visszajelzéshez', 'open-reflection-feedback') + button('Újrajátszom Nóra történetét', 'restart', true) + '</div>';
  }
  function loadReceipt() {
    try {
      const saved = JSON.parse(storage.getItem(RECEIPT_KEY));
      if (saved?.sessionId === navigation.runId && Array.isArray(saved.answers) && saved.answers.length === 3 &&
          saved.answers.every(answer => typeof answer === 'string') && typeof saved.rating === 'string') return saved;
    } catch (_) { /* The current session can still keep a receipt in memory. */ }
    return null;
  }
  function feedbackStatus() {
    if (debug) return 'Fejlesztői módban a beküldés ki van kapcsolva.';
    if (submitting) return sendingMessage;
    if (receipt) return successMessage;
    return submissionFailed ? failureMessage : '';
  }
  function updateFeedbackForm(form) {
    if (!form) return;
    const locked = submitting || !!receipt;
    form.querySelector('button[type="submit"]').disabled = !!debug || locked;
    form.querySelectorAll('textarea').forEach((field, index) => {
      field.readOnly = locked;
      if (receipt) field.value = receipt.answers[index];
    });
    form.querySelector('.feedback-rating').disabled = locked;
    if (receipt) {
      form.querySelectorAll('[name="rating"]').forEach(option => { option.checked = option.value === receipt.rating; });
    }
    form.querySelector('.feedback-save-status').textContent = feedbackStatus();
  }
  function reflectionFeedbackScreen() {
    const saved = receipt || state.reflectionFeedback;
    const fields = reflectionQuestions.map((question, index) => {
      const id = 'reflection-answer-' + (index + 1);
      return '<div class="feedback-field"><label for="' + id + '">' + esc(question) + '</label>' +
        '<textarea id="' + id + '" name="answer" rows="3" maxlength="' + E.REFLECTION_ANSWER_LIMIT + '" required>' +
        esc(saved ? saved.answers[index] : '') + '</textarea></div>';
    }).join('');
    const ratings = E.REFLECTION_RATINGS.map(rating => '<label><input type="radio" name="rating" value="' + esc(rating) + '"' +
      (saved && saved.rating === rating ? ' checked' : '') + '><span>' + esc(rating) + '</span></label>').join('');
    return '<header class="screen-heading"><h1 id="screen-title" tabindex="-1">Visszajelzés</h1></header>' +
      '<form class="reflection-card reflection-feedback-form" id="visszajelzes">' +
      (debug ? '' : '<p class="feedback-intro">A tanári adatfogadó rendszer a válaszaidat és a döntési útvonaladat kapja meg. Kérjük, a válaszokba ne írj személyes adatot.</p>') + fields +
      '<fieldset class="feedback-rating"><legend>Mennyire volt számodra hasznos vagy elgondolkodtató ez a feladat?</legend>' +
      '<p>Opcionális</p><div class="feedback-rating-options">' + ratings + '</div></fieldset>' +
      '<div class="actions"><button type="submit" class="btn btn-primary" disabled>Válaszok beküldése</button></div>' +
      '<p class="feedback-save-status" role="status"></p></form>';
  }
  function updateNotice() {
    const note = document.getElementById('storage-note');
    note.hidden = !!debug || (storageAvailable && !recovered && !migrated);
    if (debug) return;
    note.textContent = !storageAvailable ? 'Ebben a böngészőben nem tudjuk menteni a haladásodat. A játék működik, de újratöltéskor elveszhet a munkamenet.' :
      recovered ? 'A korábbi mentés nem volt olvasható. Új történetet indítottunk.' :
      migrated ? 'A történet frissült. A korábbi döntéseidet megőriztük; innen az új változat szerint folytathatod.' : '';
  }
  function render(moveFocus) {
    const views = { start: startScreen, scene: sceneScreen, feedback: feedbackScreen, ending: endingScreen, 'reflection-feedback': reflectionFeedbackScreen };
    main.innerHTML = views[state.view]();
    updateFeedbackForm(document.getElementById('visszajelzes'));
    if (debug) {
      debugTarget.value = debug.target;
      debugPanel.querySelector('[data-action="screen-back"]').disabled = !debug.canBack;
      debugPanel.querySelector('[data-action="screen-forward"]').disabled = !debug.canForward;
    }
    main.dataset.view = state.view; main.dataset.scene = String(state.scene);
    if (state.view === 'ending') main.dataset.ending = E.ending(state); else delete main.dataset.ending;
    document.querySelectorAll('[data-app-version]').forEach(node => { node.textContent = 'v' + version; node.hidden = false; });
    document.querySelector('[data-release-credit]').textContent = 'MI-támogatott fejlesztés · v' + version + ' · ' + status;
    document.querySelector('.restart-button').hidden = state.view === 'start';
    document.getElementById('chapters').innerHTML = S.scenes.map(item => '<li class="' + (state.view !== 'start' && item.id === state.scene ? 'current' : item.id < state.scene ? 'done' : '') + '"' + (state.view !== 'start' && item.id === state.scene ? ' aria-current="step"' : '') + ' aria-label="' + esc(item.id + '. ' + item.title) + '"><span class="chapter-number">' + item.id + '</span><span class="chapter-label">' + esc(item.title) + '</span></li>').join('');
    const value = state.scene === 7 ? 8 : state.view === 'start' ? 0 : state.scene + (state.view === 'feedback' ? 1 : 0);
    const progress = document.getElementById('progress');
    progress.setAttribute('aria-valuenow', String(value)); progress.setAttribute('aria-valuetext', state.view === 'start' ? 'A történet kezdete' : state.scene + '. jelenet: ' + scene().title);
    document.getElementById('progress-fill').style.width = value / 8 * 100 + '%';
    updateNotice();
    if (moveFocus) { main.querySelector('h1').focus({ preventScroll: true }); window.scrollTo({ top: 0, behavior: 'instant' }); }
  }
  function closeOverlays() {
    if (comicDialog.open) { comicOpener = null; comicDialog.close(); }
    if (dialog.open) { dialog.returnValue = 'cancel'; dialog.close(); }
  }
  function saveProgress() {
    const gameSaved = E.save(storage, state);
    const navigationSaved = navigation.save();
    storageAvailable = gameSaved && navigationSaved;
  }
  function writeBrowserEntry(entryId, replace, view = state.view) {
    if (!browserHistoryAvailable) return;
    try {
      const entry = { app: HISTORY_MARKER, runId: navigation.runId, entryId };
      const hash = view === 'reflection-feedback' ? '#visszajelzes' : '#th-screen-' + navigation.runId + '-' + entryId;
      const url = window.location.pathname + window.location.search + hash;
      window.history[replace ? 'replaceState' : 'pushState'](entry, '', url);
    } catch (_) { browserHistoryAvailable = false; }
  }
  function restoreBrowserEntry(entry) {
    return !!entry && entry.app === HISTORY_MARKER && entry.runId === navigation.runId && navigation.restore(entry.entryId);
  }
  function initializeBrowserHistory() {
    if (!recovered && restoreBrowserEntry(window.history.state)) state = navigation.current;
    else {
      // A legacy save has no screen trail in browser history. Seed its reachable
      // past once; a reload of an existing app entry never duplicates it.
      navigation.trail.slice(0, navigation.position + 1).forEach((entry, index) => writeBrowserEntry(entry.id, index === 0, entry.snapshot.view));
    }
    saveProgress();
  }
  function showDebugState() {
    const url = new URL(window.location.href);
    url.searchParams.set('target', debug.target);
    if (debug.target === 'reflection') url.searchParams.set('ending', E.ending(state));
    else url.searchParams.delete('ending');
    url.hash = debug.target === 'reflection' ? 'visszajelzes' : '';
    try { window.history.replaceState(null, '', url); } catch (_) { /* Shortcuts still work in memory. */ }
    render(true);
  }
  function jumpDebug(target) {
    if (!debug.jump(target)) return;
    closeOverlays();
    state = debug.current;
    showDebugState();
  }
  function moveDebug(delta) {
    if (!debug.move(delta)) return;
    closeOverlays();
    state = debug.current;
    showDebugState();
  }
  function restoreScreen(delta) {
    if (!navigation.move(delta)) return;
    closeOverlays();
    state = navigation.current;
    recovered = false;
    migrated = false;
    saveProgress();
    writeBrowserEntry(navigation.entryId, false);
    render(true);
  }
  function dispatch(action) {
    const next = E.transition(state, action, S);
    if (JSON.stringify(next) === JSON.stringify(state) && action.type !== 'RESTART') return;
    closeOverlays();
    if (debug) {
      state = next;
      if (next.view === 'start') debug.jump('start');
      else if (next.view === 'ending') debug.jump(E.ending(next));
      else if (next.view === 'reflection-feedback') debug.jump('reflection');
      else debug.jump(String(next.scene));
      showDebugState();
      return;
    }
    if (action.type === 'RESTART') {
      navigation.restart();
      receipt = null;
      submitting = false;
      submissionFailed = false;
      try { storage?.removeItem(RECEIPT_KEY); } catch (_) { /* The new run has a different ID. */ }
    } else navigation.push(next);
    state = navigation.current;
    if (state.view !== 'start' || action.type === 'RESTART') recovered = false;
    migrated = false;
    saveProgress();
    writeBrowserEntry(navigation.entryId, action.type === 'RESTART');
    render(true);
  }
  window.addEventListener('popstate', event => {
    if (debug) return;
    if (restoreBrowserEntry(event.state)) {
      closeOverlays();
      state = navigation.current;
      recovered = false;
      migrated = false;
      saveProgress();
      render(true);
    } else if (event.state && event.state.app === HISTORY_MARKER) {
      // An abandoned branch or an earlier playthrough cannot revive old choices.
      // Replace only this stale entry; never push or loop through browser history.
      closeOverlays();
      writeBrowserEntry(navigation.entryId, true);
    }
  });
  document.addEventListener('click', event => {
    const control = event.target.closest('[data-action]');
    if (!control || control.disabled) return;
    const action = control.dataset.action;
    if (action === 'open-comic') openComic(control.dataset.comicId, control);
    else if (action === 'close-comic') comicDialog.close();
    else if (action === 'comic-zoom-in') setComicZoom(comicZoom + 0.5);
    else if (action === 'comic-zoom-out') setComicZoom(comicZoom - 0.5);
    else if (action === 'comic-zoom-reset') setComicZoom(1);
    else if (action === 'screen-back' && debug) moveDebug(-1);
    else if (action === 'screen-forward' && debug) moveDebug(1);
    else if (action === 'restart') { dialog.returnValue = 'cancel'; if (!dialog.open) dialog.showModal(); }
    else if (action === 'start') dispatch({ type: 'START' });
    else if (action === 'next') dispatch({ type: 'NEXT' });
    else if (action === 'open-reflection-feedback') {
      if (navigation?.canForward) restoreScreen(1);
      else dispatch({ type: 'OPEN_REFLECTION_FEEDBACK' });
    }
    else if (action === 'select' && /^[A-E]$/.test(control.dataset.value || '')) dispatch({ type: 'SELECT', value: control.dataset.value });
  });
  main.addEventListener('input', event => {
    const form = event.target.form;
    if (!form || form.id !== 'visszajelzes') return;
    event.target.setCustomValidity('');
    if (submissionFailed) {
      submissionFailed = false;
      updateFeedbackForm(form);
    }
  });
  main.addEventListener('submit', async event => {
    const form = event.target;
    if (form.id !== 'visszajelzes') return;
    event.preventDefault();
    if (debug || submitting || receipt || !form.reportValidity()) return;
    const blank = Array.from(form.querySelectorAll('textarea')).find(field => !field.value.trim());
    if (blank) {
      blank.setCustomValidity('Kérjük, válaszolj erre a kérdésre.');
      blank.reportValidity();
      return;
    }
    const data = new FormData(form);
    const next = E.transition(state, {
      type: 'SUBMIT_REFLECTION_FEEDBACK',
      value: { answers: data.getAll('answer'), rating: data.get('rating') || '' }
    }, S);
    const sessionId = navigation.runId;
    const draft = next.reflectionFeedback;
    if (!draft) return;
    const payload = F.buildPayload({
      sessionId, ending: E.ending(next), ...draft, decisions: next.decisions, version: window.TorottHidVersion.version
    });
    navigation.replace(next);
    state = navigation.current;
    submitting = true;
    submissionFailed = false;
    saveProgress();
    updateNotice();
    updateFeedbackForm(form);
    try {
      await F.submit(payload);
      if (navigation.runId !== sessionId) return;
      receipt = { sessionId, ...draft };
      try { storage?.setItem(RECEIPT_KEY, JSON.stringify(receipt)); } catch (_) { /* Keep the receipt in memory. */ }
    } catch (_) {
      if (navigation.runId === sessionId) submissionFailed = true;
    } finally {
      if (navigation.runId === sessionId) {
        submitting = false;
        updateFeedbackForm(document.getElementById('visszajelzes'));
      }
    }
  });
  dialog.addEventListener('close', () => { if (dialog.returnValue === 'restart') dispatch({ type: 'RESTART' }); });
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const buttons = dialog.querySelectorAll('button');
    if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons[buttons.length - 1].focus(); }
    else if (!event.shiftKey && document.activeElement === buttons[buttons.length - 1]) { event.preventDefault(); buttons[0].focus(); }
  });
  if (!debug) initializeBrowserHistory();
  render(false);
})();
