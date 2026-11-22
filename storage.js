/**
 * storage.js - Complete Persistence Layer for Training Planner PWA (v2)
 * Local-first architecture with async interface, collection-based storage,
 * and automatic migration from v1. Ready for remote sync adapter.
 */

const STORAGE_V2_KEY = 'training_planner_v2_data';
const STORAGE_V1_KEY = 'training_planner_v1_data';
const CURRENT_SCHEMA_VERSION = 5;

function normalizeExerciseName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function slugifyId(text, prefix = 'ex') {
  const s = normalizeExerciseName(text).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s || `${prefix}-${Math.random().toString(36).substring(2, 6)}`;
}

function normalizeSessionType(rawType, id = '') {
  if (id === 'rest' || rawType === 'rest') return 'rest';
  if (rawType === 'muay_thai' || rawType === 'muay-thai') return 'muay_thai';
  if (rawType === 'mobility' || id === 'mini-mobility' || id.startsWith('mobility-')) return 'mobility';
  if (rawType === 'cardio' || rawType === 'cardio-mobility') return 'cardio';
  if (rawType === 'other') return 'other';
  return 'strength';
}

function typeToLegacyKind(type) {
  if (type === 'muay_thai') return 'muay-thai';
  if (type === 'cardio') return 'cardio-mobility';
  return type;
}

