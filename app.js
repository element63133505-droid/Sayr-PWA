'use strict';

const DB_NAME = 'sayr-pwa-data';
const DB_VERSION = 1;
const STORE_NAME = 'app';
const APP_VERSION = '1.1.2';
const CSV_HEADERS = ['Russian','Uzbek','PartOfSpeech','WordForms','PronunciationRussian','PronunciationUzbek','ExampleRussian','ExampleUzbek','Notes','Category'];
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

let db = null;
let memoryFallback = null;
let appState = null;
let currentPage = 'home';
let studySession = null;
let quizSession = null;
let toastTimer = null;
let deferredInstallPrompt = null;

const EMPTY_STATE = () => ({
  cards: [],
  logs: [],
  settings: { direction: 'ru-uz', category: 'all', lastStudyDate: null, lastBackupExportedAt: null }
});

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('IndexedDB mavjud emas'));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME, { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Ma’lumotlar bazasini ochib bo‘lmadi'));
  });
}

function dbGet(key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const request = tx.objectStore(STORE_NAME).get(key);
    request.onsuccess = () => resolve(request.result ? request.result.value : null);
    request.onerror = () => reject(request.error);
  });
}

function dbPut(key, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({ key, value });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Saqlash bekor qilindi'));
  });
}

async function loadState() {
  try {
    db = await openDatabase();
    const saved = await dbGet('state');
    if (saved) return normalizeState(saved);
  } catch (error) {
    console.warn('IndexedDB ishlamadi, localStorage zaxira sifatida ishlatiladi:', error);
    try {
      const saved = localStorage.getItem('sayr-state-fallback');
      if (saved) { memoryFallback = 'localStorage'; return normalizeState(JSON.parse(saved)); }
    } catch (_) { /* Continue with bundled data. */ }
  }

  const response = await fetch('./seed-data.json');
  if (!response.ok) throw new Error('Boshlang‘ich lug‘atni yuklab bo‘lmadi');
  const seedCards = await response.json();
  return { ...EMPTY_STATE(), cards: seedCards.map(normalizeCard) };
}

function normalizeCard(card) {
  const now = new Date().toISOString();
  return {
    id: String(card.id || makeId()),
    ru: String(card.ru ?? card.Russian ?? '').trim(),
    uz: String(card.uz ?? card.Uzbek ?? '').trim(),
    pos: String(card.pos ?? card.PartOfSpeech ?? '').trim(),
    forms: String(card.forms ?? card.WordForms ?? '').trim(),
    pronRu: String(card.pronRu ?? card.PronunciationRussian ?? '').trim(),
    pronUz: String(card.pronUz ?? card.PronunciationUzbek ?? '').trim(),
    exampleRu: String(card.exampleRu ?? card.ExampleRussian ?? '').trim(),
    exampleUz: String(card.exampleUz ?? card.ExampleUzbek ?? '').trim(),
    notes: String(card.notes ?? card.Notes ?? '').trim(),
    category: String(card.category ?? card.Category ?? 'Boshqa').trim() || 'Boshqa',
    createdAt: card.createdAt || now,
    reps: Number.isFinite(Number(card.reps)) ? Number(card.reps) : 0,
    correct: Number.isFinite(Number(card.correct)) ? Number(card.correct) : 0,
    incorrect: Number.isFinite(Number(card.incorrect)) ? Number(card.incorrect) : 0,
    streak: Number.isFinite(Number(card.streak)) ? Number(card.streak) : 0,
    intervalDays: Number.isFinite(Number(card.intervalDays)) ? Number(card.intervalDays) : 0,
    dueAt: Number.isFinite(Number(card.dueAt)) ? Number(card.dueAt) : 0,
    lastReviewed: card.lastReviewed || null
  };
}

function normalizeState(raw) {
  const safe = EMPTY_STATE();
  return {
    cards: Array.isArray(raw.cards) ? raw.cards.filter(card => card && (card.ru || card.Russian) && (card.uz || card.Uzbek)).map(normalizeCard) : [],
    logs: Array.isArray(raw.logs) ? raw.logs.filter(log => log && log.date && log.cardId).map(log => ({
      date: String(log.date), cardId: String(log.cardId), result: Boolean(log.result),
      direction: log.direction === 'uz-ru' ? 'uz-ru' : 'ru-uz',
      mode: log.mode === 'quiz' ? 'quiz' : 'flashcards', rating: ['again','hard','good','easy'].includes(log.rating) ? log.rating : null, at: log.at || null
    })) : [],
    settings: { ...safe.settings, ...(raw.settings || {}) }
  };
}

