import test from "node:test";

import assert from "node:assert/strict";

import {
  once,
} from "node:events";

import {
  createSession,
  createSessionId,
  createRequestId,
  createObservationId,
  createSessionRow,
  createSessionObservationRow,
  updateSession,
  finishSession,
  activeObservations,
} from "../shared/session.js";

import {
  createDeleteSessionService,
} from "../lib/delete-session.js";

import {
  createSessionService,
} from "../lib/session-service.js";

import {
  buildSessionWriteRequests,
} from "../lib/session-store.js";

import {
  createAppServer,
} from "../server.js";

/* ---------- Helpers ---------- */

function originalSession() {
  return createSession({
    date: "2026-05-10",

    type: "Match",

    title: "Sunday match",
  });
}

function savedSession() {
  const original = originalSession();

  return updateSession(
    original,

    {
      expectedRevision: 0,

      information: original.information,

      observations: [
        {
          observationId:
            createObservationId(),

          skillId:
            "monthly.technical.passing",

          source: "monthly",

          taps: [3, 2, 1, 0],

          notes: "Good passing.",
        },

        {
          observationId:
            createObservationId(),

          skillId:
            "weekly.decision-making",

          source: "weekly",

          taps: [3, 2],

          notes: "",
        },
      ],
    }
  );
}

function memoryStore(original) {
  const sessions = new Map([
    [
      original.sessionId,

      structuredClone(original),
    ],
  ]);

  let writes = 0;

  let failNext = false;

  return {
    sessions,

    get writes() {
      return writes;
    },

    failNextWrite() {
      failNext = true;
    },

    async read() {
      const sessionIndex = new Map();

      const observationIndex = new Map();

      let sessionRow = 1;

      let observationRow = 1;

      for (const item of sessions.values()) {
        sessionIndex.set(
          item.sessionId,

          {
            rowIndex: sessionRow++,

            row: createSessionRow(item),
          }
        );

        for (const observation of item.observations) {
          observationIndex.set(
            observation.observationId,

            {
              rowIndex: observationRow++,

              row: createSessionObservationRow(
                observation
              ),
            }
          );
        }
      }

      return {
        sessions: structuredClone(sessions),

        sessionIndex,

        observationIndex,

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
      };
    },

    async write(snapshot, session) {
      buildSessionWriteRequests(
        snapshot,
        session
      );

      if (failNext) {
        failNext = false;

        throw new Error(
          "Simulated storage failure."
        );
      }

      writes++;

      sessions.set(
        session.sessionId,

        structuredClone(session)
      );
    },
  };
}

function bodyFor(session) {
  return {
    sessionId: session.sessionId,

    requestId: createRequestId(),

    expectedRevision: session.revision,

    confirmed: true,
  };
}

function setup(session = savedSession()) {
  const store = memoryStore(session);

  return {
    session,

    store,

    remove: createDeleteSessionService(
      store
    ),

    service: createSessionService(
      store
    ),
  };
}

function status(expected) {
  return (error) =>
    error.status === expected;
}

/* ---------- Deletion ---------- */

test("An empty active session can be deleted", async () => {
  const {
    session,
    remove,
    store,
  } = setup(originalSession());

  const result = await remove(
    bodyFor(session)
  );

  assert.equal(result.ok, true);

  assert.equal(result.deleted, true);

  assert.equal(store.writes, 1);
});

test("An active session with observations can be deleted", async () => {
  const {
    session,
    remove,
    store,
  } = setup();

  const result = await remove(
    bodyFor(session)
  );

  assert.equal(
    result.deletedObservations,
    2
  );

  const stored = store.sessions.get(
    session.sessionId
  );

  assert.ok(stored.deletedAt);

  assert.equal(
    activeObservations(stored).length,
    0
  );
});

test("Deletion preserves the spreadsheet observation records", async () => {
  const {
    session,
    remove,
    store,
  } = setup();

  await remove(bodyFor(session));

  const stored = store.sessions.get(
    session.sessionId
  );

  assert.equal(
    stored.observations.length,
    2
  );

  assert.ok(
    stored.observations.every(
      (item) => item.deletedAt
    )
  );
});

test("Deletion increments the session revision", async () => {
  const {
    session,
    remove,
  } = setup();

  const result = await remove(
    bodyFor(session)
  );

  assert.equal(
    result.revision,
    session.revision + 1
  );
});

test("Deleted sessions disappear from history", async () => {
  const {
    session,
    remove,
    service,
  } = setup();

  await remove(bodyFor(session));

  const history = await service.list();

  assert.equal(
    history.sessions.length,
    0
  );
});

test("Deleted sessions cannot be resumed", async () => {
  const {
    session,
    remove,
    service,
  } = setup();

  await remove(bodyFor(session));

  await assert.rejects(
    service.resume({
      sessionId: session.sessionId,
    }),

    status(404)
  );
});

test("Finished sessions cannot be deleted", async () => {
  const finished = finishSession(
    savedSession()
  );

  const {
    remove,
    store,
  } = setup(finished);

  await assert.rejects(
    remove(bodyFor(finished)),

    status(409)
  );

  assert.equal(store.writes, 0);
});

test("Deletion requires explicit confirmation", async () => {
  const {
    session,
    remove,
    store,
  } = setup();

  await assert.rejects(
    remove({
      ...bodyFor(session),

      confirmed: false,
    }),

    status(400)
  );

  assert.equal(store.writes, 0);
});

