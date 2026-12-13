/**
 * Learning4Kids
 * Phase 2B–2D integration tests.
 */

import test from "node:test";

import assert from "node:assert/strict";

import {
  ALL_SKILLS,
} from "../shared/skills.js";

import {
  createSessionId,
  createRequestId,
  createObservationId,
  createSession,
  updateSession,
  createSessionRow,
  createSessionObservationRow,
  activeObservations,
} from "../shared/session.js";

import {
  createSessionService,
  sessionRequestHash,
} from "../lib/session-service.js";

import {
  sessionFromRow,
  observationFromRow,
  buildSessionWriteRequests,
} from "../lib/session-store.js";

import {
  sessionContentHash,
  buildSessionAnalysisEntries,
} from "../lib/session-analysis.js";

/* ---------- Test storage ---------- */

function memoryStore() {
  const sessions = new Map();

  let writes = 0;

  let failNextWrite = false;

  return {
    sessions,

    get writes() {
      return writes;
    },

    failNext() {
      failNextWrite = true;
    },

    async read() {
      const observationIndex = new Map();

      for (const session of sessions.values()) {
        for (const item of session.observations) {
          observationIndex.set(
            item.observationId,

            {
              row:
                createSessionObservationRow(
                  item
                ),
            }
          );
        }
      }

      return {
        sessions: structuredClone(sessions),

        observationIndex,
      };
    },

    async write(snapshot, session) {
      if (failNextWrite) {
        failNextWrite = false;

        throw new Error(
          "Simulated storage failure."
        );
      }

      writes++;

      sessions.set(
        session.sessionId,

        structuredClone(session)
      );

      return session;
    },
  };
}

/* ---------- Helpers ---------- */

function setup() {
  const store = memoryStore();

  const service = createSessionService(
    store
  );

  return {
    store,

    service,
  };
}

function information(overrides = {}) {
  return {
    date: "2026-05-10",

    type: "Match",

    title: "Sunday match",

    opponent: "Example FC",

    opponentLevel: "A",

    position: "Midfielder",

    durationMinutes: 60,

    ...overrides,
  };
}

function startBody(overrides = {}) {
  return {
    sessionId: createSessionId(),

    requestId: createRequestId(),

    information: information(),

    ...overrides,
  };
}

function passing(overrides = {}) {
  return {
    observationId: createObservationId(),

    skillId: "monthly.technical.passing",

    source: "monthly",

    taps: [3, 2, 1, 0],

    notes: "Good forward passes.",

    ...overrides,
  };
}

function weekly(overrides = {}) {
  return {
    observationId: createObservationId(),

    skillId: "weekly.decision-making",

    source: "weekly",

    taps: [3, 2, 2, 1],

    notes: "Good choices.",

    ...overrides,
  };
}

function saveBody(
  session,
  observations,
  overrides = {}
) {
  return {
    sessionId: session.sessionId,

    requestId: createRequestId(),

    expectedRevision: session.revision,

    information: session.information,

    observations,

    deletedObservationIds: [],

    ...overrides,
  };
}

async function started(service) {
  const result = await service.start(
    startBody()
  );

  return result.session;
}

function status(expected) {
  return (error) =>
    error.status === expected;
}

/* ---------- Session creation ---------- */

test("Start creates one active session", async () => {
  const { service, store } = setup();

  const result = await service.start(
    startBody()
  );

  assert.equal(result.ok, true);

  assert.equal(result.duplicate, false);

  assert.equal(
    result.session.status,
    "active"
  );

  assert.equal(
    result.session.revision,
    0
  );

  assert.equal(store.writes, 1);
});

test("Start retry does not create another session", async () => {
  const { service, store } = setup();

  const body = startBody();

  const first = await service.start(body);

  const second = await service.start(body);

  assert.equal(
    first.session.sessionId,
    second.session.sessionId
  );

  assert.equal(
    second.duplicate,
    true
  );

  assert.equal(store.writes, 1);

  assert.equal(store.sessions.size, 1);
});

test("Same session ID with different data is rejected", async () => {
  const { service } = setup();

  const body = startBody();

  await service.start(body);

  await assert.rejects(
    service.start({
      ...body,

      information: information({
        title: "Different match",
      }),
    }),

    status(409)
  );
});

