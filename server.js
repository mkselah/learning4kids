/**
 * Learning4Kids
 * Phase 2B, 2C and 2D.
 */

import http from "node:http";

import {
  readFile,
} from "node:fs/promises";

import {
  timingSafeEqual,
} from "node:crypto";

import {
  loadFirstTab,
  parseSheetId,
  appendRow,
  loadTabIfExists,
  upsertRow,
} from "./lib/sheets.js";

import {
  analyzeSession,
} from "./lib/analysis.js";

import {
  SESSION_TAB,
  SESSION_OBSERVATION_TAB,
} from "./lib/session-schema.js";

import {
  sessionService,
} from "./lib/session-service.js";

import {
  SESSION_ANALYSIS_TAB,
  getSessionAnalysis,
  generateSessionAnalysis,
} from "./lib/session-analysis.js";

import {
  isValidSkillSource,
  resolveSkill,
} from "./shared/skills.js";

import {
  LOG_HEADER,
  prepareObservation,
  createObservationRow,
  observationSummary,
  isValidSessionDate,
  asSheetText,
} from "./shared/observation.js";

import {
  groupHistoricalSessions,
} from "./shared/session.js";

/* ---------- Configuration ---------- */

const PORT = Number(
  process.env.PORT || 3000
);

const HOST =
  process.env.HOST || "127.0.0.1";

const PASSWORD =
  process.env.APP_PASSWORD || "";

const LOG_TAB =
  process.env.LOG_TAB || "Skill log";

const ANALYSIS_TAB =
  process.env.ANALYSIS_TAB ||
  "Notes analysis";

const MAX_BODY_BYTES = 2_000_000;

const SOURCES = Object.freeze({
  weekly: parseSheetId(
    process.env.WEEKLY_SHEET_ID
  ),

  monthly: parseSheetId(
    process.env.MONTHLY_SHEET_ID
  ),
});

if (!SOURCES.weekly && !SOURCES.monthly) {
  console.error(
    "Missing WEEKLY_SHEET_ID and MONTHLY_SHEET_ID."
  );

  process.exit(1);
}

for (const [source, id] of Object.entries(SOURCES)) {
  if (!id) {
    console.warn(
      `Warning: ${source.toUpperCase()}_SHEET_ID is not configured.`
    );
  }
}

if (!process.env.ANTHROPIC_API_KEY) {
  console.warn(
    "Warning: ANTHROPIC_API_KEY is not configured."
  );
}

if (HOST !== "127.0.0.1" && !PASSWORD) {
  console.error(
    "APP_PASSWORD is required when listening outside localhost."
  );

  process.exit(1);
}

/* ---------- Authentication ---------- */

function authorized(req) {
  if (!PASSWORD) {
    return true;
  }

  const given = Buffer.from(
    String(
      req.headers["x-app-password"] || ""
    )
  );

  const expected = Buffer.from(
    PASSWORD
  );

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

/* ---------- Existing skill guide ---------- */

async function saveEntry(body) {
  const observation = prepareObservation(
    body
  );

  const sheetId = sheetFor(
    observation.source
  );

  await appendRow(
    sheetId,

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

    summary: observationSummary(
      observation
    ),

    statistics: observation.statistics,

    score: observation.score,
  };
}

/* ---------- Historical data ---------- */

const ANALYSIS_HEADER = [
  "Session date",
  "Analyzed at",
  "Entries analyzed",
  "Summary",
  "Strengths",
  "Weaknesses",
  "Main focus",
  "Secondary focus",
  "Data (JSON)",
];

function colIndex(columns, name) {
  return columns.findIndex(
    (column) =>
      column.name.trim().toLowerCase() ===
      name.toLowerCase()
  );
}

function dayOf(value) {
  const text = String(
    value ?? ""
  ).trim();

  let match = text.match(
    /^(\d{4})-(\d{2})-(\d{2})/
  );

  if (match) {
    return match[0];
  }

  match = text.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})/
  );

  if (!match) {
    return "";
  }

  return (
    `${match[3]}-` +
    `${match[1].padStart(2, "0")}-` +
    `${match[2].padStart(2, "0")}`
  );
}

function checkDate(date) {
  if (!isValidSessionDate(date)) {
    throw httpError(
      400,
      "Session date is missing or invalid."
    );
  }
}

