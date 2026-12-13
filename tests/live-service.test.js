/**
 * Learning4Kids
 * Phase 3B — Live service integration tests.
 */

import test from "node:test";

import assert from "node:assert/strict";

import {
  createSession,
  createSessionId,
  createObservationId,
  createRequestId,
  createSessionRow,
  createSessionObservationRow,
  updateSession,
  finishSession,
  recordSessionRequest,
} from "../shared/session.js";

import {
  createLiveSession,
  addLiveSkill,
  startLiveTimer,
  pauseLiveTimer,
  recordLiveAction,
  addLiveNote,
  markLiveMoment,
  setLivePeriod,
  setLiveObservationNotes,
  createLiveFinishRequest,
} from "../shared/live.js";

import {
  LIVE_SCHEMA_VERSION,
  LIVE_EVENT_HEADER,
  LIVE_EVENT_TAB,
  validateLiveTableNames,
  validateLiveHeader,
  buildLiveSchemaRequests,
} from "../lib/live-schema.js";

import {
  createLiveEventRow,
  liveEventFromRow,
  indexLiveEvents,
  buildLiveEventAppendRequest,
  buildLiveWriteRequests,
  writeLiveSnapshot,
} from "../lib/live-store.js";

import {
  createOperationQueue,
  createQueuedSessionService,
  createLiveService,
  validateLiveFinishRequest,
  liveInformationForSave,
  formatLiveAnnotation,
} from "../lib/live-service.js";

import {
  sessionRequestHash,
} from "../lib/session-service.js";

/* ---------- Constants ---------- */

const NOW = Date.parse(
  "2026-05-10T15:00:00.000Z"
);

const STAMP =
  new Date(NOW).toISOString();

const PASSING =
  "monthly.technical.passing";

const SCANNING =
  "monthly.boldholder.scanning";

const DECISIONS =
  "weekly.decision-making";

/* ---------- Helpers ---------- */

function session(overrides = {}) {
  return createSession(
    {
      date: "2026-05-10",

      type: "Match",

      title: "Sunday match",

      opponentLevel: "A",

      position: "Midfielder",

      ...overrides,
    },

    {
      now: STAMP,
    }
  );
}

function liveDraft(original) {
  const live = createLiveSession(
    original,

    {
      now: NOW,
    }
  );

  addLiveSkill(
    live,
    PASSING,
    NOW
  );

  addLiveSkill(
    live,
    SCANNING,
    NOW
  );

  addLiveSkill(
    live,
    DECISIONS,
    NOW
  );

  startLiveTimer(
    live,
    NOW
  );

  return live;
}

function completeDraft(original) {
  const live = liveDraft(original);

  recordLiveAction(
    live,
    PASSING,
    3,
    NOW + 1000
  );

  recordLiveAction(
    live,
    SCANNING,
    2,
    NOW + 2000
  );

  recordLiveAction(
    live,
    DECISIONS,
    1,
    NOW + 3000
  );

  addLiveNote(
    live,
    "Good movement.",
    PASSING,
    NOW + 4000
  );

  markLiveMoment(
    live,
    "Created a chance.",
    SCANNING,
    NOW + 5000
  );

  setLivePeriod(
    live,
    "second-half",
    NOW + 6000
  );

  recordLiveAction(
    live,
    PASSING,
    0,
    NOW + 7000
  );

  pauseLiveTimer(
    live,
    NOW + 60000
  );

  return live;
}

function finishBody(original) {
  return createLiveFinishRequest(
    completeDraft(original),

    NOW + 61000
  );
}

function status(code) {
  return (error) =>
    error.status === code;
}

/* ---------- In-memory storage ---------- */