function toLocalDateKey(date) {
  const d = (date instanceof Date) ? date : new Date(date);
  if (isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isoWeekDayToLocalDateKey(isoWeekStr, dayIndex) {
  if (!isoWeekStr || typeof isoWeekStr !== 'string' || !isoWeekStr.includes('-W')) return null;
  const parts = isoWeekStr.split('-W');
  const year = parseInt(parts[0], 10);
  const weekNumber = parseInt(parts[1], 10);
  if (isNaN(year) || isNaN(weekNumber)) return null;
  const jan4 = new Date(year, 0, 4);
  const jan4DayNr = (jan4.getDay() + 6) % 7; // Mon=0..Sun=6
  const week1Monday = new Date(year, 0, 4 - jan4DayNr);
  const dIdx = Number.isFinite(Number(dayIndex)) ? Number(dayIndex) : 0;
  const target = new Date(week1Monday.getFullYear(), week1Monday.getMonth(), week1Monday.getDate() + (weekNumber - 1) * 7 + dIdx);
  return toLocalDateKey(target);
}

function logHasDoneSets(log) {
  if (!log || !Array.isArray(log.exercises)) return false;
  return log.exercises.some(ex => Array.isArray(ex.sets) && ex.sets.some(s => s && s.done));
}

/**
 * Concise cues (max ~12 words) for the exercise library
 */
const SHORT_EXERCISE_TIPS = {
  'back-squat': 'Brace core firmly, keep chest proud, drive through mid-foot.',
  'bench-press': 'Retract shoulder blades, control bar down to lower chest.',
  'seated-cable-row': 'Pull shoulders back first, row elbows toward your hips.',
  'lat-pulldown': 'Grip outside shoulders, pull elbows down to collarbone.',
  'dumbbell-shoulder-press': 'Angle elbows slightly forward, press overhead without arching.',
  'romanian-deadlift-barbell': 'Hinge hips back with soft knees, feel deep hamstring tension.',
  'suitcase-carry': 'Stand tall with level shoulders, walk slowly resisting sideways tilt.',
  'bulgarian-split-squat': 'Drop back knee straight down, keep front foot grounded.',
  'dumbbell-swing-or-jump-squats': 'Snap hips explosively; absorb landing softly through hips.',
  'conventional-deadlift': 'Bar over mid-foot, brace lats and core, push floor away.',
  'pushups-or-bench-press': 'Keep full rigid plank, lower under control, lock out.',
  'cable-face-pulls': 'Pull toward nose, rotate hands back, squeeze rear delts.',
  'hanging-knee-raises': 'Roll pelvis upward toward ribcage; pause briefly at top.',
  'dumbbell-calf-raises': 'Full stretch at bottom, drive through big toes, pause at top.',
  'flat-dumbbell-bench-press': 'Dumbbells at 45 degrees, descend to deep chest stretch.',
  'one-arm-cable-row': 'Reach forward for lat stretch, row elbow backward to hip.',
  'goblet-squat': 'Keep dumbbell against chest, sink hips deep between feet.',
  'romanian-deadlift-dumbbells': 'Track weights down shins, push hips back into hamstrings.',
  'dumbbell-lateral-raises': 'Lead with elbows in scapular plane, avoid shrugging traps.',
  'superset-curls-triceps': 'Full supination on curls, then overhead extension with elbows tucked.',
  'conditioning-finisher-c': 'Maintain steady output; breathe calmly during recovery intervals.',
  'conditioning-finisher-fb': 'Work at high sustained effort; skip after heavy sparring.',
  'mobility-90-90': 'Sit tall, oscillate knees smoothly from side to side.',
  'mobility-couch-stretch': 'Squeeze glute of back leg to open front hip flexor.',
  'mobility-hamstring-stretch': 'Hinge forward with neutral spine, breathe into hamstring.',
  'mobility-frog-stretch': 'Knees wide on mat, sit back gently into adductors.',
  'mobility-wall-ankle': 'Drive knee forward past toes keeping heel pinned down.',
  'mobility-thoracic-rotations': 'Knees pinned at 90 degrees, sweep top arm wide.',
  'mobility-shoulder-dislocates': 'Keep elbows extended, rotate smoothly overhead and back.',
  'mobility-deep-squat-hold': 'Sit deep, push knees out with elbows, breathe into belly.',
  'mini-breathing': 'Inhale gently for 4s, exhale silently for 6s.',
  'mini-cat-cow': 'Move vertebra by vertebra between flexion and gentle extension.',
  'mini-90-90': 'Rotate both knees from side to side staying seated tall.',
  'mini-ankle': 'Drive knee forward over second toe keeping heel pinned.',
  'mini-hamstring-hip': 'Hold gentle tension without forcing range; breathe deeply.'
};

/**
 * Seed Library and Templates from window.PLAN_DATA
 */
function createSeedData() {
  const plan = (typeof window !== 'undefined' && window.PLAN_DATA) ? window.PLAN_DATA : null;
  const now = new Date().toISOString();

  const library = {};
  const templates = {};

  if (!plan) {
    return {
      version: CURRENT_SCHEMA_VERSION,
      library,
      templates,
      schedules: {
        '3-day': ['muay-thai-1', 'strength-a', 'muay-thai-2', 'strength-b', 'rest', 'strength-c', 'aerobic-base-mobility'],
        '2-day': ['muay-thai-1', 'rest', 'muay-thai-2', 'fb-strength-1', 'rest', 'fb-strength-2', 'aerobic-base-mobility']
      },
      logs: {},
      weeks: {},
      settings: { theme: 'auto', lastBackup: null, updatedAt: now }
    };
  }

  // 1. Build library from all exercises in plan.js
  Object.values(plan.sessions || {}).forEach(sess => {
    (sess.exercises || []).forEach(ex => {
      if (!library[ex.id]) {
        library[ex.id] = {
          id: ex.id,
          name: ex.name,
          tip: SHORT_EXERCISE_TIPS[ex.id] || (ex.tip ? ex.tip.split('.')[0] + '.' : ''),
          defaultSets: ex.targetSets || 3,
          repMin: ex.repMin || 8,
          repMax: ex.repMax || 12,
          repRange: ex.repRange || '8–12',
          restSec: ex.restSeconds || 90,
          lastWeightKg: null,
          pinnedNote: '',
          alternatives: (ex.alternatives || []).map(a => a.id),
          updatedAt: now
        };
      }
      // Also register alternatives in library
      (ex.alternatives || []).forEach(alt => {
        if (!library[alt.id]) {
          library[alt.id] = {
            id: alt.id,
            name: alt.name,
            tip: SHORT_EXERCISE_TIPS[alt.id] || '',
            defaultSets: ex.targetSets || 3,
            repMin: ex.repMin || 8,
            repMax: ex.repMax || 12,
            repRange: ex.repRange || '8–12',
            restSec: ex.restSeconds || 90,
            lastWeightKg: null,
            pinnedNote: '',
            alternatives: [ex.id],
            updatedAt: now
          };
        }
      });
    });
  });

  // 2. Build templates from plan.js sessions
  Object.values(plan.sessions || {}).forEach(sess => {
    const normType = normalizeSessionType(sess.type, sess.id);
    const isCardio = normType === 'cardio';
    const isMuayThai = normType === 'muay_thai';
    const displayTitle = sess.shortTitle || sess.title || sess.id;
    const infoParts = [sess.goal, sess.when, sess.durationNote, sess.notes].filter(Boolean);

    templates[sess.id] = {
      id: sess.id,
      type: normType,
      kind: typeToLegacyKind(normType),
      title: displayTitle,
      name: displayTitle,
      shortTitle: displayTitle,
      subtitle: sess.subtitle || '',
      durationMin: parseInt(sess.duration, 10) || (normType === 'rest' ? 0 : (isMuayThai ? 90 : 60)),
      durationDisplay: sess.durationText || sess.duration || (normType === 'rest' ? '' : '60 min'),
      durationText: sess.durationText || sess.duration || (normType === 'rest' ? '' : '60 min'),
      durationNote: sess.durationNote || '',
      infoNote: sess.infoNote || infoParts.join(' '),
      goal: sess.goal || '',
      when: sess.when || '',
      warmup: (sess.warmup || []).map(item => typeof item === 'string' ? { name: item } : { ...item }),
      main: (sess.exercises || []).map(ex => {
        if (normType !== 'strength') {
          return {
            name: ex.name,
            durationSec: ex.durationSec || null,
            reps: ex.reps || null,
            perSide: !!ex.perSide
          };
        }
        return {
          exerciseId: ex.id,
          name: ex.name,
          exercise: ex.name,
          sets: ex.targetSets || 3,
          repMin: ex.repMin || 8,
          repMax: ex.repMax || 12,
          repRange: ex.repRange || '8–12',
          targetLabel: ex.targetLabel || '',
          restSec: ex.restSeconds || 90,
          perSide: !!ex.perSide
        };
      }),
      cooldown: (sess.cooldown || []).map(item => typeof item === 'string' ? { name: item } : { ...item }),
      cardio: isCardio ? {
        variant: 'run',
        durationMin: 40,
        distanceKm: 7.5
      } : null,
      muayThai: isMuayThai ? {
        startTime: '20:00',
        durationMin: 90
      } : null,
      isBuiltIn: true,
      updatedAt: now
    };
  });

  if (!templates['rest']) {
    templates['rest'] = {
      id: 'rest',
      type: 'rest',
      kind: 'rest',
      title: 'Rest',
      name: 'Rest',
      shortTitle: 'Rest',
      subtitle: 'Recovery',
      durationMin: 0,
      durationDisplay: '',
      durationText: '',
      infoNote: 'Rest and recovery day.',
      warmup: [],
      main: [],
      cooldown: [],
      isBuiltIn: true,
      updatedAt: now
    };
  }

  const sched3 = plan.weeklyPlans?.['3-day-plan']?.schedule
    ? [...plan.weeklyPlans['3-day-plan'].schedule]
    : ['muay-thai-1', 'strength-a', 'muay-thai-2', 'strength-b', 'rest', 'strength-c', 'aerobic-base-mobility'];
  const sched2 = plan.weeklyPlans?.['2-day-fallback']?.schedule
    ? [...plan.weeklyPlans['2-day-fallback'].schedule]
    : ['muay-thai-1', 'rest', 'muay-thai-2', 'fb-strength-1', 'rest', 'fb-strength-2', 'aerobic-base-mobility'];

  const schedules = {
    '3-day': sched3,
    '2-day': sched2
  };

  const defaultProgram = {
    id: 'default-program',
    name: 'Default program',
    createdAt: now,
    sourceVersion: 1,
    defaultVariant: '3-day',
    baseline: {
      sessions: JSON.parse(JSON.stringify(templates)),
      schedules: JSON.parse(JSON.stringify(schedules))
    },
    current: {
      sessions: JSON.parse(JSON.stringify(templates)),
      schedules: JSON.parse(JSON.stringify(schedules))
    }
  };

  return {
    version: CURRENT_SCHEMA_VERSION,
    library,
    templates,
    schedules,
    defaultVariant: '3-day',
    programs: [defaultProgram],
    activeProgramId: 'default-program',
    logs: {},
    weeks: {},
    settings: {
      theme: 'auto',
      lastBackup: null,
      updatedAt: now
    }
  };
}

/**
 * Migration from v2 (or unnormalized v3) to v3:
 * - Canonical log keys: "<local YYYY-MM-DD>|<sessionId>"
 * - Single source of truth: log.status in 'planned' | 'in_progress' | 'done' | 'skipped'
 *   with startedAt and finishedAt.
 * - Existing logs without a status (or legacy completed=true) with logged sets count as 'done'.
 */
function migrateToV3(data) {
  if (!data || typeof data !== 'object') return createSeedData();
  const seed = createSeedData();
  const out = data;
  const oldLogs = out.logs || {};
  const newLogs = {};
  const VALID_STATUSES = new Set(['planned', 'in_progress', 'done', 'skipped']);

  Object.keys(oldLogs).forEach(origKey => {
    const raw = oldLogs[origKey];
    if (!raw || typeof raw !== 'object') return;

    let localDate = null;
    let sessionId = raw.sessionId || null;

    if (origKey.includes('|')) {
      const [dk, sid] = origKey.split('|');
      if (/^\d{4}-\d{2}-\d{2}$/.test(dk)) localDate = dk;
      if (sid && !sessionId) sessionId = sid;
    } else if (origKey.includes('_')) {
      const parts = origKey.split('_');
      const wk = raw.isoWeek || parts[0];
      const dIdx = raw.dayIndex !== undefined ? raw.dayIndex : parseInt(parts[1], 10);
      if (!sessionId && parts.length >= 3) sessionId = parts.slice(2).join('_');
      localDate = isoWeekDayToLocalDateKey(wk, dIdx);
    }

    if (!localDate && raw.date && /^\d{4}-\d{2}-\d{2}$/.test(raw.date)) {
      localDate = raw.date;
    }
    if (!localDate && (raw.finishedAt || raw.completedAt || raw.startedAt || raw.date)) {
      localDate = toLocalDateKey(raw.finishedAt || raw.completedAt || raw.startedAt || raw.date);
    }
    if (!localDate && raw.isoWeek !== undefined && raw.dayIndex !== undefined) {
      localDate = isoWeekDayToLocalDateKey(raw.isoWeek, raw.dayIndex);
    }
    if (!localDate) {
      localDate = toLocalDateKey(new Date());
    }
    if (!sessionId) sessionId = 'unknown';

    // Determine canonical status
    let status = VALID_STATUSES.has(raw.status) ? raw.status : null;
    if (status === 'planned' && raw.completed === true) {
      status = 'done';
    }
    if (!status) {
      if (raw.completed === true || logHasDoneSets(raw)) {
        status = 'done';
      } else {
        status = 'planned';
      }
    }

    const finishedAt = status === 'done'
      ? (raw.finishedAt || raw.completedAt || raw.updatedAt || null)
      : null;
    const startedAt = raw.startedAt || (status === 'done' ? finishedAt : null);

    const newKey = `${localDate}|${sessionId}`;
    const normalized = {
      ...raw,
      id: newKey,
      date: localDate,
      sessionId,
      status,
      startedAt,
      finishedAt
    };
    delete normalized.completed;
    delete normalized.completedAt;

    // If duplicate key exists during migration, prefer 'done' > 'in_progress' > 'skipped' > 'planned'
    const rank = { done: 4, in_progress: 3, skipped: 2, planned: 1 };
    if (!newLogs[newKey] || (rank[normalized.status] || 0) >= (rank[newLogs[newKey].status] || 0)) {
      newLogs[newKey] = normalized;
    }
  });

  out.logs = newLogs;

  // Backfill missing template display fields and normalize schema for v4
  if (!out.templates) out.templates = JSON.parse(JSON.stringify(seed.templates));
  if (!out.templates['rest'] && seed.templates['rest']) {
    out.templates['rest'] = JSON.parse(JSON.stringify(seed.templates['rest']));
  }
  Object.keys(out.templates).forEach(tid => {
    const t = out.templates[tid];
    if (!t || typeof t !== 'object') return;
    const st = seed.templates[tid];
    const normType = normalizeSessionType(t.type || t.kind || st?.type, tid);
    t.id = t.id || tid;
    t.type = normType;
    t.kind = typeToLegacyKind(normType);
    const title = t.title || t.shortTitle || t.name || st?.title || tid;
    t.title = title;
    t.shortTitle = title;
    t.name = title;
    if (!t.subtitle && st?.subtitle) t.subtitle = st.subtitle;
    if (!t.durationText && (t.durationDisplay || st?.durationText)) {
      t.durationText = t.durationDisplay || st.durationText;
    }
    t.durationDisplay = t.durationText || t.durationDisplay || '';
    if (t.infoNote === undefined) {
      const parts = [t.goal, t.when, t.durationNote, st?.infoNote].filter(Boolean);
      t.infoNote = parts[0] || '';
    }
    if (normType === 'cardio' && !t.cardio) {
      t.cardio = st?.cardio ? { ...st.cardio } : { variant: 'run', durationMin: 40, distanceKm: 7.5 };
    }
    if (normType === 'muay_thai' && !t.muayThai) {
      t.muayThai = st?.muayThai ? { ...st.muayThai } : { startTime: '20:00', durationMin: 90 };
    }
    if (!Array.isArray(t.warmup)) t.warmup = [];
    if (!Array.isArray(t.main)) t.main = [];
    if (!Array.isArray(t.cooldown)) t.cooldown = [];
    if (st) t.isBuiltIn = true;
  });

  // Backfill schedules from seed if missing
  if (!out.schedules || typeof out.schedules !== 'object') {
    out.schedules = JSON.parse(JSON.stringify(seed.schedules));
  } else {
    if (!Array.isArray(out.schedules['3-day']) || out.schedules['3-day'].length !== 7) {
      out.schedules['3-day'] = [...seed.schedules['3-day']];
    }
    if (!Array.isArray(out.schedules['2-day']) || out.schedules['2-day'].length !== 7) {
      out.schedules['2-day'] = [...seed.schedules['2-day']];
    }
  }

  // Migrate or normalize programs and activeProgramId (v5)
  const nowIso = new Date().toISOString();
  if (!Array.isArray(out.programs) || out.programs.length === 0) {
    out.programs = [
      {
        id: 'default-program',
        name: 'Default program',
        createdAt: nowIso,
        sourceVersion: 1,
        defaultVariant: '3-day',
        baseline: {
          sessions: JSON.parse(JSON.stringify(seed.templates)),
          schedules: JSON.parse(JSON.stringify(seed.schedules))
        },
        current: {
          sessions: JSON.parse(JSON.stringify(out.templates)),
          schedules: JSON.parse(JSON.stringify(out.schedules))
        }
      }
    ];
    out.activeProgramId = 'default-program';
  }

  let activeProg = out.programs.find(p => p && p.id === out.activeProgramId);
  if (!activeProg) {
    activeProg = out.programs[0];
    out.activeProgramId = activeProg.id;
  }

  if (!activeProg.baseline) {
    activeProg.baseline = {
      sessions: JSON.parse(JSON.stringify(seed.templates)),
      schedules: JSON.parse(JSON.stringify(seed.schedules))
    };
  }
  if (!activeProg.current) {
    activeProg.current = {
      sessions: JSON.parse(JSON.stringify(out.templates)),
      schedules: JSON.parse(JSON.stringify(out.schedules))
    };
  }
  if (!activeProg.current.sessions['rest'] && seed.templates['rest']) {
    activeProg.current.sessions['rest'] = JSON.parse(JSON.stringify(seed.templates['rest']));
  }

  // Sync top-level templates, schedules, and defaultVariant with active program's current state
  out.templates = JSON.parse(JSON.stringify(activeProg.current.sessions));
  out.schedules = JSON.parse(JSON.stringify(activeProg.current.schedules));
  out.defaultVariant = activeProg.defaultVariant || '3-day';

  if (!out.library) out.library = seed.library;
  if (!out.weeks) out.weeks = {};
  if (!out.settings) out.settings = seed.settings;
  out.version = CURRENT_SCHEMA_VERSION;
  return out;
}

/**
 * Validate a training-planner-program (version 1) JSON string or object.
 * Collects up to 10 path-specific errors and returns { valid, errors, warnings, parsed, summary }.
 */
function validateProgramObject(rawInput) {
  const errors = [];
  const warnings = [];
  const addErr = (path, msg) => {
    if (errors.length < 10) errors.push(`${path}: ${msg}`);
  };

  let obj = rawInput;
  if (typeof rawInput === 'string') {
    try {
      obj = JSON.parse(rawInput);
    } catch (e) {
      return { valid: false, errors: [`root: Invalid JSON (${e.message})`], warnings: [], parsed: null, summary: null };
    }
  }

  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { valid: false, errors: ['root: must be a JSON object'], warnings: [], parsed: null, summary: null };
  }

  const ALLOWED_TOP_KEYS = new Set(['format', 'version', 'name', 'defaultVariant', 'sessions', 'schedules']);
  Object.keys(obj).forEach(k => {
    if (!ALLOWED_TOP_KEYS.has(k)) warnings.push(`root.${k}: unknown field ignored`);
  });

  if (obj.format !== 'training-planner-program') {
    addErr('format', 'must equal "training-planner-program"');
  }
  if (obj.version !== 1) {
    addErr('version', 'must be 1');
  }
  if (typeof obj.name !== 'string' || obj.name.trim().length === 0) {
    addErr('name', 'must be a non-empty string');
  } else if (obj.name.trim().length > 60) {
    addErr('name', 'must be at most 60 characters');
  }

  if (obj.defaultVariant !== undefined && obj.defaultVariant !== '3-day' && obj.defaultVariant !== '2-day') {
    addErr('defaultVariant', 'must be "3-day" or "2-day"');
  }

  const VALID_TYPES = new Set(['strength', 'cardio', 'mobility', 'muay_thai', 'other']);
  const definedSessionIds = new Set();
  let totalExercisesCount = 0;

  if (!Array.isArray(obj.sessions) || obj.sessions.length === 0) {
    addErr('sessions', 'must be a non-empty array of sessions');
  } else if (obj.sessions.length > 30) {
    addErr('sessions', 'must contain at most 30 sessions');
  } else {
    const validateDrillList = (arr, pathPrefix) => {
      if (arr === undefined) return;
      if (!Array.isArray(arr)) {
        addErr(pathPrefix, 'must be an array');
        return;
      }
      arr.forEach((item, idx) => {
        const ip = `${pathPrefix}[${idx}]`;
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          addErr(ip, 'must be an object');
          return;
        }
        if (typeof item.name !== 'string' || item.name.trim().length === 0) {
          addErr(`${ip}.name`, 'must be a non-empty string');
        }
        if (item.reps !== undefined && (!Number.isInteger(item.reps) || item.reps < 1)) {
          addErr(`${ip}.reps`, 'must be a positive integer');
        }
        if (item.durationSec !== undefined && (!Number.isInteger(item.durationSec) || item.durationSec < 1)) {
          addErr(`${ip}.durationSec`, 'must be a positive integer');
        }
        if (item.perSide !== undefined && typeof item.perSide !== 'boolean') {
          addErr(`${ip}.perSide`, 'must be a boolean');
        }
      });
    };

    obj.sessions.forEach((sess, sIdx) => {
      const sp = `sessions[${sIdx}]`;
      if (!sess || typeof sess !== 'object' || Array.isArray(sess)) {
        addErr(sp, 'must be an object');
        return;
      }
      if (typeof sess.id !== 'string' || !/^[a-z0-9-]+$/.test(sess.id)) {
        addErr(`${sp}.id`, 'must contain only lowercase letters, digits, and hyphens');
      } else if (sess.id === 'rest') {
        addErr(`${sp}.id`, '"rest" is reserved and must not be defined as a session');
      } else if (definedSessionIds.has(sess.id)) {
        addErr(`${sp}.id`, `duplicate session id "${sess.id}"`);
      } else {
        definedSessionIds.add(sess.id);
      }

      if (typeof sess.type !== 'string' || !VALID_TYPES.has(sess.type)) {
        addErr(`${sp}.type`, 'must be one of: strength, cardio, mobility, muay_thai, other');
      }
      if (typeof sess.title !== 'string' || sess.title.trim().length === 0) {
        addErr(`${sp}.title`, 'must be a non-empty string');
      }

      validateDrillList(sess.warmup, `${sp}.warmup`);
      validateDrillList(sess.cooldown, `${sp}.cooldown`);

      if (sess.type === 'strength') {
        if (sess.main !== undefined) {
          if (!Array.isArray(sess.main)) {
            addErr(`${sp}.main`, 'must be an array');
          } else {
            sess.main.forEach((m, mIdx) => {
              const mp = `${sp}.main[${mIdx}]`;
              if (!m || typeof m !== 'object' || Array.isArray(m)) {
                addErr(mp, 'must be an object');
                return;
              }
              if (typeof m.exercise !== 'string' || m.exercise.trim().length === 0) {
                addErr(`${mp}.exercise`, 'must be a non-empty string');
              } else {
                totalExercisesCount++;
              }
              if (!Number.isInteger(m.sets) || m.sets < 1 || m.sets > 10) {
                addErr(`${mp}.sets`, 'must be an integer between 1 and 10');
              }
              const hasTargetLabel = typeof m.targetLabel === 'string' && m.targetLabel.trim().length > 0;
              const hasRepMin = m.repMin !== undefined;
              const hasRepMax = m.repMax !== undefined;
              if (!hasTargetLabel && (!hasRepMin || !hasRepMax)) {
                addErr(mp, 'must provide either repMin + repMax or targetLabel');
              }
              if (hasRepMin || hasRepMax) {
                if (!Number.isInteger(m.repMin) || m.repMin < 1 || m.repMin > 100) {
                  addErr(`${mp}.repMin`, 'must be an integer between 1 and 100');
                }
                if (!Number.isInteger(m.repMax) || m.repMax < 1 || m.repMax > 100) {
                  addErr(`${mp}.repMax`, 'must be an integer between 1 and 100');
                }
                if (Number.isInteger(m.repMin) && Number.isInteger(m.repMax) && m.repMin > m.repMax) {
                  addErr(`${mp}.repMin`, 'repMin must be less than or equal to repMax');
                }
              }
              if (m.restSec !== undefined && (!Number.isInteger(m.restSec) || m.restSec < 0 || m.restSec > 600)) {
                addErr(`${mp}.restSec`, 'must be an integer between 0 and 600');
              }
              if (m.perSide !== undefined && typeof m.perSide !== 'boolean') {
                addErr(`${mp}.perSide`, 'must be a boolean');
              }
              if (m.tip !== undefined && typeof m.tip !== 'string') {
                addErr(`${mp}.tip`, 'must be a string');
              }
              if (m.alternatives !== undefined) {
                if (!Array.isArray(m.alternatives) || !m.alternatives.every(a => typeof a === 'string' && a.trim().length > 0)) {
                  addErr(`${mp}.alternatives`, 'must be an array of non-empty strings');
                }
              }
            });
          }
        }
      } else {
        validateDrillList(sess.main, `${sp}.main`);
      }
    });
  }

  if (!obj.schedules || typeof obj.schedules !== 'object' || Array.isArray(obj.schedules)) {
    addErr('schedules', 'must be an object containing "3-day" and "2-day"');
  } else {
    ['3-day', '2-day'].forEach(variant => {
      const arr = obj.schedules[variant];
      const vp = `schedules["${variant}"]`;
      if (!Array.isArray(arr) || arr.length !== 7) {
        addErr(vp, 'must be an array of exactly 7 session ids (Mon–Sun)');
      } else {
        arr.forEach((sid, dIdx) => {
          if (typeof sid !== 'string' || (sid !== 'rest' && !definedSessionIds.has(sid))) {
            addErr(`${vp}[${dIdx}]`, `must be "rest" or a defined session id (got "${sid}")`);
          }
        });
      }
    });
  }

  const valid = errors.length === 0;
  let summary = null;
  if (valid) {
    const titleById = { rest: 'Rest' };
    obj.sessions.forEach(s => { titleById[s.id] = s.title; });
    summary = {
      name: obj.name.trim(),
      defaultVariant: obj.defaultVariant || '3-day',
      sessionsCount: obj.sessions.length,
      exercisesCount: totalExercisesCount,
      schedule3Day: obj.schedules['3-day'].map(id => titleById[id] || id),
      schedule2Day: obj.schedules['2-day'].map(id => titleById[id] || id)
    };
  }

  return { valid, errors, warnings, parsed: valid ? obj : null, summary };
}

