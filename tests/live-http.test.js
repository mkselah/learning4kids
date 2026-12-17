/**
 * Learning4Kids
 */

import test from "node:test";

import assert from "node:assert/strict";

import {
  once,
} from "node:events";

import {
  createAppServer,
} from "../server.js";

import {
  createSession,
  createSessionId,
} from "../shared/session.js";

import {
  createLiveSession,
  addLiveSkill,
  startLiveTimer,
  pauseLiveTimer,
  recordLiveAction,
  createLiveFinishRequest,
} from "../shared/live.js";

import {
  createLiveService,
} from "../lib/live-service.js";

const PASSWORD = "integration-test-password";

const PASSING = "monthly.technical.passing";

/* ---------- Test server ---------- */

async function setup(t, overrides = {}) {
  const calls = [];

  const original = createSession({
    date: "2026-05-10",
    type: "Match",
    title: "HTTP test session",
  });

  const live = createLiveSession(original);

  const liveService = {
    async open(body) {
      calls.push(["open", body]);

      return {
        ok: true,
        session: original,
        live,
      };
    },

    async check(body) {
      calls.push(["check", body]);

      return {
        ok: true,
        compatible: true,
        sessionId: original.sessionId,
        revision: original.revision,
      };
    },

    async timeline(body) {
      calls.push(["timeline", body]);

      return {
        ok: true,
        sessionId: original.sessionId,
        events: [],
        totalEvents: 0,
        totalActions: 0,
        totalNotes: 0,
        totalMoments: 0,
      };
    },

    async finish(body) {
      calls.push(["finish", body]);

      return {
        ok: true,
        requestId: body.requestId,
        duplicate: false,
        session: {
          ...original,
          status: "finished",
          revision: 2,
        },
        live: {
          eventsSaved: body.live.events.length,
          revision: 2,
        },
      };
    },
  };

  const sessionService = {};

  for (const operation of [
    "start",
    "get",
    "resume",
    "list",
    "save",
    "finish",
    "reopen",
  ]) {
    sessionService[operation] = async (body) => {
      calls.push([`session:${operation}`, body]);

      return {
        ok: true,
        operation,
        sessions: [],
        session: original,
      };
    };
  }

  const server = createAppServer({
    password: PASSWORD,
    liveService,
    sessionService,
    logErrors: false,
    ...overrides,
  });

  server.listen(0, "127.0.0.1");

  await once(server, "listening");

  const address = server.address();

  const base = `http://127.0.0.1:${address.port}`;

  t.after(async () => {
    server.closeAllConnections();

    await new Promise((resolve) => {
      server.close(resolve);
    });
  });

  async function post(
    pathname,
    body = {},
    password = PASSWORD
  ) {
    return fetch(base + pathname, {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
        "X-App-Password": password,
      },

      body: JSON.stringify(body),
    });
  }

  return {
    server,
    base,
    original,
    live,
    calls,
    post,
  };
}

/* ---------- Health checks ---------- */

test("Health endpoint responds without authentication", async (t) => {
  const { base } = await setup(t);

  const response = await fetch(
    base + "/healthz"
  );

  assert.equal(response.status, 200);

  const result = await response.json();

  assert.equal(result.ok, true);

  assert.equal(result.version, "0.7.0");

  assert.equal(result.service, "learning4kids");
});

test("Health endpoint supports HEAD requests", async (t) => {
  const { base } = await setup(t);

  const response = await fetch(
    base + "/healthz",
    { method: "HEAD" }
  );

  assert.equal(response.status, 200);

  assert.equal(await response.text(), "");
});

/* ---------- Static frontend ---------- */

test("The live page is available", async (t) => {
  const { base } = await setup(t);

  const response = await fetch(base + "/live");

  assert.equal(response.status, 200);

  assert.match(
    response.headers.get("content-type"),
    /text\/html/
  );

  const html = await response.text();

  assert.match(html, /id="timerBtn"/);

  assert.match(html, /id="skillCards"/);

  assert.match(html, /id="finishBtn"/);

  assert.match(html, /src="\/live.js"/);
});

test("Live page supports session query parameters", async (t) => {
  const { base, original } = await setup(t);

  const response = await fetch(
    `${base}/live?sessionId=${original.sessionId}`
  );

  assert.equal(response.status, 200);
});

