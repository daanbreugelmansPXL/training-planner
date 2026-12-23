/**
 * Training Planner PWA - Program Schema v4 Validator, AI Prompt & Preset Catalog
 * Pure JavaScript (no DOM requirement). Works in browser and Node.js.
 */
(function (rootScope) {
  'use strict';

  const PROGRAM_FORMAT = 'training-planner-program';
  const PROGRAM_VERSION = 4;
  const VALID_SESSION_TYPES = ['strength', 'cardio', 'intervals'];
  const VALID_CARDIO_VARIANTS = ['run', 'bike', 'elliptical', 'bag', 'other'];

  const PRESET_CATALOG = [
    {
      id: 'full-body-3x',
      file: './data/examples/full-body-3x.json',
      categoryKey: 'preset_cat_strength',
      sessionsPerWeek: 3,
      durationWeeks: 0,
      isExample: false
    },
    {
      id: 'upper-lower-4x',
      file: './data/examples/upper-lower-4x.json',
      categoryKey: 'preset_cat_strength',
      sessionsPerWeek: 4,
      durationWeeks: 0,
      isExample: false
    },
    {
      id: 'ppl-6x',
      file: './data/examples/ppl-6x.json',
      categoryKey: 'preset_cat_high_volume',
      sessionsPerWeek: 6,
      durationWeeks: 0,
      isExample: false
    },
    {
      id: 'running-3x',
      file: './data/examples/running-3x.json',
      categoryKey: 'preset_cat_running',
      sessionsPerWeek: 3,
      durationWeeks: 8,
      isExample: false
    },
    {
      id: 'hybrid-4x',
      file: './data/examples/hybrid-4x.json',
      categoryKey: 'preset_cat_hybrid',
      sessionsPerWeek: 4,
      durationWeeks: 8,
      isExample: false
    },
    {
      id: 'muay-thai-sc-8w',
      file: './data/examples/muay-thai-sc-8w.json',
      categoryKey: 'preset_cat_combat',
      sessionsPerWeek: 4,
      durationWeeks: 8,
      isExample: true
    }
  ];

  function translate(key, params, fallback) {
    if (rootScope && typeof rootScope.t === 'function') {
      const val = rootScope.t(key, params);
      if (val && val !== key) return val;
    }
    let text = fallback || key;
    if (params && typeof params === 'object') {
      Object.keys(params).forEach((k) => {
        text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(params[k]));
      });
    }
    return text;
  }

  function isPlainObject(val) {
    return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
  }

  function isNonEmptyString(val) {
    return typeof val === 'string' && val.trim().length > 0;
  }

  function isInt(val) {
    return typeof val === 'number' && Number.isInteger(val);
  }

  function clone(val) {
    return JSON.parse(JSON.stringify(val));
  }

  function addError(errors, path, code, key, fallback, params) {
    const msg = translate(key, params, fallback);
    const fullMessage = path ? `${path}: ${msg}` : msg;
    errors.push({ path, code, message: fullMessage });
  }

  function validateStringArray(arr, path, errors) {
    if (arr === undefined) return [];
    if (!Array.isArray(arr)) {
      addError(errors, path, 'invalid_type', 'val_err_must_be_array', 'must be an array');
      return [];
    }
    const out = [];
    arr.forEach((item, idx) => {
      if (typeof item !== 'string') {
        addError(errors, `${path}[${idx}]`, 'invalid_type', 'val_err_must_be_string', 'must be a string');
      } else if (item.trim()) {
        out.push(item.trim());
      }
    });
    return out;
  }

  function validatePrepItemList(list, path, errors) {
    if (list === undefined) return [];
    if (!Array.isArray(list)) {
      addError(errors, path, 'invalid_type', 'val_err_must_be_array', 'must be an array');
      return [];
    }
    const out = [];
    list.forEach((item, idx) => {
      const itemPath = `${path}[${idx}]`;
      if (!isPlainObject(item)) {
        addError(errors, itemPath, 'invalid_type', 'val_err_must_be_object', 'must be an object');
        return;
      }
      if (!isNonEmptyString(item.name)) {
        addError(errors, `${itemPath}.name`, 'required', 'val_err_required_string', 'must be a non-empty string');
        return;
      }
      const clean = { name: item.name.trim() };

      if (item.sets !== undefined) {
        if (!isInt(item.sets) || item.sets < 1) {
          addError(errors, `${itemPath}.sets`, 'invalid_value', 'val_err_positive_int', 'must be an integer >= 1');
        } else {
          clean.sets = item.sets;
        }
      }
      if (item.reps !== undefined) {
        if (!isInt(item.reps) || item.reps < 1) {
          addError(errors, `${itemPath}.reps`, 'invalid_value', 'val_err_positive_int', 'must be an integer >= 1');
        } else {
          clean.reps = item.reps;
        }
      }
      if (item.durationSec !== undefined) {
        if (!isInt(item.durationSec) || item.durationSec < 1) {
          addError(errors, `${itemPath}.durationSec`, 'invalid_value', 'val_err_positive_int', 'must be an integer >= 1');
        } else {
          clean.durationSec = item.durationSec;
        }
      }
      if (item.perSide !== undefined) {
        if (typeof item.perSide !== 'boolean') {
          addError(errors, `${itemPath}.perSide`, 'invalid_type', 'val_err_must_be_boolean', 'must be a boolean');
        } else {
          clean.perSide = item.perSide;
        }
      }
      out.push(clean);
    });
    return out;
  }

  function validateStrengthExercise(ex, path, errors) {
    if (!isPlainObject(ex)) {
      addError(errors, path, 'invalid_type', 'val_err_must_be_object', 'must be an object');
      return null;
    }

    const clean = {};

    if (!isNonEmptyString(ex.exercise)) {
      addError(errors, `${path}.exercise`, 'required', 'val_err_required_string', 'must be a non-empty string');
    } else {
      clean.exercise = ex.exercise.trim();
    }

    if (!isInt(ex.sets) || ex.sets < 1) {
      addError(errors, `${path}.sets`, 'invalid_value', 'val_err_positive_int', 'must be an integer >= 1');
    } else {
      clean.sets = ex.sets;
    }

    const hasDuration = ex.durationSec !== undefined;
    const hasRepMin = ex.repMin !== undefined;
    const hasRepMax = ex.repMax !== undefined;

    if (!hasDuration && !hasRepMin) {
      addError(
        errors,
        path,
        'missing_target',
        'val_err_missing_rep_or_duration',
        'missing repMin or durationSec'
      );
    }

    if (hasDuration) {
      if (!isInt(ex.durationSec) || ex.durationSec < 1) {
        addError(errors, `${path}.durationSec`, 'invalid_value', 'val_err_positive_int', 'must be an integer >= 1');
      } else {
        clean.durationSec = ex.durationSec;
      }
    }

    if (hasRepMin) {
      if (!isInt(ex.repMin) || ex.repMin < 1) {
        addError(errors, `${path}.repMin`, 'invalid_value', 'val_err_positive_int', 'must be an integer >= 1');
      } else {
        clean.repMin = ex.repMin;
      }
    }

    if (hasRepMax) {
      if (!hasRepMin) {
        addError(errors, `${path}.repMax`, 'invalid_value', 'val_err_repmax_without_repmin', 'repMax requires repMin');
      } else if (!isInt(ex.repMax) || ex.repMax < 1) {
        addError(errors, `${path}.repMax`, 'invalid_value', 'val_err_positive_int', 'must be an integer >= 1');
      } else if (isInt(ex.repMin) && ex.repMax < ex.repMin) {
        addError(
          errors,
          `${path}.repMax`,
          'invalid_range',
          'val_err_repmax_lt_repmin',
          'repMax must be greater than or equal to repMin'
        );
      } else {
        clean.repMax = ex.repMax;
      }
    }

    if (ex.perSide !== undefined) {
      if (typeof ex.perSide !== 'boolean') {
        addError(errors, `${path}.perSide`, 'invalid_type', 'val_err_must_be_boolean', 'must be a boolean');
      } else {
        clean.perSide = ex.perSide;
      }
    }

    if (ex.restSec !== undefined) {
      if (!isInt(ex.restSec) || ex.restSec < 0) {
        addError(errors, `${path}.restSec`, 'invalid_value', 'val_err_nonneg_int', 'must be an integer >= 0');
      } else {
        clean.restSec = ex.restSec;
      }
    }

    if (ex.tempo !== undefined) {
      if (typeof ex.tempo !== 'string') {
        addError(errors, `${path}.tempo`, 'invalid_type', 'val_err_must_be_string', 'must be a string');
      } else if (ex.tempo.trim()) {
        clean.tempo = ex.tempo.trim();
      }
    }

    if (ex.tip !== undefined) {
      if (typeof ex.tip !== 'string') {
        addError(errors, `${path}.tip`, 'invalid_type', 'val_err_must_be_string', 'must be a string');
      } else if (ex.tip.trim()) {
        clean.tip = ex.tip.trim();
      }
    }

    if (ex.alternatives !== undefined) {
      clean.alternatives = validateStringArray(ex.alternatives, `${path}.alternatives`, errors);
    }

    return clean;
  }

  function validateProgramV4(input) {
    const errors = [];
    let raw = input;

    if (typeof input === 'string') {
      const trimmed = input.trim();
      if (!trimmed) {
        addError(errors, '', 'empty_json', 'val_err_empty_json', 'JSON input is empty');
        return { valid: false, errors, program: null };
      }
      try {
        raw = JSON.parse(trimmed);
      } catch (err) {
        addError(
          errors,
          '',
          'invalid_json',
          'val_err_invalid_json',
          'Invalid JSON syntax ({msg})',
          { msg: err.message }
        );
        return { valid: false, errors, program: null };
      }
    }

    if (!isPlainObject(raw)) {
      addError(errors, '', 'invalid_root', 'val_err_must_be_object', 'must be a JSON object');
      return { valid: false, errors, program: null };
    }

    // Format & Version
    if (raw.format !== PROGRAM_FORMAT) {
      addError(
        errors,
        'format',
        'invalid_format',
        'val_err_invalid_format',
        `must be "${PROGRAM_FORMAT}"`,
        { format: PROGRAM_FORMAT }
      );
    }
    if (raw.version !== PROGRAM_VERSION) {
      addError(
        errors,
        'version',
        'invalid_version',
        'val_err_invalid_version',
        `must be exact number ${PROGRAM_VERSION}`,
        { version: PROGRAM_VERSION }
      );
    }

    // Name & Description
    let name = '';
    if (!isNonEmptyString(raw.name)) {
      addError(errors, 'name', 'required', 'val_err_required_string', 'must be a non-empty string');
    } else {
      name = raw.name.trim();
      if (name.length > 60) {
        addError(errors, 'name', 'max_length', 'val_err_name_too_long', 'must be at most 60 characters');
      }
    }

    let description = '';
    if (raw.description !== undefined) {
      if (typeof raw.description !== 'string') {
        addError(errors, 'description', 'invalid_type', 'val_err_must_be_string', 'must be a string');
      } else {
        description = raw.description.trim();
      }
    }

    // Duration Weeks
    let durationWeeks = 0;
    if (raw.durationWeeks !== undefined) {
      if (!isInt(raw.durationWeeks) || raw.durationWeeks < 0) {
        addError(errors, 'durationWeeks', 'invalid_value', 'val_err_nonneg_int', 'must be an integer >= 0');
      } else {
        durationWeeks = raw.durationWeeks;
      }
    }

    // Rules
    const rules = {
      minFullRestDaysPerWeek: 1,
      avoidConsecutivePairs: [],
      avoidConsecutiveSameSession: true,
      notes: []
    };
    if (raw.rules !== undefined) {
      if (!isPlainObject(raw.rules)) {
        addError(errors, 'rules', 'invalid_type', 'val_err_must_be_object', 'must be an object');
      } else {
        if (raw.rules.minFullRestDaysPerWeek !== undefined) {
          if (!isInt(raw.rules.minFullRestDaysPerWeek) || raw.rules.minFullRestDaysPerWeek < 0 || raw.rules.minFullRestDaysPerWeek > 6) {
            addError(errors, 'rules.minFullRestDaysPerWeek', 'invalid_value', 'val_err_rest_days_range', 'must be an integer between 0 and 6');
          } else {
            rules.minFullRestDaysPerWeek = raw.rules.minFullRestDaysPerWeek;
          }
        }
        if (raw.rules.avoidConsecutivePairs !== undefined) {
          if (!Array.isArray(raw.rules.avoidConsecutivePairs)) {
            addError(errors, 'rules.avoidConsecutivePairs', 'invalid_type', 'val_err_must_be_array', 'must be an array');
          } else {
            raw.rules.avoidConsecutivePairs.forEach((pair, idx) => {
              const pairPath = `rules.avoidConsecutivePairs[${idx}]`;
              if (!Array.isArray(pair) || pair.length !== 2 || !isNonEmptyString(pair[0]) || !isNonEmptyString(pair[1])) {
                addError(errors, pairPath, 'invalid_pair', 'val_err_pair_tuple', 'must be a 2-element array of non-empty strings');
              } else {
                rules.avoidConsecutivePairs.push([pair[0].trim(), pair[1].trim()]);
              }
            });
          }
        }
        if (raw.rules.avoidConsecutiveSameSession !== undefined) {
          if (typeof raw.rules.avoidConsecutiveSameSession !== 'boolean') {
            addError(errors, 'rules.avoidConsecutiveSameSession', 'invalid_type', 'val_err_must_be_boolean', 'must be a boolean');
          } else {
            rules.avoidConsecutiveSameSession = raw.rules.avoidConsecutiveSameSession;
          }
        }
        if (raw.rules.notes !== undefined) {
          rules.notes = validateStringArray(raw.rules.notes, 'rules.notes', errors);
        }
      }
    }

    // Phases
    const phases = [];
    const seenPhaseIds = new Set();
    if (raw.phases !== undefined) {
      if (!Array.isArray(raw.phases)) {
        addError(errors, 'phases', 'invalid_type', 'val_err_must_be_array', 'must be an array');
      } else {
        raw.phases.forEach((phase, idx) => {
          const pPath = `phases[${idx}]`;
          if (!isPlainObject(phase)) {
            addError(errors, pPath, 'invalid_type', 'val_err_must_be_object', 'must be an object');
            return;
          }
          const cleanPhase = {};
          if (!isNonEmptyString(phase.id)) {
            addError(errors, `${pPath}.id`, 'required', 'val_err_required_string', 'must be a non-empty string');
          } else {
            const id = phase.id.trim();
            if (seenPhaseIds.has(id)) {
              addError(errors, `${pPath}.id`, 'duplicate_id', 'val_err_duplicate_id', 'duplicate id "{id}"', { id });
            } else {
              seenPhaseIds.add(id);
              cleanPhase.id = id;
            }
          }
          if (!isNonEmptyString(phase.name)) {
            addError(errors, `${pPath}.name`, 'required', 'val_err_required_string', 'must be a non-empty string');
          } else {
            cleanPhase.name = phase.name.trim();
          }
          if (!Array.isArray(phase.weeks) || phase.weeks.length === 0) {
            addError(errors, `${pPath}.weeks`, 'required', 'val_err_nonempty_array', 'must be a non-empty array');
          } else {
            const cleanWeeks = [];
            phase.weeks.forEach((w, wIdx) => {
              if (!isInt(w) || w < 1) {
                addError(errors, `${pPath}.weeks[${wIdx}]`, 'invalid_value', 'val_err_positive_int', 'must be an integer >= 1');
              } else if (durationWeeks > 0 && w > durationWeeks) {
                addError(
                  errors,
                  `${pPath}.weeks[${wIdx}]`,
                  'out_of_range',
                  'val_err_week_out_of_range',
                  'week {week} exceeds durationWeeks ({max})',
                  { week: w, max: durationWeeks }
                );
              } else if (!cleanWeeks.includes(w)) {
                cleanWeeks.push(w);
              }
            });
            cleanPhase.weeks = cleanWeeks.sort((a, b) => a - b);
          }
          if (phase.strengthOverrides !== undefined) {
            if (!isPlainObject(phase.strengthOverrides)) {
              addError(errors, `${pPath}.strengthOverrides`, 'invalid_type', 'val_err_must_be_object', 'must be an object');
            } else {
              const so = {};
              if (phase.strengthOverrides.setsDelta !== undefined) {
                if (!isInt(phase.strengthOverrides.setsDelta)) {
                  addError(errors, `${pPath}.strengthOverrides.setsDelta`, 'invalid_type', 'val_err_must_be_int', 'must be an integer');
                } else {
                  so.setsDelta = phase.strengthOverrides.setsDelta;
                }
              }
              if (phase.strengthOverrides.targetRir !== undefined) {
                if (typeof phase.strengthOverrides.targetRir !== 'string') {
                  addError(errors, `${pPath}.strengthOverrides.targetRir`, 'invalid_type', 'val_err_must_be_string', 'must be a string');
                } else if (phase.strengthOverrides.targetRir.trim()) {
                  so.targetRir = phase.strengthOverrides.targetRir.trim();
                }
              }
              cleanPhase.strengthOverrides = so;
            }
          }
          if (phase.note !== undefined) {
            if (typeof phase.note !== 'string') {
              addError(errors, `${pPath}.note`, 'invalid_type', 'val_err_must_be_string', 'must be a string');
            } else if (phase.note.trim()) {
              cleanPhase.note = phase.note.trim();
            }
          }
          phases.push(cleanPhase);
        });
      }
    }

    // Sessions
    const sessions = [];
    const sessionIds = new Set();
    if (!Array.isArray(raw.sessions) || raw.sessions.length === 0) {
      addError(errors, 'sessions', 'required', 'val_err_sessions_required', 'must be a non-empty array');
    } else {
      raw.sessions.forEach((sess, idx) => {
        const sPath = `sessions[${idx}]`;
        if (!isPlainObject(sess)) {
          addError(errors, sPath, 'invalid_type', 'val_err_must_be_object', 'must be an object');
          return;
        }
        const cleanSess = {};

        if (!isNonEmptyString(sess.id)) {
          addError(errors, `${sPath}.id`, 'required', 'val_err_required_string', 'must be a non-empty string');
        } else {
          const id = sess.id.trim();
          if (sessionIds.has(id)) {
            addError(errors, `${sPath}.id`, 'duplicate_id', 'val_err_duplicate_id', 'duplicate id "{id}"', { id });
          } else {
            sessionIds.add(id);
            cleanSess.id = id;
          }
        }

        if (!isNonEmptyString(sess.title)) {
          addError(errors, `${sPath}.title`, 'required', 'val_err_required_string', 'must be a non-empty string');
        } else {
          cleanSess.title = sess.title.trim();
        }

        if (sess.subtitle !== undefined) {
          if (typeof sess.subtitle !== 'string') {
            addError(errors, `${sPath}.subtitle`, 'invalid_type', 'val_err_must_be_string', 'must be a string');
          } else if (sess.subtitle.trim()) {
            cleanSess.subtitle = sess.subtitle.trim();
          }
        }

        if (sess.durationText !== undefined) {
          if (typeof sess.durationText !== 'string') {
            addError(errors, `${sPath}.durationText`, 'invalid_type', 'val_err_must_be_string', 'must be a string');
          } else if (sess.durationText.trim()) {
            cleanSess.durationText = sess.durationText.trim();
          }
        }

        if (!VALID_SESSION_TYPES.includes(sess.type)) {
          addError(
            errors,
            `${sPath}.type`,
            'invalid_type',
            'val_err_invalid_session_type',
            `must be one of: ${VALID_SESSION_TYPES.join(', ')}`,
            { types: VALID_SESSION_TYPES.join(', ') }
          );
        } else {
          cleanSess.type = sess.type;
        }

        if (sess.weeklyTarget === undefined) {
          cleanSess.weeklyTarget = 1;
        } else if (!isInt(sess.weeklyTarget) || sess.weeklyTarget < 1) {
          addError(errors, `${sPath}.weeklyTarget`, 'invalid_value', 'val_err_positive_int', 'must be an integer >= 1');
        } else {
          cleanSess.weeklyTarget = sess.weeklyTarget;
        }

        if (sess.priority === undefined) {
          cleanSess.priority = 1;
        } else if (!isInt(sess.priority) || sess.priority < 1) {
          addError(errors, `${sPath}.priority`, 'invalid_value', 'val_err_positive_int', 'must be an integer >= 1');
        } else {
          cleanSess.priority = sess.priority;
        }

        cleanSess.loadTags = validateStringArray(sess.loadTags, `${sPath}.loadTags`, errors);

        if (sess.preferredDays === undefined) {
          cleanSess.preferredDays = [];
        } else if (!Array.isArray(sess.preferredDays)) {
          addError(errors, `${sPath}.preferredDays`, 'invalid_type', 'val_err_must_be_array', 'must be an array');
          cleanSess.preferredDays = [];
        } else {
          const daysSet = new Set();
          sess.preferredDays.forEach((d, dIdx) => {
            if (!isInt(d) || d < 0 || d > 6) {
              addError(errors, `${sPath}.preferredDays[${dIdx}]`, 'invalid_value', 'val_err_day_range', 'must be an integer between 0 (Mon) and 6 (Sun)');
            } else {
              daysSet.add(d);
            }
          });
          cleanSess.preferredDays = Array.from(daysSet).sort((a, b) => a - b);
        }

        if (cleanSess.type === 'strength') {
          cleanSess.warmup = validatePrepItemList(sess.warmup, `${sPath}.warmup`, errors);
          if (!Array.isArray(sess.main) || sess.main.length === 0) {
            addError(errors, `${sPath}.main`, 'required', 'val_err_main_required', 'strength session requires a non-empty main array');
            cleanSess.main = [];
          } else {
            cleanSess.main = [];
            sess.main.forEach((ex, exIdx) => {
              const validEx = validateStrengthExercise(ex, `${sPath}.main[${exIdx}]`, errors);
              if (validEx) cleanSess.main.push(validEx);
            });
          }
          cleanSess.cooldown = validatePrepItemList(sess.cooldown, `${sPath}.cooldown`, errors);
        } else if (cleanSess.type === 'cardio' || cleanSess.type === 'intervals') {
          if (sess.protocol !== undefined) {
            if (typeof sess.protocol !== 'string') {
              addError(errors, `${sPath}.protocol`, 'invalid_type', 'val_err_must_be_string', 'must be a string');
            } else if (sess.protocol.trim()) {
              cleanSess.protocol = sess.protocol.trim();
            }
          }
          if (sess.defaultVariant !== undefined) {
            if (!VALID_CARDIO_VARIANTS.includes(sess.defaultVariant)) {
              addError(
                errors,
                `${sPath}.defaultVariant`,
                'invalid_value',
                'val_err_invalid_variant',
                `must be one of: ${VALID_CARDIO_VARIANTS.join(', ')}`,
                { variants: VALID_CARDIO_VARIANTS.join(', ') }
              );
            } else {
              cleanSess.defaultVariant = sess.defaultVariant;
            }
          }
          if (sess.defaultDurationMin !== undefined) {
            if (!isInt(sess.defaultDurationMin) || sess.defaultDurationMin < 1) {
              addError(errors, `${sPath}.defaultDurationMin`, 'invalid_value', 'val_err_positive_int', 'must be an integer >= 1');
            } else {
              cleanSess.defaultDurationMin = sess.defaultDurationMin;
            }
          }
          if (sess.note !== undefined) {
            if (typeof sess.note !== 'string') {
              addError(errors, `${sPath}.note`, 'invalid_type', 'val_err_must_be_string', 'must be a string');
            } else if (sess.note.trim()) {
              cleanSess.note = sess.note.trim();
            }
          }
        }

        sessions.push(cleanSess);
      });
    }

    // Micro-routines
    const microRoutines = [];
    const seenMicroIds = new Set();
    if (raw.microRoutines !== undefined) {
      if (!Array.isArray(raw.microRoutines)) {
        addError(errors, 'microRoutines', 'invalid_type', 'val_err_must_be_array', 'must be an array');
      } else {
        raw.microRoutines.forEach((mr, idx) => {
          const mPath = `microRoutines[${idx}]`;
          if (!isPlainObject(mr)) {
            addError(errors, mPath, 'invalid_type', 'val_err_must_be_object', 'must be an object');
            return;
          }
          const cleanMr = {};
          if (!isNonEmptyString(mr.id)) {
            addError(errors, `${mPath}.id`, 'required', 'val_err_required_string', 'must be a non-empty string');
          } else {
            const id = mr.id.trim();
            if (seenMicroIds.has(id)) {
              addError(errors, `${mPath}.id`, 'duplicate_id', 'val_err_duplicate_id', 'duplicate id "{id}"', { id });
            } else {
              seenMicroIds.add(id);
              cleanMr.id = id;
            }
          }
          if (!isNonEmptyString(mr.title)) {
            addError(errors, `${mPath}.title`, 'required', 'val_err_required_string', 'must be a non-empty string');
          } else {
            cleanMr.title = mr.title.trim();
          }
          if (mr.durationText !== undefined) {
            if (typeof mr.durationText !== 'string') {
              addError(errors, `${mPath}.durationText`, 'invalid_type', 'val_err_must_be_string', 'must be a string');
            } else if (mr.durationText.trim()) {
              cleanMr.durationText = mr.durationText.trim();
            }
          }
          if (mr.weeklyTarget === undefined) {
            cleanMr.weeklyTarget = 1;
          } else if (!isInt(mr.weeklyTarget) || mr.weeklyTarget < 1) {
            addError(errors, `${mPath}.weeklyTarget`, 'invalid_value', 'val_err_positive_int', 'must be an integer >= 1');
          } else {
            cleanMr.weeklyTarget = mr.weeklyTarget;
          }
          if (!Array.isArray(mr.items) || mr.items.length === 0) {
            addError(errors, `${mPath}.items`, 'required', 'val_err_nonempty_array', 'must be a non-empty array');
            cleanMr.items = [];
          } else {
            cleanMr.items = validatePrepItemList(mr.items, `${mPath}.items`, errors);
          }
          microRoutines.push(cleanMr);
        });
      }
    }

    // Weekly Overrides
    const weeklyOverrides = {};
    if (raw.weeklyOverrides !== undefined) {
      if (!isPlainObject(raw.weeklyOverrides)) {
        addError(errors, 'weeklyOverrides', 'invalid_type', 'val_err_must_be_object', 'must be an object');
      } else {
        Object.keys(raw.weeklyOverrides).forEach((weekKey) => {
          const wkNum = Number(weekKey);
          const wkPath = `weeklyOverrides.${weekKey}`;
          if (!/^\d+$/.test(weekKey) || !Number.isInteger(wkNum) || wkNum < 1) {
            addError(errors, wkPath, 'invalid_week_key', 'val_err_positive_int', 'must be a positive week number');
            return;
          }
          if (durationWeeks > 0 && wkNum > durationWeeks) {
            addError(
              errors,
              wkPath,
              'out_of_range',
              'val_err_week_out_of_range',
              'week {week} exceeds durationWeeks ({max})',
              { week: wkNum, max: durationWeeks }
            );
            return;
          }
          const weekMap = raw.weeklyOverrides[weekKey];
          if (!isPlainObject(weekMap)) {
            addError(errors, wkPath, 'invalid_type', 'val_err_must_be_object', 'must be an object');
            return;
          }
          const cleanWeekMap = {};
          Object.keys(weekMap).forEach((sessId) => {
            const oPath = `${wkPath}.${sessId}`;
            if (!sessionIds.has(sessId)) {
              addError(
                errors,
                oPath,
                'unknown_session',
                'val_err_unknown_session',
                'references unknown session id "{id}"',
                { id: sessId }
              );
              return;
            }
            const ov = weekMap[sessId];
            if (!isPlainObject(ov)) {
              addError(errors, oPath, 'invalid_type', 'val_err_must_be_object', 'must be an object');
              return;
            }
            const cleanOv = {};
            if (ov.protocol !== undefined) {
              if (typeof ov.protocol !== 'string') {
                addError(errors, `${oPath}.protocol`, 'invalid_type', 'val_err_must_be_string', 'must be a string');
              } else {
                cleanOv.protocol = ov.protocol.trim();
              }
            }
            if (ov.note !== undefined) {
              if (typeof ov.note !== 'string') {
                addError(errors, `${oPath}.note`, 'invalid_type', 'val_err_must_be_string', 'must be a string');
              } else {
                cleanOv.note = ov.note.trim();
              }
            }
            if (ov.durationText !== undefined) {
              if (typeof ov.durationText !== 'string') {
                addError(errors, `${oPath}.durationText`, 'invalid_type', 'val_err_must_be_string', 'must be a string');
              } else {
                cleanOv.durationText = ov.durationText.trim();
              }
            }
            if (ov.defaultVariant !== undefined) {
              if (!VALID_CARDIO_VARIANTS.includes(ov.defaultVariant)) {
                addError(
                  errors,
                  `${oPath}.defaultVariant`,
                  'invalid_value',
                  'val_err_invalid_variant',
                  `must be one of: ${VALID_CARDIO_VARIANTS.join(', ')}`,
                  { variants: VALID_CARDIO_VARIANTS.join(', ') }
                );
              } else {
                cleanOv.defaultVariant = ov.defaultVariant;
              }
            }
            cleanWeekMap[sessId] = cleanOv;
          });
          weeklyOverrides[String(wkNum)] = cleanWeekMap;
        });
      }
    }

    // Benchmarks
    const benchmarks = [];
    const seenBenchIds = new Set();
    if (raw.benchmarks !== undefined) {
      if (!Array.isArray(raw.benchmarks)) {
        addError(errors, 'benchmarks', 'invalid_type', 'val_err_must_be_array', 'must be an array');
      } else {
        raw.benchmarks.forEach((bm, idx) => {
          const bPath = `benchmarks[${idx}]`;
          if (!isPlainObject(bm)) {
            addError(errors, bPath, 'invalid_type', 'val_err_must_be_object', 'must be an object');
            return;
          }
          const cleanBm = {};
          if (!isNonEmptyString(bm.id)) {
            addError(errors, `${bPath}.id`, 'required', 'val_err_required_string', 'must be a non-empty string');
          } else {
            const id = bm.id.trim();
            if (seenBenchIds.has(id)) {
              addError(errors, `${bPath}.id`, 'duplicate_id', 'val_err_duplicate_id', 'duplicate id "{id}"', { id });
            } else {
              seenBenchIds.add(id);
              cleanBm.id = id;
            }
          }
          if (!isNonEmptyString(bm.name)) {
            addError(errors, `${bPath}.name`, 'required', 'val_err_required_string', 'must be a non-empty string');
          } else {
            cleanBm.name = bm.name.trim();
          }
          if (!isNonEmptyString(bm.unit)) {
            addError(errors, `${bPath}.unit`, 'required', 'val_err_required_string', 'must be a non-empty string');
          } else {
            cleanBm.unit = bm.unit.trim();
          }
          benchmarks.push(cleanBm);
        });
      }
    }

    if (errors.length > 0) {
      return { valid: false, errors, program: null };
    }

    const program = {
      format: PROGRAM_FORMAT,
      version: PROGRAM_VERSION,
      name,
      description,
      durationWeeks,
      rules,
      phases,
      sessions,
      microRoutines,
      weeklyOverrides,
      benchmarks
    };

    return { valid: true, errors: [], program };
  }

  function extractPureProgram(storedOrProgram) {
    if (!storedOrProgram || typeof storedOrProgram !== 'object') {
      throw new Error('No program provided for export.');
    }
    const candidate = isPlainObject(storedOrProgram.program)
      ? storedOrProgram.program
      : storedOrProgram;
    const res = validateProgramV4(candidate);
    if (!res.valid) {
      throw new Error(res.errors[0]?.message || 'Invalid program.');
    }
    return res.program;
  }

  function exportProgramV4(storedOrProgram) {
    const pure = extractPureProgram(storedOrProgram);
    return JSON.stringify(pure, null, 2);
  }

  function slugify(text) {
    return String(text || 'program')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'program';
  }

  function downloadProgramV4(storedOrProgram) {
    const pure = extractPureProgram(storedOrProgram);
    const jsonString = JSON.stringify(pure, null, 2);
    if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
      const filename = `${slugify(pure.name)}-v4.json`;
      const blob = new Blob([jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      if (document.body && typeof document.body.appendChild === 'function') {
        document.body.appendChild(a);
      }
      if (typeof a.click === 'function') a.click();
      if (typeof a.remove === 'function') a.remove();
      URL.revokeObjectURL(url);
    }
    return jsonString;
  }

  function getAiConversionPrompt(lang) {
    const isEn = lang === 'en';
    if (isEn) {
      return `Convert my training plan (PDF, notes, or text below) into a valid "training-planner-program" v4 JSON file.

IMPORTANT — FOLLOW THIS 2-STEP WORKFLOW STRICTLY:

STEP 1 — Ask questions first (NO assumptions, NO JSON yet):
Analyze the plan I provide and ask me at most 5 short, easy-to-answer questions about anything missing or unclear:
1. Which days are fixed club/sport days or blocked days?
2. How should heavy sessions be spaced (e.g., avoid two strength days in a row, or separate legs from hard running/intervals)?
3. In a busy week, which sessions have priority and which may be skipped first?
4. Are there build-up weeks / deloads or short floating micro-routines (such as mobility)?
5. Any missing sets/reps, durations, or exercise alternatives for injuries/equipment?

Stop after Step 1 and wait for my answers. Do NOT output any JSON in your first reply.

STEP 2 — Output valid JSON only (after I answer):
Once I reply, output exactly ONE valid JSON code block matching the schema below, with no extra explanation around it:

Required root fields:
- "format": "training-planner-program" (exact)
- "version": 4 (exact integer)
- "name": string (max 60 chars)
- "description": optional string
- "durationWeeks": integer >= 0 (0 = ongoing)
- "rules": { "minFullRestDaysPerWeek": 0..6, "avoidConsecutivePairs": [["tagA","tagB"]], "avoidConsecutiveSameSession": true/false, "notes": ["..."] }
- "phases": [{ "id": "phase-1", "name": "...", "weeks": [1,2], "strengthOverrides": { "setsDelta": -1, "targetRir": "3" }, "note": "..." }]
- "sessions": non-empty array of:
  - { "id": "unique-id", "title": "...", "subtitle": "...", "type": "strength"|"cardio"|"intervals", "durationText": "± 60 min", "weeklyTarget": 1, "priority": 1, "loadTags": ["full-body","lower","push","pull","aerobic-easy","intervals-hard"], "preferredDays": [0..6 where 0=Mon, 6=Sun] }
  - If type is "strength": include "warmup": [{ "name": "...", "sets"?, "reps"?, "durationSec"?, "perSide"? }], "main": [{ "exercise": "...", "sets": 3, "repMin": 6, "repMax": 10, "perSide"?, "restSec"?, "tempo"?, "tip"?, "alternatives"? }] (or "durationSec" instead of repMin/repMax), "cooldown": []
  - If type is "cardio" or "intervals": optional "protocol", "defaultVariant" ("run"|"bike"|"elliptical"|"bag"|"other"), "defaultDurationMin", "note"
- "microRoutines": [{ "id": "...", "title": "...", "durationText": "10 min", "weeklyTarget": 3, "items": [{ "name": "...", "sets"?, "reps"?, "durationSec"?, "perSide"? }] }]
- "weeklyOverrides": { "1": { "<sessionId>": { "protocol"?, "note"?, "durationText"?, "defaultVariant"? } } }
- "benchmarks": [{ "id": "...", "name": "...", "unit": "kg × reps" }]

Here is my training plan:
[PASTE OR ATTACH YOUR PLAN HERE]`;
    }

    return `Zet mijn trainingsschema (PDF, notitie of tekst hieronder) om naar een geldig "training-planner-program" v4 JSON-bestand.

BELANGRIJK — VOLG DEZE VERPLICHTE 2-STAPS WERKWIJZE:

STAP 1 — Stel eerst vragen (NUL aannames, nog GEEN JSON):
Analyseer het schema dat ik aanlever en stel me eerst maximaal 5 korte, makkelijk te beantwoorden vragen over alles wat ontbreekt of onduidelijk is:
1. Welke dagen zijn vaste club-/sportdagen of geblokkeerde dagen?
2. Hoe wil je zware sessies spreiden (bv. geen twee krachtdagen op rij, of benen gescheiden van zwaar lopen/intervals)?
3. Als een week te druk wordt, welke sessies hebben dan voorrang en wat mag als eerste vervallen?
4. Zitten er opbouwweken / deloads of losse korte routines (zoals mobiliteit) in?
5. Eventuele ontbrekende sets/reps, duren of alternatieven bij blessures/materiaal?

Stop na Stap 1 en wacht op mijn antwoord. Genereer in je eerste bericht dus nog géén JSON.

STAP 2 — Alleen geldige JSON (nadat ik heb geantwoord):
Pas nadat ik heb geantwoord, genereer je exact één geldig JSON-codeblok volgens onderstaand schema, zonder overbodige uitleg eromheen:

Vereiste velden:
- "format": "training-planner-program" (exact)
- "version": 4 (exact getal)
- "name": string (max 60 tekens)
- "description": optionele string
- "durationWeeks": geheel getal >= 0 (0 = doorlopend)
- "rules": { "minFullRestDaysPerWeek": 0..6, "avoidConsecutivePairs": [["tagA","tagB"]], "avoidConsecutiveSameSession": true/false, "notes": ["..."] }
- "phases": [{ "id": "phase-1", "name": "...", "weeks": [1,2], "strengthOverrides": { "setsDelta": -1, "targetRir": "3" }, "note": "..." }]
- "sessions": niet-lege lijst van:
  - { "id": "unieke-id", "title": "...", "subtitle": "...", "type": "strength"|"cardio"|"intervals", "durationText": "± 60 min", "weeklyTarget": 1, "priority": 1, "loadTags": ["full-body","lower","push","pull","aerobic-easy","intervals-hard"], "preferredDays": [0..6 waarbij 0=Ma, 6=Zo] }
  - Bij type "strength": voeg toe "warmup": [{ "name": "...", "sets"?, "reps"?, "durationSec"?, "perSide"? }], "main": [{ "exercise": "...", "sets": 3, "repMin": 6, "repMax": 10, "perSide"?, "restSec"?, "tempo"?, "tip"?, "alternatives"? }] (of "durationSec" i.p.v. repMin/repMax), "cooldown": []
  - Bij type "cardio" of "intervals": optioneel "protocol", "defaultVariant" ("run"|"bike"|"elliptical"|"bag"|"other"), "defaultDurationMin", "note"
- "microRoutines": [{ "id": "...", "title": "...", "durationText": "10 min", "weeklyTarget": 3, "items": [{ "name": "...", "sets"?, "reps"?, "durationSec"?, "perSide"? }] }]
- "weeklyOverrides": { "1": { "<sessionId>": { "protocol"?, "note"?, "durationText"?, "defaultVariant"? } } }
- "benchmarks": [{ "id": "...", "name": "...", "unit": "kg × reps" }]

Hier is mijn trainingsschema:
[PLAK OF VOEG HIER JE SCHEMA TOE]`;
  }

  function getWeeklySessionCount(program) {
    if (!program || !Array.isArray(program.sessions)) return 0;
    return program.sessions.reduce((sum, s) => {
      const target = isInt(s.weeklyTarget) && s.weeklyTarget > 0 ? s.weeklyTarget : 1;
      return sum + target;
    }, 0);
  }

  function getActivePhaseForWeek(program, weekNum) {
    if (!program || !Array.isArray(program.phases) || !isInt(weekNum) || weekNum < 1) {
      return null;
    }
    return program.phases.find((phase) => Array.isArray(phase.weeks) && phase.weeks.includes(weekNum)) || null;
  }

  function getEffectiveSessionForWeek(program, session, weekNum) {
    if (!session || typeof session !== 'object') return null;
    const effective = clone(session);
    const activePhase = getActivePhaseForWeek(program, weekNum);

    if (weekNum && program && isPlainObject(program.weeklyOverrides)) {
      const weekMap = program.weeklyOverrides[String(weekNum)];
      if (isPlainObject(weekMap) && isPlainObject(weekMap[session.id])) {
        const ov = weekMap[session.id];
        if (ov.protocol !== undefined) effective.protocol = ov.protocol;
        if (ov.note !== undefined) effective.note = ov.note;
        if (ov.durationText !== undefined) effective.durationText = ov.durationText;
        if (ov.defaultVariant !== undefined) effective.defaultVariant = ov.defaultVariant;
      }
    }

    if (activePhase && isPlainObject(activePhase.strengthOverrides) && effective.type === 'strength') {
      const delta = isInt(activePhase.strengthOverrides.setsDelta) ? activePhase.strengthOverrides.setsDelta : 0;
      const targetRir = typeof activePhase.strengthOverrides.targetRir === 'string'
        ? activePhase.strengthOverrides.targetRir
        : null;
      if (Array.isArray(effective.main)) {
        effective.main = effective.main.map((ex) => ({
          ...ex,
          baseSets: ex.sets,
          sets: Math.max(1, ex.sets + delta),
          ...(targetRir ? { effectiveTargetRir: targetRir } : {})
        }));
      }
      if (targetRir) {
        effective.effectiveTargetRir = targetRir;
      }
    }

    effective.activePhase = activePhase ? clone(activePhase) : null;
    return effective;
  }

  async function loadPresetProgram(presetId) {
    const entry = PRESET_CATALOG.find((p) => p.id === presetId);
    if (!entry) {
      throw new Error(`Unknown preset: ${presetId}`);
    }
    if (typeof fetch !== 'function') {
      throw new Error('Fetch API is not available in this environment.');
    }
    const response = await fetch(entry.file);
    if (!response.ok) {
      throw new Error(`Failed to load preset ${presetId} (${response.status})`);
    }
    const raw = await response.json();
    const result = validateProgramV4(raw);
    if (!result.valid) {
      throw new Error(result.errors[0]?.message || `Preset ${presetId} is invalid.`);
    }
    return { meta: entry, program: result.program };
  }

  const ProgramSchema = {
    PROGRAM_FORMAT,
    PROGRAM_VERSION,
    VALID_SESSION_TYPES,
    VALID_CARDIO_VARIANTS,
    PRESET_CATALOG,
    validateProgramV4,
    exportProgramV4,
    downloadProgramV4,
    getAiConversionPrompt,
    getWeeklySessionCount,
    getActivePhaseForWeek,
    getEffectiveSessionForWeek,
    loadPresetProgram
  };

  if (rootScope) {
    rootScope.ProgramSchema = ProgramSchema;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ProgramSchema;
  }
})(typeof window !== 'undefined' ? window : globalThis);
