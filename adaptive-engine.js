/**
 * Training Planner PWA - Adaptive "Next Up" Engine (Phase 2)
 * Pure deterministic logic (zero DOM dependencies). Works in browser and Node.js.
 */
(function (rootScope) {
  'use strict';

  const HEAVY_TAGS = new Set(['full-body', 'lower', 'intervals-hard']);
  const SPLIT_TAGS = ['push', 'pull', 'lower'];

  function getProgramSchema() {
    if (rootScope && rootScope.ProgramSchema) return rootScope.ProgramSchema;
    if (typeof require === 'function') {
      try {
        return require('./program-schema.js');
      } catch (err) {
        return null;
      }
    }
    return null;
  }

  /* ==========================================================================
     Local Date & ISO Week Helpers (Monday = 0 ... Sunday = 6)
     ========================================================================== */
  function toLocalDate(dateInput) {
    if (dateInput instanceof Date) {
      return new Date(dateInput.getFullYear(), dateInput.getMonth(), dateInput.getDate());
    }
    const parsed = new Date(dateInput);
    return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  }

  function shiftLocalDays(dateInput, deltaDays) {
    const d = toLocalDate(dateInput);
    d.setDate(d.getDate() + deltaDays);
    return d;
  }

  function toLocalDateKey(dateInput) {
    const d = toLocalDate(dateInput);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function getIsoDayIndex(dateInput) {
    const d = toLocalDate(dateInput);
    return (d.getDay() + 6) % 7; // Monday = 0 ... Sunday = 6
  }

  function getIsoWeekString(dateInput) {
    const d = toLocalDate(dateInput);
    const dayNum = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - dayNum + 3); // ISO Thursday
    const isoYear = d.getFullYear();
    const firstThu = new Date(isoYear, 0, 4);
    const firstThuDay = (firstThu.getDay() + 6) % 7;
    firstThu.setDate(firstThu.getDate() - firstThuDay + 3);
    const weekNum = 1 + Math.round((d.getTime() - firstThu.getTime()) / (7 * 86400000));
    return `${isoYear}-W${String(weekNum).padStart(2, '0')}`;
  }

  function getIsoWeekDates(dateInput) {
    const d = toLocalDate(dateInput);
    const isoDay = getIsoDayIndex(d);
    const monday = shiftLocalDays(d, -isoDay);
    const out = [];
    for (let i = 0; i < 7; i += 1) {
      const cur = shiftLocalDays(monday, i);
      out.push({
        date: cur,
        dateKey: toLocalDateKey(cur),
        isoDay: i
      });
    }
    return out;
  }

  /* ==========================================================================
     Effective Day Type Resolution
     ========================================================================== */
  function getEffectiveDayType(dateInput, state) {
    const date = toLocalDate(dateInput);
    const dateKey = toLocalDateKey(date);
    const isoWeek = getIsoWeekString(date);
    const isoDay = getIsoDayIndex(date);
    const profile = state?.profile || {};
    const weekOv = state?.weekOverrides?.[isoWeek] || null;

    if (weekOv?.restWeek === true) {
      return { type: 'blocked', label: null, isOverridden: true, source: 'week-flag' };
    }

    const fixedList = Array.isArray(profile.fixedSportDays) ? profile.fixedSportDays : [];
    const fixedMatch = fixedList.find((item) => item && item.day === isoDay) || null;
    const defaultClubLabel = fixedMatch?.label || fixedList[0]?.label || 'Club';

    const dayOv = weekOv?.days?.[dateKey];
    if (dayOv === 'free' || dayOv === 'blocked' || dayOv === 'club') {
      return {
        type: dayOv,
        label: dayOv === 'club' ? defaultClubLabel : null,
        isOverridden: true,
        source: 'day-override'
      };
    }

    if (fixedMatch) {
      if (weekOv?.noClub === true) {
        return { type: 'free', label: null, isOverridden: true, source: 'week-flag' };
      }
      return {
        type: 'club',
        label: fixedMatch.label || 'Club',
        isOverridden: false,
        source: 'profile'
      };
    }

    const blockedDays = Array.isArray(profile.blockedDays) ? profile.blockedDays : [];
    if (blockedDays.includes(isoDay)) {
      return { type: 'blocked', label: null, isOverridden: false, source: 'profile' };
    }

    return { type: 'free', label: null, isOverridden: false, source: 'profile' };
  }

  function hasActiveWeekOverride(isoWeek, state) {
    const ov = state?.weekOverrides?.[isoWeek];
    if (!ov) return false;
    return Boolean(ov.noClub || ov.restWeek || (ov.days && Object.keys(ov.days).length > 0));
  }

  /* ==========================================================================
     Heavy Session & Non-Adjacent Day Helpers
     ========================================================================== */
  function isHeavySession(session, recoveryProfile) {
    if (!session) return false;
    const tags = Array.isArray(session.loadTags) ? session.loadTags : [];
    if (tags.some((t) => HEAVY_TAGS.has(t))) return true;
    if (recoveryProfile !== 'high-volume-split' && session.type === 'strength') return true;
    return false;
  }

  function computeMaxNonAdjacentDays(sortedDayIndices) {
    let count = 0;
    let lastPicked = -99;
    sortedDayIndices.forEach((dayIdx) => {
      if (dayIdx >= lastPicked + 2) {
        count += 1;
        lastPicked = dayIdx;
      }
    });
    return count;
  }

  function pairsConflict(tagsA, tagsB, avoidPairs) {
    if (!Array.isArray(avoidPairs) || avoidPairs.length === 0) return false;
    const setA = new Set(tagsA);
    const setB = new Set(tagsB);
    let hits = 0;
    avoidPairs.forEach((pair) => {
      if (!Array.isArray(pair) || pair.length !== 2) return;
      const [a, b] = pair;
      if ((setA.has(a) && setB.has(b)) || (setA.has(b) && setB.has(a))) {
        hits += 1;
      }
    });
    return hits;
  }

  /* ==========================================================================
     Week Pacing Calculation
     ========================================================================== */
  function computeWeekPacing(state, programEntry, nowDate) {
    const now = toLocalDate(nowDate || new Date());
    const todayKey = toLocalDateKey(now);
    const isoWeek = getIsoWeekString(now);
    const todayIsoDay = getIsoDayIndex(now);
    const weekDates = getIsoWeekDates(now);
    const weekOv = state?.weekOverrides?.[isoWeek] || null;
    const isRestWeek = Boolean(weekOv?.restWeek);
    const recoveryProfile = state?.profile?.recoveryProfile || 'balanced';
    const logs = Array.isArray(state?.logs) ? state.logs : [];
    const program = programEntry?.program || null;
    const programId = programEntry?.id || null;
    const sessions = Array.isArray(program?.sessions) ? program.sessions : [];

    const weekSessionLogs = logs.filter(
      (l) => l && l.kind === 'session' && l.isoWeek === isoWeek && (!programId || l.programId === programId)
    );
    const loggedSessionToday = weekSessionLogs.some((l) => l.dateKey === todayKey);

    let totalWeeklyTarget = 0;
    let completedSessions = 0;
    let openSessions = 0;
    let heavyOpenCount = 0;
    const perSession = [];
    const openInstances = [];

    sessions.forEach((sess, orderIdx) => {
      const target = Number.isInteger(sess.weeklyTarget) && sess.weeklyTarget > 0 ? sess.weeklyTarget : 1;
      const completedCount = weekSessionLogs.filter((l) => l.sessionId === sess.id).length;
      const cappedCompleted = Math.min(completedCount, target);
      const remaining = Math.max(0, target - completedCount);

      totalWeeklyTarget += target;
      completedSessions += cappedCompleted;
      openSessions += remaining;

      if (remaining > 0 && isHeavySession(sess, recoveryProfile)) {
        heavyOpenCount += remaining;
      }

      perSession.push({
        session: sess,
        orderIdx,
        weeklyTarget: target,
        completedCount,
        remaining
      });

      for (let r = 0; r < remaining; r += 1) {
        openInstances.push({
          id: sess.id,
          title: sess.title,
          priority: Number.isInteger(sess.priority) ? sess.priority : 1,
          orderIdx,
          session: sess
        });
      }
    });

    const freeDayIndicesLeft = [];
    weekDates.forEach((d) => {
      if (d.isoDay < todayIsoDay) return;
      if (d.dateKey === todayKey && loggedSessionToday) return;
      const info = getEffectiveDayType(d.date, state);
      if (info.type === 'free') {
        freeDayIndicesLeft.push(d.isoDay);
      }
    });

    const freeDaysLeft = freeDayIndicesLeft.length;
    const slack = freeDaysLeft - openSessions;
    const maxNonAdjacentFreeDays = computeMaxNonAdjacentDays(freeDayIndicesLeft);
    const spreadTight = !isRestWeek && openSessions > 0 && heavyOpenCount >= 2 && heavyOpenCount > maxNonAdjacentFreeDays;

    let status = 'on-track';
    let dropCandidates = [];

    if (isRestWeek) {
      status = 'rest-week';
    } else if (openSessions === 0) {
      status = 'complete';
    } else if (slack < 0) {
      status = 'short';
      const shortfall = Math.abs(slack);
      dropCandidates = openInstances
        .slice()
        .sort((a, b) => {
          if (b.priority !== a.priority) return b.priority - a.priority; // higher number = lower priority
          return b.orderIdx - a.orderIdx;
        })
        .slice(0, shortfall)
        .map((item) => ({
          id: item.id,
          title: item.title,
          priority: item.priority
        }));
    } else if (slack === 0 || spreadTight) {
      status = 'tight';
    }

    return {
      isoWeek,
      totalWeeklyTarget,
      completedSessions,
      openSessions,
      freeDaysLeft,
      slack,
      heavyOpenCount,
      maxNonAdjacentFreeDays,
      spreadTight,
      isRestWeek,
      loggedSessionToday,
      status,
      dropCandidates,
      perSession
    };
  }

  /* ==========================================================================
     48-Hour Load Context Helper
     ========================================================================== */
  function collectDayLoad(dateInput, state) {
    const dateKey = toLocalDateKey(dateInput);
    const dayInfo = getEffectiveDayType(dateInput, state);
    const logs = Array.isArray(state?.logs) ? state.logs : [];

    const sessionLogs = logs.filter((l) => l && l.kind === 'session' && l.dateKey === dateKey);
    const clubLogs = logs.filter((l) => l && l.kind === 'club' && l.dateKey === dateKey);

    const sessionIds = new Set();
    const loadTags = new Set();
    let hadStrength = false;
    let hadIntervals = false;
    let hadClub = false;
    let maxClubRpe = null;

    sessionLogs.forEach((l) => {
      if (l.sessionId) sessionIds.add(l.sessionId);
      if (Array.isArray(l.loadTags)) {
        l.loadTags.forEach((t) => loadTags.add(t));
      }
      if (l.sessionType === 'strength') hadStrength = true;
      if (l.sessionType === 'intervals') hadIntervals = true;
    });

    if (dayInfo.type === 'club' || clubLogs.length > 0) {
      hadClub = true;
      loadTags.add('club-sport');
      clubLogs.forEach((l) => {
        if (typeof l.rpe === 'number' && (maxClubRpe === null || l.rpe > maxClubRpe)) {
          maxClubRpe = l.rpe;
        }
      });
    }

    const hadHeavyTag = Array.from(loadTags).some((t) => HEAVY_TAGS.has(t));
    const hadHeavy = hadHeavyTag || hadClub || hadStrength || hadIntervals;

    return {
      dateKey,
      dayInfo,
      sessionIds,
      loadTags: Array.from(loadTags),
      hadClub,
      maxClubRpe,
      hadStrength,
      hadIntervals,
      hadHeavy,
      hadAnyActivity: sessionLogs.length > 0 || hadClub
    };
  }

  /* ==========================================================================
     Adaptive Recommendation Engine
     ========================================================================== */
  function scoreSessionCandidate(item, ctx) {
    const {
      sess,
      remaining,
      orderIdx
    } = item;
    const {
      recoveryProfile,
      rules,
      todayIsoDay,
      yesterday,
      twoDaysAgo,
      pacing
    } = ctx;

    let score = 100;
    const tags = Array.isArray(sess.loadTags) ? sess.loadTags : [];
    const candidateHeavy = isHeavySession(sess, recoveryProfile);
    const isEasyAerobic = tags.includes('aerobic-easy') || (sess.type === 'cardio' && !candidateHeavy);
    const isHardIntervals = tags.includes('intervals-hard') || sess.type === 'intervals';
    const reasons = [];

    // Same session back-to-back
    if (rules.avoidConsecutiveSameSession !== false && yesterday.sessionIds.has(sess.id)) {
      score -= 60;
      reasons.push('avoided_repeat');
    }

    // Profile-specific consecutive recovery rules
    if (recoveryProfile === 'balanced') {
      const conflicts = pairsConflict(tags, yesterday.loadTags, rules.avoidConsecutivePairs);
      if (conflicts > 0) {
        score -= 45 * conflicts;
        reasons.push('pair_conflict');
      }
      if (yesterday.hadClub && yesterday.maxClubRpe !== null && yesterday.maxClubRpe >= 9) {
        if (isHardIntervals) {
          score -= 50;
          reasons.push('hard_club_avoid_intervals');
        } else if (isEasyAerobic) {
          score += 25;
          reasons.push('hard_club_prefer_easy');
        }
      }
    } else if (recoveryProfile === 'high-volume-split') {
      const overlap = SPLIT_TAGS.filter((t) => tags.includes(t) && yesterday.loadTags.includes(t));
      if (overlap.length > 0) {
        score -= 45 * overlap.length;
        reasons.push('split_overlap');
      }
      if (yesterday.hadClub && yesterday.maxClubRpe !== null && yesterday.maxClubRpe >= 9) {
        if (isHardIntervals) {
          score -= 50;
          reasons.push('hard_club_avoid_intervals');
        } else if (isEasyAerobic) {
          score += 25;
          reasons.push('hard_club_prefer_easy');
        }
      }
    } else if (recoveryProfile === 'recovery-first') {
      if (yesterday.hadHeavy) {
        if (candidateHeavy) {
          score -= 50;
          reasons.push('recovery_first_heavy');
        } else if (isEasyAerobic) {
          score += 20;
          reasons.push('recovery_first_easy');
        }
      }
    }

    // 48h spacing (two days ago)
    const heavyOverlapTwoDays = tags.some((t) => HEAVY_TAGS.has(t) && twoDaysAgo.loadTags.includes(t));
    if (heavyOverlapTwoDays) {
      score -= 15;
    }

    // Bonus for heavier session after a quiet/rest day
    if (!yesterday.hadHeavy && candidateHeavy) {
      score += 10;
      reasons.push('fresh_after_rest');
    } else if (yesterday.hadClub && !yesterday.maxClubRpe && sess.type === 'strength' && !reasons.includes('pair_conflict')) {
      reasons.push('after_club_strength');
    }

    // Soft preferredDays bonus (never overrides conflicts)
    if (Array.isArray(sess.preferredDays) && sess.preferredDays.includes(todayIsoDay)) {
      score += 12;
      reasons.push('preferred_day');
    }

    // Priority ONLY weighs in when slack < 0 (status === 'short')
    if (pacing.status === 'short') {
      const pr = Number.isInteger(sess.priority) && sess.priority >= 1 ? sess.priority : 1;
      score += (10 - Math.min(pr, 9)) * 12;
      reasons.push('short_priority');
    }

    return {
      session: sess,
      remaining,
      orderIdx,
      score,
      reasons,
      candidateHeavy
    };
  }

  function pickReasonKey(scoredWinner, yesterday, pacing, recoveryProfile) {
    if (scoredWinner.reasons.includes('hard_club_prefer_easy')) {
      return { reasonKey: 'today_reason_after_hard_club', reasonParams: {} };
    }
    if (pacing.status === 'short') {
      return { reasonKey: 'today_reason_short_priority', reasonParams: {} };
    }
    if (scoredWinner.reasons.includes('recovery_first_easy') || (recoveryProfile === 'balanced' && yesterday.hadHeavy && scoredWinner.session.type === 'cardio')) {
      return { reasonKey: 'today_reason_easy_after_heavy', reasonParams: {} };
    }
    if (yesterday.hadClub && scoredWinner.session.type === 'strength') {
      return { reasonKey: 'today_reason_after_club', reasonParams: {} };
    }
    if (scoredWinner.reasons.includes('fresh_after_rest')) {
      return { reasonKey: 'today_reason_fresh', reasonParams: {} };
    }
    if (scoredWinner.reasons.includes('preferred_day')) {
      return { reasonKey: 'today_reason_preferred', reasonParams: {} };
    }
    return { reasonKey: 'today_reason_balanced', reasonParams: {} };
  }

  function applyEffectiveSession(program, session, currentWeek) {
    if (!session) return null;
    const schema = getProgramSchema();
    if (schema && typeof schema.getEffectiveSessionForWeek === 'function') {
      return schema.getEffectiveSessionForWeek(program, session, currentWeek);
    }
    return session;
  }

  function recommendForToday(state, programEntry, nowDate) {
    const now = toLocalDate(nowDate || new Date());
    const dateKey = toLocalDateKey(now);
    const isoWeek = getIsoWeekString(now);
    const isoDay = getIsoDayIndex(now);
    const weekDates = getIsoWeekDates(now);
    const todayDayInfo = getEffectiveDayType(now, state);
    const logs = Array.isArray(state?.logs) ? state.logs : [];
    const program = programEntry?.program || null;
    const programId = programEntry?.id || null;
    const currentWeek = program?.durationWeeks > 0 ? (programEntry?.currentWeek || 1) : null;
    const recoveryProfile = state?.profile?.recoveryProfile || 'balanced';
    const rules = program?.rules || {};

    const weekDays = weekDates.map((d) => {
      const info = getEffectiveDayType(d.date, state);
      const hasSessionLog = logs.some((l) => l && l.kind === 'session' && l.dateKey === d.dateKey && (!programId || l.programId === programId));
      return {
        dateKey: d.dateKey,
        isoDay: d.isoDay,
        isToday: d.dateKey === dateKey,
        isPast: d.isoDay < isoDay,
        hasSessionLog,
        ...info
      };
    });

    const todayCompletedLogs = logs.filter(
      (l) => l && l.kind === 'session' && l.dateKey === dateKey && (!programId || l.programId === programId)
    );
    const todayClubLog = logs.find((l) => l && l.kind === 'club' && l.dateKey === dateKey) || null;

    const pacing = computeWeekPacing(state, programEntry, now);
    const hasOverride = hasActiveWeekOverride(isoWeek, state);

    // Micro-routines status
    const rawMicros = Array.isArray(program?.microRoutines) ? program.microRoutines : [];
    const microRoutines = rawMicros.map((routine) => {
      const weekMicroLogs = logs.filter(
        (l) => l && l.kind === 'micro' && l.isoWeek === isoWeek && l.sessionId === routine.id && (!programId || l.programId === programId)
      );
      const todayMicro = weekMicroLogs.find((l) => l.dateKey === dateKey) || null;
      return {
        routine,
        completedThisWeek: weekMicroLogs.length,
        weeklyTarget: Number.isInteger(routine.weeklyTarget) && routine.weeklyTarget > 0 ? routine.weeklyTarget : 1,
        doneToday: Boolean(todayMicro),
        todayLogId: todayMicro ? todayMicro.id : null
      };
    });

    // Open sessions pool (effective for current block week)
    const openItems = pacing.perSession.filter((item) => item.remaining > 0);
    const yesterday = collectDayLoad(shiftLocalDays(now, -1), state);
    const twoDaysAgo = collectDayLoad(shiftLocalDays(now, -2), state);

    const scored = openItems
      .map((item) => scoreSessionCandidate({
        sess: item.session,
        remaining: item.remaining,
        orderIdx: item.orderIdx
      }, {
        recoveryProfile,
        rules,
        todayIsoDay: isoDay,
        yesterday,
        twoDaysAgo,
        pacing
      }))
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        if (b.remaining !== a.remaining) return b.remaining - a.remaining;
        return a.orderIdx - b.orderIdx;
      });

    const effectiveScored = scored.map((item) => ({
      ...item,
      effectiveSession: applyEffectiveSession(program, item.session, currentWeek)
    }));

    let recommendation;
    let alternatives = effectiveScored.map((item) => item.effectiveSession);

    if (pacing.isRestWeek) {
      recommendation = {
        kind: 'rest-week',
        session: null,
        reasonKey: 'today_reason_rest_week',
        reasonParams: {}
      };
      alternatives = [];
    } else if (todayCompletedLogs.length > 0) {
      recommendation = {
        kind: 'already-trained',
        session: null,
        reasonKey: 'today_reason_already_trained',
        reasonParams: {}
      };
    } else if (todayDayInfo.type === 'club') {
      recommendation = {
        kind: 'club-day',
        session: null,
        clubLabel: todayDayInfo.label || 'Club',
        reasonKey: 'today_club_sub',
        reasonParams: {}
      };
    } else if (todayDayInfo.type === 'blocked') {
      recommendation = {
        kind: 'blocked-day',
        session: null,
        reasonKey: 'today_reason_blocked_day',
        reasonParams: {}
      };
    } else if (pacing.openSessions === 0) {
      recommendation = {
        kind: 'week-complete',
        session: null,
        reasonKey: 'today_reason_week_complete',
        reasonParams: {}
      };
      alternatives = [];
    } else {
      // Check minFullRestDaysPerWeek
      const minRest = Number.isInteger(rules.minFullRestDaysPerWeek) ? rules.minFullRestDaysPerWeek : 0;
      let forceRestForRule = false;
      if (minRest > 0) {
        let restDaysTaken = 0;
        let possibleRestDaysAfterToday = 0;
        weekDates.forEach((d) => {
          const info = getEffectiveDayType(d.date, state);
          const hasLog = logs.some((l) => l && l.kind === 'session' && l.dateKey === d.dateKey && (!programId || l.programId === programId));
          if (d.isoDay < isoDay) {
            if (!hasLog && info.type !== 'club') restDaysTaken += 1;
          } else if (d.isoDay > isoDay) {
            if (!hasLog && info.type !== 'club') possibleRestDaysAfterToday += 1;
          }
        });
        const missingRestDays = Math.max(0, minRest - restDaysTaken);
        if (missingRestDays > 0 && possibleRestDaysAfterToday < missingRestDays) {
          forceRestForRule = true;
        }
      }

      const allOpenHeavy = effectiveScored.length > 0 && effectiveScored.every((s) => s.candidateHeavy);
      const recoveryFirstRest = recoveryProfile === 'recovery-first' && yesterday.hadHeavy && allOpenHeavy && pacing.slack >= 1;

      if (forceRestForRule) {
        recommendation = {
          kind: 'rest-day',
          session: null,
          reasonKey: 'today_reason_min_rest',
          reasonParams: { count: minRest }
        };
      } else if (recoveryFirstRest) {
        recommendation = {
          kind: 'rest-day',
          session: null,
          reasonKey: 'today_reason_recovery_first',
          reasonParams: {}
        };
      } else {
        const winner = effectiveScored[0];
        const reason = pickReasonKey(winner, yesterday, pacing, recoveryProfile);
        recommendation = {
          kind: 'session',
          session: winner.effectiveSession,
          score: winner.score,
          reasonKey: reason.reasonKey,
          reasonParams: reason.reasonParams
        };
        alternatives = effectiveScored.slice(1).map((item) => item.effectiveSession);
      }
    }

    return {
      dateKey,
      isoWeek,
      isoDay,
      todayDayInfo,
      hasWeekOverride: hasOverride,
      weekFlags: {
        noClub: Boolean(state?.weekOverrides?.[isoWeek]?.noClub),
        restWeek: Boolean(state?.weekOverrides?.[isoWeek]?.restWeek)
      },
      weekDays,
      pacing,
      todayCompletedLogs,
      todayClubLog,
      recommendation,
      alternatives,
      microRoutines,
      diagnostics: {
        yesterday,
        twoDaysAgo,
        scored: effectiveScored.map((s) => ({
          id: s.session.id,
          score: s.score,
          reasons: s.reasons
        }))
      }
    };
  }

  const AdaptiveEngine = {
    toLocalDateKey,
    getIsoWeekString,
    getIsoDayIndex,
    getIsoWeekDates,
    shiftLocalDays,
    getEffectiveDayType,
    hasActiveWeekOverride,
    computeWeekPacing,
    recommendForToday
  };

  if (rootScope) {
    rootScope.AdaptiveEngine = AdaptiveEngine;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AdaptiveEngine;
  }
})(typeof window !== 'undefined' ? window : globalThis);