async function logEntries(source) {
  const data = await loadTabIfExists(
    sheetFor(source),

    LOG_TAB
  );

  if (!data?.rows?.length) {
    return [];
  }

  const indexes = {};

  for (const name of [
    "Session date",
    "Saved at",
    "Type",
    "Section",
    "Skill",
    "Notes",
    "Actions",
    "Points",
    "Percentage",
    "Score",
    "Taps",
  ]) {
    indexes[name] = colIndex(
      data.columns,
      name
    );
  }

  for (const name of [
    "Session date",
    "Section",
    "Skill",
    "Notes",
  ]) {
    if (indexes[name] === -1) {
      throw httpError(
        500,
        `Missing "${name}" in "${LOG_TAB}".`
      );
    }
  }

  return data.rows
    .map((row) => {
      const value = (name) =>
        indexes[name] === -1
          ? null
          : row[indexes[name]];

      const section = String(
        value("Section") ?? ""
      ).trim();

      const skill = String(
        value("Skill") ?? ""
      ).trim();

      const definition = resolveSkill({
        source,

        section: section || undefined,

        skill,
      });

      return {
        date: dayOf(
          value("Session date")
        ),

        savedAt: value("Saved at"),

        type: value("Type"),

        source,

        section,

        skill,

        skillId: definition?.id ?? null,

        notes: String(
          value("Notes") ?? ""
        ).trim(),

        actions: value("Actions"),

        points: value("Points"),

        percentage: value("Percentage"),

        score: value("Score"),

        taps: value("Taps"),
      };
    })
    .filter(
      (entry) =>
        isValidSessionDate(entry.date)
    );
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

  const iDate = colIndex(
    data.columns,
    "Session date"
  );

  const iData = colIndex(
    data.columns,
    "Data (JSON)"
  );

  if (iDate === -1 || iData === -1) {
    return map;
  }

  for (const row of data.rows) {
    const day = dayOf(row[iDate]);

    if (!day || !row[iData]) {
      continue;
    }

    try {
      map.set(
        day,

        JSON.parse(row[iData])
      );
    } catch {
      // Preserve malformed historical records.
    }
  }

  return map;
}

/* ---------- Existing analysis page ---------- */

async function listSessions({ source }) {
  const [entries, analyses] =
    await Promise.all([
      logEntries(source),

      loadAnalyses(source),
    ]);

  const groups = groupHistoricalSessions(
    entries,
    source
  );

  return {
    sessions: groups.map((group) => {
      const saved = analyses.get(
        group.date
      );

      return {
        date: group.date,

        entries: group.totalObservations,

        withNotes: group.withNotes,

        analyzed: Boolean(saved),

        stale:
          Boolean(saved) &&
          saved.entryCount !==
            group.totalObservations,
      };
    }),
  };
}

async function getAnalysis({
  source,
  date,
}) {
  checkDate(date);

  const [entries, analyses] =
    await Promise.all([
      logEntries(source),

      loadAnalyses(source),
    ]);

  const todays = entries.filter(
    (entry) => entry.date === date
  );

  const saved =
    analyses.get(date) ?? null;

  return {
    date,

    entries: todays,

    saved,

    stale:
      Boolean(saved) &&
      saved.entryCount !== todays.length,
  };
}

async function analyze({
  source,
  date,
}) {
  checkDate(date);

  const id = sheetFor(source);

  const entries = await logEntries(
    source
  );

  const todays = entries.filter(
    (entry) => entry.date === date
  );

  if (!todays.length) {
    throw httpError(
      404,
      "No skill log entries for this date."
    );
  }

  if (
    !todays.some(
      (entry) => entry.notes
    )
  ) {
    throw httpError(
      400,
      "No written notes are available."
    );
  }

  const analysis = await analyzeSession(
    date,
    todays
  );

  const record = {
    analysis,

    analyzedAt: new Date()
      .toISOString()
      .slice(0, 16)
      .replace("T", " "),

    entryCount: todays.length,
  };

  const bullets = (items) =>
    items
      .map((item) => "• " + item)
      .join("\n");

  const focusText = (focus) =>
    `${focus.area}\n` +
    `${focus.why}\n` +
    `Try: ${focus.ideas}`;

  const serialized = JSON.stringify(
    record
  );

  if (serialized.length > 45000) {
    throw httpError(
      500,
      "Analysis is too large to store safely."
    );
  }

  const row = [
    asSheetText(date, 10),

    asSheetText(record.analyzedAt, 16),

    todays.length,

    asSheetText(analysis.summary, 5000),

    asSheetText(
      bullets(analysis.strengths),
      5000
    ),

    asSheetText(
      bullets(analysis.weaknesses),
      5000
    ),

    asSheetText(
      focusText(analysis.main_focus),
      5000
    ),

    asSheetText(
      focusText(analysis.secondary_focus),
      5000
    ),

    asSheetText(serialized, 45000),
  ];

  await upsertRow(
    id,

    ANALYSIS_TAB,

    ANALYSIS_HEADER,

    date,

    row
  );

  return {
    date,

    entries: todays,

    saved: record,

    stale: false,

    tab: ANALYSIS_TAB,
  };
}

/* ---------- Phase 2 historical sessions ---------- */

async function historicalSessions() {
  const configuredSources =
    Object.keys(SOURCES).filter(
      (source) => SOURCES[source]
    );

  const results = await Promise.all(
    configuredSources.map(
      async (source) => {
        const entries = await logEntries(
          source
        );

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
      }
    )
  );

  return {
    ok: true,

    sessions: results
      .flat()
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date)
      ),
  };
}

