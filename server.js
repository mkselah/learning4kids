import http from "node:http";
import { readFile } from "node:fs/promises";
import { timingSafeEqual } from "node:crypto";
import { pathToFileURL } from "node:url";

import {
  loadFirstTab,
  parseSheetId,
  appendRow,
  loadTabIfExists,
} from "./lib/sheets.js";

import {
  SESSION_TAB,
  SESSION_OBSERVATION_TAB,
} from "./lib/session-schema.js";

import {
  SESSION_ANALYSIS_TAB,
  getSessionAnalysis,
  generateSessionAnalysis,
  analysisOverview,
  previewAnalysis,
  generateAnalysis,
} from "./lib/session-analysis.js";

import {
  AI_ANALYSIS_TAB,
  validateAnalysisTables,
} from "./lib/analysis-store.js";

import {
  readHistoricalEntries,
  parseHistoricalDate,
} from "./lib/analysis-data.js";

import {
  LIVE_EVENT_TAB,
  validateLiveTableNames,
} from "./lib/live-schema.js";

import {
  liveService,
  queuedSessionService,
  sessionOperationQueue,
} from "./lib/live-service.js";

import {
  loadDashboard,
} from "./lib/dashboard.js";

import {
  deleteActiveSession,
} from "./lib/delete-session.js";

import {
  DEVELOPMENT_TAB,
  loadDevelopment,
  saveDevelopment,
  validateDevelopmentTables,
} from "./lib/development.js";

import {
  isValidSkillSource,
} from "./shared/skills.js";

import {
  LOG_HEADER,
  prepareObservation,
  createObservationRow,
  observationSummary,
  isValidSessionDate,
} from "./shared/observation.js";

import {
  groupHistoricalSessions,
} from "./shared/session.js";

/* ---------- Configuration ---------- */

const VERSION = "0.7.0";

const PORT = Number(process.env.PORT || 3000);

const HOST =
  process.env.HOST ||
  (process.env.RENDER ? "0.0.0.0" : "127.0.0.1");

const PASSWORD = process.env.APP_PASSWORD || "";

const LOG_TAB = process.env.LOG_TAB || "Skill log";

const ANALYSIS_TAB =
  process.env.ANALYSIS_TAB || "Notes analysis";

const MAX_BODY_BYTES = 2_000_000;

const MAX_LIVE_BODY_BYTES = 8_000_000;

const SOURCES = Object.freeze({
  weekly: parseSheetId(process.env.WEEKLY_SHEET_ID),
  monthly: parseSheetId(process.env.MONTHLY_SHEET_ID),
});

function validateConfiguration() {
  if (
    !Number.isInteger(PORT) ||
    PORT < 1 ||
    PORT > 65535
  ) {
    throw new Error("Invalid PORT configuration.");
  }

  if (!SOURCES.weekly && !SOURCES.monthly) {
    throw new Error(
      "Missing WEEKLY_SHEET_ID and MONTHLY_SHEET_ID."
    );
  }

  for (const [source, id] of Object.entries(SOURCES)) {
    if (!id) {
      console.warn(
        `${source.toUpperCase()}_SHEET_ID is not configured.`
      );

      continue;
    }

    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      throw new Error(
        `Invalid ${source.toUpperCase()}_SHEET_ID.`
      );
    }
  }

  if (!process.env.OPENAI_API_KEY?.trim()) {
    console.warn(
      "OPENAI_API_KEY is not configured."
    );
  }

  if (
    (
      HOST !== "127.0.0.1" ||
      process.env.NODE_ENV === "production" ||
      process.env.RENDER
    ) &&
    !PASSWORD.trim()
  ) {
    throw new Error(
      "APP_PASSWORD is required for network and production deployments."
    );
  }

  if (
    LOG_TAB.toLowerCase() ===
    ANALYSIS_TAB.toLowerCase()
  ) {
    throw new Error(
      "LOG_TAB and ANALYSIS_TAB must be different."
    );
  }

  validateLiveTableNames();
  validateAnalysisTables();
  validateDevelopmentTables();
}

/* ---------- Authentication ---------- */

function authorized(req, password) {
  if (!password) {
    return true;
  }

  const given = Buffer.from(
    String(req.headers["x-app-password"] || "")
  );

  const expected = Buffer.from(password);

  return (
    given.length === expected.length &&
    timingSafeEqual(given, expected)
  );
}

function httpError(status, message) {
  const error = new Error(message);

  error.status = status;

  return error;
}

