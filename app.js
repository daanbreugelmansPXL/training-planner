/**
 * Training Planner PWA - Main Application Controller (v2)
 * Quiet, fast, local-first workout tracker.
 * Zero external dependencies.
 */

(function () {
  'use strict';

  // Application Version
  const APP_VERSION = 'v2.4';

  // Day Name Constants
  const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  // Application State
  const state = {
    data: null,             // Full data object from StorageService
    currentIsoWeek: '',     // e.g. "2026-W43"
    selectedDayIndex: 0,    // 0 = Mon ... 6 = Sun
    todayIsoWeek: '',
    todayDayIndex: 0,
    activeTab: 'plan',      // 'plan' | 'templates' | 'progress'
    templatesViewMode: 'sessions', // 'sessions' | 'week'
    templatesWeekVariant: '3-day', // '3-day' | '2-day'
    activeTemplateId: null, // For template editor
    inSessionEditMode: false,
    sessionOverridesToday: {}, // Temporary "Just today" overrides: { [exerciseId]: {...} }
    uiOpen: {},             // UI section open states: { [sessionId]: { warmup: bool, cooldown: bool, info: bool, drawer: {} } }
    editingTemplateExerciseIdx: null,
    elapsedTimerIntervalId: null,
    timer: {
      active: false,
      paused: false,
      targetEndTime: 0,
      remainingSeconds: 0,
      intervalId: null
    },
    audioCtx: null,
    toastTimerId: null,
    undoCallback: null,
    expandedProgressExerciseId: null
  };

  /* ==========================================================================
     Calendar & Date Helpers (Local Date, Monday-Start ISO Weeks)
     ========================================================================== */

  function toLocalDateKey(date) {
    const d = (date instanceof Date) ? date : new Date(date);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function parseLocalDateKey(dateKey) {
    const parts = String(dateKey || '').split('-').map(Number);
    return new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
  }

  function getLocalDayIndex(date) {
    return (date.getDay() + 6) % 7; // Monday = 0 ... Sunday = 6
  }

  function getIsoWeekString(date) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const dayNr = (d.getDay() + 6) % 7; // Monday = 0
    d.setDate(d.getDate() - dayNr + 3); // Nearest Thursday (local)
    const isoYear = d.getFullYear();
    const jan4 = new Date(isoYear, 0, 4);
    const jan4DayNr = (jan4.getDay() + 6) % 7;
    const week1Monday = new Date(isoYear, 0, 4 - jan4DayNr);
    const diffDays = Math.round((d - week1Monday) / 86400000);
    const weekNumber = 1 + Math.floor(diffDays / 7);
    const padWeek = weekNumber < 10 ? '0' + weekNumber : String(weekNumber);
    return `${isoYear}-W${padWeek}`;
  }

  function parseIsoWeek(isoStr) {
    const parts = isoStr.split('-W');
    return {
      year: parseInt(parts[0], 10),
      weekNumber: parseInt(parts[1], 10)
    };
  }

  function getWeekDates(isoStr) {
    const { year, weekNumber } = parseIsoWeek(isoStr);
    const jan4 = new Date(year, 0, 4);
    const jan4DayNr = (jan4.getDay() + 6) % 7;
    const week1Monday = new Date(year, 0, 4 - jan4DayNr);
    const monday = new Date(
      week1Monday.getFullYear(),
      week1Monday.getMonth(),
      week1Monday.getDate() + (weekNumber - 1) * 7
    );

    const dates = [];
    for (let i = 0; i < 7; i++) {
      dates.push(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i));
    }
    return dates;
  }

  function getLocalDateForWeekDay(isoStr, dayIndex) {
    const dates = getWeekDates(isoStr);
    const d = dates[dayIndex] || dates[0];
    return toLocalDateKey(d);
  }

  function shiftIsoWeek(isoStr, offset) {
    const dates = getWeekDates(isoStr);
    const midWeek = new Date(dates[3].getFullYear(), dates[3].getMonth(), dates[3].getDate() + offset * 7);
    return getIsoWeekString(midWeek);
  }

  /* ==========================================================================
     Audio & Haptics Feedback
     ========================================================================== */

  function unlockAudioContext() {
    if (!state.audioCtx) {
      try {
        const AudioClass = window.AudioContext || window.webkitAudioContext;
        if (AudioClass) state.audioCtx = new AudioClass();
      } catch (e) {
        // Ignored
      }
    }
    if (state.audioCtx && state.audioCtx.state === 'suspended') {
      state.audioCtx.resume();
    }
  }

  function playRestTimerChime() {
    try {
      unlockAudioContext();
      if (!state.audioCtx) return;

      const now = state.audioCtx.currentTime;
      const osc = state.audioCtx.createOscillator();
      const gain = state.audioCtx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.setValueAtTime(1320, now + 0.16);

      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

      osc.connect(gain);
      gain.connect(state.audioCtx.destination);

      osc.start(now);
      osc.stop(now + 0.5);
    } catch (e) {
      console.warn('Audio error:', e);
    }
  }

  function triggerVibrate() {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate([180, 80, 180]);
      } catch (e) {}
    }
  }

  /* ==========================================================================
     Toast & Undo Notifications
     ========================================================================== */

  function showToast(message, undoCallback, durationMs = 5000) {
    const toast = document.getElementById('toast-bar');
    const msgEl = document.getElementById('toast-message');
    const undoBtn = document.getElementById('btn-toast-undo');
    if (!toast || !msgEl) return;

    clearTimeout(state.toastTimerId);
    state.undoCallback = undoCallback || null;

    msgEl.textContent = message;
    if (undoCallback) {
      undoBtn.style.display = 'inline-block';
    } else {
      undoBtn.style.display = 'none';
    }

    toast.classList.add('visible');

    state.toastTimerId = setTimeout(() => {
      hideToast();
    }, durationMs);
  }

  function hideToast() {
    const toast = document.getElementById('toast-bar');
    if (toast) toast.classList.remove('visible');
    state.undoCallback = null;
  }

  /* ==========================================================================
     Rest Timer Controller (Timestamp Based - Survives Lock/Background)
     ========================================================================== */

  function startRestTimer(seconds) {
    unlockAudioContext();
    const dur = Math.max(10, parseInt(seconds, 10) || 90);

    clearInterval(state.timer.intervalId);
    state.timer.active = true;
    state.timer.paused = false;
    state.timer.remainingSeconds = dur;
    state.timer.targetEndTime = Date.now() + dur * 1000;

    const timerEl = document.getElementById('docked-rest-timer');
    if (timerEl) timerEl.classList.add('active');

    updateTimerDisplay();

    state.timer.intervalId = setInterval(() => {
      if (state.timer.paused) return;

      const diff = Math.max(0, Math.round((state.timer.targetEndTime - Date.now()) / 1000));
      state.timer.remainingSeconds = diff;
      updateTimerDisplay();

      if (diff <= 0) {
        stopRestTimer();
        playRestTimerChime();
        triggerVibrate();
      }
    }, 250);
  }

  function stopRestTimer() {
    clearInterval(state.timer.intervalId);
    state.timer.active = false;
    state.timer.paused = false;
    const timerEl = document.getElementById('docked-rest-timer');
    if (timerEl) timerEl.classList.remove('active');
  }

  function togglePauseRestTimer() {
    if (!state.timer.active) return;
    const toggleBtn = document.getElementById('btn-timer-toggle');

    if (state.timer.paused) {
      // Resume
      state.timer.paused = false;
      state.timer.targetEndTime = Date.now() + state.timer.remainingSeconds * 1000;
      if (toggleBtn) toggleBtn.textContent = 'Pause';
    } else {
      // Pause
      state.timer.paused = true;
      if (toggleBtn) toggleBtn.textContent = 'Resume';
    }
  }

  function adjustRestTimer(deltaSec) {
    if (!state.timer.active) return;
    if (state.timer.paused) {
      state.timer.remainingSeconds = Math.max(5, state.timer.remainingSeconds + deltaSec);
    } else {
      state.timer.targetEndTime += deltaSec * 1000;
      state.timer.remainingSeconds = Math.max(0, Math.round((state.timer.targetEndTime - Date.now()) / 1000));
    }
    updateTimerDisplay();
  }

  function updateTimerDisplay() {
    const digits = document.getElementById('timer-digits');
    if (!digits) return;
    const s = state.timer.remainingSeconds;
    const m = Math.floor(s / 60);
    const rem = s % 60;
    digits.textContent = `${m.toString().padStart(2, '0')}:${rem.toString().padStart(2, '0')}`;
  }

  /* ==========================================================================
     Schedule & Session Resolution
     ========================================================================== */

  function getDefaultPlanVariant() {
    if (state.data && (state.data.defaultVariant === '2-day' || state.data.defaultVariant === '3-day')) {
      return state.data.defaultVariant;
    }
    return '3-day';
  }

  function getWeekVariant(isoWeek) {
    const weekEntry = state.data?.weeks?.[isoWeek];
    if (weekEntry && (weekEntry.planVariant === '2-day' || weekEntry.planVariant === '3-day')) {
      return weekEntry.planVariant;
    }
    return getDefaultPlanVariant();
  }

  function getSessionType(templateOrId) {
    if (!templateOrId) return 'rest';
    const tpl = typeof templateOrId === 'string'
      ? state.data?.templates?.[templateOrId]
      : templateOrId;
    const id = typeof templateOrId === 'string' ? templateOrId : (tpl?.id || '');
    if (id === 'rest' || !tpl) return 'rest';
    const raw = tpl.type || tpl.kind || 'strength';
    if (raw === 'rest') return 'rest';
    if (raw === 'muay_thai' || raw === 'muay-thai') return 'muay_thai';
    if (raw === 'mobility') return 'mobility';
    if (raw === 'cardio' || raw === 'cardio-mobility') return 'cardio';
    if (raw === 'other') return 'other';
    return 'strength';
  }

  function getSessionTypeLabel(type) {
    const map = {
      strength: 'Strength',
      cardio: 'Cardio',
      mobility: 'Mobility',
      muay_thai: 'Muay Thai',
      other: 'Other',
      rest: 'Rest'
    };
    return map[type] || 'Strength';
  }

  function isMuayThaiSession(templateOrId) {
    return getSessionType(templateOrId) === 'muay_thai';
  }

  function getBaseScheduleArray(variant) {
    const raw = state.data?.schedules?.[variant];
    if (Array.isArray(raw) && raw.length === 7) {
      return raw.map(sid => (sid && (sid === 'rest' || state.data?.templates?.[sid])) ? sid : 'rest');
    }
    return ['rest', 'rest', 'rest', 'rest', 'rest', 'rest', 'rest'];
  }

  function getWeekSchedule(isoWeek) {
    const weekEntry = state.data?.weeks?.[isoWeek] || {};
    const variant = getWeekVariant(isoWeek);
    const schedule = [...getBaseScheduleArray(variant)];

    // Apply per-week rescheduled moves
    if (weekEntry.moves) {
      const dayMap = {};
      schedule.forEach((sessId, idx) => { dayMap[idx] = sessId; });

      Object.keys(weekEntry.moves).forEach(sessId => {
        const targetDay = weekEntry.moves[sessId];
        if (targetDay >= 0 && targetDay < 7) {
          dayMap[targetDay] = (sessId === 'rest' || state.data?.templates?.[sessId]) ? sessId : 'rest';
        }
      });

      for (let i = 0; i < 7; i++) {
        const sid = dayMap[i];
        schedule[i] = (sid && (sid === 'rest' || state.data?.templates?.[sid])) ? sid : 'rest';
      }
    }

    return schedule;
  }

  function getLogKeyByDate(localDateKey, sessionId) {
    return `${localDateKey}|${sessionId}`;
  }

  function getSessionLogKey(isoWeek, dayIndex, sessionId) {
    const localDateKey = getLocalDateForWeekDay(isoWeek, dayIndex);
    return getLogKeyByDate(localDateKey, sessionId);
  }

  function isRestSessionId(sessionId) {
    if (!sessionId || sessionId === 'rest') return true;
    const tpl = state.data?.templates?.[sessionId];
    if (!tpl) return true;
    return getSessionType(tpl) === 'rest';
  }

  function formatDrillItemText(item) {
    if (!item) return '';
    if (typeof item === 'string') return item;
    let label = item.name || item.exercise || '';
    const suffixParts = [];
    if (item.durationSec) {
      const sec = Number(item.durationSec);
      const durStr = (sec >= 60 && sec % 60 === 0) ? `${sec / 60} min` : `${sec}s`;
      suffixParts.push(item.perSide ? `${durStr}/side` : durStr);
    } else if (item.reps) {
      suffixParts.push(item.perSide ? `×${item.reps}/side` : `×${item.reps}`);
    } else if (item.perSide) {
      suffixParts.push('/side');
    }
    return suffixParts.length > 0 ? `${label} · ${suffixParts.join(' ')}` : label;
  }

  function formatExerciseRepsPart(item) {
    if (!item) return '8–12';
    let repStr = '';
    if (item.targetLabel) {
      repStr = item.targetLabel;
    } else if (item.repMin !== undefined && item.repMax !== undefined && item.repMin !== null && item.repMax !== null) {
      repStr = (Number(item.repMin) === Number(item.repMax))
        ? `${item.repMin}`
        : `${item.repMin}–${item.repMax}`;
    } else {
      repStr = item.repRange || '8–12';
    }
    if (item.perSide && !repStr.includes('/side')) {
      repStr += '/side';
    }
    return repStr;
  }

  function formatExerciseSummaryLine(item) {
    const sets = item.sets || 3;
    const repsPart = formatExerciseRepsPart(item);
    const restPart = formatRestTime(item.restSec !== undefined && item.restSec !== null ? item.restSec : 90);
    return `${sets} × ${repsPart} · ${restPart}`;
  }

  function hasLoggedSets(log) {
    if (!log || !Array.isArray(log.exercises)) return false;
    return log.exercises.some(ex => Array.isArray(ex.sets) && ex.sets.some(s => s && s.done));
  }

  function isLogDone(log) {
    if (!log) return false;
    if (log.status === 'done') return true;
    if (!log.status && hasLoggedSets(log)) return true;
    return false;
  }

  function getLogLocalDate(log, key) {
    if (log && log.date && /^\d{4}-\d{2}-\d{2}$/.test(log.date)) return log.date;
    if (key && key.includes('|')) {
      const dk = key.split('|')[0];
      if (/^\d{4}-\d{2}-\d{2}$/.test(dk)) return dk;
    }
    if (log && log.isoWeek && log.dayIndex !== undefined) {
      return getLocalDateForWeekDay(log.isoWeek, log.dayIndex);
    }
    if (log && (log.finishedAt || log.startedAt)) {
      return toLocalDateKey(new Date(log.finishedAt || log.startedAt));
    }
    return null;
  }

  function getOrCreateLog(isoWeek, dayIndex, sessionId) {
    const localDateKey = getLocalDateForWeekDay(isoWeek, dayIndex);
    const key = getLogKeyByDate(localDateKey, sessionId);
    if (!state.data.logs[key]) {
      const template = state.data.templates[sessionId] || { main: [], warmup: [], cooldown: [] };
      state.data.logs[key] = {
        id: key,
        date: localDateKey,
        isoWeek,
        dayIndex,
        sessionId,
        status: 'planned',
        startedAt: null,
        finishedAt: null,
        templateSnapshot: JSON.parse(JSON.stringify(template)),
        exercises: [],
        sessionNote: '',
        rpe: null,
        feeling: null,
        sleepHours: null,
        duration: null,
        distance: null,
        avgHr: null,
        variant: null,
        warmupDone: [],
        cooldownDone: [],
        miniMobilityDone: []
      };
    }
    const log = state.data.logs[key];
    if (!log.date) log.date = localDateKey;
    if (!log.status) {
      log.status = hasLoggedSets(log) ? 'done' : 'planned';
    }
    return log;
  }

  /* ==========================================================================
     Day Strip Rendering & Safe Scrolling (Strictly scroll only itself)
     ========================================================================== */

  function renderDayStrip() {
    const strip = document.getElementById('day-strip-container');
    if (!strip) return;
    strip.innerHTML = '';

    const weekDates = getWeekDates(state.currentIsoWeek);
    const schedule = getWeekSchedule(state.currentIsoWeek);
    const { weekNumber } = parseIsoWeek(state.currentIsoWeek);

    // Update week label
    const labelWeek = document.getElementById('label-week-current');
    if (labelWeek) labelWeek.textContent = `Week ${weekNumber}`;

    // Update 3-Day vs 2-Day toggle buttons
    const variant = getWeekVariant(state.currentIsoWeek);
    const btn3Day = document.getElementById('btn-variant-3day');
    const btn2Day = document.getElementById('btn-variant-2day');
    if (btn3Day && btn2Day) {
      btn3Day.classList.toggle('active', variant === '3-day');
      btn3Day.setAttribute('aria-checked', variant === '3-day' ? 'true' : 'false');
      btn2Day.classList.toggle('active', variant === '2-day');
      btn2Day.setAttribute('aria-checked', variant === '2-day' ? 'true' : 'false');
    }

    weekDates.forEach((date, dayIdx) => {
      const sessId = schedule[dayIdx];
      const isSelected = (dayIdx === state.selectedDayIndex);
      const isToday = (state.currentIsoWeek === state.todayIsoWeek && dayIdx === state.todayDayIndex);

      const localDateKey = toLocalDateKey(date);
      const logKey = getLogKeyByDate(localDateKey, sessId);
      const log = state.data.logs[logKey];
      const isDone = isLogDone(log);
      const isSkipped = log && log.status === 'skipped';
      const isPartial = log && !isDone && !isSkipped && (log.status === 'in_progress' || hasLogActivity(log));

      const pill = document.createElement('div');
      pill.className = `day-pill ${isSelected ? 'active' : ''} ${isToday ? 'is-today' : ''}`;
      pill.setAttribute('role', 'tab');
      pill.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      pill.dataset.dayIndex = dayIdx;

      pill.innerHTML = `
        <span class="day-pill-name">${DAY_SHORT[dayIdx]}</span>
        <span class="day-pill-num">${date.getDate()}</span>
        <div class="day-pill-dot ${isDone ? 'done' : (isSkipped ? 'skipped' : (isPartial ? 'partial' : ''))}"></div>
      `;

      pill.addEventListener('click', () => {
        unlockAudioContext();
        selectDay(dayIdx);
      });

      strip.appendChild(pill);
    });

    // Scroll ONLY the day strip horizontally to keep selected pill visible
    scrollDayStripToSelected(false);
  }

  function scrollDayStripToSelected(smooth = true) {
    const strip = document.getElementById('day-strip-container');
    if (!strip) return;
    const activePill = strip.querySelector(`.day-pill[data-day-index="${state.selectedDayIndex}"]`);
    if (!activePill) return;

    // Calculate scroll offset inside the strip container ONLY
    const pillLeft = activePill.offsetLeft;
    const pillWidth = activePill.offsetWidth;
    const stripWidth = strip.clientWidth;
    const targetScrollLeft = pillLeft - (stripWidth / 2) + (pillWidth / 2);

    strip.scrollTo({
      left: Math.max(0, targetScrollLeft),
      behavior: smooth ? 'smooth' : 'auto'
    });
  }

  function hasLogActivity(log) {
    if (!log) return false;
    if (log.sessionNote && log.sessionNote.trim()) return true;
    if (log.feeling || log.sleepHours) return true;
    if (log.warmupDone && log.warmupDone.some(Boolean)) return true;
    if (log.cooldownDone && log.cooldownDone.some(Boolean)) return true;
    if (log.exercises && log.exercises.some(ex => ex.sets && ex.sets.some(s => s.done))) return true;
    return false;
  }

  function selectDay(dayIdx) {
    state.selectedDayIndex = dayIdx;
    state.sessionOverridesToday = {}; // Reset one-off session overrides
    renderDayStrip();
    renderSessionView();
  }

  /* ==========================================================================
     Session View Rendering (Strict Copy Diet, 3-Tap Logging)
     ========================================================================== */

  function renderSessionView() {
    const container = document.getElementById('session-container');
    if (!container) return;

    const schedule = getWeekSchedule(state.currentIsoWeek);
    const rawSessionId = schedule[state.selectedDayIndex] || 'rest';
    const sessionExists = (rawSessionId === 'rest') || !!state.data.templates[rawSessionId];
    const sessionId = sessionExists ? rawSessionId : 'rest';
    const log = getOrCreateLog(state.currentIsoWeek, state.selectedDayIndex, sessionId);

    // Check if session has started
    const hasStarted = (log.exercises && log.exercises.length > 0 && hasLogActivity(log)) || isLogDone(log) || log.status === 'in_progress';

    // Get session model: from snapshot if started, otherwise live template
    let template = null;
    if (hasStarted && log.templateSnapshot && log.templateSnapshot.id) {
      template = log.templateSnapshot;
    } else {
      template = state.data.templates[sessionId] || state.data.templates['rest'] || {
        id: 'rest',
        type: 'rest',
        kind: 'rest',
        title: 'Rest',
        name: 'Rest',
        shortTitle: 'Rest',
        durationDisplay: '',
        main: [],
        warmup: [],
        cooldown: []
      };
      // Keep snapshot fresh for not-yet-started sessions
      log.templateSnapshot = JSON.parse(JSON.stringify(template));
    }

    const sessType = getSessionType(template);

    // Apply any in-session "Just today" overrides (strength)
    const effectiveMain = (template.main || []).filter(item => {
      const ov = item.exerciseId ? state.sessionOverridesToday[item.exerciseId] : null;
      return !(ov && ov.removed);
    }).map(item => {
      const ov = item.exerciseId ? state.sessionOverridesToday[item.exerciseId] : null;
      if (!ov) return item;
      return { ...item, ...ov };
    });

    // Populate log exercises list for strength sessions if empty or not yet started
    if (sessType === 'strength' && (!log.exercises || log.exercises.length === 0 || !hasStarted)) {
      log.exercises = effectiveMain.map(item => {
        const lib = state.data.library[item.exerciseId] || {};
        const lastKg = lib.lastWeightKg || null;
        const setsCount = item.sets || 3;
        const sets = [];
        for (let i = 0; i < setsCount; i++) {
          sets.push({ kg: lastKg, reps: item.repMax || 10, done: false });
        }
        return {
          exerciseId: item.exerciseId,
          name: item.name || item.exercise || lib.name || item.exerciseId,
          weightKg: lastKg,
          sets,
          note: ''
        };
      });
    }

    // Ensure UI open state tracking
    if (!state.uiOpen[sessionId]) {
      state.uiOpen[sessionId] = { warmup: false, cooldown: false, info: false, drawer: {} };
    }

    // Header HTML
    const title = template.title || template.shortTitle || template.name || sessionId;
    const subtitle = template.subtitle || '';
    const durationDisplay = template.durationText || template.durationDisplay || (template.durationMin ? `${template.durationMin} min` : '');
    const infoNote = template.infoNote !== undefined ? template.infoNote : '';
    const durationNote = template.durationNote || '';
    const goal = template.goal || '';
    const when = template.when || '';
    const hasInfo = !!(infoNote || goal || when || durationNote);
    const status = log.status || (isLogDone(log) ? 'done' : 'planned');
    const isInProgress = (status === 'in_progress');
    const isDone = isLogDone(log);
    const isLockedMove = isMuayThaiSession(template) || sessType === 'rest' || isDone;

    let subtitleLineText = '';
    if (subtitle && durationDisplay && subtitle !== durationDisplay) {
      subtitleLineText = `${subtitle} · ${durationDisplay}`;
    } else {
      subtitleLineText = subtitle || durationDisplay || '';
    }

    let infoHtml = '';
    if (infoNote) {
      infoHtml = `<p>${infoNote}</p>`;
    } else {
      infoHtml = `
        ${goal ? `<p><strong>Goal:</strong> ${goal}</p>` : ''}
        ${when ? `<p style="margin-top: 4px;"><strong>Timing:</strong> ${when}</p>` : ''}
        ${durationNote ? `<p style="margin-top: 4px;"><strong>Duration note:</strong> ${durationNote}</p>` : ''}
      `;
    }

    container.innerHTML = `
      <div class="session-header">
        <div class="session-header-block">
          <span class="session-type-pill">${getSessionTypeLabel(sessType)}</span>
          <h1 class="session-main-name">${title}</h1>
          ${subtitleLineText ? `<div class="session-subtitle-line">${subtitleLineText}</div>` : ''}
        </div>

        <div class="session-actions-row">
          <div class="session-action-group">
            ${hasInfo ? `
              <span id="btn-toggle-info" class="info-row-toggle">
                <span>Info</span>
                <span class="chevron-sm">▾</span>
              </span>
            ` : ''}
          </div>

          <div class="session-action-group">
            ${isInProgress ? `<span id="session-elapsed-timer" class="elapsed-timer-badge">⏱ 00:00</span>` : ''}
            ${!isLockedMove ? `
              <button id="btn-session-move" class="btn-action-text">Move</button>
            ` : ''}
            ${sessType === 'strength' ? `
              <button id="btn-session-edit" class="btn-action-text ${state.inSessionEditMode ? 'active' : ''}">${state.inSessionEditMode ? '<span class="edit-dot">●</span> Editing' : 'Edit'}</button>
            ` : ''}
            ${sessType !== 'rest' ? `
              <button id="btn-session-more" class="btn-session-more" title="More options">⋯</button>
            ` : ''}
          </div>
        </div>

        ${hasInfo ? `
          <div id="session-info-content" class="info-row-content ${state.uiOpen[sessionId]?.info ? 'open' : ''}">
            ${infoHtml}
          </div>
        ` : ''}
      </div>

      <div id="session-start-slot"></div>
      <div id="session-body"></div>
      <div id="session-complete-slot"></div>
    `;

    // Elapsed timer management
    if (isInProgress) {
      startElapsedTimer(log.startedAt);
    } else {
      stopElapsedTimer();
    }

    // Wire Header Info Toggle
    const btnInfo = document.getElementById('btn-toggle-info');
    const infoContent = document.getElementById('session-info-content');
    if (btnInfo && infoContent) {
      btnInfo.addEventListener('click', () => {
        infoContent.classList.toggle('open');
        state.uiOpen[sessionId].info = infoContent.classList.contains('open');
      });
    }

    // Wire Move Button
    const btnMove = document.getElementById('btn-session-move');
    if (btnMove) {
      btnMove.addEventListener('click', () => {
        openRescheduleSheet(sessionId);
      });
    }

    // Wire In-Session Edit Button
    const btnEdit = document.getElementById('btn-session-edit');
    if (btnEdit) {
      btnEdit.addEventListener('click', () => {
        state.inSessionEditMode = !state.inSessionEditMode;
        btnEdit.classList.toggle('active', state.inSessionEditMode);
        renderSessionView();
      });
    }

    // Wire Session More Menu Button ("⋯")
    const btnMore = document.getElementById('btn-session-more');
    if (btnMore) {
      btnMore.addEventListener('click', () => {
        openSessionMenu(log, template);
      });
    }

    // Render Body according to session type
    const startSlot = document.getElementById('session-start-slot');
    const bodyEl = document.getElementById('session-body');
    const completeSlot = document.getElementById('session-complete-slot');

    // Add small "Start workout" control at top if planned and strength or cardio
    const isStrengthOrCardio = (sessType === 'strength' || sessType === 'cardio');
    if (startSlot && isStrengthOrCardio && status === 'planned') {
      startSlot.innerHTML = `<div class="session-start-wrap"><button id="btn-start-workout" class="btn-start-workout">Start workout</button></div>`;
      startSlot.querySelector('#btn-start-workout').addEventListener('click', () => {
        startWorkout(log);
      });
    }

    if (sessType === 'muay_thai') {
      renderMuayThaiSession(bodyEl, template, log);
    } else if (sessType === 'cardio') {
      renderCardioSession(bodyEl, template, log);
    } else if (sessType === 'mobility' || sessType === 'other') {
      renderChecklistSession(bodyEl, template, log);
    } else if (sessType === 'rest') {
      renderRestSession(bodyEl, log);
    } else {
      renderStrengthSession(bodyEl, template, log, effectiveMain);
    }

    // Single shared in-flow completion control at the very end of the session content
    if (completeSlot && sessType !== 'rest') {
      renderSessionCompletionFooter(completeSlot, log, template);
    }
  }

  function renderSessionCompletionFooter(container, log, template) {
    const isDone = (log.status === 'done');
    container.innerHTML = `
      <div class="session-complete-footer">
        <button id="btn-session-complete" class="btn-session-complete ${isDone ? 'is-done' : ''}">
          ${isDone ? 'Done ✓' : 'Mark as done'}
        </button>
        ${isDone ? `<button id="btn-session-undo" class="btn-session-undo">Undo</button>` : ''}
      </div>
    `;

    const btnComplete = container.querySelector('#btn-session-complete');
    if (btnComplete) {
      btnComplete.addEventListener('click', () => {
        if (!isDone) {
          handleMarkAsDone(log, template);
        } else {
          showCompletionSheet(log, template);
        }
      });
    }

    const btnUndo = container.querySelector('#btn-session-undo');
    if (btnUndo) {
      btnUndo.addEventListener('click', () => {
        undoFinishSession(log);
      });
    }
  }

  function showConfirmModal(title, message, onConfirm) {
    const modal = document.getElementById('modal-confirm');
    const titleEl = document.getElementById('modal-confirm-title');
    const msgEl = document.getElementById('modal-confirm-msg');
    const btnCancel = document.getElementById('btn-modal-cancel');
    const btnConfirm = document.getElementById('btn-modal-confirm');
    if (!modal || !btnCancel || !btnConfirm) {
      if (confirm(message)) onConfirm();
      return;
    }
    if (titleEl) titleEl.textContent = title || 'Confirm';
    if (msgEl) msgEl.textContent = message || '';
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';

    const close = () => {
      modal.classList.remove('open');
      document.body.style.overflow = '';
    };
    btnCancel.onclick = close;
    btnConfirm.onclick = () => {
      close();
      onConfirm();
    };
    modal.onclick = (e) => {
      if (e.target === modal) close();
    };
  }

  function startElapsedTimer(startedAt) {
    stopElapsedTimer();
    const update = () => {
      const badge = document.getElementById('session-elapsed-timer');
      if (!badge) return;
      if (!startedAt) {
        badge.textContent = '⏱ 00:00';
        return;
      }
      const diffSec = Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000));
      const m = Math.floor(diffSec / 60);
      const s = diffSec % 60;
      badge.textContent = `⏱ ${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    };
    update();
    state.elapsedTimerIntervalId = setInterval(update, 1000);
  }

  function stopElapsedTimer() {
    if (state.elapsedTimerIntervalId) {
      clearInterval(state.elapsedTimerIntervalId);
      state.elapsedTimerIntervalId = null;
    }
  }

  function startWorkout(log) {
    unlockAudioContext();
    log.status = 'in_progress';
    if (!log.startedAt) log.startedAt = new Date().toISOString();
    saveState();
    renderSessionView();
    renderDayStrip();
  }

  function completeSession(log, template, opts = {}) {
    const nowIso = new Date().toISOString();
    log.status = 'done';
    if (!log.startedAt) log.startedAt = nowIso;
    log.finishedAt = nowIso;
    stopElapsedTimer();
    saveState();
    renderDayStrip();
    renderSessionView();
    if (state.activeTab === 'progress') {
      renderProgressView();
    }
    if (!opts.silent) {
      showCompletionSheet(log, template);
    }
  }

  function handleMarkAsDone(log, template, opts = {}) {
    unlockAudioContext();
    if (!opts.skipConfirm && template && template.kind === 'strength' && log.exercises) {
      let unchecked = 0;
      log.exercises.forEach(ex => {
        (ex.sets || []).forEach(s => {
          if (!s.done) unchecked++;
        });
      });
      if (unchecked > 0) {
        showConfirmModal(
          'Finish workout?',
          `${unchecked} set${unchecked > 1 ? 's' : ''} not done. Mark as done anyway?`,
          () => completeSession(log, template, opts)
        );
        return;
      }
    }
    completeSession(log, template, opts);
  }

  function undoFinishSession(log) {
    unlockAudioContext();
    log.status = 'planned';
    log.finishedAt = null;
    saveState();
    renderDayStrip();
    renderSessionView();
    if (state.activeTab === 'progress') {
      renderProgressView();
    }
  }

  function showCompletionSheet(log, template) {
    const sheet = document.getElementById('sheet-completion');
    if (!sheet) return;
    const nameEl = document.getElementById('completion-session-name');
    if (nameEl && template) {
      nameEl.textContent = template.shortTitle || template.name || 'Workout';
    }

    // Duration stat
    const durEl = document.getElementById('completion-stat-duration');
    if (durEl) {
      if (log.startedAt && log.finishedAt) {
        const mins = Math.max(1, Math.round((new Date(log.finishedAt).getTime() - new Date(log.startedAt).getTime()) / 60000));
        durEl.textContent = `${mins} min`;
      } else if (log.duration) {
        durEl.textContent = `${log.duration} min`;
      } else {
        durEl.textContent = template?.durationText || '—';
      }
    }

    // Sets Done & Volume stats
    let setsDone = 0;
    let totalVol = 0;
    (log.exercises || []).forEach(ex => {
      (ex.sets || []).forEach(s => {
        if (s.done) {
          setsDone++;
          const kg = Number(s.kg) || 0;
          const reps = Number(s.reps) || 0;
          totalVol += kg * reps;
        }
      });
    });

    const setsEl = document.getElementById('completion-stat-sets');
    const volEl = document.getElementById('completion-stat-volume');
    if (setsEl) setsEl.textContent = String(setsDone);
    if (volEl) volEl.textContent = totalVol > 0 ? `${Math.round(totalVol)} kg` : '—';

    // Streak badge
    const streakEl = document.getElementById('completion-streak-badge');
    if (streakEl) {
      const s = typeof calculateSessionStreak === 'function' ? calculateSessionStreak() : calculateWeeklyStreak();
      streakEl.textContent = `Streak: ${s} session${s === 1 ? '' : 's'}`;
    }

    // Muay Thai RPE/note prompt right after marking done
    const mtPrompt = document.getElementById('completion-mt-prompt');
    const isMuayThai = template && (template.kind === 'muay-thai' || template.kind === 'muay_thai');
    if (mtPrompt) {
      if (isMuayThai) {
        mtPrompt.style.display = 'flex';
        const rpeWrap = document.getElementById('completion-mt-rpe-btns');
        if (rpeWrap) {
          rpeWrap.innerHTML = [6, 7, 8, 9, 10].map(r => `
            <button class="btn-action-text btn-mt-sheet-rpe ${log.rpe === r ? 'active' : ''}" data-rpe="${r}">${r}</button>
          `).join('');
          rpeWrap.querySelectorAll('.btn-mt-sheet-rpe').forEach(btn => {
            btn.addEventListener('click', () => {
              unlockAudioContext();
              log.rpe = parseInt(btn.dataset.rpe, 10);
              rpeWrap.querySelectorAll('.btn-mt-sheet-rpe').forEach(b => b.classList.toggle('active', b === btn));
              saveState();
              renderSessionView();
            });
          });
        }
        const mtNote = document.getElementById('completion-mt-note');
        if (mtNote) {
          mtNote.value = log.sessionNote || '';
          mtNote.oninput = () => {
            log.sessionNote = mtNote.value;
            const inlineNote = document.getElementById('input-session-note');
            if (inlineNote) inlineNote.value = mtNote.value;
            saveState();
          };
        }
      } else {
        mtPrompt.style.display = 'none';
      }
    }

    sheet.classList.add('open');
    document.body.style.overflow = 'hidden';
    const close = () => {
      sheet.classList.remove('open');
      document.body.style.overflow = '';
    };
    const closeBtn = sheet.querySelector('#btn-close-completion, .btn-sheet-close, [data-close-sheet]');
    if (closeBtn) {
      closeBtn.onclick = close;
    }
    sheet.onclick = (e) => {
      if (e.target === sheet) close();
    };
  }

  function openSessionMenu(log, template) {
    const sheet = document.getElementById('sheet-session-menu');
    if (!sheet) return;
    const btnSkip = sheet.querySelector('#menu-btn-skip');
    const btnReopen = sheet.querySelector('#menu-btn-reopen');
    const btnCancel = sheet.querySelector('#menu-btn-cancel');

    const status = log.status || (isLogDone(log) ? 'done' : 'planned');
    if (btnSkip) {
      btnSkip.style.display = status === 'skipped' ? 'none' : 'block';
      btnSkip.onclick = () => {
        sheet.classList.remove('open');
        document.body.style.overflow = '';
        showConfirmModal('Skip workout?', 'Mark this session as skipped?', () => {
          const prevStatus = log.status;
          const prevFinished = log.finishedAt;
          log.status = 'skipped';
          log.finishedAt = null;
          stopElapsedTimer();
          saveState();
          renderDayStrip();
          renderSessionView();
          if (state.activeTab === 'progress') renderProgressView();
          showToast('Workout skipped', () => {
            log.status = prevStatus || 'planned';
            log.finishedAt = prevFinished || null;
            saveState();
            renderDayStrip();
            renderSessionView();
            if (state.activeTab === 'progress') renderProgressView();
          });
        });
      };
    }
    if (btnReopen) {
      btnReopen.style.display = (status === 'done' || status === 'skipped') ? 'block' : 'none';
      btnReopen.onclick = () => {
        sheet.classList.remove('open');
        document.body.style.overflow = '';
        undoFinishSession(log);
      };
    }
    if (btnCancel) {
      btnCancel.onclick = () => {
        sheet.classList.remove('open');
        document.body.style.overflow = '';
      };
    }
    sheet.classList.add('open');
    document.body.style.overflow = 'hidden';
    sheet.onclick = (e) => {
      if (e.target === sheet) {
        sheet.classList.remove('open');
        document.body.style.overflow = '';
      }
    };
  }

  /* ==========================================================================
     Muay Thai Session View
     ========================================================================== */

  function renderMuayThaiSession(container, templateOrId, log) {
    const tpl = (typeof templateOrId === 'object' && templateOrId) ? templateOrId : (state.data.templates[templateOrId] || {});
    const startTime = tpl.muayThai?.startTime || '20:00';
    const durMin = tpl.muayThai?.durationMin || 90;
    const desc = tpl.infoNote || `Club technical session (${startTime} · ${durMin} min). High intensity sparring and clinch work.`;

    container.innerHTML = `
      <div style="display: flex; flex-direction: column; gap: var(--space-4);">
        <p style="font-size: 14px; color: var(--text-muted);">
          ${desc}
        </p>

        <div style="display: flex; align-items: center; justify-content: space-between;">
          <span style="font-size: 13px; font-weight: 700; text-transform: uppercase; color: var(--text-muted);">Effort (RPE 1–10)</span>
          <div style="display: flex; gap: 4px;">
            ${[6, 7, 8, 9, 10].map(r => `
              <button class="btn-action-text btn-rpe-select ${log.rpe === r ? 'active' : ''}" data-rpe="${r}">${r}</button>
            `).join('')}
          </div>
        </div>

        <div style="margin-top: var(--space-2);">
          <input type="text" id="input-session-note" class="input-exercise-note" placeholder="Session note..." value="${log.sessionNote || ''}">
        </div>
      </div>
    `;

    container.querySelectorAll('.btn-rpe-select').forEach(btn => {
      btn.addEventListener('click', () => {
        unlockAudioContext();
        log.rpe = parseInt(btn.dataset.rpe, 10);
        saveState();
        renderSessionView();
      });
    });

    const noteInp = document.getElementById('input-session-note');
    if (noteInp) {
      noteInp.addEventListener('input', () => {
        log.sessionNote = noteInp.value;
        saveState();
      });
    }
  }

  /* ==========================================================================
     Cardio & Mobility Session View
     ========================================================================== */

  function renderCardioSession(container, template, log) {
    const defaultVar = template.cardio?.variant || 'run';
    const variant = log.variant || defaultVar;
    const defaultDur = template.cardio?.durationMin || 40;
    const defaultDist = template.cardio?.distanceKm !== undefined && template.cardio?.distanceKm !== null ? template.cardio.distanceKm : '';
    const mainItems = template.main || [];

    const variantChoices = [
      { id: 'run', label: defaultDist ? `Run (${defaultDist} km)` : 'Run' },
      { id: 'cross-trainer', label: 'Cross trainer' },
      { id: 'home-trainer', label: 'Bike / trainer' },
      { id: 'bag-intervals', label: 'Bag intervals' }
    ];
    if (!variantChoices.some(v => v.id === variant)) {
      variantChoices.unshift({ id: variant, label: variant });
    }

    container.innerHTML = `
      <div style="display: flex; flex-direction: column; gap: var(--space-4);">
        <div style="display: flex; gap: var(--space-2); flex-wrap: wrap;">
          ${variantChoices.map(v => `
            <button class="btn-action-text btn-cardio-var ${variant === v.id ? 'active' : ''}" data-variant="${v.id}">${v.label}</button>
          `).join('')}
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: var(--space-2);">
          <div>
            <span style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--text-muted);">Duration (min)</span>
            <input type="number" id="cardio-duration" class="set-reps-input" value="${log.duration !== null && log.duration !== undefined ? log.duration : defaultDur}">
          </div>
          <div>
            <span style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--text-muted);">Distance (km)</span>
            <input type="text" id="cardio-distance" class="set-reps-input" value="${log.distance !== null && log.distance !== undefined ? log.distance : defaultDist}">
          </div>
          <div>
            <span style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--text-muted);">Avg HR</span>
            <input type="number" id="cardio-hr" class="set-reps-input" value="${log.avgHr || ''}">
          </div>
        </div>

        ${mainItems.length > 0 ? `
          <div class="collapsible-row open" style="margin-top: var(--space-2);">
            <div class="collapsible-row-header">
              <span>Checklist (${mainItems.length})</span>
              <svg class="chevron-icon" viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6"/></svg>
            </div>
            <div class="collapsible-row-body">
              ${mainItems.map((m, idx) => {
                const checked = log.miniMobilityDone && log.miniMobilityDone[idx];
                return `
                  <div class="check-item ${checked ? 'done' : ''}" data-mobility-idx="${idx}">
                    <div class="check-square">
                      ${checked ? '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
                    </div>
                    <span>${formatDrillItemText(m)}</span>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}

        <input type="text" id="input-session-note" class="input-exercise-note" placeholder="Session note..." value="${log.sessionNote || ''}">
      </div>
    `;

    container.querySelectorAll('.btn-cardio-var').forEach(btn => {
      btn.addEventListener('click', () => {
        unlockAudioContext();
        log.variant = btn.dataset.variant;
        saveState();
        renderSessionView();
      });
    });

    ['cardio-duration', 'cardio-distance', 'cardio-hr'].forEach(id => {
      const inp = document.getElementById(id);
      if (inp) {
        inp.addEventListener('input', () => {
          log.duration = document.getElementById('cardio-duration').value;
          log.distance = document.getElementById('cardio-distance').value;
          log.avgHr = document.getElementById('cardio-hr').value;
          saveState();
        });
      }
    });

    container.querySelectorAll('[data-mobility-idx]').forEach(item => {
      item.addEventListener('click', () => {
        unlockAudioContext();
        const idx = parseInt(item.dataset.mobilityIdx, 10);
        if (!log.miniMobilityDone) log.miniMobilityDone = [];
        log.miniMobilityDone[idx] = !log.miniMobilityDone[idx];
        const isDone = log.miniMobilityDone[idx];
        item.classList.toggle('done', isDone);
        const sq = item.querySelector('.check-square');
        if (sq) sq.innerHTML = isDone ? '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : '';
        saveState();
        renderDayStrip();
      });
    });

    const noteInp = document.getElementById('input-session-note');
    if (noteInp) {
      noteInp.addEventListener('input', () => {
        log.sessionNote = noteInp.value;
        saveState();
      });
    }
  }

  /* ==========================================================================
     Mobility & Other Checklist Session View
     ========================================================================== */

  function renderChecklistSession(container, template, log) {
    const warmupItems = template.warmup || [];
    const mainItems = template.main || [];
    const cooldownItems = template.cooldown || [];

    const renderGroup = (title, items, doneArrKey, attrName) => {
      if (!items || items.length === 0) return '';
      const doneArr = log[doneArrKey] || [];
      return `
        <div class="collapsible-row open">
          <div class="collapsible-row-header">
            <span>${title}</span>
          </div>
          <div class="collapsible-row-body">
            ${items.map((m, idx) => {
              const checked = !!doneArr[idx];
              return `
                <div class="check-item ${checked ? 'done' : ''}" data-${attrName}="${idx}">
                  <div class="check-square">
                    ${checked ? '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
                  </div>
                  <span>${formatDrillItemText(m)}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    };

    container.innerHTML = `
      <div style="display: flex; flex-direction: column; gap: var(--space-3);">
        ${renderGroup('Warm-up', warmupItems, 'warmupDone', 'chk-warmup')}
        ${renderGroup(template.title || 'Routine', mainItems, 'miniMobilityDone', 'chk-main')}
        ${renderGroup('Cooldown', cooldownItems, 'cooldownDone', 'chk-cooldown')}
        <input type="text" id="input-session-note" class="input-exercise-note" placeholder="Session note..." value="${log.sessionNote || ''}">
      </div>
    `;

    const bindGroup = (attrName, camelKey, doneArrKey) => {
      container.querySelectorAll(`[data-${attrName}]`).forEach(el => {
        el.addEventListener('click', () => {
          unlockAudioContext();
          const idx = parseInt(el.dataset[camelKey], 10);
          if (!log[doneArrKey]) log[doneArrKey] = [];
          log[doneArrKey][idx] = !log[doneArrKey][idx];
          const isDone = log[doneArrKey][idx];
          el.classList.toggle('done', isDone);
          const sq = el.querySelector('.check-square');
          if (sq) sq.innerHTML = isDone ? '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : '';
          saveState();
          renderDayStrip();
        });
      });
    };

    bindGroup('chk-warmup', 'chkWarmup', 'warmupDone');
    bindGroup('chk-main', 'chkMain', 'miniMobilityDone');
    bindGroup('chk-cooldown', 'chkCooldown', 'cooldownDone');

    const noteInp = document.getElementById('input-session-note');
    if (noteInp) {
      noteInp.addEventListener('input', () => {
        log.sessionNote = noteInp.value;
        saveState();
      });
    }
  }

  /* ==========================================================================
     Rest Day View
     ========================================================================== */

  function renderRestSession(container, log) {
    container.innerHTML = `
      <div style="display: flex; flex-direction: column; gap: var(--space-4);">
        <p style="font-size: 14px; color: var(--text-muted);">
          Rest and recovery. Hydrate, prioritize 8+ hours sleep, and take an easy walk.
        </p>

        <input type="text" id="input-session-note" class="input-exercise-note" placeholder="Daily note..." value="${log.sessionNote || ''}">
      </div>
    `;

    const noteInp = document.getElementById('input-session-note');
    if (noteInp) {
      noteInp.addEventListener('input', () => {
        log.sessionNote = noteInp.value;
        saveState();
      });
    }
  }

  /* ==========================================================================
     Strength Workout Session View (3-Tap Logging, Single Weight Entry)
     ========================================================================== */

  function renderStrengthSession(container, template, log, effectiveMain) {
    const sessionId = template.id;

    // 1. Warmup collapsed row
    const warmupItems = template.warmup || [];
    const isWarmupOpen = !!state.uiOpen[sessionId]?.warmup;
    const warmupHtml = warmupItems.length > 0 ? `
      <div class="collapsible-row ${isWarmupOpen ? 'open' : ''}" id="row-warmup">
        <div class="collapsible-row-header" role="button" tabindex="0">
          <span>Warm-up · ${Math.max(5, warmupItems.length)} min</span>
          <svg class="chevron-icon" viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6"/></svg>
        </div>
        <div class="collapsible-row-body">
          ${warmupItems.map((item, idx) => {
            const checked = log.warmupDone && log.warmupDone[idx];
            return `
              <div class="check-item ${checked ? 'done' : ''}" data-warmup-idx="${idx}">
                <div class="check-square">
                  ${checked ? '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
                </div>
                <span>${formatDrillItemText(item)}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    ` : '';

    // 2. Exercises list
    const exercisesHtml = effectiveMain.map((item, exIdx) => {
      const exId = item.exerciseId;
      const lib = state.data.library[exId] || {};
      const exLog = log.exercises.find(e => e.exerciseId === exId) || {
        exerciseId: exId,
        weightKg: lib.lastWeightKg || null,
        sets: [],
        note: ''
      };

      // Weight value
      const weightVal = exLog.weightKg !== null && exLog.weightKg !== undefined ? exLog.weightKg : (lib.lastWeightKg || '');
      const sets = exLog.sets || [];

      // Tip & Alternatives (item-level or library-level)
      const tipText = item.tip !== undefined && item.tip !== '' ? item.tip : (lib.tip || '');
      const rawAltIdsOrNames = Array.isArray(item.alternatives) && item.alternatives.length > 0
        ? item.alternatives
        : (lib.alternatives || []);
      const alts = rawAltIdsOrNames.map(altRef => {
        if (state.data.library[altRef]) return state.data.library[altRef];
        const byName = Object.values(state.data.library).find(l => l.name && l.name.toLowerCase() === String(altRef).toLowerCase());
        if (byName) return byName;
        return { id: String(altRef), name: String(altRef) };
      }).filter(Boolean);

      // Pinned note
      const pinnedNote = lib.pinnedNote || '';
      const isDrawerOpen = !!state.uiOpen[sessionId]?.drawer?.[exId];

      return `
        <div class="exercise-block" data-exercise-id="${exId}">
          <!-- Header line -->
          <div class="exercise-header-line">
            <div class="exercise-title-group">
              <span class="exercise-name">${item.name || item.exercise || lib.name || exId}</span>
              <button class="btn-info-pop ${isDrawerOpen ? 'active' : ''}" data-drawer-toggle="${exId}" title="Coaching cue & alternatives">i</button>
            </div>
            <span class="exercise-target">${formatExerciseSummaryLine(item)}</span>
          </div>

          <!-- Pinned Note (if exists) -->
          ${pinnedNote ? `
            <div class="pinned-note-banner">
              <span>📌 ${pinnedNote}</span>
              <button class="btn-dismiss-note" data-dismiss-note="${exId}">×</button>
            </div>
          ` : ''}

          <!-- Drawer (Tip + Alternatives) -->
          <div class="exercise-drawer ${isDrawerOpen ? 'open' : ''}" id="drawer-${exId}">
            ${tipText ? `<p class="exercise-tip-text">"${tipText}"</p>` : ''}
            ${alts.length > 0 ? `
              <div class="alternatives-row">
                <span style="font-size: 11px; text-transform: uppercase; color: var(--text-dim);">Alts:</span>
                ${alts.map(alt => `
                  <button class="btn-swap-alt" data-swap-to="${alt.id}">${alt.name}</button>
                `).join('')}
              </div>
            ` : ''}
          </div>

          <!-- Weight Bar (Plain numeric input, fills all sets) -->
          <div class="exercise-weight-bar">
            <div class="weight-input-wrap">
              <input type="text" class="input-main-weight" inputmode="decimal" placeholder="${lib.lastWeightKg || '0'}" value="${weightVal}" data-exercise-id="${exId}">
              <span class="weight-unit-label">kg</span>
            </div>
          </div>

          <!-- Sets Table -->
          <div class="set-list">
            <div class="set-header-row">
              <span>Set</span>
              <span>kg</span>
              <span>Reps</span>
              <span>✓</span>
            </div>
            ${sets.map((s, sIdx) => {
              const isOverridden = s.kg !== null && s.kg !== undefined && s.kg !== exLog.weightKg;
              const displayKg = s.kg !== null && s.kg !== undefined ? s.kg : (weightVal || '—');
              return `
                <div class="set-row">
                  <span class="set-idx">${sIdx + 1}</span>
                  <span class="set-weight-tap ${isOverridden ? 'overridden' : ''}" data-override-set="${sIdx}" data-exercise-id="${exId}" title="Tap to override weight for this set only">
                    ${displayKg} kg
                  </span>
                  <input type="number" class="set-reps-input" inputmode="numeric" placeholder="${item.repMax || 10}" value="${s.reps !== null && s.reps !== undefined ? s.reps : ''}" data-set-idx="${sIdx}" data-exercise-id="${exId}">
                  <button class="btn-set-check ${s.done ? 'done' : ''}" data-set-idx="${sIdx}" data-exercise-id="${exId}" data-rest="${item.restSec || 90}">
                    <div class="set-check-box">
                      ${s.done ? '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
                    </div>
                  </button>
                </div>
              `;
            }).join('')}
          </div>

          <!-- Set Controls -->
          <div class="set-controls-row">
            <div class="set-controls-left">
              <button class="set-btn-link" data-add-set="${exId}">+ Set</button>
              ${sets.length > 1 ? `<button class="set-btn-link" data-remove-set="${exId}">- Remove set</button>` : ''}
            </div>
            <button class="set-btn-link" data-toggle-note="${exId}">+ Note</button>
          </div>

          <!-- Exercise Note Line -->
          <div class="exercise-note-line ${(exLog.note || pinnedNote) ? 'open' : ''}">
            <input type="text" class="input-exercise-note" placeholder="Exercise note..." value="${exLog.note || ''}" data-exercise-id="${exId}">
            <label class="pin-note-label">
              <input type="checkbox" ${pinnedNote ? 'checked' : ''} data-pin-note="${exId}">
              <span>Pin next time</span>
            </label>
          </div>

          <!-- In-Session Edit Box (Visible when Edit header button is toggled) -->
          <div class="in-session-edit-box ${state.inSessionEditMode ? 'open' : ''}">
            <div style="display: flex; gap: var(--space-2); align-items: center;">
              <input type="text" class="input-quick-add" placeholder="Replace exercise..." data-typeahead-replace="${exId}">
              <button class="btn-action-text" data-remove-exercise="${exId}" style="color: var(--accent);">Remove</button>
            </div>
            <div id="typeahead-results-${exId}" class="typeahead-results" style="display: none;"></div>

            <div class="edit-scope-toggle">
              <label style="display: flex; align-items: center; gap: 4px; cursor: pointer;">
                <input type="checkbox" checked data-just-today="${exId}">
                <span>Just today (do not change template)</span>
              </label>
              <button class="set-btn-link" data-jump-template="${template.id}">Edit template ↗</button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    // 3. Cooldown collapsed row
    const cooldownItems = template.cooldown || [];
    const isCooldownOpen = !!state.uiOpen[sessionId]?.cooldown;
    const cooldownHtml = cooldownItems.length > 0 ? `
      <div class="collapsible-row ${isCooldownOpen ? 'open' : ''}" id="row-cooldown" style="margin-top: var(--space-3);">
        <div class="collapsible-row-header" role="button" tabindex="0">
          <span>Cooldown · ${Math.max(3, cooldownItems.length)} min</span>
          <svg class="chevron-icon" viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6"/></svg>
        </div>
        <div class="collapsible-row-body">
          ${cooldownItems.map((item, idx) => {
            const checked = log.cooldownDone && log.cooldownDone[idx];
            return `
              <div class="check-item ${checked ? 'done' : ''}" data-cooldown-idx="${idx}">
                <div class="check-square">
                  ${checked ? '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
                </div>
                <span>${formatDrillItemText(item)}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    ` : '';

    container.innerHTML = `
      ${warmupHtml}
      <div class="exercises-container">${exercisesHtml}</div>
      ${cooldownHtml}

      <!-- Daily Feeling, Sleep, and Free Note -->
      <div style="margin-top: var(--space-5); padding-top: var(--space-3); border-top: 1px solid var(--line-hairline); display: flex; flex-direction: column; gap: var(--space-3);">
        <div style="display: flex; align-items: center; justify-content: space-between;">
          <span style="font-size: 12px; font-weight: 700; text-transform: uppercase; color: var(--text-muted);">How do I feel?</span>
          <div style="display: flex; gap: 4px;">
            ${[1, 2, 3, 4, 5].map(f => `
              <button class="btn-action-text btn-feel ${log.feeling === f ? 'active' : ''}" data-feeling="${f}">${f}</button>
            `).join('')}
          </div>
        </div>

        <div style="display: flex; align-items: center; justify-content: space-between;">
          <span style="font-size: 12px; font-weight: 700; text-transform: uppercase; color: var(--text-muted);">Sleep (hrs)</span>
          <input type="number" id="input-sleep" step="0.5" class="set-reps-input" style="width: 80px;" placeholder="8.0" value="${log.sleepHours || ''}">
        </div>

        <input type="text" id="input-session-note" class="input-exercise-note" placeholder="Session note..." value="${log.sessionNote || ''}">
      </div>
    `;

    // Wire Warm-up toggle & in-place checks (No folding back!)
    const warmupRow = document.getElementById('row-warmup');
    if (warmupRow) {
      warmupRow.querySelector('.collapsible-row-header').addEventListener('click', () => {
        warmupRow.classList.toggle('open');
        state.uiOpen[sessionId] = state.uiOpen[sessionId] || {};
        state.uiOpen[sessionId].warmup = warmupRow.classList.contains('open');
      });
      warmupRow.querySelectorAll('[data-warmup-idx]').forEach(it => {
        it.addEventListener('click', () => {
          unlockAudioContext();
          const idx = parseInt(it.dataset.warmupIdx, 10);
          if (!log.warmupDone) log.warmupDone = [];
          log.warmupDone[idx] = !log.warmupDone[idx];
          const isDone = log.warmupDone[idx];
          it.classList.toggle('done', isDone);
          const square = it.querySelector('.check-square');
          if (square) {
            square.innerHTML = isDone ? '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : '';
          }
          saveState();
          renderDayStrip();
        });
      });
    }

    // Wire Cooldown toggle & in-place checks (No folding back!)
    const cooldownRow = document.getElementById('row-cooldown');
    if (cooldownRow) {
      cooldownRow.querySelector('.collapsible-row-header').addEventListener('click', () => {
        cooldownRow.classList.toggle('open');
        state.uiOpen[sessionId] = state.uiOpen[sessionId] || {};
        state.uiOpen[sessionId].cooldown = cooldownRow.classList.contains('open');
      });
      cooldownRow.querySelectorAll('[data-cooldown-idx]').forEach(it => {
        it.addEventListener('click', () => {
          unlockAudioContext();
          const idx = parseInt(it.dataset.cooldownIdx, 10);
          if (!log.cooldownDone) log.cooldownDone = [];
          log.cooldownDone[idx] = !log.cooldownDone[idx];
          const isDone = log.cooldownDone[idx];
          it.classList.toggle('done', isDone);
          const square = it.querySelector('.check-square');
          if (square) {
            square.innerHTML = isDone ? '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : '';
          }
          saveState();
          renderDayStrip();
        });
      });
    }

    // Wire Exercise Block Interactions
    container.querySelectorAll('.exercise-block').forEach(block => {
      const exId = block.dataset.exerciseId;
      const exLog = log.exercises.find(e => e.exerciseId === exId);
      if (!exLog) return;

      // "i" info drawer toggle
      const btnDrawer = block.querySelector('[data-drawer-toggle]');
      const drawer = block.querySelector(`#drawer-${exId}`);
      if (btnDrawer && drawer) {
        btnDrawer.addEventListener('click', () => {
          drawer.classList.toggle('open');
          btnDrawer.classList.toggle('active');
          state.uiOpen[sessionId] = state.uiOpen[sessionId] || {};
          state.uiOpen[sessionId].drawer = state.uiOpen[sessionId].drawer || {};
          state.uiOpen[sessionId].drawer[exId] = drawer.classList.contains('open');
        });
      }

      // Alternative swap in
      block.querySelectorAll('[data-swap-to]').forEach(altBtn => {
        altBtn.addEventListener('click', () => {
          unlockAudioContext();
          const newAltId = altBtn.dataset.swapTo;
          const newLib = state.data.library[newAltId];
          if (newLib) {
            exLog.exerciseId = newAltId;
            exLog.name = newLib.name;
            exLog.weightKg = newLib.lastWeightKg || exLog.weightKg;
            saveState();
            renderSessionView();
          }
        });
      });

      // Dismiss pinned note
      const dismissBtn = block.querySelector('[data-dismiss-note]');
      if (dismissBtn) {
        dismissBtn.addEventListener('click', () => {
          if (state.data.library[exId]) {
            state.data.library[exId].pinnedNote = '';
            saveState();
            renderSessionView();
          }
        });
      }

      // Main weight input (fills all sets automatically, updates in-place)
      const weightInput = block.querySelector('.input-main-weight');
      if (weightInput) {
        weightInput.addEventListener('change', () => {
          const val = parseFloat(weightInput.value.replace(',', '.'));
          const kg = isNaN(val) ? null : val;
          exLog.weightKg = kg;
          if (state.data.library[exId]) {
            state.data.library[exId].lastWeightKg = kg;
          }
          // Update all sets that don't have an individual override
          exLog.sets.forEach(s => {
            s.kg = kg;
          });
          block.querySelectorAll('.set-weight-tap').forEach(span => {
            span.textContent = `${kg !== null && kg !== undefined ? kg : '—'} kg`;
            span.classList.remove('overridden');
          });
          saveState();
        });
      }

      // Set individual weight override
      block.querySelectorAll('[data-override-set]').forEach(overrideSpan => {
        overrideSpan.addEventListener('click', () => {
          const sIdx = parseInt(overrideSpan.dataset.overrideSet, 10);
          const currentKg = exLog.sets[sIdx]?.kg || exLog.weightKg || 0;
          const entered = prompt(`Set ${sIdx + 1} weight override (kg):`, currentKg);
          if (entered !== null) {
            const parsed = parseFloat(entered.replace(',', '.'));
            if (!isNaN(parsed)) {
              exLog.sets[sIdx].kg = parsed;
              overrideSpan.textContent = `${parsed} kg`;
              overrideSpan.classList.add('overridden');
              saveState();
            }
          }
        });
      });

      // Set reps inputs
      block.querySelectorAll('.set-reps-input').forEach(repsInput => {
        repsInput.addEventListener('change', () => {
          const sIdx = parseInt(repsInput.dataset.setIdx, 10);
          const val = parseInt(repsInput.value, 10);
          if (exLog.sets[sIdx]) {
            exLog.sets[sIdx].reps = isNaN(val) ? null : val;
            saveState();
          }
        });
      });

      // Set Done checkmark (In-place update, auto-starts workout, starts Rest Timer!)
      block.querySelectorAll('.btn-set-check').forEach(checkBtn => {
        checkBtn.addEventListener('click', () => {
          unlockAudioContext();
          const sIdx = parseInt(checkBtn.dataset.setIdx, 10);
          const restSec = parseInt(checkBtn.dataset.rest, 10) || 90;
          const s = exLog.sets[sIdx];
          if (!s) return;

          // Auto-start workout if planned
          if (log.status === 'planned') {
            log.status = 'in_progress';
            log.startedAt = new Date().toISOString();
            startElapsedTimer(log.startedAt);
            const timerBadge = document.getElementById('session-elapsed-timer');
            if (!timerBadge) {
              const actGroup = document.querySelector('.session-actions-row .session-action-group:last-child');
              if (actGroup) {
                const b = document.createElement('span');
                b.id = 'session-elapsed-timer';
                b.className = 'elapsed-timer-badge';
                b.textContent = '⏱ 00:00';
                actGroup.insertBefore(b, actGroup.firstChild);
              }
            }
            const startWrap = document.querySelector('.session-start-wrap');
            if (startWrap) startWrap.remove();
          }

          const wasDone = s.done;
          s.done = !wasDone;

          // If weight/reps empty, fill defaults
          if (s.kg === null || s.kg === undefined) s.kg = exLog.weightKg;
          if (s.reps === null || s.reps === undefined) s.reps = item.repMax || 10;

          // In-place UI update
          checkBtn.classList.toggle('done', s.done);
          const box = checkBtn.querySelector('.set-check-box');
          if (box) {
            box.innerHTML = s.done ? '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : '';
          }

          // If marked done, launch rest timer
          if (!wasDone) {
            startRestTimer(restSec);
          }

          saveState();
          renderDayStrip();
        });
      });

      // Add Set / Remove Set
      const addSetBtn = block.querySelector('[data-add-set]');
      if (addSetBtn) {
        addSetBtn.addEventListener('click', () => {
          unlockAudioContext();
          const lastSet = exLog.sets[exLog.sets.length - 1];
          exLog.sets.push({
            kg: exLog.weightKg,
            reps: lastSet?.reps || 8,
            done: false
          });
          saveState();
          renderSessionView();
        });
      }

      const removeSetBtn = block.querySelector('[data-remove-set]');
      if (removeSetBtn) {
        removeSetBtn.addEventListener('click', () => {
          unlockAudioContext();
          if (exLog.sets.length > 1) {
            exLog.sets.pop();
            saveState();
            renderSessionView();
          }
        });
      }

      // Exercise note toggle & input
      const toggleNoteBtn = block.querySelector('[data-toggle-note]');
      const noteLineEl = block.querySelector('.exercise-note-line');
      const exNoteInput = block.querySelector('.input-exercise-note');
      if (toggleNoteBtn && noteLineEl) {
        toggleNoteBtn.addEventListener('click', () => {
          noteLineEl.classList.add('open');
          if (exNoteInput) exNoteInput.focus();
        });
      }
      if (exNoteInput) {
        exNoteInput.addEventListener('input', () => {
          exLog.note = exNoteInput.value;
          saveState();
        });
      }

      // Pin note toggle
      const pinToggle = block.querySelector('[data-pin-note]');
      if (pinToggle) {
        pinToggle.addEventListener('change', () => {
          if (state.data.library[exId]) {
            state.data.library[exId].pinnedNote = pinToggle.checked ? (exLog.note || 'Focus on form') : '';
            saveState();
          }
        });
      }

      // In-session typeahead replace
      const replaceInp = block.querySelector('[data-typeahead-replace]');
      const resultsDiv = block.querySelector(`#typeahead-results-${exId}`);
      if (replaceInp && resultsDiv) {
        replaceInp.addEventListener('input', () => {
          const query = replaceInp.value.trim().toLowerCase();
          if (!query) {
            resultsDiv.style.display = 'none';
            return;
          }

          const matches = Object.values(state.data.library).filter(item => {
            return item.name && item.name.toLowerCase().includes(query);
          }).slice(0, 6);

          let html = matches.map(m => `
            <div class="typeahead-item" data-choose-lib="${m.id}">${m.name}</div>
          `).join('');

          html = `<div class="typeahead-item" data-choose-custom="${replaceInp.value}">Add "${replaceInp.value}"</div>` + html;

          resultsDiv.innerHTML = html;
          resultsDiv.style.display = 'flex';

          resultsDiv.querySelectorAll('[data-choose-lib]').forEach(itemEl => {
            itemEl.addEventListener('click', () => {
              const targetId = itemEl.dataset.chooseLib;
              applyExerciseReplacement(exId, targetId, template.id, block);
            });
          });

          resultsDiv.querySelectorAll('[data-choose-custom]').forEach(itemEl => {
            itemEl.addEventListener('click', () => {
              const customName = itemEl.dataset.chooseCustom;
              const slug = 'custom-' + customName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
              state.data.library[slug] = {
                id: slug,
                name: customName,
                tip: '',
                defaultSets: 3,
                repMin: 8,
                repMax: 12,
                repRange: '8–12',
                restSec: 90,
                lastWeightKg: null,
                pinnedNote: '',
                alternatives: []
              };
              applyExerciseReplacement(exId, slug, template.id, block);
            });
          });
        });
      }

      // In-session remove exercise
      const removeExBtn = block.querySelector('[data-remove-exercise]');
      if (removeExBtn) {
        removeExBtn.addEventListener('click', () => {
          const justToday = block.querySelector(`[data-just-today="${exId}"]`)?.checked ?? true;
          if (justToday) {
            state.sessionOverridesToday[exId] = { removed: true };
          } else {
            // Remove permanently from template
            template.main = template.main.filter(m => m.exerciseId !== exId);
            saveState();
          }
          log.exercises = log.exercises.filter(e => e.exerciseId !== exId);
          saveState();
          renderSessionView();
        });
      }

      // In-session jump to template
      const jumpTemplateBtn = block.querySelector('[data-jump-template]');
      if (jumpTemplateBtn) {
        jumpTemplateBtn.addEventListener('click', () => {
          openTemplateEditor(template.id);
        });
      }
    });

    // Feeling pills
    container.querySelectorAll('.btn-feel').forEach(btn => {
      btn.addEventListener('click', () => {
        unlockAudioContext();
        log.feeling = parseInt(btn.dataset.feeling, 10);
        saveState();
        renderSessionView();
      });
    });

    // Sleep input
    const sleepInp = document.getElementById('input-sleep');
    if (sleepInp) {
      sleepInp.addEventListener('input', () => {
        log.sleepHours = sleepInp.value;
        saveState();
      });
    }

    // Session note input
    const noteInp = document.getElementById('input-session-note');
    if (noteInp) {
      noteInp.addEventListener('input', () => {
        log.sessionNote = noteInp.value;
        saveState();
      });
    }
  }

  function applyExerciseReplacement(origExId, newExId, templateId, block) {
    const justToday = block.querySelector(`[data-just-today="${origExId}"]`)?.checked ?? true;
    const newLib = state.data.library[newExId];
    if (!newLib) return;

    if (justToday) {
      state.sessionOverridesToday[origExId] = {
        exerciseId: newExId,
        name: newLib.name,
        sets: newLib.defaultSets || 3,
        repMin: newLib.repMin || 8,
        repMax: newLib.repMax || 12,
        restSec: newLib.restSec || 90
      };
    } else {
      const template = state.data.templates[templateId];
      if (template && template.main) {
        const item = template.main.find(m => m.exerciseId === origExId);
        if (item) {
          item.exerciseId = newExId;
          item.name = newLib.name;
          item.sets = newLib.defaultSets || item.sets;
          item.repMin = newLib.repMin || item.repMin;
          item.repMax = newLib.repMax || item.repMax;
          item.restSec = newLib.restSec || item.restSec;
        }
      }
    }

    // Update log
    const log = getOrCreateLog(state.currentIsoWeek, state.selectedDayIndex, templateId);
    const exLog = log.exercises.find(e => e.exerciseId === origExId);
    if (exLog) {
      exLog.exerciseId = newExId;
      exLog.name = newLib.name;
      exLog.weightKg = newLib.lastWeightKg || exLog.weightKg;
    }

    saveState();
    renderSessionView();
  }

  function checkEligibleForWeightBump(exerciseId, targetRepMax) {
    if (!targetRepMax || targetRepMax <= 0) return false;
    const logKeys = Object.keys(state.data.logs || {}).sort().reverse();

    for (const k of logKeys) {
      const log = state.data.logs[k];
      if (!log || !log.exercises) continue;
      const ex = log.exercises.find(e => e.exerciseId === exerciseId);
      if (ex && ex.sets && ex.sets.length > 0) {
        const doneSets = ex.sets.filter(s => s.done);
        if (doneSets.length >= 3 && doneSets.every(s => Number(s.reps) >= targetRepMax)) {
          return true;
        }
        return false;
      }
    }
    return false;
  }

  function formatRestTime(seconds) {
    if (!seconds || seconds <= 0) return 'None';
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    if (s === 0) return `${m} min`;
    if (m === 0) return `${s}s`;
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  /* ==========================================================================
     Reschedule Engine (One-Tap Bottom Sheet, "Just this week" Toggle, Undo Toast)
     ========================================================================== */

  function openRescheduleSheet(sourceSessionId) {
    const sheet = document.getElementById('sheet-reschedule');
    const list = document.getElementById('reschedule-days-list');
    const chkThisWeek = document.getElementById('chk-reschedule-this-week');
    if (!sheet || !list) return;

    if (chkThisWeek) chkThisWeek.checked = true;

    const schedule = getWeekSchedule(state.currentIsoWeek);
    const weekDates = getWeekDates(state.currentIsoWeek);

    list.innerHTML = schedule.map((sessId, dayIdx) => {
      const isCurrent = (dayIdx === state.selectedDayIndex);
      const isMuayThai = isMuayThaiSession(sessId);
      const occupantTemplate = state.data.templates[sessId] || { title: 'Rest', name: 'Rest' };
      const date = weekDates[dayIdx];
      const occTitle = occupantTemplate.title || occupantTemplate.shortTitle || occupantTemplate.name || 'Rest';

      // Check if day is adjacent to any Muay Thai day in current schedule
      const prevIsMT = dayIdx > 0 && isMuayThaiSession(schedule[dayIdx - 1]);
      const nextIsMT = dayIdx < 6 && isMuayThaiSession(schedule[dayIdx + 1]);
      const isAdjacentToMT = prevIsMT || nextIsMT;
      const isStrength = getSessionType(sessId) === 'strength';

      return `
        <div class="reschedule-day-row ${isMuayThai ? 'locked' : ''} ${isCurrent ? 'current' : ''}" data-target-day="${dayIdx}">
          <div>
            <strong>${DAY_NAMES[dayIdx]}</strong> (${date.getDate()} ${date.toLocaleString('en-US', { month: 'short' })})
            ${isAdjacentToMT && isStrength ? '<span class="day-heavy-dot"></span>' : ''}
          </div>
          <span style="font-size: 13px; color: var(--text-muted);">${occTitle}</span>
        </div>
      `;
    }).join('');

    sheet.classList.add('open');
    document.body.style.overflow = 'hidden';

    list.querySelectorAll('.reschedule-day-row:not(.locked)').forEach(row => {
      row.addEventListener('click', () => {
        unlockAudioContext();
        const targetDay = parseInt(row.dataset.targetDay, 10);
        if (targetDay === state.selectedDayIndex) {
          closeRescheduleSheet();
          return;
        }

        const sourceDay = state.selectedDayIndex;
        const targetSessionId = schedule[targetDay];
        const justThisWeek = chkThisWeek ? chkThisWeek.checked : true;
        const variant = getWeekVariant(state.currentIsoWeek);

        if (justThisWeek) {
          // Per-week override move
          if (!state.data.weeks[state.currentIsoWeek]) {
            state.data.weeks[state.currentIsoWeek] = {
              id: state.currentIsoWeek,
              planVariant: variant,
              moves: {}
            };
          }
          const moves = state.data.weeks[state.currentIsoWeek].moves || {};
          const prevMovesSnapshot = JSON.parse(JSON.stringify(moves));

          moves[sourceSessionId] = targetDay;
          moves[targetSessionId] = sourceDay;
          state.data.weeks[state.currentIsoWeek].moves = moves;

          closeRescheduleSheet();
          saveState();
          selectDay(targetDay);

          showToast(`Moved to ${DAY_NAMES[targetDay]} (this week)`, () => {
            state.data.weeks[state.currentIsoWeek].moves = prevMovesSnapshot;
            saveState();
            selectDay(sourceDay);
          });
        } else {
          // Permanent swap in schedules[variant]
          if (!state.data.schedules) {
            state.data.schedules = { '3-day': [...schedule], '2-day': [...schedule] };
          }
          const baseArr = getBaseScheduleArray(variant);
          const prevScheduleSnapshot = [...baseArr];
          const weekEntry = state.data.weeks[state.currentIsoWeek];
          const prevMovesSnapshot = weekEntry?.moves ? JSON.parse(JSON.stringify(weekEntry.moves)) : null;

          baseArr[sourceDay] = targetSessionId;
          baseArr[targetDay] = sourceSessionId;
          state.data.schedules[variant] = baseArr;

          if (weekEntry && weekEntry.moves) {
            delete weekEntry.moves[sourceSessionId];
            delete weekEntry.moves[targetSessionId];
          }

          closeRescheduleSheet();
          saveState();
          selectDay(targetDay);

          showToast(`Swapped ${DAY_SHORT[sourceDay]} & ${DAY_SHORT[targetDay]} in ${variant} plan`, () => {
            state.data.schedules[variant] = prevScheduleSnapshot;
            if (weekEntry && prevMovesSnapshot) {
              weekEntry.moves = prevMovesSnapshot;
            }
            saveState();
            selectDay(sourceDay);
          });
        }
      });
    });
  }

  function closeRescheduleSheet() {
    const sheet = document.getElementById('sheet-reschedule');
    if (sheet) sheet.classList.remove('open');
    document.body.style.overflow = '';
  }

  /* ==========================================================================
     Templates Tab: Sessions View, Week View & Full Session Editor
     ========================================================================== */

  function formatSessionScheduledDaysText(sessionId) {
    const s3 = getBaseScheduleArray('3-day');
    const s2 = getBaseScheduleArray('2-day');
    const days3 = [];
    const days2 = [];
    s3.forEach((id, idx) => { if (id === sessionId) days3.push(DAY_SHORT[idx]); });
    s2.forEach((id, idx) => { if (id === sessionId) days2.push(DAY_SHORT[idx]); });

    const str3 = days3.join(', ');
    const str2 = days2.join(', ');
    if (str3 && str2) {
      if (str3 === str2) return str3;
      return `${str3} · 2-day: ${str2}`;
    }
    if (str3) return `${str3} (3-day)`;
    if (str2) return `2-day: ${str2}`;
    return 'Not scheduled';
  }

  function updateActiveProgramLabel() {
    const lbl = document.getElementById('label-active-program-name');
    if (!lbl) return;
    const activeProg = StorageService.getActiveProgram(state.data);
    lbl.textContent = activeProg?.name || 'Default program';
  }

  function setTemplatesViewMode(mode) {
    state.templatesViewMode = (mode === 'week') ? 'week' : 'sessions';
    const topBar = document.getElementById('templates-top-bar');
    const indexView = document.getElementById('templates-index-view');
    const weekView = document.getElementById('templates-week-view');
    const editorView = document.getElementById('template-editor-view');
    const btnSessions = document.getElementById('btn-tpl-mode-sessions');
    const btnWeek = document.getElementById('btn-tpl-mode-week');

    if (topBar) topBar.style.display = 'flex';
    if (editorView) editorView.classList.remove('open');
    updateActiveProgramLabel();

    if (btnSessions && btnWeek) {
      btnSessions.classList.toggle('active', state.templatesViewMode === 'sessions');
      btnSessions.setAttribute('aria-selected', state.templatesViewMode === 'sessions' ? 'true' : 'false');
      btnWeek.classList.toggle('active', state.templatesViewMode === 'week');
      btnWeek.setAttribute('aria-selected', state.templatesViewMode === 'week' ? 'true' : 'false');
    }

    if (state.templatesViewMode === 'week') {
      if (indexView) indexView.style.display = 'none';
      if (weekView) weekView.style.display = 'block';
      renderTemplatesWeekView();
    } else {
      if (weekView) weekView.style.display = 'none';
      if (indexView) indexView.style.display = 'block';
      renderTemplatesList();
    }
  }

  function renderTemplatesList() {
    const container = document.getElementById('templates-list-container');
    if (!container) return;

    updateActiveProgramLabel();
    const topBar = document.getElementById('templates-top-bar');
    if (topBar) topBar.style.display = 'flex';
    const weekView = document.getElementById('templates-week-view');
    const indexView = document.getElementById('templates-index-view');
    const editorView = document.getElementById('template-editor-view');
    if (editorView) editorView.classList.remove('open');

    if (state.templatesViewMode === 'week') {
      if (indexView) indexView.style.display = 'none';
      if (weekView) weekView.style.display = 'block';
      renderTemplatesWeekView();
      return;
    }

    if (weekView) weekView.style.display = 'none';
    if (indexView) indexView.style.display = 'block';

    const allTemplates = Object.values(state.data.templates || {}).filter(t => t && t.id !== 'rest' && getSessionType(t) !== 'rest');
    const typeOrder = { strength: 1, muay_thai: 2, cardio: 3, mobility: 4, other: 5 };
    allTemplates.sort((a, b) => {
      const ta = typeOrder[getSessionType(a)] || 9;
      const tb = typeOrder[getSessionType(b)] || 9;
      if (ta !== tb) return ta - tb;
      return String(a.title || a.name || a.id).localeCompare(String(b.title || b.name || b.id));
    });

    container.innerHTML = allTemplates.map(t => {
      const id = t.id;
      const type = getSessionType(t);
      const typeLabel = getSessionTypeLabel(type);
      const daysText = formatSessionScheduledDaysText(id);
      const title = t.title || t.shortTitle || t.name || id;
      return `
        <div class="template-row-item" data-template-id="${id}">
          <div class="template-row-main">
            <span class="template-item-title">${title}</span>
            <span class="template-item-sub">${typeLabel} · ${daysText}</span>
          </div>
          <span class="template-item-meta">›</span>
        </div>
      `;
    }).join('');

    container.querySelectorAll('.template-row-item').forEach(item => {
      item.addEventListener('click', () => {
        unlockAudioContext();
        openTemplateEditor(item.dataset.templateId);
      });
    });
  }

  function renderTemplatesWeekView() {
    const listEl = document.getElementById('templates-week-list');
    if (!listEl) return;

    const defaultSplit = getDefaultPlanVariant();
    const btnDef3 = document.getElementById('btn-default-split-3day');
    const btnDef2 = document.getElementById('btn-default-split-2day');
    if (btnDef3 && btnDef2) {
      btnDef3.classList.toggle('active', defaultSplit === '3-day');
      btnDef3.setAttribute('aria-checked', defaultSplit === '3-day' ? 'true' : 'false');
      btnDef2.classList.toggle('active', defaultSplit === '2-day');
      btnDef2.setAttribute('aria-checked', defaultSplit === '2-day' ? 'true' : 'false');
    }

    const variant = state.templatesWeekVariant || '3-day';
    const btn3 = document.getElementById('btn-tpl-week-3day');
    const btn2 = document.getElementById('btn-tpl-week-2day');
    if (btn3 && btn2) {
      btn3.classList.toggle('active', variant === '3-day');
      btn3.setAttribute('aria-checked', variant === '3-day' ? 'true' : 'false');
      btn2.classList.toggle('active', variant === '2-day');
      btn2.setAttribute('aria-checked', variant === '2-day' ? 'true' : 'false');
    }

    const sched = getBaseScheduleArray(variant);
    listEl.innerHTML = DAY_NAMES.map((dayName, dayIdx) => {
      const sessId = sched[dayIdx] || 'rest';
      const tpl = state.data.templates[sessId];
      const sessTitle = (sessId === 'rest' || !tpl) ? 'Rest' : (tpl.title || tpl.shortTitle || tpl.name || sessId);
      const typeLabel = (sessId === 'rest' || !tpl) ? 'Rest' : getSessionTypeLabel(getSessionType(tpl));
      return `
        <div class="template-row-item" data-week-day-idx="${dayIdx}">
          <div class="template-row-main">
            <span class="template-item-title">${dayName}</span>
            <span class="template-item-sub">${sessTitle} · ${typeLabel}</span>
          </div>
          <span class="template-item-meta">${sessTitle} ›</span>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-week-day-idx]').forEach(row => {
      row.addEventListener('click', () => {
        unlockAudioContext();
        const dayIdx = parseInt(row.dataset.weekDayIdx, 10);
        openPickDaySessionSheet(variant, dayIdx);
      });
    });
  }

  function openPickDaySessionSheet(variant, dayIdx) {
    const sheet = document.getElementById('sheet-pick-day-session');
    const titleEl = document.getElementById('pick-day-session-title');
    const listEl = document.getElementById('pick-day-session-list');
    const btnClose = document.getElementById('btn-close-pick-day-session');
    if (!sheet || !listEl) return;

    const sched = getBaseScheduleArray(variant);
    const currentId = sched[dayIdx] || 'rest';
    if (titleEl) titleEl.textContent = `${DAY_NAMES[dayIdx]} (${variant})`;

    const groups = [
      { type: 'strength', label: 'Strength' },
      { type: 'muay_thai', label: 'Muay Thai' },
      { type: 'cardio', label: 'Cardio' },
      { type: 'mobility', label: 'Mobility' },
      { type: 'other', label: 'Other' }
    ];

    let html = '';
    groups.forEach(g => {
      const matching = Object.values(state.data.templates || {}).filter(t => t && t.id !== 'rest' && getSessionType(t) === g.type);
      if (matching.length === 0) return;
      html += `<div class="pick-group-label">${g.label}</div>`;
      matching.forEach(t => {
        const tTitle = t.title || t.shortTitle || t.name || t.id;
        const isCurrent = (t.id === currentId);
        html += `
          <div class="pick-session-row ${isCurrent ? 'active' : ''}" data-pick-session-id="${t.id}">
            <strong>${tTitle}</strong>
            <span style="font-size: 12px; color: var(--text-muted);">${t.subtitle || g.label}${isCurrent ? ' ✓' : ''}</span>
          </div>
        `;
      });
    });

    html += `<div class="pick-group-label">Recovery</div>`;
    html += `
      <div class="pick-session-row ${currentId === 'rest' ? 'active' : ''}" data-pick-session-id="rest">
        <strong>Rest</strong>
        <span style="font-size: 12px; color: var(--text-muted);">Rest day${currentId === 'rest' ? ' ✓' : ''}</span>
      </div>
    `;

    listEl.innerHTML = html;
    sheet.classList.add('open');
    document.body.style.overflow = 'hidden';

    const close = () => {
      sheet.classList.remove('open');
      document.body.style.overflow = '';
    };
    if (btnClose) btnClose.onclick = close;
    sheet.onclick = (e) => { if (e.target === sheet) close(); };

    listEl.querySelectorAll('[data-pick-session-id]').forEach(row => {
      row.addEventListener('click', () => {
        const chosenId = row.dataset.pickSessionId;
        if (!state.data.schedules) state.data.schedules = { '3-day': getBaseScheduleArray('3-day'), '2-day': getBaseScheduleArray('2-day') };
        const arr = getBaseScheduleArray(variant);
        arr[dayIdx] = chosenId;
        state.data.schedules[variant] = arr;
        saveState();
        close();
        renderTemplatesWeekView();
        renderDayStrip();
        renderSessionView();
      });
    });
  }

  function assignSessionDayInSchedule(sessionId, variant, newDayValue) {
    if (!state.data.schedules) {
      state.data.schedules = {
        '3-day': getBaseScheduleArray('3-day'),
        '2-day': getBaseScheduleArray('2-day')
      };
    }
    const arr = getBaseScheduleArray(variant);
    const prevSnapshot = [...arr];
    const currentDayIdx = arr.indexOf(sessionId);

    if (newDayValue === '' || newDayValue === 'none') {
      if (currentDayIdx !== -1) {
        arr[currentDayIdx] = 'rest';
        state.data.schedules[variant] = arr;
        saveTemplateState();
        renderDayStrip();
        renderSessionView();
        showToast(`Unscheduled from ${variant} plan`, () => {
          state.data.schedules[variant] = prevSnapshot;
          saveTemplateState();
          if (state.activeTemplateId === sessionId) populateEditorDaySelects(sessionId);
          renderDayStrip();
          renderSessionView();
        });
      }
      return;
    }

    const targetDayIdx = parseInt(newDayValue, 10);
    if (isNaN(targetDayIdx) || targetDayIdx < 0 || targetDayIdx > 6) return;
    if (targetDayIdx === currentDayIdx) return;

    const occupantId = arr[targetDayIdx] || 'rest';
    const occupantTpl = state.data.templates[occupantId];
    const occupantTitle = (occupantId === 'rest' || !occupantTpl)
      ? 'Rest'
      : (occupantTpl.title || occupantTpl.shortTitle || occupantTpl.name || occupantId);

    if (currentDayIdx !== -1) {
      // Swap occupant into this session's previous day
      arr[currentDayIdx] = occupantId;
    }
    arr[targetDayIdx] = sessionId;
    state.data.schedules[variant] = arr;

    saveTemplateState();
    renderDayStrip();
    renderSessionView();

    const msg = (occupantId !== 'rest' && currentDayIdx !== -1)
      ? `Swapped with ${occupantTitle} (${DAY_SHORT[targetDayIdx]} ↔ ${DAY_SHORT[currentDayIdx]})`
      : `Scheduled on ${DAY_NAMES[targetDayIdx]} (${variant})`;

    showToast(msg, () => {
      state.data.schedules[variant] = prevSnapshot;
      saveTemplateState();
      if (state.activeTemplateId === sessionId) populateEditorDaySelects(sessionId);
      renderDayStrip();
      renderSessionView();
    });
  }

  function populateEditorDaySelects(sessionId) {
    const sel3 = document.getElementById('editor-day-3day');
    const sel2 = document.getElementById('editor-day-2day');
    const buildOptions = (variant) => {
      const arr = getBaseScheduleArray(variant);
      const curIdx = arr.indexOf(sessionId);
      let opts = `<option value="none" ${curIdx === -1 ? 'selected' : ''}>Not scheduled</option>`;
      DAY_NAMES.forEach((dName, idx) => {
        const occId = arr[idx];
        const occTpl = state.data.templates[occId];
        const occName = (occId === 'rest' || !occTpl) ? 'Rest' : (occTpl.title || occTpl.shortTitle || occTpl.name || occId);
        const suffix = (occId && occId !== sessionId && occId !== 'rest') ? ` (${occName})` : '';
        opts += `<option value="${idx}" ${curIdx === idx ? 'selected' : ''}>${dName}${suffix}</option>`;
      });
      return opts;
    };
    if (sel3) sel3.innerHTML = buildOptions('3-day');
    if (sel2) sel2.innerHTML = buildOptions('2-day');
  }

  function openTemplateEditor(templateId) {
    state.activeTemplateId = templateId;
    const template = state.data.templates[templateId];
    if (!template) return;

    const topBar = document.getElementById('templates-top-bar');
    if (topBar) topBar.style.display = 'none';
    document.getElementById('templates-index-view').style.display = 'none';
    const weekView = document.getElementById('templates-week-view');
    if (weekView) weekView.style.display = 'none';

    const editor = document.getElementById('template-editor-view');
    editor.classList.add('open');

    const title = template.title || template.shortTitle || template.name || templateId;
    document.getElementById('editor-template-title').textContent = title;

    // Populate metadata fields
    const inpTitle = document.getElementById('editor-field-title');
    const inpSub = document.getElementById('editor-field-subtitle');
    const inpDur = document.getElementById('editor-field-duration');
    const inpInfo = document.getElementById('editor-field-infonote');

    if (inpTitle) {
      inpTitle.value = title;
      inpTitle.oninput = () => {
        const v = inpTitle.value.trim() || 'Untitled Session';
        template.title = v;
        template.name = v;
        template.shortTitle = v;
        document.getElementById('editor-template-title').textContent = v;
        saveTemplateState();
      };
    }
    if (inpSub) {
      inpSub.value = template.subtitle || '';
      inpSub.oninput = () => {
        template.subtitle = inpSub.value;
        saveTemplateState();
      };
    }
    if (inpDur) {
      inpDur.value = template.durationText || template.durationDisplay || '';
      inpDur.oninput = () => {
        template.durationText = inpDur.value;
        template.durationDisplay = inpDur.value;
        saveTemplateState();
      };
    }
    if (inpInfo) {
      inpInfo.value = template.infoNote || '';
      inpInfo.oninput = () => {
        template.infoNote = inpInfo.value;
        saveTemplateState();
      };
    }

    populateEditorDaySelects(templateId);
    const sel3 = document.getElementById('editor-day-3day');
    const sel2 = document.getElementById('editor-day-2day');
    if (sel3) {
      sel3.onchange = () => {
        assignSessionDayInSchedule(templateId, '3-day', sel3.value);
        populateEditorDaySelects(templateId);
      };
    }
    if (sel2) {
      sel2.onchange = () => {
        assignSessionDayInSchedule(templateId, '2-day', sel2.value);
        populateEditorDaySelects(templateId);
      };
    }

    // Type-specific fields visibility & wiring
    const type = getSessionType(template);
    const mtFields = document.getElementById('editor-mt-fields');
    const cardioFields = document.getElementById('editor-cardio-fields');
    if (mtFields) {
      mtFields.style.display = (type === 'muay_thai') ? 'grid' : 'none';
      if (type === 'muay_thai') {
        if (!template.muayThai) template.muayThai = { startTime: '20:00', durationMin: 90 };
        const mtStart = document.getElementById('editor-mt-start');
        const mtDur = document.getElementById('editor-mt-duration');
        if (mtStart) {
          mtStart.value = template.muayThai.startTime || '20:00';
          mtStart.oninput = () => {
            template.muayThai.startTime = mtStart.value;
            saveTemplateState();
          };
        }
        if (mtDur) {
          mtDur.value = template.muayThai.durationMin || 90;
          mtDur.oninput = () => {
            template.muayThai.durationMin = parseInt(mtDur.value, 10) || 90;
            saveTemplateState();
          };
        }
      }
    }
    if (cardioFields) {
      cardioFields.style.display = (type === 'cardio') ? 'grid' : 'none';
      if (type === 'cardio') {
        if (!template.cardio) template.cardio = { variant: 'run', durationMin: 35, distanceKm: 5 };
        const cVar = document.getElementById('editor-cardio-variant');
        const cDur = document.getElementById('editor-cardio-duration');
        const cDist = document.getElementById('editor-cardio-distance');
        if (cVar) {
          cVar.value = template.cardio.variant || 'run';
          cVar.oninput = () => {
            template.cardio.variant = cVar.value;
            saveTemplateState();
          };
        }
        if (cDur) {
          cDur.value = template.cardio.durationMin || 35;
          cDur.oninput = () => {
            template.cardio.durationMin = parseInt(cDur.value, 10) || 35;
            saveTemplateState();
          };
        }
        if (cDist) {
          cDist.value = template.cardio.distanceKm !== undefined && template.cardio.distanceKm !== null ? template.cardio.distanceKm : '';
          cDist.oninput = () => {
            const parsed = parseFloat(String(cDist.value).replace(',', '.'));
            template.cardio.distanceKm = isNaN(parsed) ? null : parsed;
            saveTemplateState();
          };
        }
      }
    }

    // Reset button visibility (built-in sessions only)
    const btnReset = document.getElementById('btn-reset-template');
    if (btnReset) {
      btnReset.style.display = StorageService.isBuiltInSession(templateId) ? 'inline-flex' : 'none';
    }

    renderTemplateEditorSections();
  }

  function renderTemplateEditorSections() {
    const templateId = state.activeTemplateId;
    const template = state.data.templates[templateId];
    if (!template) return;

    const type = getSessionType(template);
    const mainTitleEl = document.getElementById('editor-main-section-title');
    const qMain = document.getElementById('quick-add-main');
    if (mainTitleEl) {
      mainTitleEl.textContent = type === 'strength' ? 'Main Exercises' : 'Main Items';
    }
    if (qMain) {
      qMain.placeholder = type === 'strength'
        ? 'Add exercise (e.g. Bench press 3x6-10 2min)...'
        : 'Add item...';
    }

    // 1. Warmup list
    const warmupEl = document.getElementById('editor-warmup-container');
    warmupEl.innerHTML = (template.warmup || []).map((w, idx) => `
      <div class="editor-row">
        <input type="text" class="input-quick-add" value="${w.name || ''}" data-edit-warmup-idx="${idx}" style="font-size: 13px;">
        <div class="editor-reorder-btns">
          <button class="btn-reorder" data-reorder-warmup="${idx}" data-dir="-1">▲</button>
          <button class="btn-reorder" data-reorder-warmup="${idx}" data-dir="1">▼</button>
          <button class="btn-reorder" data-delete-warmup="${idx}" style="color: var(--accent);">✕</button>
        </div>
      </div>
    `).join('');

    // 2. Main exercises list (2-line compact rows for strength; editable rows for non-strength)
    const mainEl = document.getElementById('editor-main-container');
    if (type === 'strength') {
      mainEl.innerHTML = (template.main || []).map((m, idx) => `
        <div class="template-exercise-row" data-tpl-ex-idx="${idx}">
          <div class="tpl-ex-info">
            <span class="tpl-ex-name">${m.name || m.exercise || m.exerciseId}</span>
            <span class="tpl-ex-summary">${formatExerciseSummaryLine(m)}</span>
          </div>
          <span class="tpl-ex-chevron">›</span>
        </div>
      `).join('');
    } else {
      mainEl.innerHTML = (template.main || []).map((m, idx) => `
        <div class="editor-row">
          <input type="text" class="input-quick-add" value="${m.name || m.exercise || ''}" data-edit-nonstrength-main="${idx}" style="font-size: 13px;">
          <div class="editor-reorder-btns">
            <button class="btn-reorder" data-reorder-main="${idx}" data-dir="-1">▲</button>
            <button class="btn-reorder" data-reorder-main="${idx}" data-dir="1">▼</button>
            <button class="btn-reorder" data-delete-main="${idx}" style="color: var(--accent);">✕</button>
          </div>
        </div>
      `).join('');
    }

    // 3. Cooldown list
    const cooldownEl = document.getElementById('editor-cooldown-container');
    cooldownEl.innerHTML = (template.cooldown || []).map((c, idx) => `
      <div class="editor-row">
        <input type="text" class="input-quick-add" value="${c.name || ''}" data-edit-cooldown-idx="${idx}" style="font-size: 13px;">
        <div class="editor-reorder-btns">
          <button class="btn-reorder" data-reorder-cooldown="${idx}" data-dir="-1">▲</button>
          <button class="btn-reorder" data-reorder-cooldown="${idx}" data-dir="1">▼</button>
          <button class="btn-reorder" data-delete-cooldown="${idx}" style="color: var(--accent);">✕</button>
        </div>
      </div>
    `).join('');

    bindTemplateEditorEvents(template);
  }

  function bindTemplateEditorEvents(template) {
    // Warm-up edits
    document.querySelectorAll('[data-edit-warmup-idx]').forEach(inp => {
      inp.addEventListener('change', () => {
        const idx = parseInt(inp.dataset.editWarmupIdx, 10);
        template.warmup[idx].name = inp.value;
        saveTemplateState();
      });
    });

    document.querySelectorAll('[data-reorder-warmup]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.reorderWarmup, 10);
        const dir = parseInt(btn.dataset.dir, 10);
        if (swapArrayItems(template.warmup, idx, idx + dir)) {
          saveTemplateState();
          renderTemplateEditorSections();
        }
      });
    });

    document.querySelectorAll('[data-delete-warmup]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.deleteWarmup, 10);
        const removed = template.warmup.splice(idx, 1)[0];
        saveTemplateState();
        renderTemplateEditorSections();
        showToast(`Removed "${removed.name}"`, () => {
          template.warmup.splice(idx, 0, removed);
          saveTemplateState();
          renderTemplateEditorSections();
        });
      });
    });

    // Strength main exercise 2-line rows: tap opens bottom sheet, swipe-left deletes with Undo
    document.querySelectorAll('[data-tpl-ex-idx]').forEach(row => {
      const idx = parseInt(row.dataset.tplExIdx, 10);
      let touchStartX = 0;
      let touchStartY = 0;
      let swiped = false;

      row.addEventListener('touchstart', (e) => {
        if (e.touches && e.touches.length === 1) {
          touchStartX = e.touches[0].clientX;
          touchStartY = e.touches[0].clientY;
          swiped = false;
        }
      }, { passive: true });

      row.addEventListener('touchend', (e) => {
        if (!e.changedTouches || e.changedTouches.length === 0) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = Math.abs(e.changedTouches[0].clientY - touchStartY);
        if (dx < -65 && dy < 40) {
          swiped = true;
          deleteMainExerciseWithUndo(template, idx);
        }
      });

      row.addEventListener('click', () => {
        if (swiped) return;
        unlockAudioContext();
        openTemplateExerciseSheet(template, idx);
      });
    });

    // Non-strength main items
    document.querySelectorAll('[data-edit-nonstrength-main]').forEach(inp => {
      inp.addEventListener('change', () => {
        const idx = parseInt(inp.dataset.editNonstrengthMain, 10);
        template.main[idx].name = inp.value;
        saveTemplateState();
      });
    });

    document.querySelectorAll('[data-reorder-main]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.reorderMain, 10);
        const dir = parseInt(btn.dataset.dir, 10);
        if (swapArrayItems(template.main, idx, idx + dir)) {
          saveTemplateState();
          renderTemplateEditorSections();
        }
      });
    });

    document.querySelectorAll('[data-delete-main]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.deleteMain, 10);
        deleteMainExerciseWithUndo(template, idx);
      });
    });

    // Cooldown edits
    document.querySelectorAll('[data-edit-cooldown-idx]').forEach(inp => {
      inp.addEventListener('change', () => {
        const idx = parseInt(inp.dataset.editCooldownIdx, 10);
        template.cooldown[idx].name = inp.value;
        saveTemplateState();
      });
    });

    document.querySelectorAll('[data-reorder-cooldown]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.reorderCooldown, 10);
        const dir = parseInt(btn.dataset.dir, 10);
        if (swapArrayItems(template.cooldown, idx, idx + dir)) {
          saveTemplateState();
          renderTemplateEditorSections();
        }
      });
    });

    document.querySelectorAll('[data-delete-cooldown]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.deleteCooldown, 10);
        const removed = template.cooldown.splice(idx, 1)[0];
        saveTemplateState();
        renderTemplateEditorSections();
        showToast(`Removed "${removed.name}"`, () => {
          template.cooldown.splice(idx, 0, removed);
          saveTemplateState();
          renderTemplateEditorSections();
        });
      });
    });
  }

  function deleteMainExerciseWithUndo(template, idx) {
    if (!template || !template.main || idx < 0 || idx >= template.main.length) return;
    const removed = template.main.splice(idx, 1)[0];
    saveTemplateState();
    renderTemplateEditorSections();
    showToast(`Removed "${removed.name || removed.exercise || 'item'}"`, () => {
      template.main.splice(idx, 0, removed);
      saveTemplateState();
      renderTemplateEditorSections();
    }, 5000);
  }

  function openTemplateExerciseSheet(template, idx) {
    const sheet = document.getElementById('sheet-edit-template-exercise');
    if (!sheet || !template || !template.main || !template.main[idx]) return;
    state.editingTemplateExerciseIdx = idx;
    const item = template.main[idx];

    const nameInp = document.getElementById('tpl-field-name');
    const setsVal = document.getElementById('val-stepper-sets');
    const repMinVal = document.getElementById('val-stepper-repmin');
    const repMaxVal = document.getElementById('val-stepper-repmax');
    const restVal = document.getElementById('val-stepper-rest');
    const targetWrap = document.getElementById('tpl-target-label-wrap');
    const targetInp = document.getElementById('tpl-field-target-label');
    const numRepsWrap = document.getElementById('tpl-numeric-reps-wrap');

    let sets = Number(item.sets) || 3;
    let repMin = Number(item.repMin) || 8;
    let repMax = Number(item.repMax) || 12;
    let restSec = item.restSec !== undefined && item.restSec !== null ? Number(item.restSec) : 90;
    const hasCustomTarget = !!(item.targetLabel && !item.repMin && !item.repMax);

    if (nameInp) nameInp.value = item.name || item.exercise || '';
    if (targetWrap && numRepsWrap) {
      targetWrap.style.display = hasCustomTarget ? 'block' : 'none';
      numRepsWrap.style.display = hasCustomTarget ? 'none' : 'block';
    }
    if (targetInp) targetInp.value = item.targetLabel || '';

    const updateStepperLabels = () => {
      if (setsVal) setsVal.textContent = String(sets);
      if (repMinVal) repMinVal.textContent = String(repMin);
      if (repMaxVal) repMaxVal.textContent = String(repMax);
      if (restVal) restVal.textContent = formatRestTime(restSec);
    };
    updateStepperLabels();

    const applyChanges = () => {
      const newName = (nameInp?.value || '').trim() || item.name || 'Exercise';
      item.name = newName;
      item.exercise = newName;
      if (item.exerciseId && state.data.library[item.exerciseId]) {
        state.data.library[item.exerciseId].name = newName;
      }
      item.sets = sets;
      if (hasCustomTarget && targetInp) {
        item.targetLabel = targetInp.value.trim();
        item.repRange = item.targetLabel;
      } else {
        item.repMin = repMin;
        item.repMax = repMax;
        item.repRange = (repMin === repMax) ? `${repMin}` : `${repMin}–${repMax}`;
      }
      item.restSec = restSec;
      saveTemplateState();
      renderTemplateEditorSections();
    };

    document.getElementById('btn-stepper-sets-sub').onclick = () => { sets = Math.max(1, sets - 1); updateStepperLabels(); applyChanges(); };
    document.getElementById('btn-stepper-sets-add').onclick = () => { sets = Math.min(10, sets + 1); updateStepperLabels(); applyChanges(); };
    document.getElementById('btn-stepper-repmin-sub').onclick = () => { repMin = Math.max(1, repMin - 1); if (repMax < repMin) repMax = repMin; updateStepperLabels(); applyChanges(); };
    document.getElementById('btn-stepper-repmin-add').onclick = () => { repMin = Math.min(100, repMin + 1); if (repMax < repMin) repMax = repMin; updateStepperLabels(); applyChanges(); };
    document.getElementById('btn-stepper-repmax-sub').onclick = () => { repMax = Math.max(repMin, repMax - 1); updateStepperLabels(); applyChanges(); };
    document.getElementById('btn-stepper-repmax-add').onclick = () => { repMax = Math.min(100, repMax + 1); updateStepperLabels(); applyChanges(); };
    document.getElementById('btn-stepper-rest-sub').onclick = () => { restSec = Math.max(0, restSec - 15); updateStepperLabels(); applyChanges(); };
    document.getElementById('btn-stepper-rest-add').onclick = () => { restSec = Math.min(600, restSec + 15); updateStepperLabels(); applyChanges(); };

    if (nameInp) nameInp.oninput = applyChanges;
    if (targetInp) targetInp.oninput = applyChanges;

    const close = () => {
      sheet.classList.remove('open');
      document.body.style.overflow = '';
    };

    document.getElementById('btn-close-tpl-exercise').onclick = close;
    document.getElementById('btn-save-tpl-exercise').onclick = () => {
      applyChanges();
      close();
    };

    document.getElementById('btn-tpl-ex-move-up').onclick = () => {
      const curIdx = state.editingTemplateExerciseIdx;
      if (swapArrayItems(template.main, curIdx, curIdx - 1)) {
        state.editingTemplateExerciseIdx = curIdx - 1;
        saveTemplateState();
        renderTemplateEditorSections();
      }
    };

    document.getElementById('btn-tpl-ex-move-down').onclick = () => {
      const curIdx = state.editingTemplateExerciseIdx;
      if (swapArrayItems(template.main, curIdx, curIdx + 1)) {
        state.editingTemplateExerciseIdx = curIdx + 1;
        saveTemplateState();
        renderTemplateEditorSections();
      }
    };

    document.getElementById('btn-tpl-ex-delete').onclick = () => {
      const curIdx = state.editingTemplateExerciseIdx;
      close();
      deleteMainExerciseWithUndo(template, curIdx);
    };

    sheet.classList.add('open');
    document.body.style.overflow = 'hidden';
    sheet.onclick = (e) => { if (e.target === sheet) close(); };
  }

  function generateCustomSessionId(titleOrType) {
    const slug = String(titleOrType || 'session')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'session';
    const rand = Math.random().toString(36).substring(2, 6);
    return `custom-${slug}-${rand}`;
  }

  function openNewSessionSheet() {
    const sheet = document.getElementById('sheet-new-session');
    const btnClose = document.getElementById('btn-close-new-session');
    if (!sheet) return;

    const close = () => {
      sheet.classList.remove('open');
      document.body.style.overflow = '';
    };
    if (btnClose) btnClose.onclick = close;
    sheet.onclick = (e) => { if (e.target === sheet) close(); };

    sheet.querySelectorAll('[data-new-session-type]').forEach(btn => {
      btn.onclick = () => {
        const type = btn.dataset.newSessionType;
        close();
        createNewSession(type);
      };
    });

    sheet.classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  function createNewSession(type) {
    const typeLabel = getSessionTypeLabel(type);
    const id = generateCustomSessionId(type);
    const title = `New ${typeLabel}`;
    const kind = (type === 'muay_thai') ? 'muay-thai' : (type === 'cardio' ? 'cardio-mobility' : type);

    state.data.templates[id] = {
      id,
      type,
      kind,
      title,
      name: title,
      shortTitle: title,
      subtitle: '',
      durationText: type === 'muay_thai' ? '90 min' : (type === 'mobility' ? '15 min' : '45–60 min'),
      durationDisplay: type === 'muay_thai' ? '90 min' : (type === 'mobility' ? '15 min' : '45–60 min'),
      infoNote: '',
      warmup: [],
      main: [],
      cooldown: [],
      cardio: type === 'cardio' ? { variant: 'run', durationMin: 35, distanceKm: 5 } : null,
      muayThai: type === 'muay_thai' ? { startTime: '20:00', durationMin: 90 } : null,
      isBuiltIn: false,
      updatedAt: new Date().toISOString()
    };

    saveState();
    openTemplateEditor(id);
  }

  function openEditorMoreMenu() {
    const templateId = state.activeTemplateId;
    const template = state.data.templates[templateId];
    const sheet = document.getElementById('sheet-editor-menu');
    if (!sheet || !template) return;

    const btnDup = document.getElementById('menu-tpl-duplicate');
    const btnReset = document.getElementById('menu-tpl-reset');
    const btnDel = document.getElementById('menu-tpl-delete');
    const btnCancel = document.getElementById('menu-tpl-cancel');

    const close = () => {
      sheet.classList.remove('open');
      document.body.style.overflow = '';
    };

    if (btnReset) {
      btnReset.style.display = StorageService.isBuiltInSession(templateId) ? 'block' : 'none';
      btnReset.onclick = () => {
        close();
        const title = template.title || template.name || templateId;
        showConfirmModal('Reset session?', `Reset "${title}" to default?`, async () => {
          await StorageService.resetTemplate(templateId);
          state.data = await StorageService.getState();
          openTemplateEditor(templateId);
          renderDayStrip();
          renderSessionView();
        });
      };
    }

    if (btnDup) {
      btnDup.onclick = () => {
        close();
        duplicateSession(templateId);
      };
    }

    if (btnDel) {
      btnDel.onclick = () => {
        close();
        deleteSessionWithCheck(templateId);
      };
    }

    if (btnCancel) btnCancel.onclick = close;
    sheet.onclick = (e) => { if (e.target === sheet) close(); };

    sheet.classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  function duplicateSession(templateId) {
    const src = state.data.templates[templateId];
    if (!src) return;
    const copy = JSON.parse(JSON.stringify(src));
    const baseTitle = src.title || src.shortTitle || src.name || templateId;
    const newTitle = `${baseTitle} (Copy)`;
    const newId = generateCustomSessionId(newTitle);
    copy.id = newId;
    copy.title = newTitle;
    copy.name = newTitle;
    copy.shortTitle = newTitle;
    copy.isBuiltIn = false;
    copy.updatedAt = new Date().toISOString();

    state.data.templates[newId] = copy;
    saveState();
    openTemplateEditor(newId);
    showToast(`Duplicated "${baseTitle}"`);
  }

  function deleteSessionWithCheck(templateId) {
    const tpl = state.data.templates[templateId];
    if (!tpl || templateId === 'rest') return;
    const title = tpl.title || tpl.shortTitle || tpl.name || templateId;

    const s3 = getBaseScheduleArray('3-day');
    const s2 = getBaseScheduleArray('2-day');
    const usedParts = [];
    s3.forEach((id, idx) => { if (id === templateId) usedParts.push(`${DAY_SHORT[idx]} (3-day)`); });
    s2.forEach((id, idx) => { if (id === templateId) usedParts.push(`${DAY_SHORT[idx]} (2-day)`); });

    const executeDelete = () => {
      const backupTpl = JSON.parse(JSON.stringify(tpl));
      const prevS3 = [...s3];
      const prevS2 = [...s2];

      if (!state.data.schedules) state.data.schedules = { '3-day': prevS3, '2-day': prevS2 };
      state.data.schedules['3-day'] = prevS3.map(id => id === templateId ? 'rest' : id);
      state.data.schedules['2-day'] = prevS2.map(id => id === templateId ? 'rest' : id);
      delete state.data.templates[templateId];

      saveState();
      state.activeTemplateId = null;
      setTemplatesViewMode('sessions');
      renderDayStrip();
      renderSessionView();

      showToast(`Deleted "${title}"`, () => {
        state.data.templates[templateId] = backupTpl;
        state.data.schedules['3-day'] = prevS3;
        state.data.schedules['2-day'] = prevS2;
        saveState();
        renderTemplatesList();
        renderDayStrip();
        renderSessionView();
      });
    };

    if (usedParts.length > 0) {
      showConfirmModal(
        'Delete session?',
        `Used on ${usedParts.join(', ')}. Replace with Rest and delete?`,
        executeDelete
      );
    } else {
      executeDelete();
    }
  }

  /* ==========================================================================
     Saved Programs Management (Switch, Reset, Rename, Delete, Import, Export)
     ========================================================================== */

  const BUILTIN_EXAMPLE_PROGRAM = {
    format: 'training-planner-program',
    version: 1,
    name: 'Muay Thai + Strength v1',
    defaultVariant: '2-day',
    sessions: [
      {
        id: 'muay-thai-1',
        type: 'muay_thai',
        title: 'Muay Thai 1',
        subtitle: 'Club training',
        durationText: '90 min',
        infoNote: 'High intensity. Keep it lower in the first week back.',
        muayThai: { startTime: '20:00', durationMin: 90 }
      },
      {
        id: 'muay-thai-2',
        type: 'muay_thai',
        title: 'Muay Thai 2',
        subtitle: 'Club training',
        durationText: '90 min',
        infoNote: 'High intensity. Keep it lower in the first week back.',
        muayThai: { startTime: '20:00', durationMin: 90 }
      },
      {
        id: 'strength-a',
        type: 'strength',
        title: 'Strength A',
        subtitle: 'Squat pattern, horizontal push/pull',
        durationText: '55–60 min',
        infoNote: 'Emphasis: squat pattern, horizontal push/pull and general strength. Return after illness: weeks 1–2 do 2 sets per exercise at 3–4 reps in reserve, week 3 full sets at 3, week 4 at 2–3, week 5+ at 1–3. Increase weight only when all sets reach the top of the rep range with good form. Optional: alternate lateral raises and Pallof presses to save time.',
        warmup: [
          { name: 'Easy bike or brisk walk', durationSec: 240 },
          { name: 'Bodyweight squats', reps: 10 },
          { name: 'Hip hinges', reps: 8 },
          { name: 'Arm circles (each direction)', reps: 10 },
          { name: 'Band pull-aparts (or light cable face pulls)', reps: 10 },
          { name: '2–3 build-up sets of the first exercise' }
        ],
        main: [
          { exercise: 'Goblet squat', sets: 3, repMin: 8, repMax: 10, restSec: 120, tip: 'Squat as deep as you can control without pain.', alternatives: ['Dumbbell front squat'] },
          { exercise: 'Dumbbell bench press', sets: 3, repMin: 6, repMax: 10, restSec: 150, tip: 'Control the lowering and use the full range.', alternatives: ['Dumbbell floor press', 'Push-ups'] },
          { exercise: 'Seated cable row', sets: 3, repMin: 8, repMax: 12, restSec: 120, tip: 'Pull elbows back without leaning.', alternatives: ['One-arm dumbbell row'] },
          { exercise: 'Dumbbell Romanian deadlift', sets: 2, repMin: 8, repMax: 10, restSec: 120, tip: 'Push hips back, keep the weights close to your legs.', alternatives: ['Barbell Romanian deadlift'] },
          { exercise: 'Cable lateral raise', sets: 2, repMin: 12, repMax: 15, restSec: 75, tip: 'Light weight, slow and controlled.', alternatives: ['Dumbbell lateral raise'] },
          { exercise: 'Pallof press', sets: 2, repMin: 10, repMax: 12, restSec: 60, perSide: true, tip: 'Resist rotation and keep your torso still.', alternatives: ['Suitcase carry', 'Side plank'] }
        ]
      },
      {
        id: 'strength-b',
        type: 'strength',
        title: 'Strength B',
        subtitle: 'Single-leg strength, vertical push/pull',
        durationText: '55–60 min',
        infoNote: 'Emphasis: single-leg strength, vertical pull/push and extra muscle development. Return after illness: weeks 1–2 do 2 sets per exercise at 3–4 reps in reserve, week 3 full sets at 3, week 4 at 2–3, week 5+ at 1–3. Increase weight only when all sets reach the top of the rep range with good form. Optional: superset triceps pushdowns with hammer curls.',
        warmup: [
          { name: 'Easy bike or brisk walk', durationSec: 240 },
          { name: 'Bodyweight squats', reps: 10 },
          { name: 'Hip hinges', reps: 8 },
          { name: 'Arm circles (each direction)', reps: 10 },
          { name: 'Band pull-aparts (or light cable face pulls)', reps: 10 },
          { name: '2–3 build-up sets of the first exercise' }
        ],
        main: [
          { exercise: 'Dumbbell reverse lunge', sets: 3, repMin: 8, repMax: 8, restSec: 120, perSide: true, tip: 'Step back with control and stay tall.', alternatives: ['Split squat', 'Step-up'] },
          { exercise: 'Lat pulldown', sets: 3, repMin: 8, repMax: 12, restSec: 120, tip: 'Pull to the upper chest, never behind the neck.', alternatives: ['Straight-arm pulldown'] },
          { exercise: 'Seated dumbbell shoulder press', sets: 3, repMin: 6, repMax: 10, restSec: 120, tip: 'Keep the torso stable, do not lean back.', alternatives: ['Arnold press'] },
          { exercise: 'Lying leg curl', sets: 3, repMin: 10, repMax: 15, restSec: 90, tip: 'Slow lowering, no swinging.' },
          { exercise: 'Machine chest press', sets: 2, repMin: 8, repMax: 12, restSec: 120, tip: 'Lighter second chest stimulus.', alternatives: ['Push-ups'] },
          { exercise: 'Cable triceps pushdown', sets: 2, repMin: 10, repMax: 15, restSec: 60, tip: 'Elbows pinned to your sides.' },
          { exercise: 'Hammer curl', sets: 2, repMin: 10, repMax: 12, restSec: 60, tip: 'No swinging, control the lowering.' }
        ]
      },
      {
        id: 'strength-c',
        type: 'strength',
        title: 'Strength C',
        subtitle: 'General development, muscle building',
        durationText: '55–60 min',
        infoNote: '3-day plan only. Emphasis: posterior chain, chest, back, quads and rear delts. Use the barbell deadlift only when your technique is solid; start light.',
        warmup: [
          { name: 'Easy bike or brisk walk', durationSec: 240 },
          { name: 'Bodyweight squats', reps: 10 },
          { name: 'Hip hinges', reps: 8 },
          { name: 'Arm circles (each direction)', reps: 10 },
          { name: 'Band pull-aparts (or light cable face pulls)', reps: 10 },
          { name: '2–3 build-up sets of the first exercise' }
        ],
        main: [
          { exercise: 'Barbell deadlift', sets: 3, repMin: 5, repMax: 6, restSec: 180, tip: 'From the floor. Start light and keep technique strict.', alternatives: ['Dumbbell Romanian deadlift'] },
          { exercise: 'Machine chest press', sets: 3, repMin: 8, repMax: 12, restSec: 120, alternatives: ['Push-ups'] },
          { exercise: 'Single-arm cable row', sets: 3, repMin: 10, repMax: 12, restSec: 90, perSide: true, alternatives: ['One-arm dumbbell row'] },
          { exercise: 'Leg extension', sets: 2, repMin: 12, repMax: 15, restSec: 75 },
          { exercise: 'Cable reverse fly', sets: 2, repMin: 12, repMax: 15, restSec: 75, alternatives: ['Dumbbell reverse fly'] },
          { exercise: 'Cable biceps curl', sets: 2, repMin: 10, repMax: 15, restSec: 60 },
          { exercise: 'Dead bug', sets: 2, repMin: 10, repMax: 10, restSec: 60, perSide: true, tip: 'Low back stays on the floor.' }
        ]
      },
      {
        id: 'easy-run',
        type: 'cardio',
        title: 'Easy run',
        subtitle: 'Conversational pace',
        durationText: '30–40 min',
        infoNote: 'Easy pace: you can speak full sentences. Build distance and intensity gradually and skip heavy calf work while the calf is sensitive.',
        cardio: { variant: 'run', durationMin: 35, distanceKm: 5 }
      },
      {
        id: 'mobility-rest',
        type: 'mobility',
        title: 'Rest / mobility',
        subtitle: '10–15 min',
        durationText: '10–15 min',
        infoNote: 'Support movement quality. This is not an extra workout.',
        main: [
          { name: 'Ankle mobility', durationSec: 60, perSide: true },
          { name: 'Hip mobility', durationSec: 120 },
          { name: 'Thoracic rotations', durationSec: 120 },
          { name: 'Shoulder mobility', durationSec: 120 },
          { name: 'Dynamic hamstring mobility', durationSec: 120 }
        ]
      },
      {
        id: 'mobility-light',
        type: 'mobility',
        title: 'Light mobility',
        subtitle: '10–15 min',
        durationText: '10–15 min',
        infoNote: 'Recover for the new week.',
        main: [
          { name: 'Ankle mobility', durationSec: 60, perSide: true },
          { name: 'Hip mobility', durationSec: 120 },
          { name: 'Thoracic rotations', durationSec: 120 },
          { name: 'Shoulder mobility', durationSec: 120 },
          { name: 'Dynamic hamstring mobility', durationSec: 120 }
        ]
      }
    ],
    schedules: {
      '2-day': ['muay-thai-1', 'strength-a', 'muay-thai-2', 'easy-run', 'mobility-rest', 'strength-b', 'mobility-light'],
      '3-day': ['muay-thai-1', 'strength-a', 'muay-thai-2', 'strength-b', 'rest', 'strength-c', 'easy-run']
    }
  };

  function openProgramsSheet() {
    const sheet = document.getElementById('sheet-programs');
    const btnClose = document.getElementById('btn-close-programs');
    if (!sheet) return;

    renderProgramsSheetList();

    const close = () => {
      sheet.classList.remove('open');
      document.body.style.overflow = '';
    };
    if (btnClose) btnClose.onclick = close;
    sheet.onclick = (e) => { if (e.target === sheet) close(); };

    const btnNewProg = document.getElementById('btn-prog-new');
    if (btnNewProg) {
      btnNewProg.onclick = () => {
        close();
        openCreateProgramSheet();
      };
    }
    document.getElementById('btn-prog-open-import').onclick = () => {
      close();
      openImportProgramSheet();
    };
    document.getElementById('btn-prog-export').onclick = () => {
      exportActiveProgram();
    };
    const btnImpBuiltin = document.getElementById('btn-prog-import-builtin');
    if (btnImpBuiltin) {
      btnImpBuiltin.onclick = async () => {
        await importBuiltinMuayThaiProgram(true);
        renderProgramsSheetList();
      };
    }
    document.getElementById('btn-prog-download-example').onclick = () => {
      downloadExampleProgramFile();
    };
    document.getElementById('btn-prog-copy-instructions').onclick = () => {
      copyProgramFormatInstructions();
    };

    sheet.classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  function renderProgramsSheetList() {
    const listEl = document.getElementById('programs-list-container');
    if (!listEl) return;

    const programs = state.data.programs || [];
    const activeId = state.data.activeProgramId;

    listEl.innerHTML = programs.map(p => {
      const isActive = (p.id === activeId);
      const sessCount = Object.keys(p.current?.sessions || {}).filter(k => k !== 'rest').length;
      return `
        <div class="program-item-card ${isActive ? 'active' : ''}" data-program-card="${p.id}">
          <div class="program-item-top">
            <div>
              <div class="program-item-name">${p.name}</div>
              <div style="font-size: 11px; color: var(--text-muted);">${sessCount} sessions · default ${p.defaultVariant || '3-day'}</div>
            </div>
            ${isActive ? '<span class="program-active-badge">Active</span>' : ''}
          </div>
          <div class="program-item-actions">
            ${!isActive ? `<button class="btn-action-text" data-prog-switch="${p.id}" style="color: var(--accent);">Switch to</button>` : ''}
            <button class="btn-action-text" data-prog-reset="${p.id}">Reset to imported version</button>
            <button class="btn-action-text" data-prog-rename="${p.id}">Rename</button>
            ${!isActive ? `<button class="btn-action-text" data-prog-delete="${p.id}" style="color: var(--accent);">Delete</button>` : ''}
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-prog-switch]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const pid = btn.dataset.progSwitch;
        const target = await StorageService.switchProgram(pid);
        state.data = await StorageService.getState();
        updateActiveProgramLabel();
        renderProgramsSheetList();
        renderTemplatesList();
        renderDayStrip();
        renderSessionView();
        if (target) showToast(`Switched to "${target.name}"`);
      });
    });

    listEl.querySelectorAll('[data-prog-reset]').forEach(btn => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.progReset;
        const prog = (state.data.programs || []).find(p => p.id === pid);
        if (!prog) return;
        showConfirmModal(
          'Reset to imported version?',
          `Discard edits in "${prog.name}" and restore it as imported?`,
          async () => {
            await StorageService.resetProgramToBaseline(pid);
            state.data = await StorageService.getState();
            renderProgramsSheetList();
            renderTemplatesList();
            renderDayStrip();
            renderSessionView();
            showToast(`Reset "${prog.name}" to imported version`);
          }
        );
      });
    });

    listEl.querySelectorAll('[data-prog-rename]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const pid = btn.dataset.progRename;
        const prog = (state.data.programs || []).find(p => p.id === pid);
        if (!prog) return;
        const entered = prompt('Rename program:', prog.name);
        if (entered && entered.trim()) {
          await StorageService.renameProgram(pid, entered.trim());
          state.data = await StorageService.getState();
          updateActiveProgramLabel();
          renderProgramsSheetList();
        }
      });
    });

    listEl.querySelectorAll('[data-prog-delete]').forEach(btn => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.progDelete;
        const prog = (state.data.programs || []).find(p => p.id === pid);
        if (!prog) return;
        showConfirmModal(
          'Delete program?',
          `Delete "${prog.name}" permanently? Workout history will not be affected.`,
          async () => {
            await StorageService.deleteProgram(pid);
            state.data = await StorageService.getState();
            renderProgramsSheetList();
            showToast(`Deleted "${prog.name}"`);
          }
        );
      });
    });
  }

  function openCreateProgramSheet() {
    const sheet = document.getElementById('sheet-create-program');
    const btnClose = document.getElementById('btn-close-create-program');
    const nameInp = document.getElementById('input-new-prog-name');
    const btnSplit3 = document.getElementById('btn-new-prog-split-3day');
    const btnSplit2 = document.getElementById('btn-new-prog-split-2day');
    const btnModeBlank = document.getElementById('btn-new-prog-mode-blank');
    const btnModeCopy = document.getElementById('btn-new-prog-mode-copy');
    const btnCancel = document.getElementById('btn-create-prog-cancel');
    const btnConfirm = document.getElementById('btn-create-prog-confirm');
    if (!sheet) return;

    let selectedSplit = getDefaultPlanVariant();
    let copyCurrent = false;

    if (nameInp) nameInp.value = '';

    const syncUi = () => {
      if (btnSplit3 && btnSplit2) {
        btnSplit3.classList.toggle('active', selectedSplit === '3-day');
        btnSplit3.setAttribute('aria-checked', selectedSplit === '3-day' ? 'true' : 'false');
        btnSplit2.classList.toggle('active', selectedSplit === '2-day');
        btnSplit2.setAttribute('aria-checked', selectedSplit === '2-day' ? 'true' : 'false');
      }
      if (btnModeBlank && btnModeCopy) {
        btnModeBlank.classList.toggle('active', !copyCurrent);
        btnModeCopy.classList.toggle('active', copyCurrent);
      }
    };
    syncUi();

    const close = () => {
      sheet.classList.remove('open');
      document.body.style.overflow = '';
    };
    if (btnClose) btnClose.onclick = close;
    if (btnCancel) btnCancel.onclick = close;
    sheet.onclick = (e) => { if (e.target === sheet) close(); };

    if (btnSplit3) btnSplit3.onclick = () => { selectedSplit = '3-day'; syncUi(); };
    if (btnSplit2) btnSplit2.onclick = () => { selectedSplit = '2-day'; syncUi(); };
    if (btnModeBlank) btnModeBlank.onclick = () => { copyCurrent = false; syncUi(); };
    if (btnModeCopy) {
      btnModeCopy.onclick = () => {
        copyCurrent = true;
        if (nameInp && !nameInp.value.trim()) {
          const activeProg = StorageService.getActiveProgram(state.data);
          if (activeProg && activeProg.name) {
            nameInp.value = `${activeProg.name} (Copy)`;
          }
        }
        syncUi();
      };
    }

    if (btnConfirm) {
      btnConfirm.onclick = async () => {
        const rawName = (nameInp?.value || '').trim() || (copyCurrent ? 'Copied Program' : 'New Program');
        const created = await StorageService.createProgram({
          name: rawName,
          defaultVariant: selectedSplit,
          copyCurrent,
          activate: true
        });
        state.data = await StorageService.getState();
        state.templatesWeekVariant = created.defaultVariant || selectedSplit;
        close();
        updateActiveProgramLabel();
        switchTab('templates');
        setTemplatesViewMode('sessions');
        renderDayStrip();
        renderSessionView();
        showToast(`Created & activated "${created.name}"`);
      };
    }

    sheet.classList.add('open');
    document.body.style.overflow = 'hidden';
    if (nameInp) setTimeout(() => nameInp.focus(), 50);
  }

  function openImportProgramSheet() {
    const sheet = document.getElementById('sheet-import-program');
    const btnClose = document.getElementById('btn-close-import-program');
    const fileInp = document.getElementById('input-import-program-file');
    const txtInp = document.getElementById('textarea-import-program-json');
    const btnVal = document.getElementById('btn-validate-program-json');
    const errBox = document.getElementById('import-program-errors');
    const sumBox = document.getElementById('import-program-summary');
    const sumDetails = document.getElementById('import-summary-details');
    if (!sheet) return;

    if (fileInp) fileInp.value = '';
    if (txtInp) txtInp.value = '';
    if (errBox) { errBox.style.display = 'none'; errBox.innerHTML = ''; }
    if (sumBox) sumBox.style.display = 'none';

    let pendingValidJson = null;

    const close = () => {
      sheet.classList.remove('open');
      document.body.style.overflow = '';
    };
    if (btnClose) btnClose.onclick = close;
    sheet.onclick = (e) => { if (e.target === sheet) close(); };

    const runValidation = (rawStr) => {
      const check = StorageService.validateProgramJson(rawStr);
      if (!check.valid) {
        pendingValidJson = null;
        if (sumBox) sumBox.style.display = 'none';
        if (errBox) {
          errBox.style.display = 'block';
          errBox.innerHTML = `<strong>Validation failed:</strong><ul style="margin: 6px 0 0 16px; padding: 0;">${check.errors.map(e => `<li>${e}</li>`).join('')}</ul>`;
        }
        return false;
      }

      pendingValidJson = check.parsed;
      if (errBox) errBox.style.display = 'none';
      if (sumBox && sumDetails && check.summary) {
        const s = check.summary;
        const fmtDays = (arr) => arr.map((t, i) => `${DAY_SHORT[i]}: ${t}`).join(' · ');
        sumDetails.innerHTML = `
          <div><strong>${s.name}</strong> (default: ${s.defaultVariant})</div>
          <div style="color: var(--text-muted); font-size: 12px;">${s.sessionsCount} sessions · ${s.exercisesCount} strength exercises</div>
          <div style="font-size: 11px; color: var(--text-muted); margin-top: 4px;"><strong>3-day:</strong> ${fmtDays(s.schedule3Day)}</div>
          <div style="font-size: 11px; color: var(--text-muted);"><strong>2-day:</strong> ${fmtDays(s.schedule2Day)}</div>
        `;
        sumBox.style.display = 'block';
      }
      return true;
    };

    if (fileInp) {
      fileInp.onchange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (re) => {
          const content = String(re.target?.result || '');
          if (txtInp) txtInp.value = content;
          runValidation(content);
        };
        reader.readAsText(file);
      };
    }

    if (btnVal) {
      btnVal.onclick = () => {
        runValidation(txtInp?.value || '');
      };
    }

    const doImport = async (activate) => {
      if (!pendingValidJson) return;
      const created = await StorageService.importProgram(pendingValidJson, { activate });
      state.data = await StorageService.getState();
      close();
      updateActiveProgramLabel();
      renderTemplatesList();
      renderDayStrip();
      renderSessionView();
      showToast(activate ? `Imported & activated "${created.name}"` : `Imported "${created.name}"`);
    };

    document.getElementById('btn-import-prog-activate').onclick = () => doImport(true);
    document.getElementById('btn-import-prog-only').onclick = () => doImport(false);
    document.getElementById('btn-import-prog-cancel').onclick = close;

    sheet.classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  function downloadJsonFile(obj, filename) {
    const jsonStr = JSON.stringify(obj, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportActiveProgram() {
    const exported = StorageService.exportActiveProgramObject(state.data);
    const slug = String(exported.name || 'program').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'program';
    downloadJsonFile(exported, `${slug}.json`);
    showToast(`Exported "${exported.name}"`);
  }

  async function downloadExampleProgramFile() {
    try {
      const res = await fetch('./data/programs/muaythai-strength-v1.json');
      if (res.ok) {
        const json = await res.json();
        downloadJsonFile(json, 'muaythai-strength-v1.json');
        showToast('Downloaded example program file');
        return;
      }
    } catch (e) {
      // Fallback to embedded example object
    }
    downloadJsonFile(BUILTIN_EXAMPLE_PROGRAM, 'muaythai-strength-v1.json');
    showToast('Downloaded example program file');
  }

  async function copyProgramFormatInstructions() {
    const text = StorageService.getProgramFormatInstructionsText();
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        showToast('Copied format instructions to clipboard');
        return;
      }
    } catch (e) {}
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast('Copied format instructions');
  }

  async function fetchBuiltinProgramJson() {
    try {
      const res = await fetch('./data/programs/muaythai-strength-v1.json');
      if (res.ok) {
        return await res.json();
      }
    } catch (e) {}
    return BUILTIN_EXAMPLE_PROGRAM;
  }

  async function importBuiltinMuayThaiProgram(activate = true) {
    const existing = (state.data.programs || []).find(p => p && p.name === 'Muay Thai + Strength v1');
    if (existing) {
      if (activate) {
        await StorageService.switchProgram(existing.id);
        state.data = await StorageService.getState();
        updateActiveProgramLabel();
        renderTemplatesList();
        renderDayStrip();
        renderSessionView();
        showToast('Activated "Muay Thai + Strength v1"');
      }
      return existing;
    }

    const json = await fetchBuiltinProgramJson();
    const created = await StorageService.importProgram(json, { activate });
    state.data = await StorageService.getState();
    updateActiveProgramLabel();
    renderTemplatesList();
    renderDayStrip();
    renderSessionView();
    if (activate) showToast(`Activated "${created.name}"`);
    return created;
  }

  async function ensureBuiltinProgramOnStartup() {
    if (!state.data.settings) state.data.settings = {};
    const existing = (state.data.programs || []).find(p => p && p.name === 'Muay Thai + Strength v1');
    const prevProgramId = state.data.activeProgramId || 'default-program';

    // Always import built-in program via the normal import path and activate it on first install
    let builtinProg = existing;
    if (!builtinProg) {
      builtinProg = await StorageService.importProgram(BUILTIN_EXAMPLE_PROGRAM, { activate: true });
      state.data = await StorageService.getState();
      updateActiveProgramLabel();
      renderDayStrip();
      renderSessionView();
    }

    if (!state.data.settings.builtinV1PromptHandled) {
      const banner = document.getElementById('sheet-new-program-banner');
      const btnActivate = document.getElementById('btn-new-prog-activate');
      const btnLater = document.getElementById('btn-new-prog-later');
      if (banner && btnActivate && btnLater) {
        const closeBanner = () => {
          banner.classList.remove('open');
          document.body.style.overflow = '';
        };
        btnActivate.onclick = async () => {
          state.data.settings.builtinV1PromptHandled = true;
          await importBuiltinMuayThaiProgram(true);
          await saveState();
          closeBanner();
        };
        btnLater.onclick = async () => {
          state.data.settings.builtinV1PromptHandled = true;
          if (prevProgramId && prevProgramId !== builtinProg?.id) {
            await StorageService.switchProgram(prevProgramId);
            state.data = await StorageService.getState();
          }
          await saveState();
          updateActiveProgramLabel();
          renderDayStrip();
          renderSessionView();
          closeBanner();
        };
        banner.classList.add('open');
      }
    }
  }

  function swapArrayItems(arr, i, j) {
    if (j < 0 || j >= arr.length) return false;
    const temp = arr[i];
    arr[i] = arr[j];
    arr[j] = temp;
    return true;
  }

  function saveTemplateState() {
    const indicator = document.getElementById('editor-save-indicator');
    if (indicator) indicator.textContent = '…';
    saveState().then(() => {
      if (indicator) indicator.textContent = '✓';
    });
  }

  /* ==========================================================================
     Progress & Consistency View (Single Source of Truth: logs[date|id].status)
     ========================================================================== */

  function computeProgressStats() {
    const now = new Date();
    const todayKey = toLocalDateKey(now);
    const todayIsoWeek = getIsoWeekString(now);
    const monthPrefix = todayKey.slice(0, 7);

    const doneByDate = new Map();
    const skippedByDate = new Map();

    const logs = state.data?.logs || {};
    Object.keys(logs).forEach(key => {
      const log = logs[key];
      if (!log) return;
      const sessId = log.sessionId || (key.includes('|') ? key.split('|')[1] : '');
      if (isRestSessionId(sessId)) return;
      const dKey = getLogLocalDate(log, key);
      if (!dKey) return;

      if (isLogDone(log)) {
        if (!doneByDate.has(dKey)) doneByDate.set(dKey, []);
        doneByDate.get(dKey).push({ key, log });
      } else if (log.status === 'skipped') {
        if (!skippedByDate.has(dKey)) skippedByDate.set(dKey, []);
        skippedByDate.get(dKey).push({ key, log });
      }
    });

    // 1. Sessions this week (Monday-start ISO week in local time)
    const weekSchedule = getWeekSchedule(todayIsoWeek);
    const weekDates = getWeekDates(todayIsoWeek);
    const weekDateKeys = new Set(weekDates.map(toLocalDateKey));
    const weekPlanned = weekSchedule.filter(sid => !isRestSessionId(sid)).length;

    let weekDone = 0;
    weekDateKeys.forEach(dk => {
      const arr = doneByDate.get(dk);
      if (arr) weekDone += arr.length;
    });

    // 2. Sessions this month (local calendar month)
    let monthDone = 0;
    doneByDate.forEach((arr, dk) => {
      if (dk.startsWith(monthPrefix)) {
        monthDone += arr.length;
      }
    });

    // 3. Session streak (walk backward day by day in local time)
    let streak = 0;
    for (let offset = 0; offset < 365; offset++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
      const dKey = toLocalDateKey(d);
      const isoW = getIsoWeekString(d);
      const dIdx = getLocalDayIndex(d);
      const sched = getWeekSchedule(isoW);
      const sessId = sched[dIdx];

      const doneList = doneByDate.get(dKey) || [];
      const skippedList = skippedByDate.get(dKey) || [];

      if (doneList.length > 0) {
        streak += doneList.length;
      } else if (isRestSessionId(sessId)) {
        continue;
      } else if (dKey === todayKey && skippedList.length === 0) {
        // Today is not finished yet; does not break streak
        continue;
      } else {
        break;
      }
    }

    return {
      weekDone,
      weekPlanned,
      monthDone,
      streak,
      todayKey,
      todayIsoWeek,
      doneByDate,
      skippedByDate
    };
  }

  function calculateSessionStreak() {
    return computeProgressStats().streak;
  }

  function renderProgressView() {
    // Re-sync from storage to avoid stale renders
    state.data = StorageService.getStateSync();
    const stats = computeProgressStats();

    // Show overview by default if not in detail view
    const overviewEl = document.getElementById('progress-overview-view');
    const detailEl = document.getElementById('progress-detail-view');
    if (overviewEl && detailEl && !state.expandedProgressExerciseId) {
      overviewEl.style.display = 'block';
      detailEl.style.display = 'none';
    }

    // 1. Hero stats
    const streakEl = document.getElementById('overview-streak-count');
    const weekEl = document.getElementById('overview-week-count');
    const monthEl = document.getElementById('overview-month-count');
    if (streakEl) streakEl.textContent = String(stats.streak);
    if (weekEl) weekEl.textContent = `${stats.weekDone} / ${stats.weekPlanned}`;
    if (monthEl) monthEl.textContent = String(stats.monthDone);

    // 2. 8-Week Consistency Dot Grid
    renderConsistencyGrid8W(stats);

    // 3. Compact Exercise List with counts & sparklines
    renderOverviewExerciseList();

    // If a detail view is currently open, refresh it too
    if (state.expandedProgressExerciseId) {
      renderExerciseDetailContent(state.expandedProgressExerciseId);
    }
  }

  function renderConsistencyGrid8W(stats) {
    const gridEl = document.getElementById('overview-consistency-grid');
    if (!gridEl) return;

    const dayLetters = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    const dayColHtml = `
      <div class="grid-day-labels-col" aria-hidden="true">
        <span class="grid-col-label">&nbsp;</span>
        ${dayLetters.map(l => `<div class="grid-day-label">${l}</div>`).join('')}
      </div>
    `;

    const cols = [dayColHtml];
    for (let wOffset = -7; wOffset <= 0; wOffset++) {
      const isoW = shiftIsoWeek(stats.todayIsoWeek, wOffset);
      const { weekNumber } = parseIsoWeek(isoW);
      const dates = getWeekDates(isoW);
      const schedule = getWeekSchedule(isoW);
      const isCurrentWeek = (wOffset === 0);

      const dotsHtml = dates.map((d, dIdx) => {
        const dKey = toLocalDateKey(d);
        const sessId = schedule[dIdx];
        const doneList = stats.doneByDate.get(dKey) || [];
        const skippedList = stats.skippedByDate.get(dKey) || [];
        const isRest = isRestSessionId(sessId);

        let cls = 'dot-planned';
        let label = `${dKey} (${DAY_SHORT[dIdx]}): planned`;
        if (doneList.length > 0) {
          cls = 'dot-done';
          label = `${dKey} (${DAY_SHORT[dIdx]}): done`;
        } else if (skippedList.length > 0) {
          cls = 'dot-skipped';
          label = `${dKey} (${DAY_SHORT[dIdx]}): skipped`;
        } else if (isRest) {
          cls = 'dot-rest';
          label = `${dKey} (${DAY_SHORT[dIdx]}): rest`;
        } else if (dKey < stats.todayKey) {
          cls = 'dot-missed';
          label = `${dKey} (${DAY_SHORT[dIdx]}): missed`;
        }

        return `<div class="dot-cell" title="${label}"><span class="${cls}"></span></div>`;
      }).join('');

      cols.push(`
        <div class="grid-week-col">
          <span class="grid-col-label ${isCurrentWeek ? 'current' : ''}">W${weekNumber}</span>
          ${dotsHtml}
        </div>
      `);
    }

    gridEl.innerHTML = cols.join('');
  }

  function collectExerciseSeries() {
    const exData = new Map(); // exerciseId -> { id, name, points: [{ dateKey, dateStr, kg, epley }] }
    const logs = state.data?.logs || {};
    const entries = Object.keys(logs)
      .map(key => ({ key, log: logs[key], dateKey: getLogLocalDate(logs[key], key) || '' }))
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

    entries.forEach(({ log, dateKey }) => {
      if (!log || !Array.isArray(log.exercises)) return;
      log.exercises.forEach(ex => {
        if (!ex || !ex.exerciseId) return;
        const doneSets = (ex.sets || []).filter(s => s && s.done && Number(s.kg) > 0 && Number(s.reps) > 0);
        if (doneSets.length === 0) return;

        let topKg = 0;
        let best1RM = 0;
        doneSets.forEach(s => {
          const kg = Number(s.kg);
          const r = Number(s.reps);
          const epley = Math.round(kg * (1 + r / 30));
          if (kg > topKg) topKg = kg;
          if (epley > best1RM) best1RM = epley;
        });

        if (!exData.has(ex.exerciseId)) {
          exData.set(ex.exerciseId, {
            id: ex.exerciseId,
            name: ex.name || state.data.library?.[ex.exerciseId]?.name || ex.exerciseId,
            points: []
          });
        }

        const dObj = dateKey ? parseLocalDateKey(dateKey) : null;
        const dateStr = dObj ? `${dObj.getDate()} ${dObj.toLocaleString('en-US', { month: 'short' })}` : dateKey;
        exData.get(ex.exerciseId).points.push({ dateKey, dateStr, kg: topKg, epley: best1RM });
      });
    });

    return exData;
  }

  function generateSparklineSvg(points) {
    if (!points || points.length === 0) return '';
    const W = 48;
    const H = 18;
    const pad = 2;
    const vals = points.map(p => p.kg);
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const range = (maxV - minV) || 1;

    if (points.length === 1) {
      return `<svg class="overview-ex-sparkline" viewBox="0 0 ${W} ${H}"><circle cx="${W / 2}" cy="${H / 2}" r="2.5" fill="var(--accent)"/></svg>`;
    }

    const coords = points.map((p, idx) => {
      const x = pad + (idx / (points.length - 1)) * (W - pad * 2);
      const y = pad + (H - pad * 2) - ((p.kg - minV) / range) * (H - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');

    return `<svg class="overview-ex-sparkline" viewBox="0 0 ${W} ${H}"><polyline fill="none" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" points="${coords}"/></svg>`;
  }

  function renderOverviewExerciseList() {
    const listEl = document.getElementById('overview-exercise-list');
    if (!listEl) return;

    const exMap = collectExerciseSeries();
    const items = Array.from(exMap.values()).sort((a, b) => b.points.length - a.points.length);

    if (items.length === 0) {
      listEl.innerHTML = `<div style="padding: 16px; font-size: 13px; color: var(--text-dim); text-align: center;">No exercises logged yet</div>`;
      return;
    }

    listEl.innerHTML = items.map(item => {
      const latest = item.points[item.points.length - 1];
      return `
        <div class="overview-exercise-row" data-overview-ex="${item.id}">
          <span class="overview-ex-name">${item.name}</span>
          <span class="overview-ex-count">${item.points.length}×</span>
          <span class="overview-ex-weight">${latest ? `${latest.kg} kg` : '—'}</span>
          ${generateSparklineSvg(item.points.slice(-8))}
          <span class="overview-ex-chevron">›</span>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-overview-ex]').forEach(row => {
      row.addEventListener('click', () => {
        openExerciseDetail(row.dataset.overviewEx);
      });
    });
  }

  function openExerciseDetail(exerciseId) {
    state.expandedProgressExerciseId = exerciseId;
    const overviewEl = document.getElementById('progress-overview-view');
    const detailEl = document.getElementById('progress-detail-view');
    if (overviewEl) overviewEl.style.display = 'none';
    if (detailEl) detailEl.style.display = 'block';
    renderExerciseDetailContent(exerciseId);
  }

  function closeExerciseDetail() {
    state.expandedProgressExerciseId = null;
    const overviewEl = document.getElementById('progress-overview-view');
    const detailEl = document.getElementById('progress-detail-view');
    if (detailEl) detailEl.style.display = 'none';
    if (overviewEl) overviewEl.style.display = 'block';
  }

  function renderExerciseDetailContent(exerciseId) {
    const titleEl = document.getElementById('progress-detail-title');
    const box = document.getElementById('progress-detail-content');
    if (!box) return;

    const exMap = collectExerciseSeries();
    const entry = exMap.get(exerciseId);
    const name = entry?.name || state.data.library?.[exerciseId]?.name || exerciseId;
    if (titleEl) titleEl.textContent = name;

    const points = entry?.points || [];
    if (points.length === 0) {
      box.innerHTML = `<p style="font-size: 13px; color: var(--text-dim); text-align: center; padding: var(--space-3);">No data yet</p>`;
      return;
    }

    const W = 400;
    const H = 160;
    const padL = 40;
    const padR = 20;
    const padT = 20;
    const padB = 30;

    const values = points.map(p => p.kg);
    const minVal = Math.max(0, Math.floor(Math.min(...values) * 0.9));
    const maxVal = Math.ceil(Math.max(...values) * 1.1) || 100;
    const range = (maxVal - minVal) || 1;

    const chartW = W - padL - padR;
    const chartH = H - padT - padB;

    const getX = (idx) => points.length === 1 ? padL + chartW / 2 : padL + (idx / (points.length - 1)) * chartW;
    const getY = (val) => padT + chartH - ((val - minVal) / range) * chartH;

    let pathD = '';
    points.forEach((p, idx) => {
      const x = getX(idx);
      const y = getY(p.kg);
      pathD += (idx === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`);
    });

    const circles = points.map((p, idx) => {
      const x = getX(idx);
      const y = getY(p.kg);
      return `<circle cx="${x}" cy="${y}" r="4" fill="var(--accent)" />
              <text x="${x}" y="${H - 10}" fill="var(--text-dim)" font-size="10" text-anchor="middle">${p.dateStr}</text>`;
    }).join('');

    const historyRows = [...points].reverse().map(p => `
      <div class="overview-exercise-row" style="cursor: default;">
        <span class="overview-ex-name" style="font-weight: 500;">${p.dateStr}</span>
        <span class="overview-ex-weight">${p.kg} kg</span>
        <span class="overview-ex-count" style="min-width: 72px;">est 1RM ${p.epley}</span>
      </div>
    `).join('');

    box.innerHTML = `
      <div style="background: var(--bg-surface); border: 1px solid var(--line-hairline); border-radius: var(--radius-md); padding: 12px; margin-bottom: 16px;">
        <svg viewBox="0 0 ${W} ${H}" style="width: 100%; height: auto; max-height: 180px;">
          <line x1="${padL}" y1="${getY(minVal)}" x2="${W - padR}" y2="${getY(minVal)}" stroke="var(--line-subtle)" stroke-width="1" />
          <line x1="${padL}" y1="${getY(maxVal)}" x2="${W - padR}" y2="${getY(maxVal)}" stroke="var(--line-subtle)" stroke-width="1" />
          <text x="${padL - 6}" y="${getY(minVal) + 4}" fill="var(--text-dim)" font-size="10" text-anchor="end">${minVal}</text>
          <text x="${padL - 6}" y="${getY(maxVal) + 4}" fill="var(--text-dim)" font-size="10" text-anchor="end">${maxVal}</text>
          <path d="${pathD}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" />
          ${circles}
        </svg>
      </div>
      <div class="overview-exercise-list">${historyRows}</div>
    `;
  }

  /* ==========================================================================
     Sample Data Helpers (Tagged with sample: true)
     ========================================================================== */

  function loadSampleData() {
    const now = new Date();
    const todayKey = toLocalDateKey(now);
    let added = 0;

    for (let offset = 1; offset <= 21; offset++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
      const dKey = toLocalDateKey(d);
      const isoW = getIsoWeekString(d);
      const dIdx = getLocalDayIndex(d);
      const sched = getWeekSchedule(isoW);
      const sessId = sched[dIdx];
      if (isRestSessionId(sessId)) continue;

      const key = getLogKeyByDate(dKey, sessId);
      if (state.data.logs[key]) continue;

      const tpl = state.data.templates[sessId] || { main: [] };
      const finishedIso = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 19, 30, 0).toISOString();
      const startedIso = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 18, 30, 0).toISOString();

      const progressStep = Math.floor((21 - offset) / 7) * 2.5;
      const exercises = (tpl.kind === 'strength' ? (tpl.main || []) : []).map((m, i) => {
        const baseKg = 40 + i * 10 + progressStep;
        const sets = [];
        for (let s = 0; s < (m.sets || 3); s++) {
          sets.push({ kg: baseKg, reps: m.repMax || 10, done: true });
        }
        return { exerciseId: m.exerciseId, name: m.name, weightKg: baseKg, sets, note: '' };
      });

      state.data.logs[key] = {
        id: key,
        date: dKey,
        isoWeek: isoW,
        dayIndex: dIdx,
        sessionId: sessId,
        status: 'done',
        startedAt: startedIso,
        finishedAt: finishedIso,
        sample: true,
        exercises,
        sessionNote: 'Sample session',
        rpe: tpl.kind === 'muay-thai' ? 8 : null,
        duration: tpl.kind === 'cardio-mobility' ? 40 : null
      };
      added++;
    }

    saveState();
    renderDayStrip();
    renderSessionView();
    if (state.activeTab === 'progress') renderProgressView();
    showToast(`Loaded ${added} sample sessions`);
  }

  function removeSampleData() {
    let removed = 0;
    Object.keys(state.data.logs || {}).forEach(k => {
      if (state.data.logs[k]?.sample) {
        delete state.data.logs[k];
        removed++;
      }
    });
    saveState();
    renderDayStrip();
    renderSessionView();
    if (state.activeTab === 'progress') renderProgressView();
    showToast(`Removed ${removed} sample sessions`);
  }

  /* ==========================================================================
     Settings View & Backups
     ========================================================================== */

  function renderSettingsSheet() {
    const backupLabel = document.getElementById('label-last-backup');
    if (backupLabel) {
      if (state.data.settings?.lastBackup) {
        const d = new Date(state.data.settings.lastBackup);
        backupLabel.textContent = toLocalDateKey(d);
      } else {
        backupLabel.textContent = 'Never';
      }
    }

    const selectTheme = document.getElementById('select-theme');
    if (selectTheme) {
      selectTheme.value = state.data.settings?.theme || 'auto';
    }

    const versionTag = document.querySelector('.app-version-tag');
    if (versionTag) {
      versionTag.textContent = `Training Planner ${APP_VERSION}`;
    }
  }

  /* ==========================================================================
     Global State & Event Wiring
     ========================================================================== */

  async function saveState() {
    return StorageService.saveState(state.data);
  }

  function switchTab(tabId) {
    state.activeTab = tabId;

    // View panes
    document.querySelectorAll('.view-pane').forEach(p => p.classList.remove('active'));
    const targetPane = document.getElementById(`view-${tabId}`);
    if (targetPane) targetPane.classList.add('active');

    // Desktop nav links
    document.querySelectorAll('.nav-link').forEach(link => {
      link.classList.toggle('active', link.dataset.tab === tabId);
    });

    // Mobile tab buttons
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tabId);
    });

    if (tabId === 'plan') {
      renderDayStrip();
      renderSessionView();
    } else if (tabId === 'templates') {
      renderTemplatesList();
    } else if (tabId === 'progress') {
      renderProgressView();
    }
  }

  function initApp() {
    // 1. Load data
    state.data = StorageService.getStateSync();

    // 2. Set current date & ISO week
    const now = new Date();
    state.todayIsoWeek = getIsoWeekString(now);
    state.todayDayIndex = (now.getDay() + 6) % 7;
    state.currentIsoWeek = state.todayIsoWeek;
    state.selectedDayIndex = state.todayDayIndex;

    // 3. Apply theme
    applyTheme(state.data.settings?.theme || 'auto');

    // 4. Register Service Worker & handle one-time controllerchange reload
    if ('serviceWorker' in navigator) {
      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!refreshing) {
          refreshing = true;
          window.location.reload();
        }
      });
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(console.warn);
      });
    }
    StorageService.requestPersist();

    // 5. Wire Navigation Events
    document.querySelectorAll('[data-tab]').forEach(el => {
      el.addEventListener('click', () => {
        unlockAudioContext();
        switchTab(el.dataset.tab);
      });
    });

    // Week navigation buttons
    document.getElementById('btn-prev-week').addEventListener('click', () => {
      state.currentIsoWeek = shiftIsoWeek(state.currentIsoWeek, -1);
      renderDayStrip();
      renderSessionView();
    });

    document.getElementById('btn-next-week').addEventListener('click', () => {
      state.currentIsoWeek = shiftIsoWeek(state.currentIsoWeek, 1);
      renderDayStrip();
      renderSessionView();
    });

    document.getElementById('label-week-current').addEventListener('click', () => {
      state.currentIsoWeek = state.todayIsoWeek;
      state.selectedDayIndex = state.todayDayIndex;
      renderDayStrip();
      renderSessionView();
    });

    // 3-Day vs 2-Day toggle
    document.getElementById('btn-variant-3day').addEventListener('click', () => {
      if (!state.data.weeks[state.currentIsoWeek]) {
        state.data.weeks[state.currentIsoWeek] = { id: state.currentIsoWeek, planVariant: '3-day', moves: {} };
      }
      state.data.weeks[state.currentIsoWeek].planVariant = '3-day';
      saveState();
      renderDayStrip();
      renderSessionView();
    });

    document.getElementById('btn-variant-2day').addEventListener('click', () => {
      if (!state.data.weeks[state.currentIsoWeek]) {
        state.data.weeks[state.currentIsoWeek] = { id: state.currentIsoWeek, planVariant: '2-day', moves: {} };
      }
      state.data.weeks[state.currentIsoWeek].planVariant = '2-day';
      saveState();
      renderDayStrip();
      renderSessionView();
    });

    // Rest timer buttons
    document.getElementById('btn-timer-sub15').addEventListener('click', () => adjustRestTimer(-15));
    document.getElementById('btn-timer-add15').addEventListener('click', () => adjustRestTimer(15));
    document.getElementById('btn-timer-toggle').addEventListener('click', togglePauseRestTimer);
    document.getElementById('btn-timer-skip').addEventListener('click', stopRestTimer);

    // Reschedule sheet close
    document.getElementById('btn-close-reschedule').addEventListener('click', closeRescheduleSheet);

    // Settings sheet open/close
    document.getElementById('btn-open-settings').addEventListener('click', () => {
      renderSettingsSheet();
      document.getElementById('sheet-settings').classList.add('open');
      document.body.style.overflow = 'hidden';
    });
    document.getElementById('btn-close-settings').addEventListener('click', () => {
      document.getElementById('sheet-settings').classList.remove('open');
      document.body.style.overflow = '';
    });

    // Theme selector
    document.getElementById('select-theme').addEventListener('change', (e) => {
      state.data.settings.theme = e.target.value;
      applyTheme(e.target.value);
      saveState();
    });

    // Export / Import
    document.getElementById('btn-export-backup').addEventListener('click', async () => {
      await StorageService.exportData();
      renderSettingsSheet();
    });

    const fileInput = document.getElementById('input-import-file');
    fileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = async (re) => {
        try {
          const mode = confirm('Choose import mode:\nClick OK to MERGE with existing data.\nClick CANCEL to REPLACE everything.') ? 'merge' : 'replace';
          state.data = await StorageService.importData(re.target.result, mode);
          alert('Data imported successfully.');
          document.getElementById('sheet-settings').classList.remove('open');
          document.body.style.overflow = '';
          switchTab('plan');
        } catch (err) {
          alert(`Import failed: ${err.message}`);
        }
      };
      reader.readAsText(file);
    });

    // Reset All Templates
    document.getElementById('btn-reset-all-templates').addEventListener('click', async () => {
      if (confirm('Reset all templates to default? This will overwrite your custom templates.')) {
        await StorageService.resetAllTemplates();
        state.data = await StorageService.getState();
        alert('All templates reset to default.');
        renderTemplatesList();
      }
    });

    // Delete All Data
    document.getElementById('btn-delete-all-data').addEventListener('click', async () => {
      if (confirm('Warning: This will delete ALL workout history, templates, and settings. Are you sure?')) {
        if (confirm('Final confirmation: Delete all data permanently?')) {
          await StorageService.resetAll();
          state.data = await StorageService.getState();
          alert('All data deleted.');
          window.location.reload();
        }
      }
    });

    // Toast Undo button
    document.getElementById('btn-toast-undo').addEventListener('click', () => {
      if (typeof state.undoCallback === 'function') {
        state.undoCallback();
      }
      hideToast();
    });

    // Template Editor Back button
    document.getElementById('btn-back-to-templates').addEventListener('click', () => {
      state.activeTemplateId = null;
      setTemplatesViewMode(state.templatesViewMode);
    });

    // Templates Tab Segmented Control (Sessions | Week)
    const btnModeSessions = document.getElementById('btn-tpl-mode-sessions');
    const btnModeWeek = document.getElementById('btn-tpl-mode-week');
    if (btnModeSessions) {
      btnModeSessions.addEventListener('click', () => {
        unlockAudioContext();
        setTemplatesViewMode('sessions');
      });
    }
    if (btnModeWeek) {
      btnModeWeek.addEventListener('click', () => {
        unlockAudioContext();
        setTemplatesViewMode('week');
      });
    }

    // Programs picker button in Templates header
    const btnOpenPrograms = document.getElementById('btn-open-programs');
    if (btnOpenPrograms) {
      btnOpenPrograms.addEventListener('click', () => {
        unlockAudioContext();
        openProgramsSheet();
      });
    }
    updateActiveProgramLabel();

    // New session button
    const btnNewSession = document.getElementById('btn-new-session');
    if (btnNewSession) {
      btnNewSession.addEventListener('click', () => {
        unlockAudioContext();
        openNewSessionSheet();
      });
    }

    // Set default split toggle in Week schedule editor (3-day | 2-day)
    const setDefaultSplit = (newDefault) => {
      state.data.defaultVariant = newDefault;
      const activeProg = StorageService.getActiveProgram(state.data);
      if (activeProg) activeProg.defaultVariant = newDefault;
      saveState();
      renderTemplatesWeekView();
      renderDayStrip();
      renderSessionView();
      showToast(`Default split set to ${newDefault}`);
    };
    const btnDefSplit3 = document.getElementById('btn-default-split-3day');
    const btnDefSplit2 = document.getElementById('btn-default-split-2day');
    if (btnDefSplit3) {
      btnDefSplit3.addEventListener('click', () => {
        unlockAudioContext();
        setDefaultSplit('3-day');
      });
    }
    if (btnDefSplit2) {
      btnDefSplit2.addEventListener('click', () => {
        unlockAudioContext();
        setDefaultSplit('2-day');
      });
    }

    // Week view variant toggle (3-day | 2-day)
    const btnWeek3 = document.getElementById('btn-tpl-week-3day');
    const btnWeek2 = document.getElementById('btn-tpl-week-2day');
    if (btnWeek3) {
      btnWeek3.addEventListener('click', () => {
        state.templatesWeekVariant = '3-day';
        renderTemplatesWeekView();
      });
    }
    if (btnWeek2) {
      btnWeek2.addEventListener('click', () => {
        state.templatesWeekVariant = '2-day';
        renderTemplatesWeekView();
      });
    }

    // Reset week schedule to default
    const btnResetWeek = document.getElementById('btn-reset-week-schedule');
    if (btnResetWeek) {
      btnResetWeek.addEventListener('click', () => {
        const variant = state.templatesWeekVariant || '3-day';
        showConfirmModal(
          'Reset week schedule?',
          `Reset the ${variant} schedule to default?`,
          async () => {
            await StorageService.resetWeekSchedule(variant);
            state.data = await StorageService.getState();
            renderTemplatesWeekView();
            renderDayStrip();
            renderSessionView();
            showToast(`Reset ${variant} schedule to default`);
          }
        );
      });
    }

    // Session Editor "⋯" menu button
    const btnEditorMore = document.getElementById('btn-editor-more');
    if (btnEditorMore) {
      btnEditorMore.addEventListener('click', () => {
        unlockAudioContext();
        openEditorMoreMenu();
      });
    }

    // Template Editor Quick Add inputs
    setupQuickAddInputs();

    // Reset individual template button
    document.getElementById('btn-reset-template').addEventListener('click', () => {
      if (!state.activeTemplateId) return;
      const tpl = state.data.templates[state.activeTemplateId];
      const title = tpl?.title || tpl?.name || state.activeTemplateId;
      showConfirmModal('Reset session?', `Reset "${title}" to original default?`, async () => {
        await StorageService.resetTemplate(state.activeTemplateId);
        state.data = await StorageService.getState();
        openTemplateEditor(state.activeTemplateId);
        renderDayStrip();
        renderSessionView();
      });
    });

    // Progress Detail Back button
    const btnBackOverview = document.getElementById('btn-back-to-overview');
    if (btnBackOverview) {
      btnBackOverview.addEventListener('click', closeExerciseDetail);
    }

    // Sample data buttons in Settings
    const btnLoadSample = document.getElementById('btn-load-sample-data');
    if (btnLoadSample) {
      btnLoadSample.addEventListener('click', loadSampleData);
    }
    const btnRemoveSample = document.getElementById('btn-remove-sample-data');
    if (btnRemoveSample) {
      btnRemoveSample.addEventListener('click', removeSampleData);
    }

    // Update Settings version label on startup
    const versionTag = document.querySelector('.app-version-tag');
    if (versionTag) {
      versionTag.textContent = `Training Planner ${APP_VERSION}`;
    }

    // 6. Initial Render & Built-in Program Installation
    switchTab('plan');
    ensureBuiltinProgramOnStartup();
  }

  function setupQuickAddInputs() {
    // Quick add warmup
    const qWarmup = document.getElementById('quick-add-warmup');
    if (qWarmup) {
      qWarmup.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const val = qWarmup.value.trim();
          if (!val) return;
          const template = state.data.templates[state.activeTemplateId];
          if (template) {
            if (!template.warmup) template.warmup = [];
            val.split('\n').map(l => l.trim()).filter(Boolean).forEach(line => {
              template.warmup.push({ name: line });
            });
            qWarmup.value = '';
            saveTemplateState();
            renderTemplateEditorSections();
          }
        }
      });
    }

    // Quick add main exercises
    const qMain = document.getElementById('quick-add-main');
    if (qMain) {
      qMain.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const val = qMain.value.trim();
          if (!val) return;
          const template = state.data.templates[state.activeTemplateId];
          if (template) {
            if (!template.main) template.main = [];
            val.split('\n').map(l => l.trim()).filter(Boolean).forEach(line => {
              if (getSessionType(template) !== 'strength') {
                template.main.push({ name: line });
                return;
              }
              const parsed = StorageService.parseQuickAdd(line, state.data.library);
              if (parsed) {
                // Ensure in library
                if (!state.data.library[parsed.exerciseId]) {
                  state.data.library[parsed.exerciseId] = {
                    id: parsed.exerciseId,
                    name: parsed.name,
                    tip: '',
                    defaultSets: parsed.sets,
                    repMin: parsed.repMin,
                    repMax: parsed.repMax,
                    repRange: parsed.repRange,
                    restSec: parsed.restSec,
                    lastWeightKg: null,
                    pinnedNote: '',
                    alternatives: []
                  };
                }
                template.main.push(parsed);
              }
            });
            qMain.value = '';
            saveTemplateState();
            renderTemplateEditorSections();
          }
        }
      });
    }

    // Quick add cooldown
    const qCooldown = document.getElementById('quick-add-cooldown');
    if (qCooldown) {
      qCooldown.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const val = qCooldown.value.trim();
          if (!val) return;
          const template = state.data.templates[state.activeTemplateId];
          if (template) {
            if (!template.cooldown) template.cooldown = [];
            val.split('\n').map(l => l.trim()).filter(Boolean).forEach(line => {
              template.cooldown.push({ name: line });
            });
            qCooldown.value = '';
            saveTemplateState();
            renderTemplateEditorSections();
          }
        }
      });
    }
  }

  function applyTheme(theme) {
    document.body.className = `theme-${theme}`;
  }

  /* ==========================================================================
     Self-Test (Not shown in UI; invoke window.selfTest() in console)
     ========================================================================== */
  window.selfTest = function selfTest() {
    const prevWeek = state.currentIsoWeek;
    const prevDayIdx = state.selectedDayIndex;
    const prevTab = state.activeTab;

    const now = new Date();
    const todayIsoWeek = getIsoWeekString(now);
    const todayDayIdx = getLocalDayIndex(now);
    const schedule = getWeekSchedule(todayIsoWeek);

    let testDayIdx = todayDayIdx;
    let testSessionId = schedule[testDayIdx];
    if (isRestSessionId(testSessionId)) {
      const nonRestIdx = schedule.findIndex(sid => !isRestSessionId(sid));
      if (nonRestIdx === -1) {
        const msg = 'FAIL: No non-rest session found in current week schedule';
        console.log(msg);
        return msg;
      }
      testDayIdx = nonRestIdx;
      testSessionId = schedule[testDayIdx];
    }

    const testLocalDate = getLocalDateForWeekDay(todayIsoWeek, testDayIdx);
    const testKey = getLogKeyByDate(testLocalDate, testSessionId);
    const hadOriginal = Object.prototype.hasOwnProperty.call(state.data.logs, testKey);
    const originalSnapshot = hadOriginal ? JSON.parse(JSON.stringify(state.data.logs[testKey])) : null;

    let result = 'PASS';
    try {
      // Establish clean baseline without this day's log
      if (hadOriginal) {
        delete state.data.logs[testKey];
      }
      state.currentIsoWeek = todayIsoWeek;
      state.selectedDayIndex = testDayIdx;
      renderDayStrip();
      const before = computeProgressStats();

      // Create temporary log for today's session and mark done via the same button handler
      const tempLog = getOrCreateLog(todayIsoWeek, testDayIdx, testSessionId);
      const template = state.data.templates[testSessionId] || { id: testSessionId, kind: 'strength', shortTitle: testSessionId };
      handleMarkAsDone(tempLog, template, { skipConfirm: true, silent: true });

      renderProgressView();
      const after = computeProgressStats();

      const storedLog = state.data.logs[testKey];
      if (!storedLog || storedLog.status !== 'done') {
        throw new Error(`Expected logs["${testKey}"].status === "done", got "${storedLog?.status}"`);
      }
      if (!storedLog.startedAt || !storedLog.finishedAt) {
        throw new Error('Expected startedAt and finishedAt to be populated');
      }
      if (after.weekDone !== before.weekDone + 1) {
        throw new Error(`Expected weekDone to increase from ${before.weekDone} to ${before.weekDone + 1}, got ${after.weekDone}`);
      }
      const weekCountText = document.getElementById('overview-week-count')?.textContent?.trim();
      const expectedWeekText = `${after.weekDone} / ${after.weekPlanned}`;
      if (weekCountText !== expectedWeekText) {
        throw new Error(`Expected #overview-week-count to be "${expectedWeekText}", got "${weekCountText}"`);
      }
      if (testDayIdx === todayDayIdx) {
        if (after.streak !== before.streak + 1 || after.streak < 1) {
          throw new Error(`Expected streak to increase from ${before.streak} to ${before.streak + 1}, got ${after.streak}`);
        }
      } else if (after.streak < before.streak) {
        throw new Error(`Expected streak not to decrease (before=${before.streak}, after=${after.streak})`);
      }

      const doneDot = document.querySelector(`#day-strip-container .day-pill[data-day-index="${testDayIdx}"] .day-pill-dot.done`);
      if (!doneDot) {
        throw new Error(`Expected week strip pill for day ${testDayIdx} to show .day-pill-dot.done`);
      }
    } catch (err) {
      result = `FAIL: ${err.message || err}`;
    } finally {
      // Clean up temporary log and restore original state
      if (hadOriginal) {
        state.data.logs[testKey] = originalSnapshot;
      } else {
        delete state.data.logs[testKey];
      }
      state.currentIsoWeek = prevWeek;
      state.selectedDayIndex = prevDayIdx;
      saveState();
      renderDayStrip();
      renderSessionView();
      if (prevTab === 'progress') {
        renderProgressView();
      }
    }

    console.log(result);
    return result;
  };

  // Start app
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }

})();