function memoryStore(initialSessions = []) {
  const sessions = new Map();

  const eventRows = [];

  let writes = 0;

  let failNextWrite = false;

  let loseNextResponse = false;

  for (const original of initialSessions) {
    sessions.set(
      original.sessionId,

      structuredClone(original)
    );
  }

  return {
    sessions,

    eventRows,

    get writes() {
      return writes;
    },

    failNext() {
      failNextWrite = true;
    },

    loseResponse() {
      loseNextResponse = true;
    },

    async read() {
      const sessionIndex = new Map();

      const observationIndex = new Map();

      let sessionRowIndex = 1;

      let observationRowIndex = 1;

      for (const item of sessions.values()) {
        sessionIndex.set(
          item.sessionId,

          {
            rowIndex: sessionRowIndex++,

            row: createSessionRow(item),
          }
        );

        for (const observation of item.observations) {
          observationIndex.set(
            observation.observationId,

            {
              rowIndex: observationRowIndex++,

              row: createSessionObservationRow(
                observation
              ),
            }
          );
        }
      }

      return {
        sheetId: "testSpreadsheet",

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

        liveTab: {
          sheetId: "testSpreadsheet",

          tabId: 103,

          title: LIVE_EVENT_TAB,
        },

        sessions: structuredClone(sessions),

        sessionIndex,

        observationIndex,

        ...indexLiveEvents(eventRows),
      };
    },

    async write(
      snapshot,
      updated,
      live,
      requestId
    ) {
      /*
       * Build and validate the actual production
       * Google Sheets requests before simulating
       * a successful atomic write.
       */

      buildLiveWriteRequests(
        snapshot,

        updated,

        live,

        requestId,

        STAMP
      );

      if (failNextWrite) {
        failNextWrite = false;

        throw new Error(
          "Simulated storage failure."
        );
      }

      const rows = live.events.map(
        (event, index) =>
          createLiveEventRow(
            event,

            updated,

            requestId,

            index + 1,

            STAMP
          )
      );

      sessions.set(
        updated.sessionId,

        structuredClone(updated)
      );

      eventRows.push(
        ...structuredClone(rows)
      );

      writes++;

      if (loseNextResponse) {
        loseNextResponse = false;

        throw new Error(
          "Simulated lost response."
        );
      }

      return updated;
    },
  };
}

function setup(overrides = {}) {
  const original = session(overrides);

  const store = memoryStore(
    [original]
  );

  const service = createLiveService(
    store
  );

  return {
    original,

    store,

    service,
  };
}

/* ---------- Schema ---------- */

test("Live schema version is 1", () => {
  assert.equal(
    LIVE_SCHEMA_VERSION,
    1
  );
});

test("Live events has 22 columns", () => {
  assert.equal(
    LIVE_EVENT_HEADER.length,
    22
  );
});

test("Live event header is immutable", () => {
  assert.ok(
    Object.isFrozen(LIVE_EVENT_HEADER)
  );
});

test("Live event columns are unique", () => {
  assert.equal(
    new Set(LIVE_EVENT_HEADER).size,

    LIVE_EVENT_HEADER.length
  );
});

test("Live configuration is valid", () => {
  assert.equal(
    validateLiveTableNames(),
    true
  );
});

test("Correct live header is accepted", () => {
  assert.equal(
    validateLiveHeader(
      [...LIVE_EVENT_HEADER]
    ),

    true
  );
});

test("Additional spreadsheet columns are preserved", () => {
  assert.equal(
    validateLiveHeader([
      ...LIVE_EVENT_HEADER,

      "Custom notes",
    ]),

    true
  );
});

test("An incompatible existing header is rejected", () => {
  assert.throws(
    () => validateLiveHeader([
      "Unknown ID",

      "Other data",
    ])
  );
});

test("Incomplete live headers are rejected", () => {
  assert.throws(
    () => validateLiveHeader(
      LIVE_EVENT_HEADER.slice(0, 10)
    )
  );
});

test("New live schema creates the correct tab", () => {
  const requests =
    buildLiveSchemaRequests(103);

  assert.equal(
    requests[0]
      .addSheet
      .properties
      .title,

    LIVE_EVENT_TAB
  );

  assert.equal(
    requests[0]
      .addSheet
      .properties
      .sheetId,

    103
  );
});

test("Live schema freezes the header row", () => {
  const requests =
    buildLiveSchemaRequests(103);

  assert.equal(
    requests[0]
      .addSheet
      .properties
      .gridProperties
      .frozenRowCount,

    1
  );
});

