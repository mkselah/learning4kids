/**
 * Learning4Kids
 * Phase 2A — Session management tests.
 */

import test from "node:test";

import assert from "node:assert/strict";

import {
  ALL_SKILLS,
} from "../shared/skills.js";

import {
  SESSION_VERSION,
  SESSION_SCHEMA_VERSION,
  SESSION_STATUS,
  SESSION_LIMITS,
  SESSION_HEADER,
  SESSION_OBSERVATION_HEADER,
  SessionValidationError,
  createSessionId,
  createObservationId,
  createRequestId,
  isValidSessionId,
  isValidObservationId,
  isValidRequestId,
  isValidTimestamp,
  checkSessionRevision,
  prepareSessionInformation,
  createSession,
  sessionDraftKey,
  createSessionDraft,
  createObservationDraft,
  prepareSessionObservation,
  prepareSessionObservations,
  updateSession,
  finishSession,
  reopenSession,
  activeObservations,
  sessionSummary,
  checkDuplicateRequest,
  recordSessionRequest,
  createSessionRow,
  createSessionObservationRow,
  historicalSessionId,
  groupHistoricalSessions,
} from "../shared/session.js";

const NOW = "2026-05-10T15:30:00.000Z";

const LATER = "2026-05-10T16:30:00.000Z";

const HASH_A = "a".repeat(64);

const HASH_B = "b".repeat(64);

/* ---------- Helpers ---------- */

function information(overrides = {}) {
  return {
    date: "2026-05-10",

    title: "Sunday match",

    type: "Match",

    opponent: "Example FC",

    opponentLevel: "A",

    position: "Midfielder",

    durationMinutes: 60,

    location: "Home",

    videoAnalysis: "Full video",

    videoUrl: "https://example.com/video",

    videoNotes: "Review the first half.",

    trainingFocus: "Scanning before receiving.",

    sessionNotes: "Good concentration.",

    playerRating: 4,

    playerEnjoyment: 5,

    playerStrengths: "Passing.",

    playerImprovements: "First touch.",

    playerReflection: "I enjoyed the match.",

    ...overrides,
  };
}

function newSession(overrides = {}) {
  return createSession(
    information(overrides),

    {
      now: NOW,
    }
  );
}

function passing(overrides = {}) {
  return {
    observationId: createObservationId(),

    skillId: "monthly.technical.passing",

    source: "monthly",

    taps: [3, 2, 1, 0],

    notes: "Good passing.",

    ...overrides,
  };
}

function decisionMaking(overrides = {}) {
  return {
    observationId: createObservationId(),

    skillId: "weekly.decision-making",

    source: "weekly",

    taps: [3, 2, 2, 1],

    notes: "Good choices.",

    ...overrides,
  };
}

function saveSession(
  session,
  observations,
  overrides = {}
) {
  return updateSession(
    session,

    {
      expectedRevision: session.revision,

      information: session.information,

      observations,

      ...overrides,
    },

    {
      now: LATER,
    }
  );
}

function expectInvalid(callback) {
  assert.throws(
    callback,

    (error) =>
      error.status === 400
  );
}

function expectConflict(callback) {
  assert.throws(
    callback,

    (error) =>
      error instanceof SessionValidationError &&
      error.status === 409
  );
}

/* ---------- Configuration ---------- */

test("Session version exists", () => {
  assert.match(
    SESSION_VERSION,
    /^\d+\.\d+\.\d+$/
  );
});

test("Session schema version is 1", () => {
  assert.equal(
    SESSION_SCHEMA_VERSION,
    1
  );
});

test("A session supports all 53 skills", () => {
  assert.equal(
    SESSION_LIMITS.observations,
    53
  );
});

test("Session headers are immutable", () => {
  assert.ok(
    Object.isFrozen(SESSION_HEADER)
  );

  assert.ok(
    Object.isFrozen(
      SESSION_OBSERVATION_HEADER
    )
  );
});

test("Session headers have unique column names", () => {
  assert.equal(
    new Set(SESSION_HEADER).size,
    SESSION_HEADER.length
  );

  assert.equal(
    new Set(
      SESSION_OBSERVATION_HEADER
    ).size,

    SESSION_OBSERVATION_HEADER.length
  );
});

test("Session spreadsheet has 32 columns", () => {
  assert.equal(
    SESSION_HEADER.length,
    32
  );
});

test("Observation spreadsheet has 34 columns", () => {
  assert.equal(
    SESSION_OBSERVATION_HEADER.length,
    34
  );
});