/**
 * Migration from v1 to v2 schema
 */
function migrateV1toV2(v1Data) {
  const v2 = createSeedData();
  const now = new Date().toISOString();

  if (!v1Data || typeof v1Data !== 'object') return v2;

  // Settings migration
  if (v1Data.theme) v2.settings.theme = v1Data.theme;
  if (v1Data.lastBackup) v2.settings.lastBackup = v1Data.lastBackup;

  // Weeks migration
  if (v1Data.weeks) {
    Object.keys(v1Data.weeks).forEach(isoWeek => {
      const w = v1Data.weeks[isoWeek];
      const planVariant = w.planType === '2-day-fallback' ? '2-day' : '3-day';
      const moves = {};
      if (w.scheduleOverrides) {
        Object.keys(w.scheduleOverrides).forEach(dayIdx => {
          const sessId = w.scheduleOverrides[dayIdx];
          moves[sessId] = Number(dayIdx);
        });
      }
      v2.weeks[isoWeek] = {
        id: isoWeek,
        planVariant,
        moves,
        updatedAt: now
      };
    });
  }

  // Apply v1 overrides into templates/library
  if (v1Data.overrides) {
    Object.keys(v1Data.overrides).forEach(sessId => {
      const template = v2.templates[sessId];
      const ov = v1Data.overrides[sessId];
      if (!template || !ov) return;

      const hidden = new Set(ov.hidden || []);
      const replaced = ov.replaced || {};
      const edited = ov.edited || {};
      const added = ov.added || [];

      // Filter hidden and apply replacements / edits
      template.main = template.main.filter(item => !hidden.has(item.exerciseId)).map(item => {
        let exId = item.exerciseId;
        let name = item.name;

        if (replaced[exId]) {
          const rep = replaced[exId];
          exId = rep.id;
          name = rep.name;
          if (!v2.library[exId]) {
            v2.library[exId] = {
              id: exId,
              name,
              tip: '',
              defaultSets: item.sets,
              repMin: item.repMin,
              repMax: item.repMax,
              repRange: item.repRange,
              restSec: item.restSec,
              lastWeightKg: null,
              pinnedNote: '',
              alternatives: [],
              updatedAt: now
            };
          }
        }

        const ed = edited[exId] || {};
        return {
          exerciseId: exId,
          name,
          sets: ed.targetSets !== undefined ? Number(ed.targetSets) : item.sets,
          repMin: ed.repMin !== undefined ? Number(ed.repMin) : item.repMin,
          repMax: ed.repMax !== undefined ? Number(ed.repMax) : item.repMax,
          repRange: ed.repRange || item.repRange,
          restSec: ed.restSeconds !== undefined ? Number(ed.restSeconds) : item.restSec
        };
      });

      // Add custom additions
      added.forEach(addEx => {
        if (!v2.library[addEx.id]) {
          v2.library[addEx.id] = {
            id: addEx.id,
            name: addEx.name,
            tip: addEx.tip || '',
            defaultSets: addEx.targetSets || 3,
            repMin: addEx.repMin || 8,
            repMax: addEx.repMax || 12,
            repRange: addEx.repRange || '8–12',
            restSec: addEx.restSeconds || 90,
            lastWeightKg: null,
            pinnedNote: '',
            alternatives: [],
            updatedAt: now
          };
        }
        template.main.push({
          exerciseId: addEx.id,
          name: addEx.name,
          sets: addEx.targetSets || 3,
          repMin: addEx.repMin || 8,
          repMax: addEx.repMax || 12,
          repRange: addEx.repRange || '8–12',
          restSec: addEx.restSeconds || 90
        });
      });

      // Custom order
      if (Array.isArray(ov.order) && ov.order.length > 0) {
        const orderMap = new Map();
        ov.order.forEach((id, idx) => orderMap.set(id, idx));
        template.main.sort((a, b) => {
          const ordA = orderMap.has(a.exerciseId) ? orderMap.get(a.exerciseId) : 999;
          const ordB = orderMap.has(b.exerciseId) ? orderMap.get(b.exerciseId) : 999;
          return ordA - ordB;
        });
      }
    });
  }

  // Logs migration
  if (v1Data.logs) {
    Object.keys(v1Data.logs).forEach(logKey => {
      const oldLog = v1Data.logs[logKey];
      if (!oldLog) return;

      const parts = logKey.split('_');
      const isoWeek = oldLog.isoWeek || (parts.length >= 1 ? parts[0] : '');
      const dayIndex = oldLog.dayIndex !== undefined ? Number(oldLog.dayIndex) : (parts.length >= 2 ? Number(parts[1]) : 0);
      const sessionId = oldLog.sessionId || (parts.length >= 3 ? parts[2] : 'strength-a');

      const exercises = [];
      if (oldLog.exercises) {
        Object.keys(oldLog.exercises).forEach(exId => {
          const exData = oldLog.exercises[exId];
          const sets = (exData.sets || []).map(s => ({
            kg: s.weight !== undefined && s.weight !== '' ? Number(s.weight) : null,
            reps: s.reps !== undefined && s.reps !== '' ? Number(s.reps) : null,
            done: !!s.done
          }));

          // Top / first weight for library lastWeightKg
          const firstKgSet = sets.find(s => s.kg !== null && s.kg > 0);
          if (firstKgSet && v2.library[exId]) {
            v2.library[exId].lastWeightKg = firstKgSet.kg;
          }

          exercises.push({
            exerciseId: exId,
            name: exData.swappedWith ? exData.swappedWith.name : (v2.library[exId]?.name || exId),
            weightKg: firstKgSet ? firstKgSet.kg : null,
            sets,
            note: ''
          });
        });
      }

      v2.logs[logKey] = {
        id: logKey,
        date: oldLog.completedAt || null,
        isoWeek,
        dayIndex,
        sessionId,
        status: oldLog.status || (oldLog.completed ? 'done' : 'planned'),
        startedAt: oldLog.startedAt || (oldLog.completed ? oldLog.completedAt : null),
        finishedAt: oldLog.finishedAt || (oldLog.completed ? oldLog.completedAt : null),
        completed: !!oldLog.completed,
        completedAt: oldLog.completedAt || null,
        templateSnapshot: null,
        exercises,
        sessionNote: oldLog.notes || '',
        rpe: oldLog.rpe || null,
        feeling: oldLog.feeling || null,
        sleepHours: oldLog.sleepHours || null,
        duration: oldLog.duration || null,
        distance: oldLog.distance || null,
        avgHr: oldLog.avgHr || null,
        variant: oldLog.variant || null,
        warmupDone: oldLog.warmup || [],
        cooldownDone: oldLog.cooldown || [],
        miniMobilityDone: oldLog.miniMobility || [],
        updatedAt: now
      };
    });
  }

  return v2;
}