test("Live header contains all expected cells", () => {
  const requests =
    buildLiveSchemaRequests(103);

  assert.equal(
    requests[1]
      .updateCells
      .rows[0]
      .values.length,

    LIVE_EVENT_HEADER.length
  );
});

/* ---------- Open live session ---------- */

test("An active session opens in live mode", async () => {
  const {
    service,
    original,
  } = setup();

  const result = await service.open({
    sessionId: original.sessionId,
  });

  assert.equal(result.ok, true);

  assert.equal(
    result.live.sessionId,

    original.sessionId
  );

  assert.equal(
    result.live.timer.running,
    false
  );

  assert.equal(
    result.live.baseRevision,
    0
  );
});

test("Opening a live session does not save observations", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  await service.open({
    sessionId: original.sessionId,
  });

  assert.equal(store.writes, 0);

  assert.equal(
    store.eventRows.length,
    0
  );
});

test("Unknown live sessions return 404", async () => {
  const { service } = setup();

  await assert.rejects(
    service.open({
      sessionId: createSessionId(),
    }),

    status(404)
  );
});

test("Invalid live session IDs return 400", async () => {
  const { service } = setup();

  await assert.rejects(
    service.open({
      sessionId: "invalid",
    }),

    status(400)
  );
});

test("Finished sessions cannot enter live mode", async () => {
  const original = finishSession(
    session({
      sessionNotes: "Completed.",
    })
  );

  const store = memoryStore(
    [original]
  );

  const service =
    createLiveService(store);

  await assert.rejects(
    service.open({
      sessionId: original.sessionId,
    }),

    status(409)
  );
});

/* ---------- Finish validation ---------- */

test("A valid live finish request is accepted", () => {
  const original = session();

  const body = finishBody(original);

  assert.equal(
    validateLiveFinishRequest(body),
    true
  );
});

test("Running timers cannot be finished", async () => {
  const {
    service,
    original,
  } = setup();

  const live = liveDraft(original);

  await assert.rejects(
    service.finish({
      sessionId: original.sessionId,

      requestId: createRequestId(),

      expectedRevision: original.revision,

      live,
    }),

    status(409)
  );
});

test("Cross-session finish requests are rejected", async () => {
  const {
    service,
    original,
  } = setup();

  const body = finishBody(original);

  body.sessionId = createSessionId();

  await assert.rejects(
    service.finish(body),

    status(409)
  );
});

test("Mismatched request revisions are rejected", async () => {
  const {
    service,
    original,
  } = setup();

  const body = finishBody(original);

  body.expectedRevision++;

  await assert.rejects(
    service.finish(body),

    status(409)
  );
});

test("Tampered action histories are rejected", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  const body = finishBody(original);

  body.live.observations[
    PASSING
  ].taps[0] = 0;

  await assert.rejects(
    service.finish(body),

    status(400)
  );

  assert.equal(store.writes, 0);
});

test("Tampered session information is rejected", async () => {
  const {
    service,
    original,
  } = setup();

  const body = finishBody(original);

  body.live.information.title =
    "Unexpected replacement";

  await assert.rejects(
    service.finish(body),

    status(409)
  );
});

test("A completely empty live session cannot finish", async () => {
  const {
    service,
    original,
  } = setup();

  const live =
    createLiveSession(original);

  const body =
    createLiveFinishRequest(live);

  await assert.rejects(
    service.finish(body),

    status(400)
  );
});

/* ---------- Atomic saving ---------- */

test("Live finish saves all observations together", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  const body = finishBody(original);

  const result = await service.finish(
    body
  );

  assert.equal(result.ok, true);

  assert.equal(
    result.session.status,
    "finished"
  );

  assert.equal(
    result.session.observations.length,
    3
  );

  assert.equal(
    result.session.summary.totalActions,
    4
  );

  assert.equal(
    result.session.summary.weeklyObservations,
    1
  );

  assert.equal(
    result.session.summary.monthlyObservations,
    2
  );

  assert.equal(store.writes, 1);
});