function sheetFor(source) {
  if (!isValidSkillSource(source)) {
    throw httpError(
      400,
      "Unknown assessment source."
    );
  }

  const id = SOURCES[source];

  if (!id) {
    throw httpError(
      500,
      `${source.toUpperCase()}_SHEET_ID is not configured.`
    );
  }

  return id;
}

/* ---------- Skill guide ---------- */

async function saveEntry(body) {
  const observation = prepareObservation(body);

  await appendRow(
    sheetFor(observation.source),
    LOG_TAB,
    LOG_HEADER,
    createObservationRow(observation)
  );

  return {
    ok: true,
    tab: LOG_TAB,
    skillId: observation.skillId,
    skill: observation.skill.name,
    source: observation.source,
    notesOnly: observation.notesOnly,
    summary: observationSummary(observation),
    statistics: observation.statistics,
    score: observation.score,
  };
}

/* ---------- Historical analysis ---------- */

function checkDate(date) {
  if (!isValidSessionDate(date)) {
    throw httpError(
      400,
      "Session date is missing or invalid."
    );
  }
}

async function loadAnalyses(source) {
  const map = new Map();

  const data = await loadTabIfExists(
    sheetFor(source),
    ANALYSIS_TAB
  );

  if (!data) {
    return map;
  }

  const index = (name) =>
    data.columns.findIndex(
      (column) =>
        column.name.trim().toLowerCase() ===
        name.toLowerCase()
    );

  const dateIndex = index("Session date");
  const dataIndex = index("Data (JSON)");

  if (dateIndex === -1 || dataIndex === -1) {
    return map;
  }

  for (const row of data.rows) {
    const date = parseHistoricalDate(
      row[dateIndex]
    );

    if (
      !isValidSessionDate(date) ||
      !row[dataIndex]
    ) {
      continue;
    }

    try {
      map.set(date, JSON.parse(row[dataIndex]));
    } catch {
      // Preserve malformed historical records.
    }
  }

  return map;
}

async function listSessions({ source }) {
  sheetFor(source);

  const [entries, analyses] = await Promise.all([
    readHistoricalEntries(source),
    loadAnalyses(source),
  ]);

  const groups = groupHistoricalSessions(
    entries,
    source
  );

  return {
    sessions: groups.map((group) => {
      const saved = analyses.get(group.date);

      return {
        date: group.date,
        entries: group.totalObservations,
        withNotes: group.withNotes,
        analyzed: Boolean(saved),

        stale:
          Boolean(saved) &&
          saved.entryCount !== group.totalObservations,
      };
    }),
  };
}

async function getAnalysis({ source, date }) {
  checkDate(date);

  sheetFor(source);

  const [entries, analyses] = await Promise.all([
    readHistoricalEntries(source),
    loadAnalyses(source),
  ]);

  const selected = entries.filter(
    (entry) => entry.date === date
  );

  const saved = analyses.get(date) ?? null;

  return {
    date,
    entries: selected,
    saved,

    stale:
      Boolean(saved) &&
      saved.entryCount !== selected.length,

    readOnly: true,
  };
}

async function legacyArchive() {
  const sources = Object.keys(SOURCES)
    .filter((source) => SOURCES[source]);

  const results = await Promise.all(
    sources.map(async (source) => {
      const records = await loadAnalyses(source);

      return [...records.entries()].map(
        ([date, record]) => ({
          source,
          date,
          record,
        })
      );
    })
  );

  return {
    ok: true,

    records: results.flat().sort(
      (a, b) => b.date.localeCompare(a.date)
    ),
  };
}

/* ---------- Historical sessions ---------- */

async function historicalSessions() {
  const sources = Object.keys(SOURCES)
    .filter((source) => SOURCES[source]);

  const results = await Promise.all(
    sources.map(async (source) => {
      const entries =
        await readHistoricalEntries(source);

      return groupHistoricalSessions(
        entries,
        source
      ).map((group) => ({
        sessionId: group.sessionId,
        date: group.date,
        source: group.source,
        status: "historical",
        readOnly: true,
        historical: true,

        totalObservations:
          group.totalObservations,

        withNotes: group.withNotes,
      }));
    })
  );

  return {
    ok: true,

    sessions: results.flat().sort(
      (a, b) => b.date.localeCompare(a.date)
    ),
  };
}

async function historicalSession({
  source,
  date,
}) {
  const result = await getAnalysis({
    source,
    date,
  });

  return {
    ok: true,
    source,
    historical: true,
    readOnly: true,
    ...result,
  };
}

/* ---------- Static files ---------- */

const HTML = "text/html; charset=utf-8";
const JS = "text/javascript; charset=utf-8";
const CSS = "text/css; charset=utf-8";
const JSON_TYPE = "application/json; charset=utf-8";
const TEXT = "text/plain; charset=utf-8";

