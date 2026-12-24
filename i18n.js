/**
 * Training Planner PWA - Minimal Bilingual i18n Engine (v4 Base)
 * Supports 'nl' and 'en' with DOM attribute binding.
 */
(function (rootScope) {
  'use strict';

  const I18N_DICT = {
    en: {
      // Navigation
      nav_today: 'Today',
      nav_program: 'Program',
      nav_progress: 'Progress',

      // Empty Placeholders
      empty_today_title: 'Today',
      empty_today_sub: 'Your adaptive workout recommendation will appear here.',
      empty_program_title: 'No active program yet',
      empty_program_sub: 'Choose a preset, import a JSON plan with our AI prompt, or run onboarding.',
      empty_progress_title: 'Progress',
      empty_progress_sub: 'Your workout logs and benchmarks will appear here.',

      // Settings
      settings_title: 'Settings',
      theme_label: 'Theme',
      theme_auto: 'Auto',
      theme_dark: 'Dark',
      theme_light: 'Light',
      language_label: 'Language',
      last_backup_label: 'Last Backup',
      never: 'Never',
      export_backup: 'Export Backup',
      import_backup: 'Import Backup',
      restart_onboarding: 'Restart Onboarding',
      clear_all_data: 'Clear All Data',

      // Dialogs & Toasts
      confirm: 'Confirm',
      cancel: 'Cancel',
      close: 'Close',
      save: 'Save',
      back: 'Back',
      next: 'Next',
      edit: 'Edit',
      delete: 'Delete',
      undo: 'Undo',
      backup_exported_toast: 'Backup exported.',
      backup_imported_toast: 'Backup imported.',
      backup_import_error_toast: 'Could not import backup: {msg}',
      clear_data_title: 'Clear all data?',
      clear_data_msg: 'This removes all local profile settings, programs, logs, and benchmarks.',
      clear_data_done_toast: 'All local data cleared.',

      // Days (ISO 0=Mon..6=Sun)
      day_short_0: 'Mon',
      day_short_1: 'Tue',
      day_short_2: 'Wed',
      day_short_3: 'Thu',
      day_short_4: 'Fri',
      day_short_5: 'Sat',
      day_short_6: 'Sun',
      day_full_0: 'Monday',
      day_full_1: 'Tuesday',
      day_full_2: 'Wednesday',
      day_full_3: 'Thursday',
      day_full_4: 'Friday',
      day_full_5: 'Saturday',
      day_full_6: 'Sunday',

      // Today (Phase 2)
      today_no_program_title: 'Ready to train?',
      today_no_program_sub: 'Choose or import a training program first to get your daily recommendation.',
      today_go_program: 'Open Program',
      today_this_week_btn: 'This week',
      today_week_no_club: 'No club this week',
      today_week_rest_week: 'Rest week',
      today_week_reset: 'Reset',
      today_day_status_free: 'Free',
      today_day_status_club: 'Club',
      today_day_status_blocked: 'Off',
      today_pacing_on_track: '{done} of {total} done · {free} free days left',
      today_pacing_on_track_one: '{done} of {total} done · 1 free day left',
      today_pacing_tight: '{open} left on {free} free days — training today keeps spacing healthy.',
      today_pacing_tight_spread: '{open} left — training today avoids back-to-back heavy sessions.',
      today_pacing_short: 'Short on days ({open} left, {free} free). Lowest priority to skip: {drop}.',
      today_pacing_complete: 'All {total} sessions done this week.',
      today_pacing_rest_week: 'Rest week active — weekly target paused.',
      today_label_recommended: 'Recommended',
      today_open_session: 'Open session',
      today_mark_complete: 'Mark as complete',
      today_optional_rpe: 'RPE (optional)',
      today_session_logged_toast: 'Completed: {title}',
      today_log_undone_toast: 'Removed.',
      today_reason_after_hard_club: 'Heavy club session yesterday — easy cardio fits recovery best.',
      today_reason_short_priority: 'Busy week — highest priority session comes first.',
      today_reason_easy_after_heavy: 'Heavy load yesterday — easier session keeps you fresh.',
      today_reason_after_club: 'Club day yesterday — solid window for this session.',
      today_reason_fresh: 'Fresh legs after a light or rest day.',
      today_reason_preferred: 'Matches your preferred rhythm today.',
      today_reason_balanced: 'Fits best with your recent recovery and spacing.',
      today_club_sub: 'Planned by default — no need to check off.',
      today_club_checkin_btn: 'Check-in',
      today_club_missed_btn: 'Missed it',
      today_club_checked_in: 'Checked in · RPE {rpe}',
      today_club_checked_in_no_rpe: 'Checked in',
      today_club_edit_btn: 'Edit',
      today_club_remove_btn: 'Remove',
      today_club_missed_toast: 'Day opened as free.',
      today_club_note_label: 'Note (optional)',
      today_club_note_placeholder: 'How did it feel?',
      today_club_saved_toast: 'Check-in saved.',
      today_rest_title: 'Recovery day',
      today_reason_min_rest: 'Taking a rest day protects your minimum of {count} rest day(s) this week.',
      today_reason_recovery_first: 'Recovery-first: take a breather after yesterday’s heavy session.',
      today_blocked_title: 'Unavailable today',
      today_reason_blocked_day: 'Marked as blocked. Open “This week” above if your day freed up.',
      today_rest_week_title: 'Rest week',
      today_reason_rest_week: 'Take it easy — no sessions required this week.',
      today_complete_title: 'Week complete',
      today_reason_week_complete: 'You hit your weekly goal. Enjoy the recovery.',
      today_already_title: 'Done for today',
      today_reason_already_trained: 'Completed today: {title}.',
      today_undo_link: 'Undo',
      today_alternatives_title: 'Or pick another session',
      today_micros_title: 'Micro-routines',
      today_micro_logged_toast: 'Checked off: {title}',
      today_micro_removed_toast: 'Unchecked: {title}',

      // Recovery Profiles
      recovery_title: 'Recovery Profile',
      recovery_balanced_title: 'Balanced',
      recovery_balanced_desc: 'Follows program spacing rules and avoids consecutive full-body or heavy leg + interval days.',
      recovery_high_volume_title: 'High-Volume Split',
      recovery_high_volume_desc: 'Allows consecutive strength days as long as the same muscle-group tag does not repeat back-to-back.',
      recovery_first_title: 'Recovery-First',
      recovery_first_desc: 'Prefers a rest day, mobility, or easy aerobic session after every heavy training day.',

      // Onboarding
      onboard_step_label: 'Step {step} of {total}',
      onboard_step1_title: 'Language & Profile',
      onboard_step1_sub: 'Choose your language and an optional name. All data stays local on this device.',
      onboard_name_label: 'Your name (optional)',
      onboard_name_placeholder: 'e.g. Alex',
      onboard_step2_title: 'Training Week & Recovery',
      onboard_step2_sub: 'Set blocked days, fixed club/sport days, and how conservatively you want to recover.',
      onboard_step3_title: 'Choose or Import Program',
      onboard_step3_sub: 'Start from a preset or convert any plan into v4 JSON with our 2-step AI prompt.',
      onboard_toggle_preset: 'Choose a preset',
      onboard_toggle_import: 'Import own plan',
      onboard_start_with_preset: 'Start with this program',
      onboard_done_toast: 'Setup complete. Program activated.',
      onboard_select_preset_hint: 'Select a preset above to continue.',

      // Profile Editor
      profile_blocked_label: 'Blocked days',
      profile_blocked_hint: 'Days when you cannot train.',
      profile_club_label: 'Fixed club / sport days',
      profile_club_hint: 'Assumed active automatically (no need to log).',
      profile_club_name_label: 'Club / sport name',
      profile_club_name_placeholder: 'Muay Thai, Football, Boxing...',
      profile_summary_free: '{count} free days',
      profile_summary_free_one: '{count} free day',
      profile_summary_club: '{count} club days ({days})',
      profile_summary_club_one: '{count} club day ({days})',
      profile_summary_club_named: '{count} {name} ({days})',
      profile_summary_blocked: '{count} blocked ({days})',
      profile_saved_toast: 'Training week & recovery profile updated.',
      profile_card_title: 'Training Week & Recovery',
      profile_none: 'None',

      // Preset Catalog
      preset_cat_strength: 'Strength',
      preset_cat_high_volume: 'High Volume',
      preset_cat_running: 'Running',
      preset_cat_hybrid: 'Hybrid',
      preset_cat_combat: 'Combat S&C',
      preset_badge_example: 'Example plan',
      preset_ongoing: 'Ongoing',
      preset_weeks_label: '{count} weeks',
      preset_sessions_per_wk: '{count} sessions/wk',
      preset_load_error: 'Could not load preset: {msg}',
      preset_loading: 'Loading preset…',

      // AI Prompt & JSON Import
      ai_prompt_copy_btn: 'Copy AI prompt',
      ai_prompt_copied_toast: '2-step AI prompt copied. Paste it into ChatGPT, Gemini, or Claude.',
      ai_prompt_copy_fail_toast: 'Could not copy automatically. Open the preview to copy manually.',
      ai_prompt_preview_toggle: 'View AI prompt',
      ai_prompt_helper: 'Paste this into any AI together with your plan. It will ask up to 5 short questions first before generating valid v4 JSON.',
      import_json_label: 'Paste v4 JSON',
      import_json_placeholder: '{\n  "format": "training-planner-program",\n  "version": 4,\n  ...\n}',
      import_file_btn: 'Choose .json file',
      import_validate_btn: 'Validate & preview',
      import_activate_btn: 'Import & activate',
      import_errors_title: 'Found {count} validation issue(s):',
      import_valid_badge: 'Valid v4 JSON',
      import_preview_phases: '{count} phase(s)',
      import_preview_micros: '{count} micro-routine(s)',
      import_success_toast: 'Program imported and activated.',

      // Program Tab
      program_btn_choose_preset: 'Choose a preset',
      program_btn_import: 'Import JSON / AI prompt',
      program_btn_start_onboard: 'Start onboarding',
      program_week_of: 'Week {current} of {total}',
      program_week_prev: 'Previous week',
      program_week_next: 'Next week',
      program_active_phase: 'Phase: {name}',
      program_phase_rir: 'Target RIR: {rir}',
      program_phase_sets_delta: 'Sets {delta}',
      program_btn_switch: 'Switch / Add',
      program_btn_export: 'Export JSON',
      program_exported_toast: 'Program JSON exported.',
      program_rules_title: 'Program rules & guidelines',
      program_rules_rest_days: 'Minimum {count} full rest day(s) per week.',
      program_rules_no_repeat: 'Avoid repeating the same session on consecutive days.',
      program_sessions_title: 'Main sessions',
      program_micros_title: 'Micro-routines',
      program_type_strength: 'Strength',
      program_type_cardio: 'Cardio',
      program_type_intervals: 'Intervals',
      program_per_week_short: '{count}×/wk',
      program_warmup_label: 'Warm-up',
      program_main_label: 'Main exercises',
      program_cooldown_label: 'Cooldown',
      program_protocol_label: 'Protocol',
      program_note_label: 'Note',
      program_per_side: 'per side',
      program_rest_sec: 'rest {sec}s',
      program_tempo: 'tempo {tempo}',
      program_alternatives: 'Alt: {list}',
      program_sheet_switch_title: 'Switch or Add Program',
      program_sheet_saved_title: 'Saved programs',
      program_sheet_add_title: 'Add a program',
      program_active_badge: 'Active',
      program_source_preset: 'Preset',
      program_source_imported: 'Imported',
      program_switched_toast: 'Switched to {name}.',
      program_delete_title: 'Remove program?',
      program_delete_msg: 'Remove "{name}" from your saved programs?',
      program_deleted_toast: 'Program removed.',
      program_sheet_profile_title: 'Edit Training Week & Recovery',

      // Validation Errors
      val_err_empty_json: 'JSON input is empty.',
      val_err_invalid_json: 'Invalid JSON syntax ({msg}).',
      val_err_must_be_object: 'must be a JSON object.',
      val_err_must_be_array: 'must be an array.',
      val_err_nonempty_array: 'must be a non-empty array.',
      val_err_must_be_string: 'must be a string.',
      val_err_required_string: 'must be a non-empty string.',
      val_err_must_be_boolean: 'must be true or false.',
      val_err_must_be_int: 'must be an integer.',
      val_err_positive_int: 'must be an integer >= 1.',
      val_err_nonneg_int: 'must be an integer >= 0.',
      val_err_invalid_format: 'must be "{format}".',
      val_err_invalid_version: 'must be exact number {version}.',
      val_err_name_too_long: 'must be at most 60 characters.',
      val_err_rest_days_range: 'must be an integer between 0 and 6.',
      val_err_pair_tuple: 'must be a 2-element array of non-empty strings.',
      val_err_duplicate_id: 'duplicate id "{id}".',
      val_err_week_out_of_range: 'week {week} exceeds durationWeeks ({max}).',
      val_err_sessions_required: 'must be a non-empty array of sessions.',
      val_err_invalid_session_type: 'must be one of: {types}.',
      val_err_day_range: 'must be an integer between 0 (Mon) and 6 (Sun).',
      val_err_main_required: 'strength session requires a non-empty main array.',
      val_err_missing_rep_or_duration: 'missing repMin or durationSec.',
      val_err_repmax_without_repmin: 'repMax requires repMin.',
      val_err_repmax_lt_repmin: 'repMax must be >= repMin.',
      val_err_invalid_variant: 'must be one of: {variants}.',
      val_err_unknown_session: 'references unknown session id "{id}".'
    },

    nl: {
      // Navigation
      nav_today: 'Vandaag',
      nav_program: 'Programma',
      nav_progress: 'Progressie',

      // Empty Placeholders
      empty_today_title: 'Vandaag',
      empty_today_sub: 'Je adaptieve trainingsadvies verschijnt hier.',
      empty_program_title: 'Nog geen actief programma',
      empty_program_sub: 'Kies een preset, importeer een JSON-schema via onze AI-prompt of start de onboarding.',
      empty_progress_title: 'Progressie',
      empty_progress_sub: 'Je trainingslogs en benchmarks verschijnen hier.',

      // Settings
      settings_title: 'Instellingen',
      theme_label: 'Thema',
      theme_auto: 'Automatisch',
      theme_dark: 'Donker',
      theme_light: 'Licht',
      language_label: 'Taal',
      last_backup_label: 'Laatste back-up',
      never: 'Nooit',
      export_backup: 'Back-up exporteren',
      import_backup: 'Back-up importeren',
      restart_onboarding: 'Onboarding opnieuw starten',
      clear_all_data: 'Alle data wissen',

      // Dialogs & Toasts
      confirm: 'Bevestig',
      cancel: 'Annuleer',
      close: 'Sluit',
      save: 'Opslaan',
      back: 'Terug',
      next: 'Volgende',
      edit: 'Aanpassen',
      delete: 'Verwijder',
      undo: 'Ongedaan maken',
      backup_exported_toast: 'Back-up geëxporteerd.',
      backup_imported_toast: 'Back-up geïmporteerd.',
      backup_import_error_toast: 'Kon back-up niet importeren: {msg}',
      clear_data_title: 'Alle data wissen?',
      clear_data_msg: 'Hiermee verwijder je je lokale profiel, programma’s, logs en benchmarks.',
      clear_data_done_toast: 'Alle lokale data gewist.',

      // Days (ISO 0=Mon..6=Sun)
      day_short_0: 'Ma',
      day_short_1: 'Di',
      day_short_2: 'Wo',
      day_short_3: 'Do',
      day_short_4: 'Vr',
      day_short_5: 'Za',
      day_short_6: 'Zo',
      day_full_0: 'Maandag',
      day_full_1: 'Dinsdag',
      day_full_2: 'Woensdag',
      day_full_3: 'Donderdag',
      day_full_4: 'Vrijdag',
      day_full_5: 'Zaterdag',
      day_full_6: 'Zondag',

      // Today (Phase 2)
      today_no_program_title: 'Klaar om te trainen?',
      today_no_program_sub: 'Kies of importeer eerst een trainingsprogramma voor je dagadvies.',
      today_go_program: 'Open Programma',
      today_this_week_btn: 'Deze week',
      today_week_no_club: 'Geen club deze week',
      today_week_rest_week: 'Rustweek',
      today_week_reset: 'Reset',
      today_day_status_free: 'Vrij',
      today_day_status_club: 'Club',
      today_day_status_blocked: 'Niet beschikbaar',
      today_pacing_on_track: '{done} van {total} gedaan · nog {free} vrije dagen over',
      today_pacing_on_track_one: '{done} van {total} gedaan · nog 1 vrije dag over',
      today_pacing_tight: 'Nog {open} op {free} vrije dagen — vandaag trainen houdt je spreiding gezond.',
      today_pacing_tight_spread: 'Nog {open} open — vandaag trainen voorkomt twee zware dagen achter elkaar.',
      today_pacing_short: 'Te weinig dagen ({open} open, {free} vrij). Mag als eerste vervallen: {drop}.',
      today_pacing_complete: 'Alle {total} sessies deze week gedaan.',
      today_pacing_rest_week: 'Rustweek actief — weekdoel staat op pauze.',
      today_label_recommended: 'Aanbevolen',
      today_open_session: 'Open sessie',
      today_mark_complete: 'Markeer als voltooid',
      today_optional_rpe: 'RPE (optioneel)',
      today_session_logged_toast: 'Voltooid: {title}',
      today_log_undone_toast: 'Verwijderd.',
      today_reason_after_hard_club: 'Zware clubtraining gisteren — rustige cardio past nu het best.',
      today_reason_short_priority: 'Drukke week — de belangrijkste sessie krijgt nu voorrang.',
      today_reason_easy_after_heavy: 'Zware belasting gisteren — een rustigere sessie houdt je fris.',
      today_reason_after_club: 'Gisteren clubtraining — mooi moment voor deze sessie.',
      today_reason_fresh: 'Frisse benen na een lichte dag of rustdag.',
      today_reason_preferred: 'Past mooi bij je voorkeursritme vandaag.',
      today_reason_balanced: 'Past het best bij je recente herstel en spreiding.',
      today_club_sub: 'Standaard ingepland — afvinken hoeft niet.',
      today_club_checkin_btn: 'Check-in',
      today_club_missed_btn: 'Niet geweest',
      today_club_checked_in: 'Ingecheckt · RPE {rpe}',
      today_club_checked_in_no_rpe: 'Ingecheckt',
      today_club_edit_btn: 'Aanpassen',
      today_club_remove_btn: 'Verwijder',
      today_club_missed_toast: 'Dag vrijgezet als trainingsdag.',
      today_club_note_label: 'Notitie (optioneel)',
      today_club_note_placeholder: 'Hoe ging het?',
      today_club_saved_toast: 'Check-in opgeslagen.',
      today_rest_title: 'Hersteldag',
      today_reason_min_rest: 'Een rustdag vandaag haalt je minimum van {count} rustdag(en) deze week.',
      today_reason_recovery_first: 'Herstelgericht: even ademhalen na de zware sessie van gisteren.',
      today_blocked_title: 'Niet beschikbaar vandaag',
      today_reason_blocked_day: 'Staat op geblokkeerd. Open “Deze week” hierboven als je toch kunt.',
      today_rest_week_title: 'Rustweek',
      today_reason_rest_week: 'Rustig aan — deze week hoeft er niets.',
      today_complete_title: 'Week compleet',
      today_reason_week_complete: 'Weekdoel gehaald. Geniet van je herstel.',
      today_already_title: 'Klaar voor vandaag',
      today_reason_already_trained: 'Vandaag voltooid: {title}.',
      today_undo_link: 'Ongedaan maken',
      today_alternatives_title: 'Of kies een andere sessie',
      today_micros_title: 'Micro-routines',
      today_micro_logged_toast: 'Afgevinkt: {title}',
      today_micro_removed_toast: 'Uitgevinkt: {title}',

      // Recovery Profiles
      recovery_title: 'Herstelprofiel',
      recovery_balanced_title: 'Gebalanceerd',
      recovery_balanced_desc: 'Volgt de spreidingsregels uit het programma en vermijdt opeenvolgende full-body of benen + intervals.',
      recovery_high_volume_title: 'Hoog volume',
      recovery_high_volume_desc: 'Opeenvolgende krachtdagen toegestaan zolang dezelfde spiergroep-tag niet 2 dagen op rij valt.',
      recovery_first_title: 'Herstelgericht',
      recovery_first_desc: 'Kiest na elke zware training bij voorkeur eerst een rustdag, mobiliteit of rustige cardio.',

      // Onboarding
      onboard_step_label: 'Stap {step} van {total}',
      onboard_step1_title: 'Taal & Profiel',
      onboard_step1_sub: 'Kies je taal en optioneel je naam. Alle data blijft lokaal op dit apparaat.',
      onboard_name_label: 'Je naam (optioneel)',
      onboard_name_placeholder: 'bv. Daan',
      onboard_step2_title: 'Trainingsweek & Herstelprofiel',
      onboard_step2_sub: 'Stel geblokkeerde dagen, vaste club-/sportdagen en je herstelprofiel in.',
      onboard_step3_title: 'Programma kiezen of importeren',
      onboard_step3_sub: 'Start met een preset of zet elk schema om naar v4-JSON met onze 2-staps AI-prompt.',
      onboard_toggle_preset: 'Kies een preset',
      onboard_toggle_import: 'Importeer eigen schema',
      onboard_start_with_preset: 'Start met dit programma',
      onboard_done_toast: 'Instellingen opgeslagen. Programma geactiveerd.',
      onboard_select_preset_hint: 'Kies hierboven een preset om door te gaan.',

      // Profile Editor
      profile_blocked_label: 'Geblokkeerde dagen',
      profile_blocked_hint: 'Dagen waarop trainen niet mogelijk is.',
      profile_club_label: 'Vaste club-/sportdagen',
      profile_club_hint: 'Staan standaard als actief (niet verplicht om te loggen).',
      profile_club_name_label: 'Sport- / clubnaam',
      profile_club_name_placeholder: 'Muay Thai, Voetbal, Boksen...',
      profile_summary_free: '{count} vrije dagen',
      profile_summary_free_one: '{count} vrije dag',
      profile_summary_club: '{count} clubdagen ({days})',
      profile_summary_club_one: '{count} clubdag ({days})',
      profile_summary_club_named: '{count} {name} ({days})',
      profile_summary_blocked: '{count} geblokkeerd ({days})',
      profile_saved_toast: 'Trainingsweek & herstelprofiel bijgewerkt.',
      profile_card_title: 'Trainingsweek & Herstelprofiel',
      profile_none: 'Geen',

      // Preset Catalog
      preset_cat_strength: 'Kracht',
      preset_cat_high_volume: 'Hoog volume',
      preset_cat_running: 'Hardlopen',
      preset_cat_hybrid: 'Hybride',
      preset_cat_combat: 'Vechtsport S&C',
      preset_badge_example: 'Voorbeeldplan',
      preset_ongoing: 'Doorlopend',
      preset_weeks_label: '{count} weken',
      preset_sessions_per_wk: '{count} sessies/week',
      preset_load_error: 'Kon preset niet laden: {msg}',
      preset_loading: 'Preset laden…',

      // AI Prompt & JSON Import
      ai_prompt_copy_btn: 'Kopieer AI-prompt',
      ai_prompt_copied_toast: '2-staps AI-prompt gekopieerd. Plak hem in ChatGPT, Gemini of Claude.',
      ai_prompt_copy_fail_toast: 'Kon niet automatisch kopiëren. Open de preview om handmatig te kopiëren.',
      ai_prompt_preview_toggle: 'Bekijk AI-prompt',
      ai_prompt_helper: 'Plak deze prompt samen met je schema in een AI. Die stelt eerst max. 5 korte vragen voordat er geldige v4-JSON uitkomt.',
      import_json_label: 'Plak v4-JSON',
      import_json_placeholder: '{\n  "format": "training-planner-program",\n  "version": 4,\n  ...\n}',
      import_file_btn: '.json bestand kiezen',
      import_validate_btn: 'Valideer & bekijk',
      import_activate_btn: 'Importeer & activeer',
      import_errors_title: '{count} validatiefout(en) gevonden:',
      import_valid_badge: 'Geldige v4-JSON',
      import_preview_phases: '{count} fase(n)',
      import_preview_micros: '{count} micro-routine(s)',
      import_success_toast: 'Programma geïmporteerd en geactiveerd.',

      // Program Tab
      program_btn_choose_preset: 'Kies een preset',
      program_btn_import: 'Importeer JSON / AI-prompt',
      program_btn_start_onboard: 'Start onboarding',
      program_week_of: 'Week {current} van {total}',
      program_week_prev: 'Vorige week',
      program_week_next: 'Volgende week',
      program_active_phase: 'Fase: {name}',
      program_phase_rir: 'Doel RIR: {rir}',
      program_phase_sets_delta: 'Sets {delta}',
      program_btn_switch: 'Wissel / Toevoegen',
      program_btn_export: 'Exporteer JSON',
      program_exported_toast: 'Programma-JSON geëxporteerd.',
      program_rules_title: 'Programmaregels & richtlijnen',
      program_rules_rest_days: 'Minimaal {count} volledige rustdag(en) per week.',
      program_rules_no_repeat: 'Vermijd dezelfde sessie op opeenvolgende dagen.',
      program_sessions_title: 'Hoofdsessies',
      program_micros_title: 'Micro-routines',
      program_type_strength: 'Kracht',
      program_type_cardio: 'Cardio',
      program_type_intervals: 'Intervals',
      program_per_week_short: '{count}×/wk',
      program_warmup_label: 'Warm-up',
      program_main_label: 'Hoofdoefeningen',
      program_cooldown_label: 'Cooldown',
      program_protocol_label: 'Protocol',
      program_note_label: 'Notitie',
      program_per_side: 'per kant',
      program_rest_sec: 'rust {sec}s',
      program_tempo: 'tempo {tempo}',
      program_alternatives: 'Alt: {list}',
      program_sheet_switch_title: 'Wissel of voeg programma toe',
      program_sheet_saved_title: 'Opgeslagen programma’s',
      program_sheet_add_title: 'Programma toevoegen',
      program_active_badge: 'Actief',
      program_source_preset: 'Preset',
      program_source_imported: 'Geïmporteerd',
      program_switched_toast: 'Gewisseld naar {name}.',
      program_delete_title: 'Programma verwijderen?',
      program_delete_msg: '“{name}” verwijderen uit je opgeslagen programma’s?',
      program_deleted_toast: 'Programma verwijderd.',
      program_sheet_profile_title: 'Trainingsweek & herstelprofiel aanpassen',

      // Validation Errors
      val_err_empty_json: 'JSON-invoer is leeg.',
      val_err_invalid_json: 'Ongeldige JSON-syntax ({msg}).',
      val_err_must_be_object: 'moet een JSON-object zijn.',
      val_err_must_be_array: 'moet een lijst (array) zijn.',
      val_err_nonempty_array: 'moet een niet-lege lijst zijn.',
      val_err_must_be_string: 'moet tekst zijn.',
      val_err_required_string: 'moet een niet-lege tekst zijn.',
      val_err_must_be_boolean: 'moet true of false zijn.',
      val_err_must_be_int: 'moet een geheel getal zijn.',
      val_err_positive_int: 'moet een geheel getal >= 1 zijn.',
      val_err_nonneg_int: 'moet een geheel getal >= 0 zijn.',
      val_err_invalid_format: 'moet exact "{format}" zijn.',
      val_err_invalid_version: 'moet exact het getal {version} zijn.',
      val_err_name_too_long: 'mag maximaal 60 tekens bevatten.',
      val_err_rest_days_range: 'moet een geheel getal tussen 0 en 6 zijn.',
      val_err_pair_tuple: 'moet een lijst van 2 niet-lege teksten zijn.',
      val_err_duplicate_id: 'dubbele id "{id}".',
      val_err_week_out_of_range: 'week {week} valt buiten durationWeeks ({max}).',
      val_err_sessions_required: 'moet een niet-lege lijst van sessies zijn.',
      val_err_invalid_session_type: 'moet een van de volgende zijn: {types}.',
      val_err_day_range: 'moet een geheel getal tussen 0 (Ma) en 6 (Zo) zijn.',
      val_err_main_required: 'een krachtsessie vereist een niet-lege main-lijst.',
      val_err_missing_rep_or_duration: 'mist repMin of durationSec.',
      val_err_repmax_without_repmin: 'repMax vereist repMin.',
      val_err_repmax_lt_repmin: 'repMax moet >= repMin zijn.',
      val_err_invalid_variant: 'moet een van de volgende zijn: {variants}.',
      val_err_unknown_session: 'verwijst naar onbekende sessie-id "{id}".'
    }
  };

  let activeLanguage = 'nl';

  function getAppLanguage() {
    return activeLanguage === 'en' ? 'en' : 'nl';
  }

  function setAppLanguage(lang) {
    activeLanguage = lang === 'en' ? 'en' : 'nl';
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = activeLanguage;
    }
    return activeLanguage;
  }

  function t(key, params) {
    const langDict = I18N_DICT[activeLanguage] || I18N_DICT.nl;
    let text = Object.prototype.hasOwnProperty.call(langDict, key)
      ? langDict[key]
      : (Object.prototype.hasOwnProperty.call(I18N_DICT.en, key) ? I18N_DICT.en[key] : key);

    if (params && typeof params === 'object') {
      Object.keys(params).forEach((paramKey) => {
        text = text.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), String(params[paramKey]));
      });
    }
    return text;
  }

  function applyTranslations(root) {
    const scope = root || (typeof document !== 'undefined' ? document : null);
    if (!scope || typeof scope.querySelectorAll !== 'function') return;

    scope.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (key) el.textContent = t(key);
    });
    scope.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const key = el.getAttribute('data-i18n-placeholder');
      if (key) el.setAttribute('placeholder', t(key));
    });
    scope.querySelectorAll('[data-i18n-title]').forEach((el) => {
      const key = el.getAttribute('data-i18n-title');
      if (key) el.setAttribute('title', t(key));
    });
    scope.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
      const key = el.getAttribute('data-i18n-aria-label');
      if (key) el.setAttribute('aria-label', t(key));
    });
  }

  if (rootScope) {
    rootScope.I18N_DICT = I18N_DICT;
    rootScope.setAppLanguage = setAppLanguage;
    rootScope.getAppLanguage = getAppLanguage;
    rootScope.t = t;
    rootScope.applyTranslations = applyTranslations;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { I18N_DICT, setAppLanguage, getAppLanguage, t, applyTranslations };
  }
})(typeof window !== 'undefined' ? window : globalThis);