test("All timestamped events are saved", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  const body = finishBody(original);

  const result = await service.finish(
    body
  );

  assert.equal(
    result.live.eventsSaved,

    body.live.events.length
  );

  assert.equal(
    store.eventRows.length,

    body.live.events.length
  );
});

test("The server recalculates the monthly rating", async () => {
  const {
    service,
    original,
  } = setup();

  const body = finishBody(original);

  body.live.observations[
    PASSING
  ].score = 5;

  const result = await service.finish(
    body
  );

  const observation =
    result.session.observations.find(
      (item) => item.skillId === PASSING
    );

  assert.deepEqual(
    observation.taps,

    [3, 0]
  );

  assert.equal(
    observation.statistics.percentage,
    50
  );

  assert.equal(observation.score, 3);
});

test("A zero-point action remains numeric zero", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  await service.finish(
    finishBody(original)
  );

  const zero = store.eventRows.find(
    (row) =>
      row[6] === "action" &&
      row[19] === 0
  );

  assert.ok(zero);

  assert.equal(zero[19], 0);
});

test("Live timer supplies missing session duration", async () => {
  const {
    service,
    original,
  } = setup();

  const result = await service.finish(
    finishBody(original)
  );

  assert.equal(
    result.session.information.durationMinutes,

    1
  );
});

test("Manual session duration is preserved", async () => {
  const {
    service,
    original,
  } = setup({
    durationMinutes: 75,
  });

  const result = await service.finish(
    finishBody(original)
  );

  assert.equal(
    result.session.information.durationMinutes,

    75
  );
});

test("Quick notes are included in session review notes", async () => {
  const {
    service,
    original,
  } = setup({
    sessionNotes: "Original notes.",
  });

  const result = await service.finish(
    finishBody(original)
  );

  const notes =
    result.session.information.sessionNotes;

  assert.ok(
    notes.includes("Original notes.")
  );

  assert.ok(
    notes.includes("Good movement.")
  );

  assert.ok(
    notes.includes("Created a chance.")
  );
});

test("Quick notes can finish a session without actions", async () => {
  const {
    service,
    original,
  } = setup();

  const live =
    createLiveSession(original);

  addLiveNote(
    live,

    "Good effort."
  );

  const result = await service.finish(
    createLiveFinishRequest(live)
  );

  assert.equal(
    result.session.status,
    "finished"
  );

  assert.equal(
    result.session.observations.length,
    0
  );

  assert.equal(
    result.live.eventsSaved,
    1
  );
});

test("Notes-only skill observations have no artificial score", async () => {
  const {
    service,
    original,
  } = setup();

  const live =
    createLiveSession(original);

  addLiveSkill(live, PASSING);

  setLiveObservationNotes(
    live,

    PASSING,

    "Good positioning."
  );

  const result = await service.finish(
    createLiveFinishRequest(live)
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

test("Large annotation sets do not overwrite existing notes", () => {
  const original = session({
    sessionNotes: "A".repeat(10000),
  });

  const live =
    createLiveSession(original);

  addLiveNote(
    live,

    "Additional note."
  );

  const information =
    liveInformationForSave(
      original,

      live
    );

  assert.equal(
    information.sessionNotes,

    original.information.sessionNotes
  );
});

/* ---------- Duplicate protection ---------- */

test("Retrying live finish does not duplicate events", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  const body = finishBody(original);

  const first = await service.finish(
    body
  );

  const retry = await service.finish(
    body
  );

  assert.equal(first.duplicate, false);

  assert.equal(retry.duplicate, true);

  assert.equal(store.writes, 1);

  assert.equal(
    store.eventRows.length,

    body.live.events.length
  );
});

test("Changed content cannot reuse a request ID", async () => {
  const {
    service,
    original,
  } = setup();

  const body = finishBody(original);

  await service.finish(body);

  const modified = structuredClone(
    body
  );

  modified.live.observations[
    PASSING
  ].notes = "Changed.";

  await assert.rejects(
    service.finish(modified),

    status(409)
  );
});

test("Concurrent identical live requests produce one write", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  const body = finishBody(original);

  const results = await Promise.all([
    service.finish(body),

    service.finish(body),

    service.finish(body),
  ]);

  assert.equal(store.writes, 1);

  assert.equal(
    results.filter(
      (item) => item.duplicate
    ).length,

    2
  );
});

test("Concurrent conflicting finish requests cannot overwrite each other", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  const first = finishBody(original);

  const second = finishBody(original);

  const results =
    await Promise.allSettled([
      service.finish(first),

      service.finish(second),
    ]);

  assert.equal(
    results.filter(
      (item) => item.status === "fulfilled"
    ).length,

    1
  );

  assert.equal(store.writes, 1);

  const rejected = results.find(
    (item) => item.status === "rejected"
  );

  assert.equal(
    rejected.reason.status,
    409
  );
});

