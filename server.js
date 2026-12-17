import http from "node:http";
import { readFile } from "node:fs/promises";
import { timingSafeEqual } from "node:crypto";
import { pathToFileURL } from "node:url";

import {
  parseSheetId,
  loadTabIfExists,
} from "./lib/sheets.js";

import {
  queuedSessionService,
} from "./lib/live-service.js";

import {
  loadDashboard,
} from "./lib/dashboard.js";

import {
  deleteActiveSession,
} from "./lib/delete-session.js";

import {
  loadDevelopment,
  saveDevelopment,
  validateDevelopmentTables,
} from "./lib/development.js";

import {
  getSessionAnalysis,
  generateSessionAnalysis,
  analysisOverview,
  previewAnalysis,
  generateAnalysis,
} from "./lib/session-analysis.js";

import {
  validateAnalysisTables,
} from "./lib/analysis-store.js";

import {
  readHistoricalEntries,
  parseHistoricalDate,
} from "./lib/analysis-data.js";

import {
  groupHistoricalSessions,
} from "./shared/session.js";

import {
  isValidSessionDate,
} from "./shared/observation.js";

import {
  isValidSkillSource,
} from "./shared/skills.js";

/* ---------- Configuration ---------- */

const VERSION = "0.8.0";

const PORT = Number(process.env.PORT || 3000);

const HOST =
  process.env.HOST ||
  (process.env.RENDER ? "0.0.0.0" : "127.0.0.1");

const PASSWORD = process.env.APP_PASSWORD || "";

const MAX_BODY_BYTES = 2_000_000;

const ANALYSIS_TAB =
  process.env.ANALYSIS_TAB || "Notes analysis";

const LOG_TAB =
  process.env.LOG_TAB || "Skill log";

const SOURCES = {
  weekly: parseSheetId(process.env.WEEKLY_SHEET_ID),
  monthly: parseSheetId(process.env.MONTHLY_SHEET_ID),
};

