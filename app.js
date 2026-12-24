/**
 * Training Planner PWA - Minimal v4 App Bootstrap
 * Handles shell navigation, settings, theme/language, backups, and UI helpers.
 */
(function () {
  'use strict';

  const APP_VERSION = 'v4.3-phase3';
  const VALID_TABS = ['today', 'program', 'progress'];

  const state = {
    data: null,
    activeTab: 'today',
    toastTimerId: null,
    undoCallback: null
  };

  const tr = (key, params) => (typeof window.t === 'function' ? window.t(key, params) : key);

  /* ==========================================================================
     Reusable Date Helpers (Local Time, Monday-Start ISO Week)
     ========================================================================== */
  function toLocalDateKey(date) {
    const d = date instanceof Date ? date : new Date(date);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function getIsoWeekString(date) {
    const src = date instanceof Date ? date : new Date(date);
    const d = new Date(src.getFullYear(), src.getMonth(), src.getDate());
    const dayNum = (d.getDay() + 6) % 7; // Monday = 0 ... Sunday = 6
    d.setDate(d.getDate() - dayNum + 3); // Shift to ISO Thursday
    const isoYear = d.getFullYear();
    const firstThu = new Date(isoYear, 0, 4);
    const firstThuDay = (firstThu.getDay() + 6) % 7;
    firstThu.setDate(firstThu.getDate() - firstThuDay + 3);
    const weekNum = 1 + Math.round((d.getTime() - firstThu.getTime()) / (7 * 86400000));
    return `${isoYear}-W${String(weekNum).padStart(2, '0')}`;
  }

  /* ==========================================================================
     Reusable UI Helpers (Toast & Confirm Modal)
     ========================================================================== */
  function hideToast() {
    const bar = document.getElementById('toast-bar');
    const undoBtn = document.getElementById('btn-toast-undo');
    if (bar) bar.classList.remove('open');
    if (undoBtn) undoBtn.hidden = true;
    clearTimeout(state.toastTimerId);
    state.toastTimerId = null;
    state.undoCallback = null;
  }

  function showToast(msg, undoCb) {
    const bar = document.getElementById('toast-bar');
    const msgEl = document.getElementById('toast-message');
    const undoBtn = document.getElementById('btn-toast-undo');
    if (!bar || !msgEl) return;

    clearTimeout(state.toastTimerId);
    msgEl.textContent = String(msg || '');
    state.undoCallback = typeof undoCb === 'function' ? undoCb : null;
    if (undoBtn) undoBtn.hidden = !state.undoCallback;
    bar.classList.add('open');

    state.toastTimerId = setTimeout(hideToast, state.undoCallback ? 5000 : 2800);
  }

  function showConfirmModal(title, msg, onConfirm) {
    const modal = document.getElementById('modal-confirm');
    const titleEl = document.getElementById('modal-confirm-title');
    const msgEl = document.getElementById('modal-confirm-msg');
    const btnCancel = document.getElementById('btn-modal-cancel');
    const btnConfirm = document.getElementById('btn-modal-confirm');
    if (!modal || !btnCancel || !btnConfirm) {
      if (typeof confirm === 'function' && confirm(msg) && typeof onConfirm === 'function') {
        onConfirm();
      }
      return;
    }

    if (titleEl) titleEl.textContent = title || tr('confirm');
    if (msgEl) msgEl.textContent = msg || '';

    const close = () => {
      modal.classList.remove('open');
      document.body.style.overflow = '';
    };

    btnCancel.onclick = close;
    btnConfirm.onclick = () => {
      close();
      if (typeof onConfirm === 'function') onConfirm();
    };
    modal.onclick = (e) => {
      if (e.target === modal) close();
    };

    modal.classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  /* ==========================================================================
     Theme, Language & Minimal Empty-State Views
     ========================================================================== */
  function applyTheme(theme) {
    const next = ['auto', 'dark', 'light'].includes(theme) ? theme : 'auto';
    document.body.className = `theme-${next}`;
  }

  function renderEmptyView(containerId, titleKey, subKey) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.innerHTML = '';

    const card = document.createElement('div');
    card.className = 'card empty-state-card';

    const title = document.createElement('h1');
    title.className = 'empty-state-title';
    title.textContent = tr(titleKey);

    const sub = document.createElement('p');
    sub.className = 'empty-state-sub';
    sub.textContent = tr(subKey);

    card.appendChild(title);
    card.appendChild(sub);
    el.appendChild(card);
  }

  function renderTodayTab() {
    const el = document.getElementById('today-content');
    if (window.TodayUI && typeof window.TodayUI.renderTodayView === 'function') {
      window.TodayUI.renderTodayView(el);
    } else {
      renderEmptyView('today-content', 'empty_today_title', 'empty_today_sub');
    }
  }

  function renderProgramTab() {
    const el = document.getElementById('program-content');
    if (window.ProgramUI && typeof window.ProgramUI.renderProgramView === 'function') {
      window.ProgramUI.renderProgramView(el);
    } else {
      renderEmptyView('program-content', 'empty_program_title', 'empty_program_sub');
    }
  }

  function renderActiveTabContent() {
    if (state.activeTab === 'today') {
      renderTodayTab();
    } else if (state.activeTab === 'program') {
      renderProgramTab();
    } else if (state.activeTab === 'progress') {
      renderEmptyView('progress-content', 'empty_progress_title', 'empty_progress_sub');
    }
  }

  function switchTab(tabId) {
    const next = VALID_TABS.includes(tabId) ? tabId : 'today';
    state.activeTab = next;

    document.querySelectorAll('.view-pane').forEach((pane) => {
      pane.classList.toggle('active', pane.id === `view-${next}`);
    });
    document.querySelectorAll('.nav-link').forEach((link) => {
      link.classList.toggle('active', link.dataset.tab === next);
    });
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === next);
    });

    renderActiveTabContent();
  }

  /* ==========================================================================
     Settings Sheet Wiring
     ========================================================================== */
  function renderSettingsSheet() {
    const selectTheme = document.getElementById('select-theme');
    if (selectTheme) {
      selectTheme.value = state.data?.settings?.theme || 'auto';
    }

    const selectLang = document.getElementById('select-language');
    if (selectLang) {
      selectLang.value = state.data?.settings?.lang === 'en' ? 'en' : 'nl';
    }

    const backupLabel = document.getElementById('label-last-backup');
    if (backupLabel) {
      const lastBackup = state.data?.settings?.lastBackup;
      backupLabel.textContent = lastBackup ? toLocalDateKey(new Date(lastBackup)) : tr('never');
    }

    const versionTag = document.querySelector('.app-version-tag');
    if (versionTag) {
      versionTag.textContent = `Training Planner ${APP_VERSION}`;
    }
  }

  function openSettingsSheet() {
    const sheet = document.getElementById('sheet-settings');
    if (!sheet) return;
    renderSettingsSheet();
    sheet.classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  function closeSettingsSheet() {
    const sheet = document.getElementById('sheet-settings');
    if (!sheet) return;
    sheet.classList.remove('open');
    document.body.style.overflow = '';
  }

  function registerServiceWorker() {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!refreshing) {
        refreshing = true;
        if (typeof window !== 'undefined' && window.location && typeof window.location.reload === 'function') {
          window.location.reload();
        }
      }
    });
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }
  }

  /* ==========================================================================
     App Bootstrap
     ========================================================================== */
  function initApp() {
    state.data = StorageService.getStateSync();

    const initialTheme = state.data.settings?.theme || 'auto';
    const initialLang = state.data.settings?.lang === 'en' ? 'en' : 'nl';
    applyTheme(initialTheme);
    if (typeof window.setAppLanguage === 'function') window.setAppLanguage(initialLang);
    if (typeof window.applyTranslations === 'function') window.applyTranslations(document);

    registerServiceWorker();
    StorageService.requestPersist();

    async function setLanguagePreference(lang) {
      const nextLang = lang === 'en' ? 'en' : 'nl';
      state.data.settings.lang = nextLang;
      if (typeof window.setAppLanguage === 'function') window.setAppLanguage(nextLang);
      if (typeof window.applyTranslations === 'function') window.applyTranslations(document);
      await StorageService.saveState(state.data);
      renderSettingsSheet();
      renderActiveTabContent();
      if (window.ProgramUI && typeof window.ProgramUI.rerenderIfOpen === 'function') {
        window.ProgramUI.rerenderIfOpen();
      }
      if (window.TodayUI && typeof window.TodayUI.rerenderIfOpen === 'function') {
        window.TodayUI.rerenderIfOpen();
      }
      if (window.WorkoutUI && typeof window.WorkoutUI.rerenderIfOpen === 'function') {
        window.WorkoutUI.rerenderIfOpen();
      }
    }

    if (window.ProgramUI && typeof window.ProgramUI.init === 'function') {
      window.ProgramUI.init({
        onStateChange: () => {
          state.data = StorageService.getStateSync();
        },
        setLanguage: setLanguagePreference,
        switchTab,
        renderProgramTab
      });
    }

    if (window.TodayUI && typeof window.TodayUI.init === 'function') {
      window.TodayUI.init({
        onStateChange: () => {
          state.data = StorageService.getStateSync();
        },
        switchTab
      });
    }

    if (window.WorkoutUI && typeof window.WorkoutUI.init === 'function') {
      window.WorkoutUI.init({
        onStateChange: () => {
          state.data = StorageService.getStateSync();
        },
        onWorkoutFinished: () => {
          renderTodayTab();
        }
      });
    }

    // Navigation links & bottom tabs
    document.querySelectorAll('[data-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        switchTab(el.dataset.tab);
      });
    });

    // Settings sheet open/close
    const btnOpenSettings = document.getElementById('btn-open-settings');
    const btnCloseSettings = document.getElementById('btn-close-settings');
    const sheetSettings = document.getElementById('sheet-settings');
    if (btnOpenSettings) btnOpenSettings.addEventListener('click', openSettingsSheet);
    if (btnCloseSettings) btnCloseSettings.addEventListener('click', closeSettingsSheet);
    if (sheetSettings) {
      sheetSettings.addEventListener('click', (e) => {
        if (e.target === sheetSettings) closeSettingsSheet();
      });
    }

    // Theme selector
    const selectTheme = document.getElementById('select-theme');
    if (selectTheme) {
      selectTheme.addEventListener('change', async (e) => {
        const theme = ['auto', 'dark', 'light'].includes(e.target.value) ? e.target.value : 'auto';
        state.data.settings.theme = theme;
        applyTheme(theme);
        await StorageService.saveState(state.data);
      });
    }

    // Language selector
    const selectLang = document.getElementById('select-language');
    if (selectLang) {
      selectLang.addEventListener('change', async (e) => {
        await setLanguagePreference(e.target.value);
      });
    }

    // Restart Onboarding button in Settings
    const btnRestartOnboarding = document.getElementById('btn-restart-onboarding');
    if (btnRestartOnboarding) {
      btnRestartOnboarding.addEventListener('click', () => {
        closeSettingsSheet();
        if (window.ProgramUI && typeof window.ProgramUI.openOnboarding === 'function') {
          window.ProgramUI.openOnboarding({ canClose: true });
        }
      });
    }

    // Export backup
    const btnExport = document.getElementById('btn-export-backup');
    if (btnExport) {
      btnExport.addEventListener('click', async () => {
        await StorageService.exportData();
        state.data = StorageService.getStateSync();
        renderSettingsSheet();
        showToast(tr('backup_exported_toast'));
      });
    }

    // Import backup
    const inputImport = document.getElementById('input-import-file');
    if (inputImport) {
      inputImport.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async (re) => {
          try {
            state.data = await StorageService.importData(re.target.result);
            applyTheme(state.data.settings.theme || 'auto');
            if (typeof window.setAppLanguage === 'function') window.setAppLanguage(state.data.settings.lang || 'nl');
            if (typeof window.applyTranslations === 'function') window.applyTranslations(document);
            renderSettingsSheet();
            renderActiveTabContent();
            if (window.ProgramUI && typeof window.ProgramUI.rerenderIfOpen === 'function') {
              window.ProgramUI.rerenderIfOpen();
            }
            if (window.TodayUI && typeof window.TodayUI.rerenderIfOpen === 'function') {
              window.TodayUI.rerenderIfOpen();
            }
            if (window.WorkoutUI && typeof window.WorkoutUI.rerenderIfOpen === 'function') {
              window.WorkoutUI.rerenderIfOpen();
            }
            showToast(tr('backup_imported_toast'));
          } catch (err) {
            showToast(tr('backup_import_error_toast', { msg: err.message || String(err) }));
          } finally {
            inputImport.value = '';
          }
        };
        reader.readAsText(file);
      });
    }

    // Clear all data
    const btnClearAll = document.getElementById('btn-clear-all-data');
    if (btnClearAll) {
      btnClearAll.addEventListener('click', () => {
        showConfirmModal(tr('clear_data_title'), tr('clear_data_msg'), async () => {
          state.data = await StorageService.resetAll();
          applyTheme(state.data.settings.theme || 'auto');
          if (typeof window.setAppLanguage === 'function') window.setAppLanguage(state.data.settings.lang || 'nl');
          if (typeof window.applyTranslations === 'function') window.applyTranslations(document);
          renderSettingsSheet();
          switchTab('today');
          closeSettingsSheet();
          showToast(tr('clear_data_done_toast'));
          if (window.ProgramUI && typeof window.ProgramUI.openOnboarding === 'function') {
            window.ProgramUI.openOnboarding({ canClose: false });
          }
        });
      });
    }

    // Toast Undo button
    const btnUndo = document.getElementById('btn-toast-undo');
    if (btnUndo) {
      btnUndo.addEventListener('click', () => {
        const cb = state.undoCallback;
        hideToast();
        if (typeof cb === 'function') cb();
      });
    }

    const versionTag = document.querySelector('.app-version-tag');
    if (versionTag) {
      versionTag.textContent = `Training Planner ${APP_VERSION}`;
    }

    switchTab('today');

    if (!state.data.profile?.onboardingCompleted && window.ProgramUI && typeof window.ProgramUI.openOnboarding === 'function') {
      window.ProgramUI.openOnboarding({ canClose: false });
    }
  }

  window.AppUtils = {
    APP_VERSION,
    showToast,
    hideToast,
    showConfirmModal,
    toLocalDateKey,
    getIsoWeekString
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
})();
