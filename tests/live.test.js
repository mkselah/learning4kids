/**
 * Learning4Kids
 * Phase 3A — Live observation engine tests.
 */

import test from "node:test";

import assert from "node:assert/strict";

import {
  ALL_SKILLS,
} from "../shared/skills.js";

import {
  createSession,
  createObservationId,
  createSessionId,
  updateSession,
  finishSession,
  isValidRequestId,
} from "../shared/session.js";

import {
  MAX_ACTIONS,
} from "../shared/observation.js";

import {
  LIVE_VERSION,
  LIVE_LIMITS,
  LIVE_PERIODS,
  liveDraftKey,
  createLiveEventId,
  isValidLiveEventId,
  createLiveSession,
  addLiveSkill,
  addLiveFavourites,
  removeEmptyLiveSkill,
  startLiveTimer,
  pauseLiveTimer,
  toggleLiveTimer,
  elapsedLiveTime,
  formatLiveTime,
  recordLiveAction,
  addLiveNote,
  markLiveMoment,
  setLivePeriod,
  getLastLiveAction,
  undoLiveAction,
  removeLiveAnnotation,
  setLiveObservationNotes,
  liveSkillStatistics,
  livePeriodStatistics,
  liveHalfComparison,
  liveSessionSummary,
  getLiveTimeline,
  validateLiveSession,
  serializeLiveDraft,
  restoreLiveDraft,
  verifyLiveSessionBase,
  liveObservationsForSave,
  createLiveFinishRequest,
} from "../shared/live.js";

/* ---------- Test configuration ---------- */

const NOW = Date.parse(
  "2026-05-10T15:00:00.000Z"
);

const PASSING =
  "monthly.technical.passing";

const SCANNING =
  "monthly.boldholder.scanning";

const DECISIONS =
  "weekly.decision-making";

function session(overrides = {}) {
  return createSession(
    {
      date: "2026-05-10",
      type: "Match",
      opponentLevel: "A",
      position: "Midfielder",

      ...overrides,
    },

    {
      now: new Date(NOW).toISOString(),
    }
  );
}

function live(overrides = {}) {
  return createLiveSession(
    session(overrides),
    {
      now: NOW,
    }
  );
}

function ready() {
  const state = live();

  addLiveSkill(state, PASSING, NOW);
  addLiveSkill(state, SCANNING, NOW);
  addLiveSkill(state, DECISIONS, NOW);

  startLiveTimer(state, NOW);

  return state;
}

function savedSession() {
  const original = session();

  return updateSession(
    original,

    {
      expectedRevision: original.revision,

      information: original.information,

      observations: [
        {
          observationId:
            createObservationId(),

          skillId: PASSING,

          source: "monthly",

          taps: [3, 2, 1],

          notes: "Existing passing notes.",
        },
      ],
    },

    {
      now: new Date(NOW).toISOString(),
    }
  );
}

function invalid(callback) {
  assert.throws(
    callback,

    (error) => error.status === 400
  );
}

function conflict(callback) {
  assert.throws(
    callback,

    (error) => error.status === 409
  );
}

/* ---------- Configuration ---------- */

test("Live engine version exists", () => {
  assert.equal(
    LIVE_VERSION,
    "1.0.0"
  );
});

test("Live engine supports all 53 skills", () => {
  assert.equal(
    LIVE_LIMITS.skills,
    ALL_SKILLS.length
  );

  assert.equal(
    LIVE_LIMITS.skills,
    53
  );
});

test("Live periods include both halves", () => {
  assert.ok(
    LIVE_PERIODS.includes("first-half")
  );

  assert.ok(
    LIVE_PERIODS.includes("second-half")
  );
});

test("Generated event IDs are unique", () => {
  const ids = new Set();

  for (let index = 0; index < 1000; index++) {
    const id = createLiveEventId();

    assert.ok(isValidLiveEventId(id));

    ids.add(id);
  }

  assert.equal(ids.size, 1000);
});

test("Invalid event IDs are rejected", () => {
  for (const value of [
    "",
    "evt_123",
    null,
    undefined,
    createSessionId(),
  ]) {
    assert.equal(
      isValidLiveEventId(value),
      false
    );
  }
});

/* ---------- Session creation ---------- */

