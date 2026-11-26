import { loadState, saveState, makeId, exportState, importState, createFreshState, getStorageMode, saveLocalFile, readLocalFile, deleteLocalFile, clearLocalFiles } from './store.js';

const FSRS = globalThis.FSRS;
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const routeTitles = { dashboard: 'Accueil', courses: 'Mes cours', planning: 'Mon planning', tutor: 'Professeur IA', profile: 'Mon profil', exams: 'Mes examens', subjects: 'Mes matières', flashcards: 'Flashcards', progress: 'Mon activité' };
const pageScenes = {
  courses: { label: 'BIBLIOTHÈQUE VIVANTE', front: 'COURS', mid: 'NOTES', back: 'R.' },
  planning: { label: 'TEMPS · FOCUS', front: '25:00', mid: 'SESSION', back: '07' },
  tutor: { label: 'IDÉES EN ÉCHANGE', front: '?', mid: '✦', back: '…' },
  profile: { label: 'TON PARCOURS', front: 'r.', mid: '✦', back: '01' },
  exams: { label: 'JOUR J · PLAN', front: 'J−07', mid: 'PLAN', back: '✓' },
  subjects: { label: 'MATIÈRES EN LIEN', front: 'BIO', mid: 'MATHS', back: 'R.' },
  flashcards: { label: 'RAPPEL ACTIF', front: 'RÉPONSE', mid: 'QUESTION', back: '01' },
  progress: { label: 'TES PROGRÈS', front: '7 JOURS', mid: 'FOCUS', back: '↗' }
};
const subjectColors = { green: ['#e7f1e8', '#598566', '#194338', '#9ce8c8'], blue: ['#e8effb', '#617faa', '#203a58', '#abd0ff'], peach: ['#fff0e1', '#b9804f', '#4a3428', '#ffd0a0'], purple: ['#efecfb', '#8376b5', '#363154', '#d3caff'], pink: ['#fdebed', '#b76e7b', '#4c303f', '#ffc5dc'] };
let state;
let fsrsScheduler;
let route = 'dashboard';
let weekStart = mondayOf(new Date());
let selectedDate = dateKey(new Date());
let taskFilter = 'all';
let courseQuery = '';
let courseSubjectFilter = 'all';
let subjectFilter = 'all';
let progressRange = 7;
let cardFilter = 'due';
let selectedDeckId = null;
let currentCardId = null;
let flipped = false;
let tutorApiAvailable = false;
let tutorApiStatusText = 'Vérification de Gemini…';
let tutorRequestId = 0;
let tutorAbortController = null;
let tutorCourseContext = 'all';
let modalContext = null;
let searchMatches = [];
let timerInterval = null;
let tutorReplyTimer = null;
let toastTimer = null;

function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return year + '-' + month + '-' + day;
}
function parseDay(key) { const parts = String(key || '').split('-').map(Number); return new Date(parts[0], parts[1] - 1, parts[2], 12); }
function mondayOf(date) { const result = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12); result.setDate(result.getDate() - ((result.getDay() + 6) % 7)); return result; }
function addDays(date, amount) { const result = new Date(date); result.setDate(result.getDate() + amount); return result; }
function formatDate(date, options = { weekday: 'short', day: 'numeric', month: 'short' }) { return new Intl.DateTimeFormat('fr-FR', options).format(date); }
function escapeHTML(value) { return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])); }
function toast(message) { const element = $('#toast'); element.textContent = message; element.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => element.classList.remove('show'), 2400); }
function subjectFor(id) { return state.subjects.find((item) => item.id === id); }
function deckFor(id) { return state.decks.find((item) => item.id === id); }
function subjectPalette(color) { const palette = subjectColors[color] || subjectColors.green; return state?.preferences?.theme === 'dark' ? [palette[2], palette[3]] : palette.slice(0, 2); }
function getSchedule(card, now = new Date()) {
  if (!card?.fsrs || !card.fsrs.dueAt) return fsrsScheduler.newCard({ now });
  const parsedDue = new Date(card.fsrs.dueAt);
  const parsedReview = card.fsrs.lastReviewAt ? new Date(card.fsrs.lastReviewAt) : null;
  if (Number.isNaN(parsedDue.getTime())) return fsrsScheduler.newCard({ now });
  return { ...card.fsrs, dueAt: parsedDue, lastReviewAt: parsedReview && !Number.isNaN(parsedReview.getTime()) ? parsedReview : null };
}
function dueAt(card) { const date = card?.fsrs?.dueAt ? new Date(card.fsrs.dueAt) : new Date(0); return Number.isNaN(date.getTime()) ? new Date(0) : date; }
function isCardDue(card, now = new Date()) { return dueAt(card).getTime() <= now.getTime(); }
function dateText(date) { return formatDate(date, { weekday: 'short', day: 'numeric', month: 'short' }); }
function dueText(date, now = new Date()) {
  const minutes = Math.max(0, Math.round((date.getTime() - now.getTime()) / 60000));
  if (minutes < 1) return 'dans moins d’une minute';
  if (minutes < 60) return 'dans ' + minutes + ' min';
  if (dateKey(date) === dateKey(now)) return 'aujourd’hui à ' + new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(date);
  if (dateKey(date) === dateKey(addDays(now, 1))) return 'demain';
  return dateText(date);
}
function sortTasks(items) { return [...items].sort((a, b) => a.date.localeCompare(b.date) || String(a.startTime || '09:00').localeCompare(String(b.startTime || '09:00')) || (a.status === b.status ? a.createdAt - b.createdAt : a.status === 'done' ? 1 : -1)); }
function minutesToTime(time, duration = 25) { const [hours, minutes] = String(time || '09:00').split(':').map(Number); const total = Math.max(0, hours * 60 + minutes + Number(duration || 25)); return String(Math.floor(total / 60) % 24).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0'); }
function taskTimeRange(task) { const start = task.startTime || '09:00'; return start + ' – ' + minutesToTime(start, task.duration); }
function sortDayTasks(items) { return [...items].sort((a, b) => String(a.startTime || '09:00').localeCompare(String(b.startTime || '09:00')) || a.createdAt - b.createdAt); }
function weekKeys(start = weekStart) { return Array.from({ length: 7 }, (_, index) => dateKey(addDays(start, index))); }
function weekSessions() { const keys = weekKeys(mondayOf(new Date())); return state.sessions.filter((session) => keys.includes(session.date)); }
function weekTasks() { const keys = weekKeys(mondayOf(new Date())); return state.tasks.filter((task) => keys.includes(task.date)); }
function firstName() { return (state.profile.name || 'Étudiant').trim().split(/\s+/)[0] || 'Étudiant'; }
async function persist() { state = await saveState(state); }

function navigate(nextRoute) {
  if (!routeTitles[nextRoute]) nextRoute = 'dashboard';
  const previousRoute = route;
  route = nextRoute;
  if (location.hash !== '#' + route) {
    if (previousRoute && previousRoute !== route) history.pushState({ route }, '', '#' + route);
    else history.replaceState({ route }, '', '#' + route);
  }
  $$('.view').forEach((view) => view.classList.toggle('active', view.id === 'view-' + route));
  $$('.view').forEach((view) => view.setAttribute('aria-hidden', String(view.id !== 'view-' + route)));
  $$('.nav-item').forEach((item) => {
    const active = item.dataset.route === route;
    item.classList.toggle('active', active);
    if (active) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });
  $('#breadcrumb-title').textContent = routeTitles[route];
  document.body.classList.remove('menu-open');
  $('#sidebar').classList.remove('mobile-open');
  $('#mobile-menu').setAttribute('aria-expanded', 'false');
  if (route === 'planning') renderPlanner();
  if (route === 'courses') renderCourses();
  if (route === 'tutor') renderTutor();
  if (route === 'profile') renderProfilePage();
  if (route === 'exams') renderExams();
  if (route === 'subjects') renderSubjects();
  if (route === 'flashcards') renderFlashcards();
  if (route === 'progress') renderProgress();
}

function bindHeroParallax() {
  const hero = $('#dashboard-hero');
  const motion = window.matchMedia?.('(pointer: fine) and (prefers-reduced-motion: no-preference)');
  if (!hero || !motion?.matches) return;
  let frame = 0;
  const reset = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    hero.style.setProperty('--hero-tilt-x', '0deg');
    hero.style.setProperty('--hero-tilt-y', '0deg');
    hero.style.setProperty('--hero-glow-x', '76%');
    hero.style.setProperty('--hero-glow-y', '38%');
  };
  hero.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
    const bounds = hero.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const x = (event.clientX - bounds.left) / bounds.width - 0.5;
    const y = (event.clientY - bounds.top) / bounds.height - 0.5;
    if (frame) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      hero.style.setProperty('--hero-tilt-x', `${(-y * 5).toFixed(2)}deg`);
      hero.style.setProperty('--hero-tilt-y', `${(x * 7).toFixed(2)}deg`);
      hero.style.setProperty('--hero-glow-x', `${(76 + x * 18).toFixed(1)}%`);
      hero.style.setProperty('--hero-glow-y', `${(38 + y * 22).toFixed(1)}%`);
      frame = 0;
    });
  }, { passive: true });
  hero.addEventListener('pointerleave', reset, { passive: true });
  motion.addEventListener?.('change', (event) => { if (!event.matches) reset(); });
}

function bindPageScenes() {
  Object.entries(pageScenes).forEach(([name, sceneData]) => {
    const heading = $('#view-' + name + ' .page-heading');
    if (!heading || heading.querySelector('.page-scene')) return;
    const scene = document.createElement('div');
    scene.className = 'page-scene';
    scene.dataset.scene = name;
    scene.setAttribute('aria-hidden', 'true');
    scene.innerHTML = '<span class="scene-ambient"></span><span class="scene-orbit scene-orbit-one"><i></i></span><span class="scene-orbit scene-orbit-two"><i></i></span><span class="scene-orbit scene-orbit-three"></span><span class="scene-object"><span class="scene-layer scene-layer-back"><i></i><b>' + sceneData.back + '</b></span><span class="scene-layer scene-layer-mid"><i></i><b>' + sceneData.mid + '</b></span><span class="scene-layer scene-layer-front"><i></i><b>' + sceneData.front + '</b><small></small></span><span class="scene-object-glint"></span></span><span class="scene-satellite scene-satellite-one">✦</span><span class="scene-satellite scene-satellite-two">↗</span><span class="scene-caption"><i></i>' + sceneData.label + '</span>';
    const action = Array.from(heading.children).find((child) => child !== heading.firstElementChild);
    heading.insertBefore(scene, action || null);
  });

  const motion = window.matchMedia?.('(pointer: fine) and (prefers-reduced-motion: no-preference)');
  if (!motion?.matches) return;
  $$('.page-scene').forEach((scene) => {
    let frame = 0;
    scene.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
      const bounds = scene.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const x = (event.clientX - bounds.left) / bounds.width - .5;
      const y = (event.clientY - bounds.top) / bounds.height - .5;
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        scene.style.setProperty('--scene-tilt-x', (-y * 8).toFixed(2) + 'deg');
        scene.style.setProperty('--scene-tilt-y', (x * 10).toFixed(2) + 'deg');
        scene.style.setProperty('--scene-light-x', (50 + x * 42).toFixed(1) + '%');
        scene.style.setProperty('--scene-light-y', (38 + y * 36).toFixed(1) + '%');
      });
    });
    scene.addEventListener('pointerleave', () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      scene.style.setProperty('--scene-tilt-x', '0deg');
      scene.style.setProperty('--scene-tilt-y', '0deg');
      scene.style.setProperty('--scene-light-x', '50%');
      scene.style.setProperty('--scene-light-y', '38%');
    });
  });
}

function renderProfile() {
  const name = state.profile.name || 'Étudiant';
  const initial = Array.from(name.trim())[0] || 'É';
  $('#profile-name-side').textContent = name;
  $('#profile-level-side').textContent = state.profile.level || 'Mon compte';
  $('#profile-avatar').textContent = initial.toLocaleUpperCase('fr-FR');
  $('#profile-open-top').textContent = initial.toLocaleUpperCase('fr-FR');
  const dark = state.preferences.theme === 'dark';
  document.body.classList.toggle('theme-dark', dark);
  const themeToggle = $('#theme-toggle');
  if (themeToggle) {
    themeToggle.setAttribute('aria-pressed', String(dark));
    themeToggle.setAttribute('aria-label', dark ? 'Activer le mode clair' : 'Activer le mode sombre');
    themeToggle.title = dark ? 'Passer au thème clair' : 'Passer au thème sombre';
  }
  const themeColor = $('meta[name="theme-color"]');
  if (themeColor) themeColor.content = dark ? '#0b1220' : '#f5f7fb';
  $('#subject-count').textContent = state.subjects.length;
  $('#card-count').textContent = state.cards.length;
  $('#exam-count').textContent = state.exams.length;
  $('#course-count').textContent = state.courses.length;
  $('#dashboard-title').textContent = 'Bonjour, ' + firstName() + ' 👋';
  const profileForm = $('#profile-form');
  if (profileForm && !profileForm.contains(document.activeElement)) {
    $('#profile-name-field').value = name;
    $('#profile-level-field').value = state.profile.level || '';
    $('#profile-program-field').value = state.profile.program || '';
    $('#profile-school-field').value = state.profile.institution || '';
    $('#profile-goal-field').value = state.profile.academicGoal || '';
  }
  if ($('#profile-large-avatar')) $('#profile-large-avatar').textContent = initial.toLocaleUpperCase('fr-FR');
  if ($('#profile-page-name')) $('#profile-page-name').textContent = name;
  if ($('#profile-page-meta')) $('#profile-page-meta').textContent = [state.profile.program, state.profile.level, state.profile.institution].filter(Boolean).join(' · ') || 'Complète ton parcours étudiant';
  if ($('#profile-page-goal')) $('#profile-page-goal').textContent = state.profile.academicGoal || 'Définis ton objectif académique';
}