/**
 * Quick Add Line Parser:
 * E.g.: "Bench press 3x6-10 2min" -> { name: "Bench press", sets: 3, repMin: 6, repMax: 10, restSec: 120 }
 */
function parseQuickAddString(rawText, library = {}) {
  let text = (rawText || '').trim();
  if (!text) return null;

  let restSec = null;
  let sets = null;
  let repMin = null;
  let repMax = null;

  // 1. Match rest time: "2min", "2:00", "90s", "90 sec"
  const restMinMatch = text.match(/(\d+)\s*min(?:ute)?s?/i);
  if (restMinMatch) {
    restSec = parseInt(restMinMatch[1], 10) * 60;
    text = text.replace(restMinMatch[0], '');
  } else {
    const colonMatch = text.match(/(\d+):(\d{2})/);
    if (colonMatch) {
      restSec = parseInt(colonMatch[1], 10) * 60 + parseInt(colonMatch[2], 10);
      text = text.replace(colonMatch[0], '');
    } else {
      const secMatch = text.match(/(\d+)\s*s(?:ec)?(?:onds?)?/i);
      if (secMatch) {
        restSec = parseInt(secMatch[1], 10);
        text = text.replace(secMatch[0], '');
      }
    }
  }

  // 2. Match sets × reps: "3x6-10", "3 x 8", "4*5", "3×10–12"
  const setsRepsMatch = text.match(/(\d+)\s*[xX*×]\s*(\d+)(?:\s*[-–—]\s*(\d+))?/);
  if (setsRepsMatch) {
    sets = parseInt(setsRepsMatch[1], 10);
    repMin = parseInt(setsRepsMatch[2], 10);
    repMax = setsRepsMatch[3] ? parseInt(setsRepsMatch[3], 10) : repMin;
    text = text.replace(setsRepsMatch[0], '');
  }

  // Clean exercise name
  let name = text.replace(/\s+/g, ' ').replace(/^[-•,]+|[-•,]+$/g, '').trim();
  if (!name) name = 'Custom Exercise';

  // Check if exercise exists in library
  const nameLower = name.toLowerCase();
  const existingKey = Object.keys(library).find(k => library[k].name && library[k].name.toLowerCase() === nameLower);
  const existing = existingKey ? library[existingKey] : null;

  const exerciseId = existing ? existing.id : 'custom-' + nameLower.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  const finalSets = sets || (existing ? existing.defaultSets : 3);
  const finalRepMin = repMin || (existing ? existing.repMin : 8);
  const finalRepMax = repMax || (existing ? existing.repMax : 12);
  const finalRestSec = restSec !== null ? restSec : (existing ? existing.restSec : 90);

  return {
    exerciseId,
    name: existing ? existing.name : name,
    sets: finalSets,
    repMin: finalRepMin,
    repMax: finalRepMax,
    repRange: finalRepMin === finalRepMax ? `${finalRepMin}` : `${finalRepMin}–${finalRepMax}`,
    restSec: finalRestSec
  };
}

