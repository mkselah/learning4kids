/**
 * Learning4Kids
 * Phase 2D — Session-specific AI analysis.
 */

import {
  createHash,
  randomUUID,
} from "node:crypto";

import {
  analyzeSession,
} from "./analysis.js";

import {
  sessionService,
} from "./session-service.js";

import {
  SESSION_TAB,
  SESSION_OBSERVATION_TAB,
  getSessionSheetId,
  ensureSessionSchema,
  sessionSheetsRequest,
  quoteSessionTab,
  sessionRowData,
  readSessionMetadata,
  allocateSessionTabId,
  createHeaderRequest,
  inspectSessionHeader,
  validateSessionTableNames,
} from "./session-schema.js";

import {
  requireSessionId,
  checkSessionRevision,
} from "../shared/session.js";

import {
  observationSummary,
} from "../shared/observation.js";

export const SESSION_ANALYSIS_TAB =
  process.env.SESSION_ANALYSIS_TAB ||
  "Session analysis";

export const SESSION_ANALYSIS_HEADER =
  Object.freeze([
    "Analysis ID",
    "Session ID",
    "Session date",
    "Session revision",
    "Analyzed at",
    "Content hash",
    "Observations",
    "Provider",
    "Model",
    "Summary",
    "Data (JSON)",
  ]);

function fail(status, message) {
  const error = new Error(message);

  error.status = status;

  throw error;
}

/* ---------- Spreadsheet initialization ---------- */

let initialization = null;

async function initializeAnalysisTab() {
  const sheetId = getSessionSheetId();

  await ensureSessionSchema(sheetId);

  validateSessionTableNames([
    {
      title: SESSION_TAB,
      header: ["Session ID"],
    },

    {
      title: SESSION_OBSERVATION_TAB,
      header: ["Observation ID"],
    },

    {
      title: SESSION_ANALYSIS_TAB,
      header: SESSION_ANALYSIS_HEADER,
    },
  ]);

  const metadata =
    await readSessionMetadata(sheetId);

  const sheets = metadata.sheets ?? [];

  const existing = sheets.find(
    (sheet) =>
      sheet.properties.title.toLowerCase() ===
      SESSION_ANALYSIS_TAB.toLowerCase()
  );

  if (existing) {
    if (
      existing.properties.sheetType &&
      existing.properties.sheetType !== "GRID"
    ) {
      fail(
        500,
        "Session analysis tab must be a spreadsheet grid."
      );
    }

    const title = existing.properties.title;

    const range = encodeURIComponent(
      `${quoteSessionTab(title)}!1:1`
    );

    const result = await sessionSheetsRequest(
      sheetId,

      `/values/${range}?valueRenderOption=FORMULA`
    );

    const inspection = inspectSessionHeader(
      result.values?.[0] ?? [],

      SESSION_ANALYSIS_HEADER
    );

    if (
      !inspection.compatible ||
      inspection.missing.length
    ) {
      fail(
        500,

        `The existing "${title}" tab has an incompatible header. ` +
        "No data was overwritten."
      );
    }

    return {
      sheetId,

      tabId: existing.properties.sheetId,

      title,
    };
  }

  const usedIds = new Set(
    sheets.map(
      (sheet) => sheet.properties.sheetId
    )
  );

  const tabId = allocateSessionTabId(
    usedIds
  );

  await sessionSheetsRequest(
    sheetId,

    ":batchUpdate",

    {
      method: "POST",

      data: {
        requests: [
          {
            addSheet: {
              properties: {
                sheetId: tabId,

                title: SESSION_ANALYSIS_TAB,

                gridProperties: {
                  rowCount: 1000,

                  columnCount: 20,

                  frozenRowCount: 1,
                },
              },
            },
          },

          createHeaderRequest(
            tabId,

            SESSION_ANALYSIS_HEADER
          ),
        ],
      },
    }
  );

  return {
    sheetId,

    tabId,

    title: SESSION_ANALYSIS_TAB,
  };
}

function ensureAnalysisTab() {
  if (!initialization) {
    initialization =
      initializeAnalysisTab()
        .catch((error) => {
          initialization = null;

          throw error;
        });
  }

  return initialization;
}