test("A failed write preserves the original session and events", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  store.failNext();

  await assert.rejects(
    service.finish(
      finishBody(original)
    ),

    /Simulated storage failure/
  );

  assert.equal(store.writes, 0);

  assert.equal(
    store.eventRows.length,
    0
  );

  const current = store.sessions.get(
    original.sessionId
  );

  assert.equal(current.status, "active");

  assert.equal(current.revision, 0);

  assert.equal(
    current.observations.length,
    0
  );
});

test("A lost confirmation can be safely retried", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  const body = finishBody(original);

  store.loseResponse();

  await assert.rejects(
    service.finish(body),

    /Simulated lost response/
  );

  const result = await service.finish(
    body
  );

  assert.equal(result.duplicate, true);

  assert.equal(store.writes, 1);

  assert.equal(
    store.eventRows.length,

    body.live.events.length
  );
});

/* ---------- Existing observations ---------- */

test("Existing actions are preserved without invented timestamps", async () => {
  const original = session();

  const observationId =
    createObservationId();

  const saved = updateSession(
    original,

    {
      expectedRevision: 0,

      information: original.information,

      observations: [
        {
          observationId,

          skillId: PASSING,

          source: "monthly",

          taps: [3, 2, 1],

          notes: "Existing note.",
        },
      ],
    }
  );

  const store = memoryStore(
    [saved]
  );

  const service =
    createLiveService(store);

  const live =
    createLiveSession(saved);

  startLiveTimer(live, NOW);

  recordLiveAction(
    live,

    PASSING,

    0,

    NOW + 1000
  );

  pauseLiveTimer(
    live,

    NOW + 2000
  );

  const result = await service.finish(
    createLiveFinishRequest(live)
  );

  const observation =
    result.session.observations[0];

  assert.equal(
    observation.observationId,

    observationId
  );

  assert.deepEqual(
    observation.taps,

    [3, 2, 1, 0]
  );

  assert.equal(
    observation.notes,

    "Existing note."
  );

  assert.equal(
    store.eventRows.length,
    1
  );
});

/* ---------- Timeline ---------- */

test("Saved timeline returns the correct event counts", async () => {
  const {
    service,
    original,
  } = setup();

  await service.finish(
    finishBody(original)
  );

  const timeline =
    await service.timeline({
      sessionId: original.sessionId,
    });

  assert.equal(timeline.totalEvents, 7);

  assert.equal(timeline.totalActions, 4);

  assert.equal(timeline.totalNotes, 1);

  assert.equal(timeline.totalMoments, 1);
});

test("Saved timeline preserves event order", async () => {
  const {
    service,
    original,
  } = setup();

  const body = finishBody(original);

  await service.finish(body);

  const result =
    await service.timeline({
      sessionId: original.sessionId,
    });

  assert.deepEqual(
    result.events.map(
      (event) => event.eventId
    ),

    body.live.events.map(
      (event) => event.eventId
    )
  );
});

test("Separate sessions retain separate timelines", async () => {
  const first = session();

  const second = session();

  const store = memoryStore([
    first,

    second,
  ]);

  const service =
    createLiveService(store);

  await service.finish(
    finishBody(first)
  );

  await service.finish(
    finishBody(second)
  );

  const result =
    await service.timeline({
      sessionId: first.sessionId,
    });

  assert.equal(
    result.totalEvents,
    7
  );

  assert.ok(
    result.events.every(
      (event) =>
        event.sessionId === first.sessionId
    )
  );
});