test("A live session preserves its session ID", () => {
  const original = session();

  const state = createLiveSession(
    original,
    {
      now: NOW,
    }
  );

  assert.equal(
    state.sessionId,
    original.sessionId
  );

  assert.equal(
    state.baseRevision,
    original.revision
  );

  assert.equal(state.status, "active");

  assert.equal(state.dirty, false);
});

test("A match begins in the first half", () => {
  assert.equal(
    live().period,
    "first-half"
  );
});

test("Training begins in the training period", () => {
  assert.equal(
    live({
      type: "Training",
    }).period,

    "training"
  );
});

test("Finished sessions cannot enter live mode", () => {
  const finished = finishSession(
    session({
      sessionNotes: "Completed match.",
    })
  );

  conflict(
    () => createLiveSession(finished)
  );
});

test("Separate sessions have separate storage keys", () => {
  const first = live();

  const second = live();

  assert.notEqual(
    liveDraftKey(first.sessionId),

    liveDraftKey(second.sessionId)
  );
});

/* ---------- Timer ---------- */

test("New timers start paused at zero", () => {
  const state = live();

  assert.equal(
    state.timer.running,
    false
  );

  assert.equal(
    elapsedLiveTime(state, NOW),
    0
  );
});

test("Timer measures elapsed time", () => {
  const state = live();

  startLiveTimer(state, NOW);

  assert.equal(
    elapsedLiveTime(
      state,
      NOW + 12500
    ),

    12500
  );
});

test("Pausing freezes the elapsed time", () => {
  const state = live();

  startLiveTimer(state, NOW);

  pauseLiveTimer(state, NOW + 60000);

  assert.equal(
    elapsedLiveTime(
      state,
      NOW + 180000
    ),

    60000
  );
});

test("Resuming excludes paused time", () => {
  const state = live();

  startLiveTimer(state, NOW);

  pauseLiveTimer(state, NOW + 60000);

  startLiveTimer(state, NOW + 120000);

  assert.equal(
    elapsedLiveTime(
      state,
      NOW + 150000
    ),

    90000
  );
});

test("Starting twice does not reset the timer", () => {
  const state = live();

  startLiveTimer(state, NOW);

  startLiveTimer(state, NOW + 10000);

  assert.equal(
    elapsedLiveTime(
      state,
      NOW + 20000
    ),

    20000
  );
});

test("Timer toggle starts and pauses correctly", () => {
  const state = live();

  toggleLiveTimer(state, NOW);

  assert.equal(
    state.timer.running,
    true
  );

  toggleLiveTimer(state, NOW + 2000);

  assert.equal(
    state.timer.running,
    false
  );

  assert.equal(
    state.timer.elapsedMs,
    2000
  );
});

test("Timer formatting supports minutes", () => {
  assert.equal(
    formatLiveTime(0),
    "00:00"
  );

  assert.equal(
    formatLiveTime(1476000),
    "24:36"
  );
});

test("Timer formatting supports hours", () => {
  assert.equal(
    formatLiveTime(3661000),
    "01:01:01"
  );
});

test("Negative timer values are rejected", () => {
  invalid(
    () => formatLiveTime(-1)
  );
});

test("Timer cannot exceed 24 hours", () => {
  const state = live();

  startLiveTimer(state, NOW);

  assert.equal(
    elapsedLiveTime(
      state,
      NOW + 100000000
    ),

    LIVE_LIMITS.durationMs
  );
});

/* ---------- Skill selection ---------- */

test("Weekly and monthly skills can be selected together", () => {
  const state = ready();

  assert.equal(
    state.selectedSkillIds.length,
    3
  );

  assert.equal(
    state.observations[PASSING].source,
    "monthly"
  );

  assert.equal(
    state.observations[DECISIONS].source,
    "weekly"
  );
});

test("All 53 skills can be monitored together", () => {
  const state = live();

  for (const skill of ALL_SKILLS) {
    addLiveSkill(state, skill.id, NOW);
  }

  assert.equal(
    state.selectedSkillIds.length,
    53
  );

  assert.equal(
    validateLiveSession(state),
    true
  );
});

test("Adding a skill twice does not duplicate it", () => {
  const state = live();

  addLiveSkill(state, PASSING, NOW);

  const originalId =
    state.observations[PASSING].observationId;

  addLiveSkill(state, PASSING, NOW);

  assert.equal(
    state.selectedSkillIds.length,
    1
  );

  assert.equal(
    state.observations[PASSING].observationId,

    originalId
  );
});