test("All live JavaScript modules are available", async (t) => {
  const { base } = await setup(t);

  for (const path of [
    "/live.js",
    "/live-api.js",
    "/live-navigation.js",
    "/shared/live.js",
    "/shared/session.js",
    "/shared/scoring.js",
    "/shared/skills.js",
    "/shared/observation.js",
    "/session-api.js",
    "/api.js",
  ]) {
    const response = await fetch(base + path);

    assert.equal(response.status, 200, path);

    assert.match(
      response.headers.get("content-type"),
      /javascript/,
      path
    );

    const content = await response.text();

    assert.ok(content.length > 0, path);
  }
});

test("Live CSS is served using the correct MIME type", async (t) => {
  const { base } = await setup(t);

  const response = await fetch(
    base + "/live.css"
  );

  assert.equal(response.status, 200);

  assert.match(
    response.headers.get("content-type"),
    /text\/css/
  );
});

test("Existing pages load shared live navigation exactly once", async (t) => {
  const { base } = await setup(t);

  for (const pathname of [
    "/",
    "/guide",
    "/sessions",
    "/analysis",
  ]) {
    const response = await fetch(
      base + pathname
    );

    const html = await response.text();

    assert.equal(response.status, 200);

    const scripts = html.match(
      /src="\/live-navigation\.js"/g
    );

    assert.equal(
      scripts?.length,
      1,
      pathname
    );
  }
});

test("The existing dashboard remains available", async (t) => {
  const { base } = await setup(t);

  const response = await fetch(base + "/");

  const html = await response.text();

  assert.match(html, /id="sourceSwitch"/);

  assert.match(html, /src="\/app.js"/);
});

test("The existing sessions page remains available", async (t) => {
  const { base } = await setup(t);

  const response = await fetch(
    base + "/sessions"
  );

  const html = await response.text();

  assert.match(html, /id="historyList"/);

  assert.match(html, /src="\/sessions.js"/);
});

/* ---------- Authentication ---------- */

test("All live API routes require authentication", async (t) => {
  const { post, calls } = await setup(t);

  for (const operation of [
    "open",
    "check",
    "timeline",
    "finish",
  ]) {
    const response = await post(
      `/api/live/${operation}`,
      {},
      ""
    );

    assert.equal(
      response.status,
      401,
      operation
    );
  }

  assert.equal(calls.length, 0);
});

test("Incorrect passwords cannot access live observations", async (t) => {
  const { post, calls } = await setup(t);

  const response = await post(
    "/api/live/open",
    {},
    "wrong-password"
  );

  assert.equal(response.status, 401);

  assert.equal(calls.length, 0);
});

test("GET cannot invoke live API operations", async (t) => {
  const { base, calls } = await setup(t);

  const response = await fetch(
    base + "/api/live/finish"
  );

  assert.equal(response.status, 405);

  assert.equal(
    response.headers.get("allow"),
    "POST"
  );

  assert.equal(calls.length, 0);
});

test("Cross-site API requests are rejected", async (t) => {
  const { base, calls } = await setup(t);

  const response = await fetch(
    base + "/api/live/open",
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
        "X-App-Password": PASSWORD,
        "Sec-Fetch-Site": "cross-site",
      },

      body: "{}",
    }
  );

  assert.equal(response.status, 403);

  assert.equal(calls.length, 0);
});

test("Non-JSON requests are rejected", async (t) => {
  const { base } = await setup(t);

  const response = await fetch(
    base + "/api/live/open",
    {
      method: "POST",

      headers: {
        "Content-Type": "text/plain",
        "X-App-Password": PASSWORD,
      },

      body: "{}",
    }
  );

  assert.equal(response.status, 415);
});

test("Malformed JSON is rejected", async (t) => {
  const { base } = await setup(t);

  const response = await fetch(
    base + "/api/live/open",
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
        "X-App-Password": PASSWORD,
      },

      body: "{invalid",
    }
  );

  assert.equal(response.status, 400);
});

test("JSON arrays are rejected as API request bodies", async (t) => {
  const { post } = await setup(t);

  const response = await post(
    "/api/live/open",
    []
  );

  assert.equal(response.status, 400);
});

/* ---------- Live routes ---------- */

test("The open endpoint forwards the session ID", async (t) => {
  const {
    original,
    post,
    calls,
  } = await setup(t);

  const body = {
    sessionId: original.sessionId,
  };

  const response = await post(
    "/api/live/open",
    body
  );

  assert.equal(response.status, 200);

  const result = await response.json();

  assert.equal(result.ok, true);

  assert.equal(
    result.live.sessionId,
    original.sessionId
  );

  assert.deepEqual(
    calls,
    [["open", body]]
  );
});