async function historicalSession({
  source,
  date,
}) {
  checkDate(date);

  const result = await getAnalysis({
    source,
    date,
  });

  return {
    ok: true,

    historical: true,

    readOnly: true,

    source,

    ...result,
  };
}

/* ---------- Static browser files ---------- */

const HTML = "text/html; charset=utf-8";

const JS = "text/javascript; charset=utf-8";

const CSS = "text/css; charset=utf-8";

const JSON_TYPE =
  "application/json; charset=utf-8";

const STATIC = new Map([
  ["/", ["public/index.html", HTML]],

  ["/app.js", ["public/app.js", JS]],

  ["/style.css", ["public/style.css", CSS]],

  ["/api.js", ["public/api.js", JS]],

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

  ["/shared/scoring.js", ["shared/scoring.js", JS]],

  ["/shared/skills.js", ["shared/skills.js", JS]],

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
]);

/* ---------- API routes ---------- */

const ROUTES = new Map([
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
        ]
      ),
  ],

  ["/api/save", saveEntry],

  ["/api/sessions", listSessions],

  ["/api/analysis", getAnalysis],

  ["/api/analyze", analyze],

  ["/api/session/start", sessionService.start],

  ["/api/session/get", sessionService.get],

  ["/api/session/resume", sessionService.resume],

  ["/api/session/list", sessionService.list],

  ["/api/session/save", sessionService.save],

  ["/api/session/finish", sessionService.finish],

  ["/api/session/reopen", sessionService.reopen],

  ["/api/session/historical", historicalSessions],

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
]);

/* ---------- HTTP helpers ---------- */

async function readBody(req) {
  const chunks = [];

  let size = 0;

  for await (const chunk of req) {
    size += chunk.length;

    if (size > MAX_BODY_BYTES) {
      throw httpError(
        413,
        "Request too large."
      );
    }

    chunks.push(chunk);
  }

  const text = Buffer.concat(chunks)
    .toString("utf8");

  let body;

  try {
    body = JSON.parse(text || "{}");
  } catch {
    throw httpError(
      400,
      "Invalid JSON request."
    );
  }

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    throw httpError(
      400,
      "Invalid request body."
    );
  }

  return body;
}

function send(
  res,
  status,
  body,
  contentType
) {
  res.writeHead(status, {
    "Content-Type": contentType,

    "Cache-Control": "no-store",

    "X-Content-Type-Options": "nosniff",

    "Referrer-Policy": "same-origin",

    "X-Frame-Options": "DENY",
  });

  res.end(body);
}

function sendJSON(res, status, data) {
  send(
    res,

    status,

    JSON.stringify(data),

    JSON_TYPE
  );
}

/* ---------- HTTP server ---------- */

const server = http.createServer(
  async (req, res) => {
    let pathname = "";

    try {
      const url = new URL(
        req.url,

        "http://localhost"
      );

      pathname = url.pathname;

      if (
        req.method === "POST" &&
        ROUTES.has(pathname)
      ) {
        if (!authorized(req)) {
          return sendJSON(
            res,
            401,
            {
              error: "Wrong password.",
            }
          );
        }

        const contentType =
          req.headers["content-type"] || "";

        if (
          contentType
            .split(";")[0]
            .trim()
            .toLowerCase() !== "application/json"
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

        const body = await readBody(req);

        const handler = ROUTES.get(
          pathname
        );

        const result = await handler(
          body
        );

        return sendJSON(
          res,
          200,
          result
        );
      }

      if (
        req.method === "GET" &&
        STATIC.has(pathname)
      ) {
        const [filename, contentType] =
          STATIC.get(pathname);

        const content = await readFile(
          new URL(filename, import.meta.url)
        );

        return send(
          res,

          200,

          content,

          contentType
        );
      }

      send(
        res,

        404,

        "Not found",

        "text/plain; charset=utf-8"
      );
    } catch (error) {
      console.error(
        `${pathname} error:`,
        error.message
      );

      if (
        res.headersSent ||
        res.destroyed
      ) {
        return;
      }

      const status =
        Number.isInteger(error.status) &&
        error.status >= 400 &&
        error.status <= 599
          ? error.status
          : 500;

      sendJSON(
        res,

        status,

        {
          error:
            error.message ||
            "Server error.",
        }
      );
    }
  }
);

server.listen(PORT, HOST, () => {
  console.log("");

  console.log(
    "Learning4Kids Dashboard v0.6.0"
  );

  console.log(
    "--------------------------------"
  );

  console.log(
    `Dashboard: http://${HOST}:${PORT}`
  );

  console.log(
    `Sessions:  http://${HOST}:${PORT}/sessions`
  );

  console.log(
    `Guide:     http://${HOST}:${PORT}/guide`
  );

  console.log(
    `Analysis:  http://${HOST}:${PORT}/analysis`
  );

  console.log("");
});