const STATIC = new Map([
  ["/", ["public/index.html", HTML]],

  ["/overview", ["public/overview.html", HTML]],
  ["/overview.js", ["public/overview.js", JS]],
  ["/overview.css", ["public/overview.css", CSS]],

  ["/dashboard", ["public/index.html", HTML]],
  ["/app.js", ["public/app.js", JS]],
  ["/style.css", ["public/style.css", CSS]],
  ["/dashboard.css", ["public/dashboard.css", CSS]],
  ["/api.js", ["public/api.js", JS]],

  ["/forms", ["public/forms.html", HTML]],
  ["/forms.js", ["public/forms.js", JS]],

  ["/guide", ["public/guide.html", HTML]],
  ["/guide.js", ["public/guide.js", JS]],
  ["/guide.css", ["public/guide.css", CSS]],

  ["/analysis", ["public/analysis.html", HTML]],
  ["/analysis.js", ["public/analysis.js", JS]],
  ["/analysis.css", ["public/analysis.css", CSS]],

  ["/sessions", ["public/sessions.html", HTML]],
  ["/sessions.js", ["public/sessions.js", JS]],
  ["/sessions.css", ["public/sessions.css", CSS]],
  ["/session-api.js", ["public/session-api.js", JS]],

  [
    "/delete-session.js",
    ["public/delete-session.js", JS],
  ],

  ["/live", ["public/live.html", HTML]],
  ["/live.js", ["public/live.js", JS]],
  ["/live.css", ["public/live.css", CSS]],
  ["/live-api.js", ["public/live-api.js", JS]],

  [
    "/live-navigation.js",
    ["public/live-navigation.js", JS],
  ],

  [
    "/shared/scoring.js",
    ["shared/scoring.js", JS],
  ],

  [
    "/shared/dashboard.js",
    ["shared/dashboard.js", JS],
  ],

  [
    "/shared/development.js",
    ["shared/development.js", JS],
  ],

  [
    "/shared/skills.js",
    ["shared/skills.js", JS],
  ],

  [
    "/shared/skills-weekly.js",
    ["shared/skills-weekly.js", JS],
  ],

  [
    "/shared/skills-monthly.js",
    ["shared/skills-monthly.js", JS],
  ],

  [
    "/shared/observation.js",
    ["shared/observation.js", JS],
  ],

  [
    "/shared/session.js",
    ["shared/session.js", JS],
  ],

  [
    "/shared/live.js",
    ["shared/live.js", JS],
  ],

  [
    "/manifest.webmanifest",
    [
      "public/manifest.webmanifest",
      "application/manifest+json; charset=utf-8",
    ],
  ],

  ["/sw.js", ["public/sw.js", JS]],

  ["/icon-192.png", ["public/icon-192.png", "image/png"]],
  ["/icon-512.png", ["public/icon-512.png", "image/png"]],
]);

const NAVIGATION_PAGES = new Set([
  "/",
  "/dashboard",
  "/forms",
  "/guide",
  "/analysis",
  "/sessions",
]);

function addNavigation(content, pathname) {
  let html = content.toString("utf8");

  const scripts = [];

  /*
   * Preserve existing dashboard bookmarks.
   *
   * /          -> Overview
   * /#weekly   -> Weekly dashboard
   * /#monthly  -> Monthly dashboard
   */

  if (pathname === "/") {
    html = html.replace(
      /<head>/i,

      `<head>
        <script>
          if (
            location.hash === "#weekly" ||
            location.hash === "#monthly"
          ) {
            location.replace("/dashboard" + location.hash);
          } else {
            location.replace("/overview");
          }
        </script>`
    );
  }

  if (
    NAVIGATION_PAGES.has(pathname) &&
    !html.includes('src="/live-navigation.js"')
  ) {
    scripts.push(
      '<script type="module" src="/live-navigation.js"></script>'
    );
  }

  if (
    ["/sessions", "/live"].includes(pathname) &&
    !html.includes('src="/delete-session.js"')
  ) {
    scripts.push(
      '<script type="module" src="/delete-session.js"></script>'
    );
  }

  if (pathname !== "/overview") {
    html = html.replace(
      /href="\/"/g,
      'href="/dashboard"'
    );

    html = html.replace(
      /<div class="row">/i,

      `<div class="row">
        <a class="nav-link" href="/overview">
          🏠 Overview
        </a>`
    );

    if (pathname === "/forms") {
      html = html.replace(
        /<div class="row">/i,

        `<div class="row">
          <a class="nav-link" href="/dashboard">
            Dashboard
          </a>`
      );
    }

    html = html.replace(
      /<\/head>/i,

      `<link rel="manifest" href="/manifest.webmanifest">
       <link rel="apple-touch-icon" href="/icon-192.png">
       </head>`
    );
  }

  return html.replace(
    /<\/body>/i,

    `${scripts.join("\n")}\n</body>`
  );
}