/* ---------- Unique IDs ---------- */

test("Session IDs have a valid format", () => {
  const id = createSessionId();

  assert.ok(
    isValidSessionId(id)
  );

  assert.ok(
    id.startsWith("ses_")
  );
});

test("Observation IDs have a valid format", () => {
  const id = createObservationId();

  assert.ok(
    isValidObservationId(id)
  );

  assert.ok(
    id.startsWith("obs_")
  );
});

test("Request IDs have a valid format", () => {
  const id = createRequestId();

  assert.ok(
    isValidRequestId(id)
  );

  assert.ok(
    id.startsWith("req_")
  );
});

test("1000 generated session IDs are unique", () => {
  const ids = new Set();

  for (let i = 0; i < 1000; i++) {
    ids.add(createSessionId());
  }

  assert.equal(ids.size, 1000);
});

test("1000 generated observation IDs are unique", () => {
  const ids = new Set();

  for (let i = 0; i < 1000; i++) {
    ids.add(createObservationId());
  }

  assert.equal(ids.size, 1000);
});

test("Different ID types cannot be interchanged", () => {
  assert.equal(
    isValidSessionId(
      createObservationId()
    ),
    false
  );

  assert.equal(
    isValidObservationId(
      createSessionId()
    ),
    false
  );

  assert.equal(
    isValidRequestId(
      createSessionId()
    ),
    false
  );
});

test("Malformed session IDs are rejected", () => {
  for (const value of [
    "",
    "123",
    "ses_123",
    "2026-05-10",
    null,
    undefined,
    123,
    {},
  ]) {
    assert.equal(
      isValidSessionId(value),
      false
    );
  }
});

/* ---------- Session creation ---------- */

test("New sessions are active", () => {
  const session = newSession();

  assert.equal(
    session.status,
    SESSION_STATUS.ACTIVE
  );

  assert.equal(
    session.revision,
    0
  );

  assert.equal(
    session.finishedAt,
    null
  );

  assert.equal(
    session.deletedAt,
    null
  );

  assert.deepEqual(
    session.observations,
    []
  );
});

test("Multiple sessions on the same day remain separate", () => {
  const first = newSession();

  const second = newSession();

  assert.equal(
    first.information.date,
    second.information.date
  );

  assert.notEqual(
    first.sessionId,
    second.sessionId
  );
});

test("A supplied session ID is retained", () => {
  const sessionId = createSessionId();

  const session = createSession(
    information(),

    {
      sessionId,
      now: NOW,
    }
  );

  assert.equal(
    session.sessionId,
    sessionId
  );
});

test("Invalid supplied session IDs are rejected", () => {
  expectInvalid(
    () => createSession(
      information(),

      {
        sessionId: "invalid",
      }
    )
  );
});

test("Valid ISO timestamps are recognized", () => {
  assert.equal(
    isValidTimestamp(NOW),
    true
  );
});

test("Invalid timestamps are rejected", () => {
  for (const value of [
    "2026-05-10",
    "2026-02-30T12:00:00.000Z",
    "invalid",
    null,
  ]) {
    assert.equal(
      isValidTimestamp(value),
      false
    );
  }
});

/* ---------- Session information ---------- */

test("Complete session information is preserved", () => {
  const prepared =
    prepareSessionInformation(
      information()
    );

  assert.deepEqual(
    prepared,
    information()
  );
});

test("Only date and type are required", () => {
  const prepared =
    prepareSessionInformation({
      date: "2026-05-10",

      type: "Training",
    });

  assert.equal(
    prepared.durationMinutes,
    null
  );

  assert.equal(
    prepared.opponent,
    ""
  );

  assert.equal(
    prepared.playerRating,
    null
  );
});

test("Missing session dates are rejected", () => {
  expectInvalid(
    () => newSession({
      date: "",
    })
  );
});

test("Impossible session dates are rejected", () => {
  expectInvalid(
    () => newSession({
      date: "2026-02-30",
    })
  );
});

test("Missing session type is rejected", () => {
  expectInvalid(
    () => newSession({
      type: "",
    })
  );
});

test("Unknown session types are rejected", () => {
  expectInvalid(
    () => newSession({
      type: "Unknown type",
    })
  );
});

test("Opponent levels A, B and C are accepted", () => {
  for (const level of ["A", "B", "C"]) {
    const session = newSession({
      opponentLevel: level,
    });

    assert.equal(
      session.information.opponentLevel,
      level
    );
  }
});

