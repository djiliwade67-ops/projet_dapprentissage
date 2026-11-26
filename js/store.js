const DB_NAME = 'revise-local';
const DB_VERSION = 1;
const FILE_DB_NAME = 'revise-files';
const FILE_DB_VERSION = 1;
const STATE_KEY = 'primary';
const FALLBACK_KEY = 'revise-state-v1';
let databasePromise;
let fileDatabasePromise;
let memoryState = null;

export const makeId = (prefix = 'item') => prefix + '_' + (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36));

function dayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + d;
}

function starterState() {
  const today = dayKey();
  const tomorrow = dayKey(new Date(Date.now() + 86400000));
  const subjects = [
    { id: 'sub-svt', name: 'SVT', detail: 'Cellules et génétique', emoji: '🧬', color: 'green' },
    { id: 'sub-maths', name: 'Mathématiques', detail: 'Fonctions et géométrie', emoji: '📐', color: 'blue' },
    { id: 'sub-history', name: 'Histoire-Géo', detail: 'Révolution française', emoji: '🌍', color: 'peach' },
    { id: 'sub-physics', name: 'Physique-Chimie', detail: 'Matière et énergie', emoji: '⚗️', color: 'purple' },
    { id: 'sub-french', name: 'Français', detail: 'Grammaire et littérature', emoji: '📚', color: 'pink' }
  ];
  const decks = [
    { id: 'deck-svt', name: 'SVT · Cellules', subjectId: 'sub-svt', emoji: '🧬' },
    { id: 'deck-maths', name: 'Maths · Fonctions', subjectId: 'sub-maths', emoji: '📐' },
    { id: 'deck-history', name: 'Histoire · Révolution', subjectId: 'sub-history', emoji: '🌍' }
  ];
  const tasks = [
    { id: 'task-svt', title: 'Relire le chapitre sur les cellules', subjectId: 'sub-svt', date: today, startTime: '09:00', duration: 25, status: 'todo', createdAt: Date.now() },
    { id: 'task-maths', title: 'Faire les exercices sur les fonctions', subjectId: 'sub-maths', date: today, startTime: '10:00', duration: 30, status: 'todo', createdAt: Date.now() },
    { id: 'task-history', title: 'Terminer la fiche sur la Révolution', subjectId: 'sub-history', date: today, startTime: '11:00', duration: 20, status: 'done', createdAt: Date.now() },
    { id: 'task-physics', title: 'Revoir les formules de physique', subjectId: 'sub-physics', date: tomorrow, startTime: '14:00', duration: 25, status: 'todo', createdAt: Date.now() }
  ];
  const cards = [
    { id: 'card-svt', deckId: 'deck-svt', question: 'Quel est le rôle principal des mitochondries dans une cellule ?', answer: 'Elles produisent l’énergie nécessaire au fonctionnement de la cellule, sous forme d’ATP.', status: 'review', updatedAt: Date.now() },
    { id: 'card-maths', deckId: 'deck-maths', question: 'Quelle est la formule de l’aire d’un triangle ?', answer: 'Aire = (base × hauteur) ÷ 2.', status: 'review', updatedAt: Date.now() },
    { id: 'card-history', deckId: 'deck-history', question: 'En quelle année débute la Révolution française ?', answer: 'En 1789, avec notamment la prise de la Bastille le 14 juillet.', status: 'mastered', updatedAt: Date.now() }
  ];
  const courses = [
    { id: 'course-svt-cellule', subjectId: 'sub-svt', subjectName: 'SVT', title: 'La cellule et ses organites', description: 'Organisation cellulaire, noyau, membrane et rôle des mitochondries.', learnedAt: today, createdAt: Date.now(), fileId: '', fileName: '', fileSize: 0 },
    { id: 'course-maths-fonctions', subjectId: 'sub-maths', subjectName: 'Mathématiques', title: 'Introduction aux fonctions', description: 'Fonctions linéaires, images, antécédents et représentation graphique.', learnedAt: dayKey(new Date(Date.now() - 86400000)), createdAt: Date.now() - 86400000, fileId: '', fileName: '', fileSize: 0 },
    { id: 'course-history-1789', subjectId: 'sub-history', subjectName: 'Histoire-Géo', title: 'La Révolution française', description: 'Les événements clés de 1789 et les transformations politiques.', learnedAt: today, createdAt: Date.now() - 172800000, fileId: '', fileName: '', fileSize: 0 }
  ];
  return {
    version: 2,
    profile: { name: 'Alex Martin', level: 'Licence 1', program: 'Sciences de la vie', institution: 'Université de Dakar', academicGoal: 'Réussir mes partiels avec une routine régulière' },
    preferences: { weeklyGoalMinutes: 360, pomodoroMinutes: 25, theme: 'light', geminiConsent: false },
    subjects, tasks, decks, cards: cards.map((card) => ({ ...card, fsrs: null })), courses, exams: [], reviewLogs: [],
    tutorMessages: [{ id: 'tutor-welcome', role: 'assistant', text: 'Salut ! Je peux t’aider à comprendre tes cours, préparer un examen et construire un plan de révision. Choisis le contexte pédagogique à utiliser, puis pose ta question.', createdAt: new Date().toISOString() }],
    sessions: [], timer: { phase: 'idle', remainingSeconds: 0, endsAt: null }, createdAt: Date.now(), updatedAt: Date.now()
  };
}