function renderStreak() {
  const sessionsByDay = new Set(state.sessions.map((session) => session.date));
  let streak = 0;
  const today = new Date();
  for (let offset = 0; offset < 365; offset++) {
    const key = dateKey(addDays(today, -offset));
    if (sessionsByDay.has(key)) streak++;
    else if (offset === 0) continue;
    else break;
  }
  const days = Array.from({ length: 7 }, (_, index) => addDays(mondayOf(new Date()), index));
  $('#streak-box').innerHTML = '<div class="streak-heading"><span>Ta régularité</span><span>🔥 ' + streak + ' j</span></div><div class="streak-days">' + days.map((day) => {
    const key = dateKey(day); const label = new Intl.DateTimeFormat('fr-FR', { weekday: 'narrow' }).format(day);
    return '<div class="streak-day ' + (sessionsByDay.has(key) ? 'done' : '') + '">' + escapeHTML(label) + '<span>' + (sessionsByDay.has(key) ? '✓' : day.getDate()) + '</span></div>';
  }).join('') + '</div>';
}

function renderDashboard() {
  const now = new Date();
  const today = dateKey(now);
  $('#today-label').textContent = formatDate(now, { weekday: 'long', day: 'numeric', month: 'long' });
  const weekTaskList = weekTasks();
  const completed = weekTaskList.filter((task) => task.status === 'done').length;
  const minutes = weekSessions().reduce((sum, session) => sum + Number(session.minutes || 0), 0);
  const goal = Math.max(60, Number(state.preferences.weeklyGoalMinutes) || 360);
  const dueCards = state.cards.filter((card) => isCardDue(card)).length;
  const subjectsStudied = new Set(state.courses.map((course) => course.subjectId || course.subjectName).filter(Boolean)).size;
  const recentReviews = state.reviewLogs.filter((log) => new Date(log.reviewedAt).getTime() >= Date.now() - 7 * 86400000);
  const recallRate = recentReviews.length ? Math.round(recentReviews.filter((log) => log.recalled).length / recentReviews.length * 100) + '% de rappels réussis · 7 j' : 'Aucun rappel enregistré cette semaine';
  $('#overview-grid').innerHTML = '<article class="focus-card"><div class="focus-head"><div class="card-title">Temps consacré cette semaine</div><div><button class="focus-start" data-action="timer-toggle" id="timer-toggle">▶ Session ' + escapeHTML(state.preferences.pomodoroMinutes) + ' min</button> <button class="focus-start" data-action="timer-stop" id="timer-stop" hidden>■ Arrêter</button></div></div><div class="focus-time"><span id="study-time-total">' + Math.floor(minutes / 60) + ' h ' + String(minutes % 60).padStart(2, '0') + '</span> <small>/ ' + Math.floor(goal / 60) + ' h cette semaine</small></div><div class="focus-note" id="timer-status">' + (minutes >= goal ? 'Objectif hebdomadaire atteint. Bravo !' : 'Encore ' + Math.floor((goal - minutes) / 60) + ' h ' + String((goal - minutes) % 60).padStart(2, '0') + ' pour atteindre ton objectif.') + '</div><div class="progress-track"><div class="progress-fill" style="width:' + Math.min(100, minutes / goal * 100) + '%"></div></div></article>' +
    '<article class="stat-card"><div class="stat-top"><span>Matières étudiées</span><span class="stat-icon">◈</span></div><div class="stat-number">' + subjectsStudied + '</div><div class="stat-note">Avec des cours enregistrés</div></article>' +
    '<article class="stat-card"><div class="stat-top"><span>Cours conservés</span><span class="stat-icon">▤</span></div><div class="stat-number">' + state.courses.length + '</div><div class="stat-note">' + completed + '/' + weekTaskList.length + ' tâches terminées cette semaine</div></article>' +
    '<article class="stat-card"><div class="stat-top"><span>À réviser aujourd’hui</span><span class="stat-icon">✦</span></div><div class="stat-number">' + dueCards + '</div><div class="stat-note">' + escapeHTML(recallRate) + '</div></article>';
  const todaysTasks = sortDayTasks(state.tasks.filter((task) => task.date === today));
  $('#today-task-caption').textContent = todaysTasks.length ? todaysTasks.length + ' tâche' + (todaysTasks.length === 1 ? '' : 's') + ' planifiée' + (todaysTasks.length === 1 ? '' : 's') : 'Aucune tâche prévue pour aujourd’hui';
  $('#today-tasks').innerHTML = taskListHTML(todaysTasks, 'Aujourd’hui, rien au programme', 'Tu peux ajouter une tâche ou prendre une pause bien méritée.');
  renderDashboardExtras(today);
  renderWeekStrip();
  renderTimer();
}

function courseSubjectKey(course) { return course.subjectId || 'name:' + (course.subjectName || 'Sans matière').toLocaleLowerCase('fr-FR'); }
function courseSubjectName(course) { return course.subjectName || subjectFor(course.subjectId)?.name || 'Sans matière'; }
function courseFileSize(bytes) { const size = Number(bytes || 0); return size >= 1048576 ? (size / 1048576).toFixed(1) + ' Mo' : Math.max(1, Math.round(size / 1024)) + ' Ko'; }
function orderedCourses() { return [...state.courses].sort((a, b) => b.learnedAt.localeCompare(a.learnedAt) || b.createdAt - a.createdAt); }

function renderDashboardExtras(today) {
  const recent = orderedCourses().slice(0, 3);
  $('#recent-courses').innerHTML = recent.length ? recent.map((course) => '<button class="recent-course-row" data-action="edit-course" data-id="' + escapeHTML(course.id) + '"><span class="course-subject-mark">' + escapeHTML(subjectFor(course.subjectId)?.emoji || '📘') + '</span><span><strong>' + escapeHTML(course.title) + '</strong><small>' + escapeHTML(courseSubjectName(course)) + ' · ' + escapeHTML(formatDate(parseDay(course.learnedAt))) + '</small></span><span class="row-arrow">↗</span></button>').join('') : '<div class="empty-state"><div class="empty-icon">📚</div><strong>Ta bibliothèque commence ici</strong>Ajoute ton premier cours pour le retrouver sur ton dashboard.</div>';
  const upcoming = sortTasks(state.tasks.filter((task) => task.status !== 'done' && task.date >= today)).slice(0, 4);
  $('#upcoming-revisions').innerHTML = upcoming.length ? upcoming.map((task) => '<div class="upcoming-row"><span class="upcoming-date"><strong>' + escapeHTML(new Intl.DateTimeFormat('fr-FR', { day: '2-digit' }).format(parseDay(task.date))) + '</strong><small>' + escapeHTML(new Intl.DateTimeFormat('fr-FR', { month: 'short' }).format(parseDay(task.date))) + '</small></span><span><strong>' + escapeHTML(task.title) + '</strong><small>' + escapeHTML(taskTimeRange(task)) + ' · ' + escapeHTML(subjectFor(task.subjectId)?.name || 'Révision') + '</small></span><button class="task-menu" data-action="edit-task" data-id="' + escapeHTML(task.id) + '" aria-label="Modifier la séance">✎</button></div>').join('') : '<div class="empty-state"><div class="empty-icon">✓</div><strong>Aucune révision planifiée</strong>Profite de ce temps pour souffler ou ajoute une séance.</div>';
}

function renderCourses() {
  const search = $('#course-search');
  const filter = $('#course-subject-filter');
  if (!search || !filter) return;
  if (search.value !== courseQuery) search.value = courseQuery;
  const oldValue = courseSubjectFilter;
  const subjectOptions = new Map();
  orderedCourses().forEach((course) => subjectOptions.set(courseSubjectKey(course), courseSubjectName(course)));
  filter.innerHTML = '<option value="all">Toutes les matières</option>' + [...subjectOptions].map(([key, name]) => '<option value="' + escapeHTML(key) + '">' + escapeHTML(name) + '</option>').join('');
  courseSubjectFilter = subjectOptions.has(oldValue) || oldValue === 'all' ? oldValue : 'all';
  filter.value = courseSubjectFilter;
  const courses = orderedCourses().filter((course) => {
    const text = (course.title + ' ' + course.description + ' ' + courseSubjectName(course)).toLocaleLowerCase('fr-FR');
    return (!courseQuery || text.includes(courseQuery.toLocaleLowerCase('fr-FR'))) && (courseSubjectFilter === 'all' || courseSubjectKey(course) === courseSubjectFilter);
  });
  const subjectCount = new Set(state.courses.map(courseSubjectKey)).size;
  $('#course-stats').innerHTML = '<div class="course-stat"><span class="course-stat-icon">▤</span><span><strong>' + state.courses.length + '</strong><small>Cours enregistrés</small></span></div><div class="course-stat"><span class="course-stat-icon">◈</span><span><strong>' + subjectCount + '</strong><small>Matières étudiées</small></span></div><div class="course-stat"><span class="course-stat-icon">PDF</span><span><strong>' + state.courses.filter((course) => course.fileId).length + '</strong><small>Documents importés</small></span></div>';
  $('#course-grid').innerHTML = courses.length ? courses.map((course) => '<article class="panel course-card"><div class="course-card-top"><span class="course-subject-mark">' + escapeHTML(subjectFor(course.subjectId)?.emoji || '📘') + '</span><span class="course-date-chip">' + escapeHTML(formatDate(parseDay(course.learnedAt))) + '</span></div><p class="eyebrow course-eyebrow">' + escapeHTML(courseSubjectName(course)) + '</p><h2>' + escapeHTML(course.title) + '</h2><p class="course-description">' + escapeHTML(course.description || 'Aucune description ajoutée.') + '</p>' + (course.fileId ? '<div class="course-file-chip"><span>▧</span><span><strong>' + escapeHTML(course.fileName || 'Document PDF') + '</strong><small>PDF · ' + escapeHTML(courseFileSize(course.fileSize)) + ' · stocké sur cet appareil</small></span></div>' : '<div class="course-file-empty">Aucun document lié</div>') + '<div class="course-card-actions">' + (course.fileId ? '<button class="secondary-button" data-action="course-pdf" data-id="' + escapeHTML(course.id) + '">Ouvrir le PDF ↗</button>' : '<button class="secondary-button" data-action="edit-course" data-id="' + escapeHTML(course.id) + '">Ajouter un PDF</button>') + '<button class="icon-button small" data-action="edit-course" data-id="' + escapeHTML(course.id) + '" aria-label="Modifier le cours">✎</button><button class="icon-button small course-delete" data-action="delete-course" data-id="' + escapeHTML(course.id) + '" aria-label="Supprimer le cours">×</button></div></article>').join('') : '<div class="panel empty-state course-empty"><div class="empty-icon">📘</div><strong>' + (state.courses.length ? 'Aucun cours correspondant' : 'Ta bibliothèque est vide') + '</strong>' + (state.courses.length ? 'Essaie un autre mot ou une autre matière.' : 'Ajoute un cours ou importe un PDF pour commencer.') + (state.courses.length ? '' : '<br><button class="primary-button" data-action="new-course">＋ Ajouter mon premier cours</button>') + '</div>';
}

function renderTutor() {
  const container = $('#tutor-messages');
  if (!container) return;
  state.tutorMessages = state.tutorMessages.map((message) => message.id === 'tutor-welcome' ? { ...message, text: 'Salut ! Je peux t’aider à comprendre tes cours, préparer un examen et construire un plan de révision. Choisis le contexte pédagogique à utiliser, puis pose ta question.' } : message);
  const courseSelect = $('#tutor-course-context');
  if (courseSelect) {
    const previous = tutorCourseContext;
    courseSelect.innerHTML = '<option value="all">Tout mon espace · cours, examens, cartes et planning</option>' + state.courses.filter((course) => course.fileId).map((course) => '<option value="' + escapeHTML(course.id) + '">' + escapeHTML(course.title + ' · PDF inclus') + '</option>').join('');
    if (previous !== 'all' && state.courses.some((course) => course.id === previous && course.fileId)) courseSelect.value = previous;
    else { tutorCourseContext = 'all'; courseSelect.value = 'all'; }
  }
  container.innerHTML = state.tutorMessages.map((message) => '<article class="tutor-message ' + (message.role === 'user' ? 'from-user' : 'from-assistant') + '">' + (message.role === 'assistant' ? '<span class="message-avatar">✳</span>' : '') + '<div class="message-body"><div class="message-name">' + (message.role === 'user' ? 'Toi' : 'Professeur Révise') + '</div><p>' + escapeHTML(message.text).replace(/\n/g, '<br>') + '</p><time>' + escapeHTML(new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(new Date(message.createdAt))) + '</time></div></article>').join('') + (tutorReplyTimer ? '<div class="tutor-message from-assistant"><span class="message-avatar">✳</span><div class="typing-indicator"><i></i><i></i><i></i></div></div>' : '');
  container.scrollTop = container.scrollHeight;
  const busy = Boolean(tutorReplyTimer);
  const status = $('#tutor-status');
  if (status) {
    status.classList.toggle('offline', !tutorApiAvailable);
    status.innerHTML = '<i></i><span>' + escapeHTML(tutorApiAvailable ? 'Gemini prêt' : tutorApiStatusText) + '</span>';
  }
  const consent = $('#tutor-ai-consent');
  if (consent) { consent.checked = Boolean(state.preferences.geminiConsent); consent.disabled = !tutorApiAvailable || busy; }
  $('#tutor-input').disabled = !tutorApiAvailable || busy;
  $('#tutor-form button[type="submit"]').disabled = !tutorApiAvailable || busy;
  $$('.suggestion-list button').forEach((button) => { button.disabled = !tutorApiAvailable || busy; });
  if (courseSelect) courseSelect.disabled = busy;
  const disclaimer = $('#tutor-disclaimer');
  if (disclaimer) disclaimer.textContent = tutorApiAvailable
    ? 'Les échanges ne sont pas conservés par Révise sur un serveur. L’offre gratuite Gemini peut utiliser les prompts et réponses pour améliorer les produits Google.'
    : 'Pour activer le professeur, configure une clé Gemini gratuite dans .env puis redémarre le serveur. Les étapes sont dans le README.';
  const fileNote = $('#tutor-file-note');
  if (fileNote) {
    const selectedCourse = state.courses.find((course) => course.id === tutorCourseContext && course.fileId);
    fileNote.textContent = tutorCourseContext === 'all' ? 'Tout le contexte est envoyé, sans PDF.' : selectedCourse ? 'Le PDF « ' + selectedCourse.fileName + ' » (5 Mo maximum) sera joint à la question.' : 'Aucun PDF ne sera envoyé.';
  }
}