test("Separate sessions on the same date are preserved", async () => {
  const { service } = setup();

  const first = await started(service);

  const second = await started(service);

  const result = await service.list();

  assert.notEqual(
    first.sessionId,
    second.sessionId
  );

  assert.equal(result.sessions.length, 2);
});

test("Unknown sessions return 404", async () => {
  const { service } = setup();

  await assert.rejects(
    service.get({
      sessionId: createSessionId(),
    }),

    status(404)
  );
});

test("Invalid session IDs return 400", async () => {
  const { service } = setup();

  await assert.rejects(
    service.get({
      sessionId: "invalid",
    }),

    status(400)
  );
});

/* ---------- Batch saving ---------- */

test("Weekly and monthly observations save together", async () => {
  const { service, store } = setup();

  const session = await started(service);

  const result = await service.save(
    saveBody(
      session,
      [passing(), weekly()]
    )
  );

  assert.equal(
    result.session.observations.length,
    2
  );

  assert.equal(
    result.session.summary.weeklyObservations,
    1
  );

  assert.equal(
    result.session.summary.monthlyObservations,
    1
  );

  assert.equal(
    result.session.summary.totalActions,
    8
  );

  assert.equal(store.writes, 2);
});

test("All 53 skills can be saved together", async () => {
  const { service } = setup();

  const session = await started(service);

  const observations = ALL_SKILLS.map(
    (skill) => ({
      observationId: createObservationId(),

      skillId: skill.id,

      source: skill.source,

      taps: [0, 1, 2, 3],

      notes: "",
    })
  );

  const result = await service.save(
    saveBody(session, observations)
  );

  assert.equal(
    result.session.observations.length,
    53
  );

  assert.equal(
    result.session.summary.totalActions,
    212
  );
});

test("Notes-only observations save correctly", async () => {
  const { service } = setup();

  const session = await started(service);

  const result = await service.save(
    saveBody(
      session,

      [
        passing({
          taps: [],

          notes: "Good communication.",
        }),
      ]
    )
  );

  const observation =
    result.session.observations[0];

  assert.equal(
    observation.notesOnly,
    true
  );

  assert.equal(
    observation.score,
    null
  );
});

test("Invalid batches do not partially save", async () => {
  const { service, store } = setup();

  const session = await started(service);

  await assert.rejects(
    service.save(
      saveBody(
        session,

        [
          passing(),

          weekly({
            taps: [5],
          }),
        ]
      )
    ),

    status(400)
  );

  assert.equal(store.writes, 1);

  const current = await service.get({
    sessionId: session.sessionId,
  });

  assert.equal(
    current.session.observations.length,
    0
  );
});

test("Failed storage writes preserve the original session", async () => {
  const { service, store } = setup();

  const session = await started(service);

  store.failNext();

  await assert.rejects(
    service.save(
      saveBody(
        session,
        [passing()]
      )
    ),

    /Simulated storage failure/
  );

  const current = await service.get({
    sessionId: session.sessionId,
  });

  assert.equal(
    current.session.revision,
    0
  );

  assert.equal(
    current.session.observations.length,
    0
  );
});

/* ---------- Duplicate protection ---------- */

test("Retrying the same save does not duplicate observations", async () => {
  const { service, store } = setup();

  const session = await started(service);

  const body = saveBody(
    session,
    [passing()]
  );

  const first = await service.save(body);

  const second = await service.save(body);

  assert.equal(
    second.duplicate,
    true
  );

  assert.equal(
    first.session.revision,
    second.session.revision
  );

  assert.equal(
    second.session.observations.length,
    1
  );

  assert.equal(store.writes, 2);
});

test("Request ID cannot be reused for different content", async () => {
  const { service } = setup();

  const session = await started(service);

  const body = saveBody(
    session,
    [passing()]
  );

  await service.save(body);

  await assert.rejects(
    service.save({
      ...body,

      observations: [
        passing({
          taps: [3, 3, 3],
        }),
      ],
    }),

    status(409)
  );
});

test("Stale session revisions are rejected", async () => {
  const { service } = setup();

  const session = await started(service);

  await service.save(
    saveBody(session, [passing()])
  );

  await assert.rejects(
    service.save(
      saveBody(
        session,
        [weekly()]
      )
    ),

    status(409)
  );
});