test("Invalid opponent levels are rejected", () => {
  expectInvalid(
    () => newSession({
      opponentLevel: "Z",
    })
  );
});

test("Custom playing positions are supported", () => {
  const session = newSession({
    position: "Left midfield / forward",
  });

  assert.equal(
    session.information.position,
    "Left midfield / forward"
  );
});

test("Valid session durations are accepted", () => {
  for (const duration of [
    1,
    30,
    60,
    90,
    120,
    1440,
  ]) {
    const session = newSession({
      durationMinutes: duration,
    });

    assert.equal(
      session.information.durationMinutes,
      duration
    );
  }
});

test("Invalid session durations are rejected", () => {
  for (const duration of [
    0,
    -1,
    1.5,
    1441,
    "60",
  ]) {
    expectInvalid(
      () => newSession({
        durationMinutes: duration,
      })
    );
  }
});

test("Valid video URLs are accepted", () => {
  const session = newSession({
    videoUrl:
      "https://example.com/video?id=123",
  });

  assert.equal(
    session.information.videoUrl,

    "https://example.com/video?id=123"
  );
});

test("Invalid video URLs are rejected", () => {
  for (const videoUrl of [
    "not-a-url",
    "javascript:alert(1)",
    "data:text/html,example",
    "https://user:password@example.com",
  ]) {
    expectInvalid(
      () => newSession({
        videoUrl,
      })
    );
  }
});

test("Oversized session notes are rejected", () => {
  expectInvalid(
    () => newSession({
      sessionNotes:
        "a".repeat(
          SESSION_LIMITS.sessionNotes + 1
        ),
    })
  );
});

test("Danish session notes are preserved", () => {
  const session = newSession({
    sessionNotes:
      "God bevægelse og støtte på midtbanen.",
  });

  assert.equal(
    session.information.sessionNotes,

    "God bevægelse og støtte på midtbanen."
  );
});

/* ---------- Player evaluation ---------- */

test("Player ratings from 1 to 5 are accepted", () => {
  for (const rating of [1, 2, 3, 4, 5]) {
    const session = newSession({
      playerRating: rating,

      playerEnjoyment: rating,
    });

    assert.equal(
      session.information.playerRating,
      rating
    );

    assert.equal(
      session.information.playerEnjoyment,
      rating
    );
  }
});

test("Invalid player evaluations are rejected", () => {
  for (const rating of [
    0,
    6,
    -1,
    2.5,
    "5",
  ]) {
    expectInvalid(
      () => newSession({
        playerRating: rating,
      })
    );

    expectInvalid(
      () => newSession({
        playerEnjoyment: rating,
      })
    );
  }
});

/* ---------- Session-specific drafts ---------- */

test("Different sessions use different draft keys", () => {
  const first = newSession();

  const second = newSession();

  assert.notEqual(
    sessionDraftKey(first.sessionId),

    sessionDraftKey(second.sessionId)
  );
});

test("New session drafts are empty", () => {
  const draft =
    createSessionDraft(newSession());

  assert.deepEqual(
    draft.observations,
    {}
  );

  assert.deepEqual(
    draft.selectedSkillIds,
    []
  );
});

test("Drafts retain their session ID", () => {
  const session = newSession();

  const draft =
    createSessionDraft(session);

  assert.equal(
    draft.sessionId,
    session.sessionId
  );

  assert.equal(
    draft.baseRevision,
    session.revision
  );
});

test("Observation drafts have unique IDs", () => {
  const first = createObservationDraft(
    "monthly.technical.passing"
  );

  const second = createObservationDraft(
    "monthly.technical.passing"
  );

  assert.notEqual(
    first.observationId,
    second.observationId
  );
});

test("Unknown observation drafts are rejected", () => {
  expectInvalid(
    () => createObservationDraft(
      "monthly.invalid"
    )
  );
});

test("Draft actions do not mutate saved observations", () => {
  const session = saveSession(
    newSession(),

    [passing()]
  );

  const draft = createSessionDraft(
    session
  );

  draft.observations[
    "monthly.technical.passing"
  ].taps.push(3);

  assert.equal(
    session.observations[0].taps.length,
    4
  );
});

/* ---------- Observation integration ---------- */

test("Weekly and monthly observations share a session", () => {
  const session = newSession();

  const observations =
    prepareSessionObservations(
      [
        passing(),
        decisionMaking(),
      ],

      session
    );

  assert.equal(
    observations.length,
    2
  );

  assert.equal(
    observations[0].sessionId,
    session.sessionId
  );

  assert.equal(
    observations[1].sessionId,
    session.sessionId
  );
});

