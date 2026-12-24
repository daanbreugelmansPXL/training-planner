/**
 * Training Planner PWA - Clean v4 Storage & Auth-Ready Skeleton
 * Local-first persistence with async adapter methods for future cloud sync.
 */
(function (rootScope) {
  'use strict';

  const STORAGE_KEY = 'training_planner_v4_data';
  const DRAFT_STORAGE_KEY = 'training_planner_v4_draft';
  const CURRENT_SCHEMA_VERSION = 1;

  const VALID_RECOVERY_PROFILES = ['balanced', 'high-volume-split', 'recovery-first'];
  const VALID_PROGRAM_SOURCES = ['preset', 'imported'];
  const VALID_DAY_OVERRIDE_MODES = ['free', 'blocked', 'club'];
  const VALID_LOG_KINDS = ['session', 'club', 'micro'];
  const VALID_LOG_SESSION_TYPES = ['strength', 'cardio', 'intervals', 'club', 'micro'];
  const ISO_WEEK_RE = /^\d{4}-W\d{2}$/;
  const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

  function createInitialState() {
    return {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      profile: {
        name: '',
        blockedDays: [],
        fixedSportDays: [],
        recoveryProfile: 'balanced',
        onboardingCompleted: false,
        createdAt: null
      },
      settings: {
        theme: 'auto',
        lang: 'nl',
        units: 'kg',
        lastBackup: null
      },
      activeProgramId: null,
      programs: [],
      weekOverrides: {},
      logs: [],
      benchmarks: []
    };
  }

  function cloneValue(val) {
    return JSON.parse(JSON.stringify(val));
  }

  function isValidIsoDay(day) {
    return Number.isInteger(day) && day >= 0 && day <= 6;
  }

  function normalizeFixedSportDays(rawList) {
    if (!Array.isArray(rawList)) return [];
    const byDay = new Map();
    rawList.forEach((entry) => {
      if (entry && typeof entry === 'object' && isValidIsoDay(entry.day)) {
        const label = typeof entry.label === 'string' ? entry.label.trim() : '';
        byDay.set(entry.day, { day: entry.day, label });
      }
    });
    return Array.from(byDay.values()).sort((a, b) => a.day - b.day);
  }

  function normalizeBlockedDays(rawList, fixedSportDays) {
    if (!Array.isArray(rawList)) return [];
    const fixedSet = new Set(fixedSportDays.map((item) => item.day));
    const unique = new Set();
    rawList.forEach((day) => {
      if (isValidIsoDay(day) && !fixedSet.has(day)) {
        unique.add(day);
      }
    });
    return Array.from(unique).sort((a, b) => a - b);
  }

  function normalizeDurationWeeks(programObj) {
    if (!programObj || typeof programObj !== 'object') return 0;
    const dw = programObj.durationWeeks;
    return Number.isInteger(dw) && dw > 0 ? dw : 0;
  }

  function clampCurrentWeek(week, durationWeeks) {
    if (durationWeeks <= 0) return null;
    if (!Number.isFinite(week)) return 1;
    const rounded = Math.round(week);
    if (rounded < 1) return 1;
    if (rounded > durationWeeks) return durationWeeks;
    return rounded;
  }

  function normalizePrograms(rawPrograms) {
    if (!Array.isArray(rawPrograms)) return [];
    const seenIds = new Set();
    const out = [];
    rawPrograms.forEach((entry) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
      if (typeof entry.id !== 'string' || !entry.id.trim()) return;
      if (!entry.program || typeof entry.program !== 'object' || Array.isArray(entry.program)) return;
      const id = entry.id.trim();
      if (seenIds.has(id)) return;
      seenIds.add(id);

      const source = VALID_PROGRAM_SOURCES.includes(entry.source) ? entry.source : 'imported';
      const presetId = typeof entry.presetId === 'string' && entry.presetId.trim() ? entry.presetId.trim() : null;
      const program = cloneValue(entry.program);
      const durationWeeks = normalizeDurationWeeks(program);
      const currentWeek = clampCurrentWeek(entry.currentWeek, durationWeeks);
      const addedAt = typeof entry.addedAt === 'string' && entry.addedAt ? entry.addedAt : new Date().toISOString();

      out.push({
        id,
        source,
        presetId,
        addedAt,
        currentWeek,
        program
      });
    });
    return out;
  }

  function normalizeWeekOverrides(rawOverrides) {
    if (!rawOverrides || typeof rawOverrides !== 'object' || Array.isArray(rawOverrides)) {
      return {};
    }
    const out = {};
    Object.keys(rawOverrides).forEach((isoWeek) => {
      if (!ISO_WEEK_RE.test(isoWeek)) return;
      const entry = rawOverrides[isoWeek];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;

      const noClub = Boolean(entry.noClub);
      const restWeek = Boolean(entry.restWeek);
      const days = {};
      if (entry.days && typeof entry.days === 'object' && !Array.isArray(entry.days)) {
        Object.keys(entry.days).forEach((dateKey) => {
          if (!DATE_KEY_RE.test(dateKey)) return;
          const mode = entry.days[dateKey];
          if (VALID_DAY_OVERRIDE_MODES.includes(mode)) {
            days[dateKey] = mode;
          }
        });
      }

      if (noClub || restWeek || Object.keys(days).length > 0) {
        out[isoWeek] = { noClub, restWeek, days };
      }
    });
    return out;
  }

  function generateLogId() {
    const rand = Math.random().toString(36).slice(2, 8);
    return `log-${Date.now()}-${rand}`;
  }

  function normalizeLogEntry(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : generateLogId();
    const kind = VALID_LOG_KINDS.includes(raw.kind) ? raw.kind : 'session';
    const sessionType = VALID_LOG_SESSION_TYPES.includes(raw.sessionType)
      ? raw.sessionType
      : (kind === 'club' ? 'club' : (kind === 'micro' ? 'micro' : 'strength'));
    const dateKey = typeof raw.dateKey === 'string' && DATE_KEY_RE.test(raw.dateKey) ? raw.dateKey : null;
    const isoWeek = typeof raw.isoWeek === 'string' && ISO_WEEK_RE.test(raw.isoWeek) ? raw.isoWeek : null;
    if (!dateKey || !isoWeek) return null;

    let rpe = null;
    if (typeof raw.rpe === 'number' && Number.isFinite(raw.rpe)) {
      const clamped = Math.round(raw.rpe);
      if (clamped >= 1 && clamped <= 10) rpe = clamped;
    }

    const loadTags = Array.isArray(raw.loadTags)
      ? Array.from(new Set(raw.loadTags.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim())))
      : [];

    const details = raw.details && typeof raw.details === 'object' && !Array.isArray(raw.details)
      ? cloneValue(raw.details)
      : null;

    return {
      id,
      kind,
      programId: typeof raw.programId === 'string' && raw.programId.trim() ? raw.programId.trim() : null,
      sessionId: typeof raw.sessionId === 'string' && raw.sessionId.trim() ? raw.sessionId.trim() : null,
      sessionType,
      title: typeof raw.title === 'string' ? raw.title.trim() : '',
      dateKey,
      isoWeek,
      completedAt: typeof raw.completedAt === 'string' && raw.completedAt ? raw.completedAt : new Date().toISOString(),
      loadTags,
      rpe,
      note: typeof raw.note === 'string' ? raw.note : '',
      details
    };
  }

  function normalizeLogs(rawLogs) {
    if (!Array.isArray(rawLogs)) return [];
    const seen = new Set();
    const out = [];
    rawLogs.forEach((raw) => {
      const entry = normalizeLogEntry(raw);
      if (!entry || seen.has(entry.id)) return;
      seen.add(entry.id);
      out.push(entry);
    });
    return out;
  }

  function normalizeState(raw) {
    const base = createInitialState();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return base;
    }

    const theme = raw.settings && ['auto', 'dark', 'light'].includes(raw.settings.theme)
      ? raw.settings.theme
      : base.settings.theme;
    const lang = raw.settings && ['nl', 'en'].includes(raw.settings.lang)
      ? raw.settings.lang
      : base.settings.lang;

    const fixedSportDays = normalizeFixedSportDays(raw.profile?.fixedSportDays);
    const blockedDays = normalizeBlockedDays(raw.profile?.blockedDays, fixedSportDays);
    const recoveryProfile = VALID_RECOVERY_PROFILES.includes(raw.profile?.recoveryProfile)
      ? raw.profile.recoveryProfile
      : base.profile.recoveryProfile;

    const programs = normalizePrograms(raw.programs);
    const rawActiveId = typeof raw.activeProgramId === 'string' ? raw.activeProgramId.trim() : null;
    const activeExists = rawActiveId && programs.some((p) => p.id === rawActiveId);
    const activeProgramId = activeExists ? rawActiveId : (programs[0]?.id || null);

    return {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      profile: {
        name: typeof raw.profile?.name === 'string' ? raw.profile.name : '',
        blockedDays,
        fixedSportDays,
        recoveryProfile,
        onboardingCompleted: Boolean(raw.profile?.onboardingCompleted),
        createdAt: raw.profile?.createdAt || null
      },
      settings: {
        theme,
        lang,
        units: typeof raw.settings?.units === 'string' ? raw.settings.units : 'kg',
        lastBackup: raw.settings?.lastBackup || null
      },
      activeProgramId,
      programs,
      weekOverrides: normalizeWeekOverrides(raw.weekOverrides),
      logs: normalizeLogs(raw.logs),
      benchmarks: Array.isArray(raw.benchmarks) ? cloneValue(raw.benchmarks) : []
    };
  }

  function generateProgramId() {
    const rand = Math.random().toString(36).slice(2, 8);
    return `prog-${Date.now()}-${rand}`;
  }

  function getLocalStorageRef() {
    if (typeof localStorage !== 'undefined') return localStorage;
    if (rootScope && rootScope.localStorage) return rootScope.localStorage;
    return null;
  }

  function readRawFromDisk() {
    const ls = getLocalStorageRef();
    if (!ls) return null;
    try {
      const raw = ls.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  function writeRawToDisk(data) {
    const ls = getLocalStorageRef();
    if (!ls) return;
    ls.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  const StorageService = {
    STORAGE_KEY,
    DRAFT_STORAGE_KEY,
    CURRENT_SCHEMA_VERSION,
    _cache: null,

    createInitialState,

    getWorkoutDraft() {
      const ls = getLocalStorageRef();
      if (!ls) return null;
      try {
        const raw = ls.getItem(DRAFT_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
      } catch (err) {
        return null;
      }
    },

    saveWorkoutDraft(draft) {
      const ls = getLocalStorageRef();
      if (!ls || !draft || typeof draft !== 'object') return;
      try {
        ls.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
      } catch (err) {
        // Ignore storage quota errors cleanly
      }
    },

    clearWorkoutDraft() {
      const ls = getLocalStorageRef();
      if (!ls) return;
      try {
        ls.removeItem(DRAFT_STORAGE_KEY);
      } catch (err) {
        // Ignore
      }
    },

    getStateSync() {
      if (!this._cache) {
        const stored = readRawFromDisk();
        this._cache = normalizeState(stored);
      }
      return this._cache;
    },

    async getState() {
      return this.getStateSync();
    },

    async saveState(nextState) {
      const normalized = normalizeState(nextState);
      this._cache = normalized;
      writeRawToDisk(normalized);
      return normalized;
    },

    async resetAll() {
      const fresh = createInitialState();
      this._cache = fresh;
      this.clearWorkoutDraft();
      const ls = getLocalStorageRef();
      if (ls) {
        ls.removeItem(STORAGE_KEY);
      }
      writeRawToDisk(fresh);
      return fresh;
    },

    async exportData() {
      const current = this.getStateSync();
      current.settings.lastBackup = new Date().toISOString();
      await this.saveState(current);
      const jsonString = JSON.stringify(current, null, 2);

      if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
        const dateTag = current.settings.lastBackup.slice(0, 10);
        const blob = new Blob([jsonString], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `training-planner-v4-backup-${dateTag}.json`;
        if (document.body && typeof document.body.appendChild === 'function') {
          document.body.appendChild(a);
        }
        if (typeof a.click === 'function') a.click();
        if (typeof a.remove === 'function') a.remove();
        URL.revokeObjectURL(url);
      }

      return jsonString;
    },

    async importData(jsonString) {
      let parsed;
      try {
        parsed = typeof jsonString === 'string' ? JSON.parse(jsonString) : jsonString;
      } catch (err) {
        throw new Error('Invalid JSON file.');
      }

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Backup must be a JSON object.');
      }
      if (parsed.schemaVersion !== undefined && parsed.schemaVersion !== CURRENT_SCHEMA_VERSION) {
        throw new Error(`Unsupported schemaVersion: ${parsed.schemaVersion}`);
      }

      const normalized = normalizeState(parsed);
      return this.saveState(normalized);
    },

    async requestPersist() {
      if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
        try {
          return await navigator.storage.persist();
        } catch (err) {
          return false;
        }
      }
      return false;
    },

    async getActiveProgram() {
      const current = this.getStateSync();
      if (!current.activeProgramId) return null;
      return current.programs.find((p) => p.id === current.activeProgramId) || null;
    },

    async saveProgram(validatedProgram, options) {
      const opts = options && typeof options === 'object' ? options : {};
      const source = VALID_PROGRAM_SOURCES.includes(opts.source) ? opts.source : 'imported';
      const presetId = typeof opts.presetId === 'string' && opts.presetId.trim() ? opts.presetId.trim() : null;
      const makeActive = opts.makeActive !== false;

      if (!validatedProgram || typeof validatedProgram !== 'object' || Array.isArray(validatedProgram)) {
        throw new Error('Cannot save invalid program.');
      }

      const current = cloneValue(this.getStateSync());
      const durationWeeks = normalizeDurationWeeks(validatedProgram);
      let entry = null;

      if (source === 'preset' && presetId) {
        entry = current.programs.find((p) => p.source === 'preset' && p.presetId === presetId) || null;
      }

      if (entry) {
        entry.program = cloneValue(validatedProgram);
        entry.currentWeek = clampCurrentWeek(entry.currentWeek, durationWeeks);
      } else {
        entry = {
          id: generateProgramId(),
          source,
          presetId,
          addedAt: new Date().toISOString(),
          currentWeek: durationWeeks > 0 ? 1 : null,
          program: cloneValue(validatedProgram)
        };
        current.programs.push(entry);
      }

      if (makeActive) {
        current.activeProgramId = entry.id;
      }

      const saved = await this.saveState(current);
      return saved.programs.find((p) => p.id === entry.id) || entry;
    },

    async setActiveProgram(programId) {
      const current = cloneValue(this.getStateSync());
      const target = current.programs.find((p) => p.id === programId);
      if (!target) return null;
      current.activeProgramId = target.id;
      const saved = await this.saveState(current);
      return saved.programs.find((p) => p.id === target.id) || null;
    },

    async deleteProgram(programId) {
      const current = cloneValue(this.getStateSync());
      current.programs = current.programs.filter((p) => p.id !== programId);
      if (current.activeProgramId === programId) {
        current.activeProgramId = current.programs[0]?.id || null;
      }
      return this.saveState(current);
    },

    async setActiveProgramWeek(programId, weekNumber) {
      const current = cloneValue(this.getStateSync());
      const target = current.programs.find((p) => p.id === programId);
      if (!target) return null;
      const durationWeeks = normalizeDurationWeeks(target.program);
      if (durationWeeks <= 0) {
        target.currentWeek = null;
      } else {
        target.currentWeek = clampCurrentWeek(Number(weekNumber), durationWeeks);
      }
      const saved = await this.saveState(current);
      return saved.programs.find((p) => p.id === target.id) || null;
    },

    async setDayOverride(isoWeek, dateKey, modeOrNull) {
      if (!ISO_WEEK_RE.test(isoWeek) || !DATE_KEY_RE.test(dateKey)) return this.getStateSync();
      const current = cloneValue(this.getStateSync());
      const existing = current.weekOverrides[isoWeek] || { noClub: false, restWeek: false, days: {} };
      if (!existing.days || typeof existing.days !== 'object') existing.days = {};

      if (modeOrNull === null || modeOrNull === undefined) {
        delete existing.days[dateKey];
      } else if (VALID_DAY_OVERRIDE_MODES.includes(modeOrNull)) {
        existing.days[dateKey] = modeOrNull;
      }

      if (existing.noClub || existing.restWeek || Object.keys(existing.days).length > 0) {
        current.weekOverrides[isoWeek] = existing;
      } else {
        delete current.weekOverrides[isoWeek];
      }
      return this.saveState(current);
    },

    async setWeekFlags(isoWeek, flags) {
      if (!ISO_WEEK_RE.test(isoWeek) || !flags || typeof flags !== 'object') return this.getStateSync();
      const current = cloneValue(this.getStateSync());
      const existing = current.weekOverrides[isoWeek] || { noClub: false, restWeek: false, days: {} };
      if (!existing.days || typeof existing.days !== 'object') existing.days = {};

      if (flags.noClub !== undefined) existing.noClub = Boolean(flags.noClub);
      if (flags.restWeek !== undefined) existing.restWeek = Boolean(flags.restWeek);

      if (existing.noClub || existing.restWeek || Object.keys(existing.days).length > 0) {
        current.weekOverrides[isoWeek] = existing;
      } else {
        delete current.weekOverrides[isoWeek];
      }
      return this.saveState(current);
    },

    async resetWeekOverride(isoWeek) {
      if (!ISO_WEEK_RE.test(isoWeek)) return this.getStateSync();
      const current = cloneValue(this.getStateSync());
      delete current.weekOverrides[isoWeek];
      return this.saveState(current);
    },

    async addLog(entry) {
      const normalized = normalizeLogEntry(entry);
      if (!normalized) {
        throw new Error('Invalid log entry (missing valid dateKey or isoWeek).');
      }
      const current = cloneValue(this.getStateSync());
      current.logs.push(normalized);
      const saved = await this.saveState(current);
      return saved.logs.find((l) => l.id === normalized.id) || normalized;
    },

    async updateLog(logId, patch) {
      if (!logId || !patch || typeof patch !== 'object') return null;
      const current = cloneValue(this.getStateSync());
      const idx = current.logs.findIndex((l) => l.id === logId);
      if (idx === -1) return null;
      const merged = normalizeLogEntry({ ...current.logs[idx], ...patch, id: current.logs[idx].id });
      if (!merged) return null;
      current.logs[idx] = merged;
      const saved = await this.saveState(current);
      return saved.logs.find((l) => l.id === logId) || null;
    },

    async deleteLog(logId) {
      const current = cloneValue(this.getStateSync());
      current.logs = current.logs.filter((l) => l.id !== logId);
      return this.saveState(current);
    }
  };

  /**
   * Minimal AuthService placeholder so a remote backend (e.g. Supabase)
   * can be wired later without rewriting UI components.
   */
  const AuthService = {
    getCurrentUser() {
      const state = StorageService.getStateSync();
      return {
        id: 'local',
        name: state.profile.name || '',
        mode: 'local'
      };
    },

    async setLocalProfile(profile) {
      const state = StorageService.getStateSync();
      if (profile && typeof profile === 'object') {
        state.profile = {
          ...state.profile,
          ...profile,
          createdAt: state.profile.createdAt || profile.createdAt || new Date().toISOString()
        };
        await StorageService.saveState(state);
      }
      return state.profile;
    },

    isCloudSynced() {
      return false;
    }
  };

  if (rootScope) {
    rootScope.StorageService = StorageService;
    rootScope.AuthService = AuthService;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { StorageService, AuthService };
  }
})(typeof window !== 'undefined' ? window : globalThis);