async function refreshTutorStatus() {
  try {
    const response = await fetch('/api/tutor/status', { cache: 'no-store' });
    if (!response.ok) throw new Error('status');
    const result = await response.json();
    tutorApiAvailable = result.configured === true;
    tutorApiStatusText = tutorApiAvailable ? 'Gemini prêt' : 'Clé API à configurer';
  } catch {
    tutorApiAvailable = false;
    tutorApiStatusText = 'Serveur IA indisponible';
  }
  renderTutor();
}

function renderProfilePage() {
  // renderProfile owns the current form values and summary to avoid duplicating state logic.
  renderProfile();
}

function tutorStudyContext() {
  const subjects = state.subjects.map((subject) => ({ matiere: subject.name, notions: subject.detail })).slice(0, 20);
  const courses = orderedCourses().slice(0, 30).map((course) => ({ cours: course.title, matiere: courseSubjectName(course), description: course.description }));
  const exams = state.exams.slice(0, 20).map((exam) => ({ examen: exam.title, date: exam.date, matiere: subjectFor(exam.subjectId)?.name || '', chapitres: exam.topics.map((topic) => topic.title) }));
  const tasks = sortTasks(state.tasks.filter((task) => task.status !== 'done' || Number(task.completedAt) > Date.now() - 30 * 86400000)).slice(0, 20).map((task) => ({ tache: task.title, date: task.date, etat: task.status === 'done' ? 'terminée' : 'à faire', matiere: subjectFor(task.subjectId)?.name || '' }));
  const cards = state.cards.slice(0, 40).map((card) => ({ question: card.question, reponse: card.answer, matiere: subjectFor(deckFor(card.deckId)?.subjectId)?.name || '' }));
  return JSON.stringify({ matieres: subjects, cours: courses, examens: exams, planning: tasks, flashcards: cards }).slice(0, 12_000);
}

function bufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  return btoa(binary);
}

async function selectedTutorFile() {
  if (tutorCourseContext === 'all') return [];
  const course = state.courses.find((item) => item.id === tutorCourseContext && item.fileId);
  if (!course) return [];
  const file = await readLocalFile(course.fileId);
  if (!file) throw new Error('Le PDF de ce cours est introuvable. Réimporte-le depuis la bibliothèque de cours.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Ce PDF dépasse la limite de 5 Mo pour le professeur. Choisis plutôt « Tout mon espace » ou un autre cours.');
  return [{ name: course.fileName || course.title + '.pdf', mimeType: 'application/pdf', data: bufferToBase64(await file.arrayBuffer()) }];
}

async function sendTutorMessage(messageText) {
  const text = String(messageText || '').trim();
  if (!text || tutorReplyTimer || !tutorApiAvailable) return;
  if (!state.preferences.geminiConsent) { $('#tutor-ai-consent')?.focus(); toast('Confirme d’abord l’envoi de tes données pédagogiques à Google Gemini.'); return; }
  const history = state.tutorMessages.slice(-10).map((message) => ({ role: message.role === 'user' ? 'user' : 'model', text: message.text }));
  if (history[0]?.role === 'model') history.shift();
  if (history.at(-1)?.role === 'user') history.pop();
  const requestId = ++tutorRequestId;
  tutorAbortController = new AbortController();
  state.tutorMessages.push({ id: makeId('message'), role: 'user', text, createdAt: new Date().toISOString() });
  tutorReplyTimer = true;
  renderTutor();
  try { await persist(); } catch (error) { console.warn('L’historique local du professeur n’a pas pu être sauvegardé.', error); }
  try {
    const files = await selectedTutorFile();
    const response = await fetch('/api/tutor', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: tutorAbortController.signal,
      body: JSON.stringify({ message: text, history, context: tutorStudyContext(), files })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Gemini n’a pas pu répondre. Réessaie.');
    if (requestId === tutorRequestId) state.tutorMessages.push({ id: makeId('message'), role: 'assistant', text: result.answer, createdAt: new Date().toISOString() });
  } catch (error) {
    if (requestId === tutorRequestId && error.name !== 'AbortError') state.tutorMessages.push({ id: makeId('message'), role: 'assistant', text: error.message || 'Impossible de joindre le professeur. Vérifie le serveur puis réessaie.', createdAt: new Date().toISOString() });
  } finally {
    if (requestId === tutorRequestId) {
      tutorReplyTimer = null;
      tutorAbortController = null;
      try { await persist(); } catch (error) { console.warn('La réponse du professeur n’a pas pu être sauvegardée.', error); }
      renderTutor();
    }
  }
}

async function startNewConversation() {
  if (!window.confirm('Effacer les messages de cette conversation sur cet appareil ?')) return;
  tutorRequestId++; tutorAbortController?.abort(); tutorAbortController = null; tutorReplyTimer = null;
  state.tutorMessages = [{ id: makeId('message'), role: 'assistant', text: 'Nouvelle conversation. Choisis un cours ou tout ton espace, puis pose ta question de révision.', createdAt: new Date().toISOString() }];
  await persist(); renderTutor(); toast('Nouvelle conversation prête.');
}

function taskListHTML(tasks, emptyTitle = 'Aucune tâche', emptyText = 'Ajoute une tâche pour organiser tes révisions.') {
  if (!tasks.length) return '<div class="empty-state"><div class="empty-icon">🌿</div><strong>' + escapeHTML(emptyTitle) + '</strong>' + escapeHTML(emptyText) + '</div>';
  return tasks.map((task) => {
    const subject = subjectFor(task.subjectId);
    const palette = subjectPalette(subject?.color);
    const date = parseDay(task.date);
    return '<div class="task-row ' + (task.status === 'done' ? 'done' : '') + '"><input class="task-toggle" type="checkbox" data-action="task-toggle" data-id="' + escapeHTML(task.id) + '" ' + (task.status === 'done' ? 'checked' : '') + ' aria-label="Marquer ' + escapeHTML(task.title) + ' comme ' + (task.status === 'done' ? 'à faire' : 'terminée') + '"><div class="task-main"><div class="task-title">' + escapeHTML(task.title) + '</div><div class="task-meta">◷ ' + escapeHTML(taskTimeRange(task)) + ' · ' + Number(task.duration || 25) + ' min · ' + escapeHTML(formatDate(date)) + '</div></div><div class="task-right"><span class="subject-tag" style="background:' + palette[0] + ';color:' + palette[1] + '">' + escapeHTML(subject?.name || 'Sans matière') + '</span><button class="task-menu" data-action="edit-task" data-id="' + escapeHTML(task.id) + '" aria-label="Modifier la tâche">✎</button><button class="task-menu" data-action="delete-task" data-id="' + escapeHTML(task.id) + '" aria-label="Supprimer la tâche">×</button></div></div>';
  }).join('');
}

function renderWeekStrip() {
  const start = mondayOf(new Date());
  const keys = new Set(state.tasks.filter((task) => task.status !== 'done').map((task) => task.date));
  const taskCount = state.tasks.filter((task) => weekKeys(start).includes(task.date) && task.status !== 'done').length;
  $('#week-strip').innerHTML = Array.from({ length: 7 }, (_, index) => {
    const day = addDays(start, index); const key = dateKey(day); const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' }).format(day).replace('.', '');
    return '<button class="week-day ' + (key === dateKey(new Date()) ? 'today ' : '') + (keys.has(key) ? 'has-session' : '') + '" data-action="week-day" data-date="' + key + '" aria-label="Voir le planning du ' + escapeHTML(formatDate(day, { weekday: 'long', day: 'numeric', month: 'long' })) + '"><span>' + escapeHTML(weekday) + '</span><span class="week-date">' + day.getDate() + '</span></button>';
  }).join('');
  $('#week-caption').textContent = taskCount + ' session' + (taskCount === 1 ? '' : 's') + ' à venir cette semaine';
}

function renderPlanner() {
  const end = addDays(weekStart, 6);
  $('#week-label').textContent = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(weekStart) + ' — ' + new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }).format(end);
  const selectedDay = parseDay(selectedDate);
  $('#selected-day-label').textContent = formatDate(selectedDay, { weekday: 'long', day: 'numeric', month: 'long' });
  $('#selected-date').value = selectedDate;
  const selectedTasks = sortDayTasks(state.tasks.filter((task) => task.date === selectedDate));
  $('#daily-timeline').innerHTML = selectedTasks.length ? selectedTasks.map((task) => {
    const subject = subjectFor(task.subjectId); const palette = subjectPalette(subject?.color);
    return '<article class="timeline-item ' + (task.status === 'done' ? 'done' : '') + '"><div class="timeline-time"><strong>' + escapeHTML(task.startTime || '09:00') + '</strong><small>' + escapeHTML(minutesToTime(task.startTime, task.duration)) + '</small></div><div class="timeline-rail"><i></i></div><div class="timeline-task"><div class="timeline-task-top"><span class="subject-tag" style="background:' + palette[0] + ';color:' + palette[1] + '">' + escapeHTML(subject?.name || 'Sans matière') + '</span><span>' + Number(task.duration || 25) + ' min</span></div><strong>' + escapeHTML(task.title) + '</strong><div class="timeline-task-actions"><label><input type="checkbox" class="task-toggle" data-action="task-toggle" data-id="' + escapeHTML(task.id) + '" ' + (task.status === 'done' ? 'checked' : '') + '> ' + (task.status === 'done' ? 'Terminée' : 'Marquer comme terminée') + '</label><button class="quiet-button" data-action="edit-task" data-id="' + escapeHTML(task.id) + '">Modifier</button></div></div></article>';
  }).join('') : '<div class="empty-state timeline-empty"><div class="empty-icon">☀</div><strong>Ta journée est encore libre</strong>Planifie une activité quand tu veux commencer.<br><button class="secondary-button" data-action="task-on-date" data-date="' + escapeHTML(selectedDate) + '">＋ Ajouter une activité</button></div>';
  const keys = weekKeys();
  $('#planner-grid').innerHTML = keys.map((key, index) => {
    const day = addDays(weekStart, index);
    const tasks = sortTasks(state.tasks.filter((task) => task.date === key));
    return '<div class="planner-day ' + (key === dateKey(new Date()) ? 'today ' : '') + (key === selectedDate ? 'selected' : '') + '" data-date="' + key + '"><button class="planner-day-head" data-action="select-day" data-date="' + key + '">' + escapeHTML(new Intl.DateTimeFormat('fr-FR', { weekday: 'long' }).format(day)) + '<strong>' + escapeHTML(new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(day)) + '</strong></button><button class="planner-add" data-action="task-on-date" data-date="' + key + '">＋ Ajouter</button>' + tasks.map((task) => {
      const subject = subjectFor(task.subjectId); const palette = subjectPalette(subject?.color);
      return '<button class="planner-task" data-action="edit-task" data-id="' + escapeHTML(task.id) + '" style="background:' + palette[0] + ';color:' + palette[1] + ';opacity:' + (task.status === 'done' ? '.65' : '1') + '">' + (task.status === 'done' ? '✓ ' : '') + escapeHTML(task.title) + '<small>' + escapeHTML(taskTimeRange(task)) + ' · ' + Number(task.duration || 25) + ' min</small></button>';
    }).join('') + '</div>';
  }).join('');
  const filtered = sortTasks(state.tasks).filter((task) => taskFilter === 'all' || task.status === taskFilter);
  $('#all-tasks').innerHTML = taskListHTML(filtered, 'Aucune tâche dans cette liste', 'Ajoute une session de révision depuis le bouton « Nouvelle tâche ».');
}

function renderExams() {
  const grid = $('#exam-grid');
  if (!state.exams.length) {
    grid.innerHTML = '<div class="panel empty-state exam-empty"><div class="empty-icon">🗓️</div><strong>Aucun examen planifié</strong>Ajoute une échéance et les chapitres à revoir pour obtenir ton premier plan.<br><button class="primary-button" data-action="new-exam">＋ Planifier un examen</button></div>';
    return;
  }
  const today = parseDay(dateKey(new Date()));
  grid.innerHTML = [...state.exams].sort((a, b) => a.date.localeCompare(b.date)).map((exam) => {
    const examTasks = state.tasks.filter((task) => task.examId === exam.id && task.generated);
    const pending = sortTasks(examTasks.filter((task) => task.status !== 'done'));
    const complete = examTasks.filter((task) => task.status === 'done').length;
    const progress = examTasks.length ? Math.round(complete / examTasks.length * 100) : 0;
    const daysLeft = Math.round((parseDay(exam.date).getTime() - today.getTime()) / 86400000);
    const loadByDate = pending.reduce((map, task) => map.set(task.date, (map.get(task.date) || 0) + Number(task.duration || 0)), new Map());
    const overloadedDays = [...loadByDate.values()].filter((minutes) => minutes > exam.dailyMinutes).length;
    const nextTasks = pending.slice(0, 4);
    const topicHTML = exam.topics.map((topic) => {
      const topicTasks = examTasks.filter((task) => task.topicId === topic.id && task.kind === 'learn');
      const done = topicTasks.some((task) => task.status === 'done');
      return '<span class="exam-topic ' + (done ? 'complete' : '') + '">' + (done ? '✓ ' : '• ') + escapeHTML(topic.title) + '</span>';
    }).join('');
    const nextHTML = nextTasks.map((task) => '<div class="exam-next-row"><span class="exam-next-date">' + escapeHTML(dateText(parseDay(task.date))) + '</span><span>' + escapeHTML(task.title) + '</span><small>' + Number(task.duration || 0) + ' min</small></div>').join('');
    const countdown = daysLeft < 0 ? 'En retard de ' + Math.abs(daysLeft) + ' jour' + (Math.abs(daysLeft) === 1 ? '' : 's') : daysLeft === 0 ? 'Aujourd’hui' : 'Dans ' + daysLeft + ' jour' + (daysLeft === 1 ? '' : 's');
    return '<article class="panel exam-card" id="exam-card-' + escapeHTML(exam.id) + '"><div class="exam-card-head"><div><p class="eyebrow">' + escapeHTML(subjectFor(exam.subjectId)?.name || 'Examen') + '</p><h2>' + escapeHTML(exam.title) + '</h2><p class="exam-date">' + escapeHTML(formatDate(parseDay(exam.date), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })) + '</p></div><span class="exam-countdown">' + escapeHTML(countdown) + '</span></div><div class="exam-progress-label"><span>Progression du plan</span><strong>' + complete + '/' + examTasks.length + ' séances · ' + progress + '%</strong></div><div class="subject-progress"><div style="width:' + progress + '%"></div></div><div class="exam-topics"><strong>Chapitres</strong><div>' + topicHTML + '</div></div><div class="exam-next"><div class="exam-section-heading"><strong>Prochaines séances</strong><span>' + pending.length + ' restantes</span></div>' + (nextHTML || '<div class="exam-no-next">Plan terminé. Tu peux réviser les cartes associées avant le jour J.</div>') + '</div>' + (overloadedDays ? '<p class="exam-load-warning">' + overloadedDays + ' jour' + (overloadedDays === 1 ? '' : 's') + ' dépassent ton objectif de ' + exam.dailyMinutes + ' min. Réorganise le plan ou augmente ta disponibilité.</p>' : '') + '<div class="exam-actions"><button class="secondary-button" data-action="replan-exam" data-id="' + escapeHTML(exam.id) + '">↻ Réorganiser le plan</button><button class="quiet-button" data-action="edit-exam" data-id="' + escapeHTML(exam.id) + '">Modifier</button><button class="quiet-button exam-delete" data-action="delete-exam" data-id="' + escapeHTML(exam.id) + '">Supprimer</button></div></article>';
  }).join('');
}

