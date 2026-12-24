/**
 * Training Planner PWA - Workout Engine (Phase 3)
 * Pure deterministic logic (zero DOM dependencies). Works in browser and Node.js.
 */
(function (rootScope) {
  'use strict';

  function round1(num) {
    return Math.round(num * 10) / 10;
  }

  function normalizeExerciseKey(name) {
    return String(name || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
  }

  function toFiniteNumber(val) {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }

  function sortLogsNewestFirst(logs) {
    if (!Array.isArray(logs)) return [];
    return logs.slice().sort((a, b) => {
      const aTime = a?.completedAt ? Date.parse(a.completedAt) : 0;
      const bTime = b?.completedAt ? Date.parse(b.completedAt) : 0;
      if (bTime !== aTime) return bTime - aTime;
      const aDate = String(a?.dateKey || '');
      const bDate = String(b?.dateKey || '');
      return bDate.localeCompare(aDate);
    });
  }

  function findHistoricalExerciseEntries(exerciseKey, logs) {
    const sorted = sortLogsNewestFirst(logs);
    const matches = [];
    sorted.forEach((log) => {
      if (!log || log.kind !== 'session' || log.sessionType !== 'strength') return;
      const list = log.details?.exercises;
      if (!Array.isArray(list)) return;
      list.forEach((item) => {
        if (!item) return;
        const key = item.exerciseKey ? normalizeExerciseKey(item.exerciseKey) : normalizeExerciseKey(item.name);
        if (key !== exerciseKey) return;
        const sets = Array.isArray(item.sets) ? item.sets : [];
        const doneSets = sets.filter((s) => s && s.done);
        if (doneSets.length > 0) {
          matches.push({ log, item, doneSets });
        }
      });
    });
    return matches;
  }

  function evaluateReadyToIncrease(targetSets, repMin, repMax, durationSec, doneSets, effort) {
    const needed = Number.isInteger(targetSets) && targetSets >= 1 ? targetSets : 1;
    if (!Array.isArray(doneSets) || doneSets.length < needed) return false;

    if (Number.isInteger(durationSec) && durationSec > 0) {
      return doneSets.every((s) => {
        const d = toFiniteNumber(s.durationSec);
        return d !== null && d >= durationSec;
      }) && effort === 'easy';
    }

    const targetReps = Number.isInteger(repMax) && repMax > 0
      ? repMax
      : (Number.isInteger(repMin) && repMin > 0 ? repMin : null);
    if (targetReps === null) return false;

    return doneSets.every((s) => {
      const r = toFiniteNumber(s.reps);
      return r !== null && r >= targetReps;
    }) && (effort === 'good' || effort === 'easy');
  }

  function getExerciseProgressionContext(exercise, logs) {
    const targetSets = Number.isInteger(exercise?.sets) && exercise.sets >= 1 ? exercise.sets : 1;
    const repMin = Number.isInteger(exercise?.repMin) && exercise.repMin >= 1 ? exercise.repMin : null;
    const repMax = Number.isInteger(exercise?.repMax) && exercise.repMax >= 1 ? exercise.repMax : null;
    const durationSec = Number.isInteger(exercise?.durationSec) && exercise.durationSec >= 1 ? exercise.durationSec : null;
    const isDuration = durationSec !== null;
    const key = normalizeExerciseKey(exercise?.exercise || exercise?.name || '');

    const history = key ? findHistoricalExerciseEntries(key, logs) : [];

    if (history.length === 0) {
      const prefillSets = [];
      for (let i = 0; i < targetSets; i += 1) {
        prefillSets.push({
          weight: null,
          reps: isDuration ? null : repMin,
          durationSec: isDuration ? durationSec : null,
          done: false
        });
      }
      return {
        exerciseKey: key,
        hintKind: 'calibration',
        readyToIncrease: false,
        lastEntry: null,
        summary: null,
        prefillSets
      };
    }

    const latest = history[0];
    const doneSets = latest.doneSets;
    const effort = latest.item.effort || null;
    const fallbackSet = doneSets[doneSets.length - 1];

    // Prefill EXACTLY with last used weight (NEVER force +2.5 kg!)
    const prefillSets = [];
    for (let i = 0; i < targetSets; i += 1) {
      const src = doneSets[i] || fallbackSet;
      const w = toFiniteNumber(src?.weight);
      const r = toFiniteNumber(src?.reps);
      const d = toFiniteNumber(src?.durationSec);
      prefillSets.push({
        weight: w,
        reps: isDuration ? null : (r !== null ? r : repMin),
        durationSec: isDuration ? (d !== null ? d : durationSec) : null,
        done: false
      });
    }

    const weights = doneSets.map((s) => toFiniteNumber(s.weight)).filter((v) => v !== null);
    const refWeight = weights.length > 0 ? Math.max(...weights) : null;
    const repsList = doneSets.map((s) => toFiniteNumber(s.reps)).filter((v) => v !== null);
    const durationsList = doneSets.map((s) => toFiniteNumber(s.durationSec)).filter((v) => v !== null);

    const readyToIncrease = evaluateReadyToIncrease(targetSets, repMin, repMax, durationSec, doneSets, effort);

    const summary = {
      setsCount: doneSets.length,
      weight: refWeight,
      effort,
      isDuration,
      minReps: repsList.length > 0 ? Math.min(...repsList) : null,
      maxReps: repsList.length > 0 ? Math.max(...repsList) : null,
      repsList,
      durationSec: durationsList.length > 0 ? Math.min(...durationsList) : durationSec,
      durationsList
    };

    return {
      exerciseKey: key,
      hintKind: readyToIncrease ? 'ready-to-increase' : 'reference',
      readyToIncrease,
      lastEntry: {
        dateKey: latest.log.dateKey,
        completedAt: latest.log.completedAt,
        sets: doneSets,
        effort,
        note: latest.item.note || ''
      },
      summary,
      prefillSets
    };
  }

  function formatPaceMmSs(secPerKm) {
    const rounded = Math.max(1, Math.round(secPerKm));
    const mins = Math.floor(rounded / 60);
    const secs = rounded % 60;
    return `${mins}:${String(secs).padStart(2, '0')} /km`;
  }

  function computePace(durationMin, distanceKm, variant, lang) {
    if (variant === 'bag') return null;
    const dur = toFiniteNumber(durationMin);
    const dist = toFiniteNumber(distanceKm);
    if (dur === null || dur <= 0 || dist === null || dist <= 0) return null;

    if (variant === 'bike') {
      const speedKmh = round1(dist / (dur / 60));
      const isEn = lang === 'en';
      const valText = isEn ? speedKmh.toFixed(1) : speedKmh.toFixed(1).replace('.', ',');
      const unit = isEn ? 'km/h' : 'km/u';
      return {
        mode: 'speed',
        speedKmh,
        paceSecPerKm: null,
        formatted: `${valText} ${unit}`
      };
    }

    const paceSecPerKm = Math.round((dur * 60) / dist);
    return {
      mode: 'pace',
      paceSecPerKm,
      speedKmh: null,
      formatted: formatPaceMmSs(paceSecPerKm)
    };
  }

  function buildCompletionSummary(newLog, previousLogs, programEntry, pacingAfter) {
    const prevList = Array.isArray(previousLogs) ? previousLogs : [];
    const weekInfo = {
      weekDone: pacingAfter?.completedSessions ?? 0,
      weekTotal: pacingAfter?.totalWeeklyTarget ?? 0,
      currentWeek: programEntry?.program?.durationWeeks > 0 ? (programEntry?.currentWeek || 1) : null,
      durationWeeks: programEntry?.program?.durationWeeks || 0
    };

    if (newLog?.sessionType === 'strength') {
      const exercises = Array.isArray(newLog.details?.exercises) ? newLog.details.exercises : [];
      const priorStrengthLogs = prevList.filter(
        (l) => l && l.kind === 'session' && l.sessionType === 'strength' && l.id !== newLog.id && Array.isArray(l.details?.exercises)
      );
      const isFirstBaseline = priorStrengthLogs.length === 0;

      let completedExercises = 0;
      let completedSets = 0;
      let totalSets = 0;
      const newPrs = [];
      const nextTimeUp = [];

      exercises.forEach((ex) => {
        const sets = Array.isArray(ex.sets) ? ex.sets : [];
        const doneSets = sets.filter((s) => s && s.done);
        totalSets += sets.length;
        completedSets += doneSets.length;
        if (doneSets.length === 0) return;
        completedExercises += 1;

        const key = ex.exerciseKey ? normalizeExerciseKey(ex.exerciseKey) : normalizeExerciseKey(ex.name);
        const todayWeights = doneSets.map((s) => toFiniteNumber(s.weight)).filter((v) => v !== null && v > 0);
        if (!isFirstBaseline && todayWeights.length > 0 && key) {
          const todayMax = Math.max(...todayWeights);
          const histEntries = findHistoricalExerciseEntries(key, priorStrengthLogs);
          const priorWeights = [];
          histEntries.forEach((h) => {
            h.doneSets.forEach((s) => {
              const w = toFiniteNumber(s.weight);
              if (w !== null && w > 0) priorWeights.push(w);
            });
          });
          if (priorWeights.length > 0) {
            const priorMax = Math.max(...priorWeights);
            if (todayMax > priorMax) {
              newPrs.push({
                exerciseKey: key,
                name: ex.name,
                weight: todayMax,
                previousWeight: priorMax,
                diff: round1(todayMax - priorMax)
              });
            }
          }
        }

        const ready = evaluateReadyToIncrease(
          ex.targetSets,
          ex.repMin,
          ex.repMax,
          ex.durationSec,
          doneSets,
          ex.effort
        );
        if (ready) {
          nextTimeUp.push({
            exerciseKey: key,
            name: ex.name
          });
        }
      });

      return {
        kind: 'strength',
        title: newLog.title,
        completedExercises,
        completedSets,
        totalSets,
        isFirstBaseline,
        newPrs,
        nextTimeUp,
        ...weekInfo
      };
    }

    // Cardio / Intervals summary
    const details = newLog?.details || {};
    const variant = details.variant || 'other';
    const sortedPrev = sortLogsNewestFirst(prevList).filter(
      (l) => l && l.kind === 'session' && l.id !== newLog?.id && l.sessionId === newLog?.sessionId && l.details?.variant === variant
    );
    const prevSame = sortedPrev[0] || null;

    let comparison = null;
    if (prevSame) {
      const pd = prevSame.details || {};
      const fasterPaceSec = (typeof details.paceSecPerKm === 'number' && typeof pd.paceSecPerKm === 'number')
        ? (pd.paceSecPerKm - details.paceSecPerKm)
        : null;
      const fasterSpeedKmh = (typeof details.speedKmh === 'number' && typeof pd.speedKmh === 'number')
        ? round1(details.speedKmh - pd.speedKmh)
        : null;
      const lowerRpe = (typeof newLog.rpe === 'number' && typeof prevSame.rpe === 'number' && (details.durationMin || 0) >= (pd.durationMin || 0))
        ? (prevSame.rpe - newLog.rpe)
        : null;

      comparison = {
        hasPrevious: true,
        previousDurationMin: pd.durationMin || null,
        previousPaceFormatted: pd.paceFormatted || null,
        previousRpe: prevSame.rpe || null,
        fasterPaceSec: fasterPaceSec !== null && fasterPaceSec > 0 ? fasterPaceSec : null,
        fasterSpeedKmh: fasterSpeedKmh !== null && fasterSpeedKmh > 0 ? fasterSpeedKmh : null,
        lowerRpe: lowerRpe !== null && lowerRpe > 0 ? lowerRpe : null
      };
    }

    return {
      kind: newLog?.sessionType === 'intervals' ? 'intervals' : 'cardio',
      title: newLog?.title || '',
      variant,
      durationMin: details.durationMin || null,
      distanceKm: details.distanceKm || null,
      paceFormatted: details.paceFormatted || null,
      avgHr: details.avgHr || null,
      rpe: newLog?.rpe || null,
      comparison,
      ...weekInfo
    };
  }

  const WorkoutEngine = {
    normalizeExerciseKey,
    getExerciseProgressionContext,
    computePace,
    buildCompletionSummary
  };

  if (rootScope) {
    rootScope.WorkoutEngine = WorkoutEngine;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = WorkoutEngine;
  }
})(typeof window !== 'undefined' ? window : globalThis);
