/**
 * Training Planner PWA - Active Focus Workout Logger UI (Phase 3)
 * Zero timers, zero forced +2.5 kg increments, zero gamification clutter.
 * Supports: Strength Active Focus, Cardio/Intervals logger, Micro-routine checklist,
 * auto-saved drafts, and calm Completion summary.
 */
(function (rootScope) {
  'use strict';

  const CARDIO_VARIANTS = ['run', 'bike', 'elliptical', 'bag', 'other'];

  const uiState = {
    hooks: {},
    mode: null, // 'strength' | 'cardio' | 'intervals' | 'micro' | 'complete' | null
    draft: null,
    context: null, // { model, programEntry }
    subSheetMode: null, // 'overview' | 'exit' | null
    infoOpen: false,
    noteOpen: false,
    editingCell: null, // { exIdx, setIdx, field: 'weight'|'reps'|'durationSec' }
    poppedKeys: new Set(),
    completionSummary: null
  };

  function tr(key, params) {
    return typeof window.t === 'function' ? window.t(key, params) : key;
  }

  function currentLang() {
    return typeof window.getAppLanguage === 'function' ? window.getAppLanguage() : 'nl';
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function syncAppState() {
    if (typeof uiState.hooks.onStateChange === 'function') {
      uiState.hooks.onStateChange();
    }
  }

  function notifyFinished() {
    if (typeof uiState.hooks.onWorkoutFinished === 'function') {
      uiState.hooks.onWorkoutFinished();
    }
  }

  function formatWeight(w) {
    if (w === null || w === undefined || w === '' || !Number.isFinite(Number(w))) return '—';
    const num = Number(w);
    return Number.isInteger(num) ? `${num} kg` : `${num.toFixed(1)} kg`;
  }

  function formatEffortLabel(effort) {
    if (effort === 'hard') return tr('wo_effort_hard');
    if (effort === 'easy') return tr('wo_effort_easy');
    if (effort === 'good') return tr('wo_effort_good');
    return '';
  }

  function formatVariantLabel(variant) {
    return tr(`wo_variant_${CARDIO_VARIANTS.includes(variant) ? variant : 'other'}`);
  }

  function formatPrepMeta(item) {
    const parts = [];
    if (item.sets) parts.push(`${item.sets}×`);
    if (item.reps) parts.push(item.sets ? `${item.reps}` : `${item.reps} reps`);
    else if (item.durationSec) parts.push(`${item.durationSec}s`);
    let str = parts.join('');
    if (item.perSide) str = str ? `${str} · ${tr('program_per_side')}` : tr('program_per_side');
    return str;
  }

  function formatGoalLine(ex) {
    const parts = [];
    const setsCount = ex.targetSets || ex.sets || 1;
    let main = `${setsCount} × `;
    if (ex.durationSec) {
      main += `${ex.durationSec}s`;
    } else if (ex.repMax && ex.repMax !== ex.repMin) {
      main += `${ex.repMin}–${ex.repMax}`;
    } else {
      main += `${ex.repMin}`;
    }
    parts.push(main);
    if (ex.perSide) parts.push(tr('program_per_side'));
    if (Number.isInteger(ex.restSec) && ex.restSec > 0) parts.push(tr('program_rest_sec', { sec: ex.restSec }));
    if (ex.tempo) parts.push(tr('program_tempo', { tempo: ex.tempo }));
    return parts.join(' · ');
  }

  function buildHintText(progCtx) {
    if (!progCtx || progCtx.hintKind === 'calibration') {
      return { kind: 'calibration', text: tr('wo_hint_calibration') };
    }
    const s = progCtx.summary;
    if (!s) return null;

    if (progCtx.hintKind === 'ready-to-increase') {
      const eff = formatEffortLabel(s.effort).toLowerCase();
      if (s.isDuration) {
        return {
          kind: 'ready-to-increase',
          text: tr('wo_hint_ready_duration', { sets: s.setsCount, sec: s.durationSec, effort: eff })
        };
      }
      const repsText = s.minReps === s.maxReps ? String(s.maxReps) : `${s.minReps}–${s.maxReps}`;
      if (s.weight !== null) {
        return {
          kind: 'ready-to-increase',
          text: tr('wo_hint_ready_weight', { sets: s.setsCount, reps: repsText, weight: s.weight, effort: eff })
        };
      }
      return {
        kind: 'ready-to-increase',
        text: tr('wo_hint_ready_no_weight', { sets: s.setsCount, reps: repsText, effort: eff })
      };
    }

    const detail = s.isDuration
      ? s.durationsList.map((d) => `${d}s`).join(', ')
      : s.repsList.join(', ');
    if (s.weight !== null) {
      return {
        kind: 'reference',
        text: tr('wo_hint_ref_weight', { weight: s.weight, detail })
      };
    }
    return {
      kind: 'reference',
      text: tr('wo_hint_ref_no_weight', { detail })
    };
  }

  function persistDraft() {
    if (!uiState.draft || uiState.mode === 'complete' || uiState.mode === 'micro') return;
    uiState.draft.updatedAt = new Date().toISOString();
    window.StorageService.saveWorkoutDraft(uiState.draft);
  }

  function hasAnyDraftProgress(draft) {
    if (!draft) return false;
    if (draft.sessionType === 'strength') {
      if (Array.isArray(draft.warmupDone) && draft.warmupDone.some(Boolean)) return true;
      if (Array.isArray(draft.cooldownDone) && draft.cooldownDone.some(Boolean)) return true;
      if (Array.isArray(draft.exercises)) {
        return draft.exercises.some((ex) =>
          (Array.isArray(ex.sets) && ex.sets.some((s) => s.done)) || Boolean(ex.effort) || Boolean(ex.note && ex.note.trim())
        );
      }
      return false;
    }
    if (draft.sessionType === 'cardio' || draft.sessionType === 'intervals') {
      return Boolean(draft.distanceKm || draft.avgHr || draft.rpe || (draft.note && draft.note.trim()));
    }
    return false;
  }

  function openOverlay() {
    const overlay = document.getElementById('workout-overlay');
    if (overlay) {
      overlay.classList.add('open');
      document.body.style.overflow = 'hidden';
    }
  }

  function closeOverlay() {
    uiState.mode = null;
    uiState.draft = null;
    uiState.context = null;
    uiState.editingCell = null;
    uiState.infoOpen = false;
    uiState.noteOpen = false;
    uiState.completionSummary = null;
    closeSubSheet();
    const overlay = document.getElementById('workout-overlay');
    if (overlay) overlay.classList.remove('open');
    document.body.style.overflow = '';
  }

  function openSubSheet(titleText, mode) {
    uiState.subSheetMode = mode;
    const sheet = document.getElementById('sheet-workout-overview');
    const titleEl = document.getElementById('sheet-wo-title');
    const body = document.getElementById('sheet-wo-body');
    if (!sheet || !body) return null;
    if (titleEl) titleEl.textContent = titleText || '';
    body.innerHTML = '';
    sheet.classList.add('open');
    return body;
  }

  function closeSubSheet() {
    uiState.subSheetMode = null;
    const sheet = document.getElementById('sheet-workout-overview');
    if (sheet) sheet.classList.remove('open');
  }

  /* ==========================================================================
     Draft Creation Helpers
     ========================================================================== */
  function createStrengthDraft(session, context) {
    const logs = window.StorageService.getStateSync().logs || [];
    const warmup = Array.isArray(session.warmup) ? session.warmup : [];
    const cooldown = Array.isArray(session.cooldown) ? session.cooldown : [];
    const main = Array.isArray(session.main) ? session.main : [];

    const exercises = main.map((ex) => {
      const ctx = window.WorkoutEngine.getExerciseProgressionContext(ex, logs);
      return {
        exerciseKey: ctx.exerciseKey,
        name: ex.exercise,
        originalName: ex.exercise,
        targetSets: ex.sets || 1,
        repMin: ex.repMin || null,
        repMax: ex.repMax || null,
        durationSec: ex.durationSec || null,
        perSide: Boolean(ex.perSide),
        restSec: Number.isInteger(ex.restSec) ? ex.restSec : 0,
        tempo: ex.tempo || '',
        tip: ex.tip || '',
        alternatives: Array.isArray(ex.alternatives) ? ex.alternatives.slice() : [],
        sets: ctx.prefillSets.map((s) => ({ ...s })),
        effort: null,
        note: ''
      };
    });

    return {
      version: 1,
      programId: context.programEntry?.id || null,
      sessionId: session.id,
      sessionType: 'strength',
      title: session.title,
      loadTags: Array.isArray(session.loadTags) ? session.loadTags.slice() : [],
      dateKey: context.model?.dateKey || window.AdaptiveEngine.toLocalDateKey(new Date()),
      isoWeek: context.model?.isoWeek || window.AdaptiveEngine.getIsoWeekString(new Date()),
      step: warmup.length > 0 ? 0 : 1, // 0 = warmup, 1..N = exercise, N+1 = cooldown
      warmup,
      warmupDone: warmup.map(() => false),
      cooldown,
      cooldownDone: cooldown.map(() => false),
      exercises,
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  function createCardioDraft(session, context) {
    return {
      version: 1,
      programId: context.programEntry?.id || null,
      sessionId: session.id,
      sessionType: session.type === 'intervals' ? 'intervals' : 'cardio',
      title: session.title,
      loadTags: Array.isArray(session.loadTags) ? session.loadTags.slice() : [],
      dateKey: context.model?.dateKey || window.AdaptiveEngine.toLocalDateKey(new Date()),
      isoWeek: context.model?.isoWeek || window.AdaptiveEngine.getIsoWeekString(new Date()),
      protocol: session.protocol || '',
      sessionNote: session.note || '',
      variant: CARDIO_VARIANTS.includes(session.defaultVariant) ? session.defaultVariant : 'bike',
      durationMin: Number.isInteger(session.defaultDurationMin) && session.defaultDurationMin > 0 ? session.defaultDurationMin : 30,
      distanceKm: '',
      avgHr: '',
      rpe: null,
      note: '',
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  function getStrengthStepsMeta(draft) {
    const hasWarmup = Array.isArray(draft.warmup) && draft.warmup.length > 0;
    const hasCooldown = Array.isArray(draft.cooldown) && draft.cooldown.length > 0;
    const exCount = Array.isArray(draft.exercises) ? draft.exercises.length : 0;
    const minStep = hasWarmup ? 0 : 1;
    const maxStep = hasCooldown ? exCount + 1 : exCount;
    const totalVisualSteps = (hasWarmup ? 1 : 0) + exCount + (hasCooldown ? 1 : 0);
    const currentVisualIndex = Math.max(1, draft.step - minStep + 1);
    return { hasWarmup, hasCooldown, exCount, minStep, maxStep, totalVisualSteps, currentVisualIndex };
  }

  function getUpNextLabel(draft) {
    const meta = getStrengthStepsMeta(draft);
    if (draft.step === 0) {
      return draft.exercises[0]?.name || null;
    }
    if (draft.step >= 1 && draft.step < meta.exCount) {
      return draft.exercises[draft.step]?.name || null;
    }
    if (draft.step === meta.exCount && meta.hasCooldown) {
      return tr('wo_cooldown_title');
    }
    return null;
  }

  /* ==========================================================================
     Exit Guard & Strength Overview Sub-Sheets
     ========================================================================== */
  function handleCloseRequest() {
    if (uiState.mode === 'complete') {
      closeOverlay();
      notifyFinished();
      return;
    }
    if (uiState.mode === 'micro') {
      closeOverlay();
      return;
    }
    if (!hasAnyDraftProgress(uiState.draft)) {
      window.StorageService.clearWorkoutDraft();
      closeOverlay();
      notifyFinished();
      return;
    }
    const body = openSubSheet(tr('wo_exit_title'), 'exit');
    if (!body) return;
    body.appendChild(el('p', 'confirm-message', tr('wo_exit_msg')));

    const stack = el('div', 'wo-exit-actions');
    const btnSave = el('button', 'btn-primary w-full', tr('wo_exit_save'));
    btnSave.type = 'button';
    btnSave.addEventListener('click', () => {
      persistDraft();
      closeOverlay();
      notifyFinished();
    });

    const btnDiscard = el('button', 'btn-danger w-full', tr('wo_exit_discard'));
    btnDiscard.type = 'button';
    btnDiscard.addEventListener('click', () => {
      window.StorageService.clearWorkoutDraft();
      closeOverlay();
      notifyFinished();
    });

    const btnContinue = el('button', 'btn-secondary w-full', tr('wo_exit_continue'));
    btnContinue.type = 'button';
    btnContinue.addEventListener('click', closeSubSheet);

    stack.appendChild(btnSave);
    stack.appendChild(btnDiscard);
    stack.appendChild(btnContinue);
    body.appendChild(stack);
  }

  function openStrengthOverview() {
    const draft = uiState.draft;
    if (!draft || draft.sessionType !== 'strength') return;
    const body = openSubSheet(tr('wo_overview_title'), 'overview');
    if (!body) return;

    const list = el('div', 'wo-overview-list');
    draft.exercises.forEach((ex, idx) => {
      const doneCount = ex.sets.filter((s) => s.done).length;
      const total = ex.sets.length;
      const status = doneCount === 0
        ? 'open'
        : (doneCount >= total ? 'done' : 'partial');

      const row = el('div', `wo-overview-row${draft.step === idx + 1 ? ' current' : ''}`);
      const jumpBtn = el('button', 'wo-overview-jump');
      jumpBtn.type = 'button';
      jumpBtn.appendChild(el('span', 'wo-overview-name', `${idx + 1}. ${ex.name}`));
      jumpBtn.appendChild(
        el('span', `wo-overview-status status-${status} tabular-nums`, `${tr(`wo_overview_${status}`)} · ${doneCount}/${total}`)
      );
      jumpBtn.addEventListener('click', () => {
        draft.step = idx + 1;
        uiState.editingCell = null;
        uiState.infoOpen = false;
        uiState.noteOpen = Boolean(ex.note);
        persistDraft();
        closeSubSheet();
        renderOverlay();
      });

      const orderBtns = el('div', 'wo-overview-order');
      const btnUp = el('button', 'wo-order-btn', '↑');
      btnUp.type = 'button';
      btnUp.disabled = idx === 0;
      btnUp.setAttribute('aria-label', tr('wo_move_up'));
      btnUp.addEventListener('click', () => {
        const tmp = draft.exercises[idx - 1];
        draft.exercises[idx - 1] = draft.exercises[idx];
        draft.exercises[idx] = tmp;
        if (draft.step === idx + 1) draft.step = idx;
        else if (draft.step === idx) draft.step = idx + 1;
        persistDraft();
        openStrengthOverview();
        renderOverlay();
      });

      const btnDown = el('button', 'wo-order-btn', '↓');
      btnDown.type = 'button';
      btnDown.disabled = idx === draft.exercises.length - 1;
      btnDown.setAttribute('aria-label', tr('wo_move_down'));
      btnDown.addEventListener('click', () => {
        const tmp = draft.exercises[idx + 1];
        draft.exercises[idx + 1] = draft.exercises[idx];
        draft.exercises[idx] = tmp;
        if (draft.step === idx + 1) draft.step = idx + 2;
        else if (draft.step === idx + 2) draft.step = idx + 1;
        persistDraft();
        openStrengthOverview();
        renderOverlay();
      });

      orderBtns.appendChild(btnUp);
      orderBtns.appendChild(btnDown);
      row.appendChild(jumpBtn);
      row.appendChild(orderBtns);
      list.appendChild(row);
    });

    body.appendChild(list);
  }

  /* ==========================================================================
     Finish Session Handlers & Calm Completion View
     ========================================================================== */
  async function finishStrengthSession() {
    const draft = uiState.draft;
    const prevLogs = window.StorageService.getStateSync().logs.slice();
    const programEntry = uiState.context?.programEntry || null;

    const cleanExercises = draft.exercises.map((ex) => ({
      exerciseKey: ex.exerciseKey || window.WorkoutEngine.normalizeExerciseKey(ex.name),
      name: ex.name,
      originalName: ex.originalName || ex.name,
      targetSets: ex.targetSets,
      repMin: ex.repMin,
      repMax: ex.repMax,
      durationSec: ex.durationSec,
      perSide: Boolean(ex.perSide),
      sets: ex.sets.map((s) => ({
        weight: s.weight === '' || s.weight === null || s.weight === undefined ? null : Number(s.weight),
        reps: s.reps === '' || s.reps === null || s.reps === undefined ? null : Number(s.reps),
        durationSec: s.durationSec === '' || s.durationSec === null || s.durationSec === undefined ? null : Number(s.durationSec),
        done: Boolean(s.done)
      })),
      effort: ex.effort || null,
      note: (ex.note || '').trim()
    }));

    const newLog = await window.StorageService.addLog({
      kind: 'session',
      programId: draft.programId,
      sessionId: draft.sessionId,
      sessionType: 'strength',
      title: draft.title,
      dateKey: draft.dateKey,
      isoWeek: draft.isoWeek,
      loadTags: draft.loadTags,
      rpe: null,
      note: '',
      details: {
        exercises: cleanExercises,
        warmupDone: draft.warmupDone.slice(),
        cooldownDone: draft.cooldownDone.slice()
      }
    });

    window.StorageService.clearWorkoutDraft();
    syncAppState();

    const stateAfter = window.StorageService.getStateSync();
    const pacingAfter = window.AdaptiveEngine.computeWeekPacing(stateAfter, programEntry, new Date());
    uiState.completionSummary = window.WorkoutEngine.buildCompletionSummary(newLog, prevLogs, programEntry, pacingAfter);
    uiState.mode = 'complete';
    renderOverlay();
  }

  async function finishCardioSession() {
    const draft = uiState.draft;
    const prevLogs = window.StorageService.getStateSync().logs.slice();
    const programEntry = uiState.context?.programEntry || null;

    const durNum = Number(draft.durationMin);
    const durationMin = Number.isFinite(durNum) && durNum > 0 ? Math.round(durNum) : null;
    const distRaw = draft.variant === 'bag' ? '' : String(draft.distanceKm || '').replace(',', '.');
    const distNum = distRaw ? Number(distRaw) : null;
    const distanceKm = Number.isFinite(distNum) && distNum > 0 ? Math.round(distNum * 100) / 100 : null;
    const hrNum = draft.avgHr ? Number(draft.avgHr) : null;
    const avgHr = Number.isFinite(hrNum) && hrNum > 0 ? Math.round(hrNum) : null;
    const paceObj = window.WorkoutEngine.computePace(durationMin, distanceKm, draft.variant, currentLang());

    const newLog = await window.StorageService.addLog({
      kind: 'session',
      programId: draft.programId,
      sessionId: draft.sessionId,
      sessionType: draft.sessionType,
      title: draft.title,
      dateKey: draft.dateKey,
      isoWeek: draft.isoWeek,
      loadTags: draft.loadTags,
      rpe: draft.rpe || null,
      note: (draft.note || '').trim(),
      details: {
        variant: draft.variant,
        durationMin,
        distanceKm,
        paceFormatted: paceObj?.formatted || null,
        paceSecPerKm: paceObj?.paceSecPerKm || null,
        speedKmh: paceObj?.speedKmh || null,
        avgHr,
        protocol: draft.protocol || ''
      }
    });

    window.StorageService.clearWorkoutDraft();
    syncAppState();

    const stateAfter = window.StorageService.getStateSync();
    const pacingAfter = window.AdaptiveEngine.computeWeekPacing(stateAfter, programEntry, new Date());
    uiState.completionSummary = window.WorkoutEngine.buildCompletionSummary(newLog, prevLogs, programEntry, pacingAfter);
    uiState.mode = 'complete';
    renderOverlay();
  }

  /* ==========================================================================
     Renderers
     ========================================================================== */
  function renderStrengthOverlay(shell) {
    const draft = uiState.draft;
    const meta = getStrengthStepsMeta(draft);
    const logs = window.StorageService.getStateSync().logs || [];

    // Topbar
    const topbar = el('div', 'wo-topbar');
    const btnClose = el('button', 'wo-close-btn', '✕');
    btnClose.type = 'button';
    btnClose.setAttribute('aria-label', tr('close'));
    btnClose.addEventListener('click', handleCloseRequest);

    const stepCenter = el('div', 'wo-step-center');
    let stepText = '';
    if (draft.step === 0) stepText = tr('wo_warmup_title');
    else if (draft.step === meta.exCount + 1) stepText = tr('wo_cooldown_title');
    else stepText = tr('wo_exercise_step', { current: draft.step, total: meta.exCount });
    stepCenter.appendChild(el('span', 'wo-step-label tabular-nums', stepText));

    const btnOverview = el('button', 'wo-overview-btn', tr('wo_overview_btn'));
    btnOverview.type = 'button';
    btnOverview.addEventListener('click', openStrengthOverview);

    topbar.appendChild(btnClose);
    topbar.appendChild(stepCenter);
    topbar.appendChild(btnOverview);
    shell.appendChild(topbar);

    // 2px progress line
    const progTrack = el('div', 'wo-progress-track');
    const progFill = el('div', 'wo-progress-fill');
    const pct = meta.totalVisualSteps > 0
      ? Math.min(100, Math.round((meta.currentVisualIndex / meta.totalVisualSteps) * 100))
      : 0;
    progFill.style.width = `${pct}%`;
    progTrack.appendChild(progFill);
    shell.appendChild(progTrack);

    // Scrollable main body
    const body = el('div', 'wo-body');

    if (draft.step === 0) {
      // Warm-up checklist
      body.appendChild(el('h1', 'wo-exercise-title', tr('wo_warmup_title')));
      const list = el('div', 'wo-checklist');
      draft.warmup.forEach((item, idx) => {
        const checked = Boolean(draft.warmupDone[idx]);
        const row = el('button', `wo-check-row${checked ? ' checked' : ''}`);
        row.type = 'button';
        const info = el('div', 'wo-check-info');
        info.appendChild(el('span', 'wo-check-name', item.name));
        const m = formatPrepMeta(item);
        if (m) info.appendChild(el('span', 'wo-check-meta tabular-nums', m));
        const key = `wu-${idx}`;
        const circle = el('span', `micro-check-circle${checked ? ' checked' : ''}${uiState.poppedKeys.has(key) ? ' pop-check' : ''}`, checked ? '✓' : '');
        row.appendChild(info);
        row.appendChild(circle);
        row.addEventListener('click', () => {
          draft.warmupDone[idx] = !checked;
          if (draft.warmupDone[idx]) {
            uiState.poppedKeys.add(key);
            setTimeout(() => uiState.poppedKeys.delete(key), 250);
          }
          persistDraft();
          renderOverlay();
        });
        list.appendChild(row);
      });
      body.appendChild(list);
    } else if (draft.step === meta.exCount + 1) {
      // Cooldown checklist
      body.appendChild(el('h1', 'wo-exercise-title', tr('wo_cooldown_title')));
      const list = el('div', 'wo-checklist');
      draft.cooldown.forEach((item, idx) => {
        const checked = Boolean(draft.cooldownDone[idx]);
        const row = el('button', `wo-check-row${checked ? ' checked' : ''}`);
        row.type = 'button';
        const info = el('div', 'wo-check-info');
        info.appendChild(el('span', 'wo-check-name', item.name));
        const m = formatPrepMeta(item);
        if (m) info.appendChild(el('span', 'wo-check-meta tabular-nums', m));
        const key = `cd-${idx}`;
        const circle = el('span', `micro-check-circle${checked ? ' checked' : ''}${uiState.poppedKeys.has(key) ? ' pop-check' : ''}`, checked ? '✓' : '');
        row.appendChild(info);
        row.appendChild(circle);
        row.addEventListener('click', () => {
          draft.cooldownDone[idx] = !checked;
          if (draft.cooldownDone[idx]) {
            uiState.poppedKeys.add(key);
            setTimeout(() => uiState.poppedKeys.delete(key), 250);
          }
          persistDraft();
          renderOverlay();
        });
        list.appendChild(row);
      });
      body.appendChild(list);
    } else {
      // Single Focused Exercise View
      const exIdx = draft.step - 1;
      const ex = draft.exercises[exIdx];
      const isDuration = Number.isInteger(ex.durationSec) && ex.durationSec > 0;
      const progCtx = window.WorkoutEngine.getExerciseProgressionContext(
        {
          exercise: ex.name,
          sets: ex.targetSets,
          repMin: ex.repMin,
          repMax: ex.repMax,
          durationSec: ex.durationSec
        },
        logs
      );
      const hint = buildHintText(progCtx);

      if (hint) {
        if (hint.kind === 'calibration' || hint.kind === 'ready-to-increase') {
          body.appendChild(el('div', `wo-hint-banner hint-${hint.kind}`, hint.text));
        } else {
          body.appendChild(el('p', 'wo-hint-ref tabular-nums', hint.text));
        }
      }

      // Exercise header + optional info toggle
      const head = el('div', 'wo-ex-header');
      head.appendChild(el('h1', 'wo-exercise-title', ex.name));
      const hasInfo = Boolean(ex.tip) || (Array.isArray(ex.alternatives) && ex.alternatives.length > 0) || ex.name !== ex.originalName;
      if (hasInfo) {
        const infoBtn = el('button', `wo-info-btn${uiState.infoOpen ? ' active' : ''}`, 'i');
        infoBtn.type = 'button';
        infoBtn.setAttribute('aria-label', tr('wo_info_btn_aria'));
        infoBtn.setAttribute('aria-expanded', uiState.infoOpen ? 'true' : 'false');
        infoBtn.addEventListener('click', () => {
          uiState.infoOpen = !uiState.infoOpen;
          renderOverlay();
        });
        head.appendChild(infoBtn);
      }
      body.appendChild(head);

      body.appendChild(el('p', 'wo-goal-line tabular-nums', formatGoalLine(ex)));

      if (uiState.infoOpen && hasInfo) {
        const infoPanel = el('div', 'wo-info-panel');
        if (ex.tip) infoPanel.appendChild(el('p', 'wo-info-tip', ex.tip));

        if ((Array.isArray(ex.alternatives) && ex.alternatives.length > 0) || ex.name !== ex.originalName) {
          infoPanel.appendChild(el('span', 'session-detail-label', tr('wo_alternatives_label')));
          const altRow = el('div', 'wo-alt-row');
          const options = ex.alternatives.filter((a) => a !== ex.name);
          if (ex.name !== ex.originalName) {
            options.unshift(ex.originalName);
          }
          options.forEach((altName) => {
            const label = altName === ex.originalName && ex.name !== ex.originalName
              ? tr('wo_restore_original', { name: altName })
              : altName;
            const altBtn = el('button', 'wo-alt-chip', label);
            altBtn.type = 'button';
            altBtn.addEventListener('click', () => {
              const newCtx = window.WorkoutEngine.getExerciseProgressionContext(
                {
                  exercise: altName,
                  sets: ex.targetSets,
                  repMin: ex.repMin,
                  repMax: ex.repMax,
                  durationSec: ex.durationSec
                },
                logs
              );
              ex.name = altName;
              ex.exerciseKey = newCtx.exerciseKey;
              ex.sets = newCtx.prefillSets.map((s) => ({ ...s }));
              ex.effort = null;
              uiState.infoOpen = false;
              uiState.editingCell = null;
              persistDraft();
              renderOverlay();
            });
            altRow.appendChild(altBtn);
          });
          infoPanel.appendChild(altRow);
        }
        body.appendChild(infoPanel);
      }

      // Set rows
      const setsWrap = el('div', 'wo-sets-list');
      ex.sets.forEach((setObj, sIdx) => {
        const setRowWrap = el('div', 'wo-set-wrap');
        const setRow = el('div', `wo-set-row${setObj.done ? ' done' : ''}`);
        setRow.appendChild(el('span', 'wo-set-num tabular-nums', tr('wo_set_label', { num: sIdx + 1 })));

        const vals = el('div', 'wo-set-values');
        if (!isDuration) {
          const wEditing = uiState.editingCell && uiState.editingCell.exIdx === exIdx && uiState.editingCell.setIdx === sIdx && uiState.editingCell.field === 'weight';
          const wBtn = el('button', `wo-val-pill tabular-nums${wEditing ? ' active' : ''}`, formatWeight(setObj.weight));
          wBtn.type = 'button';
          wBtn.addEventListener('click', () => {
            uiState.editingCell = wEditing ? null : { exIdx, setIdx: sIdx, field: 'weight' };
            renderOverlay();
          });
          vals.appendChild(wBtn);
          vals.appendChild(el('span', 'wo-val-sep', '×'));
        }

        const fieldName = isDuration ? 'durationSec' : 'reps';
        const vEditing = uiState.editingCell && uiState.editingCell.exIdx === exIdx && uiState.editingCell.setIdx === sIdx && uiState.editingCell.field === fieldName;
        const valText = isDuration
          ? `${setObj.durationSec !== null && setObj.durationSec !== undefined ? setObj.durationSec : '—'}s`
          : `${setObj.reps !== null && setObj.reps !== undefined ? setObj.reps : '—'}`;
        const vBtn = el('button', `wo-val-pill tabular-nums${vEditing ? ' active' : ''}`, valText);
        vBtn.type = 'button';
        vBtn.addEventListener('click', () => {
          uiState.editingCell = vEditing ? null : { exIdx, setIdx: sIdx, field: fieldName };
          renderOverlay();
        });
        vals.appendChild(vBtn);
        setRow.appendChild(vals);

        const popKey = `set-${exIdx}-${sIdx}`;
        const checkBtn = el('button', `wo-set-check${setObj.done ? ' checked' : ''}${uiState.poppedKeys.has(popKey) ? ' pop-check' : ''}`, setObj.done ? '✓' : '');
        checkBtn.type = 'button';
        checkBtn.setAttribute('aria-label', tr('wo_set_label', { num: sIdx + 1 }));
        checkBtn.setAttribute('aria-pressed', setObj.done ? 'true' : 'false');
        checkBtn.addEventListener('click', () => {
          setObj.done = !setObj.done;
          if (setObj.done) {
            uiState.poppedKeys.add(popKey);
            setTimeout(() => uiState.poppedKeys.delete(popKey), 250);
          }
          uiState.editingCell = null;
          persistDraft();
          renderOverlay();
        });
        setRow.appendChild(checkBtn);
        setRowWrap.appendChild(setRow);

        // Inline stepper editor
        const ec = uiState.editingCell;
        if (ec && ec.exIdx === exIdx && ec.setIdx === sIdx) {
          const field = ec.field;
          const stepAmt = field === 'weight' ? 2.5 : (field === 'durationSec' ? 5 : 1);
          const curRaw = setObj[field];
          const curVal = curRaw !== null && curRaw !== undefined && Number.isFinite(Number(curRaw)) ? Number(curRaw) : 0;
          const labelKey = field === 'weight' ? 'wo_weight_label' : (field === 'durationSec' ? 'wo_duration_label' : 'wo_reps_label');

          const editor = el('div', 'wo-inline-editor');
          editor.appendChild(el('span', 'wo-inline-label', tr(labelKey)));

          const controls = el('div', 'wo-stepper-controls');
          const applyVal = (nextVal) => {
            const clean = field === 'weight'
              ? Math.max(0, Math.round(nextVal * 2) / 2)
              : Math.max(0, Math.round(nextVal));
            setObj[field] = clean;
            // Smart fill: editing Set 1 weight fills unfinished following sets
            if (field === 'weight' && sIdx === 0) {
              for (let j = 1; j < ex.sets.length; j += 1) {
                if (!ex.sets[j].done) ex.sets[j].weight = clean;
              }
            }
            persistDraft();
          };

          const btnMinus = el('button', 'wo-step-btn', '−');
          btnMinus.type = 'button';
          btnMinus.addEventListener('click', () => {
            applyVal(curVal - stepAmt);
            renderOverlay();
          });

          const input = el('input', 'wo-step-input tabular-nums');
          input.type = 'number';
          input.inputMode = field === 'weight' ? 'decimal' : 'numeric';
          input.step = field === 'weight' ? '0.5' : '1';
          input.min = '0';
          input.value = curRaw !== null && curRaw !== undefined ? String(curRaw) : '';
          input.addEventListener('change', () => {
            const v = input.value === '' ? null : Number(input.value);
            if (v === null) {
              setObj[field] = null;
              persistDraft();
            } else if (Number.isFinite(v)) {
              applyVal(v);
            }
            renderOverlay();
          });

          const btnPlus = el('button', 'wo-step-btn', '+');
          btnPlus.type = 'button';
          btnPlus.addEventListener('click', () => {
            applyVal(curVal + stepAmt);
            renderOverlay();
          });

          const btnOk = el('button', 'btn-secondary btn-compact', tr('wo_done_inline'));
          btnOk.type = 'button';
          btnOk.addEventListener('click', () => {
            uiState.editingCell = null;
            renderOverlay();
          });

          controls.appendChild(btnMinus);
          controls.appendChild(input);
          controls.appendChild(btnPlus);
          controls.appendChild(btnOk);
          editor.appendChild(controls);
          setRowWrap.appendChild(editor);
        }

        setsWrap.appendChild(setRowWrap);
      });
      body.appendChild(setsWrap);

      // + Set & Note links
      const auxRow = el('div', 'wo-aux-links');
      const btnAddSet = el('button', 'today-inline-link', tr('wo_add_set'));
      btnAddSet.type = 'button';
      btnAddSet.addEventListener('click', () => {
        const last = ex.sets[ex.sets.length - 1] || { weight: null, reps: ex.repMin || null, durationSec: ex.durationSec || null };
        ex.sets.push({
          weight: last.weight ?? null,
          reps: isDuration ? null : (last.reps ?? ex.repMin ?? null),
          durationSec: isDuration ? (last.durationSec ?? ex.durationSec ?? null) : null,
          done: false
        });
        persistDraft();
        renderOverlay();
      });

      const btnNote = el('button', 'today-inline-link', tr('wo_note_toggle'));
      btnNote.type = 'button';
      btnNote.addEventListener('click', () => {
        uiState.noteOpen = !uiState.noteOpen;
        renderOverlay();
      });

      auxRow.appendChild(btnAddSet);
      auxRow.appendChild(btnNote);
      body.appendChild(auxRow);

      if (uiState.noteOpen || ex.note) {
        const noteInput = el('input', 'text-input wo-ex-note');
        noteInput.type = 'text';
        noteInput.maxLength = 160;
        noteInput.placeholder = tr('wo_note_placeholder');
        noteInput.value = ex.note || '';
        noteInput.addEventListener('input', () => {
          ex.note = noteInput.value;
          persistDraft();
        });
        body.appendChild(noteInput);
      }

      // 3-Button Effort Check (REVIEW-2): shown automatically once all sets are checked
      const allDone = ex.sets.length > 0 && ex.sets.every((s) => s.done);
      if (allDone) {
        const effRow = el('div', 'wo-effort-row');
        [
          { id: 'hard', titleKey: 'wo_effort_hard', subKey: 'wo_effort_hard_sub' },
          { id: 'good', titleKey: 'wo_effort_good', subKey: 'wo_effort_good_sub' },
          { id: 'easy', titleKey: 'wo_effort_easy', subKey: 'wo_effort_easy_sub' }
        ].forEach((opt) => {
          const active = ex.effort === opt.id;
          const btn = el('button', `wo-effort-btn eff-${opt.id}${active ? ' active' : ''}`);
          btn.type = 'button';
          btn.setAttribute('aria-pressed', active ? 'true' : 'false');
          btn.appendChild(el('span', 'wo-effort-title', tr(opt.titleKey)));
          btn.appendChild(el('span', 'wo-effort-sub', tr(opt.subKey)));
          btn.addEventListener('click', () => {
            ex.effort = active ? null : opt.id;
            persistDraft();
            renderOverlay();
          });
          effRow.appendChild(btn);
        });
        body.appendChild(effRow);
      }
    }

    shell.appendChild(body);

    // Footer Navigation + Up Next Bar (REVIEW-1)
    const footerWrap = el('div', 'wo-footer-wrap');
    const footer = el('div', 'wo-footer');

    if (draft.step === 0) {
      const btnNext = el('button', 'btn-primary w-full', tr('wo_to_first_exercise'));
      btnNext.type = 'button';
      btnNext.addEventListener('click', () => {
        draft.step = 1;
        uiState.editingCell = null;
        uiState.infoOpen = false;
        uiState.noteOpen = Boolean(draft.exercises[0]?.note);
        persistDraft();
        renderOverlay();
      });
      footer.appendChild(btnNext);
    } else {
      const btnPrev = el('button', 'btn-secondary', tr('back'));
      btnPrev.type = 'button';
      btnPrev.disabled = draft.step <= meta.minStep;
      btnPrev.addEventListener('click', () => {
        if (draft.step > meta.minStep) {
          draft.step -= 1;
          uiState.editingCell = null;
          uiState.infoOpen = false;
          uiState.noteOpen = draft.step >= 1 && draft.step <= meta.exCount ? Boolean(draft.exercises[draft.step - 1]?.note) : false;
          persistDraft();
          renderOverlay();
        }
      });

      const isFinalStep = draft.step === meta.maxStep;
      const btnNext = el('button', 'btn-primary', isFinalStep ? tr('wo_finish_session') : tr('next'));
      btnNext.type = 'button';
      btnNext.addEventListener('click', async () => {
        if (isFinalStep) {
          await finishStrengthSession();
        } else {
          draft.step += 1;
          uiState.editingCell = null;
          uiState.infoOpen = false;
          uiState.noteOpen = draft.step >= 1 && draft.step <= meta.exCount ? Boolean(draft.exercises[draft.step - 1]?.note) : false;
          persistDraft();
          renderOverlay();
        }
      });

      footer.appendChild(btnPrev);
      footer.appendChild(btnNext);
    }
    footerWrap.appendChild(footer);

    const upNextName = getUpNextLabel(draft);
    if (upNextName) {
      footerWrap.appendChild(el('div', 'wo-up-next-bar', tr('wo_up_next', { name: upNextName })));
    }

    shell.appendChild(footerWrap);
  }

  function renderCardioOverlay(shell) {
    const draft = uiState.draft;

    const topbar = el('div', 'wo-topbar');
    const btnClose = el('button', 'wo-close-btn', '✕');
    btnClose.type = 'button';
    btnClose.setAttribute('aria-label', tr('close'));
    btnClose.addEventListener('click', handleCloseRequest);

    const stepCenter = el('div', 'wo-step-center');
    stepCenter.appendChild(el('span', 'wo-step-label', draft.title));

    topbar.appendChild(btnClose);
    topbar.appendChild(stepCenter);
    topbar.appendChild(el('span', 'wo-topbar-spacer'));
    shell.appendChild(topbar);

    const body = el('div', 'wo-body');

    if (draft.protocol || draft.sessionNote) {
      const box = el('div', 'wo-protocol-card');
      if (draft.protocol) {
        box.appendChild(el('span', 'session-detail-label', tr('program_protocol_label')));
        box.appendChild(el('p', 'wo-protocol-text', draft.protocol));
      }
      if (draft.sessionNote) {
        box.appendChild(el('p', 'muted-note', draft.sessionNote));
      }
      body.appendChild(box);
    }

    // Variant Pills
    const varRow = el('div', 'wo-variant-row');
    CARDIO_VARIANTS.forEach((v) => {
      const btn = el('button', `wo-variant-pill${draft.variant === v ? ' active' : ''}`, formatVariantLabel(v));
      btn.type = 'button';
      btn.setAttribute('aria-pressed', draft.variant === v ? 'true' : 'false');
      btn.addEventListener('click', () => {
        draft.variant = v;
        if (v === 'bag') draft.distanceKm = '';
        persistDraft();
        renderOverlay();
      });
      varRow.appendChild(btn);
    });
    body.appendChild(varRow);

    // 2x2 Metric Grid
    const isBag = draft.variant === 'bag';
    const grid = el('div', 'wo-cardio-grid');

    // Duration
    const durCard = el('div', 'wo-metric-card');
    const durLabel = el('label', 'session-detail-label', tr('wo_cardio_duration'));
    const durInput = el('input', 'wo-metric-input tabular-nums');
    durInput.type = 'number';
    durInput.inputMode = 'numeric';
    durInput.min = '1';
    durInput.id = 'wo-cardio-dur';
    durLabel.setAttribute('for', durInput.id);
    durInput.value = draft.durationMin !== null && draft.durationMin !== undefined ? String(draft.durationMin) : '';
    durCard.appendChild(durLabel);
    durCard.appendChild(durInput);

    // Distance
    const distCard = el('div', `wo-metric-card${isBag ? ' disabled' : ''}`);
    const distLabel = el('label', 'session-detail-label', tr('wo_cardio_distance'));
    const distInput = el('input', 'wo-metric-input tabular-nums');
    distInput.type = 'number';
    distInput.inputMode = 'decimal';
    distInput.step = '0.01';
    distInput.min = '0';
    distInput.id = 'wo-cardio-dist';
    distInput.disabled = isBag;
    distInput.placeholder = isBag ? '—' : '0.0';
    distLabel.setAttribute('for', distInput.id);
    distInput.value = isBag ? '' : String(draft.distanceKm || '');
    distCard.appendChild(distLabel);
    distCard.appendChild(distInput);

    // Live Pace / Speed
    const paceCard = el('div', 'wo-metric-card');
    const paceLabel = el('span', 'session-detail-label', draft.variant === 'bike' ? tr('wo_cardio_speed') : tr('wo_cardio_pace'));
    const paceVal = el('span', 'wo-metric-value tabular-nums', '—');
    paceCard.appendChild(paceLabel);
    paceCard.appendChild(paceVal);

    const refreshLivePace = () => {
      const p = window.WorkoutEngine.computePace(durInput.value, distInput.value, draft.variant, currentLang());
      paceVal.textContent = p ? p.formatted : '—';
    };
    refreshLivePace();

    durInput.addEventListener('input', () => {
      draft.durationMin = durInput.value;
      refreshLivePace();
      persistDraft();
    });
    distInput.addEventListener('input', () => {
      draft.distanceKm = distInput.value;
      refreshLivePace();
      persistDraft();
    });

    // Avg HR (optional)
    const hrCard = el('div', 'wo-metric-card');
    const hrLabel = el('label', 'session-detail-label', tr('wo_cardio_avg_hr'));
    const hrInput = el('input', 'wo-metric-input tabular-nums');
    hrInput.type = 'number';
    hrInput.inputMode = 'numeric';
    hrInput.min = '30';
    hrInput.max = '240';
    hrInput.id = 'wo-cardio-hr';
    hrInput.placeholder = '—';
    hrLabel.setAttribute('for', hrInput.id);
    hrInput.value = String(draft.avgHr || '');
    hrInput.addEventListener('input', () => {
      draft.avgHr = hrInput.value;
      persistDraft();
    });
    hrCard.appendChild(hrLabel);
    hrCard.appendChild(hrInput);

    grid.appendChild(durCard);
    grid.appendChild(distCard);
    grid.appendChild(paceCard);
    grid.appendChild(hrCard);
    body.appendChild(grid);

    // RPE 1-10
    const rpeGroup = el('div', 'editor-group');
    rpeGroup.appendChild(el('span', 'session-detail-label', tr('today_optional_rpe')));
    const rpeGrid = el('div', 'rpe-grid-10');
    for (let val = 1; val <= 10; val += 1) {
      const btn = el('button', `rpe-pill${draft.rpe === val ? ' active' : ''}`, String(val));
      btn.type = 'button';
      btn.setAttribute('aria-pressed', draft.rpe === val ? 'true' : 'false');
      btn.addEventListener('click', () => {
        draft.rpe = draft.rpe === val ? null : val;
        persistDraft();
        rpeGrid.querySelectorAll('.rpe-pill').forEach((other) => {
          const active = Number(other.textContent) === draft.rpe;
          other.classList.toggle('active', active);
          other.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      });
      rpeGrid.appendChild(btn);
    }
    rpeGroup.appendChild(rpeGrid);
    body.appendChild(rpeGroup);

    // Optional Note
    const noteGroup = el('div', 'editor-group');
    const noteLabel = el('label', 'session-detail-label', tr('today_club_note_label'));
    const noteInput = el('input', 'text-input');
    noteInput.type = 'text';
    noteInput.id = 'wo-cardio-note';
    noteInput.maxLength = 160;
    noteInput.placeholder = tr('today_club_note_placeholder');
    noteInput.value = draft.note || '';
    noteLabel.setAttribute('for', noteInput.id);
    noteInput.addEventListener('input', () => {
      draft.note = noteInput.value;
      persistDraft();
    });
    noteGroup.appendChild(noteLabel);
    noteGroup.appendChild(noteInput);
    body.appendChild(noteGroup);

    shell.appendChild(body);

    const footerWrap = el('div', 'wo-footer-wrap');
    const footer = el('div', 'wo-footer');
    const btnFinish = el('button', 'btn-primary w-full', tr('wo_finish_session'));
    btnFinish.type = 'button';
    btnFinish.addEventListener('click', finishCardioSession);
    footer.appendChild(btnFinish);
    footerWrap.appendChild(footer);
    shell.appendChild(footerWrap);
  }

  function renderMicroOverlay(shell) {
    const draft = uiState.draft;
    const doneCount = draft.checked.filter(Boolean).length;
    const total = draft.items.length;

    const topbar = el('div', 'wo-topbar');
    const btnClose = el('button', 'wo-close-btn', '✕');
    btnClose.type = 'button';
    btnClose.setAttribute('aria-label', tr('close'));
    btnClose.addEventListener('click', handleCloseRequest);

    const stepCenter = el('div', 'wo-step-center');
    stepCenter.appendChild(el('span', 'wo-step-label tabular-nums', tr('wo_micro_progress', { done: doneCount, total })));

    topbar.appendChild(btnClose);
    topbar.appendChild(stepCenter);
    topbar.appendChild(el('span', 'wo-topbar-spacer'));
    shell.appendChild(topbar);

    const progTrack = el('div', 'wo-progress-track');
    const progFill = el('div', 'wo-progress-fill');
    progFill.style.width = `${total > 0 ? Math.round((doneCount / total) * 100) : 0}%`;
    progTrack.appendChild(progFill);
    shell.appendChild(progTrack);

    const body = el('div', 'wo-body');
    body.appendChild(el('h1', 'wo-exercise-title', draft.title));
    if (draft.durationText) {
      body.appendChild(el('p', 'wo-goal-line tabular-nums', draft.durationText));
    }

    const list = el('div', 'wo-checklist');
    draft.items.forEach((item, idx) => {
      const checked = Boolean(draft.checked[idx]);
      const row = el('button', `wo-check-row${checked ? ' checked' : ''}`);
      row.type = 'button';
      const info = el('div', 'wo-check-info');
      info.appendChild(el('span', 'wo-check-name', item.name));
      const m = formatPrepMeta(item);
      if (m) info.appendChild(el('span', 'wo-check-meta tabular-nums', m));
      const key = `mr-${idx}`;
      const circle = el('span', `micro-check-circle${checked ? ' checked' : ''}${uiState.poppedKeys.has(key) ? ' pop-check' : ''}`, checked ? '✓' : '');
      row.appendChild(info);
      row.appendChild(circle);
      row.addEventListener('click', () => {
        draft.checked[idx] = !checked;
        if (draft.checked[idx]) {
          uiState.poppedKeys.add(key);
          setTimeout(() => uiState.poppedKeys.delete(key), 250);
        }
        renderOverlay();
      });
      list.appendChild(row);
    });
    body.appendChild(list);
    shell.appendChild(body);

    const footerWrap = el('div', 'wo-footer-wrap');
    const footer = el('div', 'wo-footer');
    const btnFinish = el('button', 'btn-primary w-full', tr('wo_micro_finish'));
    btnFinish.type = 'button';
    btnFinish.addEventListener('click', async () => {
      const completedItems = draft.checked.filter(Boolean).length;
      await window.StorageService.addLog({
        kind: 'micro',
        programId: draft.programId,
        sessionId: draft.routineId,
        sessionType: 'micro',
        title: draft.title,
        dateKey: draft.dateKey,
        isoWeek: draft.isoWeek,
        loadTags: [],
        rpe: null,
        note: '',
        details: { completedItems, totalItems: total }
      });
      syncAppState();
      const finishedTitle = draft.title;
      closeOverlay();
      notifyFinished();
      window.AppUtils.showToast(tr('wo_micro_done_toast', { title: finishedTitle }));
    });
    footer.appendChild(btnFinish);
    footerWrap.appendChild(footer);
    shell.appendChild(footerWrap);
  }

  function renderCompletionOverlay(shell) {
    const sum = uiState.completionSummary;
    if (!sum) {
      closeOverlay();
      notifyFinished();
      return;
    }

    const body = el('div', 'wo-complete-body');

    // Calm animated SVG checkmark
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 64 64');
    svg.setAttribute('class', 'wo-complete-check');
    svg.setAttribute('aria-hidden', 'true');
    const circle = document.createElementNS(svgNS, 'circle');
    circle.setAttribute('cx', '32');
    circle.setAttribute('cy', '32');
    circle.setAttribute('r', '28');
    circle.setAttribute('class', 'wo-check-ring');
    const check = document.createElementNS(svgNS, 'polyline');
    check.setAttribute('points', '20 33 28 41 44 25');
    check.setAttribute('class', 'wo-check-mark');
    svg.appendChild(circle);
    svg.appendChild(check);
    body.appendChild(svg);

    body.appendChild(el('h1', 'wo-complete-title', tr('wo_complete_title')));
    body.appendChild(el('p', 'wo-complete-session', sum.title));

    // Summary stats
    if (sum.kind === 'strength') {
      body.appendChild(
        el('p', 'wo-complete-meta tabular-nums', tr('wo_complete_strength_meta', {
          exercises: sum.completedExercises,
          sets: sum.completedSets,
          total: sum.totalSets
        }))
      );

      if (sum.isFirstBaseline) {
        body.appendChild(el('p', 'wo-complete-note', tr('wo_complete_first_baseline')));
      }

      if (Array.isArray(sum.newPrs) && sum.newPrs.length > 0) {
        const prBox = el('div', 'wo-win-card');
        prBox.appendChild(el('span', 'session-detail-label', tr('wo_complete_prs_title')));
        sum.newPrs.forEach((pr) => {
          prBox.appendChild(el('p', 'wo-win-line tabular-nums', tr('wo_complete_pr_line', {
            name: pr.name,
            weight: pr.weight,
            diff: pr.diff
          })));
        });
        body.appendChild(prBox);
      }

      if (Array.isArray(sum.nextTimeUp) && sum.nextTimeUp.length > 0) {
        const nextBox = el('div', 'wo-win-card');
        nextBox.appendChild(el('span', 'session-detail-label', tr('wo_complete_next_up_title')));
        nextBox.appendChild(el('p', 'wo-win-line', sum.nextTimeUp.map((n) => n.name).join(', ')));
        body.appendChild(nextBox);
      }
    } else {
      const parts = [];
      if (sum.durationMin) parts.push(`${sum.durationMin} min`);
      if (sum.distanceKm) parts.push(`${sum.distanceKm} km`);
      if (sum.paceFormatted) parts.push(sum.paceFormatted);
      if (sum.avgHr) parts.push(`${sum.avgHr} bpm`);
      if (sum.rpe) parts.push(`RPE ${sum.rpe}`);
      if (parts.length > 0) {
        body.appendChild(el('p', 'wo-complete-meta tabular-nums', parts.join(' · ')));
      }

      if (sum.comparison && (sum.comparison.fasterPaceSec || sum.comparison.fasterSpeedKmh || sum.comparison.lowerRpe)) {
        const winBox = el('div', 'wo-win-card');
        if (sum.comparison.fasterPaceSec) {
          winBox.appendChild(el('p', 'wo-win-line tabular-nums', tr('wo_complete_faster_pace', {
            sec: sum.comparison.fasterPaceSec,
            variant: formatVariantLabel(sum.variant).toLowerCase()
          })));
        }
        if (sum.comparison.fasterSpeedKmh) {
          winBox.appendChild(el('p', 'wo-win-line tabular-nums', tr('wo_complete_faster_speed', {
            speed: sum.comparison.fasterSpeedKmh
          })));
        }
        if (sum.comparison.lowerRpe) {
          winBox.appendChild(el('p', 'wo-win-line tabular-nums', tr('wo_complete_lower_rpe', {
            diff: sum.comparison.lowerRpe
          })));
        }
        body.appendChild(winBox);
      }
    }

    // Week & Block progress
    const wkParts = [tr('wo_complete_week_progress', { done: sum.weekDone, total: sum.weekTotal })];
    if (sum.durationWeeks > 0 && sum.currentWeek) {
      wkParts.push(tr('program_week_of', { current: sum.currentWeek, total: sum.durationWeeks }));
    }
    body.appendChild(el('p', 'wo-complete-week tabular-nums', wkParts.join(' · ')));

    const btnDone = el('button', 'btn-primary w-full wo-complete-cta', tr('wo_complete_done_btn'));
    btnDone.type = 'button';
    btnDone.addEventListener('click', () => {
      closeOverlay();
      notifyFinished();
    });
    body.appendChild(btnDone);

    shell.appendChild(body);
  }

  function renderOverlay() {
    const shell = document.getElementById('workout-shell');
    if (!shell) return;
    shell.innerHTML = '';
    if (uiState.mode === 'strength') renderStrengthOverlay(shell);
    else if (uiState.mode === 'cardio' || uiState.mode === 'intervals') renderCardioOverlay(shell);
    else if (uiState.mode === 'micro') renderMicroOverlay(shell);
    else if (uiState.mode === 'complete') renderCompletionOverlay(shell);
  }

  /* ==========================================================================
     Public API
     ========================================================================== */
  function openSession(session, context) {
    const ctx = context || {};
    uiState.context = ctx;
    uiState.infoOpen = false;
    uiState.noteOpen = false;
    uiState.editingCell = null;
    uiState.completionSummary = null;

    if (ctx.resumeDraft && typeof ctx.resumeDraft === 'object') {
      uiState.draft = JSON.parse(JSON.stringify(ctx.resumeDraft));
      uiState.mode = uiState.draft.sessionType;
    } else if (session?.type === 'strength') {
      uiState.draft = createStrengthDraft(session, ctx);
      uiState.mode = 'strength';
      persistDraft();
    } else {
      uiState.draft = createCardioDraft(session, ctx);
      uiState.mode = uiState.draft.sessionType;
      persistDraft();
    }

    openOverlay();
    renderOverlay();
  }

  function openMicroRoutine(routine, context) {
    if (!routine) return;
    const ctx = context || {};
    uiState.context = ctx;
    uiState.mode = 'micro';
    uiState.draft = {
      programId: ctx.programEntry?.id || null,
      routineId: routine.id,
      title: routine.title,
      durationText: routine.durationText || '',
      dateKey: ctx.model?.dateKey || window.AdaptiveEngine.toLocalDateKey(new Date()),
      isoWeek: ctx.model?.isoWeek || window.AdaptiveEngine.getIsoWeekString(new Date()),
      items: Array.isArray(routine.items) ? routine.items : [],
      checked: (Array.isArray(routine.items) ? routine.items : []).map(() => false)
    };
    openOverlay();
    renderOverlay();
  }

  function rerenderIfOpen() {
    if (!uiState.mode) return;
    renderOverlay();
  }

  function isOpen() {
    return Boolean(uiState.mode);
  }

  function init(hooks) {
    uiState.hooks = hooks || {};
    const btnCloseSub = document.getElementById('btn-close-wo-sheet');
    const subOverlay = document.getElementById('sheet-workout-overview');
    if (btnCloseSub) btnCloseSub.addEventListener('click', closeSubSheet);
    if (subOverlay) {
      subOverlay.addEventListener('click', (e) => {
        if (e.target === subOverlay) closeSubSheet();
      });
    }
  }

  const WorkoutUI = {
    init,
    openSession,
    openMicroRoutine,
    rerenderIfOpen,
    isOpen
  };

  if (rootScope) {
    rootScope.WorkoutUI = WorkoutUI;
  }
})(typeof window !== 'undefined' ? window : globalThis);
