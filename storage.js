/**
 * storage.js - Complete Persistence Layer for Training Planner PWA (v2)
 * Local-first architecture with async interface, collection-based storage,
 * and automatic migration from v1. Ready for remote sync adapter.
 */

const STORAGE_V2_KEY = 'training_planner_v2_data';
const STORAGE_V1_KEY = 'training_planner_v1_data';
const CURRENT_SCHEMA_VERSION = 4;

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

  return {
    version: CURRENT_SCHEMA_VERSION,
    library,
    templates,
    schedules: {
      '3-day': sched3,
      '2-day': sched2
    },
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

  if (!out.library) out.library = seed.library;
  if (!out.weeks) out.weeks = {};
  if (!out.settings) out.settings = seed.settings;
  out.version = CURRENT_SCHEMA_VERSION;
  return out;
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
          const needsMigration = parsed.version < CURRENT_SCHEMA_VERSION || !parsed.schedules;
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
          const needsMigration = parsed.version < CURRENT_SCHEMA_VERSION || !parsed.schedules;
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
   * Save complete state
   */
  async saveState(state) {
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
   * Check if a session ID is a built-in default session from plan.js
   */
  isBuiltInSession(sessionId) {
    const seed = createSeedData();
    return !!(seed.templates && seed.templates[sessionId]);
  },

  /**
   * Hard reset a template to default plan.js
   */
  async resetTemplate(sessionId) {
    const state = await this.getState();
    const seed = createSeedData();
    if (seed.templates[sessionId]) {
      state.templates[sessionId] = JSON.parse(JSON.stringify(seed.templates[sessionId]));
      await this.saveState(state);
      return state.templates[sessionId];
    }
    return null;
  },

  /**
   * Reset a week schedule ('3-day' or '2-day') to default plan.js
   */
  async resetWeekSchedule(variant) {
    const state = await this.getState();
    const seed = createSeedData();
    if (!state.schedules) state.schedules = JSON.parse(JSON.stringify(seed.schedules));
    if (seed.schedules[variant]) {
      state.schedules[variant] = [...seed.schedules[variant]];
      await this.saveState(state);
      return state.schedules[variant];
    }
    return null;
  },

  /**
   * Hard reset all templates and schedules to default
   */
  async resetAllTemplates() {
    const state = await this.getState();
    const seed = createSeedData();
    state.templates = JSON.parse(JSON.stringify(seed.templates));
    state.schedules = JSON.parse(JSON.stringify(seed.schedules));
    await this.saveState(state);
    return state.templates;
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
      // Merge
      const merged = {
        version: CURRENT_SCHEMA_VERSION,
        library: { ...current.library, ...(validData.library || {}) },
        templates: { ...current.templates, ...(validData.templates || {}) },
        schedules: validData.schedules
          ? JSON.parse(JSON.stringify(validData.schedules))
          : JSON.parse(JSON.stringify(current.schedules)),
        logs: { ...current.logs, ...(validData.logs || {}) },
        weeks: { ...current.weeks, ...(validData.weeks || {}) },
        settings: {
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