/* ---------- Content-based outdated detection ---------- */

export function sessionContentHash(session) {
  const observations = session.observations
    .filter(
      (observation) => !observation.deletedAt
    )
    .map((observation) => ({
      observationId:
        observation.observationId,

      skillId: observation.skillId,

      source: observation.source,

      taps: observation.taps,

      notes: observation.notes,
    }))
    .sort(
      (a, b) =>
        a.observationId.localeCompare(
          b.observationId
        )
    );

  const content = {
    information: session.information,

    observations,
  };

  return createHash("sha256")
    .update(JSON.stringify(content))
    .digest("hex");
}

/* ---------- AI input ---------- */

export function buildSessionAnalysisEntries(
  session
) {
  const information = session.information;

  const entries = [];

  const context = [
    `Type: ${information.type}`,

    information.opponentLevel
      ? `Opponent level: ${information.opponentLevel}`
      : "",

    information.position
      ? `Position: ${information.position}`
      : "",

    information.durationMinutes
      ? `Duration: ${information.durationMinutes} minutes`
      : "",

    information.trainingFocus
      ? `Training focus: ${information.trainingFocus}`
      : "",

    information.videoAnalysis
      ? `Video analysis: ${information.videoAnalysis}`
      : "",

    information.videoNotes
      ? `Video notes: ${information.videoNotes}`
      : "",

    information.sessionNotes
      ? `General notes: ${information.sessionNotes}`
      : "",
  ].filter(Boolean);

  entries.push({
    section: "Session",

    skill: "Session information",

    notes: context.join("\n"),
  });

  for (const observation of session.observations) {
    if (observation.deletedAt) {
      continue;
    }

    const statistics =
      observation.statistics;

    const details = [];

    if (observation.notes) {
      details.push(
        `Observer notes: ${observation.notes}`
      );
    }

    if (!observation.notesOnly) {
      details.push(
        `Recorded result: ${observationSummary(observation)}`
      );

      details.push(
        `Coverage: ${statistics.coverage.label}`
      );

      details.push(
        `Action counts for 0, 1, 2 and 3 points: ${statistics.counts.join(", ")}`
      );
    } else {
      details.push(
        "Notes only. No action score was recorded."
      );
    }

    entries.push({
      section:
        `${observation.source} / ` +
        observation.skill.section,

      skill: observation.skill.name,

      notes: details.join("\n"),
    });
  }

  const evaluation = [
    information.playerRating != null
      ? `Player self-rating: ${information.playerRating}/5`
      : "",

    information.playerEnjoyment != null
      ? `Player enjoyment: ${information.playerEnjoyment}/5`
      : "",

    information.playerStrengths
      ? `Player's strengths: ${information.playerStrengths}`
      : "",

    information.playerImprovements
      ? `Player's improvement ideas: ${information.playerImprovements}`
      : "",

    information.playerReflection
      ? `Player reflection: ${information.playerReflection}`
      : "",
  ].filter(Boolean);

  if (evaluation.length) {
    entries.push({
      section: "Player self-evaluation",

      skill: "Player perspective",

      notes: evaluation.join("\n"),
    });
  }

  return entries;
}

/* ---------- Analysis history ---------- */

async function readHistory(sessionId) {
  const tab = await ensureAnalysisTab();

  const range = encodeURIComponent(
    `${quoteSessionTab(tab.title)}!A1:K`
  );

  const result = await sessionSheetsRequest(
    tab.sheetId,

    `/values/${range}?valueRenderOption=UNFORMATTED_VALUE`
  );

  const rows = result.values ?? [];

  const inspection = inspectSessionHeader(
    rows[0] ?? [],

    SESSION_ANALYSIS_HEADER
  );

  if (
    !inspection.compatible ||
    inspection.missing.length
  ) {
    fail(
      500,
      "Session analysis header has changed."
    );
  }

  const records = [];

  for (const row of rows.slice(1)) {
    if (row[1] !== sessionId) {
      continue;
    }

    try {
      const record = JSON.parse(row[10]);

      if (
        record.sessionId === sessionId &&
        record.analysis &&
        record.analysisId
      ) {
        records.push(record);
      }
    } catch {
      // Preserve malformed rows without displaying them.
    }
  }

  records.sort(
    (a, b) =>
      b.analyzedAt.localeCompare(a.analyzedAt)
  );

  return records;
}