test("A stored event ID cannot be reused in another session", async () => {
  const first = session();

  const second = session();

  const store = memoryStore([
    first,

    second,
  ]);

  const service =
    createLiveService(store);

  const body = finishBody(first);

  await service.finish(body);

  const other = finishBody(second);

  other.live.events[0].eventId =
    body.live.events[0].eventId;

  await assert.rejects(
    service.finish(other),

    status(409)
  );

  assert.equal(store.writes, 1);
});

/* ---------- Draft compatibility ---------- */

test("Matching live revisions are compatible", async () => {
  const {
    service,
    original,
  } = setup();

  const result = await service.check({
    sessionId: original.sessionId,

    expectedRevision: original.revision,

    live: completeDraft(original),
  });

  assert.equal(
    result.compatible,
    true
  );
});

test("Stale live drafts are detected", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  const updated = updateSession(
    original,

    {
      expectedRevision: 0,

      information: original.information,

      observations: [],
    }
  );

  store.sessions.set(
    original.sessionId,

    updated
  );

  const result = await service.check({
    sessionId: original.sessionId,

    expectedRevision: original.revision,
  });

  assert.equal(
    result.compatible,
    false
  );

  await assert.rejects(
    service.finish(
      finishBody(original)
    ),

    status(409)
  );
});

/* ---------- Spreadsheet serialization ---------- */

test("Event rows can be reconstructed", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  const body = finishBody(original);

  await service.finish(body);

  const event = liveEventFromRow(
    store.eventRows[0]
  );

  assert.equal(
    event.eventId,

    body.live.events[0].eventId
  );

  assert.equal(event.type, "action");

  assert.equal(event.points, 3);

  assert.equal(event.elapsedMs, 1000);

  assert.equal(
    event.period,

    "first-half"
  );
});

test("All event rows match the header length", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  await service.finish(
    finishBody(original)
  );

  for (const row of store.eventRows) {
    assert.equal(
      row.length,

      LIVE_EVENT_HEADER.length
    );
  }
});

test("Formula-like quick notes remain plain spreadsheet text", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  const live =
    createLiveSession(original);

  addLiveNote(
    live,

    "=SUM(A1:A10)"
  );

  await service.finish(
    createLiveFinishRequest(live)
  );

  const request =
    buildLiveEventAppendRequest(
      103,

      store.eventRows
    );

  const value =
    request
      .appendCells
      .rows[0]
      .values[20]
      .userEnteredValue;

  assert.equal(
    value.stringValue,

    "=SUM(A1:A10)"
  );

  assert.equal(
    value.formulaValue,

    undefined
  );
});

test("Duplicate spreadsheet event IDs are rejected", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  await service.finish(
    finishBody(original)
  );

  assert.throws(
    () => indexLiveEvents([
      store.eventRows[0],

      store.eventRows[0],
    ]),

    /Duplicate stored live event/
  );
});

test("Live annotations include period and time", () => {
  const original = session();

  const live = completeDraft(original);

  const note = live.events.find(
    (event) => event.type === "note"
  );

  const text =
    formatLiveAnnotation(note);

  assert.ok(text.includes("00:04"));

  assert.ok(text.includes("First half"));

  assert.ok(text.includes("Passing"));
});

/* ---------- Actual atomic request construction ---------- */

test("One batch contains session, observations and live events", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  const snapshot = await store.read();

  const body = finishBody(original);

  await service.finish(body);

  const finished = store.sessions.get(
    original.sessionId
  );

  const requests =
    buildLiveWriteRequests(
      snapshot,

      finished,

      body.live,

      body.requestId,

      STAMP
    );

  assert.equal(requests.length, 3);

  assert.equal(
    requests[0]
      .updateCells
      .start
      .sheetId,

    101
  );

  assert.equal(
    requests[1]
      .appendCells
      .sheetId,

    102
  );

  assert.equal(
    requests[2]
      .appendCells
      .sheetId,

    103
  );

  assert.equal(
    requests[2]
      .appendCells
      .rows.length,

    7
  );
});