test("Unknown skills are rejected", () => {
  const state = live();

  invalid(
    () => addLiveSkill(
      state,
      "monthly.invalid",
      NOW
    )
  );
});

test("Favourite skills ignore invalid IDs", () => {
  const state = live();

  addLiveFavourites(
    state,

    [
      PASSING,
      PASSING,
      SCANNING,
      "invalid",
      null,
    ],

    NOW
  );

  assert.deepEqual(
    state.selectedSkillIds,

    [PASSING, SCANNING]
  );
});

test("Empty skill selections can be removed", () => {
  const state = ready();

  removeEmptyLiveSkill(
    state,
    PASSING,
    NOW
  );

  assert.equal(
    state.selectedSkillIds.includes(PASSING),
    false
  );
});

test("Recorded skills cannot be silently removed", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  conflict(
    () => removeEmptyLiveSkill(
      state,
      PASSING,
      NOW + 2000
    )
  );
});

/* ---------- Action recording ---------- */

test("Recording an action produces a timestamped event", () => {
  const state = ready();

  const event = recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 12500
  );

  assert.equal(event.type, "action");

  assert.equal(event.points, 3);

  assert.equal(event.elapsedMs, 12500);

  assert.equal(event.period, "first-half");

  assert.equal(event.skillId, PASSING);

  assert.equal(
    event.sessionId,
    state.sessionId
  );

  assert.equal(
    event.recordedAt,

    new Date(NOW + 12500).toISOString()
  );
});

test("Zero-point actions are retained", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    0,
    NOW + 1000
  );

  const result = liveSkillStatistics(
    state,
    PASSING
  );

  assert.equal(
    result.statistics.actions,
    1
  );

  assert.equal(
    result.statistics.percentage,
    0
  );

  assert.equal(result.score, 1);
});

test("Invalid action values are rejected", () => {
  const state = ready();

  for (const points of [
    -1,
    4,
    1.5,
    "3",
    null,
  ]) {
    invalid(
      () => recordLiveAction(
        state,
        PASSING,
        points,
        NOW + 1000
      )
    );
  }

  assert.equal(
    state.events.length,
    0
  );
});

test("Actions cannot be recorded while paused", () => {
  const state = ready();

  pauseLiveTimer(
    state,
    NOW + 1000
  );

  conflict(
    () => recordLiveAction(
      state,
      PASSING,
      3,
      NOW + 2000
    )
  );
});

test("Unselected skills cannot receive actions", () => {
  const state = ready();

  invalid(
    () => recordLiveAction(
      state,
      "monthly.technical.shooting",
      3,
      NOW + 1000
    )
  );
});

test("Multiple skills maintain independent counters", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  recordLiveAction(
    state,
    SCANNING,
    1,
    NOW + 2000
  );

  recordLiveAction(
    state,
    PASSING,
    2,
    NOW + 3000
  );

  assert.deepEqual(
    state.observations[PASSING].taps,

    [3, 2]
  );

  assert.deepEqual(
    state.observations[SCANNING].taps,

    [1]
  );
});

test("Maximum actions per skill is enforced", () => {
  const state = ready();

  for (
    let index = 0;
    index < MAX_ACTIONS;
    index++
  ) {
    recordLiveAction(
      state,
      PASSING,
      2,
      NOW + index
    );
  }

  invalid(
    () => recordLiveAction(
      state,
      PASSING,
      3,
      NOW + MAX_ACTIONS
    )
  );

  assert.equal(
    state.observations[PASSING].taps.length,
    MAX_ACTIONS
  );
});

/* ---------- Cross-skill undo ---------- */

test("Undo removes the latest action across skills", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  recordLiveAction(
    state,
    SCANNING,
    1,
    NOW + 2000
  );

  const removed = undoLiveAction(
    state,
    NOW + 3000
  );

  assert.equal(
    removed.skillId,
    SCANNING
  );

  assert.deepEqual(
    state.observations[PASSING].taps,

    [3]
  );

  assert.deepEqual(
    state.observations[SCANNING].taps,

    []
  );
});

test("Undo skips notes and important moments", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  addLiveNote(
    state,
    "Good pass",
    PASSING,
    NOW + 2000
  );

  markLiveMoment(
    state,
    "Created a chance",
    PASSING,
    NOW + 3000
  );

  undoLiveAction(
    state,
    NOW + 4000
  );

  assert.equal(
    state.events.length,
    2
  );

  assert.equal(
    state.events[0].type,
    "note"
  );

  assert.equal(
    state.events[1].type,
    "moment"
  );
});