test("All 53 skills can be saved in one session", () => {
  const session = newSession();

  const inputs = ALL_SKILLS.map(
    (skill) => ({
      observationId:
        createObservationId(),

      skillId: skill.id,

      source: skill.source,

      taps: [0, 1, 2, 3],

      notes: "",
    })
  );

  const updated = saveSession(
    session,
    inputs
  );

  const summary = sessionSummary(
    updated
  );

  assert.equal(
    summary.weeklyObservations,
    7
  );

  assert.equal(
    summary.monthlyObservations,
    46
  );

  assert.equal(
    summary.totalObservations,
    53
  );

  assert.equal(
    summary.totalActions,
    212
  );
});

test("Observation date comes from the session", () => {
  const observation =
    prepareSessionObservation(
      passing({
        sessionDate: "2020-01-01",
      }),

      newSession()
    );

  assert.equal(
    observation.sessionDate,
    "2026-05-10"
  );
});

test("Weekly Freeplay naming remains compatible", () => {
  const session = newSession({
    type: "Free play",
  });

  const observation =
    prepareSessionObservation(
      decisionMaking(),
      session
    );

  assert.equal(
    observation.type,
    "Freeplay"
  );
});

test("Monthly Free play naming remains compatible", () => {
  const session = newSession({
    type: "Free play",
  });

  const observation =
    prepareSessionObservation(
      passing(),
      session
    );

  assert.equal(
    observation.type,
    "Free play"
  );
});

test("Client-supplied scores are ignored", () => {
  const observation =
    prepareSessionObservation(
      passing({
        taps: [0],

        score: 5,

        percentage: 100,
      }),

      newSession()
    );

  assert.equal(
    observation.score,
    1
  );

  assert.equal(
    observation.statistics.percentage,
    0
  );
});

test("Duplicate skills are rejected", () => {
  expectInvalid(
    () => prepareSessionObservations(
      [
        passing(),
        passing(),
      ],

      newSession()
    )
  );
});

test("Duplicate observation IDs are rejected", () => {
  const observationId =
    createObservationId();

  expectInvalid(
    () => prepareSessionObservations(
      [
        passing({
          observationId,
        }),

        decisionMaking({
          observationId,
        }),
      ],

      newSession()
    )
  );
});

test("Cross-session observations are rejected", () => {
  expectInvalid(
    () => prepareSessionObservation(
      passing({
        sessionId: createSessionId(),
      }),

      newSession()
    )
  );
});

test("Cross-source observations are rejected", () => {
  expectInvalid(
    () => prepareSessionObservation(
      passing({
        source: "weekly",
      }),

      newSession()
    )
  );
});

test("Invalid action values are rejected", () => {
  expectInvalid(
    () => prepareSessionObservation(
      passing({
        taps: [1, 2, 4],
      }),

      newSession()
    )
  );
});

test("Notes-only observations remain supported", () => {
  const observation =
    prepareSessionObservation(
      passing({
        taps: [],

        notes: "Good movement.",
      }),

      newSession()
    );

  assert.equal(
    observation.notesOnly,
    true
  );

  assert.equal(
    observation.score,
    null
  );
});

test("An observed zero is not missing data", () => {
  const observation =
    prepareSessionObservation(
      passing({
        taps: [0],

        notes: "",
      }),

      newSession()
    );

  assert.equal(
    observation.notesOnly,
    false
  );

  assert.equal(
    observation.statistics.percentage,
    0
  );
});

/* ---------- Session updates ---------- */

test("Saving observations increments revision", () => {
  const session = newSession();

  const updated = saveSession(
    session,
    [passing()]
  );

  assert.equal(
    updated.revision,
    1
  );

  assert.equal(
    session.revision,
    0
  );
});

test("Stale revisions are rejected", () => {
  expectConflict(
    () => checkSessionRevision(1, 2)
  );
});

test("Matching revisions are accepted", () => {
  assert.equal(
    checkSessionRevision(2, 2),
    true
  );
});

test("Negative revisions are rejected", () => {
  expectInvalid(
    () => checkSessionRevision(-1, 0)
  );
});