test("Google Sheets receives exactly one atomic write request", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  const snapshot = await store.read();

  const body = finishBody(original);

  await service.finish(body);

  const finished = store.sessions.get(
    original.sessionId
  );

  const calls = [];

  async function fakeGoogleRequest(
    sheetId,
    suffix,
    options
  ) {
    calls.push({
      sheetId,

      suffix,

      options,
    });

    return {};
  }

  await writeLiveSnapshot(
    snapshot,

    finished,

    body.live,

    body.requestId,

    fakeGoogleRequest
  );

  assert.equal(calls.length, 1);

  assert.equal(
    calls[0].suffix,

    ":batchUpdate"
  );

  assert.equal(
    calls[0].options.method,

    "POST"
  );

  assert.equal(
    calls[0].options.data.requests.length,

    3
  );
});

test("Different spreadsheets cannot receive the same atomic save", async () => {
  const {
    service,
    original,
    store,
  } = setup();

  const snapshot = await store.read();

  const body = finishBody(original);

  await service.finish(body);

  const finished = store.sessions.get(
    original.sessionId
  );

  snapshot.liveTab.sheetId =
    "anotherSpreadsheet";

  assert.throws(
    () => buildLiveWriteRequests(
      snapshot,

      finished,

      body.live,

      body.requestId
    ),

    /same spreadsheet/
  );
});

/* ---------- Shared operation queue ---------- */

test("Shared operation queue executes requests sequentially", async () => {
  const queue = createOperationQueue();

  const order = [];

  await Promise.all([
    queue(async () => {
      order.push("first-start");

      await new Promise(
        (resolve) => setTimeout(resolve, 10)
      );

      order.push("first-end");
    }),

    queue(async () => {
      order.push("second");
    }),
  ]);

  assert.deepEqual(
    order,

    [
      "first-start",

      "first-end",

      "second",
    ]
  );
});

test("One failed operation does not block later operations", async () => {
  const queue = createOperationQueue();

  await assert.rejects(
    queue(async () => {
      throw new Error("Failed operation.");
    }),

    /Failed operation/
  );

  const result = await queue(
    async () => "success"
  );

  assert.equal(result, "success");
});

test("Normal session and live writes share the same queue", async () => {
  const queue = createOperationQueue();

  const original = session();

  const store = memoryStore(
    [original]
  );

  const liveService = createLiveService(
    store,

    queue
  );

  const normalService =
    createQueuedSessionService(
      {
        async save() {
          await new Promise(
            (resolve) => setTimeout(resolve, 10)
          );

          const current = store.sessions.get(
            original.sessionId
          );

          const updated = updateSession(
            current,

            {
              expectedRevision:
                current.revision,

              information:
                current.information,

              observations: [],
            }
          );

          store.sessions.set(
            updated.sessionId,

            updated
          );

          return {
            ok: true,
          };
        },
      },

      queue
    );

  const results =
    await Promise.allSettled([
      normalService.save({}),

      liveService.finish(
        finishBody(original)
      ),
    ]);

  assert.equal(
    results[0].status,
    "fulfilled"
  );

  assert.equal(
    results[1].status,
    "rejected"
  );

  assert.equal(
    results[1].reason.status,
    409
  );

  assert.equal(store.writes, 0);
});

/* ---------- Request identity ---------- */

test("Live request hashing is separate from ordinary finishing", () => {
  const body = finishBody(
    session()
  );

  assert.notEqual(
    sessionRequestHash(
      "live-finish",

      body
    ),

    sessionRequestHash(
      "finish",

      body
    )
  );
});

test("Live request identity is recorded in the finished session", async () => {
  const {
    original,
    service,
    store,
  } = setup();

  const body = finishBody(original);

  await service.finish(body);

  const stored = store.sessions.get(
    original.sessionId
  );

  const expected = recordSessionRequest(
    stored,

    body.requestId,

    sessionRequestHash(
      "live-finish",

      body
    )
  );

  assert.equal(
    stored.lastRequestId,

    expected.lastRequestId
  );

  assert.equal(
    stored.lastRequestHash,

    expected.lastRequestHash
  );
});