function openDatabase() {
  if (!('indexedDB' in globalThis)) return Promise.reject(new Error('IndexedDB indisponible'));
  if (!databasePromise) databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('state')) db.createObjectStore('state', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Impossible d’ouvrir le stockage local'));
    request.onblocked = () => reject(new Error('Le stockage est occupé par un autre onglet'));
  });
  return databasePromise;
}

function openFileDatabase() {
  if (!('indexedDB' in globalThis)) return Promise.reject(new Error('Le stockage local des fichiers PDF est indisponible dans ce navigateur.'));
  if (!fileDatabasePromise) fileDatabasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(FILE_DB_NAME, FILE_DB_VERSION);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains('files')) request.result.createObjectStore('files', { keyPath: 'id' }); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Impossible d’ouvrir le stockage local des fichiers.'));
    request.onblocked = () => reject(new Error('Le stockage des fichiers est occupé par un autre onglet.'));
  });
  return fileDatabasePromise;
}

function normalizeState(value) {
  if (!value || typeof value !== 'object') throw new Error('Fichier de données invalide');
  if (![1, 2].includes(Number(value.version))) throw new Error('Cette version de sauvegarde n’est pas prise en charge');
  const base = starterState();
  const records = (items) => Array.isArray(items) ? items.filter((item) => item && typeof item === 'object' && !Array.isArray(item)) : [];
  const dateValue = (date) => /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? String(date) : dayKey();
  const bounded = (value, fallback, min, max) => Math.min(max, Math.max(min, Number.isFinite(Number(value)) ? Number(value) : fallback));
  const state = {
    ...base,
    ...value,
    profile: { ...base.profile, ...(value.profile && typeof value.profile === 'object' && !Array.isArray(value.profile) ? value.profile : {}) },
    preferences: { ...base.preferences, ...(value.preferences && typeof value.preferences === 'object' && !Array.isArray(value.preferences) ? value.preferences : {}) },
    subjects: (Array.isArray(value.subjects) ? records(value.subjects) : base.subjects).map((item) => ({ ...item, id: String(item.id || makeId('subject')), name: String(item.name || 'Matière'), detail: String(item.detail || ''), emoji: String(item.emoji || '📘'), color: ['green', 'blue', 'peach', 'purple', 'pink'].includes(item.color) ? item.color : 'green' })),
    tasks: records(value.tasks).map((item) => ({ ...item, id: String(item.id || makeId('task')), title: String(item.title || 'Tâche de révision'), subjectId: String(item.subjectId || ''), date: dateValue(item.date), startTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(item.startTime || '')) ? String(item.startTime) : '09:00', duration: bounded(item.duration, 25, 5, 600), status: item.status === 'done' ? 'done' : 'todo', createdAt: bounded(item.createdAt, Date.now(), 0, Number.MAX_SAFE_INTEGER) })),
    decks: records(value.decks).map((item) => ({ ...item, id: String(item.id || makeId('deck')), name: String(item.name || 'Nouveau paquet'), subjectId: String(item.subjectId || ''), emoji: String(item.emoji || '🗂️') })),
    cards: records(value.cards).map((item) => ({ ...item, id: String(item.id || makeId('card')), deckId: String(item.deckId || ''), question: String(item.question || ''), answer: String(item.answer || ''), status: item.status === 'mastered' ? 'mastered' : 'review', fsrs: item.fsrs && typeof item.fsrs === 'object' && !Array.isArray(item.fsrs) ? item.fsrs : null, updatedAt: bounded(item.updatedAt, Date.now(), 0, Number.MAX_SAFE_INTEGER) })).filter((item) => item.question && item.answer),
    courses: records(value.courses).map((item) => ({ ...item, id: String(item.id || makeId('course')), subjectId: String(item.subjectId || ''), subjectName: String(item.subjectName || '').slice(0, 80), title: String(item.title || 'Nouveau cours').slice(0, 120), description: String(item.description || '').slice(0, 1200), learnedAt: dateValue(item.learnedAt), createdAt: bounded(item.createdAt, Date.now(), 0, Number.MAX_SAFE_INTEGER), fileId: String(item.fileId || ''), fileName: String(item.fileName || '').slice(0, 200), fileSize: bounded(item.fileSize, 0, 0, 100000000) })).filter((item) => item.title),
    exams: records(value.exams).map((item) => ({
      ...item,
      id: String(item.id || makeId('exam')),
      title: String(item.title || 'Examen').slice(0, 100),
      subjectId: String(item.subjectId || ''),
      date: dateValue(item.date),
      dailyMinutes: bounded(item.dailyMinutes, 60, 15, 360),
      topics: records(item.topics).map((topic) => ({ id: String(topic.id || makeId('topic')), title: String(topic.title || 'Notion à réviser').slice(0, 120), estimatedMinutes: bounded(topic.estimatedMinutes, 30, 10, 180) })).filter((topic) => topic.title),
      createdAt: bounded(item.createdAt, Date.now(), 0, Number.MAX_SAFE_INTEGER),
      updatedAt: bounded(item.updatedAt, Date.now(), 0, Number.MAX_SAFE_INTEGER)
    })),
    reviewLogs: records(value.reviewLogs).map((item) => ({ ...item, id: String(item.id || makeId('review')), cardId: String(item.cardId || ''), deckId: String(item.deckId || ''), rating: String(item.rating || 'Good'), reviewedAt: String(item.reviewedAt || new Date().toISOString()), dueAfter: String(item.dueAfter || ''), intervalDays: bounded(item.intervalDays, 0, 0, 36500) })).slice(-10000),
    tutorMessages: (Array.isArray(value.tutorMessages) ? records(value.tutorMessages) : records(base.tutorMessages)).map((item) => ({ id: String(item.id || makeId('message')), role: item.role === 'user' ? 'user' : 'assistant', text: String(item.text || '').slice(0, 4000), createdAt: String(item.createdAt || new Date().toISOString()) })).filter((item) => item.text).slice(-200),
    sessions: records(value.sessions).map((item) => ({ ...item, id: String(item.id || makeId('session')), date: dateValue(item.date), minutes: bounded(item.minutes, 0, 0, 600), endedAt: bounded(item.endedAt, Date.now(), 0, Number.MAX_SAFE_INTEGER) })),
    timer: { phase: 'idle', remainingSeconds: 0, endsAt: null, ...(value.timer && typeof value.timer === 'object' && !Array.isArray(value.timer) ? value.timer : {}) }
  };
  // Version 1 had manual card statuses but no review history. Keep all content and
  // start those cards as new FSRS cards; a manual "mastered" toggle is not evidence.
  state.version = 2;
  state.profile.name = String(state.profile.name || 'Étudiant').slice(0, 50);
  state.profile.level = String(state.profile.level || '').slice(0, 50);
  state.profile.program = String(state.profile.program || '').slice(0, 100);
  state.profile.institution = String(state.profile.institution || '').slice(0, 120);
  state.profile.academicGoal = String(state.profile.academicGoal || '').slice(0, 240);
  state.preferences.weeklyGoalMinutes = bounded(state.preferences.weeklyGoalMinutes, 360, 60, 3600);
  state.preferences.pomodoroMinutes = Number(state.preferences.pomodoroMinutes) === 50 ? 50 : 25;
  state.preferences.theme = state.preferences.theme === 'dark' ? 'dark' : 'light';
  state.exams = state.exams.filter((exam) => exam.title && exam.topics.length);
  state.timer.phase = ['idle', 'paused', 'running'].includes(state.timer.phase) ? state.timer.phase : 'idle';
  state.timer.remainingSeconds = bounded(state.timer.remainingSeconds, 0, 0, 3600);
  state.timer.endsAt = Number.isFinite(Number(state.timer.endsAt)) && Number(state.timer.endsAt) > 0 ? Number(state.timer.endsAt) : null;
  return state;
}