/**
 * Storage Service with clean Async Interface
 */
const StorageService = {
  _cache: null,

  async requestPersist() {
    try {
      if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
        return await navigator.storage.persist();
      }
    } catch (e) {
      console.warn('[Storage] Persistence request failed:', e);
    }
    return false;
  },

  /**
   * Load state from localStorage. Handles v1 -> v2 migration.
   */
  async getState() {
    if (this._cache) return this._cache;

    if (typeof window === 'undefined' || !window.localStorage) {
      this._cache = createSeedData();
      return this._cache;
    }

    try {
      const v2Raw = localStorage.getItem(STORAGE_V2_KEY);
      if (v2Raw) {
        const parsed = JSON.parse(v2Raw);
        if (parsed && parsed.version >= 2) {
          const needsMigration = parsed.version < CURRENT_SCHEMA_VERSION || !parsed.schedules || !Array.isArray(parsed.programs);
          const normalized = needsMigration ? migrateToV3(parsed) : parsed;
          if (needsMigration) {
            await this.saveState(normalized);
          }
          this._cache = normalized;
          return this._cache;
        }
      }

      // Check if v1 exists for migration
      const v1Raw = localStorage.getItem(STORAGE_V1_KEY);
      if (v1Raw) {
        console.log('[Storage] Migrating from v1 schema...');
        const v1Parsed = JSON.parse(v1Raw);
        const migrated = migrateToV3(migrateV1toV2(v1Parsed));
        this._cache = migrated;
        await this.saveState(migrated);
        return this._cache;
      }

      // Fresh seed
      const seeded = createSeedData();
      this._cache = seeded;
      await this.saveState(seeded);
      return this._cache;
    } catch (err) {
      console.error('[Storage] Error loading data, returning seed:', err);
      this._cache = createSeedData();
      return this._cache;
    }
  },

  /**
   * Synchronous load for immediate startup render
   */
  getStateSync() {
    if (this._cache) return this._cache;

    try {
      const v2Raw = localStorage.getItem(STORAGE_V2_KEY);
      if (v2Raw) {
        const parsed = JSON.parse(v2Raw);
        if (parsed && parsed.version >= 2) {
          const needsMigration = parsed.version < CURRENT_SCHEMA_VERSION || !parsed.schedules || !Array.isArray(parsed.programs);
          const normalized = needsMigration ? migrateToV3(parsed) : parsed;
          if (needsMigration) {
            localStorage.setItem(STORAGE_V2_KEY, JSON.stringify(normalized));
          }
          this._cache = normalized;
          return this._cache;
        }
      }
      const v1Raw = localStorage.getItem(STORAGE_V1_KEY);
      if (v1Raw) {
        const v1Parsed = JSON.parse(v1Raw);
        const migrated = migrateToV3(migrateV1toV2(v1Parsed));
        this._cache = migrated;
        localStorage.setItem(STORAGE_V2_KEY, JSON.stringify(migrated));
        return this._cache;
      }
    } catch (e) {
      console.warn('[Storage] Sync load error:', e);
    }

    this._cache = createSeedData();
    return this._cache;
  },

  /**
   * Save complete state (syncs active program's current state with top-level templates/schedules)
   */
  async saveState(state) {
    if (state && Array.isArray(state.programs) && state.activeProgramId) {
      const activeProg = state.programs.find(p => p && p.id === state.activeProgramId);
      if (activeProg) {
        if (!activeProg.current) activeProg.current = {};
        if (state.templates) {
          activeProg.current.sessions = JSON.parse(JSON.stringify(state.templates));
        }
        if (state.schedules) {
          activeProg.current.schedules = JSON.parse(JSON.stringify(state.schedules));
        }
        if (state.defaultVariant === '2-day' || state.defaultVariant === '3-day') {
          activeProg.defaultVariant = state.defaultVariant;
        }
      }
    }
    this._cache = state;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem(STORAGE_V2_KEY, JSON.stringify(state));
      }
      return true;
    } catch (err) {
      console.error('[Storage] Save error:', err);
      return false;
    }
  },

  /**
   * Return the active program record
   */
  getActiveProgram(stateObj = null) {
    const st = stateObj || this._cache || this.getStateSync();
    if (!st || !Array.isArray(st.programs) || st.programs.length === 0) return null;
    return st.programs.find(p => p && p.id === st.activeProgramId) || st.programs[0];
  },

  /**
   * Upsert a record into a collection
   */
  async upsert(collection, record) {
    const state = await this.getState();
    if (!state[collection]) state[collection] = {};
    record.updatedAt = new Date().toISOString();
    state[collection][record.id] = record;
    await this.saveState(state);
    return record;
  },

  /**
   * Soft-delete a record from a collection
   */
  async remove(collection, id) {
    const state = await this.getState();
    if (state[collection] && state[collection][id]) {
      state[collection][id].deletedAt = new Date().toISOString();
      await this.saveState(state);
      return true;
    }
    return false;
  },

  /**
   * Check if a session ID exists in the active program's baseline (imported/built-in version)
   */
  isBuiltInSession(sessionId) {
    const activeProg = this.getActiveProgram();
    if (activeProg && activeProg.baseline && activeProg.baseline.sessions) {
      return !!activeProg.baseline.sessions[sessionId];
    }
    const seed = createSeedData();
    return !!(seed.templates && seed.templates[sessionId]);
  },

  /**
   * Reset a single session template to the active program's baseline version
   */
  async resetTemplate(sessionId) {
    const state = await this.getState();
    const activeProg = this.getActiveProgram(state);
    const baselineSessions = activeProg?.baseline?.sessions || createSeedData().templates;
    if (baselineSessions && baselineSessions[sessionId]) {
      state.templates[sessionId] = JSON.parse(JSON.stringify(baselineSessions[sessionId]));
      await this.saveState(state);
      return state.templates[sessionId];
    }
    return null;
  },

  /**
   * Reset a week schedule ('3-day' or '2-day') to the active program's baseline version
   */
  async resetWeekSchedule(variant) {
    const state = await this.getState();
    const activeProg = this.getActiveProgram(state);
    const baselineSchedules = activeProg?.baseline?.schedules || createSeedData().schedules;
    if (!state.schedules) state.schedules = JSON.parse(JSON.stringify(baselineSchedules));
    if (baselineSchedules && baselineSchedules[variant]) {
      state.schedules[variant] = [...baselineSchedules[variant]];
      await this.saveState(state);
      return state.schedules[variant];
    }
    return null;
  },

  /**
   * Reset all templates and schedules of the active program to its baseline version
   */
  async resetAllTemplates() {
    const state = await this.getState();
    const activeProg = this.getActiveProgram(state);
    if (activeProg && activeProg.baseline) {
      state.templates = JSON.parse(JSON.stringify(activeProg.baseline.sessions));
      state.schedules = JSON.parse(JSON.stringify(activeProg.baseline.schedules));
      await this.saveState(state);
      return state.templates;
    }
    const seed = createSeedData();
    state.templates = JSON.parse(JSON.stringify(seed.templates));
    state.schedules = JSON.parse(JSON.stringify(seed.schedules));
    await this.saveState(state);
    return state.templates;
  },

  /**
   * Validate a training-planner-program (version 1) JSON string or object
   */
  validateProgramJson(rawInput) {
    return validateProgramObject(rawInput);
  },

  /**
   * Match an exercise name (normalized) to an existing global library entry, or create a new one
   */
  resolveOrCreateLibraryExercise(state, exerciseName, defaults = {}) {
    if (!state.library) state.library = {};
    const normTarget = normalizeExerciseName(exerciseName);
    const existing = Object.values(state.library).find(
      entry => entry && entry.name && normalizeExerciseName(entry.name) === normTarget
    );
    const now = new Date().toISOString();

    if (existing) {
      if (defaults.tip && !existing.tip) existing.tip = defaults.tip;
      return existing.id;
    }

    let baseId = slugifyId(exerciseName, 'ex');
    let id = baseId;
    let counter = 2;
    while (state.library[id]) {
      id = `${baseId}-${counter++}`;
    }

    state.library[id] = {
      id,
      name: String(exerciseName).trim(),
      tip: defaults.tip || '',
      defaultSets: defaults.sets || 3,
      repMin: defaults.repMin || 8,
      repMax: defaults.repMax || 12,
      repRange: defaults.repRange || '8–12',
      restSec: defaults.restSec !== undefined ? defaults.restSec : 90,
      lastWeightKg: null,
      pinnedNote: '',
      alternatives: [],
      updatedAt: now
    };
    return id;
  },

  /**
   * Import a validated program into state.programs (never overwrites existing programs)
   */
  async importProgram(rawInput, opts = { activate: true }) {
    const check = validateProgramObject(rawInput);
    if (!check.valid || !check.parsed) {
      throw new Error(check.errors.join('\n'));
    }

    const progObj = check.parsed;
    const state = await this.getState();
    const now = new Date().toISOString();
    if (!Array.isArray(state.programs)) state.programs = [];

    // Ensure unique program name (append " (2)", " (3)", etc. if already taken)
    const baseName = progObj.name.trim();
    let finalName = baseName;
    const existingNames = new Set(state.programs.map(p => p.name));
    if (existingNames.has(finalName)) {
      let n = 2;
      while (existingNames.has(`${baseName} (${n})`)) n++;
      finalName = `${baseName} (${n})`;
    }

    const sessionsMap = {};
    // Always include built-in 'rest' session entry
    sessionsMap['rest'] = {
      id: 'rest',
      type: 'rest',
      kind: 'rest',
      title: 'Rest',
      name: 'Rest',
      shortTitle: 'Rest',
      subtitle: 'Recovery',
      durationMin: 0,
      durationDisplay: '',
      durationText: '',
      infoNote: 'Rest and recovery day.',
      warmup: [],
      main: [],
      cooldown: [],
      isBuiltIn: true,
      updatedAt: now
    };

    progObj.sessions.forEach(sess => {
      const type = normalizeSessionType(sess.type, sess.id);
      const kind = typeToLegacyKind(type);
      const title = sess.title.trim();

      const warmup = (sess.warmup || []).map(w => ({
        name: w.name.trim(),
        ...(w.reps !== undefined ? { reps: w.reps } : {}),
        ...(w.durationSec !== undefined ? { durationSec: w.durationSec } : {}),
        ...(w.perSide !== undefined ? { perSide: !!w.perSide } : {})
      }));

      const cooldown = (sess.cooldown || []).map(c => ({
        name: c.name.trim(),
        ...(c.reps !== undefined ? { reps: c.reps } : {}),
        ...(c.durationSec !== undefined ? { durationSec: c.durationSec } : {}),
        ...(c.perSide !== undefined ? { perSide: !!c.perSide } : {})
      }));

      let main = [];
      if (type === 'strength') {
        main = (sess.main || []).map(m => {
          const exName = m.exercise.trim();
          const repMin = m.repMin !== undefined ? m.repMin : 8;
          const repMax = m.repMax !== undefined ? m.repMax : repMin;
          const repRange = (repMin === repMax) ? `${repMin}` : `${repMin}–${repMax}`;
          const restSec = m.restSec !== undefined ? m.restSec : 90;

          const exId = this.resolveOrCreateLibraryExercise(state, exName, {
            tip: m.tip || '',
            sets: m.sets,
            repMin,
            repMax,
            repRange,
            restSec
          });

          // Resolve alternatives in library as well
          const altIds = [];
          const altNames = [];
          (m.alternatives || []).forEach(altName => {
            const trimmedAlt = String(altName).trim();
            if (!trimmedAlt) return;
            altNames.push(trimmedAlt);
            const altId = this.resolveOrCreateLibraryExercise(state, trimmedAlt, {
              sets: m.sets,
              repMin,
              repMax,
              repRange,
              restSec
            });
            altIds.push(altId);
          });

          if (state.library[exId]) {
            if (m.tip) state.library[exId].tip = m.tip;
            if (altIds.length > 0) state.library[exId].alternatives = altIds;
          }

          return {
            exerciseId: exId,
            name: exName,
            exercise: exName,
            sets: m.sets,
            repMin: m.repMin !== undefined ? m.repMin : null,
            repMax: m.repMax !== undefined ? m.repMax : null,
            repRange,
            targetLabel: m.targetLabel ? m.targetLabel.trim() : '',
            restSec,
            perSide: !!m.perSide,
            tip: m.tip || '',
            alternatives: altNames
          };
        });
      } else {
        main = (sess.main || []).map(m => ({
          name: m.name.trim(),
          ...(m.reps !== undefined ? { reps: m.reps } : {}),
          ...(m.durationSec !== undefined ? { durationSec: m.durationSec } : {}),
          ...(m.perSide !== undefined ? { perSide: !!m.perSide } : {})
        }));
      }

      sessionsMap[sess.id] = {
        id: sess.id,
        type,
        kind,
        title,
        name: title,
        shortTitle: title,
        subtitle: sess.subtitle ? sess.subtitle.trim() : '',
        durationText: sess.durationText ? sess.durationText.trim() : '',
        durationDisplay: sess.durationText ? sess.durationText.trim() : '',
        durationMin: sess.muayThai?.durationMin || sess.cardio?.durationMin || parseInt(sess.durationText, 10) || 60,
        infoNote: sess.infoNote ? sess.infoNote.trim() : '',
        warmup,
        main,
        cooldown,
        cardio: type === 'cardio' ? {
          variant: sess.cardio?.variant || 'run',
          durationMin: sess.cardio?.durationMin || 35,
          distanceKm: sess.cardio?.distanceKm !== undefined ? sess.cardio.distanceKm : null
        } : null,
        muayThai: type === 'muay_thai' ? {
          startTime: sess.muayThai?.startTime || '20:00',
          durationMin: sess.muayThai?.durationMin || 90
        } : null,
        isBuiltIn: true,
        updatedAt: now
      };
    });

    const schedules = {
      '3-day': [...progObj.schedules['3-day']],
      '2-day': [...progObj.schedules['2-day']]
    };

    const progId = `${slugifyId(finalName, 'program')}-${Math.random().toString(36).substring(2, 6)}`;
    const newProgram = {
      id: progId,
      name: finalName,
      createdAt: now,
      importedAt: now,
      sourceVersion: progObj.version || 1,
      defaultVariant: progObj.defaultVariant || '3-day',
      baseline: {
        sessions: JSON.parse(JSON.stringify(sessionsMap)),
        schedules: JSON.parse(JSON.stringify(schedules))
      },
      current: {
        sessions: JSON.parse(JSON.stringify(sessionsMap)),
        schedules: JSON.parse(JSON.stringify(schedules))
      }
    };

    state.programs.push(newProgram);

    if (opts && opts.activate) {
      state.activeProgramId = newProgram.id;
      state.templates = JSON.parse(JSON.stringify(newProgram.current.sessions));
      state.schedules = JSON.parse(JSON.stringify(newProgram.current.schedules));
      state.defaultVariant = newProgram.defaultVariant || '3-day';
    }

    await this.saveState(state);
    return newProgram;
  },

  /**
   * Create a new blank program or duplicate the active program inside state.programs
   */
  async createProgram(opts = {}) {
    const state = await this.getState();
    const now = new Date().toISOString();
    if (!Array.isArray(state.programs)) state.programs = [];

    const rawName = String(opts.name || 'Custom Program').trim().slice(0, 60) || 'Custom Program';
    let finalName = rawName;
    const existingNames = new Set(state.programs.map(p => p && p.name));
    if (existingNames.has(finalName)) {
      let n = 2;
      while (existingNames.has(`${rawName} (${n})`)) n++;
      finalName = `${rawName} (${n})`;
    }

    const defaultVariant = (opts.defaultVariant === '2-day' || opts.defaultVariant === '3-day')
      ? opts.defaultVariant
      : (state.defaultVariant || '3-day');
    const copyCurrent = !!opts.copyCurrent;
    const activeProg = this.getActiveProgram(state);

    let sessionsMap;
    let schedules;

    if (copyCurrent) {
      const srcSessions = state.templates || activeProg?.current?.sessions || createSeedData().templates;
      const srcSchedules = state.schedules || activeProg?.current?.schedules || createSeedData().schedules;
      sessionsMap = JSON.parse(JSON.stringify(srcSessions));
      schedules = JSON.parse(JSON.stringify(srcSchedules));
    } else {
      sessionsMap = {
        rest: {
          id: 'rest',
          type: 'rest',
          kind: 'rest',
          title: 'Rest',
          name: 'Rest',
          shortTitle: 'Rest',
          subtitle: 'Recovery',
          durationMin: 0,
          durationDisplay: '',
          durationText: '',
          infoNote: 'Rest and recovery day.',
          warmup: [],
          main: [],
          cooldown: [],
          isBuiltIn: true,
          updatedAt: now
        }
      };
      schedules = {
        '3-day': ['rest', 'rest', 'rest', 'rest', 'rest', 'rest', 'rest'],
        '2-day': ['rest', 'rest', 'rest', 'rest', 'rest', 'rest', 'rest']
      };
    }

    const progId = `${slugifyId(finalName, 'program')}-${Math.random().toString(36).substring(2, 6)}`;
    const newProgram = {
      id: progId,
      name: finalName,
      createdAt: now,
      importedAt: now,
      sourceVersion: 1,
      defaultVariant,
      baseline: {
        sessions: JSON.parse(JSON.stringify(sessionsMap)),
        schedules: JSON.parse(JSON.stringify(schedules))
      },
      current: {
        sessions: JSON.parse(JSON.stringify(sessionsMap)),
        schedules: JSON.parse(JSON.stringify(schedules))
      }
    };

    state.programs.push(newProgram);

    if (opts.activate !== false) {
      state.activeProgramId = newProgram.id;
      state.templates = JSON.parse(JSON.stringify(newProgram.current.sessions));
      state.schedules = JSON.parse(JSON.stringify(newProgram.current.schedules));
      state.defaultVariant = newProgram.defaultVariant;
    }

    await this.saveState(state);
    return newProgram;
  },

  /**
   * Switch active program by ID
   */
  async switchProgram(programId) {
    const state = await this.getState();
    const target = (state.programs || []).find(p => p && p.id === programId);
    if (!target) return null;

    state.activeProgramId = target.id;
    state.templates = JSON.parse(JSON.stringify(target.current.sessions));
    state.schedules = JSON.parse(JSON.stringify(target.current.schedules));
    state.defaultVariant = target.defaultVariant || '3-day';

    await this.saveState(state);
    return target;
  },

  /**
   * Reset a program's current state back to its immutable baseline (imported version)
   */
  async resetProgramToBaseline(programId) {
    const state = await this.getState();
    const target = (state.programs || []).find(p => p && p.id === programId);
    if (!target || !target.baseline) return null;

    target.current = JSON.parse(JSON.stringify(target.baseline));
    if (state.activeProgramId === target.id) {
      state.templates = JSON.parse(JSON.stringify(target.current.sessions));
      state.schedules = JSON.parse(JSON.stringify(target.current.schedules));
    }
    await this.saveState(state);
    return target;
  },

  /**
   * Rename a saved program
   */
  async renameProgram(programId, newName) {
    const trimmed = String(newName || '').trim().slice(0, 60);
    if (!trimmed) return null;
    const state = await this.getState();
    const target = (state.programs || []).find(p => p && p.id === programId);
    if (!target) return null;
    target.name = trimmed;
    await this.saveState(state);
    return target;
  },

  /**
   * Delete a saved program (cannot delete the active program)
   */
  async deleteProgram(programId) {
    const state = await this.getState();
    if (state.activeProgramId === programId) {
      throw new Error('The active program cannot be deleted.');
    }
    const idx = (state.programs || []).findIndex(p => p && p.id === programId);
    if (idx === -1) return false;
    state.programs.splice(idx, 1);
    await this.saveState(state);
    return true;
  },

  /**
   * Serialize the active program's current state in strict training-planner-program v1 format
   */
  exportActiveProgramObject(stateObj = null) {
    const state = stateObj || this._cache || this.getStateSync();
    const activeProg = this.getActiveProgram(state);
    const sessionsDict = state.templates || activeProg?.current?.sessions || {};
    const schedules = state.schedules || activeProg?.current?.schedules || {
      '3-day': ['rest', 'rest', 'rest', 'rest', 'rest', 'rest', 'rest'],
      '2-day': ['rest', 'rest', 'rest', 'rest', 'rest', 'rest', 'rest']
    };

    const serializeDrill = (item) => {
      const out = { name: String(item.name || item.exercise || 'Drill').trim() };
      if (Number.isInteger(Number(item.reps)) && Number(item.reps) >= 1) out.reps = Number(item.reps);
      if (Number.isInteger(Number(item.durationSec)) && Number(item.durationSec) >= 1) out.durationSec = Number(item.durationSec);
      if (item.perSide) out.perSide = true;
      return out;
    };

    const sessionsArr = Object.values(sessionsDict)
      .filter(s => s && s.id && s.id !== 'rest' && normalizeSessionType(s.type || s.kind, s.id) !== 'rest')
      .map(s => {
        const type = normalizeSessionType(s.type || s.kind, s.id);
        const sessOut = {
          id: String(s.id).toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
          type,
          title: String(s.title || s.shortTitle || s.name || s.id).trim()
        };
        if (s.subtitle) sessOut.subtitle = String(s.subtitle).trim();
        if (s.durationText || s.durationDisplay) sessOut.durationText = String(s.durationText || s.durationDisplay).trim();
        if (s.infoNote) sessOut.infoNote = String(s.infoNote).trim();

        if (Array.isArray(s.warmup) && s.warmup.length > 0) {
          sessOut.warmup = s.warmup.map(serializeDrill);
        }

        if (type === 'strength') {
          sessOut.main = (s.main || []).map(m => {
            const lib = state.library?.[m.exerciseId] || {};
            const exName = String(m.name || m.exercise || lib.name || m.exerciseId || 'Exercise').trim();
            const sets = Math.min(10, Math.max(1, parseInt(m.sets, 10) || 3));
            const restSec = Math.min(600, Math.max(0, m.restSec !== undefined && m.restSec !== null ? parseInt(m.restSec, 10) : 90));
            const mOut = {
              exercise: exName,
              sets
            };
            const hasValidRepMinMax = Number.isInteger(Number(m.repMin)) && Number.isInteger(Number(m.repMax)) && Number(m.repMin) >= 1 && Number(m.repMax) >= Number(m.repMin) && Number(m.repMax) <= 100;
            if (hasValidRepMinMax) {
              mOut.repMin = Number(m.repMin);
              mOut.repMax = Number(m.repMax);
            }
            if (m.targetLabel) {
              mOut.targetLabel = String(m.targetLabel).trim();
            } else if (!hasValidRepMinMax) {
              mOut.repMin = 8;
              mOut.repMax = 12;
            }
            mOut.restSec = restSec;
            if (m.perSide) mOut.perSide = true;
            const tip = m.tip || lib.tip || '';
            if (tip) mOut.tip = String(tip).trim();
            const rawAlts = Array.isArray(m.alternatives) && m.alternatives.length > 0
              ? m.alternatives
              : (lib.alternatives || []);
            const altNames = rawAlts
              .map(a => state.library?.[a]?.name || String(a).trim())
              .filter(Boolean);
            if (altNames.length > 0) mOut.alternatives = altNames;
            return mOut;
          });
        } else if (Array.isArray(s.main) && s.main.length > 0) {
          sessOut.main = s.main.map(serializeDrill);
        }

        if (Array.isArray(s.cooldown) && s.cooldown.length > 0) {
          sessOut.cooldown = s.cooldown.map(serializeDrill);
        }

        if (type === 'cardio') {
          sessOut.cardio = {
            variant: s.cardio?.variant || 'run',
            durationMin: Number(s.cardio?.durationMin) || 35,
            ...(s.cardio?.distanceKm !== undefined && s.cardio?.distanceKm !== null ? { distanceKm: Number(s.cardio.distanceKm) } : {})
          };
        }
        if (type === 'muay_thai') {
          sessOut.muayThai = {
            startTime: s.muayThai?.startTime || '20:00',
            durationMin: Number(s.muayThai?.durationMin) || 90
          };
        }
        return sessOut;
      });

    const validIds = new Set(sessionsArr.map(s => s.id));
    const cleanSched = (arr) => (Array.isArray(arr) && arr.length === 7 ? arr : ['rest', 'rest', 'rest', 'rest', 'rest', 'rest', 'rest'])
      .map(id => (id && validIds.has(id)) ? id : 'rest');

    return {
      format: 'training-planner-program',
      version: 1,
      name: (activeProg?.name || 'Custom Program').slice(0, 60),
      defaultVariant: activeProg?.defaultVariant || state.defaultVariant || '3-day',
      sessions: sessionsArr,
      schedules: {
        '3-day': cleanSched(schedules['3-day']),
        '2-day': cleanSched(schedules['2-day'])
      }
    };
  },

  /**
   * Format instructions text for AI models to generate a valid training-planner-program v1 JSON
   */
  getProgramFormatInstructionsText() {
    return `Generate a workout program JSON file following the strict "training-planner-program" v1 schema:

Rules:
1. Top-level fields:
   - "format": "training-planner-program" (required)
   - "version": 1 (required)
   - "name": non-empty string, max 60 chars (required)
   - "defaultVariant": "3-day" or "2-day" (optional)
   - "sessions": non-empty array of session objects (max 30). "rest" is reserved and must NOT be in sessions.
   - "schedules": { "3-day": [7 session ids Mon-Sun], "2-day": [7 session ids Mon-Sun] } where each entry is "rest" or a defined session id.
2. Each session object in "sessions":
   - "id": unique lowercase letters, digits, hyphens (e.g. "strength-a")
   - "type": "strength" | "cardio" | "mobility" | "muay_thai" | "other"
   - "title": non-empty string
   - Optional: "subtitle", "durationText" (e.g. "55–60 min"), "infoNote"
   - Optional "warmup" and "cooldown": array of { "name": string, "reps"?: int, "durationSec"?: int, "perSide"?: bool }
   - For type "strength", "main" is an array of:
     { "exercise": string, "sets": int (1-10), "repMin": int (1-100), "repMax": int (1-100, >=repMin), "targetLabel"?: string, "restSec"?: int (0-600, default 90), "perSide"?: bool, "tip"?: string, "alternatives"?: [string] }
   - For non-strength types, "main" items have the same shape as warmup items.
   - For "cardio": optional "cardio": { "variant": "run", "durationMin": 35, "distanceKm": 5 }
   - For "muay_thai": optional "muayThai": { "startTime": "20:00", "durationMin": 90 }

Short example:
{
  "format": "training-planner-program",
  "version": 1,
  "name": "Muay Thai + Strength 3-day",
  "defaultVariant": "3-day",
  "sessions": [
    {
      "id": "strength-a",
      "type": "strength",
      "title": "Strength A",
      "subtitle": "Upper body strength",
      "durationText": "60–75 min",
      "warmup": [{ "name": "World's Greatest Stretch", "reps": 10, "perSide": true }],
      "main": [
        { "exercise": "Barbell back squat", "sets": 3, "repMin": 5, "repMax": 8, "restSec": 150, "tip": "Brace core", "alternatives": ["Goblet squat"] }
      ],
      "cooldown": [{ "name": "Couch stretch", "durationSec": 45, "perSide": true }]
    },
    { "id": "easy-run", "type": "cardio", "title": "Easy run", "cardio": { "variant": "run", "durationMin": 35, "distanceKm": 5 } },
    { "id": "muay-thai-1", "type": "muay_thai", "title": "Muay Thai 1", "muayThai": { "startTime": "20:00", "durationMin": 90 } }
  ],
  "schedules": {
    "3-day": ["muay-thai-1", "strength-a", "rest", "strength-a", "rest", "easy-run", "rest"],
    "2-day": ["muay-thai-1", "rest", "rest", "strength-a", "rest", "easy-run", "rest"]
  }
}`;
  },

  /**
   * Reset all data (factory reset)
   */
  async resetAll() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.removeItem(STORAGE_V2_KEY);
      }
    } catch (e) {
      console.warn('[Storage] Reset error:', e);
    }
    this._cache = createSeedData();
    await this.saveState(this._cache);
    return this._cache;
  },

  /**
   * Export all app collections as JSON
   */
  async exportData() {
    const state = await this.getState();
    const now = new Date();
    state.settings.lastBackup = now.toISOString();
    await this.saveState(state);

    // Strip sample data from export
    const exportState = JSON.parse(JSON.stringify(state));
    if (exportState.logs) {
      Object.keys(exportState.logs).forEach(k => {
        if (exportState.logs[k].sample) {
          delete exportState.logs[k];
        }
      });
    }

    const jsonStr = JSON.stringify(exportState, null, 2);
    const dateStamp = toLocalDateKey(now);
    const filename = `training-backup-${dateStamp}.json`;
    const blob = new Blob([jsonStr], { type: 'application/json' });

    let shared = false;
    if (typeof navigator !== 'undefined' && navigator.canShare && navigator.share) {
      try {
        const file = new File([blob], filename, { type: 'application/json' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: 'Training Planner Backup',
            text: `Backup ${dateStamp}`,
            files: [file]
          });
          shared = true;
        }
      } catch (e) {
        // Fallback to download
      }
    }

    if (!shared) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    return { success: true, date: state.settings.lastBackup, filename };
  },

  /**
   * Import data from JSON string (Merge or Replace)
   */
  async importData(jsonString, mode = 'merge') {
    let imported;
    try {
      imported = JSON.parse(jsonString);
    } catch (e) {
      throw new Error('Invalid JSON file format.');
    }

    if (!imported || typeof imported !== 'object') {
      throw new Error('Invalid backup file: not a JSON object.');
    }

    // Support importing v1, v2, v3, or v4 format
    let validData;
    if (imported.version === 1) {
      validData = migrateToV3(migrateV1toV2(imported));
    } else if (imported.version >= 2) {
      validData = migrateToV3(imported);
    } else {
      throw new Error('Unsupported backup schema version.');
    }

    const current = await this.getState();
    const now = new Date().toISOString();

    if (mode === 'replace') {
      validData.settings.lastBackup = now;
      await this.saveState(validData);
      return validData;
    } else {
      // Merge programs by ID (preserve existing programs and merge/add imported ones)
      const progMap = new Map();
      (current.programs || []).forEach(p => {
        if (p && p.id) progMap.set(p.id, JSON.parse(JSON.stringify(p)));
      });
      (validData.programs || []).forEach(p => {
        if (p && p.id) progMap.set(p.id, JSON.parse(JSON.stringify(p)));
      });
      const mergedPrograms = Array.from(progMap.values());
      const preferredActiveId = validData.activeProgramId || current.activeProgramId;
      const mergedActiveProgramId = mergedPrograms.some(p => p.id === preferredActiveId)
        ? preferredActiveId
        : (mergedPrograms[0]?.id || 'default-program');
      const mergedDefaultVariant = (validData.defaultVariant === '2-day' || validData.defaultVariant === '3-day')
        ? validData.defaultVariant
        : (current.defaultVariant === '2-day' || current.defaultVariant === '3-day' ? current.defaultVariant : '3-day');

      // Merge
      const merged = {
        version: CURRENT_SCHEMA_VERSION,
        programs: mergedPrograms,
        activeProgramId: mergedActiveProgramId,
        defaultVariant: mergedDefaultVariant,
        library: { ...current.library, ...(validData.library || {}) },
        templates: { ...current.templates, ...(validData.templates || {}) },
        schedules: validData.schedules
          ? JSON.parse(JSON.stringify(validData.schedules))
          : JSON.parse(JSON.stringify(current.schedules)),
        logs: { ...current.logs, ...(validData.logs || {}) },
        weeks: { ...current.weeks, ...(validData.weeks || {}) },
        settings: {
          ...(current.settings || {}),
          ...(validData.settings || {}),
          theme: validData.settings?.theme || current.settings?.theme || 'auto',
          lastBackup: now,
          updatedAt: now
        }
      };
      await this.saveState(merged);
      return merged;
    }
  },

  /**
   * Backup reminder check: > 14 days without export and has logs
   */
  shouldShowBackupReminder(state) {
    const hasLogs = state.logs && Object.keys(state.logs).length > 0;
    if (!hasLogs) return false;
    if (!state.settings?.lastBackup) return true;

    try {
      const last = new Date(state.settings.lastBackup).getTime();
      const diffDays = (Date.now() - last) / (1000 * 60 * 60 * 24);
      return diffDays >= 14;
    } catch {
      return true;
    }
  },

  /**
   * Parser exposed on storage service
   */
  parseQuickAdd(rawText, library) {
    return parseQuickAddString(rawText, library);
  }
};

// Global export for vanilla browser scripts and modules
if (typeof window !== 'undefined') {
  window.StorageService = StorageService;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = StorageService;
}