test("Undo with no actions returns null", () => {
  const state = ready();

  assert.equal(
    undoLiveAction(state, NOW),
    null
  );

  assert.equal(
    getLastLiveAction(state),
    null
  );
});

test("Undo never removes actions saved before live mode", () => {
  const original = savedSession();

  const state = createLiveSession(
    original,
    {
      now: NOW,
    }
  );

  startLiveTimer(state, NOW);

  recordLiveAction(
    state,
    PASSING,
    0,
    NOW + 1000
  );

  undoLiveAction(
    state,
    NOW + 2000
  );

  assert.equal(
    undoLiveAction(
      state,
      NOW + 3000
    ),

    null
  );

  assert.deepEqual(
    state.observations[PASSING].taps,

    [3, 2, 1]
  );
});

/* ---------- Period markers ---------- */

test("Second-half actions retain their period", () => {
  const state = ready();

  setLivePeriod(
    state,
    "second-half",
    NOW + 1000
  );

  const event = recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 2000
  );

  assert.equal(
    event.period,
    "second-half"
  );
});

test("Period changes are recorded on the timeline", () => {
  const state = ready();

  const event = setLivePeriod(
    state,
    "second-half",
    NOW + 60000
  );

  assert.equal(
    event.type,
    "period"
  );

  assert.equal(
    event.previousPeriod,
    "first-half"
  );

  assert.equal(
    event.elapsedMs,
    60000
  );
});

test("Invalid periods are rejected", () => {
  const state = ready();

  invalid(
    () => setLivePeriod(
      state,
      "third-half",
      NOW
    )
  );
});

test("Repeating the current period does not add events", () => {
  const state = ready();

  const result = setLivePeriod(
    state,
    "first-half",
    NOW
  );

  assert.equal(result, null);

  assert.equal(
    state.events.length,
    0
  );
});

/* ---------- Notes and moments ---------- */

test("General quick notes are supported", () => {
  const state = ready();

  const event = addLiveNote(
    state,
    "Good concentration.",
    null,
    NOW + 1000
  );

  assert.equal(event.type, "note");

  assert.equal(event.skillId, null);

  assert.equal(
    event.text,
    "Good concentration."
  );
});

test("Skill-specific quick notes are supported", () => {
  const state = ready();

  const event = addLiveNote(
    state,
    "Good forward pass.",
    PASSING,
    NOW + 1000
  );

  assert.equal(
    event.skillId,
    PASSING
  );
});

test("Empty quick notes are rejected", () => {
  const state = ready();

  invalid(
    () => addLiveNote(
      state,
      "   ",
      null,
      NOW
    )
  );
});

test("Oversized quick notes are rejected", () => {
  const state = ready();

  invalid(
    () => addLiveNote(
      state,
      "A".repeat(1001),
      null,
      NOW
    )
  );
});

test("Important moments can be marked without text", () => {
  const state = ready();

  const event = markLiveMoment(
    state,
    "",
    null,
    NOW + 5000
  );

  assert.equal(
    event.type,
    "moment"
  );

  assert.equal(
    event.elapsedMs,
    5000
  );
});

test("Annotations can be removed without changing actions", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  const note = addLiveNote(
    state,
    "Test",
    PASSING,
    NOW + 2000
  );

  removeLiveAnnotation(
    state,
    note.eventId,
    NOW + 3000
  );

  assert.equal(
    state.events.length,
    1
  );

  assert.deepEqual(
    state.observations[PASSING].taps,

    [3]
  );
});

test("Notes-only observations are supported", () => {
  const state = ready();

  setLiveObservationNotes(
    state,
    PASSING,
    "Good positioning.",
    NOW + 1000
  );

  const result = liveSkillStatistics(
    state,
    PASSING
  );

  assert.equal(result.notesOnly, true);

  assert.equal(result.score, null);

  assert.equal(
    liveObservationsForSave(state).length,
    1
  );
});

/* ---------- Statistics ---------- */

test("Live weekly scoring uses the average", () => {
  const state = ready();

  recordLiveAction(
    state,
    DECISIONS,
    3,
    NOW + 1000
  );

  recordLiveAction(
    state,
    DECISIONS,
    1,
    NOW + 2000
  );

  const result = liveSkillStatistics(
    state,
    DECISIONS
  );

  assert.equal(result.score, 2);
});