test("The compatibility endpoint forwards the live draft", async (t) => {
  const {
    original,
    live,
    post,
    calls,
  } = await setup(t);

  const body = {
    sessionId: original.sessionId,
    expectedRevision: original.revision,
    live,
  };

  const response = await post(
    "/api/live/check",
    body
  );

  assert.equal(response.status, 200);

  const result = await response.json();

  assert.equal(result.compatible, true);

  assert.deepEqual(calls[0], ["check", body]);
});

test("The timeline endpoint returns saved events", async (t) => {
  const {
    original,
    post,
    calls,
  } = await setup(t);

  const body = {
    sessionId: original.sessionId,
  };

  const response = await post(
    "/api/live/timeline",
    body
  );

  assert.equal(response.status, 200);

  const result = await response.json();

  assert.equal(result.totalEvents, 0);

  assert.deepEqual(result.events, []);

  assert.deepEqual(
    calls[0],
    ["timeline", body]
  );
});

test("The finish endpoint preserves the original request ID", async (t) => {
  const {
    live,
    post,
    calls,
  } = await setup(t);

  addLiveSkill(live, PASSING);

  startLiveTimer(live);

  recordLiveAction(live, PASSING, 3);

  pauseLiveTimer(live);

  const body = createLiveFinishRequest(live);

  const response = await post(
    "/api/live/finish",
    body
  );

  assert.equal(response.status, 200);

  const result = await response.json();

  assert.equal(
    result.requestId,
    body.requestId
  );

  assert.equal(result.live.eventsSaved, 1);

  assert.equal(
    result.session.status,
    "finished"
  );

  assert.deepEqual(
    calls[0],
    ["finish", body]
  );
});

/* ---------- Actual live service validation ---------- */

test("Invalid session IDs are rejected by the real live service", async (t) => {
  const service = createLiveService({
    async read() {
      throw new Error(
        "Storage should not be called."
      );
    },
  });

  const { post } = await setup(t, {
    liveService: service,
  });

  const response = await post(
    "/api/live/open",
    {
      sessionId: "invalid",
    }
  );

  assert.equal(response.status, 400);
});

test("Unknown sessions return HTTP 404", async (t) => {
  const service = createLiveService({
    async read() {
      return {
        sessions: new Map(),
      };
    },
  });

  const { post } = await setup(t, {
    liveService: service,
  });

  const response = await post(
    "/api/live/open",
    {
      sessionId: createSessionId(),
    }
  );

  assert.equal(response.status, 404);
});

test("Running timers are rejected by the real finish service", async (t) => {
  const service = createLiveService({
    async read() {
      throw new Error(
        "Storage should not be called."
      );
    },
  });

  const { live, post } = await setup(t, {
    liveService: service,
  });

  const body = createLiveFinishRequest(live);

  startLiveTimer(body.live);

  const response = await post(
    "/api/live/finish",
    body
  );

  assert.equal(response.status, 409);
});

/* ---------- Existing Phase 2 API ---------- */

test("Existing session routes remain connected", async (t) => {
  const {
    post,
    original,
    calls,
  } = await setup(t);

  for (const operation of [
    "start",
    "get",
    "resume",
    "list",
    "save",
    "finish",
    "reopen",
  ]) {
    const body = {
      sessionId: original.sessionId,
    };

    const response = await post(
      `/api/session/${operation}`,
      body
    );

    assert.equal(response.status, 200);

    assert.deepEqual(
      calls.at(-1),
      [`session:${operation}`, body]
    );
  }
});

/* ---------- Static file protection ---------- */

test("Private server files are not publicly served", async (t) => {
  const { base } = await setup(t);

  for (const pathname of [
    "/.env",
    "/service-account.json",
    "/package.json",
    "/server.js",
    "/lib/live-store.js",
    "/lib/live-service.js",
    "/lib/session-schema.js",
    "/render.yaml",
  ]) {
    const response = await fetch(
      base + pathname
    );

    assert.equal(
      response.status,
      404,
      pathname
    );
  }
});

test("Unknown API routes return a JSON 404", async (t) => {
  const { post } = await setup(t);

  const response = await post(
    "/api/live/unknown"
  );

  assert.equal(response.status, 404);

  const result = await response.json();

  assert.equal(
    typeof result.error,
    "string"
  );
});

test("Security headers prevent caching and embedding", async (t) => {
  const { base } = await setup(t);

  const response = await fetch(
    base + "/live"
  );

  assert.equal(
    response.headers.get("cache-control"),
    "no-store"
  );

  assert.equal(
    response.headers.get("x-frame-options"),
    "DENY"
  );

  assert.equal(
    response.headers.get("x-content-type-options"),
    "nosniff"
  );
});