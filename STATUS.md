# Feature Audit (`STATUS.md`)

Generated: 2026-11-18  
Repository: `C:\Users\daanb\.gemini\antigravity\scratch\training-planner-pwa`

## Feature Status Table

| # | Feature | Status | Evidence (file + function or element id) | Note |
|---|---|---|---|---|
| 1 | Plan screen: header, week strip with week navigation, 3-day/2-day switch, day content opens in the correct place for every day (no left shift) | done | `index.html` (`#view-plan`, `#day-strip-container`, `#btn-prev-week`, `#btn-next-week`, `#btn-variant-3day`, `#btn-variant-2day`, `#session-container`); `app.js` (`renderDayStrip`, `scrollDayStripToSelected`, `selectDay`, `renderSessionView`); `styles.css` (`.day-strip-wrapper`, `.main-viewport`, `.view-content`) | `scrollDayStripToSelected()` scrolls only `#day-strip-container` horizontally via `strip.scrollTo()`, preventing viewport left-shift. |
| 2 | Warm-up/cooldown stay open when ticking items | done | `app.js` (`renderStrengthSession` lines 989–1009, 1133–1150, 1185–1236; `state.uiOpen[sessionId].warmup`, `state.uiOpen[sessionId].cooldown`) | Strength warm-up and cooldown checkboxes update DOM in place without re-rendering, and open state persists in `state.uiOpen`. (Cardio mobility checklist calls `renderSessionView()`, though its row is always rendered with `.open`.) |
| 3 | Template main-exercise rows: name, `sets × reps · rest`, no horizontal scrolling, row sheet with Move up/down/Delete, swipe delete | partial | `index.html` (`#sheet-edit-template-exercise` lines 294–368); `styles.css` (`.editor-row` grid lines 1236–1255); `app.js` (`renderTemplateEditorSections` lines 1761–1811, `bindTemplateEditorEvents` lines 1813–1939) | Bottom sheet `#sheet-edit-template-exercise` markup exists in `index.html`, but `app.js` never wires or opens it; `renderTemplateEditorSections()` still renders inline input rows (`data-edit-main-name`/`sets`/`reps`/`rest`) with ▲/▼/✕ buttons instead of the 2-line `sets × reps · rest` row, and swipe-to-delete is missing. |
| 4 | Mark as done on every session type (counts per type); Start workout on strength/cardio; completion sheet; Skip in "⋯" menu; Reopen/Undo | broken | `index.html` (`#sticky-finish-bar`, `#btn-finish-workout`, `#btn-undo-finish` lines 189–192; `#sheet-completion` lines 371–405; `#sheet-session-menu` `#menu-btn-skip`/`#menu-btn-reopen`/`#menu-btn-cancel` lines 408–416); `app.js` (`renderSessionView` lines 597–648, `startWorkout` line 676, `handleMarkAsDone` line 685, `undoFinishSession` line 709, `showCompletionSheet` line 719, `openSessionMenu` line 736, `renderMuayThaiSession` lines 787–814, `renderCardioSession` lines 882–930, `renderRestSession` lines 953–969); `styles.css` (`.sticky-finish-bar` `position: fixed` lines 2053–2067) | **Completion control counts:** Strength = **1** (`#sticky-finish-bar` fixed full-width bar); Muay Thai = **2** (`#sticky-finish-bar` fixed bar + inline `#btn-toggle-mt-done` button); Cardio = **2** (`#sticky-finish-bar` fixed bar + inline `#btn-toggle-cardio-done` button); Rest = **1** (inline `#btn-toggle-rest-done`; bar hidden). Old Muay Thai/Cardio buttons only toggle `log.completed` (not `log.status`), so `status` stays `'planned'`. "⋯" menu is broken: `openSessionMenu()` queries `#btn-menu-skip`/`#btn-menu-reopen` while HTML has `#menu-btn-skip`/`#menu-btn-reopen`/`#menu-btn-cancel`. `showCompletionSheet()` only sets title (stats/streak stay hardcoded placeholders). `Start workout` exists on planned strength & cardio. |
| 5 | Weight field: no "+2.5" hint, no ±2.5 steppers; last-time prefill; one weight for all sets; per-set override | done | `app.js` (`renderSessionView` lines 476–486; `renderStrengthSession` lines 1066–1085, 1166–1203) | Plain `.input-main-weight` with `kg` unit, no `+2.5` hint or steppers, prefills from `lib.lastWeightKg`, propagates to all sets on change, and supports per-set tap override (`[data-override-set]`). |
| 6 | Progress tab: streak, sessions this week / this month, 8-week dot grid, exercise list with counts and sparklines, detail chart, sample data load/remove | broken | `index.html` (`#view-progress`, `#overview-streak-count`, `#overview-week-count`, `#overview-month-count`, `#overview-consistency-grid`, `#overview-exercise-list`, `#progress-detail-view` lines 140–184; `#btn-load-sample-data`, `#btn-remove-sample-data` lines 280–283); `app.js` (`renderProgressView` lines 1961–2022, `calculateWeeklyStreak` lines 2024–2044, `drawMinimalSvgChart` lines 2046–2124) | `index.html` uses new `#overview-*` IDs, but `renderProgressView()` still queries old v1 IDs (`#progress-streak-label`, `#progress-total-label`, `#progress-exercise-list`) and returns early at line 1976 because `#progress-exercise-list` is `null`. As a result, This Week stays stuck at `0 / 0`, streak at `0`, This Month at `0`, 8-week grid and exercise list are empty. Sample data buttons in Settings have no JS handlers. |
| 7 | Settings: version line, credit line "Built by Daan Breugelmans with Antigravity", export/import data | done | `index.html` (`.app-version-tag` line 286, `.app-credit-tag` line 287, `#btn-export-backup` line 265, `#input-import-file` line 268); `app.js` (`APP_VERSION` line 11, lines 2289–2313); `storage.js` (`exportData`, `importData`) | Version line currently hardcoded to `Training Planner v2.3a` in `index.html` (`APP_VERSION = 'v2.3a'` in `app.js`). Credit line and backup export/import are present and wired. |
| 8 | Export for analysis: periods, formats (Markdown, CSV, JSON), Copy and Share/Download, context field | missing | Searched `index.html`, `app.js`, `storage.js`, `styles.css` — 0 matches for `Export for analysis` / `export-analysis` | Not implemented. |
| 9 | Templates tab with Sessions \| Week segmented control; `schedules` data model (3-day and 2-day); session editor with title, subtitle, duration, info note and day selectors; New session, Duplicate, Delete; "Just this week" toggle in the Move sheet | missing | `index.html` (`#view-templates` lines 86–137, `#sheet-reschedule` lines 224–234); `app.js` (`getWeekSchedule` line 264 reads `PLAN_DATA.weeklyPlans`, `renderTemplatesList` lines 1720–1724 hardcodes 7 IDs, `openRescheduleSheet` lines 1626–1700); `storage.js` (no `schedules`) | Not implemented. Weekly schedules and template IDs remain hardcoded. |
| 10 | Programs: `programs` and `activeProgramId` in storage; Programs row/sheet in Templates; import (file + paste) with validation messages; export program; "Download example file"; "Copy format instructions"; baseline vs current and "Reset to imported version" | missing | Searched entire repo — 0 matches for `programs`, `activeProgramId`, `training-planner-program` | Not implemented. |
| 11 | Program "Muay Thai + Strength v1": present in the code or data folder, imported/activated, `defaultVariant` 2-day, Strength C and Easy run present | missing | `data/` contains only `plan.js`; 0 matches for `Muay Thai + Strength v1` or `easy-run` | Not implemented. |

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
83bf029 fix syntax error
308bd6f Bug fixes + import, export...
8354c59 Edit 4: bug fixes van edit 3
296fc0f Edit 3: bug en andere fixes
dbfb9a6 meer flexibiliteit, redesign en sommige functies geswapped
9b3a918 Initial version
```

**"phase N done" commits present:** None (0 commits matching `"phase N done"`).