/* ---------- API routes ---------- */

function createRoutes(
  sessions,
  live,
  dashboard,
  removeSession,
  development,
  developmentSave
) {
  const routes = new Map([
    ["/api/dashboard", (body) => dashboard(body)],

    [
      "/api/development",
      (body) => development(body),
    ],

    [
      "/api/development/save",
      (body) => developmentSave(body),
    ],

    [
      "/api/session/delete",
      (body) => removeSession(body),
    ],

    [
      "/api/data",

      ({ source }) =>
        loadFirstTab(
          sheetFor(source),

          [
            LOG_TAB,
            ANALYSIS_TAB,
            SESSION_TAB,
            SESSION_OBSERVATION_TAB,
            SESSION_ANALYSIS_TAB,
            LIVE_EVENT_TAB,
            AI_ANALYSIS_TAB,
            DEVELOPMENT_TAB,
          ]
        ),
    ],

    [
      "/api/save",

      (body) =>
        sessionOperationQueue(
          () => saveEntry(body)
        ),
    ],

    ["/api/sessions", listSessions],
    ["/api/analysis", getAnalysis],

    [
      "/api/analyze",

      () => {
        throw httpError(
          410,
          "Legacy analysis is read-only. Use OpenAI analysis."
        );
      },
    ],

    [
      "/api/session/historical",
      historicalSessions,
    ],

    [
      "/api/session/historical/get",
      historicalSession,
    ],

    [
      "/api/session/analysis",
      getSessionAnalysis,
    ],

    [
      "/api/session/analyze",
      generateSessionAnalysis,
    ],

    ["/api/ai/overview", analysisOverview],
    ["/api/ai/preview", previewAnalysis],
    ["/api/ai/generate", generateAnalysis],
    ["/api/ai/legacy", legacyArchive],
  ]);

  for (const operation of [
    "start",
    "get",
    "resume",
    "list",
    "save",
    "finish",
    "reopen",
  ]) {
    routes.set(
      `/api/session/${operation}`,

      (body) => sessions[operation](body)
    );
  }

  for (const operation of [
    "open",
    "check",
    "timeline",
    "finish",
  ]) {
    routes.set(
      `/api/live/${operation}`,

      (body) => live[operation](body)
    );
  }

  return routes;
}

/* ---------- Request body ---------- */

async function readBody(req, maximumBytes) {
  const declaredLength = Number(
    req.headers["content-length"]
  );

  if (
    Number.isFinite(declaredLength) &&
    declaredLength > maximumBytes
  ) {
    throw httpError(413, "Request too large.");
  }

  const chunks = [];

  let size = 0;

  for await (const chunk of req) {
    size += chunk.length;

    if (size > maximumBytes) {
      throw httpError(413, "Request too large.");
    }

    chunks.push(chunk);
  }

  const text = Buffer.concat(chunks)
    .toString("utf8");

  let body;

  try {
    body = JSON.parse(text || "{}");
  } catch {
    throw httpError(400, "Invalid JSON request.");
  }

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    throw httpError(400, "Invalid request body.");
  }

  return body;
}

/* ---------- Responses ---------- */

function send(
  res,
  status,
  body,
  contentType,
  headOnly = false
) {
  res.writeHead(status, {
    "Content-Type": contentType,

    "Cache-Control": "no-store",

    "X-Content-Type-Options": "nosniff",

    "Referrer-Policy": "same-origin",

    "X-Frame-Options": "DENY",

    "Cross-Origin-Resource-Policy":
      "same-origin",

    "Permissions-Policy":
      "camera=(), microphone=(), geolocation=()",
  });

  res.end(headOnly ? undefined : body);
}

function sendJSON(
  res,
  status,
  data,
  headOnly = false
) {
  send(
    res,
    status,
    JSON.stringify(data),
    JSON_TYPE,
    headOnly
  );
}

/* ---------- Server ---------- */