test("Editing retains the original observation ID", () => {
  const original = passing();

  const session = saveSession(
    newSession(),
    [original]
  );

  const updated = saveSession(
    session,

    [
      {
        ...original,

        taps: [3, 3, 3],
      },
    ]
  );

  assert.equal(
    updated.observations.length,
    1
  );

  assert.equal(
    updated.observations[0].observationId,

    original.observationId
  );

  assert.equal(
    updated.observations[0].revision,
    2
  );

  assert.equal(
    updated.observations[0].score,
    5
  );
});

test("Existing skills cannot silently change IDs", () => {
  const session = saveSession(
    newSession(),
    [passing()]
  );

  expectConflict(
    () => saveSession(
      session,
      [passing()]
    )
  );
});

test("Missing saved observations are not silently deleted", () => {
  const session = saveSession(
    newSession(),

    [passing()]
  );

  expectConflict(
    () => saveSession(
      session,
      []
    )
  );
});

test("Explicit observation deletion is supported", () => {
  const observation = passing();

  const session = saveSession(
    newSession(),

    [observation]
  );

  const updated = saveSession(
    session,

    [],

    {
      deletedObservationIds: [
        observation.observationId,
      ],
    }
  );

  assert.equal(
    activeObservations(updated).length,
    0
  );

  assert.equal(
    updated.observations.length,
    1
  );

  assert.equal(
    updated.observations[0].deletedAt,
    LATER
  );
});

test("Deleted observations do not affect statistics", () => {
  const first = passing();

  const second = decisionMaking();

  const session = saveSession(
    newSession(),

    [first, second]
  );

  const updated = saveSession(
    session,

    [second],

    {
      deletedObservationIds: [
        first.observationId,
      ],
    }
  );

  const summary = sessionSummary(
    updated
  );

  assert.equal(
    summary.totalObservations,
    1
  );

  assert.equal(
    summary.totalActions,
    4
  );

  assert.equal(
    summary.monthlyObservations,
    0
  );
});

test("Deleting an unknown observation is rejected", () => {
  expectInvalid(
    () => saveSession(
      newSession(),

      [],

      {
        deletedObservationIds: [
          createObservationId(),
        ],
      }
    )
  );
});

/* ---------- Finish and resume ---------- */

test("A session can be finished", () => {
  const session = saveSession(
    newSession(),

    [passing()]
  );

  const finished = finishSession(
    session,

    {
      now: LATER,
    }
  );

  assert.equal(
    finished.status,
    SESSION_STATUS.FINISHED
  );

  assert.equal(
    finished.finishedAt,
    LATER
  );
});

test("A completely empty session cannot be finished", () => {
  const session = createSession({
    date: "2026-05-10",

    type: "Training",
  });

  expectInvalid(
    () => finishSession(session)
  );
});

test("General notes allow a session to finish without actions", () => {
  const session = createSession({
    date: "2026-05-10",

    type: "Training",

    sessionNotes: "Worked on passing.",
  });

  const finished = finishSession(
    session
  );

  assert.equal(
    finished.status,
    SESSION_STATUS.FINISHED
  );
});

test("Player evaluation can finish a session without actions", () => {
  const session = createSession({
    date: "2026-05-10",

    type: "Training",

    playerRating: 4,
  });

  const finished = finishSession(
    session
  );

  assert.equal(
    finished.status,
    SESSION_STATUS.FINISHED
  );
});

test("Finished sessions cannot be edited directly", () => {
  const finished = finishSession(
    newSession()
  );

  expectConflict(
    () => saveSession(
      finished,
      [passing()]
    )
  );
});

test("Finished sessions can be reopened", () => {
  const finished = finishSession(
    newSession()
  );

  const reopened = reopenSession(
    finished
  );

  assert.equal(
    reopened.status,
    SESSION_STATUS.ACTIVE
  );

  assert.equal(
    reopened.finishedAt,
    null
  );
});

test("Active sessions cannot be reopened twice", () => {
  expectConflict(
    () => reopenSession(
      newSession()
    )
  );
});

/* ---------- Duplicate request protection ---------- */

test("Identical request IDs and hashes are recognized", () => {
  const requestId =
    createRequestId();

  const session = recordSessionRequest(
    newSession(),

    requestId,

    HASH_A
  );

  assert.equal(
    checkDuplicateRequest(
      session,

      requestId,

      HASH_A
    ),

    true
  );
});

test("Reusing a request ID with different data is rejected", () => {
  const requestId =
    createRequestId();

  const session = recordSessionRequest(
    newSession(),

    requestId,

    HASH_A
  );

  expectConflict(
    () => checkDuplicateRequest(
      session,

      requestId,

      HASH_B
    )
  );
});

