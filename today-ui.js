/**
 * Training Planner PWA - Calm "Today" UI Module (Phase 2)
 * Radically clean single-focus recommendation, 1-tap "This week" overrides,
 * session preview/completion sheet, club-day check-in, and floating micro-routines.
 */
(function (rootScope) {
  'use strict';

  const uiState = {
    hooks: {},
    weekPanelOpen: false,
    sheetMode: null, // 'session' | 'club' | 'micro' | null
    sheetPayload: null,
    selectedSessionRpe: null,
    selectedClubRpe: null,
    clubNoteDraft: '',
    lastRenderedContainer: null,
    poppedMicroIds: new Set()
  };

  function tr(key, params) {
    return typeof window.t === 'function' ? window.t(key, params) : key;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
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

  function formatExerciseShort(ex) {
    let target = `${ex.sets} × `;
    if (ex.durationSec) target += `${ex.durationSec}s`;
    else if (ex.repMax && ex.repMax !== ex.repMin) target += `${ex.repMin}–${ex.repMax}`;
    else target += `${ex.repMin}`;
    return ex.perSide ? `${target} · ${tr('program_per_side')}` : target;
  }

  function getActiveProgramEntry(data) {
    if (!data || !data.activeProgramId || !Array.isArray(data.programs)) return null;
    return data.programs.find((p) => p.id === data.activeProgramId) || null;
  }

  function syncAppState() {
    if (typeof uiState.hooks.onStateChange === 'function') {
      uiState.hooks.onStateChange();
    }
  }

  function refreshToday() {
    if (uiState.lastRenderedContainer) {
      renderTodayView(uiState.lastRenderedContainer);
    }
  }

  function buildPacingText(pacing) {
    if (pacing.status === 'rest-week') {
      return tr('today_pacing_rest_week');
    }
    if (pacing.status === 'complete') {
      return tr('today_pacing_complete', { total: pacing.totalWeeklyTarget });
    }
    if (pacing.status === 'short') {
      const dropLabel = pacing.dropCandidates.map((c) => c.title).join(', ') || '—';
      return tr('today_pacing_short', {
        open: pacing.openSessions,
        free: pacing.freeDaysLeft,
        drop: dropLabel
      });
    }
    if (pacing.status === 'tight') {
      if (pacing.spreadTight && pacing.slack > 0) {
        return tr('today_pacing_tight_spread', { open: pacing.openSessions });
      }
      return tr('today_pacing_tight', {
        open: pacing.openSessions,
        free: pacing.freeDaysLeft
      });
    }
    if (pacing.freeDaysLeft === 1) {
      return tr('today_pacing_on_track_one', {
        done: pacing.completedSessions,
        total: pacing.totalWeeklyTarget
      });
    }
    return tr('today_pacing_on_track', {
      done: pacing.completedSessions,
      total: pacing.totalWeeklyTarget,
      free: pacing.freeDaysLeft
    });
  }

  function cycleDayMode(currentType) {
    if (currentType === 'free') return 'blocked';
    if (currentType === 'blocked') return 'club';
    return 'free';
  }

  /* ==========================================================================
     Bottom Sheet (#sheet-today): Session Preview, Club Check-in, Micro Preview
     ========================================================================== */
  function openSheetShell(titleText) {
    const sheet = document.getElementById('sheet-today');
    const titleEl = document.getElementById('sheet-today-title');
    const body = document.getElementById('sheet-today-body');
    if (!sheet || !body) return null;
    if (titleEl) titleEl.textContent = titleText || '';
    body.innerHTML = '';
    sheet.classList.add('open');
    document.body.style.overflow = 'hidden';
    return body;
  }

  function closeTodaySheet() {
    uiState.sheetMode = null;
    uiState.sheetPayload = null;
    const sheet = document.getElementById('sheet-today');
    if (sheet) sheet.classList.remove('open');
    document.body.style.overflow = '';
  }

  function openSessionSheet(session, model, programEntry) {
    uiState.sheetMode = 'session';
    uiState.sheetPayload = { session, model, programEntry };
    uiState.selectedSessionRpe = null;
    renderSessionSheet();
  }

  function renderSessionSheet() {
    const payload = uiState.sheetPayload;
    if (!payload) return;
    const { session, model, programEntry } = payload;
    const body = openSheetShell(session.title);
    if (!body) return;

    const metaBits = [];
    if (session.subtitle) metaBits.push(session.subtitle);
    if (session.durationText) metaBits.push(session.durationText);
    if (metaBits.length > 0) {
      body.appendChild(el('p', 'sheet-sub-meta', metaBits.join(' · ')));
    }

    if (session.type === 'strength') {
      if (Array.isArray(session.warmup) && session.warmup.length > 0) {
        const wg = el('div', 'today-sheet-group');
        wg.appendChild(el('h3', 'session-detail-label', tr('program_warmup_label')));
        const ul = el('ul', 'detail-item-list');
        session.warmup.forEach((w) => {
          const li = el('li', 'detail-item-row');
          li.appendChild(el('span', 'detail-item-name', w.name));
          const m = formatPrepMeta(w);
          if (m) li.appendChild(el('span', 'detail-item-meta tabular-nums', m));
          ul.appendChild(li);
        });
        wg.appendChild(ul);
        body.appendChild(wg);
      }

      if (Array.isArray(session.main) && session.main.length > 0) {
        const mg = el('div', 'today-sheet-group');
        const label = session.effectiveTargetRir
          ? `${tr('program_main_label')} · RIR ${session.effectiveTargetRir}`
          : tr('program_main_label');
        mg.appendChild(el('h3', 'session-detail-label', label));
        const ul = el('ul', 'detail-item-list');
        session.main.forEach((ex, idx) => {
          const li = el('li', 'detail-item-row');
          li.appendChild(el('span', 'detail-item-name', `${idx + 1}. ${ex.exercise}`));
          li.appendChild(el('span', 'detail-item-meta tabular-nums', formatExerciseShort(ex)));
          ul.appendChild(li);
        });
        mg.appendChild(ul);
        body.appendChild(mg);
      }

      if (Array.isArray(session.cooldown) && session.cooldown.length > 0) {
        const cg = el('div', 'today-sheet-group');
        cg.appendChild(el('h3', 'session-detail-label', tr('program_cooldown_label')));
        const ul = el('ul', 'detail-item-list');
        session.cooldown.forEach((c) => {
          const li = el('li', 'detail-item-row');
          li.appendChild(el('span', 'detail-item-name', c.name));
          const m = formatPrepMeta(c);
          if (m) li.appendChild(el('span', 'detail-item-meta tabular-nums', m));
          ul.appendChild(li);
        });
        cg.appendChild(ul);
        body.appendChild(cg);
      }
    } else {
      if (session.protocol) {
        const pg = el('div', 'today-sheet-group');
        pg.appendChild(el('h3', 'session-detail-label', tr('program_protocol_label')));
        pg.appendChild(el('p', 'session-detail-text', session.protocol));
        body.appendChild(pg);
      }
      if (session.note) {
        const ng = el('div', 'today-sheet-group');
        ng.appendChild(el('h3', 'session-detail-label', tr('program_note_label')));
        ng.appendChild(el('p', 'session-detail-text muted-note', session.note));
        body.appendChild(ng);
      }
    }

    // Optional quick RPE row (6..10)
    const rpeGroup = el('div', 'today-sheet-group');
    rpeGroup.appendChild(el('span', 'session-detail-label', tr('today_optional_rpe')));
    const rpeRow = el('div', 'rpe-row-compact');
    [6, 7, 8, 9, 10].forEach((val) => {
      const btn = el('button', `rpe-pill${uiState.selectedSessionRpe === val ? ' active' : ''}`, String(val));
      btn.type = 'button';
      btn.setAttribute('aria-pressed', uiState.selectedSessionRpe === val ? 'true' : 'false');
      btn.addEventListener('click', () => {
        uiState.selectedSessionRpe = uiState.selectedSessionRpe === val ? null : val;
        rpeRow.querySelectorAll('.rpe-pill').forEach((other) => {
          const active = Number(other.textContent) === uiState.selectedSessionRpe;
          other.classList.toggle('active', active);
          other.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      });
      rpeRow.appendChild(btn);
    });
    rpeGroup.appendChild(rpeRow);
    body.appendChild(rpeGroup);

    const btnComplete = el('button', 'btn-primary w-full', tr('today_mark_complete'));
    btnComplete.type = 'button';
    btnComplete.addEventListener('click', async () => {
      const savedLog = await window.StorageService.addLog({
        kind: 'session',
        programId: programEntry.id,
        sessionId: session.id,
        sessionType: session.type,
        title: session.title,
        dateKey: model.dateKey,
        isoWeek: model.isoWeek,
        loadTags: Array.isArray(session.loadTags) ? session.loadTags : [],
        rpe: uiState.selectedSessionRpe,
        note: '',
        details: null
      });
      syncAppState();
      closeTodaySheet();
      refreshToday();
      window.AppUtils.showToast(tr('today_session_logged_toast', { title: session.title }), async () => {
        await window.StorageService.deleteLog(savedLog.id);
        syncAppState();
        refreshToday();
        window.AppUtils.showToast(tr('today_log_undone_toast'));
      });
    });
    body.appendChild(btnComplete);
  }

  function openClubCheckinSheet(model, existingLog) {
    uiState.sheetMode = 'club';
    uiState.sheetPayload = { model, existingLog: existingLog || null };
    uiState.selectedClubRpe = existingLog?.rpe || null;
    uiState.clubNoteDraft = existingLog?.note || '';
    renderClubCheckinSheet();
  }

  function renderClubCheckinSheet() {
    const payload = uiState.sheetPayload;
    if (!payload) return;
    const { model, existingLog } = payload;
    const clubLabel = model.todayDayInfo.label || 'Club';
    const body = openSheetShell(clubLabel);
    if (!body) return;

    const rpeGroup = el('div', 'today-sheet-group');
    rpeGroup.appendChild(el('span', 'session-detail-label', tr('today_optional_rpe')));
    const rpeGrid = el('div', 'rpe-grid-10');
    for (let val = 1; val <= 10; val += 1) {
      const btn = el('button', `rpe-pill${uiState.selectedClubRpe === val ? ' active' : ''}`, String(val));
      btn.type = 'button';
      btn.setAttribute('aria-pressed', uiState.selectedClubRpe === val ? 'true' : 'false');
      btn.addEventListener('click', () => {
        uiState.selectedClubRpe = uiState.selectedClubRpe === val ? null : val;
        rpeGrid.querySelectorAll('.rpe-pill').forEach((other) => {
          const active = Number(other.textContent) === uiState.selectedClubRpe;
          other.classList.toggle('active', active);
          other.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      });
      rpeGrid.appendChild(btn);
    }
    rpeGroup.appendChild(rpeGrid);
    body.appendChild(rpeGroup);

    const noteGroup = el('div', 'today-sheet-group');
    const noteLabel = el('label', 'session-detail-label', tr('today_club_note_label'));
    const noteInput = el('input', 'text-input');
    noteInput.type = 'text';
    noteInput.id = 'today-club-note-input';
    noteInput.maxLength = 140;
    noteInput.placeholder = tr('today_club_note_placeholder');
    noteInput.value = uiState.clubNoteDraft;
    noteLabel.setAttribute('for', noteInput.id);
    noteInput.addEventListener('input', () => {
      uiState.clubNoteDraft = noteInput.value;
    });
    noteGroup.appendChild(noteLabel);
    noteGroup.appendChild(noteInput);
    body.appendChild(noteGroup);

    const actions = el('div', 'confirm-actions');
    const btnCancel = el('button', 'btn-secondary', tr('cancel'));
    btnCancel.type = 'button';
    btnCancel.addEventListener('click', closeTodaySheet);

    const btnSave = el('button', 'btn-primary', tr('save'));
    btnSave.type = 'button';
    btnSave.addEventListener('click', async () => {
      const note = uiState.clubNoteDraft.trim();
      if (existingLog) {
        await window.StorageService.updateLog(existingLog.id, {
          rpe: uiState.selectedClubRpe,
          note
        });
      } else {
        await window.StorageService.addLog({
          kind: 'club',
          programId: null,
          sessionId: null,
          sessionType: 'club',
          title: clubLabel,
          dateKey: model.dateKey,
          isoWeek: model.isoWeek,
          loadTags: ['club-sport'],
          rpe: uiState.selectedClubRpe,
          note,
          details: null
        });
      }
      syncAppState();
      closeTodaySheet();
      refreshToday();
      window.AppUtils.showToast(tr('today_club_saved_toast'));
    });

    actions.appendChild(btnCancel);
    actions.appendChild(btnSave);
    body.appendChild(actions);
  }

  function openMicroSheet(routine) {
    uiState.sheetMode = 'micro';
    uiState.sheetPayload = { routine };
    renderMicroSheet();
  }

  function renderMicroSheet() {
    const payload = uiState.sheetPayload;
    if (!payload) return;
    const { routine } = payload;
    const body = openSheetShell(routine.title);
    if (!body) return;

    if (routine.durationText) {
      body.appendChild(el('p', 'sheet-sub-meta', routine.durationText));
    }

    const ul = el('ul', 'detail-item-list');
    routine.items.forEach((it) => {
      const li = el('li', 'detail-item-row');
      li.appendChild(el('span', 'detail-item-name', it.name));
      const m = formatPrepMeta(it);
      if (m) li.appendChild(el('span', 'detail-item-meta tabular-nums', m));
      ul.appendChild(li);
    });
    body.appendChild(ul);
  }

  /* ==========================================================================
     Main Today View Renderer (Radically Calm & Spacious)
     ========================================================================== */
  function renderTodayView(containerEl) {
    if (!containerEl) return;
    uiState.lastRenderedContainer = containerEl;
    containerEl.innerHTML = '';

    const data = window.StorageService.getStateSync();
    const programEntry = getActiveProgramEntry(data);

    if (!programEntry) {
      const card = el('div', 'card empty-state-card');
      card.appendChild(el('h1', 'empty-state-title', tr('today_no_program_title')));
      card.appendChild(el('p', 'empty-state-sub', tr('today_no_program_sub')));
      const btn = el('button', 'btn-primary today-empty-cta', tr('today_go_program'));
      btn.type = 'button';
      btn.addEventListener('click', () => {
        if (typeof uiState.hooks.switchTab === 'function') uiState.hooks.switchTab('program');
      });
      card.appendChild(btn);
      containerEl.appendChild(card);
      return;
    }

    const model = window.AdaptiveEngine.recommendForToday(data, programEntry, new Date());
    const wrap = el('div', 'today-stack');

    // 1. Calm Top Pacing Strip + Collapsible "Deze week" Mini-Panel
    const pacingWrap = el('div', 'today-pacing-wrap');
    const topBar = el('div', 'today-top-bar');
    topBar.appendChild(el('span', 'today-weekday', tr(`day_full_${model.isoDay}`)));

    const weekToggleBtn = el('button', 'today-week-toggle');
    weekToggleBtn.type = 'button';
    weekToggleBtn.setAttribute('aria-expanded', uiState.weekPanelOpen ? 'true' : 'false');
    weekToggleBtn.appendChild(el('span', '', tr('today_this_week_btn')));
    if (model.hasWeekOverride) {
      weekToggleBtn.appendChild(el('span', 'override-dot'));
    }
    weekToggleBtn.addEventListener('click', () => {
      uiState.weekPanelOpen = !uiState.weekPanelOpen;
      refreshToday();
    });
    topBar.appendChild(weekToggleBtn);
    pacingWrap.appendChild(topBar);

    const progressTrack = el('div', 'today-progress-track');
    const pct = model.pacing.totalWeeklyTarget > 0
      ? Math.min(100, Math.round((model.pacing.completedSessions / model.pacing.totalWeeklyTarget) * 100))
      : 0;
    const progressFill = el('div', 'today-progress-fill');
    progressFill.style.width = `${model.pacing.isRestWeek ? 0 : pct}%`;
    progressTrack.appendChild(progressFill);
    pacingWrap.appendChild(progressTrack);

    const pacingLine = el('p', `today-pacing-line today-status-${model.pacing.status} tabular-nums`, buildPacingText(model.pacing));
    pacingWrap.appendChild(pacingLine);

    if (uiState.weekPanelOpen) {
      const panel = el('div', 'week-override-panel');
      const dayRow = el('div', 'week-override-days');

      model.weekDays.forEach((wd) => {
        const btn = el('button', `week-day-chip type-${wd.type}${wd.isToday ? ' is-today' : ''}${wd.isOverridden ? ' is-overridden' : ''}`);
        btn.type = 'button';
        btn.appendChild(el('span', 'week-day-name', tr(`day_short_${wd.isoDay}`)));
        btn.appendChild(el('span', 'week-day-state', tr(`today_day_status_${wd.type}`)));
        btn.addEventListener('click', async () => {
          const nextMode = cycleDayMode(wd.type);
          if (model.weekFlags.restWeek) {
            await window.StorageService.setWeekFlags(model.isoWeek, { restWeek: false });
          }
          await window.StorageService.setDayOverride(model.isoWeek, wd.dateKey, nextMode);
          syncAppState();
          refreshToday();
        });
        dayRow.appendChild(btn);
      });
      panel.appendChild(dayRow);

      const flagRow = el('div', 'week-override-flags');

      const btnNoClub = el('button', `week-flag-btn${model.weekFlags.noClub ? ' active' : ''}`, tr('today_week_no_club'));
      btnNoClub.type = 'button';
      btnNoClub.setAttribute('aria-pressed', model.weekFlags.noClub ? 'true' : 'false');
      btnNoClub.addEventListener('click', async () => {
        await window.StorageService.setWeekFlags(model.isoWeek, { noClub: !model.weekFlags.noClub });
        syncAppState();
        refreshToday();
      });

      const btnRestWeek = el('button', `week-flag-btn${model.weekFlags.restWeek ? ' active' : ''}`, tr('today_week_rest_week'));
      btnRestWeek.type = 'button';
      btnRestWeek.setAttribute('aria-pressed', model.weekFlags.restWeek ? 'true' : 'false');
      btnRestWeek.addEventListener('click', async () => {
        await window.StorageService.setWeekFlags(model.isoWeek, { restWeek: !model.weekFlags.restWeek });
        syncAppState();
        refreshToday();
      });

      flagRow.appendChild(btnNoClub);
      flagRow.appendChild(btnRestWeek);
      panel.appendChild(flagRow);

      if (model.hasWeekOverride) {
        const btnReset = el('button', 'week-reset-link', tr('today_week_reset'));
        btnReset.type = 'button';
        btnReset.addEventListener('click', async () => {
          await window.StorageService.resetWeekOverride(model.isoWeek);
          syncAppState();
          refreshToday();
        });
        panel.appendChild(btnReset);
      }

      pacingWrap.appendChild(panel);
    }

    wrap.appendChild(pacingWrap);

    // 2. Single Central Hero Card
    const rec = model.recommendation;
    const hero = el('div', 'card today-hero-card');

    if (rec.kind === 'session' && rec.session) {
      hero.appendChild(el('span', 'today-hero-kicker', tr('today_label_recommended')));
      hero.appendChild(el('h1', 'today-hero-title', rec.session.title));
      if (rec.session.durationText) {
        hero.appendChild(el('p', 'today-hero-meta tabular-nums', rec.session.durationText));
      }
      hero.appendChild(el('p', 'today-hero-reason', tr(rec.reasonKey, rec.reasonParams)));

      const btnStart = el('button', 'btn-primary w-full today-hero-cta', tr('today_open_session'));
      btnStart.type = 'button';
      btnStart.addEventListener('click', () => openSessionSheet(rec.session, model, programEntry));
      hero.appendChild(btnStart);
    } else if (rec.kind === 'club-day') {
      const clubLabel = rec.clubLabel || 'Club';
      hero.appendChild(el('h1', 'today-hero-title', clubLabel));
      hero.appendChild(el('p', 'today-hero-reason', tr('today_club_sub')));

      if (model.todayClubLog) {
        const statusText = model.todayClubLog.rpe
          ? tr('today_club_checked_in', { rpe: model.todayClubLog.rpe })
          : tr('today_club_checked_in_no_rpe');
        hero.appendChild(el('p', 'today-club-status tabular-nums', statusText));

        const subActions = el('div', 'today-text-actions');
        const btnEdit = el('button', 'today-inline-link', tr('today_club_edit_btn'));
        btnEdit.type = 'button';
        btnEdit.addEventListener('click', () => openClubCheckinSheet(model, model.todayClubLog));

        const btnRem = el('button', 'today-inline-link', tr('today_club_remove_btn'));
        btnRem.type = 'button';
        btnRem.addEventListener('click', async () => {
          await window.StorageService.deleteLog(model.todayClubLog.id);
          syncAppState();
          refreshToday();
          window.AppUtils.showToast(tr('today_log_undone_toast'));
        });

        subActions.appendChild(btnEdit);
        subActions.appendChild(btnRem);
        hero.appendChild(subActions);
      } else {
        const actions = el('div', 'today-club-actions');
        const btnCheckin = el('button', 'btn-primary', tr('today_club_checkin_btn'));
        btnCheckin.type = 'button';
        btnCheckin.addEventListener('click', () => openClubCheckinSheet(model, null));

        const btnMissed = el('button', 'btn-secondary', tr('today_club_missed_btn'));
        btnMissed.type = 'button';
        btnMissed.addEventListener('click', async () => {
          const prevOverride = data.weekOverrides?.[model.isoWeek]?.days?.[model.dateKey] || null;
          await window.StorageService.setDayOverride(model.isoWeek, model.dateKey, 'free');
          syncAppState();
          refreshToday();
          window.AppUtils.showToast(tr('today_club_missed_toast'), async () => {
            await window.StorageService.setDayOverride(model.isoWeek, model.dateKey, prevOverride);
            syncAppState();
            refreshToday();
          });
        });

        actions.appendChild(btnCheckin);
        actions.appendChild(btnMissed);
        hero.appendChild(actions);
      }
    } else if (rec.kind === 'already-trained') {
      const lastLog = model.todayCompletedLogs[model.todayCompletedLogs.length - 1];
      hero.appendChild(el('h1', 'today-hero-title', tr('today_already_title')));
      hero.appendChild(el('p', 'today-hero-reason', tr('today_reason_already_trained', { title: lastLog?.title || '' })));
      if (lastLog) {
        const btnUndo = el('button', 'today-inline-link', tr('today_undo_link'));
        btnUndo.type = 'button';
        btnUndo.addEventListener('click', async () => {
          await window.StorageService.deleteLog(lastLog.id);
          syncAppState();
          refreshToday();
          window.AppUtils.showToast(tr('today_log_undone_toast'));
        });
        hero.appendChild(btnUndo);
      }
    } else if (rec.kind === 'rest-day') {
      hero.appendChild(el('h1', 'today-hero-title', tr('today_rest_title')));
      hero.appendChild(el('p', 'today-hero-reason', tr(rec.reasonKey, rec.reasonParams)));
    } else if (rec.kind === 'blocked-day') {
      hero.appendChild(el('h1', 'today-hero-title', tr('today_blocked_title')));
      hero.appendChild(el('p', 'today-hero-reason', tr(rec.reasonKey, rec.reasonParams)));
    } else if (rec.kind === 'rest-week') {
      hero.appendChild(el('h1', 'today-hero-title', tr('today_rest_week_title')));
      hero.appendChild(el('p', 'today-hero-reason', tr(rec.reasonKey, rec.reasonParams)));
    } else if (rec.kind === 'week-complete') {
      hero.appendChild(el('h1', 'today-hero-title', tr('today_complete_title')));
      hero.appendChild(el('p', 'today-hero-reason', tr(rec.reasonKey, rec.reasonParams)));
    }

    wrap.appendChild(hero);

    // 3. Flat Alternatives ("Of kies een andere sessie")
    if (Array.isArray(model.alternatives) && model.alternatives.length > 0) {
      const altSec = el('div', 'today-flat-section');
      altSec.appendChild(el('h2', 'today-flat-label', tr('today_alternatives_title')));
      const list = el('div', 'today-flat-list');
      model.alternatives.forEach((sess) => {
        const row = el('button', 'today-flat-row');
        row.type = 'button';
        row.appendChild(el('span', 'today-flat-title', sess.title));
        if (sess.durationText) {
          row.appendChild(el('span', 'today-flat-meta tabular-nums', sess.durationText));
        }
        row.addEventListener('click', () => openSessionSheet(sess, model, programEntry));
        list.appendChild(row);
      });
      altSec.appendChild(list);
      wrap.appendChild(altSec);
    }

    // 4. Floating Micro-Routines
    if (Array.isArray(model.microRoutines) && model.microRoutines.length > 0) {
      const microSec = el('div', 'today-flat-section');
      microSec.appendChild(el('h2', 'today-flat-label', tr('today_micros_title')));
      const list = el('div', 'today-flat-list');

      model.microRoutines.forEach((mr) => {
        const row = el('div', 'today-micro-row');
        const infoBtn = el('button', 'today-micro-info');
        infoBtn.type = 'button';
        const parts = [mr.routine.title, `${mr.completedThisWeek}/${mr.weeklyTarget}`];
        if (mr.routine.durationText) parts.push(mr.routine.durationText);
        infoBtn.appendChild(el('span', 'today-flat-title', mr.routine.title));
        infoBtn.appendChild(
          el('span', 'today-flat-meta tabular-nums', parts.slice(1).join(' · '))
        );
        infoBtn.addEventListener('click', () => openMicroSheet(mr.routine));

        const checkClass = `micro-check-circle${mr.doneToday ? ' checked' : ''}${uiState.poppedMicroIds.has(mr.routine.id) ? ' pop-check' : ''}`;
        const checkBtn = el('button', checkClass, mr.doneToday ? '✓' : '');
        checkBtn.type = 'button';
        checkBtn.setAttribute('aria-label', mr.routine.title);
        checkBtn.setAttribute('aria-pressed', mr.doneToday ? 'true' : 'false');
        checkBtn.addEventListener('click', async () => {
          if (mr.doneToday && mr.todayLogId) {
            await window.StorageService.deleteLog(mr.todayLogId);
            syncAppState();
            refreshToday();
            window.AppUtils.showToast(tr('today_micro_removed_toast', { title: mr.routine.title }));
          } else {
            const added = await window.StorageService.addLog({
              kind: 'micro',
              programId: programEntry.id,
              sessionId: mr.routine.id,
              sessionType: 'micro',
              title: mr.routine.title,
              dateKey: model.dateKey,
              isoWeek: model.isoWeek,
              loadTags: [],
              rpe: null,
              note: '',
              details: null
            });
            uiState.poppedMicroIds.add(mr.routine.id);
            setTimeout(() => uiState.poppedMicroIds.delete(mr.routine.id), 250);
            syncAppState();
            refreshToday();
            window.AppUtils.showToast(tr('today_micro_logged_toast', { title: mr.routine.title }), async () => {
              await window.StorageService.deleteLog(added.id);
              syncAppState();
              refreshToday();
            });
          }
        });

        row.appendChild(infoBtn);
        row.appendChild(checkBtn);
        list.appendChild(row);
      });

      microSec.appendChild(list);
      wrap.appendChild(microSec);
    }

    containerEl.appendChild(wrap);
  }

  function rerenderIfOpen() {
    if (uiState.sheetMode === 'session') renderSessionSheet();
    if (uiState.sheetMode === 'club') renderClubCheckinSheet();
    if (uiState.sheetMode === 'micro') renderMicroSheet();
  }

  function init(hooks) {
    uiState.hooks = hooks || {};
    const btnClose = document.getElementById('btn-close-today-sheet');
    const overlay = document.getElementById('sheet-today');
    if (btnClose) btnClose.addEventListener('click', closeTodaySheet);
    if (overlay) {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeTodaySheet();
      });
    }
  }

  const TodayUI = {
    init,
    renderTodayView,
    closeTodaySheet,
    rerenderIfOpen
  };

  if (rootScope) {
    rootScope.TodayUI = TodayUI;
  }
})(typeof window !== 'undefined' ? window : globalThis);
