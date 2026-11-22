# Feature Audit (`STATUS.md`)

Updated: 2026-11-22  
Repository: `C:\Users\daanb\.gemini\antigravity\scratch\training-planner-pwa`

## Feature Status Table

| # | Feature | Status | Evidence (file + function or element id) | Note |
|---|---|---|---|---|
| 1 | Plan screen: header, week strip with week navigation, 3-day/2-day switch, day content opens in the correct place for every day (no left shift) | done | `index.html` (`#view-plan`, `#day-strip-container`, `#btn-prev-week`, `#btn-next-week`, `#btn-variant-3day`, `#btn-variant-2day`, `#session-container`); `app.js` (`renderDayStrip`, `selectDay`, `renderSessionView`); `styles.css` (`.day-strip`, `.main-viewport`, `.view-content`) | 7-column grid `.day-strip` (`grid-template-columns: repeat(7, minmax(0, 1fr))`) displays Mon–Sun simultaneously with no horizontal overflow or left-shift. |
| 2 | Warm-up/cooldown stay open when ticking items | done | `app.js` (`renderStrengthSession`, `renderCardioSession`, `renderChecklistSession`; `state.uiOpen[sessionId].warmup`, `state.uiOpen[sessionId].cooldown`) | All warm-up, cooldown, and checklist items update DOM in place without re-rendering or collapsing open accordions. |
| 3 | Template main-exercise rows: name, `sets × reps · rest`, no horizontal scrolling, row sheet with Move up/down/Delete, swipe delete | done | `index.html` (`#sheet-edit-template-exercise`); `styles.css` (`.template-exercise-row`, `.tpl-ex-info`, `.tpl-ex-name`, `.tpl-ex-summary`, `.tpl-ex-chevron`); `app.js` (`renderTemplateEditorSections`, `bindTemplateEditorEvents`, `openTemplateExerciseSheet`, `deleteMainExerciseWithUndo`) | Strength template exercises render as 2-line rows (`name` + `sets × reps · rest` summary), tap opens `#sheet-edit-template-exercise` with steppers and Move Up/Down/Delete, and swipe-left deletes with Undo toast. |
| 4 | Mark as done on every session type (counts per type); Start workout on strength/cardio; completion sheet; Skip in "⋯" menu; Reopen/Undo | done | `index.html` (`#session-start-slot`, `#session-complete-slot`, `#sheet-completion`, `#sheet-session-menu`); `app.js` (`renderSessionView`, `renderSessionCompletionFooter`, `startWorkout`, `handleMarkAsDone`, `completeSession`, `undoFinishSession`, `showCompletionSheet`, `openSessionMenu`); `styles.css` (`.session-complete-footer`, `.btn-session-complete`, `.btn-start-workout`) | **Completion control counts:** Strength = **1** (`#btn-session-complete` in-flow at bottom); Muay Thai = **1** (`#btn-session-complete`); Cardio = **1** (`#btn-session-complete`); Mobility/Other = **1** (`#btn-session-complete`); Rest = **0**. No fixed/sticky completion bars. `Start workout` (`#btn-start-workout`) shown on planned strength & cardio. Completion sheet computes live duration, sets, volume, and streak (plus Muay Thai RPE/note prompt). "⋯" menu supports Skip and Reopen. |
| 5 | Weight field: no "+2.5" hint, no ±2.5 steppers; last-time prefill; one weight for all sets; per-set override | done | `app.js` (`renderStrengthSession`, `.input-main-weight`, `[data-override-set]`) | Plain `.input-main-weight` with `kg` unit, prefills from `lib.lastWeightKg`, fills all sets, and supports per-set tap override. Collapsible `.exercise-note-line` stays hidden when empty until `+ Note` is tapped. |
| 6 | Progress tab: streak, sessions this week / this month, 8-week dot grid, exercise list with counts and sparklines, detail chart, sample data load/remove | done | `index.html` (`#view-progress`, `#overview-streak-count`, `#overview-week-count`, `#overview-month-count`, `#overview-consistency-grid`, `.consistency-legend`, `#overview-exercise-list`, `#progress-detail-view`, `#btn-load-sample-data`, `#btn-remove-sample-data`); `app.js` (`computeProgressStats`, `renderProgressView`, `renderConsistencyGrid8W`, `renderOverviewExerciseList`, `openExerciseDetail`, `loadSampleData`, `removeSampleData`, `window.selfTest`) | Single source of truth (`logs["<YYYY-MM-DD>\|<sessionId>"].status === "done"` in local time, Monday-start ISO week). 9-column 8-week consistency grid includes `M–S` weekday labels, visible indicators for all 7 days (`.dot-done`, `.dot-missed`, `.dot-planned`, `.dot-skipped`, `.dot-rest`), bold current week header, and legend. Sample data load/remove and `window.selfTest()` verified. |
| 7 | Settings: version line, credit line "Built by Daan Breugelmans with Antigravity", export/import data | done | `index.html` (`.app-version-tag`, `.app-credit-tag`, `#btn-export-backup`, `#input-import-file`); `app.js` (`APP_VERSION = 'v2.4'`); `storage.js` (`exportData`, `importData`) | Version line (`Training Planner v2.4`), credit line, and backup export/import (Merge & Replace preserving `programs`, `activeProgramId`, and `defaultVariant`) are present and wired. |
| 8 | Export for analysis: periods, formats (Markdown, CSV, JSON), Copy and Share/Download, context field | missing | Searched `index.html`, `app.js`, `storage.js`, `styles.css` — 0 matches for `Export for analysis` / `export-analysis` | Not implemented. |
| 9 | Templates tab with Sessions \| Week segmented control; `schedules` data model (3-day and 2-day); session editor with title, subtitle, duration, info note and day selectors; New session, Duplicate, Delete; "Just this week" toggle in the Move sheet | done | `index.html` (`#view-templates`, `#btn-tpl-mode-sessions`, `#btn-tpl-mode-week`, `#templates-week-view`, `#btn-default-split-3day`, `#btn-default-split-2day`, `#template-editor-view`, `#sheet-new-session`, `#sheet-editor-menu`, `#sheet-pick-day-session`, `#chk-reschedule-this-week`); `app.js` (`setTemplatesViewMode`, `renderTemplatesList`, `renderTemplatesWeekView`, `openPickDaySessionSheet`, `assignSessionDayInSchedule`, `openNewSessionSheet`, `openEditorMoreMenu`, `openRescheduleSheet`); `storage.js` (`schedules` in schema v3, `resetTemplate`, `resetWeekSchedule`) | Full plan editing from Templates: Sessions & Week views, "Set default split" toggle (`3-day` \| `2-day`), session metadata + day selectors with swap & Undo toast, `+ New session` (5 types), Duplicate/Reset/Delete in "⋯" menu, and "Just this week" toggle in Move sheet. |
| 10 | Programs: `programs` and `activeProgramId` in storage; Programs row/sheet in Templates; `+ New program` (blank or copy current); import (file + paste) with validation messages; export program; "Download example file"; "Copy format instructions"; baseline vs current and "Reset to imported version" | done | `index.html` (`#btn-open-programs`, `#sheet-programs`, `#btn-prog-new`, `#sheet-create-program`, `#sheet-import-program`); `storage.js` (`validateProgramJson`, `importProgram`, `createProgram`, `switchProgram`, `resetProgramToBaseline`, `renameProgram`, `deleteProgram`, `exportActiveProgramObject`, `getProgramFormatInstructionsText`); `app.js` (`openProgramsSheet`, `renderProgramsSheetList`, `openCreateProgramSheet`, `openImportProgramSheet`, `exportActiveProgram`, `downloadExampleProgramFile`, `copyProgramFormatInstructions`) | Multi-program support with `baseline` vs `current` separation, in-app `+ New program` creation (start from blank or copy current program), strict `training-planner-program` v1 validator, import/export, example file download, and format instructions copy. |
| 11 | Program "Muay Thai + Strength v1": present in the code or data folder, imported/activated, `defaultVariant` 2-day, Strength C and Easy run present | done | `data/programs/muaythai-strength-v1.json`; `sw.js` (`APP_SHELL_ASSETS`); `app.js` (`BUILTIN_EXAMPLE_PROGRAM`, `importBuiltinMuayThaiProgram`, `ensureBuiltinProgramOnStartup`) | Present at `data/programs/muaythai-strength-v1.json` (and precached in `sw.js`), imported via `StorageService.importProgram` with `defaultVariant: "2-day"`, `Strength A/B/C`, `Muay Thai 1/2`, `Easy run`, and `Rest / mobility` & `Light mobility`. |

---

## Syntax Check (`node --check` on every `.js` file)

```text
=== node --check app.js ===
exit code: 0
=== node --check storage.js ===
exit code: 0
=== node --check sw.js ===
exit code: 0
=== node --check data\plan.js ===
exit code: 0
```

---

## Git History (`git log --oneline -15`)

```text
959920e phase 3 done
4df06e2 phase 2 done
8c96758 phase 1 done
e4a642e Bug fixes ivm done knop en progressie
3fe752f step 3 done
a954d0a step 2 done
da3dfe9 step 1 done
83bf029 fix syntax error
308bd6f Bug fixes + import, export...
8354c59 Edit 4: bug fixes van edit 3
296fc0f Edit 3: bug en andere fixes
dbfb9a6 meer flexibiliteit, redesign en sommige functies geswapped
9b3a918 Initial version
```

**"phase N done" commits present:** `8c96758 phase 1 done`, `4df06e2 phase 2 done`, `959920e phase 3 done` (plus `da3dfe9 step 1 done`, `a954d0a step 2 done`, `3fe752f step 3 done`).