test("Invalid session IDs are rejected", async () => {
  const {
    session,
    remove,
  } = setup();

  await assert.rejects(
    remove({
      ...bodyFor(session),

      sessionId: "invalid",
    }),

    status(400)
  );
});

test("Unknown sessions return 404", async () => {
  const {
    session,
    remove,
  } = setup();

  await assert.rejects(
    remove({
      ...bodyFor(session),

      sessionId: createSessionId(),
    }),

    status(404)
  );
});

test("Stale deletion revisions are rejected", async () => {
  const {
    session,
    remove,
    store,
  } = setup();

  await assert.rejects(
    remove({
      ...bodyFor(session),

      expectedRevision: 0,
    }),

    status(409)
  );

  assert.equal(store.writes, 0);
});

test("The same deletion request can safely be retried", async () => {
  const {
    session,
    remove,
    store,
  } = setup();

  const body = bodyFor(session);

  const first = await remove(body);

  const second = await remove(body);

  assert.equal(first.duplicate, false);

  assert.equal(second.duplicate, true);

  assert.equal(store.writes, 1);
});

test("Concurrent identical deletion requests produce one write", async () => {
  const {
    session,
    remove,
    store,
  } = setup();

  const body = bodyFor(session);

  const results = await Promise.all([
    remove(body),

    remove(body),

    remove(body),
  ]);

  assert.equal(store.writes, 1);

  assert.equal(
    results.filter(
      (result) => result.duplicate
    ).length,

    2
  );
});

test("A failed deletion leaves the original session unchanged", async () => {
  const {
    session,
    remove,
    store,
  } = setup();

  store.failNextWrite();

  await assert.rejects(
    remove(bodyFor(session)),

    /Simulated storage failure/
  );

  const current = store.sessions.get(
    session.sessionId
  );

  assert.equal(current.deletedAt, null);

  assert.equal(
    current.observations.length,
    2
  );

  assert.equal(store.writes, 0);
});

test("Session and observation deletion uses one atomic batch", async () => {
  const {
    session,
    store,
    remove,
  } = setup();

  const snapshot = await store.read();

  await remove(bodyFor(session));

  const deleted = store.sessions.get(
    session.sessionId
  );

  const requests = buildSessionWriteRequests(
    snapshot,

    deleted
  );

  assert.equal(requests.length, 3);

  assert.equal(
    requests[0].updateCells.start.sheetId,
    101
  );

  assert.equal(
    requests[1].updateCells.start.sheetId,
    102
  );

  assert.equal(
    requests[2].updateCells.start.sheetId,
    102
  );
});

/* ---------- HTTP integration ---------- */

async function testServer(t) {
  const password = "test-password";

  const original = originalSession();

  const {
    remove,
    store,
  } = setup(original);

  const server = createAppServer({
    password,

    logErrors: false,

    deleteSessionService: remove,

    dashboardService: async ({ source }) => ({
      ok: true,

      source,

      sessions: [],

      reviews: [],
    }),
  });

  server.listen(0, "127.0.0.1");

  await once(server, "listening");

  const base =
    `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    server.closeAllConnections();

    await new Promise(
      (resolve) => server.close(resolve)
    );
  });

  async function post(
    path,
    body,
    suppliedPassword = password
  ) {
    return fetch(
      base + path,

      {
        method: "POST",

        headers: {
          "Content-Type": "application/json",

          "X-App-Password": suppliedPassword,
        },

        body: JSON.stringify(body),
      }
    );
  }

  return {
    base,

    post,

    original,

    store,
  };
}

test("Dashboard endpoint requires authentication", async (t) => {
  const { post } = await testServer(t);

  const response = await post(
    "/api/dashboard",

    {
      source: "weekly",
    },

    ""
  );

  assert.equal(response.status, 401);
});

test("Deletion endpoint requires authentication", async (t) => {
  const {
    post,
    original,
    store,
  } = await testServer(t);

  const response = await post(
    "/api/session/delete",

    bodyFor(original),

    ""
  );

  assert.equal(response.status, 401);

  assert.equal(store.writes, 0);
});

test("Deletion endpoint accepts valid active sessions", async (t) => {
  const {
    post,
    original,
  } = await testServer(t);

  const response = await post(
    "/api/session/delete",

    bodyFor(original)
  );

  assert.equal(response.status, 200);

  const result = await response.json();

  assert.equal(result.deleted, true);
});

test("Dashboard endpoint forwards the requested assessment", async (t) => {
  const { post } = await testServer(t);

  const response = await post(
    "/api/dashboard",

    {
      source: "monthly",
    }
  );

  const result = await response.json();

  assert.equal(response.status, 200);

  assert.equal(result.source, "monthly");
});

test("Dashboard static files are available", async (t) => {
  const { base } = await testServer(t);

  for (const path of [
    "/",
    "/app.js",
    "/dashboard.css",
    "/shared/dashboard.js",
    "/delete-session.js",
    "/forms",
    "/forms.js",
  ]) {
    const response = await fetch(
      base + path
    );

    assert.equal(
      response.status,
      200,
      path
    );
  }
});

test("Session deletion script is installed on Sessions and Live", async (t) => {
  const { base } = await testServer(t);

  for (const path of [
    "/sessions",
    "/live",
  ]) {
    const response = await fetch(
      base + path
    );

    const html = await response.text();

    assert.match(
      html,

      /src="\/delete-session\.js"/
    );
  }
});