function buildExamTasks(exam, completedKeys = new Set()) {
  const start = parseDay(dateKey(new Date()));
  const deadline = parseDay(exam.date);
  const totalDays = Math.max(0, Math.round((deadline.getTime() - start.getTime()) / 86400000));
  const days = Array.from({ length: totalDays + 1 }, (_, index) => dateKey(addDays(start, index)));
  const learningWindow = Math.max(1, Math.ceil(days.length * 0.45));
  const candidates = [];
  exam.topics.forEach((topic, index) => {
    const learningIndex = Math.min(days.length - 1, Math.floor(index * learningWindow / Math.max(1, exam.topics.length)));
    candidates.push({ planKey: topic.id + ':learn', topicId: topic.id, kind: 'learn', target: days[learningIndex], duration: topic.estimatedMinutes, title: 'Étudier · ' + topic.title });
    [1, 3, 7].forEach((offset) => {
      const reviewIndex = learningIndex + offset;
      if (reviewIndex < days.length) candidates.push({ planKey: topic.id + ':recall-' + offset, topicId: topic.id, kind: 'recall', target: days[reviewIndex], duration: 10, title: 'Rappel J+' + offset + ' · ' + topic.title });
    });
  });
  const finalDate = days[Math.max(0, days.length - 1)];
  candidates.push({ planKey: 'exam:final-review', topicId: '', kind: 'final-review', target: finalDate, duration: 20, title: 'Rappel global avant l’examen' });
  const load = new Map(days.map((day) => [day, 0]));
  const result = [];
  candidates.filter((candidate) => !completedKeys.has(candidate.planKey)).sort((a, b) => a.target.localeCompare(b.target) || (a.kind === 'learn' ? -1 : 1)).forEach((candidate) => {
    const targetIndex = Math.max(0, days.indexOf(candidate.target));
    let selected = days.slice(targetIndex).find((day) => load.get(day) + candidate.duration <= exam.dailyMinutes);
    if (!selected) selected = [...days].sort((a, b) => load.get(a) - load.get(b))[0] || candidate.target;
    load.set(selected, (load.get(selected) || 0) + candidate.duration);
    result.push({ id: makeId('task'), title: candidate.title, subjectId: exam.subjectId, date: selected, duration: candidate.duration, status: 'todo', createdAt: Date.now(), generated: true, examId: exam.id, topicId: candidate.topicId, kind: candidate.kind, planKey: candidate.planKey });
  });
  return result;
}

async function replanExam(examId, notify = true) {
  const exam = state.exams.find((item) => item.id === examId);
  if (!exam) return;
  const existing = state.tasks.filter((task) => task.generated && task.examId === examId);
  const completed = existing.filter((task) => task.status === 'done');
  const completedKeys = new Set(completed.map((task) => task.planKey).filter(Boolean));
  state.tasks = state.tasks.filter((task) => !(task.generated && task.examId === examId));
  state.tasks.push(...completed, ...buildExamTasks(exam, completedKeys));
  exam.updatedAt = Date.now();
  await persist(); renderAll();
  if (notify) toast('Plan réorganisé autour de tes séances terminées.');
}