test("Live monthly scoring uses the original scale", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  recordLiveAction(
    state,
    PASSING,
    1,
    NOW + 2000
  );

  const result = liveSkillStatistics(
    state,
    PASSING
  );

  assert.equal(result.score, 4);
});

test("First and second half statistics remain separate", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  setLivePeriod(
    state,
    "second-half",
    NOW + 2000
  );

  recordLiveAction(
    state,
    PASSING,
    0,
    NOW + 3000
  );

  const first = livePeriodStatistics(
    state,
    "first-half",
    PASSING
  );

  const second = livePeriodStatistics(
    state,
    "second-half",
    PASSING
  );

  assert.equal(first.percentage, 100);

  assert.equal(second.percentage, 0);
});

test("Half comparisons use percentage points", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    0,
    NOW + 1000
  );

  setLivePeriod(
    state,
    "second-half",
    NOW + 2000
  );

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 3000
  );

  const result = liveHalfComparison(
    state,
    PASSING
  );

  assert.equal(
    result.difference,
    100
  );

  assert.equal(
    result.enoughObservations,
    false
  );
});

test("Missing half observations do not produce false comparisons", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  const result = liveHalfComparison(
    state,
    PASSING
  );

  assert.equal(
    result.difference,
    null
  );
});

test("Summary keeps weekly and monthly results separate", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  recordLiveAction(
    state,
    DECISIONS,
    0,
    NOW + 2000
  );

  const summary = liveSessionSummary(
    state,
    NOW + 3000
  );

  assert.equal(summary.totalActions, 2);

  assert.equal(summary.liveActions, 2);

  assert.equal(
    summary.monthlyStatistics.percentage,
    100
  );

  assert.equal(
    summary.weeklyStatistics.percentage,
    0
  );
});

test("Timeline can be filtered by skill", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  recordLiveAction(
    state,
    SCANNING,
    1,
    NOW + 2000
  );

  const result = getLiveTimeline(
    state,
    {
      skillId: PASSING,
    }
  );

  assert.equal(result.length, 1);

  assert.equal(
    result[0].skillId,
    PASSING
  );
});

test("Timeline can display newest events first", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  recordLiveAction(
    state,
    SCANNING,
    1,
    NOW + 2000
  );

  const result = getLiveTimeline(
    state,
    {
      newestFirst: true,
    }
  );

  assert.equal(
    result[0].skillId,
    SCANNING
  );

  assert.equal(
    state.events[0].skillId,
    PASSING
  );
});

/* ---------- Draft recovery ---------- */

test("Live drafts can be serialized and restored", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  addLiveNote(
    state,
    "God bevægelse.",
    PASSING,
    NOW + 2000
  );

  const serialized = serializeLiveDraft(
    state
  );

  const restored = restoreLiveDraft(
    serialized,
    state.sessionId
  );

  assert.deepEqual(
    restored,
    state
  );
});

test("Restored running timers retain elapsed time", () => {
  const state = ready();

  const restored = restoreLiveDraft(
    serializeLiveDraft(state)
  );

  assert.equal(
    elapsedLiveTime(
      restored,
      NOW + 45000
    ),

    45000
  );
});

test("Malformed JSON drafts are rejected", () => {
  invalid(
    () => restoreLiveDraft("{invalid")
  );
});

test("Drafts cannot be restored into another session", () => {
  const state = ready();

  conflict(
    () => restoreLiveDraft(
      serializeLiveDraft(state),

      createSessionId()
    )
  );
});

test("Tampered action sequences are rejected", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  state.observations[PASSING].taps[0] = 0;

  invalid(
    () => validateLiveSession(state)
  );
});

test("Duplicate timeline IDs are rejected", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  recordLiveAction(
    state,
    SCANNING,
    2,
    NOW + 2000
  );

  state.events[1].eventId =
    state.events[0].eventId;

  invalid(
    () => validateLiveSession(state)
  );
});

test("Cross-session timeline events are rejected", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  state.events[0].sessionId =
    createSessionId();

  invalid(
    () => validateLiveSession(state)
  );
});

test("Invalid event timestamps are rejected", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  state.events[0].recordedAt = "invalid";

  invalid(
    () => validateLiveSession(state)
  );
});