export function createAppServer(options = {}) {
  const password =
    options.password ?? PASSWORD;

  const routes = createRoutes(
    options.sessionService ?? queuedSessionService,
    options.liveService ?? liveService,
    options.dashboardService ?? loadDashboard,
    options.deleteSessionService ?? deleteActiveSession,
    options.developmentService ?? loadDevelopment,
    options.developmentSaveService ?? saveDevelopment
  );

  const logErrors =
    options.logErrors !== false;

  const server = http.createServer(
    async (req, res) => {
      let pathname = "";

      try {
        const url = new URL(
          req.url,
          "http://localhost"
        );

        pathname = url.pathname;

        const readOnly =
          req.method === "GET" ||
          req.method === "HEAD";

        if (
          readOnly &&
          pathname === "/healthz"
        ) {
          return sendJSON(
            res,
            200,

            {
              ok: true,
              service: "learning4kids",
              version: VERSION,
            },

            req.method === "HEAD"
          );
        }

        if (routes.has(pathname)) {
          if (req.method !== "POST") {
            res.setHeader("Allow", "POST");

            return sendJSON(
              res,
              405,
              { error: "POST required." }
            );
          }

          if (!authorized(req, password)) {
            return sendJSON(
              res,
              401,
              { error: "Wrong password." }
            );
          }

          const type =
            req.headers["content-type"] || "";

          if (
            type.split(";")[0].trim().toLowerCase() !==
            "application/json"
          ) {
            throw httpError(
              415,
              "Expected application/json."
            );
          }

          if (
            req.headers["sec-fetch-site"] ===
            "cross-site"
          ) {
            throw httpError(
              403,
              "Cross-site API requests are not allowed."
            );
          }

          const maximumBytes =
            pathname.startsWith("/api/live/")
              ? MAX_LIVE_BODY_BYTES
              : MAX_BODY_BYTES;

          const body = await readBody(
            req,
            maximumBytes
          );

          const handler = routes.get(pathname);

          const result = await handler(body);

          return sendJSON(res, 200, result);
        }

        if (readOnly && STATIC.has(pathname)) {
          const [filename, contentType] =
            STATIC.get(pathname);

          let content = await readFile(
            new URL(filename, import.meta.url)
          );

          if (contentType === HTML) {
            content = addNavigation(
              content,
              pathname
            );
          }

          return send(
            res,
            200,
            content,
            contentType,
            req.method === "HEAD"
          );
        }

        if (pathname.startsWith("/api/")) {
          return sendJSON(
            res,
            404,
            { error: "API endpoint not found." }
          );
        }

        return send(
          res,
          404,
          "Not found",
          TEXT,
          req.method === "HEAD"
        );
      } catch (error) {
        const status =
          Number.isInteger(error.status) &&
          error.status >= 400 &&
          error.status <= 599
            ? error.status
            : 500;

        if (logErrors) {
          console.error(
            `${pathname} error (${status}):`,
            error.message
          );
        }

        if (res.headersSent || res.destroyed) {
          return;
        }

        const publicMessage =
          status >= 500 &&
          process.env.NODE_ENV === "production"
            ? "The server could not complete the request. Check the server logs."
            : error.message || "Server error.";

        return sendJSON(
          res,
          status,
          { error: publicMessage }
        );
      }
    }
  );

  server.requestTimeout = 180000;
  server.headersTimeout = 30000;
  server.keepAliveTimeout = 5000;

  return server;
}

/* ---------- Startup ---------- */

function start() {
  validateConfiguration();

  const server = createAppServer();

  server.listen(PORT, HOST, () => {
    console.log("");
    console.log("Learning4Kids Football Development");
    console.log("----------------------------------");

    for (const [name, path] of [
      ["Overview", "/overview"],
      ["Dashboard", "/dashboard"],
      ["Google Forms", "/forms"],
      ["Sessions", "/sessions"],
      ["Live", "/live"],
      ["Guide", "/guide"],
      ["OpenAI", "/analysis"],
      ["Health", "/healthz"],
    ]) {
      console.log(
        `${name}: http://${HOST}:${PORT}${path}`
      );
    }

    console.log("");
  });

  server.on("error", (error) => {
    console.error("HTTP server error:", error.message);

    process.exitCode = 1;
  });

  let shuttingDown = false;

  function shutdown(signal) {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;

    console.log(`${signal} received. Closing server…`);

    const timeout = setTimeout(() => {
      server.closeAllConnections();

      process.exit(1);
    }, 30000);

    timeout.unref();

    server.close((error) => {
      clearTimeout(timeout);

      if (error) {
        console.error(error.message);

        process.exitCode = 1;
      }
    });

    server.closeIdleConnections();
  }

  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
}

const isMain = Boolean(
  process.argv[1] &&
  import.meta.url ===
    pathToFileURL(process.argv[1]).href
);

if (isMain) {
  try {
    start();
  } catch (error) {
    console.error("Startup failed:", error.message);

    process.exitCode = 1;
  }
}
