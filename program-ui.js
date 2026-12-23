/**
 * Training Planner PWA - Phase 1 UI Module
 * Handles 3-step Onboarding Wizard, shared Profile Editor,
 * shared AI-prompt / JSON Import panel, Program tab, and Program switcher sheets.
 */
(function (rootScope) {
  'use strict';

  const RECOVERY_PROFILES = [
    { id: 'balanced', titleKey: 'recovery_balanced_title', descKey: 'recovery_balanced_desc' },
    { id: 'high-volume-split', titleKey: 'recovery_high_volume_title', descKey: 'recovery_high_volume_desc' },
    { id: 'recovery-first', titleKey: 'recovery_first_title', descKey: 'recovery_first_desc' }
  ];

  const uiState = {
    hooks: {},
    onboardingOpen: false,
    onboardingCanClose: false,
    onboardingStep: 1,
    onboardingDraft: null,
    onboardingMode: 'preset', // 'preset' | 'import'
    selectedPresetId: null,
    presetCache: new Map(), // id -> validated program
    presetErrors: new Map(),
    presetLoading: false,
    activeSheetMode: null, // 'picker' | 'profile' | null
    pickerAddMode: 'preset', // 'preset' | 'import'
    expandedSessions: new Set(),
    expandedMicros: new Set(),
    rulesOpen: false,
    importJsonText: '',
    importValidation: null,
    importPromptOpen: false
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

  function formatDayList(days) {
    return days.map((d) => tr(`day_short_${d}`)).join(', ');
  }

  function formatDurationLabel(program) {
    if (program && Number.isInteger(program.durationWeeks) && program.durationWeeks > 0) {
      return tr('preset_weeks_label', { count: program.durationWeeks });
    }
    return tr('preset_ongoing');
  }

  function formatPrepItem(item) {
    const parts = [];
    if (item.sets) parts.push(`${item.sets}×`);
    if (item.reps) {
      parts.push(item.sets ? `${item.reps}` : `${item.reps} reps`);
    } else if (item.durationSec) {
      parts.push(`${item.durationSec}s`);
    }
    let meta = parts.join('');
    if (item.perSide) {
      meta = meta ? `${meta} · ${tr('program_per_side')}` : tr('program_per_side');
    }
    return meta;
  }

  function formatExerciseTarget(ex) {
    const parts = [];
    let mainPart = `${ex.sets} × `;
    if (ex.durationSec) {
      mainPart += `${ex.durationSec}s`;
    } else if (ex.repMax && ex.repMax !== ex.repMin) {
      mainPart += `${ex.repMin}–${ex.repMax}`;
    } else {
      mainPart += `${ex.repMin}`;
    }
    parts.push(mainPart);
    if (ex.perSide) parts.push(tr('program_per_side'));
    if (Number.isInteger(ex.restSec) && ex.restSec > 0) parts.push(tr('program_rest_sec', { sec: ex.restSec }));
    if (ex.tempo) parts.push(tr('program_tempo', { tempo: ex.tempo }));
    return parts.join(' · ');
  }

  function buildProfileSummaryText(draft) {
    const clubDays = draft.fixedSportDays.slice().sort((a, b) => a - b);
    const blockedDays = draft.blockedDays.slice().sort((a, b) => a - b);
    const freeCount = Math.max(0, 7 - clubDays.length - blockedDays.length);
    const segments = [];

    segments.push(tr(freeCount === 1 ? 'profile_summary_free_one' : 'profile_summary_free', { count: freeCount }));

    if (clubDays.length > 0) {
      const clubName = (draft.clubLabel || '').trim();
      const daysText = formatDayList(clubDays);
      if (clubName) {
        segments.push(tr('profile_summary_club_named', { count: clubDays.length, name: clubName, days: daysText }));
      } else {
        segments.push(tr(clubDays.length === 1 ? 'profile_summary_club_one' : 'profile_summary_club', {
          count: clubDays.length,
          days: daysText
        }));
      }
    }

    if (blockedDays.length > 0) {
      segments.push(tr('profile_summary_blocked', { count: blockedDays.length, days: formatDayList(blockedDays) }));
    }

    return segments.join(' · ');
  }

  function createProfileDraftFromState() {
    const data = window.StorageService.getStateSync();
    const fixed = Array.isArray(data.profile.fixedSportDays) ? data.profile.fixedSportDays : [];
    const existingLabel = fixed.find((entry) => entry && entry.label)?.label || '';
    return {
      name: data.profile.name || '',
      blockedDays: Array.isArray(data.profile.blockedDays) ? data.profile.blockedDays.slice() : [],
      fixedSportDays: fixed.map((entry) => entry.day),
      clubLabel: existingLabel,
      recoveryProfile: data.profile.recoveryProfile || 'balanced'
    };
  }

  function buildProfilePayload(draft, onboardingCompleted) {
    const fixedUnique = Array.from(new Set(draft.fixedSportDays))
      .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      .sort((a, b) => a - b);
    const fixedSet = new Set(fixedUnique);
    const blockedUnique = Array.from(new Set(draft.blockedDays))
      .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6 && !fixedSet.has(d))
      .sort((a, b) => a - b);
    const label = (draft.clubLabel || '').trim();

    return {
      name: (draft.name || '').trim(),
      blockedDays: blockedUnique,
      fixedSportDays: fixedUnique.map((day) => ({ day, label })),
      recoveryProfile: draft.recoveryProfile || 'balanced',
      ...(onboardingCompleted !== undefined ? { onboardingCompleted: Boolean(onboardingCompleted) } : {})
    };
  }

  async function copyTextWithFallback(text) {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (err) {
        // Fall through to legacy textarea copy
      }
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
      ta.remove();
      return Boolean(ok);
    } catch (err) {
      return false;
    }
  }

  async function ensurePresetsLoaded(onUpdate) {
    if (uiState.presetLoading) return;
    const catalog = window.ProgramSchema?.PRESET_CATALOG || [];
    const missing = catalog.filter((entry) => !uiState.presetCache.has(entry.id));
    if (missing.length === 0) return;

    uiState.presetLoading = true;
    await Promise.all(
      missing.map(async (entry) => {
        try {
          const loaded = await window.ProgramSchema.loadPresetProgram(entry.id);
          uiState.presetCache.set(entry.id, loaded.program);
          uiState.presetErrors.delete(entry.id);
        } catch (err) {
          uiState.presetErrors.set(entry.id, err.message || String(err));
        }
      })
    );
    uiState.presetLoading = false;
    if (typeof onUpdate === 'function') onUpdate();
  }

  /* ==========================================================================
     Shared Component 1: Training Week & Recovery Profile Editor
     ========================================================================== */
  function createProfileEditor(draft, onChange) {
    const wrap = el('div', 'profile-editor');

    // Blocked days
    const blockedGroup = el('div', 'editor-group');
    blockedGroup.appendChild(el('label', 'editor-label', tr('profile_blocked_label')));
    blockedGroup.appendChild(el('p', 'editor-hint', tr('profile_blocked_hint')));
    const blockedRow = el('div', 'day-chips-row');

    // Club / sport days
    const clubGroup = el('div', 'editor-group');
    clubGroup.appendChild(el('label', 'editor-label', tr('profile_club_label')));
    clubGroup.appendChild(el('p', 'editor-hint', tr('profile_club_hint')));
    const clubRow = el('div', 'day-chips-row');

    // Club name input
    const clubNameWrap = el('div', 'editor-club-name-wrap');
    const clubNameLabel = el('label', 'editor-label-sm', tr('profile_club_name_label'));
    const clubNameInput = el('input', 'text-input');
    clubNameInput.type = 'text';
    clubNameInput.maxLength = 40;
    clubNameInput.placeholder = tr('profile_club_name_placeholder');
    clubNameInput.value = draft.clubLabel || '';
    clubNameInput.id = `input-club-name-${Math.random().toString(36).slice(2, 7)}`;
    clubNameLabel.setAttribute('for', clubNameInput.id);
    clubNameWrap.appendChild(clubNameLabel);
    clubNameWrap.appendChild(clubNameInput);

    // Live summary
    const summaryEl = el('p', 'editor-summary tabular-nums');

    function syncVisuals() {
      blockedRow.querySelectorAll('.day-chip').forEach((btn) => {
        const d = Number(btn.dataset.day);
        const active = draft.blockedDays.includes(d);
        btn.classList.toggle('active-blocked', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      clubRow.querySelectorAll('.day-chip').forEach((btn) => {
        const d = Number(btn.dataset.day);
        const active = draft.fixedSportDays.includes(d);
        btn.classList.toggle('active-club', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      clubNameWrap.hidden = draft.fixedSportDays.length === 0;
      summaryEl.textContent = buildProfileSummaryText(draft);
      if (typeof onChange === 'function') onChange();
    }

    for (let d = 0; d < 7; d += 1) {
      const bBtn = el('button', 'day-chip', tr(`day_short_${d}`));
      bBtn.type = 'button';
      bBtn.dataset.day = String(d);
      bBtn.addEventListener('click', () => {
        if (draft.blockedDays.includes(d)) {
          draft.blockedDays = draft.blockedDays.filter((x) => x !== d);
        } else {
          draft.blockedDays = [...draft.blockedDays, d].sort((a, b) => a - b);
          draft.fixedSportDays = draft.fixedSportDays.filter((x) => x !== d);
        }
        syncVisuals();
      });
      blockedRow.appendChild(bBtn);

      const cBtn = el('button', 'day-chip', tr(`day_short_${d}`));
      cBtn.type = 'button';
      cBtn.dataset.day = String(d);
      cBtn.addEventListener('click', () => {
        if (draft.fixedSportDays.includes(d)) {
          draft.fixedSportDays = draft.fixedSportDays.filter((x) => x !== d);
        } else {
          draft.fixedSportDays = [...draft.fixedSportDays, d].sort((a, b) => a - b);
          draft.blockedDays = draft.blockedDays.filter((x) => x !== d);
        }
        syncVisuals();
      });
      clubRow.appendChild(cBtn);
    }

    clubNameInput.addEventListener('input', () => {
      draft.clubLabel = clubNameInput.value;
      summaryEl.textContent = buildProfileSummaryText(draft);
      if (typeof onChange === 'function') onChange();
    });

    blockedGroup.appendChild(blockedRow);
    clubGroup.appendChild(clubRow);
    clubGroup.appendChild(clubNameWrap);

    wrap.appendChild(blockedGroup);
    wrap.appendChild(clubGroup);
    wrap.appendChild(summaryEl);

    // Recovery Profile Cards
    const recGroup = el('div', 'editor-group');
    recGroup.appendChild(el('label', 'editor-label', tr('recovery_title')));
    const recList = el('div', 'recovery-cards-list');

    RECOVERY_PROFILES.forEach((rp) => {
      const card = el('button', 'recovery-card');
      card.type = 'button';
      card.dataset.recovery = rp.id;
      const isSelected = draft.recoveryProfile === rp.id;
      card.classList.toggle('selected', isSelected);
      card.setAttribute('aria-pressed', isSelected ? 'true' : 'false');

      const header = el('div', 'recovery-card-header');
      header.appendChild(el('span', 'recovery-card-title', tr(rp.titleKey)));
      header.appendChild(el('span', 'recovery-card-radio'));
      card.appendChild(header);
      card.appendChild(el('p', 'recovery-card-desc', tr(rp.descKey)));

      card.addEventListener('click', () => {
        draft.recoveryProfile = rp.id;
        recList.querySelectorAll('.recovery-card').forEach((other) => {
          const active = other.dataset.recovery === rp.id;
          other.classList.toggle('selected', active);
          other.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        if (typeof onChange === 'function') onChange();
      });

      recList.appendChild(card);
    });

    recGroup.appendChild(recList);
    wrap.appendChild(recGroup);

    syncVisuals();
    return wrap;
  }

  /* ==========================================================================
     Shared Component 2: Preset List
     ========================================================================== */
  function createPresetList(selectedId, onSelect, onRefreshNeeded) {
    const list = el('div', 'preset-grid');
    const catalog = window.ProgramSchema?.PRESET_CATALOG || [];

    ensurePresetsLoaded(onRefreshNeeded);

    if (uiState.presetLoading && uiState.presetCache.size === 0) {
      list.appendChild(el('p', 'muted-note', tr('preset_loading')));
      return list;
    }

    catalog.forEach((meta) => {
      const loaded = uiState.presetCache.get(meta.id);
      const err = uiState.presetErrors.get(meta.id);
      const card = el('button', 'preset-card');
      card.type = 'button';
      const isSelected = selectedId === meta.id;
      card.classList.toggle('selected', isSelected);
      card.setAttribute('aria-pressed', isSelected ? 'true' : 'false');

      const top = el('div', 'preset-card-top');
      const titleText = loaded ? loaded.name : meta.id;
      top.appendChild(el('span', 'preset-card-title', titleText));

      const badges = el('div', 'preset-badges');
      badges.appendChild(el('span', 'pill-badge', tr(meta.categoryKey)));
      if (meta.isExample) {
        badges.appendChild(el('span', 'pill-badge pill-badge-accent', tr('preset_badge_example')));
      }
      top.appendChild(badges);
      card.appendChild(top);

      if (loaded && loaded.description) {
        card.appendChild(el('p', 'preset-card-desc', loaded.description));
      } else if (err) {
        card.appendChild(el('p', 'preset-card-desc error-text', tr('preset_load_error', { msg: err })));
      }

      const sessionsCount = loaded
        ? window.ProgramSchema.getWeeklySessionCount(loaded)
        : meta.sessionsPerWeek;
      const durationText = loaded
        ? formatDurationLabel(loaded)
        : (meta.durationWeeks > 0 ? tr('preset_weeks_label', { count: meta.durationWeeks }) : tr('preset_ongoing'));

      const metaLine = el('div', 'preset-card-meta tabular-nums');
      metaLine.textContent = `${tr('preset_sessions_per_wk', { count: sessionsCount })} · ${durationText}`;
      card.appendChild(metaLine);

      card.addEventListener('click', () => {
        if (!loaded) return;
        onSelect(meta.id, loaded);
      });

      list.appendChild(card);
    });

    return list;
  }

  /* ==========================================================================
     Shared Component 3: 2-Step AI Prompt + JSON Validator & Importer
     ========================================================================== */
  function createImportPanel(options) {
    const { onActivate, onRerender } = options;
    const panel = el('div', 'import-panel');

    // AI Prompt Box
    const aiCard = el('div', 'ai-prompt-card');
    aiCard.appendChild(el('p', 'ai-prompt-helper', tr('ai_prompt_helper')));

    const aiActions = el('div', 'ai-prompt-actions');
    const btnCopyPrompt = el('button', 'btn-primary', tr('ai_prompt_copy_btn'));
    btnCopyPrompt.type = 'button';
    btnCopyPrompt.addEventListener('click', async () => {
      const promptText = window.ProgramSchema.getAiConversionPrompt(currentLang());
      const ok = await copyTextWithFallback(promptText);
      if (ok) {
        window.AppUtils.showToast(tr('ai_prompt_copied_toast'));
      } else {
        uiState.importPromptOpen = true;
        window.AppUtils.showToast(tr('ai_prompt_copy_fail_toast'));
        onRerender();
      }
    });

    const btnTogglePreview = el('button', 'btn-secondary', tr('ai_prompt_preview_toggle'));
    btnTogglePreview.type = 'button';
    btnTogglePreview.setAttribute('aria-expanded', uiState.importPromptOpen ? 'true' : 'false');
    btnTogglePreview.addEventListener('click', () => {
      uiState.importPromptOpen = !uiState.importPromptOpen;
      onRerender();
    });

    aiActions.appendChild(btnCopyPrompt);
    aiActions.appendChild(btnTogglePreview);
    aiCard.appendChild(aiActions);

    if (uiState.importPromptOpen) {
      const promptPre = el('pre', 'ai-prompt-preview', window.ProgramSchema.getAiConversionPrompt(currentLang()));
      aiCard.appendChild(promptPre);
    }
    panel.appendChild(aiCard);

    // JSON Paste & File Upload
    const jsonGroup = el('div', 'editor-group');
    const label = el('label', 'editor-label', tr('import_json_label'));
    const textarea = el('textarea', 'json-textarea');
    textarea.id = `import-json-${Math.random().toString(36).slice(2, 7)}`;
    label.setAttribute('for', textarea.id);
    textarea.rows = 7;
    textarea.spellcheck = false;
    textarea.placeholder = tr('import_json_placeholder');
    textarea.value = uiState.importJsonText;
    textarea.addEventListener('input', () => {
      uiState.importJsonText = textarea.value;
    });

    const importControls = el('div', 'import-controls-row');
    const btnValidate = el('button', 'btn-secondary', tr('import_validate_btn'));
    btnValidate.type = 'button';
    btnValidate.addEventListener('click', () => {
      uiState.importValidation = window.ProgramSchema.validateProgramV4(uiState.importJsonText);
      onRerender();
    });

    const fileLabel = el('label', 'btn-secondary file-btn-label');
    fileLabel.appendChild(el('span', '', tr('import_file_btn')));
    const fileInput = el('input');
    fileInput.type = 'file';
    fileInput.accept = '.json,application/json';
    fileInput.hidden = true;
    fileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (re) => {
        uiState.importJsonText = String(re.target?.result || '');
        uiState.importValidation = window.ProgramSchema.validateProgramV4(uiState.importJsonText);
        fileInput.value = '';
        onRerender();
      };
      reader.readAsText(file);
    });
    fileLabel.appendChild(fileInput);

    importControls.appendChild(btnValidate);
    importControls.appendChild(fileLabel);

    jsonGroup.appendChild(label);
    jsonGroup.appendChild(textarea);
    jsonGroup.appendChild(importControls);
    panel.appendChild(jsonGroup);

    // Validation Output
    if (uiState.importValidation) {
      if (!uiState.importValidation.valid) {
        const errBox = el('div', 'validation-error-box');
        errBox.appendChild(
          el('p', 'validation-error-title', tr('import_errors_title', { count: uiState.importValidation.errors.length }))
        );
        const ul = el('ul', 'validation-error-list');
        uiState.importValidation.errors.forEach((err) => {
          ul.appendChild(el('li', '', err.message));
        });
        errBox.appendChild(ul);
        panel.appendChild(errBox);
      } else {
        const prog = uiState.importValidation.program;
        const prevCard = el('div', 'import-preview-card');
        const head = el('div', 'preset-card-top');
        head.appendChild(el('span', 'preset-card-title', prog.name));
        head.appendChild(el('span', 'pill-badge pill-badge-ok', tr('import_valid_badge')));
        prevCard.appendChild(head);

        if (prog.description) {
          prevCard.appendChild(el('p', 'preset-card-desc', prog.description));
        }

        const metaParts = [
          tr('preset_sessions_per_wk', { count: window.ProgramSchema.getWeeklySessionCount(prog) }),
          formatDurationLabel(prog)
        ];
        if (prog.phases.length > 0) metaParts.push(tr('import_preview_phases', { count: prog.phases.length }));
        if (prog.microRoutines.length > 0) metaParts.push(tr('import_preview_micros', { count: prog.microRoutines.length }));
        prevCard.appendChild(el('p', 'preset-card-meta tabular-nums', metaParts.join(' · ')));

        const btnActivate = el('button', 'btn-primary w-full', tr('import_activate_btn'));
        btnActivate.type = 'button';
        btnActivate.addEventListener('click', () => onActivate(prog));
        prevCard.appendChild(btnActivate);

        panel.appendChild(prevCard);
      }
    }

    return panel;
  }

  /* ==========================================================================
     Segmented Toggle Helper
     ========================================================================== */
  function createSegmentedToggle(items, activeValue, onSelect) {
    const bar = el('div', 'segmented-toggle');
    bar.setAttribute('role', 'tablist');
    items.forEach((item) => {
      const btn = el('button', 'seg-btn', tr(item.labelKey));
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      const isActive = item.value === activeValue;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      btn.addEventListener('click', () => {
        if (item.value !== activeValue) onSelect(item.value);
      });
      bar.appendChild(btn);
    });
    return bar;
  }

  /* ==========================================================================
     3-Step Onboarding Wizard
     ========================================================================== */
  function openOnboarding(options) {
    const opts = options && typeof options === 'object' ? options : {};
    const data = window.StorageService.getStateSync();
    uiState.onboardingOpen = true;
    uiState.onboardingCanClose = Boolean(opts.canClose ?? data.profile.onboardingCompleted);
    uiState.onboardingStep = 1;
    uiState.onboardingDraft = createProfileDraftFromState();
    uiState.onboardingMode = 'preset';
    uiState.selectedPresetId = null;
    uiState.importValidation = null;
    uiState.importPromptOpen = false;

    const overlay = document.getElementById('onboarding-overlay');
    if (overlay) {
      overlay.classList.add('open');
      document.body.style.overflow = 'hidden';
    }
    renderOnboarding();
    ensurePresetsLoaded(() => {
      if (uiState.onboardingOpen && uiState.onboardingStep === 3 && uiState.onboardingMode === 'preset') {
        renderOnboarding();
      }
    });
  }

  function closeOnboarding() {
    uiState.onboardingOpen = false;
    const overlay = document.getElementById('onboarding-overlay');
    if (overlay) overlay.classList.remove('open');
    if (!uiState.activeSheetMode) {
      document.body.style.overflow = '';
    }
  }

  async function finalizeOnboardingWithProgram(program, source, presetId) {
    const payload = buildProfilePayload(uiState.onboardingDraft, true);
    await window.AuthService.setLocalProfile(payload);
    await window.StorageService.saveProgram(program, { source, presetId, makeActive: true });
    if (typeof uiState.hooks.onStateChange === 'function') {
      uiState.hooks.onStateChange();
    }
    closeOnboarding();
    if (typeof uiState.hooks.switchTab === 'function') {
      uiState.hooks.switchTab('program');
    }
    window.AppUtils.showToast(tr('onboard_done_toast'));
  }

  function renderOnboarding() {
    const root = document.getElementById('onboarding-body');
    const stepText = document.getElementById('onboarding-step-text');
    const progressFill = document.getElementById('onboarding-progress-fill');
    const btnClose = document.getElementById('btn-close-onboarding');
    const footer = document.getElementById('onboarding-footer');
    if (!root || !footer) return;

    const step = uiState.onboardingStep;
    if (stepText) stepText.textContent = tr('onboard_step_label', { step, total: 3 });
    if (progressFill) progressFill.style.width = `${Math.round((step / 3) * 100)}%`;
    if (btnClose) btnClose.hidden = !uiState.onboardingCanClose;

    root.innerHTML = '';
    footer.innerHTML = '';

    if (step === 1) {
      root.appendChild(el('h2', 'onboard-title', tr('onboard_step1_title')));
      root.appendChild(el('p', 'onboard-sub', tr('onboard_step1_sub')));

      // Language Switcher
      const langGroup = el('div', 'editor-group');
      langGroup.appendChild(el('label', 'editor-label', tr('language_label')));
      const langToggle = createSegmentedToggle(
        [
          { value: 'nl', labelKey: '__nl__' },
          { value: 'en', labelKey: '__en__' }
        ],
        currentLang(),
        async (lang) => {
          if (typeof uiState.hooks.setLanguage === 'function') {
            await uiState.hooks.setLanguage(lang);
          }
          renderOnboarding();
        }
      );
      const langBtns = langToggle.querySelectorAll('.seg-btn');
      if (langBtns[0]) langBtns[0].textContent = 'Nederlands';
      if (langBtns[1]) langBtns[1].textContent = 'English';
      langGroup.appendChild(langToggle);
      root.appendChild(langGroup);

      // Name Input
      const nameGroup = el('div', 'editor-group');
      const nameLabel = el('label', 'editor-label', tr('onboard_name_label'));
      const nameInput = el('input', 'text-input');
      nameInput.type = 'text';
      nameInput.id = 'onboard-name-input';
      nameInput.maxLength = 40;
      nameInput.placeholder = tr('onboard_name_placeholder');
      nameInput.value = uiState.onboardingDraft.name || '';
      nameLabel.setAttribute('for', nameInput.id);
      nameInput.addEventListener('input', () => {
        uiState.onboardingDraft.name = nameInput.value;
      });
      nameGroup.appendChild(nameLabel);
      nameGroup.appendChild(nameInput);
      root.appendChild(nameGroup);

      const btnNext = el('button', 'btn-primary w-full', tr('next'));
      btnNext.type = 'button';
      btnNext.addEventListener('click', async () => {
        await window.AuthService.setLocalProfile({ name: (uiState.onboardingDraft.name || '').trim() });
        uiState.onboardingStep = 2;
        renderOnboarding();
      });
      footer.appendChild(btnNext);
      return;
    }

    if (step === 2) {
      root.appendChild(el('h2', 'onboard-title', tr('onboard_step2_title')));
      root.appendChild(el('p', 'onboard-sub', tr('onboard_step2_sub')));
      root.appendChild(createProfileEditor(uiState.onboardingDraft));

      const btnBack = el('button', 'btn-secondary', tr('back'));
      btnBack.type = 'button';
      btnBack.addEventListener('click', () => {
        uiState.onboardingStep = 1;
        renderOnboarding();
      });

      const btnNext = el('button', 'btn-primary', tr('next'));
      btnNext.type = 'button';
      btnNext.addEventListener('click', () => {
        uiState.onboardingStep = 3;
        renderOnboarding();
      });

      footer.appendChild(btnBack);
      footer.appendChild(btnNext);
      return;
    }

    // Step 3
    root.appendChild(el('h2', 'onboard-title', tr('onboard_step3_title')));
    root.appendChild(el('p', 'onboard-sub', tr('onboard_step3_sub')));

    root.appendChild(
      createSegmentedToggle(
        [
          { value: 'preset', labelKey: 'onboard_toggle_preset' },
          { value: 'import', labelKey: 'onboard_toggle_import' }
        ],
        uiState.onboardingMode,
        (mode) => {
          uiState.onboardingMode = mode;
          renderOnboarding();
        }
      )
    );

    if (uiState.onboardingMode === 'preset') {
      root.appendChild(
        createPresetList(
          uiState.selectedPresetId,
          (presetId) => {
            uiState.selectedPresetId = presetId;
            renderOnboarding();
          },
          () => {
            if (uiState.onboardingOpen && uiState.onboardingStep === 3) renderOnboarding();
          }
        )
      );

      if (!uiState.selectedPresetId) {
        root.appendChild(el('p', 'muted-note center-note', tr('onboard_select_preset_hint')));
      }
    } else {
      root.appendChild(
        createImportPanel({
          onRerender: renderOnboarding,
          onActivate: async (program) => {
            await finalizeOnboardingWithProgram(program, 'imported', null);
          }
        })
      );
    }

    const btnBack = el('button', 'btn-secondary', tr('back'));
    btnBack.type = 'button';
    btnBack.addEventListener('click', () => {
      uiState.onboardingStep = 2;
      renderOnboarding();
    });
    footer.appendChild(btnBack);

    if (uiState.onboardingMode === 'preset') {
      const btnFinish = el('button', 'btn-primary', tr('onboard_start_with_preset'));
      btnFinish.type = 'button';
      btnFinish.disabled = !uiState.selectedPresetId || !uiState.presetCache.has(uiState.selectedPresetId);
      btnFinish.addEventListener('click', async () => {
        const prog = uiState.presetCache.get(uiState.selectedPresetId);
        if (!prog) return;
        await finalizeOnboardingWithProgram(prog, 'preset', uiState.selectedPresetId);
      });
      footer.appendChild(btnFinish);
    }
  }

  /* ==========================================================================
     Bottom Sheets: Program Switcher/Adder & Profile Editor
     ========================================================================== */
  function openSheetShell(titleText) {
    const sheet = document.getElementById('sheet-program');
    const titleEl = document.getElementById('sheet-program-title');
    if (!sheet) return null;
    if (titleEl) titleEl.textContent = titleText;
    sheet.classList.add('open');
    document.body.style.overflow = 'hidden';
    return document.getElementById('sheet-program-body');
  }

  function closeProgramSheet() {
    uiState.activeSheetMode = null;
    const sheet = document.getElementById('sheet-program');
    if (sheet) sheet.classList.remove('open');
    if (!uiState.onboardingOpen) {
      document.body.style.overflow = '';
    }
  }

  function openProgramPickerSheet(initialMode) {
    uiState.activeSheetMode = 'picker';
    if (initialMode === 'import' || initialMode === 'preset') {
      uiState.pickerAddMode = initialMode;
    }
    uiState.selectedPresetId = null;
    uiState.importValidation = null;
    uiState.importPromptOpen = false;
    renderProgramPickerSheet();
    ensurePresetsLoaded(() => {
      if (uiState.activeSheetMode === 'picker') renderProgramPickerSheet();
    });
  }

  function renderProgramPickerSheet() {
    const body = openSheetShell(tr('program_sheet_switch_title'));
    if (!body) return;
    body.innerHTML = '';

    const data = window.StorageService.getStateSync();

    if (data.programs.length > 0) {
      const savedSec = el('div', 'sheet-section');
      savedSec.appendChild(el('h3', 'section-label', tr('program_sheet_saved_title')));
      const savedList = el('div', 'saved-program-list');

      data.programs.forEach((entry) => {
        const isActive = entry.id === data.activeProgramId;
        const row = el('div', `saved-program-row${isActive ? ' active' : ''}`);

        const info = el('button', 'saved-program-select');
        info.type = 'button';
        const titleRow = el('div', 'saved-program-title-row');
        titleRow.appendChild(el('span', 'saved-program-name', entry.program.name));
        if (isActive) {
          titleRow.appendChild(el('span', 'pill-badge pill-badge-accent', tr('program_active_badge')));
        }
        info.appendChild(titleRow);

        const srcLabel = entry.source === 'preset' ? tr('program_source_preset') : tr('program_source_imported');
        const subMeta = [
          srcLabel,
          tr('preset_sessions_per_wk', { count: window.ProgramSchema.getWeeklySessionCount(entry.program) }),
          formatDurationLabel(entry.program)
        ].join(' · ');
        info.appendChild(el('span', 'saved-program-meta tabular-nums', subMeta));

        info.addEventListener('click', async () => {
          if (isActive) {
            closeProgramSheet();
            return;
          }
          await window.StorageService.setActiveProgram(entry.id);
          if (typeof uiState.hooks.onStateChange === 'function') uiState.hooks.onStateChange();
          closeProgramSheet();
          if (typeof uiState.hooks.renderProgramTab === 'function') uiState.hooks.renderProgramTab();
          window.AppUtils.showToast(tr('program_switched_toast', { name: entry.program.name }));
        });

        const btnDel = el('button', 'btn-ghost saved-program-del', '✕');
        btnDel.type = 'button';
        btnDel.setAttribute('aria-label', tr('delete'));
        btnDel.addEventListener('click', () => {
          window.AppUtils.showConfirmModal(
            tr('program_delete_title'),
            tr('program_delete_msg', { name: entry.program.name }),
            async () => {
              await window.StorageService.deleteProgram(entry.id);
              if (typeof uiState.hooks.onStateChange === 'function') uiState.hooks.onStateChange();
              if (typeof uiState.hooks.renderProgramTab === 'function') uiState.hooks.renderProgramTab();
              renderProgramPickerSheet();
              window.AppUtils.showToast(tr('program_deleted_toast'));
            }
          );
        });

        row.appendChild(info);
        row.appendChild(btnDel);
        savedList.appendChild(row);
      });

      savedSec.appendChild(savedList);
      body.appendChild(savedSec);
    }

    const addSec = el('div', 'sheet-section');
    addSec.appendChild(el('h3', 'section-label', tr('program_sheet_add_title')));

    addSec.appendChild(
      createSegmentedToggle(
        [
          { value: 'preset', labelKey: 'onboard_toggle_preset' },
          { value: 'import', labelKey: 'onboard_toggle_import' }
        ],
        uiState.pickerAddMode,
        (mode) => {
          uiState.pickerAddMode = mode;
          renderProgramPickerSheet();
        }
      )
    );

    if (uiState.pickerAddMode === 'preset') {
      addSec.appendChild(
        createPresetList(
          uiState.selectedPresetId,
          (presetId) => {
            uiState.selectedPresetId = presetId;
            renderProgramPickerSheet();
          },
          () => {
            if (uiState.activeSheetMode === 'picker') renderProgramPickerSheet();
          }
        )
      );

      const btnUse = el('button', 'btn-primary w-full', tr('onboard_start_with_preset'));
      btnUse.type = 'button';
      btnUse.disabled = !uiState.selectedPresetId || !uiState.presetCache.has(uiState.selectedPresetId);
      btnUse.addEventListener('click', async () => {
        const prog = uiState.presetCache.get(uiState.selectedPresetId);
        if (!prog) return;
        await window.StorageService.saveProgram(prog, {
          source: 'preset',
          presetId: uiState.selectedPresetId,
          makeActive: true
        });
        if (typeof uiState.hooks.onStateChange === 'function') uiState.hooks.onStateChange();
        closeProgramSheet();
        if (typeof uiState.hooks.renderProgramTab === 'function') uiState.hooks.renderProgramTab();
        window.AppUtils.showToast(tr('program_switched_toast', { name: prog.name }));
      });
      addSec.appendChild(btnUse);
    } else {
      addSec.appendChild(
        createImportPanel({
          onRerender: renderProgramPickerSheet,
          onActivate: async (program) => {
            await window.StorageService.saveProgram(program, {
              source: 'imported',
              presetId: null,
              makeActive: true
            });
            if (typeof uiState.hooks.onStateChange === 'function') uiState.hooks.onStateChange();
            closeProgramSheet();
            if (typeof uiState.hooks.renderProgramTab === 'function') uiState.hooks.renderProgramTab();
            window.AppUtils.showToast(tr('import_success_toast'));
          }
        })
      );
    }

    body.appendChild(addSec);
  }

  function openProfileEditorSheet() {
    uiState.activeSheetMode = 'profile';
    const draft = createProfileDraftFromState();
    const body = openSheetShell(tr('program_sheet_profile_title'));
    if (!body) return;
    body.innerHTML = '';

    body.appendChild(createProfileEditor(draft));

    const actions = el('div', 'confirm-actions sheet-profile-actions');
    const btnCancel = el('button', 'btn-secondary', tr('cancel'));
    btnCancel.type = 'button';
    btnCancel.addEventListener('click', closeProgramSheet);

    const btnSave = el('button', 'btn-primary', tr('save'));
    btnSave.type = 'button';
    btnSave.addEventListener('click', async () => {
      await window.AuthService.setLocalProfile(buildProfilePayload(draft));
      if (typeof uiState.hooks.onStateChange === 'function') uiState.hooks.onStateChange();
      closeProgramSheet();
      if (typeof uiState.hooks.renderProgramTab === 'function') uiState.hooks.renderProgramTab();
      window.AppUtils.showToast(tr('profile_saved_toast'));
    });

    actions.appendChild(btnCancel);
    actions.appendChild(btnSave);
    body.appendChild(actions);
  }

  /* ==========================================================================
     Program Tab Renderer
     ========================================================================== */
  function sessionTypeLabel(type) {
    if (type === 'cardio') return tr('program_type_cardio');
    if (type === 'intervals') return tr('program_type_intervals');
    return tr('program_type_strength');
  }

  function renderProgramView(containerEl) {
    if (!containerEl) return;
    containerEl.innerHTML = '';

    const data = window.StorageService.getStateSync();
    const activeEntry = data.activeProgramId
      ? data.programs.find((p) => p.id === data.activeProgramId) || null
      : null;

    if (!activeEntry) {
      const card = el('div', 'card empty-state-card');
      card.appendChild(el('h1', 'empty-state-title', tr('empty_program_title')));
      card.appendChild(el('p', 'empty-state-sub', tr('empty_program_sub')));

      const actions = el('div', 'empty-state-actions');
      const btnPreset = el('button', 'btn-primary', tr('program_btn_choose_preset'));
      btnPreset.type = 'button';
      btnPreset.addEventListener('click', () => openProgramPickerSheet('preset'));

      const btnImport = el('button', 'btn-secondary', tr('program_btn_import'));
      btnImport.type = 'button';
      btnImport.addEventListener('click', () => openProgramPickerSheet('import'));

      const btnOnboard = el('button', 'btn-ghost', tr('program_btn_start_onboard'));
      btnOnboard.type = 'button';
      btnOnboard.addEventListener('click', () => openOnboarding({ canClose: true }));

      actions.appendChild(btnPreset);
      actions.appendChild(btnImport);
      actions.appendChild(btnOnboard);
      card.appendChild(actions);
      containerEl.appendChild(card);
      return;
    }

    const prog = activeEntry.program;
    const currentWeek = prog.durationWeeks > 0 ? (activeEntry.currentWeek || 1) : null;
    const activePhase = currentWeek ? window.ProgramSchema.getActivePhaseForWeek(prog, currentWeek) : null;
    const stack = el('div', 'program-stack');

    // 1. Active Program Hero Card
    const heroCard = el('div', 'card program-hero-card');
    heroCard.appendChild(el('h1', 'program-hero-title', prog.name));
    if (prog.description) {
      heroCard.appendChild(el('p', 'program-hero-desc', prog.description));
    }

    const metaParts = [
      tr('preset_sessions_per_wk', { count: window.ProgramSchema.getWeeklySessionCount(prog) }),
      prog.durationWeeks > 0
        ? tr('program_week_of', { current: currentWeek, total: prog.durationWeeks })
        : tr('preset_ongoing')
    ];
    heroCard.appendChild(el('p', 'program-hero-meta tabular-nums', metaParts.join(' · ')));

    if (prog.durationWeeks > 0) {
      const weekRow = el('div', 'week-stepper-row');
      const btnPrev = el('button', 'week-step-btn', '−');
      btnPrev.type = 'button';
      btnPrev.disabled = currentWeek <= 1;
      btnPrev.setAttribute('aria-label', tr('program_week_prev'));
      btnPrev.addEventListener('click', async () => {
        await window.StorageService.setActiveProgramWeek(activeEntry.id, currentWeek - 1);
        if (typeof uiState.hooks.onStateChange === 'function') uiState.hooks.onStateChange();
        renderProgramView(containerEl);
      });

      const weekLabel = el('span', 'week-stepper-label tabular-nums', tr('program_week_of', { current: currentWeek, total: prog.durationWeeks }));

      const btnNext = el('button', 'week-step-btn', '+');
      btnNext.type = 'button';
      btnNext.disabled = currentWeek >= prog.durationWeeks;
      btnNext.setAttribute('aria-label', tr('program_week_next'));
      btnNext.addEventListener('click', async () => {
        await window.StorageService.setActiveProgramWeek(activeEntry.id, currentWeek + 1);
        if (typeof uiState.hooks.onStateChange === 'function') uiState.hooks.onStateChange();
        renderProgramView(containerEl);
      });

      weekRow.appendChild(btnPrev);
      weekRow.appendChild(weekLabel);
      weekRow.appendChild(btnNext);
      heroCard.appendChild(weekRow);
    }

    if (activePhase) {
      const phaseBox = el('div', 'phase-banner');
      const phaseTop = el('div', 'phase-banner-top');
      phaseTop.appendChild(el('span', 'phase-banner-name', tr('program_active_phase', { name: activePhase.name })));

      const phaseTags = [];
      if (activePhase.strengthOverrides?.setsDelta) {
        const d = activePhase.strengthOverrides.setsDelta;
        phaseTags.push(tr('program_phase_sets_delta', { delta: d > 0 ? `+${d}` : String(d) }));
      }
      if (activePhase.strengthOverrides?.targetRir) {
        phaseTags.push(tr('program_phase_rir', { rir: activePhase.strengthOverrides.targetRir }));
      }
      if (phaseTags.length > 0) {
        phaseTop.appendChild(el('span', 'phase-banner-tags tabular-nums', phaseTags.join(' · ')));
      }
      phaseBox.appendChild(phaseTop);

      if (activePhase.note) {
        phaseBox.appendChild(el('p', 'phase-banner-note', activePhase.note));
      }
      heroCard.appendChild(phaseBox);
    }

    const heroActions = el('div', 'program-hero-actions');
    const btnSwitch = el('button', 'btn-secondary', tr('program_btn_switch'));
    btnSwitch.type = 'button';
    btnSwitch.addEventListener('click', () => openProgramPickerSheet('preset'));

    const btnExport = el('button', 'btn-secondary', tr('program_btn_export'));
    btnExport.type = 'button';
    btnExport.addEventListener('click', () => {
      try {
        window.ProgramSchema.downloadProgramV4(activeEntry);
        window.AppUtils.showToast(tr('program_exported_toast'));
      } catch (err) {
        window.AppUtils.showToast(err.message || String(err));
      }
    });

    heroActions.appendChild(btnSwitch);
    heroActions.appendChild(btnExport);
    heroCard.appendChild(heroActions);
    stack.appendChild(heroCard);

    // 2. Collapsible Rules Section
    const hasNotes = Array.isArray(prog.rules?.notes) && prog.rules.notes.length > 0;
    const hasRestRule = Number.isInteger(prog.rules?.minFullRestDaysPerWeek) && prog.rules.minFullRestDaysPerWeek > 0;
    if (hasNotes || hasRestRule) {
      const rulesCard = el('div', 'card accordion-card');
      const rulesBtn = el('button', 'accordion-header');
      rulesBtn.type = 'button';
      rulesBtn.setAttribute('aria-expanded', uiState.rulesOpen ? 'true' : 'false');
      rulesBtn.appendChild(el('span', 'accordion-title', tr('program_rules_title')));
      rulesBtn.appendChild(el('span', 'accordion-chevron', uiState.rulesOpen ? '▾' : '▸'));
      rulesBtn.addEventListener('click', () => {
        uiState.rulesOpen = !uiState.rulesOpen;
        renderProgramView(containerEl);
      });
      rulesCard.appendChild(rulesBtn);

      if (uiState.rulesOpen) {
        const ul = el('ul', 'rules-list');
        if (hasRestRule) {
          ul.appendChild(el('li', '', tr('program_rules_rest_days', { count: prog.rules.minFullRestDaysPerWeek })));
        }
        if (prog.rules?.avoidConsecutiveSameSession) {
          ul.appendChild(el('li', '', tr('program_rules_no_repeat')));
        }
        if (hasNotes) {
          prog.rules.notes.forEach((n) => ul.appendChild(el('li', '', n)));
        }
        rulesCard.appendChild(ul);
      }
      stack.appendChild(rulesCard);
    }

    // 3. Main Sessions
    const sessSec = el('div', 'program-section');
    sessSec.appendChild(el('h2', 'section-label', tr('program_sessions_title')));

    prog.sessions.forEach((sess) => {
      const effective = window.ProgramSchema.getEffectiveSessionForWeek(prog, sess, currentWeek);
      const isOpen = uiState.expandedSessions.has(sess.id);
      const card = el('div', `card accordion-card${isOpen ? ' open' : ''}`);

      const headerBtn = el('button', 'session-accordion-btn');
      headerBtn.type = 'button';
      headerBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');

      const left = el('div', 'session-acc-left');
      const topLine = el('div', 'session-acc-top');
      topLine.appendChild(el('span', `pill-badge type-badge-${effective.type}`, sessionTypeLabel(effective.type)));
      const metaRight = [];
      if (effective.durationText) metaRight.push(effective.durationText);
      metaRight.push(tr('program_per_week_short', { count: effective.weeklyTarget || 1 }));
      topLine.appendChild(el('span', 'session-acc-meta tabular-nums', metaRight.join(' · ')));
      left.appendChild(topLine);
      left.appendChild(el('span', 'session-acc-title', effective.title));
      if (effective.subtitle) {
        left.appendChild(el('span', 'session-acc-sub', effective.subtitle));
      }

      headerBtn.appendChild(left);
      headerBtn.appendChild(el('span', 'accordion-chevron', isOpen ? '▾' : '▸'));
      headerBtn.addEventListener('click', () => {
        if (uiState.expandedSessions.has(sess.id)) {
          uiState.expandedSessions.delete(sess.id);
        } else {
          uiState.expandedSessions.add(sess.id);
        }
        renderProgramView(containerEl);
      });
      card.appendChild(headerBtn);

      if (isOpen) {
        const body = el('div', 'session-acc-body');
        if (effective.type === 'strength') {
          if (effective.warmup && effective.warmup.length > 0) {
            const wg = el('div', 'session-detail-group');
            wg.appendChild(el('h3', 'session-detail-label', tr('program_warmup_label')));
            const ul = el('ul', 'detail-item-list');
            effective.warmup.forEach((w) => {
              const li = el('li', 'detail-item-row');
              li.appendChild(el('span', 'detail-item-name', w.name));
              const m = formatPrepItem(w);
              if (m) li.appendChild(el('span', 'detail-item-meta tabular-nums', m));
              ul.appendChild(li);
            });
            wg.appendChild(ul);
            body.appendChild(wg);
          }

          if (effective.main && effective.main.length > 0) {
            const mg = el('div', 'session-detail-group');
            const labelText = effective.effectiveTargetRir
              ? `${tr('program_main_label')} · RIR ${effective.effectiveTargetRir}`
              : tr('program_main_label');
            mg.appendChild(el('h3', 'session-detail-label', labelText));

            const ul = el('ul', 'exercise-list');
            effective.main.forEach((ex, idx) => {
              const li = el('li', 'exercise-item');
              const rowTop = el('div', 'exercise-item-top');
              rowTop.appendChild(el('span', 'exercise-item-name', `${idx + 1}. ${ex.exercise}`));
              rowTop.appendChild(el('span', 'exercise-item-target tabular-nums', formatExerciseTarget(ex)));
              li.appendChild(rowTop);
              if (ex.tip) {
                li.appendChild(el('p', 'exercise-item-tip', ex.tip));
              }
              if (Array.isArray(ex.alternatives) && ex.alternatives.length > 0) {
                li.appendChild(el('p', 'exercise-item-alt', tr('program_alternatives', { list: ex.alternatives.join(', ') })));
              }
              ul.appendChild(li);
            });
            mg.appendChild(ul);
            body.appendChild(mg);
          }

          if (effective.cooldown && effective.cooldown.length > 0) {
            const cg = el('div', 'session-detail-group');
            cg.appendChild(el('h3', 'session-detail-label', tr('program_cooldown_label')));
            const ul = el('ul', 'detail-item-list');
            effective.cooldown.forEach((c) => {
              const li = el('li', 'detail-item-row');
              li.appendChild(el('span', 'detail-item-name', c.name));
              const m = formatPrepItem(c);
              if (m) li.appendChild(el('span', 'detail-item-meta tabular-nums', m));
              ul.appendChild(li);
            });
            cg.appendChild(ul);
            body.appendChild(cg);
          }
        } else {
          if (effective.protocol) {
            const pg = el('div', 'session-detail-group');
            pg.appendChild(el('h3', 'session-detail-label', tr('program_protocol_label')));
            pg.appendChild(el('p', 'session-detail-text', effective.protocol));
            body.appendChild(pg);
          }
          if (effective.note) {
            const ng = el('div', 'session-detail-group');
            ng.appendChild(el('h3', 'session-detail-label', tr('program_note_label')));
            ng.appendChild(el('p', 'session-detail-text muted-note', effective.note));
            body.appendChild(ng);
          }
        }
        card.appendChild(body);
      }

      sessSec.appendChild(card);
    });
    stack.appendChild(sessSec);

    // 4. Micro-routines
    if (Array.isArray(prog.microRoutines) && prog.microRoutines.length > 0) {
      const microSec = el('div', 'program-section');
      microSec.appendChild(el('h2', 'section-label', tr('program_micros_title')));

      prog.microRoutines.forEach((mr) => {
        const isOpen = uiState.expandedMicros.has(mr.id);
        const card = el('div', `card accordion-card${isOpen ? ' open' : ''}`);
        const btn = el('button', 'session-accordion-btn');
        btn.type = 'button';
        btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');

        const left = el('div', 'session-acc-left');
        const metaParts = [];
        if (mr.durationText) metaParts.push(mr.durationText);
        metaParts.push(tr('program_per_week_short', { count: mr.weeklyTarget || 1 }));
        left.appendChild(el('span', 'session-acc-title', mr.title));
        left.appendChild(el('span', 'session-acc-meta tabular-nums', metaParts.join(' · ')));

        btn.appendChild(left);
        btn.appendChild(el('span', 'accordion-chevron', isOpen ? '▾' : '▸'));
        btn.addEventListener('click', () => {
          if (uiState.expandedMicros.has(mr.id)) {
            uiState.expandedMicros.delete(mr.id);
          } else {
            uiState.expandedMicros.add(mr.id);
          }
          renderProgramView(containerEl);
        });
        card.appendChild(btn);

        if (isOpen) {
          const body = el('div', 'session-acc-body');
          const ul = el('ul', 'detail-item-list');
          mr.items.forEach((it) => {
            const li = el('li', 'detail-item-row');
            li.appendChild(el('span', 'detail-item-name', it.name));
            const m = formatPrepItem(it);
            if (m) li.appendChild(el('span', 'detail-item-meta tabular-nums', m));
            ul.appendChild(li);
          });
          body.appendChild(ul);
          card.appendChild(body);
        }

        microSec.appendChild(card);
      });
      stack.appendChild(microSec);
    }

    // 5. Training Week & Recovery Profile Summary Card
    const profileDraft = createProfileDraftFromState();
    const recMeta = RECOVERY_PROFILES.find((r) => r.id === profileDraft.recoveryProfile) || RECOVERY_PROFILES[0];
    const profCard = el('div', 'card profile-summary-card');
    const profHead = el('div', 'profile-summary-head');
    profHead.appendChild(el('h2', 'profile-summary-title', tr('profile_card_title')));
    const btnEdit = el('button', 'btn-secondary btn-compact', tr('edit'));
    btnEdit.type = 'button';
    btnEdit.addEventListener('click', openProfileEditorSheet);
    profHead.appendChild(btnEdit);
    profCard.appendChild(profHead);

    profCard.appendChild(el('p', 'profile-summary-line tabular-nums', buildProfileSummaryText(profileDraft)));
    profCard.appendChild(el('p', 'profile-summary-rec', `${tr('recovery_title')}: ${tr(recMeta.titleKey)}`));

    stack.appendChild(profCard);
    containerEl.appendChild(stack);
  }

  function rerenderIfOpen() {
    if (uiState.onboardingOpen) renderOnboarding();
    if (uiState.activeSheetMode === 'picker') renderProgramPickerSheet();
    if (uiState.activeSheetMode === 'profile') openProfileEditorSheet();
  }

  function init(hooks) {
    uiState.hooks = hooks || {};
    const btnCloseOnboard = document.getElementById('btn-close-onboarding');
    if (btnCloseOnboard) {
      btnCloseOnboard.addEventListener('click', () => {
        if (uiState.onboardingCanClose) closeOnboarding();
      });
    }

    const btnCloseSheet = document.getElementById('btn-close-program-sheet');
    const sheetOverlay = document.getElementById('sheet-program');
    if (btnCloseSheet) btnCloseSheet.addEventListener('click', closeProgramSheet);
    if (sheetOverlay) {
      sheetOverlay.addEventListener('click', (e) => {
        if (e.target === sheetOverlay) closeProgramSheet();
      });
    }
  }

  const ProgramUI = {
    init,
    openOnboarding,
    closeOnboarding,
    renderProgramView,
    openProgramPickerSheet,
    openProfileEditorSheet,
    closeProgramSheet,
    rerenderIfOpen
  };

  if (rootScope) {
    rootScope.ProgramUI = ProgramUI;
  }
})(typeof window !== 'undefined' ? window : globalThis);