/* ---------- Save analysis ---------- */

async function appendAnalysis(record) {
  const tab = await ensureAnalysisTab();

  const serialized = JSON.stringify(record);

  if (serialized.length > 45000) {
    fail(
      500,
      "Analysis is too large to store safely."
    );
  }

  const row = [
    record.analysisId,

    record.sessionId,

    record.date,

    record.revision,

    record.analyzedAt,

    record.contentHash,

    record.observationCount,

    record.provider,

    record.model,

    record.analysis.summary,

    serialized,
  ];

  await sessionSheetsRequest(
    tab.sheetId,

    ":batchUpdate",

    {
      method: "POST",

      data: {
        requests: [
          {
            appendCells: {
              sheetId: tab.tabId,

              rows: [
                sessionRowData(row),
              ],

              fields: "userEnteredValue",
            },
          },
        ],
      },
    }
  );
}

/* ---------- Public API ---------- */

export async function getSessionAnalysis(
  body
) {
  requireSessionId(body.sessionId);

  const result = await sessionService.get(
    body
  );

  const session = result.session;

  const history = await readHistory(
    session.sessionId
  );

  const saved = history[0] ?? null;

  const contentHash =
    sessionContentHash(session);

  return {
    ok: true,

    sessionId: session.sessionId,

    saved,

    history,

    stale:
      Boolean(saved) &&
      saved.contentHash !== contentHash,
  };
}

/* ---------- Prevent overlapping AI requests ---------- */

const running = new Map();

export async function generateSessionAnalysis(
  body
) {
  const id = requireSessionId(
    body.sessionId
  );

  if (running.has(id)) {
    fail(
      409,
      "Analysis is already running for this session."
    );
  }

  const operation = generate(body);

  running.set(id, operation);

  try {
    return await operation;
  } finally {
    running.delete(id);
  }
}

async function generate(body) {
  const result = await sessionService.get(
    body
  );

  const session = result.session;

  checkSessionRevision(
    body.expectedRevision,

    session.revision
  );

  if (session.status !== "finished") {
    fail(
      409,
      "Finish the session before generating an analysis."
    );
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    fail(
      503,
      "ANTHROPIC_API_KEY is not configured."
    );
  }

  const contentHash =
    sessionContentHash(session);

  const history = await readHistory(
    session.sessionId
  );

  const existing = history[0] ?? null;

  if (
    existing &&
    existing.contentHash === contentHash &&
    body.force !== true
  ) {
    return {
      ok: true,

      cached: true,

      sessionId: session.sessionId,

      saved: existing,

      history,

      stale: false,
    };
  }

  const entries =
    buildSessionAnalysisEntries(session);

  const inputSize =
    JSON.stringify(entries).length;

  if (inputSize > 120000) {
    fail(
      413,
      "This session contains too much text for the current AI analysis."
    );
  }

  const analysis = await analyzeSession(
    session.information.date,

    entries
  );

  if (!analysis.summary) {
    fail(
      502,
      "The AI returned an empty analysis."
    );
  }

  const latest = await sessionService.get({
    sessionId: session.sessionId,
  });

  if (
    latest.session.revision !== session.revision ||
    latest.session.status !== "finished" ||
    sessionContentHash(latest.session) !==
      contentHash
  ) {
    fail(
      409,
      "The session changed during analysis. Generate a new analysis."
    );
  }

  const record = {
    analysisId: `ana_${randomUUID()}`,

    sessionId: session.sessionId,

    date: session.information.date,

    revision: session.revision,

    analyzedAt: new Date().toISOString(),

    contentHash,

    observationCount:
      session.observations.length,

    provider: "Anthropic",

    model:
      process.env.ANALYSIS_MODEL ||
      "claude-sonnet-4-5",

    analysis,
  };

  await appendAnalysis(record);

  return {
    ok: true,

    cached: false,

    sessionId: session.sessionId,

    saved: record,

    history: [
      record,
      ...history,
    ],

    stale: false,
  };
}