test("A new request ID is not a duplicate", () => {
  const session = recordSessionRequest(
    newSession(),

    createRequestId(),

    HASH_A
  );

  assert.equal(
    checkDuplicateRequest(
      session,

      createRequestId(),

      HASH_A
    ),

    false
  );
});

test("Invalid request hashes are rejected", () => {
  expectInvalid(
    () => recordSessionRequest(
      newSession(),

      createRequestId(),

      "invalid"
    )
  );
});

/* ---------- Spreadsheet serialization ---------- */

test("Session row matches session header length", () => {
  const row = createSessionRow(
    newSession()
  );

  assert.equal(
    row.length,
    SESSION_HEADER.length
  );
});

test("Observation row matches observation header length", () => {
  const observation =
    prepareSessionObservation(
      passing(),
      newSession()
    );

  const row =
    createSessionObservationRow(
      observation
    );

  assert.equal(
    row.length,
    SESSION_OBSERVATION_HEADER.length
  );
});

test("Session and observation IDs are stored", () => {
  const session = newSession();

  const observation =
    prepareSessionObservation(
      passing(),
      session
    );

  const row =
    createSessionObservationRow(
      observation
    );

  assert.equal(
    row[0],
    observation.observationId
  );

  assert.equal(
    row[1],
    session.sessionId
  );

  assert.equal(
    row[5],
    "monthly.technical.passing"
  );
});

test("Raw percentages are preserved without rounding", () => {
  const observation =
    prepareSessionObservation(
      passing({
        taps: [1, 1, 2],
      }),

      newSession()
    );

  const row =
    createSessionObservationRow(
      observation
    );

  const index =
    SESSION_OBSERVATION_HEADER.indexOf(
      "Percentage"
    );

  assert.equal(
    row[index],
    400 / 9
  );
});

test("Notes-only spreadsheet scores remain blank", () => {
  const observation =
    prepareSessionObservation(
      passing({
        taps: [],

        notes: "Good positioning.",
      }),

      newSession()
    );

  const row =
    createSessionObservationRow(
      observation
    );

  for (const column of [
    "Percentage",
    "Score",
    "Average (0–3)",
    "Variation (SD)",
  ]) {
    const index =
      SESSION_OBSERVATION_HEADER.indexOf(
        column
      );

    assert.equal(
      row[index],
      ""
    );
  }
});

test("All action taps are preserved", () => {
  const taps = Array.from(
    {
      length: 2000,
    },

    (_, index) => index % 4
  );

  const observation =
    prepareSessionObservation(
      passing({
        taps,
      }),

      newSession()
    );

  const row =
    createSessionObservationRow(
      observation
    );

  const index =
    SESSION_OBSERVATION_HEADER.indexOf(
      "Taps"
    );

  assert.equal(
    row[index],
    taps.join(" ")
  );
});

/* ---------- Historical compatibility ---------- */

test("Historical IDs contain source and date", () => {
  assert.equal(
    historicalSessionId(
      "monthly",
      "2026-05-10"
    ),

    "legacy:monthly:2026-05-10"
  );
});

test("Historical weekly and monthly sessions remain separate", () => {
  assert.notEqual(
    historicalSessionId(
      "weekly",
      "2026-05-10"
    ),

    historicalSessionId(
      "monthly",
      "2026-05-10"
    )
  );
});

test("Historical entries group by date", () => {
  const groups =
    groupHistoricalSessions(
      [
        {
          date: "2026-05-10",
          skill: "Passing",
          notes: "Good.",
        },

        {
          date: "2026-05-10",
          skill: "Shooting",
          notes: "",
        },

        {
          date: "2026-05-11",
          skill: "Scanning",
          notes: "Good.",
        },
      ],

      "monthly"
    );

  assert.equal(
    groups.length,
    2
  );

  assert.equal(
    groups[0].date,
    "2026-05-11"
  );

  assert.equal(
    groups[1].totalObservations,
    2
  );

  assert.equal(
    groups[1].withNotes,
    1
  );
});

test("Historical sessions are read-only", () => {
  const groups =
    groupHistoricalSessions(
      [
        {
          date: "2026-05-10",

          skill: "Unknown historical skill",
        },
      ],

      "monthly"
    );

  assert.equal(
    groups[0].historical,
    true
  );

  assert.equal(
    groups[0].readOnly,
    true
  );

  assert.equal(
    groups[0].entries[0].skill,

    "Unknown historical skill"
  );
});