test("Concurrent identical requests produce one write", async () => {
  const { service, store } = setup();

  const session = await started(service);

  const body = saveBody(
    session,
    [passing()]
  );

  const results = await Promise.all([
    service.save(body),

    service.save(body),

    service.save(body),
  ]);

  assert.equal(store.writes, 2);

  assert.equal(
    results.filter(
      (result) => result.duplicate
    ).length,

    2
  );
});

test("Concurrent conflicting requests cannot overwrite each other", async () => {
  const { service, store } = setup();

  const session = await started(service);

  const results = await Promise.allSettled([
    service.save(
      saveBody(session, [passing()])
    ),

    service.save(
      saveBody(session, [weekly()])
    ),
  ]);

  assert.equal(
    results.filter(
      (result) =>
        result.status === "fulfilled"
    ).length,

    1
  );

  const rejected = results.find(
    (result) =>
      result.status === "rejected"
  );

  assert.equal(
    rejected.reason.status,
    409
  );

  assert.equal(store.writes, 2);
});

test("Request hash ignores object property order", () => {
  const first = sessionRequestHash(
    "save",

    {
      a: 1,

      b: 2,
    }
  );

  const second = sessionRequestHash(
    "save",

    {
      b: 2,

      a: 1,
    }
  );

  assert.equal(first, second);
});

test("Request hash includes operation type", () => {
  const body = {
    example: true,
  };

  assert.notEqual(
    sessionRequestHash("save", body),

    sessionRequestHash("finish", body)
  );
});

/* ---------- Observation editing ---------- */

test("Editing preserves observation identity", async () => {
  const { service } = setup();

  const session = await started(service);

  const original = passing();

  const saved = await service.save(
    saveBody(session, [original])
  );

  const updated = await service.save(
    saveBody(
      saved.session,

      [
        {
          ...original,

          taps: [3, 3, 3],

          notes: "Corrected notes.",
        },
      ]
    )
  );

  const item =
    updated.session.observations[0];

  assert.equal(
    item.observationId,
    original.observationId
  );

  assert.equal(item.score, 5);

  assert.equal(
    item.notes,
    "Corrected notes."
  );

  assert.equal(item.revision, 2);
});

test("Cross-session observation ID reuse is rejected", async () => {
  const { service } = setup();

  const first = await started(service);

  const second = await started(service);

  const observation = passing();

  await service.save(
    saveBody(first, [observation])
  );

  await assert.rejects(
    service.save(
      saveBody(second, [observation])
    ),

    status(409)
  );
});

test("Explicit deletion hides observations without removing rows", async () => {
  const { service, store } = setup();

  const session = await started(service);

  const original = passing();

  const saved = await service.save(
    saveBody(
      session,
      [original]
    )
  );

  const result = await service.save(
    saveBody(
      saved.session,

      [],

      {
        deletedObservationIds: [
          original.observationId,
        ],
      }
    )
  );

  assert.equal(
    result.session.observations.length,
    0
  );

  const stored = store.sessions.get(
    session.sessionId
  );

  assert.equal(
    stored.observations.length,
    1
  );

  assert.ok(
    stored.observations[0].deletedAt
  );

  assert.equal(
    activeObservations(stored).length,
    0
  );
});

test("Deleted observation IDs cannot be reused", async () => {
  const { service } = setup();

  const session = await started(service);

  const original = passing();

  const saved = await service.save(
    saveBody(session, [original])
  );

  const removed = await service.save(
    saveBody(
      saved.session,

      [],

      {
        deletedObservationIds: [
          original.observationId,
        ],
      }
    )
  );

  await assert.rejects(
    service.save(
      saveBody(
        removed.session,
        [original]
      )
    ),

    status(409)
  );
});

/* ---------- Lifecycle ---------- */

test("Finish saves the complete batch and finishes atomically", async () => {
  const { service, store } = setup();

  const session = await started(service);

  const result = await service.finish(
    saveBody(
      session,
      [passing(), weekly()]
    )
  );

  assert.equal(
    result.session.status,
    "finished"
  );

  assert.equal(
    result.session.observations.length,
    2
  );

  assert.ok(
    result.session.finishedAt
  );

  assert.equal(store.writes, 2);
});

