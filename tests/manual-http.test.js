import test from "node:test";

import assert from "node:assert/strict";

import { once } from "node:events";

import { createAppServer } from "../server.js";

async function setup(t) {
  const server = createAppServer({
    password: "test-password",

    logErrors: false,

    sessionService: {
      async list() {
        return {
          ok: true,
          sessions: [],
        };
      },
    },
  });

  server.listen(0, "127.0.0.1");

  await once(server, "listening");

  const base = `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    server.closeAllConnections();

    await new Promise(
      (resolve) => server.close(resolve)
    );
  });

  return base;
}

async function post(base, path, body = {}) {
  return fetch(base + path, {
    method: "POST",

    headers: {
      "Content-Type": "application/json",
      "X-App-Password": "test-password",
    },

    body: JSON.stringify(body),
  });
}

test("Dashboard is the default page", async (t) => {
  const base = await setup(t);

  const response = await fetch(base + "/", {
    redirect: "manual",
  });

  assert.equal(response.status, 302);

  assert.equal(
    response.headers.get("location"),
    "/overview"
  );
});

test("All four main pages are available", async (t) => {
  const base = await setup(t);

  for (const path of [
    "/overview",
    "/sessions",
    "/guide",
    "/analysis",
  ]) {
    const response = await fetch(base + path);

    assert.equal(response.status, 200);

    const html = await response.text();

    assert.match(html, /main-navigation/);

    assert.doesNotMatch(html, /href="\/live"/);

    assert.doesNotMatch(html, /live-navigation\.js/);
  }
});

test("Main navigation has exactly four links", async (t) => {
  const base = await setup(t);

  const response = await fetch(base + "/sessions");

  const html = await response.text();

  const navigation = html.match(
    /<nav class="main-navigation"[\s\S]*?<\/nav>/
  );

  assert.ok(navigation);

  assert.equal(
    navigation[0].match(/<a\s/g)?.length,
    4
  );
});

test("Old Live links redirect to Sessions", async (t) => {
  const base = await setup(t);

  const response = await fetch(base + "/live", {
    redirect: "manual",
  });

  assert.equal(response.status, 302);

  assert.equal(
    response.headers.get("location"),
    "/sessions"
  );
});

test("Live recording API is unavailable", async (t) => {
  const base = await setup(t);

  for (const operation of [
    "open",
    "check",
    "timeline",
    "finish",
  ]) {
    const response = await post(
      base,
      `/api/live/${operation}`
    );

    assert.equal(response.status, 404);
  }
});

test("Legacy observation writes are disabled", async (t) => {
  const base = await setup(t);

  const response = await post(
    base,
    "/api/save"
  );

  assert.equal(response.status, 410);
});

test("Skill Guide has no recording controls", async (t) => {
  const base = await setup(t);

  const response = await fetch(base + "/guide");

  const html = await response.text();

  assert.doesNotMatch(html, /id="saveBtn"/);

  assert.doesNotMatch(html, /id="tapRow"/);

  assert.doesNotMatch(html, /id="notesBox"/);

  assert.match(html, /id="favouritesFilter"/);
});

test("Sessions has all four history filters", async (t) => {
  const base = await setup(t);

  const response = await fetch(base + "/sessions");

  const html = await response.text();

  for (const value of [
    "all",
    "active",
    "finished",
    "historical",
  ]) {
    assert.ok(
      html.includes(`value="${value}"`)
    );
  }

  assert.match(html, /Legacy observations/);
});

test("Sessions has no timer or timeline", async (t) => {
  const base = await setup(t);

  const response = await fetch(base + "/sessions");

  const html = await response.text();

  assert.doesNotMatch(html, /id="timer"/);

  assert.doesNotMatch(html, /id="timerBtn"/);

  assert.doesNotMatch(html, /id="period"/);

  assert.doesNotMatch(html, /id="timeline"/);

  assert.match(html, /id="createBtn"/);

  assert.match(html, /id="skillCards"/);

  assert.match(html, /id="reviewContent"/);
});

test("Session API still requires authentication", async (t) => {
  const base = await setup(t);

  const response = await fetch(
    base + "/api/session/list",
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: "{}",
    }
  );

  assert.equal(response.status, 401);
});

test("Authenticated session history works", async (t) => {
  const base = await setup(t);

  const response = await post(
    base,
    "/api/session/list"
  );

  assert.equal(response.status, 200);

  const result = await response.json();

  assert.deepEqual(result.sessions, []);
});

test("Private files are not public", async (t) => {
  const base = await setup(t);

  for (const path of [
    "/.env",
    "/service-account.json",
    "/server.js",
    "/lib/session-store.js",
  ]) {
    const response = await fetch(base + path);

    assert.equal(response.status, 404);
  }
});