export async function loadState() {
  try {
    const db = await openDatabase();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction('state', 'readonly');
      const request = tx.objectStore('state').get(STATE_KEY);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
    if (record?.value) {
      const loaded = normalizeState(record.value);
      return Number(record.value.version) === loaded.version ? loaded : await saveState(loaded);
    }
  } catch (error) {
    console.warn('Révise utilise le stockage de secours du navigateur.', error);
  }
  try {
    const saved = localStorage.getItem(FALLBACK_KEY);
    if (saved) {
      const value = JSON.parse(saved); const loaded = normalizeState(value);
      return Number(value.version) === loaded.version ? loaded : await saveState(loaded);
    }
  } catch (error) {
    console.warn('La sauvegarde locale ne peut pas être lue.', error);
  }
  try {
    const legacyTasks = JSON.parse(localStorage.getItem('revise-tasks') || 'null');
    if (Array.isArray(legacyTasks) && legacyTasks.length) {
      const migrated = starterState();
      migrated.tasks = legacyTasks.map((task) => {
        const subject = migrated.subjects.find((item) => item.name === task.subject) || migrated.subjects[0];
        return { id: makeId('task'), title: String(task.title || 'Tâche de révision'), subjectId: subject.id, date: dayKey(), duration: parseInt(task.time, 10) || 25, status: task.done ? 'done' : 'todo', createdAt: Date.now() };
      });
      await saveState(migrated);
      return migrated;
    }
  } catch (error) {
    console.warn('Les anciennes tâches ne peuvent pas être importées.', error);
  }
  const initial = starterState();
  await saveState(initial);
  return initial;
}