function renderSubjects() {
  const tasks = state.tasks;
  let subjects = [...state.subjects];
  if (subjectFilter === 'active') subjects = subjects.filter((subject) => tasks.some((task) => task.subjectId === subject.id));
  if (subjectFilter === 'empty') subjects = subjects.filter((subject) => !tasks.some((task) => task.subjectId === subject.id));
  $('#subjects-summary').textContent = state.subjects.length + ' matière' + (state.subjects.length === 1 ? '' : 's');
  $$('#subject-filters [data-subject-filter]').forEach((button) => {
    const active = button.dataset.subjectFilter === subjectFilter;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  if (!subjects.length) { $('#subject-grid').innerHTML = '<div class="panel empty-state"><div class="empty-icon">📚</div><strong>Aucune matière ici</strong>Essaie un autre filtre ou ajoute une matière.</div>'; return; }
  $('#subject-grid').innerHTML = subjects.map((subject) => {
    const related = tasks.filter((task) => task.subjectId === subject.id); const complete = related.filter((task) => task.status === 'done').length; const progress = related.length ? Math.round(complete / related.length * 100) : 0;
    const cards = state.cards.filter((card) => deckFor(card.deckId)?.subjectId === subject.id).length;
    return '<article class="panel subject-card"><div class="subject-top"><span class="subject-emoji">' + escapeHTML(subject.emoji || '📘') + '</span><div class="subject-actions"><button data-action="edit-subject" data-id="' + escapeHTML(subject.id) + '" aria-label="Modifier ' + escapeHTML(subject.name) + '">✎</button><button data-action="delete-subject" data-id="' + escapeHTML(subject.id) + '" aria-label="Supprimer ' + escapeHTML(subject.name) + '">×</button></div></div><h3>' + escapeHTML(subject.name) + '</h3><p class="subject-detail">' + escapeHTML(subject.detail || 'Matière de révision') + '</p><div class="subject-stats"><span><strong>' + complete + '/' + related.length + '</strong> tâches</span><span><strong>' + cards + '</strong> cartes</span><span>' + progress + '%</span></div><div class="subject-progress"><div style="width:' + progress + '%"></div></div><div class="subject-footer"><span class="muted">' + (related.length ? 'Progression des tâches' : 'À commencer') + '</span><button data-action="task-for-subject" data-id="' + escapeHTML(subject.id) + '">＋ Planifier</button></div></article>';
  }).join('');
}

function cardsInView() {
  const now = new Date();
  return state.cards.filter((card) => card.deckId === selectedDeckId && (cardFilter === 'all' || (cardFilter === 'due' ? isCardDue(card, now) : !isCardDue(card, now))));
}

function renderFlashcards() {
  if (!state.decks.some((deck) => deck.id === selectedDeckId)) selectedDeckId = state.decks[0]?.id || null;
  const select = $('#deck-select');
  select.innerHTML = state.decks.length ? state.decks.map((deck) => '<option value="' + escapeHTML(deck.id) + '">' + escapeHTML(deck.name) + '</option>').join('') : '<option value="">Aucun paquet</option>';
  select.value = selectedDeckId || '';
  $('#deck-summary').textContent = state.decks.length + ' paquet' + (state.decks.length === 1 ? '' : 's') + ' · ' + state.cards.length + ' cartes';
  $('#deck-list').innerHTML = state.decks.length ? state.decks.map((deck) => {
    const count = state.cards.filter((card) => card.deckId === deck.id).length;
    return '<div class="deck-row"><span class="deck-emoji">' + escapeHTML(deck.emoji || '🗂️') + '</span><div class="deck-copy"><strong>' + escapeHTML(deck.name) + '</strong><small>' + count + ' carte' + (count === 1 ? '' : 's') + (deck.subjectId && subjectFor(deck.subjectId) ? ' · ' + escapeHTML(subjectFor(deck.subjectId).name) : '') + '</small></div><button class="deck-pick" data-action="select-deck" data-id="' + escapeHTML(deck.id) + '">Ouvrir</button><button class="task-menu" data-action="edit-deck" data-id="' + escapeHTML(deck.id) + '" aria-label="Modifier le paquet">✎</button><button class="task-menu" data-action="delete-deck" data-id="' + escapeHTML(deck.id) + '" aria-label="Supprimer le paquet">×</button></div>';
  }).join('') : '<div class="empty-state"><div class="empty-icon">🗂️</div><strong>Crée ton premier paquet</strong>Rassemble tes cartes par matière.</div>';
  $$('#flash-filters [data-card-filter]').forEach((button) => {
    const active = button.dataset.cardFilter === cardFilter;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  const cards = cardsInView();
  let index = cards.findIndex((card) => card.id === currentCardId);
  if (index < 0 && cards.length) { currentCardId = cards[0].id; index = 0; flipped = false; }
  const deck = deckFor(selectedDeckId);
  $('#flash-deck-name').textContent = deck?.name || 'Aucun paquet sélectionné';
  $('#flash-position').textContent = cards.length ? (index + 1) + ' / ' + cards.length : '0 / 0';
  $('#flash-progress-fill').style.width = cards.length ? ((index + 1) / cards.length * 100) + '%' : '0%';
  if (!cards.length) {
    const deckCards = state.cards.filter((card) => card.deckId === selectedDeckId);
    const nextDue = deckCards.map(dueAt).filter((date) => date > new Date()).sort((a, b) => a - b)[0];
    $('#flash-label').textContent = 'Aucune carte';
    $('#flash-content').textContent = !state.decks.length ? 'Crée un paquet pour commencer.' : cardFilter === 'due' && deckCards.length ? 'Tu es à jour. Reviens quand les prochaines cartes seront dues.' : 'Aucune carte ne correspond à ce filtre.';
    $('#flash-hint').textContent = nextDue ? 'Prochaine révision ' + dateText(nextDue) : 'Ajoute une carte pour commencer une révision.';
    $('#review-due-note').textContent = '';
  } else {
    const card = cards[index];
    $('#flash-label').textContent = (flipped ? 'Réponse' : 'Question') + (deck ? ' · ' + deck.name : '');
    $('#flash-content').textContent = flipped ? card.answer : card.question;
    $('#flash-hint').textContent = flipped ? 'Évalue ton rappel avec l’un des 4 boutons ci-dessous' : 'Essaie de répondre, puis clique pour afficher la réponse';
    const dueDate = dueAt(card);
    $('#review-due-note').textContent = card.fsrs?.lastReviewAt ? 'Dernière révision : ' + dateText(new Date(card.fsrs.lastReviewAt)) + ' · ' + (isCardDue(card) ? 'à réviser maintenant' : 'prochaine révision ' + dueText(dueDate)) : 'Nouvelle carte · à apprendre maintenant';
    if (flipped) {
      try {
        const previews = Array.from(fsrsScheduler.preview({ card: getSchedule(card), now: new Date() }));
        previews.forEach((preview) => {
          const ratingName = Object.keys(FSRS.Rating).find((name) => FSRS.Rating[name] === preview.grade);
          const button = ratingName ? $('[data-action="card-rate"][data-rating="' + ratingName + '"]') : null;
          if (button) button.title = 'Prochaine révision : ' + dueText(preview.card.dueAt);
        });
      } catch (error) { console.warn('Aperçu FSRS indisponible.', error); }
    }
  }
  const active = cards.length > 0;
  $('#flashcard').classList.toggle('is-flipped', flipped);
  $('#flashcard').setAttribute('aria-pressed', String(flipped));
  $('#flashcard').setAttribute('aria-label', flipped ? 'Afficher la question' : 'Retourner la carte');
  $$('[data-action="card-prev"], [data-action="card-next"], [data-action="edit-current-card"], [data-action="delete-current-card"]').forEach((button) => { button.disabled = !active; });
  $$('[data-action="card-rate"]').forEach((button) => { button.disabled = !active || !flipped; });
}

function formatMinutes(minutes) {
  const value = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(value / 60);
  return hours ? hours + ' h ' + String(value % 60).padStart(2, '0') : value + ' min';
}

function studyStreak() {
  const sessionDays = new Set(state.sessions.map((session) => session.date));
  let day = parseDay(dateKey(new Date()));
  if (!sessionDays.has(dateKey(day))) day = addDays(day, -1);
  let count = 0;
  while (sessionDays.has(dateKey(day))) { count++; day = addDays(day, -1); }
  return count;
}

function renderProgress() {
  const chart = $('#progress-chart');
  if (!chart) return;
  const range = progressRange === 30 ? 30 : 7;
  $$('[data-progress-range]').forEach((button) => {
    const active = Number(button.dataset.progressRange) === range;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  chart.classList.toggle('is-month', range === 30);
  const today = parseDay(dateKey(new Date()));
  const days = Array.from({ length: range }, (_, index) => addDays(today, index - range + 1));
  const keys = new Set(days.map(dateKey));
  const minutesByDate = new Map(days.map((day) => [dateKey(day), 0]));
  const reviewsByDate = new Map(days.map((day) => [dateKey(day), 0]));
  state.sessions.forEach((session) => {
    if (minutesByDate.has(session.date)) minutesByDate.set(session.date, minutesByDate.get(session.date) + Number(session.minutes || 0));
  });
  const reviews = state.reviewLogs.filter((log) => {
    const timestamp = new Date(log.reviewedAt).getTime();
    if (!Number.isFinite(timestamp)) return false;
    const key = dateKey(new Date(timestamp));
    if (!keys.has(key)) return false;
    reviewsByDate.set(key, reviewsByDate.get(key) + 1);
    return true;
  });
  const completedTasks = state.tasks.filter((task) => {
    if (task.status !== 'done') return false;
    const completedAt = Number(task.completedAt);
    const completedDay = completedAt > 0 && Number.isFinite(completedAt) ? dateKey(new Date(completedAt)) : task.date;
    return keys.has(completedDay);
  });
  const totalMinutes = [...minutesByDate.values()].reduce((sum, value) => sum + value, 0);
  const weeklySessions = weekSessions().reduce((sum, session) => sum + Number(session.minutes || 0), 0);
  const weeklyGoal = Math.max(60, Number(state.preferences.weeklyGoalMinutes) || 360);
  const goalPercent = Math.min(100, Math.round(weeklySessions / weeklyGoal * 100));
  const streak = studyStreak();
  $('#progress-streak').textContent = '🔥 ' + streak + ' jour' + (streak === 1 ? '' : 's') + ' de régularité';
  $('#progress-stats').innerHTML = '<article class="progress-stat"><span class="progress-stat-icon">◷</span><span><small>Temps de concentration</small><strong>' + escapeHTML(formatMinutes(totalMinutes)) + '</strong><small>sur les ' + range + ' derniers jours</small></span></article>' +
    '<article class="progress-stat"><span class="progress-stat-icon">▧</span><span><small>Rappels effectués</small><strong>' + reviews.length + '</strong><small>' + reviews.filter((log) => log.recalled).length + ' notions rappelées</small></span></article>' +
    '<article class="progress-stat"><span class="progress-stat-icon">✓</span><span><small>Tâches terminées</small><strong>' + completedTasks.length + '</strong><small>sur les ' + range + ' derniers jours</small></span></article>' +
    '<article class="progress-stat progress-goal-stat"><span class="progress-stat-icon">✦</span><span><small>Objectif hebdomadaire</small><strong>' + goalPercent + '%</strong><small>' + escapeHTML(formatMinutes(weeklySessions)) + ' sur ' + escapeHTML(formatMinutes(weeklyGoal)) + '</small><span class="progress-goal-track"><i style="width:' + goalPercent + '%"></i></span></span></article>';

  const maxMinutes = Math.max(30, ...minutesByDate.values());
  chart.innerHTML = days.map((day, index) => {
    const key = dateKey(day);
    const minutes = minutesByDate.get(key) || 0;
    const label = range === 7 ? new Intl.DateTimeFormat('fr-FR', { weekday: 'short' }).format(day).replace('.', '') : day.getDate() === 1 || index % 5 === 0 ? String(day.getDate()).padStart(2, '0') : '';
    const height = minutes ? Math.max(5, Math.round(minutes / maxMinutes * 100)) : 0;
    const dayName = formatDate(day, { weekday: 'long', day: 'numeric', month: 'long' });
    const daySummary = dayName + ' · ' + formatMinutes(minutes) + ' · ' + (reviewsByDate.get(key) || 0) + ' rappel(s)';
    return '<div class="activity-day" title="' + escapeHTML(daySummary) + '" aria-label="' + escapeHTML(daySummary) + '"><span class="activity-bar-wrap" aria-hidden="true"><i class="activity-bar' + (minutes ? ' has-activity' : '') + '" style="height:' + height + '%"></i></span><span class="activity-day-label">' + escapeHTML(label) + '</span></div>';
  }).join('');
  const firstDay = days[0];
  $('#progress-chart-caption').textContent = formatDate(firstDay, { day: 'numeric', month: 'short' }) + ' – aujourd’hui · ' + state.sessions.filter((session) => keys.has(session.date)).length + ' session' + (state.sessions.filter((session) => keys.has(session.date)).length === 1 ? '' : 's');

  const activityBySubject = state.subjects.map((subject) => {
    const deckIds = new Set(state.decks.filter((deck) => deck.subjectId === subject.id).map((deck) => deck.id));
    const cardIds = new Set(state.cards.filter((card) => deckIds.has(card.deckId)).map((card) => card.id));
    const subjectReviews = reviews.filter((log) => cardIds.has(log.cardId));
    const subjectTasks = completedTasks.filter((task) => task.subjectId === subject.id);
    return { subject, reviews: subjectReviews.length, tasks: subjectTasks.length, total: subjectReviews.length + subjectTasks.length };
  }).filter((item) => item.total).sort((a, b) => b.total - a.total).slice(0, 6);
  const topSubjectActivity = Math.max(1, ...activityBySubject.map((item) => item.total));
  $('#progress-subjects').innerHTML = activityBySubject.length ? activityBySubject.map((item) => '<div class="progress-subject-row"><span class="progress-subject-emoji">' + escapeHTML(item.subject.emoji || '📘') + '</span><span class="progress-subject-copy"><strong>' + escapeHTML(item.subject.name) + '</strong><small>' + item.reviews + ' rappel' + (item.reviews === 1 ? '' : 's') + ' · ' + item.tasks + ' tâche' + (item.tasks === 1 ? '' : 's') + '</small><i class="progress-subject-track"><b style="width:' + Math.round(item.total / topSubjectActivity * 100) + '%"></b></i></span><strong class="progress-subject-total">' + item.total + '</strong></div>').join('') : '<div class="empty-state"><div class="empty-icon">◈</div><strong>Ton activité par matière apparaîtra ici</strong>Termine une tâche ou révise une flashcard pour commencer.</div>';

  const activities = state.sessions.map((session) => ({ type: 'session', at: Number(session.endedAt) || parseDay(session.date).getTime(), minutes: Number(session.minutes || 0) }))
    .concat(reviews.map((log) => ({ type: 'review', at: new Date(log.reviewedAt).getTime(), log })))
    .sort((a, b) => b.at - a.at).slice(0, 8);
  const ratingLabels = { Again: 'Encore', Hard: 'Difficile', Good: 'Bien', Easy: 'Facile' };
  $('#progress-activity').innerHTML = activities.length ? activities.map((activity) => {
    const date = new Date(activity.at);
    const label = activity.type === 'session' ? 'Session de concentration' : 'Flashcard révisée';
    const detail = activity.type === 'session' ? formatMinutes(activity.minutes) : (ratingLabels[activity.log.rating] || 'Rappel enregistré') + (activity.log.recalled ? ' · rappel réussi' : ' · à revoir bientôt');
    const stamp = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(date);
    return '<div class="progress-activity-row"><span class="progress-activity-mark ' + activity.type + '">' + (activity.type === 'session' ? '◷' : '▧') + '</span><span><strong>' + label + '</strong><small>' + escapeHTML(detail) + '</small></span><time datetime="' + escapeHTML(date.toISOString()) + '">' + escapeHTML(stamp) + '</time></div>';
  }).join('') : '<div class="empty-state"><div class="empty-icon">✦</div><strong>Ton journal est prêt à démarrer</strong>Termine une session de concentration ou révise une flashcard pour voir tes progrès ici.</div>';
}

function renderNotificationsDot() {
  const today = dateKey(new Date()); const end = dateKey(addDays(new Date(), 7));
  const has = state.tasks.some((task) => task.status !== 'done' && task.date <= end) || state.cards.some((card) => isCardDue(card));
  $('#notification-dot').hidden = !has;
}

function renderTimer() {
  const button = $('#timer-toggle'); const stop = $('#timer-stop'); const status = $('#timer-status');
  if (!button || !state?.timer) return;
  const timer = state.timer;
  if (timer.phase === 'running') {
    const remaining = Math.max(0, Math.ceil((Number(timer.endsAt) - Date.now()) / 1000));
    const mins = String(Math.floor(remaining / 60)).padStart(2, '0'); const secs = String(remaining % 60).padStart(2, '0');
    button.textContent = 'Ⅱ Pause'; stop.hidden = false; status.textContent = mins + ':' + secs + ' restantes · Concentre-toi sur ta tâche.';
  } else if (timer.phase === 'paused') {
    const remaining = Math.max(0, Number(timer.remainingSeconds) || 0);
    button.textContent = '▶ Reprendre'; stop.hidden = false; status.textContent = 'Session en pause · ' + Math.ceil(remaining / 60) + ' min restantes.';
  } else {
    button.textContent = '▶ Session ' + Number(state.preferences.pomodoroMinutes || 25) + ' min'; stop.hidden = true;
    const minutes = weekSessions().reduce((sum, session) => sum + Number(session.minutes || 0), 0); const goal = Math.max(60, Number(state.preferences.weeklyGoalMinutes) || 360);
    status.textContent = minutes >= goal ? 'Objectif hebdomadaire atteint. Bravo !' : 'Encore ' + Math.floor((goal - minutes) / 60) + ' h ' + String((goal - minutes) % 60).padStart(2, '0') + ' pour atteindre ton objectif.';
  }
}

function startTimerTicker() { clearInterval(timerInterval); timerInterval = setInterval(checkTimer, 1000); checkTimer(); }
async function checkTimer() {
  if (!state?.timer || state.timer.phase !== 'running') return;
  const remaining = Math.ceil((Number(state.timer.endsAt) - Date.now()) / 1000);
  if (remaining <= 0) {
    const timer = state.timer; const mins = Number(timer.durationMinutes || state.preferences.pomodoroMinutes || 25);
    state.sessions.push({ id: timer.sessionId || makeId('session'), date: dateKey(new Date()), minutes: mins, endedAt: Date.now() });
    state.timer = { phase: 'idle', remainingSeconds: 0, endsAt: null };
    await persist(); renderAll(); toast('Bravo, ta session de révision est terminée !');
  } else renderTimer();
}
async function toggleTimer() {
  const timer = state.timer || { phase: 'idle' };
  if (timer.phase === 'running') {
    timer.remainingSeconds = Math.max(1, Math.ceil((Number(timer.endsAt) - Date.now()) / 1000)); timer.phase = 'paused'; timer.endsAt = null; clearInterval(timerInterval); timerInterval = null;
  } else {
    if (timer.phase !== 'paused' || !timer.remainingSeconds) { timer.durationMinutes = Number(state.preferences.pomodoroMinutes) || 25; timer.remainingSeconds = timer.durationMinutes * 60; timer.sessionId = makeId('session'); }
    timer.phase = 'running'; timer.endsAt = Date.now() + Number(timer.remainingSeconds) * 1000;
  }
  state.timer = timer; await persist(); renderTimer(); if (timer.phase === 'running') startTimerTicker();
}
async function stopTimer() {
  if (state.timer?.phase === 'running' || state.timer?.phase === 'paused') {
    if (!window.confirm('Arrêter cette session ? Le temps écoulé ne sera pas ajouté au compteur.')) return;
  }
  clearInterval(timerInterval); timerInterval = null; state.timer = { phase: 'idle', remainingSeconds: 0, endsAt: null }; await persist(); renderTimer();
}

function renderAll() {
  renderProfile(); renderStreak(); renderDashboard(); renderCourses(); renderPlanner(); renderExams(); renderSubjects(); renderFlashcards(); renderProgress(); renderTutor(); renderNotificationsDot();
}

function showDialog(config) {
  modalContext = config.context || null;
  $('#dialog-eyebrow').textContent = config.eyebrow || 'Révise';
  $('#dialog-title').textContent = config.title || '';
  $('#dialog-fields').innerHTML = config.fields || '';
  let actions = '';
  if (config.extraActions) actions += config.extraActions;
  actions += '<button class="secondary-button" type="button" data-action="close-dialog">' + escapeHTML(config.cancelLabel || 'Annuler') + '</button>';
  if (config.submitLabel) actions += '<button class="primary-button" type="submit">' + escapeHTML(config.submitLabel) + '</button>';
  $('#dialog-actions').innerHTML = actions;
  const dialog = $('#app-dialog'); if (!dialog.open) dialog.showModal();
  dialog.onclose = () => { modalContext = null; };
  setTimeout(() => $('#dialog-fields input:not([type="hidden"]), #dialog-fields select, #dialog-fields textarea')?.focus(), 40);
}
function field(label, name, value, type = 'text', required = true, extra = '') {
  return '<div class="field"><label for="field-' + name + '">' + escapeHTML(label) + '</label><input id="field-' + name + '" name="' + name + '" type="' + type + '" value="' + escapeHTML(value) + '" ' + (required ? 'required' : '') + ' ' + extra + '></div>';
}
function selectField(label, name, options, selected, required = true) {
  return '<div class="field"><label for="field-' + name + '">' + escapeHTML(label) + '</label><select id="field-' + name + '" name="' + name + '" ' + (required ? 'required' : '') + '>' + options.map((option) => '<option value="' + escapeHTML(option.value) + '" ' + (option.value === selected ? 'selected' : '') + '>' + escapeHTML(option.label) + '</option>').join('') + '</select></div>';
}

function openTaskDialog(task = null, date = selectedDate, subjectId = null) {
  const taskDate = task?.date || date || dateKey(new Date());
  const subjects = state.subjects.map((subject) => ({ value: subject.id, label: subject.name }));
  const fallback = subjects[0]?.value || '';
  const fields = field('Nom de la tâche', 'title', task?.title || '', 'text', true, 'maxlength="100" placeholder="Ex. Réviser le chapitre sur les cellules"') +
    selectField('Matière', 'subjectId', subjects.length ? subjects : [{ value: '', label: 'Aucune matière disponible' }], task?.subjectId || subjectId || fallback, subjects.length > 0) +
    field('Date prévue', 'date', taskDate, 'date', true) +
    field('Heure de début', 'startTime', task?.startTime || '09:00', 'time', true) +
    selectField('Durée estimée', 'duration', [15, 20, 25, 30, 45, 60, 90].map((n) => ({ value: String(n), label: n + ' minutes' })), String(task?.duration || 25));
  showDialog({ eyebrow: task ? 'Modifier la tâche' : 'Planifier une révision', title: task ? 'Mettre à jour la tâche' : 'Ajouter une tâche', fields, submitLabel: task ? 'Enregistrer' : 'Ajouter à mon planning', context: { type: 'task', id: task?.id } });
}
function openSubjectDialog(subject = null) {
  const colorOptions = [['green', 'Vert'], ['blue', 'Bleu'], ['peach', 'Orange'], ['purple', 'Violet'], ['pink', 'Rose']].map((item) => ({ value: item[0], label: item[1] }));
  const fields = field('Nom de la matière', 'name', subject?.name || '', 'text', true, 'maxlength="40" placeholder="Ex. Biologie"') + field('Précision (facultatif)', 'detail', subject?.detail || '', 'text', false, 'maxlength="70" placeholder="Ex. Cellules et génétique"') + field('Emoji', 'emoji', subject?.emoji || '📘', 'text', false, 'maxlength="4"') + selectField('Couleur', 'color', colorOptions, subject?.color || 'green');
  showDialog({ eyebrow: subject ? 'Modifier' : 'Organiser', title: subject ? 'Modifier la matière' : 'Ajouter une matière', fields, submitLabel: subject ? 'Enregistrer' : 'Créer la matière', context: { type: 'subject', id: subject?.id } });
}
function openDeckDialog(deck = null) {
  const subjects = [{ value: '', label: 'Aucune matière liée' }, ...state.subjects.map((subject) => ({ value: subject.id, label: subject.name }))];
  const fields = field('Nom du paquet', 'name', deck?.name || '', 'text', true, 'maxlength="50" placeholder="Ex. SVT · Cellules"') + selectField('Matière associée', 'subjectId', subjects, deck?.subjectId || '', false) + field('Emoji', 'emoji', deck?.emoji || '🗂️', 'text', false, 'maxlength="4"');
  showDialog({ eyebrow: deck ? 'Modifier le paquet' : 'Organiser tes cartes', title: deck ? 'Modifier le paquet' : 'Créer un paquet', fields, submitLabel: deck ? 'Enregistrer' : 'Créer le paquet', context: { type: 'deck', id: deck?.id } });
}
function openCardDialog(card = null) {
  if (!state.decks.length) { openDeckDialog(); toast('Crée un paquet avant d’ajouter une carte.'); return; }
  const options = state.decks.map((deck) => ({ value: deck.id, label: deck.name }));
  const fields = selectField('Paquet', 'deckId', options, card?.deckId || selectedDeckId || options[0].value) + '<div class="field"><label for="field-question">Question</label><textarea id="field-question" name="question" maxlength="500" required placeholder="Écris une question claire…">' + escapeHTML(card?.question || '') + '</textarea></div><div class="field"><label for="field-answer">Réponse</label><textarea id="field-answer" name="answer" maxlength="1000" required placeholder="Ajoute une réponse concise…">' + escapeHTML(card?.answer || '') + '</textarea></div>';
  showDialog({ eyebrow: card ? 'Modifier la carte' : 'Mémorisation active', title: card ? 'Modifier la flashcard' : 'Créer une flashcard', fields, submitLabel: card ? 'Enregistrer' : 'Créer la carte', context: { type: 'card', id: card?.id } });
}
function openExamDialog(exam = null) {
  const subjectOptions = [{ value: '', label: 'Aucune matière liée' }, ...state.subjects.map((subject) => ({ value: subject.id, label: subject.name }))];
  const topics = (exam?.topics || []).map((topic) => topic.title).join('\n');
  const fields = field('Nom de l’examen', 'title', exam?.title || '', 'text', true, 'maxlength="100" placeholder="Ex. Partiel de biologie"') +
    selectField('Matière', 'subjectId', subjectOptions, exam?.subjectId || '', false) +
    field('Date de l’examen', 'date', exam?.date || dateKey(addDays(new Date(), 14)), 'date', true, 'min="' + dateKey(new Date()) + '"') +
    selectField('Temps disponible par jour', 'dailyMinutes', [30, 45, 60, 90, 120, 180].map((minutes) => ({ value: String(minutes), label: minutes + ' minutes' })), String(exam?.dailyMinutes || 60)) +
    '<div class="field"><label for="field-topics">Chapitres ou notions à revoir</label><textarea id="field-topics" name="topics" maxlength="3000" rows="6" required placeholder="Un chapitre par ligne\nEx. Les cellules\nLa génétique\nLa division cellulaire">' + escapeHTML(topics) + '</textarea><span class="field-hint">Une ligne par notion. Le plan prévoit une séance d’apprentissage et des rappels espacés pour chaque notion.</span></div>';
  showDialog({ eyebrow: exam ? 'Mettre à jour ton échéance' : 'Construire un plan de révision', title: exam ? 'Modifier l’examen' : 'Ajouter un examen', fields, submitLabel: exam ? 'Enregistrer et réorganiser' : 'Créer mon plan', context: { type: 'exam', id: exam?.id } });
}
function openCourseDialog(course = null) {
  const fields = field('Titre du cours', 'title', course?.title || '', 'text', true, 'maxlength="120" placeholder="Ex. Introduction à la biologie cellulaire"') +
    field('Matière', 'subjectName', course?.subjectName || subjectFor(course?.subjectId)?.name || '', 'text', true, 'maxlength="80" placeholder="Ex. Biologie"') +
    field('Date d’apprentissage', 'learnedAt', course?.learnedAt || dateKey(new Date()), 'date', true) +
    '<div class="field"><label for="field-description">Description</label><textarea id="field-description" name="description" maxlength="1200" rows="4" placeholder="Les notions principales de ce cours…">' + escapeHTML(course?.description || '') + '</textarea></div>' +
    '<div class="field"><label for="field-pdfFile">Document PDF <span class="field-optional">facultatif</span></label><input id="field-pdfFile" name="pdfFile" type="file" accept="application/pdf,.pdf" class="file-input" /><span class="field-hint">Le fichier reste dans le stockage local du navigateur. Aucun envoi serveur. Taille maximale : 25 Mo.</span></div>' +
    (course?.fileId ? '<div class="course-existing-file"><span>▧</span><span><strong>' + escapeHTML(course.fileName || 'Document PDF') + '</strong><small>' + escapeHTML(courseFileSize(course.fileSize)) + '</small></span><label><input type="checkbox" name="removePdf" value="yes"> Retirer ce document</label></div>' : '');
  showDialog({ eyebrow: course ? 'Mettre à jour ta bibliothèque' : 'Ajouter à ta bibliothèque', title: course ? 'Modifier le cours' : 'Ajouter un cours', fields, submitLabel: course ? 'Enregistrer le cours' : 'Ajouter le cours', context: { type: 'course', id: course?.id } });
}
function openSettingsDialog() {
  const fields = field('Ton nom', 'profileName', state.profile.name || '', 'text', true, 'maxlength="50"') + field('Niveau ou classe', 'profileLevel', state.profile.level || '', 'text', false, 'maxlength="50" placeholder="Ex. Terminale"') + field('Objectif hebdomadaire (heures)', 'weeklyGoalHours', String((Number(state.preferences.weeklyGoalMinutes) || 360) / 60), 'number', true, 'min="1" max="60" step="1"') + selectField('Durée de la session', 'pomodoroMinutes', [25, 50].map((n) => ({ value: String(n), label: n + ' minutes' })), String(state.preferences.pomodoroMinutes || 25)) + selectField('Apparence', 'theme', [{ value: 'light', label: 'Clair' }, { value: 'dark', label: 'Sombre' }], state.preferences.theme || 'light') + '<p class="field-hint">Stockage : ' + escapeHTML(getStorageMode()) + '. Les données restent sur cet appareil.</p>';
  const extraActions = '<button class="quiet-button" type="button" data-action="export-data">Exporter</button><button class="quiet-button" type="button" data-action="import-data">Importer</button><button class="danger-button" type="button" data-action="reset-data">Réinitialiser</button><span class="spacer"></span>';
  showDialog({ eyebrow: 'Ton espace', title: 'Profil et paramètres', fields, submitLabel: 'Enregistrer', context: { type: 'settings' }, extraActions });
}
function openNotifications() {
  const today = dateKey(new Date()); const end = dateKey(addDays(new Date(), 7));
  const upcoming = sortTasks(state.tasks.filter((task) => task.status !== 'done' && task.date <= end));
  const overdue = upcoming.filter((task) => task.date < today);
  const dueCards = state.cards.filter((card) => isCardDue(card)).slice(0, 8).map((card) => '<div class="task-row"><span>▧</span><div class="task-main"><div class="task-title">' + escapeHTML(card.question) + '</div><div class="task-meta">Flashcard à réviser · ' + escapeHTML(deckFor(card.deckId)?.name || 'Sans paquet') + '</div></div></div>').join('');
  const content = dueCards + overdue.map((task) => '<div class="task-row"><span>⚠️</span><div class="task-main"><div class="task-title">' + escapeHTML(task.title) + '</div><div class="task-meta">En retard · ' + escapeHTML(formatDate(parseDay(task.date))) + '</div></div></div>').join('') + upcoming.filter((task) => task.date >= today).map((task) => '<div class="task-row"><span>🗓️</span><div class="task-main"><div class="task-title">' + escapeHTML(task.title) + '</div><div class="task-meta">' + escapeHTML(formatDate(parseDay(task.date), { weekday: 'long', day: 'numeric', month: 'long' })) + ' · ' + Number(task.duration || 25) + ' min</div></div></div>').join('');
  showDialog({ eyebrow: 'Tes échéances', title: 'À venir', fields: content || '<div class="empty-state"><div class="empty-icon">🌿</div><strong>Tu es à jour</strong>Aucune tâche prévue dans les 7 prochains jours.</div>', cancelLabel: 'Fermer', context: { type: 'info' }, extraActions: '' });
}

function closeDialog() { const dialog = $('#app-dialog'); if (dialog.open) dialog.close(); modalContext = null; }
function closeSearch() { const dialog = $('#search-dialog'); if (dialog.open) dialog.close(); }

async function handleDialogSubmit(event) {
  event.preventDefault();
  if (!modalContext) return;
  const requiredText = [...event.currentTarget.querySelectorAll('input[required]:not([type="file"]), textarea[required]')];
  const blank = requiredText.find((input) => !String(input.value || '').trim());
  if (blank) {
    blank.setCustomValidity('Ce champ est obligatoire.');
    blank.reportValidity();
    blank.addEventListener('input', () => blank.setCustomValidity(''), { once: true });
    return;
  }
  requiredText.forEach((input) => input.setCustomValidity(''));
  const form = new FormData(event.currentTarget);
  const type = modalContext.type;
  if (type === 'task') {
    const editing = Boolean(modalContext.id);
    const item = { id: modalContext.id || makeId('task'), title: String(form.get('title') || '').trim(), subjectId: String(form.get('subjectId') || ''), date: String(form.get('date') || dateKey(new Date())), startTime: String(form.get('startTime') || '09:00'), duration: Number(form.get('duration') || 25), status: 'todo', createdAt: Date.now() };
    if (modalContext.id) { const previous = state.tasks.find((task) => task.id === modalContext.id); item.status = previous?.status || 'todo'; item.createdAt = previous?.createdAt || Date.now(); state.tasks = state.tasks.map((task) => task.id === modalContext.id ? { ...task, ...item } : task); }
    else state.tasks.push(item);
    await persist(); closeDialog(); renderAll(); toast(editing ? 'Tâche mise à jour.' : 'Tâche ajoutée au planning.');
  } else if (type === 'subject') {
    const item = { id: modalContext.id || makeId('subject'), name: String(form.get('name') || '').trim(), detail: String(form.get('detail') || '').trim(), emoji: String(form.get('emoji') || '📘').trim(), color: String(form.get('color') || 'green') };
    if (modalContext.id) state.subjects = state.subjects.map((subject) => subject.id === modalContext.id ? item : subject); else state.subjects.push(item);
    await persist(); closeDialog(); renderAll(); navigate('subjects'); toast('Matière enregistrée.');
  } else if (type === 'deck') {
    const item = { id: modalContext.id || makeId('deck'), name: String(form.get('name') || '').trim(), subjectId: String(form.get('subjectId') || ''), emoji: String(form.get('emoji') || '🗂️').trim() };
    if (modalContext.id) state.decks = state.decks.map((deck) => deck.id === modalContext.id ? item : deck); else state.decks.push(item);
    selectedDeckId = item.id; currentCardId = null; await persist(); closeDialog(); renderAll(); navigate('flashcards'); toast('Paquet enregistré.');
  } else if (type === 'card') {
    const editing = Boolean(modalContext.id);
    const previous = state.cards.find((card) => card.id === modalContext.id);
    const question = String(form.get('question') || '').trim(); const answer = String(form.get('answer') || '').trim();
    const keepSchedule = previous && previous.question === question && previous.answer === answer;
    const item = { id: modalContext.id || makeId('card'), deckId: String(form.get('deckId') || ''), question, answer, status: 'review', fsrs: keepSchedule ? previous.fsrs : JSON.parse(JSON.stringify(fsrsScheduler.newCard({ now: new Date() }))), updatedAt: Date.now() };
    if (modalContext.id) state.cards = state.cards.map((card) => card.id === modalContext.id ? { ...card, ...item } : card);
    else state.cards.push(item);
    selectedDeckId = item.deckId; currentCardId = item.id; flipped = false; await persist(); closeDialog(); renderAll(); navigate('flashcards'); toast(editing ? 'Carte mise à jour.' : 'Flashcard ajoutée.');
  } else if (type === 'course') {
    const existing = state.courses.find((course) => course.id === modalContext.id);
    const selectedFile = form.get('pdfFile');
    const removeFile = form.get('removePdf') === 'yes';
    let fileId = existing?.fileId || ''; let fileName = existing?.fileName || ''; let fileSize = existing?.fileSize || 0;
    if (selectedFile instanceof File && selectedFile.size) {
      if (!(selectedFile.type === 'application/pdf' || selectedFile.name.toLocaleLowerCase('fr-FR').endsWith('.pdf'))) { toast('Choisis un fichier PDF.'); return; }
      if (selectedFile.size > 25 * 1024 * 1024) { toast('Le PDF dépasse la limite de 25 Mo.'); return; }
      fileId = fileId || makeId('pdf');
      try { await saveLocalFile(fileId, selectedFile); fileName = selectedFile.name; fileSize = selectedFile.size; }
      catch (error) { toast(error.message || 'Impossible de stocker ce PDF localement.'); return; }
    } else if (removeFile && fileId) {
      await deleteLocalFile(fileId); fileId = ''; fileName = ''; fileSize = 0;
    }
    const subjectName = String(form.get('subjectName') || '').trim();
    const matchingSubject = state.subjects.find((subject) => subject.name.toLocaleLowerCase('fr-FR') === subjectName.toLocaleLowerCase('fr-FR'));
    const item = { id: existing?.id || makeId('course'), subjectId: matchingSubject?.id || '', subjectName, title: String(form.get('title') || '').trim(), description: String(form.get('description') || '').trim(), learnedAt: String(form.get('learnedAt') || dateKey(new Date())), createdAt: existing?.createdAt || Date.now(), fileId, fileName, fileSize };
    if (existing) state.courses = state.courses.map((course) => course.id === item.id ? item : course); else state.courses.push(item);
    closeDialog(); await persist(); renderAll(); navigate('courses'); toast(existing ? 'Cours mis à jour.' : 'Cours ajouté à ta bibliothèque.');
  } else if (type === 'exam') {
    const title = String(form.get('title') || '').trim();
    const examDate = String(form.get('date') || '');
    const topicTitles = [...new Set(String(form.get('topics') || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean))].slice(0, 30);
    if (!topicTitles.length) { toast('Ajoute au moins un chapitre ou une notion.'); return; }
    if (examDate < dateKey(new Date())) { toast('Choisis une date aujourd’hui ou dans le futur.'); return; }
    const existing = state.exams.find((item) => item.id === modalContext.id);
    const oldTopics = new Map((existing?.topics || []).map((topic) => [topic.title.toLocaleLowerCase('fr-FR'), topic]));
    const item = {
      id: existing?.id || makeId('exam'), title, subjectId: String(form.get('subjectId') || ''), date: examDate,
      dailyMinutes: Number(form.get('dailyMinutes') || 60),
      topics: topicTitles.map((topic) => { const old = oldTopics.get(topic.toLocaleLowerCase('fr-FR')); return { id: old?.id || makeId('topic'), title: topic.slice(0, 120), estimatedMinutes: old?.estimatedMinutes || 30 }; }),
      createdAt: existing?.createdAt || Date.now(), updatedAt: Date.now()
    };
    if (existing) {
      const topicIds = new Set(item.topics.map((topic) => topic.id));
      state.tasks = state.tasks.map((task) => {
        if (!(task.generated && task.examId === item.id && task.status === 'done' && task.topicId && !topicIds.has(task.topicId))) return task;
        const { generated, examId: linkedExamId, topicId, kind, planKey, ...history } = task;
        return history;
      });
      state.exams = state.exams.map((entry) => entry.id === item.id ? item : entry);
    } else state.exams.push(item);
    closeDialog(); await replanExam(item.id, false); navigate('exams'); toast(existing ? 'Examen mis à jour et plan réorganisé.' : 'Examen ajouté et plan généré.');
  } else if (type === 'settings') {
    state.profile.name = String(form.get('profileName') || 'Étudiant').trim(); state.profile.level = String(form.get('profileLevel') || '').trim();
    state.preferences.weeklyGoalMinutes = Number(form.get('weeklyGoalHours') || 6) * 60; state.preferences.pomodoroMinutes = Number(form.get('pomodoroMinutes') || 25); state.preferences.theme = String(form.get('theme') || 'light');
    if (state.timer?.phase === 'idle') state.timer = { phase: 'idle', remainingSeconds: 0, endsAt: null };
    await persist(); closeDialog(); renderAll(); toast('Paramètres enregistrés.');
  }
}

async function toggleTask(taskId, checked) {
  state.tasks = state.tasks.map((task) => task.id === taskId ? { ...task, status: checked ? 'done' : 'todo', completedAt: checked ? Date.now() : null } : task);
  await persist(); renderAll(); if (checked) toast('Bien joué, tâche terminée !');
}
async function deleteTask(taskId) {
  const task = state.tasks.find((item) => item.id === taskId); if (!task) return;
  if (!window.confirm('Supprimer « ' + task.title + ' » ?')) return;
  state.tasks = state.tasks.filter((item) => item.id !== taskId); await persist(); renderAll(); toast('Tâche supprimée.');
}
async function deleteCourse(courseId) {
  const course = state.courses.find((item) => item.id === courseId); if (!course) return;
  if (!window.confirm('Supprimer le cours « ' + course.title + ' »' + (course.fileId ? ' et son PDF local' : '') + ' ?')) return;
  if (course.fileId) { try { await deleteLocalFile(course.fileId); } catch (error) { console.warn('Le PDF local n’a pas pu être retiré.', error); } }
  state.courses = state.courses.filter((item) => item.id !== courseId);
  await persist(); renderAll(); toast('Cours supprimé.');
}
async function openCourseFile(courseId) {
  const course = state.courses.find((item) => item.id === courseId); if (!course?.fileId) return;
  const preview = window.open('about:blank', '_blank');
  if (preview) preview.opener = null;
  try {
    const blob = await readLocalFile(course.fileId);
    if (!blob) { preview?.close(); toast('Ce PDF n’est plus disponible sur cet appareil.'); return; }
    const url = URL.createObjectURL(blob);
    if (preview) preview.location.href = url;
    else {
      const link = document.createElement('a'); link.href = url; link.target = '_blank'; link.rel = 'noopener'; link.click();
      toast('Autorise les fenêtres surgissantes pour ouvrir ce PDF.');
    }
    setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
  } catch (error) { preview?.close(); toast(error.message || 'Impossible d’ouvrir ce PDF local.'); }
}
async function deleteSubject(subjectId) {
  const subject = subjectFor(subjectId); if (!subject) return;
  const linkedDecks = state.decks.filter((deck) => deck.subjectId === subjectId).map((deck) => deck.id);
  const linkedTasks = state.tasks.filter((task) => task.subjectId === subjectId).length;
  const linkedCards = state.cards.filter((card) => linkedDecks.includes(card.deckId)).length;
  if (!window.confirm('Supprimer « ' + subject.name + ' » ? ' + linkedTasks + ' tâche(s), ' + linkedDecks.length + ' paquet(s) et ' + linkedCards + ' carte(s) associée(s) seront aussi supprimés.')) return;
  const deletedCardIds = new Set(state.cards.filter((card) => linkedDecks.includes(card.deckId)).map((card) => card.id));
  state.subjects = state.subjects.filter((item) => item.id !== subjectId); state.tasks = state.tasks.filter((task) => task.subjectId !== subjectId); state.decks = state.decks.filter((deck) => deck.subjectId !== subjectId); state.cards = state.cards.filter((card) => !linkedDecks.includes(card.deckId)); state.reviewLogs = state.reviewLogs.filter((log) => !deletedCardIds.has(log.cardId)); state.exams = state.exams.filter((exam) => exam.subjectId !== subjectId);
  if (!deckFor(selectedDeckId)) selectedDeckId = state.decks[0]?.id || null;
  await persist(); renderAll(); toast('Matière supprimée.');
}
async function deleteDeck(deckId) {
  const deck = deckFor(deckId); if (!deck) return;
  const count = state.cards.filter((card) => card.deckId === deckId).length;
  if (!window.confirm('Supprimer le paquet « ' + deck.name + ' » et ses ' + count + ' carte(s) ?')) return;
  const deletedCardIds = new Set(state.cards.filter((card) => card.deckId === deckId).map((card) => card.id));
  state.decks = state.decks.filter((item) => item.id !== deckId); state.cards = state.cards.filter((card) => card.deckId !== deckId); state.reviewLogs = state.reviewLogs.filter((log) => !deletedCardIds.has(log.cardId));
  if (selectedDeckId === deckId) { selectedDeckId = state.decks[0]?.id || null; currentCardId = null; }
  await persist(); renderAll(); toast('Paquet supprimé.');
}

async function deleteExam(examId) {
  const exam = state.exams.find((item) => item.id === examId); if (!exam) return;
  const pendingCount = state.tasks.filter((task) => task.generated && task.examId === examId && task.status !== 'done').length;
  if (!window.confirm('Supprimer « ' + exam.title + ' » et ses ' + pendingCount + ' séance(s) restantes ? Les séances terminées resteront dans ton historique.')) return;
  state.exams = state.exams.filter((item) => item.id !== examId);
  state.tasks = state.tasks.filter((task) => !(task.generated && task.examId === examId && task.status !== 'done')).map((task) => {
    if (!(task.generated && task.examId === examId)) return task;
    const { generated, examId: linkedExamId, topicId, kind, planKey, ...history } = task;
    return history;
  });
  await persist(); renderAll(); toast('Examen supprimé.');
}

async function rateCurrentCard(ratingName) {
  const card = state.cards.find((item) => item.id === currentCardId);
  const rating = FSRS.Rating[ratingName];
  if (!card || !Number.isInteger(rating) || !flipped) return;
  const now = new Date();
  const before = cardsInView();
  const currentIndex = Math.max(0, before.findIndex((item) => item.id === card.id));
  const scheduled = getSchedule(card, now);
  const result = fsrsScheduler.review({ card: scheduled, grade: rating, now });
  card.fsrs = JSON.parse(JSON.stringify(result.card));
  card.status = isCardDue(card, now) ? 'review' : 'scheduled';
  card.updatedAt = Date.now();
  const serializedLog = JSON.parse(JSON.stringify(result.revlog));
  state.reviewLogs.push({
    id: makeId('review'), cardId: card.id, deckId: card.deckId, rating: ratingName,
    reviewedAt: now.toISOString(), dueBefore: scheduled.dueAt.toISOString(), dueAfter: result.card.dueAt.toISOString(),
    intervalDays: Math.max(0, (result.card.dueAt.getTime() - now.getTime()) / 86400000),
    recalled: ratingName !== 'Again', fsrs: serializedLog
  });
  const nextName = ratingName === 'Again' ? 'On reprend cette notion bientôt.' : 'Révision enregistrée.';
  await persist();
  const after = cardsInView();
  currentCardId = after[Math.min(currentIndex, Math.max(0, after.length - 1))]?.id || null;
  flipped = false;
  renderAll();
  const nextDate = result.card.dueAt;
  toast(nextName + ' Prochaine fois : ' + dueText(nextDate) + '.');
}
async function deleteCard(cardId) {
  const card = state.cards.find((item) => item.id === cardId); if (!card) return;
  if (!window.confirm('Supprimer cette flashcard ?')) return;
  state.cards = state.cards.filter((item) => item.id !== cardId); state.reviewLogs = state.reviewLogs.filter((log) => log.cardId !== cardId); currentCardId = cardsInView()[0]?.id || null; flipped = false;
  await persist(); renderAll(); toast('Flashcard supprimée.');
}
function moveCard(direction) {
  const cards = cardsInView(); if (!cards.length) return;
  const index = cards.findIndex((card) => card.id === currentCardId); const nextIndex = (index + direction + cards.length) % cards.length;
  currentCardId = cards[nextIndex].id; flipped = false; renderFlashcards();
}

function openSearch() { const dialog = $('#search-dialog'); if (!dialog.open) dialog.showModal(); $('#search-input').value = ''; renderSearchResults(''); setTimeout(() => $('#search-input').focus(), 20); }
function renderSearchResults(query) {
  const term = query.trim().toLocaleLowerCase('fr-FR');
  if (!term) { searchMatches = []; $('#search-results').innerHTML = '<div class="empty-state">Recherche dans tes cours, tâches, matières, examens et cartes.</div>'; return; }
  searchMatches = [];
  state.tasks.forEach((task) => { const subject = subjectFor(task.subjectId); const text = (task.title + ' ' + (subject?.name || '')).toLocaleLowerCase('fr-FR'); if (text.includes(term)) searchMatches.push({ type: 'task', id: task.id, icon: '✓', title: task.title, detail: (subject?.name || 'Sans matière') + ' · ' + formatDate(parseDay(task.date)) }); });
  state.subjects.forEach((subject) => { if ((subject.name + ' ' + subject.detail).toLocaleLowerCase('fr-FR').includes(term)) searchMatches.push({ type: 'subject', id: subject.id, icon: subject.emoji || '📘', title: subject.name, detail: subject.detail || 'Matière' }); });
  state.cards.forEach((card) => { const deck = deckFor(card.deckId); if ((card.question + ' ' + card.answer + ' ' + (deck?.name || '')).toLocaleLowerCase('fr-FR').includes(term)) searchMatches.push({ type: 'card', id: card.id, icon: '▧', title: card.question, detail: deck?.name || 'Flashcard' }); });
  state.courses.forEach((course) => { if ((course.title + ' ' + course.description + ' ' + courseSubjectName(course)).toLocaleLowerCase('fr-FR').includes(term)) searchMatches.push({ type: 'course', id: course.id, icon: '📘', title: course.title, detail: courseSubjectName(course) + ' · Cours' }); });
  state.exams.forEach((exam) => { const subject = subjectFor(exam.subjectId); if ((exam.title + ' ' + (subject?.name || '') + ' ' + exam.topics.map((topic) => topic.title).join(' ')).toLocaleLowerCase('fr-FR').includes(term)) searchMatches.push({ type: 'exam', id: exam.id, icon: '◷', title: exam.title, detail: (subject?.name || 'Examen') + ' · ' + exam.topics.length + ' chapitre(s)' }); });
  $('#search-results').innerHTML = searchMatches.length ? searchMatches.slice(0, 12).map((item, index) => '<button class="search-result" data-search-index="' + index + '"><span>' + escapeHTML(item.icon) + '</span><span><strong>' + escapeHTML(item.title) + '</strong><small>' + escapeHTML(item.detail) + '</small></span></button>').join('') : '<div class="empty-state">Aucun résultat pour « ' + escapeHTML(query) + ' ».</div>';
}
function openSearchMatch(index) {
  const item = searchMatches[index]; if (!item) return; closeSearch();
  if (item.type === 'task') { const task = state.tasks.find((entry) => entry.id === item.id); if (task) { weekStart = mondayOf(parseDay(task.date)); navigate('planning'); setTimeout(() => openTaskDialog(task), 0); } }
  if (item.type === 'subject') { navigate('subjects'); setTimeout(() => showDialog({ eyebrow: 'Matière', title: subjectFor(item.id)?.name || '', fields: '<p>' + escapeHTML(subjectFor(item.id)?.detail || '') + '</p>', submitLabel: null, cancelLabel: 'Fermer', context: { type: 'info' } }), 0); }
  if (item.type === 'card') { const card = state.cards.find((entry) => entry.id === item.id); if (card) { selectedDeckId = card.deckId; currentCardId = card.id; cardFilter = 'all'; flipped = false; navigate('flashcards'); } }
  if (item.type === 'exam') { navigate('exams'); setTimeout(() => document.getElementById('exam-card-' + item.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 20); }
  if (item.type === 'course') { const course = state.courses.find((entry) => entry.id === item.id); if (course) { courseQuery = course.title; courseSubjectFilter = 'all'; navigate('courses'); } }
}

async function downloadBackup() {
  const blob = new Blob([exportState(state)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const link = document.createElement('a');
  link.href = url; link.download = 'revise-sauvegarde-' + dateKey(new Date()) + '.json'; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); toast('Sauvegarde exportée.');
}
async function importBackup(file) {
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text()); const imported = importState(parsed);
    if (!window.confirm('Remplacer les données de cet appareil par la sauvegarde importée ?')) return;
    state = await saveState(imported); selectedDeckId = state.decks[0]?.id || null; currentCardId = null; closeDialog(); renderAll();
    if (state.timer?.phase === 'running') startTimerTicker(); else { clearInterval(timerInterval); timerInterval = null; }
    toast('Sauvegarde importée.');
  } catch (error) { window.alert('Cette sauvegarde ne peut pas être importée : ' + error.message); }
  finally { $('#import-file').value = ''; }
}
async function resetData() {
  if (!window.confirm('Réinitialiser tes cours, PDF, planning, matières et cartes ? Cette action est définitive.')) return;
  clearInterval(timerInterval); timerInterval = null; clearTimeout(tutorReplyTimer); tutorReplyTimer = null;
  try { await clearLocalFiles(); } catch (error) { console.warn('Les PDF locaux n’ont pas pu être effacés.', error); }
  state = await saveState(createFreshState()); selectedDeckId = null; currentCardId = null; renderAll(); closeDialog(); toast('Exemple de départ restauré.');
}

async function handleAction(action, button) {
  const id = button.dataset.id;
  switch (action) {
    case 'new-task': openTaskDialog(null, dateKey(new Date())); break;
    case 'new-course': openCourseDialog(); break;
    case 'edit-course': { const course = state.courses.find((item) => item.id === id); if (course) openCourseDialog(course); break; }
    case 'delete-course': await deleteCourse(id); break;
    case 'course-pdf': await openCourseFile(id); break;
    case 'day-prev': selectedDate = dateKey(addDays(parseDay(selectedDate), -1)); weekStart = mondayOf(parseDay(selectedDate)); renderPlanner(); break;
    case 'day-next': selectedDate = dateKey(addDays(parseDay(selectedDate), 1)); weekStart = mondayOf(parseDay(selectedDate)); renderPlanner(); break;
    case 'day-today': selectedDate = dateKey(new Date()); weekStart = mondayOf(new Date()); renderPlanner(); break;
    case 'select-day': selectedDate = button.dataset.date; renderPlanner(); break;
    case 'tutor-suggestion': await sendTutorMessage(button.dataset.prompt); $('#tutor-input').value = ''; break;
    case 'clear-chat': await startNewConversation(); break;
    case 'new-exam': openExamDialog(); break;
    case 'edit-exam': { const exam = state.exams.find((item) => item.id === id); if (exam) openExamDialog(exam); break; }
    case 'delete-exam': await deleteExam(id); break;
    case 'replan-exam': await replanExam(id); break;
    case 'task-on-date': selectedDate = button.dataset.date; openTaskDialog(null, selectedDate); break;
    case 'edit-task': { const task = state.tasks.find((item) => item.id === id); if (task) openTaskDialog(task); break; }
    case 'delete-task': await deleteTask(id); break;
    case 'new-subject': openSubjectDialog(); break;
    case 'edit-subject': { const subject = subjectFor(id); if (subject) openSubjectDialog(subject); break; }
    case 'delete-subject': await deleteSubject(id); break;
    case 'task-for-subject': openTaskDialog(null, dateKey(new Date()), id); break;
    case 'new-deck': openDeckDialog(); break;
    case 'edit-deck': { const deck = deckFor(id); if (deck) openDeckDialog(deck); break; }
    case 'delete-deck': await deleteDeck(id); break;
    case 'select-deck': selectedDeckId = id; currentCardId = null; flipped = false; renderFlashcards(); break;
    case 'new-card': openCardDialog(); break;
    case 'edit-card': { const card = state.cards.find((item) => item.id === id); if (card) openCardDialog(card); break; }
    case 'card-prev': moveCard(-1); break;
    case 'card-next': moveCard(1); break;
    case 'card-rate': await rateCurrentCard(button.dataset.rating); break;
    case 'edit-current-card': { const card = state.cards.find((item) => item.id === currentCardId); if (card) openCardDialog(card); break; }
    case 'delete-current-card': await deleteCard(currentCardId); break;
    case 'week-prev': weekStart = addDays(weekStart, -7); selectedDate = dateKey(weekStart); renderPlanner(); break;
    case 'week-next': weekStart = addDays(weekStart, 7); selectedDate = dateKey(weekStart); renderPlanner(); break;
    case 'week-today': weekStart = mondayOf(new Date()); selectedDate = dateKey(new Date()); renderPlanner(); break;
    case 'week-day': selectedDate = button.dataset.date; weekStart = mondayOf(parseDay(selectedDate)); navigate('planning'); break;
    case 'timer-toggle': await toggleTimer(); break;
    case 'timer-stop': await stopTimer(); break;
    case 'close-dialog': closeDialog(); break;
    case 'settings': openSettingsDialog(); break;
    case 'theme-toggle':
      state.preferences.theme = state.preferences.theme === 'dark' ? 'light' : 'dark';
      await persist(); renderAll(); toast(state.preferences.theme === 'dark' ? 'Thème sombre activé.' : 'Thème clair activé.');
      break;
    case 'export-data': await downloadBackup(); break;
    case 'import-data': $('#import-file').click(); break;
    case 'reset-data': await resetData(); break;
    case 'notifications': openNotifications(); break;
    case 'search': openSearch(); break;
    case 'close-search': closeSearch(); break;
  }
}

function bindEvents() {
  document.addEventListener('click', async (event) => {
    if (document.body.classList.contains('menu-open') && event.target === document.body) {
      $('#sidebar').classList.remove('mobile-open');
      document.body.classList.remove('menu-open');
      $('#mobile-menu').setAttribute('aria-expanded', 'false');
      return;
    }
    const routeButton = event.target.closest('[data-route]');
    if (routeButton) { navigate(routeButton.dataset.route); return; }
    const actionButton = event.target.closest('[data-action]');
    if (actionButton) { await handleAction(actionButton.dataset.action, actionButton); return; }
    const subjectButton = event.target.closest('[data-subject-filter]');
    if (subjectButton) { subjectFilter = subjectButton.dataset.subjectFilter; renderSubjects(); return; }
    const cardButton = event.target.closest('[data-card-filter]');
    if (cardButton) { cardFilter = cardButton.dataset.cardFilter; currentCardId = null; flipped = false; renderFlashcards(); return; }
    const progressButton = event.target.closest('[data-progress-range]');
    if (progressButton) { progressRange = Number(progressButton.dataset.progressRange) === 30 ? 30 : 7; renderProgress(); return; }
    const searchResult = event.target.closest('[data-search-index]');
    if (searchResult) { openSearchMatch(Number(searchResult.dataset.searchIndex)); return; }
  });
  document.addEventListener('change', async (event) => {
    if (event.target.matches('[data-action="task-toggle"]')) await toggleTask(event.target.dataset.id, event.target.checked);
    if (event.target.id === 'task-filter') { taskFilter = event.target.value; renderPlanner(); }
    if (event.target.id === 'deck-select') { selectedDeckId = event.target.value || null; currentCardId = null; flipped = false; renderFlashcards(); }
    if (event.target.id === 'selected-date') { selectedDate = event.target.value || dateKey(new Date()); weekStart = mondayOf(parseDay(selectedDate)); renderPlanner(); }
    if (event.target.id === 'course-subject-filter') { courseSubjectFilter = event.target.value; renderCourses(); }
    if (event.target.id === 'import-file') await importBackup(event.target.files?.[0]);
  });
  $('#course-search').addEventListener('input', (event) => { courseQuery = event.target.value; renderCourses(); });
  $('#dialog-form').addEventListener('submit', async (event) => {
    const submitter = event.submitter;
    if (submitter) { submitter.disabled = true; submitter.setAttribute('aria-busy', 'true'); }
    try { await handleDialogSubmit(event); }
    catch (error) { console.error('Enregistrement impossible.', error); toast('La modification n’a pas pu être enregistrée. Réessaie.'); }
    finally {
      if (submitter?.isConnected) { submitter.disabled = false; submitter.removeAttribute('aria-busy'); }
    }
  });
  $('#profile-form').addEventListener('submit', async (event) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const nameField = $('#profile-name-field');
    const name = String(form.get('profileName') || '').trim();
    if (!name) { nameField.setCustomValidity('Saisis ton nom pour enregistrer le profil.'); nameField.reportValidity(); nameField.addEventListener('input', () => nameField.setCustomValidity(''), { once: true }); return; }
    const submitter = event.submitter;
    if (submitter) { submitter.disabled = true; submitter.setAttribute('aria-busy', 'true'); }
    state.profile.name = name;
    state.profile.level = String(form.get('profileLevel') || '').trim();
    state.profile.program = String(form.get('program') || '').trim();
    state.profile.institution = String(form.get('institution') || '').trim();
    state.profile.academicGoal = String(form.get('academicGoal') || '').trim();
    try { await persist(); renderAll(); toast('Ton profil a été mis à jour.'); }
    catch (error) { console.error('Profil non enregistré.', error); toast('Le profil n’a pas pu être enregistré. Réessaie.'); }
    finally { if (submitter?.isConnected) { submitter.disabled = false; submitter.removeAttribute('aria-busy'); } }
  });
  $('#tutor-form').addEventListener('submit', async (event) => {
    event.preventDefault(); const input = $('#tutor-input'); const text = input.value; input.value = ''; input.style.height = ''; await sendTutorMessage(text);
  });
  $('#tutor-ai-consent').addEventListener('change', async (event) => {
    state.preferences.geminiConsent = event.currentTarget.checked;
    try { await persist(); }
    catch (error) { event.currentTarget.checked = !event.currentTarget.checked; state.preferences.geminiConsent = event.currentTarget.checked; toast('Le choix de confidentialité n’a pas pu être enregistré.'); }
  });
  $('#tutor-course-context').addEventListener('change', (event) => { tutorCourseContext = event.currentTarget.value || 'all'; renderTutor(); });
  $('#tutor-input').addEventListener('input', (event) => {
    const input = event.currentTarget;
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 112) + 'px';
  });
  $('#flashcard').addEventListener('click', () => { if (!cardsInView().length) return; flipped = !flipped; renderFlashcards(); });
  $('#search-input').addEventListener('input', (event) => renderSearchResults(event.target.value));
  $('#search-input').addEventListener('keydown', (event) => { if (event.key === 'Enter' && searchMatches.length) { event.preventDefault(); openSearchMatch(0); } });
  $('#search-open').addEventListener('click', openSearch);
  $('#notifications-open').addEventListener('click', openNotifications);
  $('#mobile-menu').addEventListener('click', () => {
    const open = !$('#sidebar').classList.contains('mobile-open');
    $('#sidebar').classList.toggle('mobile-open', open);
    document.body.classList.toggle('menu-open', open);
    $('#mobile-menu').setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('keydown', (event) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); openSearch(); } });
  window.addEventListener('hashchange', () => navigate(location.hash.slice(1)));
  window.addEventListener('popstate', () => navigate(location.hash.slice(1)));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkTimer(); });
  window.addEventListener('unhandledrejection', (event) => {
    console.error('Une action de Révise a échoué.', event.reason);
    toast('Une action a échoué. Vérifie les données et réessaie.');
  });
}

async function init() {
  if (!FSRS?.DefaultScheduler) throw new Error('Le moteur de révision espacée ne s’est pas chargé. Recharge la page et vérifie que les fichiers de l’application sont complets.');
  fsrsScheduler = await FSRS.DefaultScheduler({ version: 'FSRS-7', desiredRetention: 0.9, learningSteps: ['1m', '10m'], relearningSteps: ['10m'], enableFuzz: false });
  state = await loadState();
  if (!state.profile) state.profile = { name: 'Étudiant', level: '' };
  if (!state.preferences) state.preferences = { weeklyGoalMinutes: 360, pomodoroMinutes: 25, theme: 'light' };
  selectedDeckId = state.decks[0]?.id || null;
  bindEvents();
  bindHeroParallax();
  bindPageScenes();
  route = routeTitles[location.hash.slice(1)] ? location.hash.slice(1) : 'dashboard';
  navigate(route); renderAll();
  await refreshTutorStatus();
  if (state.timer?.phase === 'running') startTimerTicker();
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch((error) => console.warn('Mode hors ligne indisponible.', error));
}

init().catch((error) => {
  console.error('Impossible de démarrer Révise.', error);
  document.body.innerHTML = '<main style="max-width:650px;margin:12vh auto;padding:24px;font:16px system-ui"><h1>Révise ne peut pas démarrer</h1><p>Recharge la page. Si le problème continue, exporte ou réimporte ta sauvegarde depuis les paramètres du navigateur.</p><pre style="white-space:pre-wrap;color:#777">' + escapeHTML(error.message) + '</pre></main>';
});