function validateConfiguration() {
  if (
    !Number.isInteger(PORT) ||
    PORT < 1 ||
    PORT > 65535
  ) {
    throw new Error("Invalid PORT.");
  }

  if (
    !SOURCES.weekly &&
    !SOURCES.monthly &&
    !process.env.SESSION_SHEET_ID
  ) {
    throw new Error("No spreadsheet configured.");
  }

  for (const id of Object.values(SOURCES)) {
    if (id && !/^[a-zA-Z0-9_-]+$/.test(id)) {
      throw new Error("Invalid spreadsheet ID.");
    }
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
      "APP_PASSWORD is required for network deployments."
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

  validateAnalysisTables();
  validateDevelopmentTables();

  if (!process.env.OPENAI_API_KEY?.trim()) {
    console.warn("OpenAI API key is not configured.");
  }
}

/* ---------- Helpers ---------- */

function fail(status, message) {
  const error = new Error(message);

  error.status = status;

  throw error;
}

function authorized(req, password) {
  if (!password) {
    return true;
  }

  const supplied = Buffer.from(
    String(req.headers["x-app-password"] || "")
  );

  const expected = Buffer.from(password);

  return (
    supplied.length === expected.length &&
    timingSafeEqual(supplied, expected)
  );
}

/* ---------- Legacy observations ---------- */

async function historicalSessions() {
  const sources = Object.keys(SOURCES)
    .filter((source) => SOURCES[source]);

  const groups = await Promise.all(
    sources.map(async (source) => {
      const entries = await readHistoricalEntries(source);

      return groupHistoricalSessions(entries, source)
        .map((group) => ({
          sessionId: group.sessionId,
          date: group.date,
          source: group.source,
          status: "historical",
          historical: true,
          readOnly: true,
          totalObservations: group.totalObservations,
          withNotes: group.withNotes,
        }));
    })
  );

  return {
    ok: true,

    sessions: groups.flat().sort(
      (a, b) => b.date.localeCompare(a.date)
    ),
  };
}

async function historicalSession({ source, date }) {
  if (!isValidSkillSource(source)) {
    fail(400, "Invalid assessment source.");
  }

  if (!isValidSessionDate(date)) {
    fail(400, "Invalid session date.");
  }

  const entries = await readHistoricalEntries(source);

  return {
    ok: true,
    source,
    date,
    historical: true,
    readOnly: true,

    entries: entries.filter(
      (entry) => entry.date === date
    ),
  };
}

/* ---------- Legacy AI archive ---------- */

async function legacyArchive() {
  const records = [];

  for (const [source, sheetId] of Object.entries(SOURCES)) {
    if (!sheetId) {
      continue;
    }

    const data = await loadTabIfExists(
      sheetId,
      ANALYSIS_TAB
    );

    if (!data) {
      continue;
    }

    const column = (name) =>
      data.columns.findIndex(
        (item) =>
          item.name.trim().toLowerCase() ===
          name.toLowerCase()
      );

    const dateIndex = column("Session date");
    const jsonIndex = column("Data (JSON)");

    if (dateIndex < 0 || jsonIndex < 0) {
      continue;
    }

    for (const row of data.rows) {
      const date = parseHistoricalDate(row[dateIndex]);

      if (!isValidSessionDate(date) || !row[jsonIndex]) {
        continue;
      }

      try {
        records.push({
          source,
          date,
          record: JSON.parse(row[jsonIndex]),
        });
      } catch {
        // Preserve unreadable historical records.
      }
    }
  }

  return {
    ok: true,

    records: records.sort(
      (a, b) => b.date.localeCompare(a.date)
    ),
  };
}

/* ---------- Main navigation ---------- */

const NAVIGATION = [
  ["/overview", "🏠 Dashboard"],
  ["/sessions", "⚽ Sessions"],
  ["/guide", "📖 Skill Guide"],
  ["/analysis", "🧠 AI Analysis"],
];

function navigation(pathname) {
  const current = pathname === "/dashboard"
    ? "/overview"
    : pathname;

  return `
    <header class="main-header">

      <h1>⚽ Learning4Kids</h1>

      <nav class="main-navigation" aria-label="Main navigation">

        ${NAVIGATION.map(([href, label]) => `
          <a
            href="${href}"
            class="nav-link"
            ${current === href ? 'aria-current="page"' : ""}
          >
            ${label}
          </a>
        `).join("")}

      </nav>

    </header>
  `;
}

function preparePage(content, pathname) {
  let html = content.toString("utf8");

  html = html.replace(
    /<header\b[^>]*>[\s\S]*?<\/header>/i,
    navigation(pathname)
  );

  html = html.replace(
    /<\/head>/i,
    `
      <link rel="stylesheet" href="/navigation.css">
    </head>
    `
  );

  if (!html.includes('rel="manifest"')) {
    html = html.replace(
      /<\/head>/i,
      `
        <link rel="manifest" href="/manifest.webmanifest">
        <link rel="apple-touch-icon" href="/icon-192.png">
      </head>
      `
    );
  }

  if (pathname === "/overview") {
    html = html.replace(
      /<a href="\/live">[\s\S]*?<\/a>/i,
      ""
    );

    html = html.replace(
      /<a href="\/sessions">/,
      '<a href="/sessions?new=1">'
    );

    html = html.replace(
      /(<button data-page="overview"[^>]*>[\s\S]*?<\/button>)/i,
      `$1
       <a class="statistics-tab" href="/dashboard">
         Statistics
       </a>`
    );

    html = html.replace(
      "Saved live actions are counted once.",
      "Each saved observation is counted once."
    );
  }

  if (pathname === "/analysis") {
    html = html.replace(
      "Finished sessions include saved live actions.",
      "Finished sessions include saved observations."
    );

    html = html.replace(
      "Include historical skill logs",
      "Include legacy observations"
    );
  }

  return html;
}

/* ---------- Static files ---------- */

const HTML = "text/html; charset=utf-8";
const JS = "text/javascript; charset=utf-8";
const CSS = "text/css; charset=utf-8";
const JSON_TYPE = "application/json; charset=utf-8";
const TEXT = "text/plain; charset=utf-8";

const STATIC = new Map([
  ["/overview", ["public/overview.html", HTML]],
  ["/dashboard", ["public/index.html", HTML]],
  ["/sessions", ["public/sessions.html", HTML]],
  ["/guide", ["public/guide.html", HTML]],
  ["/analysis", ["public/analysis.html", HTML]],

  ["/style.css", ["public/style.css", CSS]],
  ["/navigation.css", ["public/navigation.css", CSS]],

  ["/overview.css", ["public/overview.css", CSS]],
  ["/overview.js", ["public/overview.js", JS]],

  ["/dashboard.css", ["public/dashboard.css", CSS]],
  ["/app.js", ["public/app.js", JS]],

  ["/sessions.css", ["public/sessions.css", CSS]],
  ["/sessions.js", ["public/sessions.js", JS]],
  ["/session-api.js", ["public/session-api.js", JS]],
  ["/draft-recovery.js", ["public/draft-recovery.js", JS]],

  ["/guide.css", ["public/guide.css", CSS]],
  ["/guide.js", ["public/guide.js", JS]],

  ["/analysis.css", ["public/analysis.css", CSS]],
  ["/analysis.js", ["public/analysis.js", JS]],

  ["/api.js", ["public/api.js", JS]],

  ["/shared/scoring.js", ["shared/scoring.js", JS]],
  ["/shared/skills.js", ["shared/skills.js", JS]],
  ["/shared/skills-weekly.js", ["shared/skills-weekly.js", JS]],
  ["/shared/skills-monthly.js", ["shared/skills-monthly.js", JS]],
  ["/shared/session.js", ["shared/session.js", JS]],
  ["/shared/observation.js", ["shared/observation.js", JS]],
  ["/shared/dashboard.js", ["shared/dashboard.js", JS]],
  ["/shared/development.js", ["shared/development.js", JS]],

  ["/manifest.webmanifest", [
    "public/manifest.webmanifest",
    "application/manifest+json; charset=utf-8",
  ]],

  ["/sw.js", ["public/sw.js", JS]],

  ["/icon-192.png", ["public/icon-192.png", "image/png"]],
  ["/icon-512.png", ["public/icon-512.png", "image/png"]],
]);

/* ---------- API ---------- */

function createRoutes(options) {
  const sessions =
    options.sessionService ?? queuedSessionService;

  const routes = new Map([
    [
      "/api/dashboard",
      options.dashboardService ?? loadDashboard,
    ],

    [
      "/api/development",
      options.developmentService ?? loadDevelopment,
    ],

    [
      "/api/development/save",
      options.developmentSaveService ?? saveDevelopment,
    ],

    [
      "/api/session/delete",
      options.deleteSessionService ?? deleteActiveSession,
    ],

    ["/api/session/historical", historicalSessions],

    ["/api/session/historical/get", historicalSession],

    ["/api/session/analysis", getSessionAnalysis],

    ["/api/session/analyze", generateSessionAnalysis],

    ["/api/ai/overview", analysisOverview],

    ["/api/ai/preview", previewAnalysis],

    ["/api/ai/generate", generateAnalysis],

    ["/api/ai/legacy", legacyArchive],

    [
      "/api/save",
      () => fail(
        410,
        "The skill log is read-only. Use Sessions."
      ),
    ],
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

  return routes;
}

/* ---------- Request body ---------- */

async function readBody(req) {
  const length = Number(
    req.headers["content-length"]
  );

  if (length > MAX_BODY_BYTES) {
    fail(413, "Request too large.");
  }

  const chunks = [];

  let size = 0;

  for await (const chunk of req) {
    size += chunk.length;

    if (size > MAX_BODY_BYTES) {
      fail(413, "Request too large.");
    }

    chunks.push(chunk);
  }

  const text = Buffer.concat(chunks).toString("utf8");

  let body;

  try {
    body = JSON.parse(text || "{}");
  } catch {
    fail(400, "Invalid JSON request.");
  }

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    fail(400, "Invalid request body.");
  }

  return body;
}

/* ---------- Responses ---------- */

function send(res, status, body, type, head = false) {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "X-Frame-Options": "DENY",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy":
      "camera=(), microphone=(), geolocation=()",
  });

  res.end(head ? undefined : body);
}