test("Chronologically incorrect events are rejected", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  recordLiveAction(
    state,
    SCANNING,
    2,
    NOW + 2000
  );

  state.events[1].elapsedMs = 500;

  invalid(
    () => validateLiveSession(state)
  );
});

/* ---------- Phase 2 compatibility ---------- */

test("Existing observations preserve IDs and notes", () => {
  const original = savedSession();

  const state = createLiveSession(
    original,
    {
      now: NOW,
    }
  );

  const item =
    state.observations[PASSING];

  assert.equal(
    item.observationId,

    original.observations[0].observationId
  );

  assert.deepEqual(
    item.taps,
    [3, 2, 1]
  );

  assert.equal(
    item.notes,
    "Existing passing notes."
  );
});

test("Existing actions are not assigned artificial timestamps", () => {
  const original = savedSession();

  const state = createLiveSession(
    original,
    {
      now: NOW,
    }
  );

  const summary = liveSessionSummary(
    state,
    NOW
  );

  assert.equal(
    summary.existingActions,
    3
  );

  assert.equal(
    summary.liveActions,
    0
  );

  assert.equal(
    summary.halfComparison.firstHalf.actions,
    0
  );
});

test("Valid live session base is accepted", () => {
  const original = savedSession();

  const state = createLiveSession(
    original,
    {
      now: NOW,
    }
  );

  assert.equal(
    verifyLiveSessionBase(
      state,
      original
    ),

    true
  );
});

test("Stale live drafts are rejected", () => {
  const original = savedSession();

  const state = createLiveSession(
    original,
    {
      now: NOW,
    }
  );

  conflict(
    () => verifyLiveSessionBase(
      state,

      {
        ...original,

        revision: original.revision + 1,
      }
    )
  );
});

test("Previously saved actions cannot be replaced", () => {
  const original = savedSession();

  const state = createLiveSession(
    original,
    {
      now: NOW,
    }
  );

  state.observations[PASSING].baseTaps[0] = 0;

  state.observations[PASSING].taps[0] = 0;

  conflict(
    () => verifyLiveSessionBase(
      state,
      original
    )
  );
});

test("Empty new selections are excluded from saves", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  const observations =
    liveObservationsForSave(
      state
    );

  assert.equal(
    observations.length,
    1
  );

  assert.equal(
    observations[0].skillId,
    PASSING
  );
});

test("Live observations work with Phase 2 session updates", () => {
  const original = session();

  const state = createLiveSession(
    original,
    {
      now: NOW,
    }
  );

  addLiveSkill(state, PASSING, NOW);

  startLiveTimer(state, NOW);

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  pauseLiveTimer(
    state,
    NOW + 2000
  );

  const updated = updateSession(
    original,

    {
      expectedRevision:
        original.revision,

      information:
        original.information,

      observations:
        liveObservationsForSave(state),

      deletedObservationIds: [],
    }
  );

  const finished = finishSession(
    updated
  );

  assert.equal(
    finished.status,
    "finished"
  );

  assert.equal(
    finished.observations.length,
    1
  );

  assert.equal(
    finished.observations[0].score,
    5
  );
});

/* ---------- Finish requests ---------- */

test("Running timers must be paused before finishing", () => {
  const state = ready();

  conflict(
    () => createLiveFinishRequest(
      state,
      NOW + 1000
    )
  );
});

test("Finish requests contain valid request IDs", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  pauseLiveTimer(
    state,
    NOW + 2000
  );

  const request = createLiveFinishRequest(
    state,
    NOW + 3000
  );

  assert.ok(
    isValidRequestId(
      request.requestId
    )
  );

  assert.equal(
    request.sessionId,
    state.sessionId
  );

  assert.equal(
    request.expectedRevision,
    state.baseRevision
  );

  assert.deepEqual(
    request.live,
    state
  );
});

test("Finish requests retain independent copies", () => {
  const state = ready();

  recordLiveAction(
    state,
    PASSING,
    3,
    NOW + 1000
  );

  pauseLiveTimer(
    state,
    NOW + 2000
  );

  const request = createLiveFinishRequest(
    state,
    NOW + 3000
  );

  undoLiveAction(
    state,
    NOW + 4000
  );

  assert.equal(
    request.live.events.length,
    1
  );

  assert.equal(
    state.events.length,
    0
  );
});