async function persistState() {
  if (db) {
    try { await dbPut('state', appState); return true; }
    catch (error) { console.error('IndexedDB saqlashda xato:', error); }
  }
  try { localStorage.setItem('sayr-state-fallback', JSON.stringify(appState)); memoryFallback = 'localStorage'; return true; }
  catch (error) { console.error('Saqlashda xato:', error); showToast('Ma’lumotni saqlashda muammo yuz berdi. Zaxira nusxasini oling.'); return false; }
}

function makeId() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'word-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
}

function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDate(date = new Date()) {
  return new Intl.DateTimeFormat('uz-UZ', { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
}

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2800);
}

function saveAndRender() {
  persistState();
  if (currentPage === 'home') renderHome();
  if (currentPage === 'library') renderLibrary();
  if (currentPage === 'stats') renderStats();
  if (currentPage === 'backup') renderBackup();
}

function goPage(page) {
  currentPage = page;
  $$('.page').forEach(section => section.classList.toggle('active', section.id === `page-${page}`));
  $$('.nav-item').forEach(button => button.classList.toggle('active', button.dataset.page === page));
  if (page === 'home') renderHome();
  if (page === 'library') renderLibrary();
  if (page === 'stats') renderStats();
  if (page === 'backup') renderBackup();
  $('#app-main').focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function getCategories() {
  return [...new Set(appState.cards.map(card => card.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'uz'));
}

function renderCategoryOptions() {
  const categories = getCategories();
  const homeSelect = $('#study-category');
  const librarySelect = $('#library-category');
  const datalist = $('#category-options');
  const currentHome = appState.settings.category || homeSelect.value || 'all';
  const currentLibrary = librarySelect.value || 'all';
  const options = `<option value="all">Barcha mavzular</option>` + categories.map(cat => `<option value="${escapeHTML(cat)}">${escapeHTML(cat)}</option>`).join('');
  homeSelect.innerHTML = options;
  librarySelect.innerHTML = options;
  homeSelect.value = categories.includes(currentHome) ? currentHome : 'all';
  librarySelect.value = categories.includes(currentLibrary) ? currentLibrary : 'all';
  datalist.innerHTML = categories.map(cat => `<option value="${escapeHTML(cat)}"></option>`).join('');
}

function dueCards(category = 'all') {
  const now = Date.now();
  return appState.cards.filter(card => (category === 'all' || card.category === category) && (!card.dueAt || card.dueAt <= now || card.reps === 0));
}

function renderHome() {
  $('#today-label').textContent = formatDate();
  const todaysLogs = appState.logs.filter(log => log.date === todayKey());
  const dueCount = dueCards().length;
  $('#home-stats').innerHTML = `
    <div class="mini-stat"><span class="mini-icon">▤</span><span><strong>${dueCount}</strong><small>Bugun mashq uchun</small></span></div>
    <div class="mini-stat"><span class="mini-icon">✓</span><span><strong>${todaysLogs.length}</strong><small>Bugun takrorlandi</small></span></div>
    <div class="mini-stat"><span class="mini-icon">✦</span><span><strong>${appState.cards.length}</strong><small>Jami lug‘at</small></span></div>`;
  $$('.direction-option').forEach(button => button.classList.toggle('selected', button.dataset.direction === appState.settings.direction));
  renderCategoryOptions();
}

function beginStudy(mode) {
  const category = $('#study-category').value || 'all';
  appState.settings.category = category;
  const due = dueCards(category);
  const candidates = due.length ? due : appState.cards.filter(card => category === 'all' || card.category === category);
  if (candidates.length < 1) { showToast('Lug‘atda hozircha so‘z yo‘q.'); return; }
  const mixed = shuffle([...candidates]);
  const selected = mixed.slice(0, Math.min(10, mixed.length));
  if (mode === 'quiz') {
    quizSession = { cards: selected, index: 0, score: 0, answered: false, resultLog: [], category };
    renderQuiz();
    goPage('quiz');
  } else {
    studySession = { cards: selected, index: 0, category, mode };
    renderStudy();
    goPage('study');
  }
}

function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function directionPair(card) {
  const reverse = appState.settings.direction === 'uz-ru';
  return {
    prompt: reverse ? card.uz : card.ru,
    answer: reverse ? card.ru : card.uz,
    examplePrompt: reverse ? card.exampleUz : card.exampleRu,
    exampleAnswer: reverse ? card.exampleRu : card.exampleUz,
    speakLang: reverse ? 'uz-UZ' : 'ru-RU'
  };
}

function renderStudy() {
  if (!studySession) return;
  if (studySession.index >= studySession.cards.length) {
    $('#study-heading').textContent = 'Ajoyib natija!';
    $('#study-eyebrow').textContent = 'MASHG‘ULOT TUGADI';
    $('#flashcard').innerHTML = `<div class="card-center"><p class="eyebrow">BUGUNGI MASHQ BAJARILDI</p><p class="card-prompt">${studySession.cards.length} ta kartochka</p><p class="muted">Muntazam mashq qiling — natija albatta bo‘ladi.</p></div>`;
    $('#study-counter').textContent = `${studySession.cards.length} / ${studySession.cards.length}`;
    $('#study-progress-bar').style.width = '100%';
    $('#reveal-actions').hidden = true;
    $('#rating-actions').hidden = true;
    $('#skip-card').textContent = 'Bosh sahifaga qaytish →';
    return;
  }
  $('#study-heading').textContent = 'Eslab ko‘ring';
  $('#study-eyebrow').textContent = 'KARTOCHKALAR';
  $('#reveal-actions').hidden = false;
  $('#rating-actions').hidden = true;
  $('#reveal-answer').disabled = false;
  $('#skip-card').textContent = 'Keyingi kartochka →';
  const index = studySession.index;
  const card = studySession.cards[index];
  const pair = directionPair(card);
  $('#study-counter').textContent = `${index + 1} / ${studySession.cards.length}`;
  $('#study-progress-label').textContent = 'Bugungi mashq';
  $('#study-progress-bar').style.width = `${index / studySession.cards.length * 100}%`;
  $('#flashcard').innerHTML = `
    <div class="card-meta"><span>${escapeHTML(card.category)}</span><span>${escapeHTML(card.pos || 'SO‘Z / IBORA').toLocaleUpperCase('uz')}</span></div>
    <div class="card-center">
      <p class="card-prompt" id="card-prompt">${escapeHTML(pair.prompt)}</p>
      <p class="card-hint" id="card-hint">Tarjimasini eslashga harakat qiling</p>
      <div class="card-answer" id="card-answer" hidden>
        <div class="answer-divider"></div><p class="answer-translation">${escapeHTML(pair.answer)}</p>
        <div class="example-box">${pair.examplePrompt ? `<strong>${escapeHTML(pair.examplePrompt)}</strong>` : ''}${pair.exampleAnswer ? escapeHTML(pair.exampleAnswer) : ''}</div>
        ${card.notes ? `<p class="card-note">${escapeHTML(card.notes)}</p>` : ''}
      </div>
    </div>
    <div class="card-footer"><span>SAYR · ${appState.settings.direction === 'ru-uz' ? 'RU → UZ' : 'UZ → RU'}</span><span>${String(index + 1).padStart(2, '0')}</span></div>`;
  $('#speak-prompt').onclick = () => speak(pair.prompt, pair.speakLang);
  $('#reveal-answer').onclick = () => {
    $('#card-answer').hidden = false;
    const hint = $('#card-hint');
    if (hint) hint.textContent = 'Tarjima va misol';
    $('#reveal-actions').hidden = true;
    $('#rating-actions').hidden = false;
  };
}

function recordResult(card, correct, mode, rating = (correct ? 'good' : 'again')) {
  const now = Date.now();
  const previousInterval = Math.max(0, Number(card.intervalDays) || 0);
  card.reps += 1;
  card.lastReviewed = new Date(now).toISOString();
  card.lastRating = rating;
  // Simple, transparent spaced-repetition steps. Again is a short relearning step;
  // Hard grows slowly; Good and Easy increase the interval more substantially.
  if (rating === 'again') {
    card.incorrect += 1;
    card.streak = 0;
    card.intervalDays = 10 / (24 * 60); // 10 minutes
  } else {
    card.correct += 1;
    card.streak += 1;
    if (rating === 'hard') card.intervalDays = previousInterval > 0 ? Math.max(1, previousInterval * 1.2) : 1;
    else if (rating === 'easy') card.intervalDays = previousInterval > 0 ? Math.max(4, previousInterval * 2.5) : 7;
    else card.intervalDays = previousInterval > 0 ? Math.max(2, previousInterval * 2) : 3;
  }
  card.dueAt = now + card.intervalDays * 24 * 60 * 60 * 1000;
  const log = {
    date: todayKey(), cardId: card.id, result: rating !== 'again', rating,
    direction: appState.settings.direction, mode,
    at: new Date(now).toISOString()
  };
  appState.logs.push(log);
  appState.settings.lastStudyDate = log.date;
  persistState();
}

function advanceStudy(rating) {
  if (!studySession || studySession.index >= studySession.cards.length) return;
  const card = studySession.cards[studySession.index];
  recordResult(card, rating !== 'again', 'flashcards', rating);
  studySession.index += 1;
  renderStudy();
}

function renderQuiz() {
  if (!quizSession) return;
  if (quizSession.index >= quizSession.cards.length) {
    const total = quizSession.cards.length;
    const score = quizSession.score;
    $('#quiz-heading').textContent = 'Test yakunlandi!';
    $('#quiz-counter').textContent = `${total} / ${total}`;
    $('#quiz-progress-bar').style.width = '100%';
    $('#quiz-score').textContent = String(score);
    $('.quiz-card').innerHTML = `<div class="card-center" style="text-align:center;padding:30px 5px"><p class="eyebrow">NATIJANGIZ</p><p class="card-prompt">${score} / ${total}</p><p class="muted">${score === total ? 'A’lo! Barcha javoblar to‘g‘ri.' : 'Yaxshi harakat! Xato javoblarni yana mashq qiling.'}</p></div>`;
    $('#quiz-next').textContent = 'Bosh sahifaga qaytish';
    $('#quiz-next').disabled = false;
    $('#quiz-next').onclick = () => goPage('home');
    return;
  }
  $('#quiz-heading').textContent = 'Kichik test';
  const index = quizSession.index;
  const card = quizSession.cards[index];
  const pair = directionPair(card);
  $('#quiz-counter').textContent = `${index + 1} / ${quizSession.cards.length}`;
  $('#quiz-progress-bar').style.width = `${index / quizSession.cards.length * 100}%`;
  $('#quiz-score').textContent = String(quizSession.score);
  $('#quiz-category').textContent = card.category;
  $('#quiz-prompt').textContent = pair.prompt;
  $('#quiz-feedback').hidden = true;
  $('#quiz-next').disabled = true;
  $('#quiz-next').textContent = index === quizSession.cards.length - 1 ? 'Natijani ko‘rish →' : 'Keyingi savol →';
  $('#quiz-next').onclick = () => { quizSession.index += 1; renderQuiz(); };
  const otherOptions = shuffle(appState.cards.filter(item => item.id !== card.id && item.uz && item.ru)).slice(0, 3).map(item => directionPair(item).answer);
  const options = shuffle([...new Set([pair.answer, ...otherOptions])]);
  while (options.length < Math.min(4, appState.cards.length)) options.push(pair.answer);
  $('#quiz-options').innerHTML = options.slice(0, 4).map((option, optionIndex) => `<button class="quiz-option" data-option="${optionIndex}">${escapeHTML(option)}</button>`).join('');
  $$('.quiz-option').forEach(button => button.addEventListener('click', () => answerQuiz(button, card, pair.answer)));
  quizSession.answered = false;
}

function answerQuiz(button, card, correctAnswer) {
  if (quizSession.answered) return;
  quizSession.answered = true;
  const selected = button.textContent;
  const correct = selected === correctAnswer;
  if (correct) quizSession.score += 1;
  recordResult(card, correct, 'quiz');
  $$('.quiz-option').forEach(option => {
    option.disabled = true;
    if (option.textContent === correctAnswer) option.classList.add('correct');
    else if (option === button && !correct) option.classList.add('incorrect');
  });
  $('#quiz-feedback').hidden = false;
  $('#quiz-feedback').textContent = correct ? '✓ To‘g‘ri! Barakalla.' : `To‘g‘ri javob: ${correctAnswer}`;
  $('#quiz-next').disabled = false;
  $('#quiz-score').textContent = String(quizSession.score);
}

function speak(text, lang) {
  if (!('speechSynthesis' in window)) { showToast('Bu brauzerda ovozli talaffuz qo‘llab-quvvatlanmaydi.'); return; }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = lang;
  utterance.rate = 0.88;
  window.speechSynthesis.speak(utterance);
}

function renderLibrary() {
  renderCategoryOptions();
  const query = ($('#library-search').value || '').trim().toLocaleLowerCase();
  const category = $('#library-category').value || 'all';
  const kind = $('#library-kind').value || 'all';
  const filtered = appState.cards.filter(card => {
    const matchesText = !query || [card.ru, card.uz, card.exampleRu, card.exampleUz, card.notes].join(' ').toLocaleLowerCase().includes(query);
    const matchesCategory = category === 'all' || card.category === category;
    const isExpression = /выражение|ibora|phrase|expression/i.test(card.pos) || card.ru.includes(' ') || card.uz.includes(' ');
    const matchesKind = kind === 'all' || (kind === 'expression' ? isExpression : !isExpression);
    return matchesText && matchesCategory && matchesKind;
  }).sort((a,b) => a.ru.localeCompare(b.ru, 'ru'));
  $('#library-summary').textContent = `${filtered.length} ta element${filtered.length === 1 ? '' : ''}`;
  if (!filtered.length) {
    $('#word-list').innerHTML = '<div class="empty-state">Hech narsa topilmadi. Qidiruv yoki filtrni o‘zgartiring.</div>';
    return;
  }
  $('#word-list').innerHTML = filtered.slice(0, 250).map(card => `
    <article class="word-item" data-word-id="${escapeHTML(card.id)}">
      <div class="word-content"><div class="word-pair"><div><strong>${escapeHTML(card.ru)}</strong><small>Русский</small></div><div><strong>${escapeHTML(card.uz)}</strong><small>O‘zbekcha</small></div></div><span class="word-category">${escapeHTML(card.category)} · ${card.reps ? `${card.reps} marta takrorlangan` : 'Yangi'}</span></div>
      <div class="word-tools"><button type="button" class="speak-word" data-lang="ru-RU" data-value="${escapeHTML(card.ru)}" aria-label="Ruscha tinglash">🔊</button><button type="button" class="edit-word" aria-label="Tahrirlash">✎</button><button type="button" class="delete-word" aria-label="O‘chirish">×</button></div>
    </article>`).join('');
  $$('.speak-word').forEach(button => button.addEventListener('click', () => speak(button.dataset.value, button.dataset.lang)));
  $$('.edit-word').forEach(button => button.addEventListener('click', () => openWordDialog(button.closest('.word-item').dataset.wordId)));
  $$('.delete-word').forEach(button => button.addEventListener('click', () => deleteWord(button.closest('.word-item').dataset.wordId)));
}

function openWordDialog(id = null) {
  const card = id ? appState.cards.find(item => item.id === id) : null;
  $('#word-form').reset();
  $('#edit-word-id').value = card ? card.id : '';
  $('#word-dialog-title').textContent = card ? 'So‘zni tahrirlash' : 'Yangi so‘z qo‘shish';
  $('#word-ru').value = card?.ru || '';
  $('#word-uz').value = card?.uz || '';
  $('#word-category').value = card?.category || 'Kundalik muloqot';
  $('#word-example-ru').value = card?.exampleRu || '';
  $('#word-example-uz').value = card?.exampleUz || '';
  $('#word-notes').value = card?.notes || '';
  $('#word-dialog').showModal();
  setTimeout(() => $('#word-ru').focus(), 60);
}

function saveWordFromForm(event) {
  event.preventDefault();
  const id = $('#edit-word-id').value;
  const ru = $('#word-ru').value.trim();
  const uz = $('#word-uz').value.trim();
  if (!ru || !uz) return;
  const existing = id ? appState.cards.find(card => card.id === id) : null;
  const card = normalizeCard({
    ...(existing || {}), id: existing?.id || makeId(), ru, uz,
    category: $('#word-category').value.trim() || 'Kundalik muloqot',
    exampleRu: $('#word-example-ru').value.trim(), exampleUz: $('#word-example-uz').value.trim(),
    notes: $('#word-notes').value.trim(), pos: existing?.pos || 'выражение',
    reps: existing?.reps || 0, correct: existing?.correct || 0, incorrect: existing?.incorrect || 0,
    streak: existing?.streak || 0, intervalDays: existing?.intervalDays || 0,
    dueAt: existing?.dueAt || 0, lastReviewed: existing?.lastReviewed || null
  });
  if (existing) appState.cards = appState.cards.map(item => item.id === id ? card : item);
  else appState.cards.unshift(card);
  $('#word-dialog').close();
  persistState();
  renderLibrary(); renderHome();
  showToast(existing ? 'So‘z yangilandi.' : 'Yangi so‘z qo‘shildi.');
}

function deleteWord(id) {
  const card = appState.cards.find(item => item.id === id);
  if (!card || !confirm(`“${card.ru}” lug‘atdan o‘chirilsinmi?`)) return;
  appState.cards = appState.cards.filter(item => item.id !== id);
  persistState(); renderLibrary(); renderHome(); renderStats();
  showToast('So‘z o‘chirildi.');
}

function getStreak() {
  const dates = new Set(appState.logs.map(log => log.date));
  let check = new Date();
  if (!dates.has(todayKey(check))) check.setDate(check.getDate() - 1);
  let count = 0;
  while (dates.has(todayKey(check))) { count += 1; check.setDate(check.getDate() - 1); }
  return count;
}

function renderStats() {
  const totalReviews = appState.logs.length;
  const correctReviews = appState.logs.filter(log => log.result).length;
  const reviewedCards = new Set(appState.logs.map(log => log.cardId)).size;
  const mastered = appState.cards.filter(card => card.streak >= 2 && card.correct >= 2).length;
  const accuracy = totalReviews ? Math.round(correctReviews / totalReviews * 100) : 0;
  $('#streak-value').textContent = String(getStreak());
  $('#stats-grid').innerHTML = [
    [appState.cards.length, 'Jami so‘z va iboralar'], [reviewedCards, 'Mashq qilingan'],
    [totalReviews, 'Jami takrorlashlar'], [`${accuracy}%`, 'To‘g‘ri javoblar']
  ].map(([value,label]) => `<div class="stat-tile"><strong>${value}</strong><span>${label}</span></div>`).join('');
  const days = [];
  const now = new Date();
  for (let i=6;i>=0;i--) { const date = new Date(now); date.setDate(date.getDate()-i); const key=todayKey(date); days.push({key,label:new Intl.DateTimeFormat('uz-UZ',{weekday:'short'}).format(date).replace('.',''),count:appState.logs.filter(log=>log.date===key).length,isToday:i===0}); }
  const max = Math.max(1,...days.map(day=>day.count));
  $('#week-chart').innerHTML = days.map(day=>`<div class="chart-col ${day.isToday?'today':''}"><div class="chart-bar-wrap"><span class="chart-bar" style="height:${Math.max(3,day.count/max*90)}px"></span></div><small>${escapeHTML(day.label)}</small></div>`).join('');
  const mastery = appState.cards.length ? Math.round(mastered / appState.cards.length * 100) : 0;
  $('#mastery-percent').textContent = `${mastery}%`;
  $('#mastery-bar').style.width = `${mastery}%`;
  $('#mastery-caption').textContent = `${mastered} ta so‘z kamida ikki marta ketma-ket to‘g‘ri javob bilan mustahkamlangan.`;
  const categories = getCategories();
  $('#category-stats').innerHTML = categories.length ? categories.map(category => {
    const items=appState.cards.filter(card=>card.category===category);
    const learned=items.filter(card=>card.reps>0).length;
    const percent=items.length?Math.round(learned/items.length*100):0;
    return `<div class="cat-stat-row"><span>${escapeHTML(category)}</span><strong>${learned}/${items.length}</strong><div class="cat-bar"><span style="width:${percent}%"></span></div></div>`;
  }).join('') : '<p class="muted small">Hozircha mavzular mavjud emas.</p>';
}

function renderBackup() {
  const last = appState.settings.lastBackupExportedAt;
  $('#backup-last-export').textContent = last ? `Oxirgi zaxira nusxasi: ${new Date(last).toLocaleString('uz-UZ')}` : 'Ma’lumotlar faqat ushbu qurilmada saqlanadi.';
}

function csvEscape(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function createCSV(cards) {
  const rows = [CSV_HEADERS.join(',')];
  for (const card of cards) {
    const values = [card.ru,card.uz,card.pos,card.forms,card.pronRu,card.pronUz,card.exampleRu,card.exampleUz,card.notes,card.category];
    rows.push(values.map(csvEscape).join(','));
  }
  return '\uFEFF' + rows.join('\r\n');
}

function parseCSV(text) {
  const input = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i=0;i<input.length;i++) {
    const ch=input[i];
    if (quoted) {
      if (ch === '"' && input[i+1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field=''; }
    else if (ch === '\n') { row.push(field.replace(/\r$/, '')); if (row.some(v=>v.trim())) rows.push(row); row=[]; field=''; }
    else field += ch;
  }
  row.push(field.replace(/\r$/, ''));
  if (row.some(v=>v.trim())) rows.push(row);
  if (rows.length < 2) throw new Error('CSV faylida ma’lumot topilmadi.');
  const headers = rows[0].map(h=>h.trim().toLowerCase());
  const index = (aliases) => headers.findIndex(header => aliases.includes(header));
  const map = {
    ru:index(['russian','ruscha','русский','ru']), uz:index(['uzbek','o‘zbekcha','o`zbekcha','uzbekcha','ўзбекча','uz']),
    pos:index(['partofspeech','part of speech','pos','so‘z turi','so’z turi']),
    forms:index(['wordforms','word forms','forms','so‘z shakllari']),
    pronRu:index(['pronunciationrussian','pronunciation russian']), pronUz:index(['pronunciationuzbek','pronunciation uzbek']),
    exampleRu:index(['examplerussian','example russian','misol ruscha']), exampleUz:index(['exampleuzbek','example uzbek','misol o‘zbekcha']),
    notes:index(['notes','izoh','eslatma']), category:index(['category','mavzu','kategoriya'])
  };
  if (map.ru < 0 || map.uz < 0) throw new Error('CSV ustunlarida Russian va Uzbek maydonlari bo‘lishi kerak.');
  return rows.slice(1).map(values=>normalizeCard({
    ru:values[map.ru], uz:values[map.uz], pos:map.pos>=0?values[map.pos]:'', forms:map.forms>=0?values[map.forms]:'',
    pronRu:map.pronRu>=0?values[map.pronRu]:'', pronUz:map.pronUz>=0?values[map.pronUz]:'',
    exampleRu:map.exampleRu>=0?values[map.exampleRu]:'', exampleUz:map.exampleUz>=0?values[map.exampleUz]:'',
    notes:map.notes>=0?values[map.notes]:'', category:map.category>=0?values[map.category]:'Import qilingan'
  })).filter(card=>card.ru && card.uz);
}

async function shareOrDownload(filename, content, mime) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const file = new File([blob], filename, { type: blob.type || mime });
  if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
    try { await navigator.share({ files: [file], title: filename, text: 'Sayr fayli' }); return 'shared'; }
    catch (error) { if (error.name === 'AbortError') return 'cancelled'; }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.rel = 'noopener';
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return 'downloaded';
}

async function exportFullBackup() {
  const backup = {
    format: 'sayr-backup', version: 1, appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    description: 'Sayr full backup: vocabulary, review schedule, study history and settings.',
    state: appState
  };
  const result = await shareOrDownload(`Sayr-backup-${todayKey()}.json`, JSON.stringify(backup, null, 2), 'application/json');
  if (result === 'cancelled') return;
  appState.settings.lastBackupExportedAt = new Date().toISOString();
  await persistState(); renderBackup();
  showToast(result === 'shared' ? 'Zaxira fayli ulashish oynasida ochildi.' : 'To‘liq zaxira nusxasi yuklab olindi.');
}

async function importFullBackup(file) {
  if (!file) return;
  try {
    const backup = JSON.parse(await file.text());
    if (backup.format !== 'sayr-backup' || !backup.state || !Array.isArray(backup.state.cards)) throw new Error('Bu Sayr zaxira fayli emas yoki fayl buzilgan.');
    const restored = normalizeState(backup.state);
    if (!restored.cards.length) throw new Error('Zaxira faylida lug‘at topilmadi.');
    const proceed = confirm(`${restored.cards.length} ta so‘z va ${restored.logs.length} ta o‘rganish yozuvi tiklanadi. Hozirgi telefondagi ma’lumotlar almashtiriladi. Davom etasizmi?`);
    if (!proceed) return;
    appState = restored;
    await persistState();
    renderAll();
    showToast(`${restored.cards.length} ta so‘z va tarix muvaffaqiyatli tiklandi.`);
  } catch (error) { showToast(error.message || 'Zaxira faylini o‘qib bo‘lmadi.'); }
  finally { $('#backup-file').value=''; }
}

async function importCSVFile(file) {
  if (!file) return;
  try {
    const parsed = parseCSV(await file.text());
    if (!parsed.length) throw new Error('Import qilish uchun yaroqli qator topilmadi.');
    let added=0, updated=0;
    for (const incoming of parsed) {
      const existing = appState.cards.find(card => card.ru.toLocaleLowerCase() === incoming.ru.toLocaleLowerCase() && card.uz.toLocaleLowerCase() === incoming.uz.toLocaleLowerCase());
      if (existing) {
        Object.assign(existing, {pos:incoming.pos, forms:incoming.forms, pronRu:incoming.pronRu, pronUz:incoming.pronUz, exampleRu:incoming.exampleRu, exampleUz:incoming.exampleUz, notes:incoming.notes, category:incoming.category});
        updated++;
      } else { appState.cards.push(incoming); added++; }
    }
    await persistState(); renderAll();
    showToast(`${added} ta yangi so‘z qo‘shildi, ${updated} ta mavjud so‘z yangilandi.`);
  } catch (error) { showToast(error.message || 'CSV faylini import qilib bo‘lmadi.'); }
  finally { $('#csv-file').value=''; }
}

function renderAll() {
  renderHome(); renderLibrary(); renderStats(); renderBackup();
  if (currentPage === 'home' || currentPage === 'library' || currentPage === 'stats' || currentPage === 'backup') goPage(currentPage);
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('./sw.js').then(() => console.info('Sayr offline cache registered')).catch(error => console.warn('Service worker registration failed:', error));
  }
}

function bindEvents() {
  $$('.nav-item').forEach(button => button.addEventListener('click', () => goPage(button.dataset.page)));
  $$('.direction-option').forEach(button => button.addEventListener('click', () => {
    appState.settings.direction = button.dataset.direction;
    persistState(); renderHome();
    showToast(button.dataset.direction === 'ru-uz' ? 'Ruscha → O‘zbekcha yo‘nalishi tanlandi.' : 'O‘zbekcha → Ruscha yo‘nalishi tanlandi.');
  }));
  $('#study-category').addEventListener('change', () => { appState.settings.category = $('#study-category').value; persistState(); });
  $('#start-flashcards').addEventListener('click', () => beginStudy('flashcards'));
  $('#start-quiz').addEventListener('click', () => beginStudy('quiz'));
  $('#exit-study').addEventListener('click', () => goPage('home'));
  $$('[data-rating]').forEach(button => button.addEventListener('click', () => advanceStudy(button.dataset.rating)));
  $('#skip-card').addEventListener('click', () => {
    if (studySession && studySession.index >= studySession.cards.length) goPage('home');
    else if (studySession) { studySession.index++; renderStudy(); }
  });
  $('#exit-quiz').addEventListener('click', () => goPage('home'));
  $('#library-search').addEventListener('input', renderLibrary);
  $('#library-category').addEventListener('change', renderLibrary);
  $('#library-kind').addEventListener('change', renderLibrary);
  $('#add-word').addEventListener('click', () => openWordDialog());
  $('#word-form').addEventListener('submit', saveWordFromForm);
  $('#close-word-dialog').addEventListener('click', () => $('#word-dialog').close());
  $('#cancel-word').addEventListener('click', () => $('#word-dialog').close());
  $('#export-backup').addEventListener('click', exportFullBackup);
  $('#import-backup').addEventListener('click', () => $('#backup-file').click());
  $('#backup-file').addEventListener('change', event => importFullBackup(event.target.files[0]));
  $('#export-csv').addEventListener('click', async () => {
    const result = await shareOrDownload(`Sayr-lugat-${todayKey()}.csv`, createCSV(appState.cards), 'text/csv;charset=utf-8');
    if (result !== 'cancelled') showToast(result === 'shared' ? 'CSV fayli ulashish oynasida ochildi.' : 'CSV lug‘at eksport qilindi.');
  });
  $('#import-csv').addEventListener('click', () => $('#csv-file').click());
  $('#csv-file').addEventListener('change', event => importCSVFile(event.target.files[0]));
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault(); deferredInstallPrompt = event; $('#install-button').hidden = false;
  });
  $('#install-button').addEventListener('click', async () => {
    if (!deferredInstallPrompt) { showToast('Safari’da Ulashish → Add to Home Screen tugmasini tanlang.'); return; }
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null; $('#install-button').hidden = true;
  });
  window.addEventListener('appinstalled', () => showToast('Sayr bosh ekranga o‘rnatildi.'));
  window.addEventListener('online', updateConnectionStatus);
  window.addEventListener('offline', updateConnectionStatus);
}

function updateConnectionStatus() {
  const pill = $('#connection-status');
  pill.classList.toggle('offline', !navigator.onLine);
  pill.innerHTML = `<i></i>${navigator.onLine ? 'Onlayn' : 'Offline'}`;
}

async function init() {
  try {
    appState = await loadState();
    if (!appState.cards.length) throw new Error('Lug‘at bo‘sh. Sahifani qayta yuklang.');
    await persistState();
    bindEvents();
    renderAll();
    updateConnectionStatus();
    registerServiceWorker();
  } catch (error) {
    console.error(error);
    $('#app-main').innerHTML = `<div class="empty-state"><h2>Sayr yuklanmadi</h2><p>${escapeHTML(error.message)}</p><button class="button button-main" onclick="location.reload()">Qayta yuklash</button></div>`;
  }
}

document.addEventListener('DOMContentLoaded', init);