test("Retrying finish does not duplicate the session", async () => {
  const { service, store } = setup();

  const session = await started(service);

  const body = saveBody(
    session,
    [passing()]
  );

  await service.finish(body);

  const retry = await service.finish(
    body
  );

  assert.equal(retry.duplicate, true);

  assert.equal(store.writes, 2);
});

test("Finished sessions cannot be changed until reopened", async () => {
  const { service } = setup();

  const session = await started(service);

  const original = passing();

  const finished = await service.finish(
    saveBody(session, [original])
  );

  await assert.rejects(
    service.save(
      saveBody(
        finished.session,
        [original]
      )
    ),

    status(409)
  );

  const reopened = await service.reopen({
    sessionId: session.sessionId,

    requestId: createRequestId(),

    expectedRevision:
      finished.session.revision,
  });

  assert.equal(
    reopened.session.status,
    "active"
  );

  assert.equal(
    reopened.session.finishedAt,
    null
  );
});

test("Session history supports status filters", async () => {
  const { service } = setup();

  const first = await started(service);

  await started(service);

  await service.finish(
    saveBody(first, [passing()])
  );

  const active = await service.list({
    status: "active",
  });

  const finished = await service.list({
    status: "finished",
  });

  assert.equal(
    active.sessions.length,
    1
  );

  assert.equal(
    finished.sessions.length,
    1
  );
});

/* ---------- Spreadsheet reconstruction ---------- */

test("Session spreadsheet rows can be reconstructed", () => {
  const session = createSession(
    information({
      sessionNotes: "=SUM(A1:A2)",

      playerRating: 5,

      playerEnjoyment: 4,

      playerReflection: "Good match.",
    })
  );

  const restored = sessionFromRow(
    createSessionRow(session)
  );

  assert.equal(
    restored.sessionId,
    session.sessionId
  );

  assert.deepEqual(
    restored.information,
    session.information
  );

  assert.equal(
    restored.revision,
    session.revision
  );
});

test("Observation spreadsheet reconstruction preserves zero actions", () => {
  const session = createSession(
    information()
  );

  const updated = updateSession(
    session,

    saveBody(
      session,

      [
        passing({
          taps: [0, 0, 0],
        }),
      ]
    )
  );

  const original =
    updated.observations[0];

  const restored = observationFromRow(
    createSessionObservationRow(original),

    updated
  );

  assert.deepEqual(
    restored.taps,
    [0, 0, 0]
  );

  assert.equal(
    restored.statistics.percentage,
    0
  );

  assert.equal(restored.score, 1);
});

test("Notes-only spreadsheet reconstruction preserves null scores", () => {
  const session = createSession(
    information()
  );

  const updated = updateSession(
    session,

    saveBody(
      session,

      [
        passing({
          taps: [],

          notes: "Good movement.",
        }),
      ]
    )
  );

  const restored = observationFromRow(
    createSessionObservationRow(
      updated.observations[0]
    ),

    updated
  );

  assert.equal(restored.score, null);

  assert.equal(
    restored.notesOnly,
    true
  );
});

test("Invalid spreadsheet action sequences are rejected", () => {
  const session = createSession(
    information()
  );

  const saved = updateSession(
    session,

    saveBody(session, [passing()])
  );

  const row = createSessionObservationRow(
    saved.observations[0]
  );

  row[21] = "3 7 1";

  assert.throws(
    () => observationFromRow(
      row,
      saved
    )
  );
});

/* ---------- Atomic spreadsheet requests ---------- */

test("A batch uses one session update and one observation append", () => {
  const session = createSession(
    information()
  );

  const updated = updateSession(
    session,

    saveBody(
      session,
      [passing(), weekly()]
    )
  );

  const snapshot = {
    schema: {
      tabs: {
        sessions: {
          sheetId: 101,
        },

        observations: {
          sheetId: 102,
        },
      },
    },

    sessionIndex: new Map([
      [
        session.sessionId,

        {
          rowIndex: 7,

          row: createSessionRow(session),
        },
      ],
    ]),

    observationIndex: new Map(),
  };

  const requests =
    buildSessionWriteRequests(
      snapshot,
      updated
    );

  assert.equal(requests.length, 2);

  assert.equal(
    requests[0].updateCells.start.rowIndex,
    7
  );

  assert.equal(
    requests[0].updateCells.start.sheetId,
    101
  );

  assert.equal(
    requests[1].appendCells.sheetId,
    102
  );

  assert.equal(
    requests[1].appendCells.rows.length,
    2
  );
});