function json(res, status, value, head = false) {
  send(
    res,
    status,
    JSON.stringify(value),
    JSON_TYPE,
    head
  );
}

function redirect(res, location) {
  res.setHeader("Location", location);

  send(res, 302, "", TEXT);
}

/* ---------- Server ---------- */

export function createAppServer(options = {}) {
  const password = options.password ?? PASSWORD;

  const routes = createRoutes(options);

  const server = http.createServer(async (req, res) => {
    let pathname = "";

    try {
      const url = new URL(
        req.url,
        "http://localhost"
      );

      pathname = url.pathname;

      const head = req.method === "HEAD";

      const readOnly =
        req.method === "GET" || head;

      if (readOnly && pathname === "/healthz") {
        return json(res, 200, {
          ok: true,
          service: "learning4kids",
          version: VERSION,
        }, head);
      }

      if (readOnly && pathname === "/") {
        return redirect(res, "/overview");
      }

      if (readOnly && pathname === "/forms") {
        return redirect(res, "/dashboard");
      }

      if (readOnly && pathname === "/live") {
        const id =
          url.searchParams.get("sessionId") ||
          url.searchParams.get("timeline");

        return redirect(
          res,
          id
            ? `/sessions?sessionId=${encodeURIComponent(id)}`
            : "/sessions"
        );
      }

      if (routes.has(pathname)) {
        if (req.method !== "POST") {
          res.setHeader("Allow", "POST");

          return json(res, 405, {
            error: "POST required.",
          });
        }

        if (!authorized(req, password)) {
          return json(res, 401, {
            error: "Wrong password.",
          });
        }

        const type =
          req.headers["content-type"] || "";

        if (
          type.split(";")[0].trim().toLowerCase() !==
          "application/json"
        ) {
          fail(415, "Expected application/json.");
        }

        if (
          req.headers["sec-fetch-site"] === "cross-site"
        ) {
          fail(403, "Cross-site requests are not allowed.");
        }

        const body = await readBody(req);

        const result = await routes.get(pathname)(body);

        return json(res, 200, result);
      }

      if (readOnly && STATIC.has(pathname)) {
        const [filename, type] = STATIC.get(pathname);

        let content = await readFile(
          new URL(filename, import.meta.url)
        );

        if (type === HTML) {
          content = preparePage(content, pathname);
        }

        return send(res, 200, content, type, head);
      }

      if (pathname.startsWith("/api/")) {
        return json(res, 404, {
          error: "API endpoint not found.",
        });
      }

      send(res, 404, "Not found", TEXT, head);
    } catch (error) {
      const status =
        Number.isInteger(error.status) &&
        error.status >= 400 &&
        error.status <= 599
          ? error.status
          : 500;

      if (options.logErrors !== false) {
        console.error(pathname, error.message);
      }

      if (res.headersSent || res.destroyed) {
        return;
      }

      json(res, status, {
        error:
          status >= 500 &&
          process.env.NODE_ENV === "production"
            ? "The server could not complete the request."
            : error.message || "Server error.",
      });
    }
  });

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
    console.log("Learning4Kids · Football development");
    console.log("-----------------------------------");

    for (const [path, label] of NAVIGATION) {
      console.log(`${label}: http://${HOST}:${PORT}${path}`);
    }

    console.log("");
  });

  server.on("error", (error) => {
    console.error(error.message);

    process.exitCode = 1;
  });

  function shutdown() {
    const timeout = setTimeout(() => {
      server.closeAllConnections();
      process.exit(1);
    }, 30000);

    timeout.unref();

    server.close(() => {
      clearTimeout(timeout);
    });

    server.closeIdleConnections();
  }

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    start();
  } catch (error) {
    console.error("Startup failed:", error.message);

    process.exitCode = 1;
  }
}