export async function saveState(state) {
  const clean = normalizeState({ ...state, updatedAt: Date.now() });
  memoryState = clean;
  try { localStorage.setItem(FALLBACK_KEY, JSON.stringify(clean)); } catch (error) { console.warn('La copie de secours locale est indisponible.', error); }
  try {
    const db = await openDatabase();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('state', 'readwrite');
      tx.objectStore('state').put({ id: STATE_KEY, value: clean });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Écriture annulée'));
    });
    return clean;
  } catch (error) {
    if (!memoryState) throw error;
    console.warn('La sauvegarde IndexedDB a échoué; la copie locale est conservée.', error);
    return clean;
  }
}

export function exportState(state) {
  return JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2);
}

export function importState(value) {
  return normalizeState(value);
}

export function createFreshState() {
  return starterState();
}

export function getStorageMode() {
  return ('indexedDB' in globalThis) ? 'IndexedDB avec copie de secours locale' : 'Stockage local du navigateur';
}

export async function saveLocalFile(id, blob) {
  const db = await openFileDatabase();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put({ id: String(id), blob, updatedAt: Date.now() });
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error || new Error('Le PDF n’a pas pu être conservé sur cet appareil.'));
    tx.onabort = () => reject(tx.error || new Error('Le stockage du PDF a été annulé.'));
  });
}

export async function readLocalFile(id) {
  const db = await openFileDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readonly');
    const request = tx.objectStore('files').get(String(id));
    request.onsuccess = () => resolve(request.result?.blob || null);
    request.onerror = () => reject(request.error || new Error('Le PDF local est introuvable.'));
  });
}

export async function deleteLocalFile(id) {
  if (!id) return;
  const db = await openFileDatabase();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').delete(String(id));
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error || new Error('Le PDF n’a pas pu être supprimé.'));
  });
}

export async function clearLocalFiles() {
  const db = await openFileDatabase();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').clear();
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error || new Error('Les PDF locaux n’ont pas pu être effacés.'));
  });
}