test("New session notes cannot become spreadsheet formulas", () => {
  const session = createSession(
    information({
      sessionNotes: "=SUM(A1:A10)",
    })
  );

  const snapshot = {
    schema: {
      tabs: {
        sessions: {
          sheetId: 1,
        },

        observations: {
          sheetId: 2,
        },
      },
    },

    sessionIndex: new Map(),

    observationIndex: new Map(),
  };

  const requests =
    buildSessionWriteRequests(
      snapshot,
      session
    );

  const cell =
    requests[0]
      .appendCells
      .rows[0]
      .values[16]
      .userEnteredValue;

  assert.equal(
    cell.stringValue,
    "=SUM(A1:A10)"
  );

  assert.equal(
    cell.formulaValue,
    undefined
  );
});

/* ---------- Session-specific analysis ---------- */

test("Editing notes changes the analysis content hash", () => {
  const session = createSession(
    information()
  );

  const original = passing();

  const first = updateSession(
    session,

    saveBody(session, [original])
  );

  const second = updateSession(
    first,

    saveBody(
      first,

      [
        {
          ...original,

          notes: "Corrected notes.",
        },
      ]
    )
  );

  assert.notEqual(
    sessionContentHash(first),

    sessionContentHash(second)
  );
});

test("Editing actions changes the analysis content hash", () => {
  const session = createSession(
    information()
  );

  const original = passing();

  const first = updateSession(
    session,

    saveBody(session, [original])
  );

  const second = updateSession(
    first,

    saveBody(
      first,

      [
        {
          ...original,

          taps: [3, 3, 3],
        },
      ]
    )
  );

  assert.notEqual(
    sessionContentHash(first),

    sessionContentHash(second)
  );
});

test("Changing only revision does not invalidate analysis", () => {
  const session = createSession(
    information()
  );

  const changed = {
    ...session,

    revision: 100,
  };

  assert.equal(
    sessionContentHash(session),

    sessionContentHash(changed)
  );
});

test("Deleted observations are excluded from AI input", () => {
  const session = createSession(
    information()
  );

  const original = passing({
    notes: "This observation was deleted.",
  });

  const saved = updateSession(
    session,

    saveBody(session, [original])
  );

  const removed = updateSession(
    saved,

    saveBody(
      saved,

      [],

      {
        deletedObservationIds: [
          original.observationId,
        ],
      }
    )
  );

  const entries =
    buildSessionAnalysisEntries(
      removed
    );

  assert.equal(
    JSON.stringify(entries).includes(
      "This observation was deleted."
    ),

    false
  );
});

test("AI input includes only the selected session", () => {
  const first = createSession(
    information({
      sessionNotes: "First session notes.",
    })
  );

  const second = createSession(
    information({
      sessionNotes: "Second session notes.",
    })
  );

  const entries =
    buildSessionAnalysisEntries(first);

  const serialized = JSON.stringify(
    entries
  );

  assert.ok(
    serialized.includes(
      "First session notes."
    )
  );

  assert.equal(
    serialized.includes(
      second.information.sessionNotes
    ),

    false
  );
});

test("AI input contains player evaluation", () => {
  const session = createSession(
    information({
      playerRating: 4,

      playerEnjoyment: 5,

      playerReflection:
        "I enjoyed playing in midfield.",
    })
  );

  const entries =
    buildSessionAnalysisEntries(
      session
    );

  const serialized = JSON.stringify(
    entries
  );

  assert.ok(
    serialized.includes(
      "I enjoyed playing in midfield."
    )
  );

  assert.ok(
    serialized.includes(
      "4/5"
    )
  );
});

test("AI input excludes video URL and location fields", () => {
  const session = createSession(
    information({
      videoUrl:
        "https://example.com/private-video",

      location:
        "Private training location",
    })
  );

  const serialized = JSON.stringify(
    buildSessionAnalysisEntries(
      session
    )
  );

  assert.equal(
    serialized.includes(
      session.information.videoUrl
    ),

    false
  );

  assert.equal(
    serialized.includes(
      session.information.location
    ),

    false
  );
});