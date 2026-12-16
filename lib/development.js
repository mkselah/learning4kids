import {
  SESSION_TABLES,
  getSessionSheetId,
  sessionSheetsRequest,
  readSessionMetadata,
  allocateSessionTabId,
  createHeaderRequest,
  sessionRowData,
  quoteSessionTab,
  inspectSessionHeader,
  validateSessionTableNames,
} from "./session-schema.js";

import {
  LIVE_EVENT_TAB,
} from "./live-schema.js";

import {
  AI_ANALYSIS_TAB,
  SESSION_ANALYSIS_TAB,
  readAnalysisHistory,
} from "./analysis-store.js";

import {
  loadAnalysisSessions,
  todayISO,
} from "./analysis-data.js";

import {
  sessionOperationQueue,
} from "./live-service.js";

import {
  requireRequestId,
  requireSessionId,
  requireRevision,
} from "../shared/session.js";

import {
  isValidSessionDate,
} from "../shared/observation.js";

import {
  getSkillById,
} from "../shared/skills.js";

import {
  countActions,
} from "../shared/scoring.js";

import {
  GOAL_METRICS,
  MIN_ACTIONS,
  skillStatistics,
  shiftDate,
} from "../shared/development.js";

import {
  sessionRequestHash,
} from "./session-service.js";

export const DEVELOPMENT_TAB =
  process.env.DEVELOPMENT_TAB || "Development";

export const DEVELOPMENT_HEADER = Object.freeze([
  "Record ID",
  "Revision",
  "Kind",
  "Date",
  "Title",
  "Skill ID",
  "Session ID",
  "Updated at",
  "Request ID",
  "Request hash",
  "Data (JSON)",
]);

function fail(status, message) {
  const error = new Error(message);

  error.status = status;

  throw error;
}

export function validateDevelopmentTables() {
  return validateSessionTableNames([
    ...SESSION_TABLES,

    {
      title: LIVE_EVENT_TAB,
      header: ["Event ID"],
    },

    {
      title: AI_ANALYSIS_TAB,
      header: ["Analysis ID"],
    },

    {
      title: SESSION_ANALYSIS_TAB,
      header: ["Analysis ID"],
    },

    {
      title: DEVELOPMENT_TAB,
      header: DEVELOPMENT_HEADER,
    },
  ]);
}

/* ---------- Google Sheets ---------- */

function validateHeader(header) {
  const result = inspectSessionHeader(
    header,
    DEVELOPMENT_HEADER
  );

  if (
    !result.compatible ||
    result.missing.length
  ) {
    fail(
      500,
      `Incompatible "${DEVELOPMENT_TAB}" header. Existing data was not overwritten.`
    );
  }
}

let initialization = null;

async function initialize() {
  validateDevelopmentTables();

  const sheetId = getSessionSheetId();

  const metadata = await readSessionMetadata(
    sheetId
  );

  const sheets = (metadata.sheets ?? [])
    .map((sheet) => sheet.properties);

  const existing = sheets.find(
    (sheet) =>
      sheet.title.toLowerCase() ===
      DEVELOPMENT_TAB.toLowerCase()
  );

  if (existing) {
    if (
      existing.sheetType &&
      existing.sheetType !== "GRID"
    ) {
      fail(
        500,
        "Development must be a standard spreadsheet grid."
      );
    }

    const range = encodeURIComponent(
      `${quoteSessionTab(existing.title)}!1:1`
    );

    const result = await sessionSheetsRequest(
      sheetId,

      `/values/${range}?valueRenderOption=FORMULA`
    );

    validateHeader(result.values?.[0] ?? []);

    return {
      sheetId,
      tabId: existing.sheetId,
      title: existing.title,
    };
  }

  const tabId = allocateSessionTabId(
    new Set(
      sheets.map((sheet) => sheet.sheetId)
    )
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
                title: DEVELOPMENT_TAB,

                gridProperties: {
                  rowCount: 1000,
                  columnCount: 15,
                  frozenRowCount: 1,
                },
              },
            },
          },

          createHeaderRequest(
            tabId,
            DEVELOPMENT_HEADER
          ),
        ],
      },
    }
  );

  return {
    sheetId,
    tabId,
    title: DEVELOPMENT_TAB,
  };
}

export function ensureDevelopmentTab() {
  if (!initialization) {
    initialization = initialize()
      .catch((error) => {
        initialization = null;

        throw error;
      });
  }

  return initialization;
}

/* ---------- Append-only history ---------- */

async function readRecords() {
  const tab = await ensureDevelopmentTab();

  const range = encodeURIComponent(
    `${quoteSessionTab(tab.title)}!A1:K`
  );

  const result = await sessionSheetsRequest(
    tab.sheetId,

    `/values/${range}?valueRenderOption=UNFORMATTED_VALUE`
  );

  const rows = result.values ?? [];

  validateHeader(rows[0] ?? []);

  const records = new Map();

  const requests = new Map();

  for (const row of rows.slice(1)) {
    if (!row.some((value) => value !== "" && value != null)) {
      continue;
    }

    let record;

    try {
      record = JSON.parse(row[10]);
    } catch {
      fail(
        500,
        "A Development row contains invalid JSON."
      );
    }

    if (
      !record ||
      typeof record.id !== "string" ||
      record.id !== row[0] ||
      record.revision !== row[1] ||
      record.kind !== row[2] ||
      record.requestId !== row[8] ||
      record.requestHash !== row[9] ||
      !Number.isSafeInteger(record.revision) ||
      record.revision < 1 ||
      !isValidSessionDate(record.date)
    ) {
      fail(
        500,
        "An inconsistent Development record was found."
      );
    }

    const previous = records.get(record.id);

    if (
      record.revision !==
      (previous?.revision ?? 0) + 1
    ) {
      fail(
        500,
        "Development record revisions are inconsistent."
      );
    }

    if (requests.has(record.requestId)) {
      fail(
        500,
        "Duplicate Development request ID."
      );
    }

    records.set(record.id, record);

    requests.set(record.requestId, record);
  }

  return {
    tab,
    records,
    requests,
  };
}

async function appendRecord(tab, record) {
  const row = [
    record.id,
    record.revision,
    record.kind,
    record.date,
    record.title,
    record.skillId ?? "",
    record.sessionId ?? "",
    record.updatedAt,
    record.requestId,
    record.requestHash,
    JSON.stringify(record),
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

/* ---------- Session data ---------- */

export function compactSessions(sessions) {
  return sessions
    .filter((session) =>
      !session.deletedAt &&
      session.status === "finished"
    )
    .map((session) => {
      const information = session.information;

      return {
        sessionId: session.sessionId,
        status: session.status,
        createdAt: session.createdAt,
        date: information.date,
        title: information.title || information.type,
        type: information.type,
        position: information.position,
        durationMinutes: information.durationMinutes,
        playerRating: information.playerRating,
        playerEnjoyment: information.playerEnjoyment,
        playerStrengths: information.playerStrengths,
        playerImprovements: information.playerImprovements,
        playerReflection: information.playerReflection,

        observations: session.observations
          .filter((item) => !item.deletedAt)
          .map((item) => ({
            source: item.source,
            skillId: item.skillId,
            counts: countActions(item.taps),
          })),
      };
    });
}

async function loadFinishedSessions() {
  const sessions = await loadAnalysisSessions(false);

  return compactSessions(sessions);
}

/* ---------- Validation ---------- */

function text(value, maximum, required = false) {
  if (value == null) {
    value = "";
  }

  if (
    typeof value !== "string" ||
    value.length > maximum
  ) {
    fail(400, "Invalid text or text is too long.");
  }

  const result = value.trim();

  if (required && !result) {
    fail(400, "Enter a title.");
  }

  return result;
}

function validDate(value) {
  if (!isValidSessionDate(value)) {
    fail(400, "Invalid date.");
  }

  return value;
}

function validSkill(value) {
  const skill = getSkillById(value);

  if (!skill || skill.id !== value) {
    fail(400, "Select a valid skill.");
  }

  return skill;
}

function validNumber(value, minimum, maximum) {
  if (
    !Number.isFinite(value) ||
    value < minimum ||
    value > maximum
  ) {
    fail(
      400,
      `Enter a number between ${minimum} and ${maximum}.`
    );
  }

  return value;
}

export function prepareDevelopmentRecord(
  input,
  sessions,
  today = todayISO()
) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    fail(400, "Invalid development record.");
  }

  const kind = input.kind;

  const supported = [
    "goal",
    "activity",
    "milestone",
    "evaluation",
    "followup",
  ];

  if (!supported.includes(kind)) {
    fail(400, "Unknown development record type.");
  }

  const notes = text(input.notes, 3000);

  if (kind === "evaluation") {
    const sessionId = requireSessionId(
      input.sessionId
    );

    const session = sessions.find(
      (item) => item.sessionId === sessionId
    );

    if (!session) {
      fail(404, "Finished session not found.");
    }

    if (!Number.isInteger(input.rating)) {
      fail(400, "Select a parent rating.");
    }

    return {
      kind,
      sessionId,
      date: session.date,
      title: "Parent evaluation",
      rating: validNumber(input.rating, 1, 5),
      notes,
    };
  }

  const date = validDate(input.date);

  const title = text(input.title, 500, true);

  const common = {
    kind,
    date,
    title,
    notes,
  };

  if (kind === "goal") {
    const skill = validSkill(input.skillId);

    const dueDate = validDate(input.dueDate);

    if (dueDate < date) {
      fail(
        400,
        "Goal deadline must be after the start date."
      );
    }

    if (!Object.hasOwn(GOAL_METRICS, input.metric)) {
      fail(400, "Invalid goal measurement.");
    }

    const target = validNumber(
      input.target,
      0,
      100
    );

    const baselineEnd = shiftDate(date, -1);

    const baselineStart = shiftDate(date, -30);

    const baseline = skillStatistics(
      sessions,
      skill.id,
      baselineStart,
      baselineEnd < today ? baselineEnd : today
    );

    if (baseline.actions < MIN_ACTIONS) {
      fail(
        400,
        `At least ${MIN_ACTIONS} actions are required in the 30 days before the goal starts.`
      );
    }

    const startingValue = baseline[input.metric];

    const decrease = input.metric === "zeroPointRate";

    if (
      decrease
        ? target >= startingValue
        : target <= startingValue
    ) {
      fail(
        400,

        decrease
          ? "The target must be below the baseline."
          : "The target must be above the baseline."
      );
    }

    return {
      ...common,
      skillId: skill.id,
      metric: input.metric,
      target,
      dueDate,
      baseline: startingValue,
      baselineActions: baseline.actions,
      baselineStart,
      baselineEnd:
        baselineEnd < today ? baselineEnd : today,
    };
  }

  if (kind === "activity") {
    if (!Number.isInteger(input.minutes)) {
      fail(400, "Enter whole training minutes.");
    }

    if (input.completed === true && date > today) {
      fail(
        400,
        "Future training cannot be marked completed."
      );
    }

    return {
      ...common,

      minutes: validNumber(
        input.minutes,
        1,
        1440
      ),

      completed: input.completed === true,

      skillId: input.skillId
        ? validSkill(input.skillId).id
        : null,
    };
  }

  if (kind === "milestone") {
    if (date > today) {
      fail(
        400,
        "An achievement cannot be in the future."
      );
    }

    return common;
  }

  if (kind === "followup") {
    if (
      typeof input.analysisId !== "string" ||
      !/^ana_[0-9a-f-]{36}$/.test(input.analysisId)
    ) {
      fail(400, "Invalid analysis ID.");
    }

    if (
      !Number.isInteger(input.index) ||
      input.index < 0 ||
      input.index > 100
    ) {
      fail(400, "Invalid recommendation.");
    }

    if (
      !["Planned", "Practising", "Completed", "Review"]
        .includes(input.status)
    ) {
      fail(400, "Invalid recommendation status.");
    }

    return {
      ...common,
      analysisId: input.analysisId,
      index: input.index,
      status: input.status,
    };
  }

  fail(400, "Unsupported record.");
}

/* ---------- Load overview ---------- */

export function loadDevelopment() {
  return sessionOperationQueue(async () => {
    const sessions = await loadFinishedSessions();

    const snapshot = await readRecords();

    const warnings = [];

    let analyses = [];

    try {
      const history = await readAnalysisHistory();

      analyses = history
        .filter((item) =>
          item.status === "completed" &&
          item.analysis
        )
        .map((item) => ({
          analysisId: item.analysisId,
          from: item.from,
          to: item.to,
          analyzedAt: item.analyzedAt,
          source: item.options.source,

          summary: item.analysis.summary,

          priorities:
            item.analysis.developmentPriorities ?? [],

          recommendations:
            item.analysis.nextSession ?? [],

          exercises:
            item.analysis.exercises ?? [],

          followUp:
            item.analysis.recommendationFollowUp ?? [],
        }));
    } catch (error) {
      console.error(
        "Development AI history:",
        error.message
      );

      warnings.push(
        "Saved AI recommendations could not be loaded."
      );
    }

    return {
      ok: true,
      today: todayISO(),
      sessions,
      analyses,
      warnings,

      records: [...snapshot.records.values()]
        .filter((item) => !item.deletedAt),
    };
  });
}

/* ---------- Save overview changes ---------- */

export function saveDevelopment(body = {}) {
  return sessionOperationQueue(async () => {
    requireRequestId(body.requestId);

    requireRevision(body.expectedRevision);

    if (
      !["save", "delete"].includes(body.operation)
    ) {
      fail(400, "Invalid development operation.");
    }

    const requestHash = sessionRequestHash(
      "development",
      body
    );

    const snapshot = await readRecords();

    const previousRequest = snapshot.requests.get(
      body.requestId
    );

    if (previousRequest) {
      if (previousRequest.requestHash !== requestHash) {
        fail(
          409,
          "This request ID was used for different data."
        );
      }

      return {
        ok: true,
        duplicate: true,
        record: previousRequest,
      };
    }

    const id = body.id || body.requestId;

    requireRequestId(id);

    const existing = snapshot.records.get(id);

    if (
      (existing?.revision ?? 0) !==
      body.expectedRevision
    ) {
      fail(
        409,
        "This record has changed. Refresh and try again."
      );
    }

    if (existing?.deletedAt) {
      fail(409, "This record was already deleted.");
    }

    const now = new Date().toISOString();

    let prepared;

    if (body.operation === "delete") {
      if (!existing || body.confirmed !== true) {
        fail(
          400,
          "Deletion must be confirmed."
        );
      }

      prepared = {
        ...existing,
        deletedAt: now,
      };
    } else {
      const input = body.record;

      const sessions = [
        "goal",
        "evaluation",
      ].includes(input?.kind)
        ? await loadFinishedSessions()
        : [];

      prepared = prepareDevelopmentRecord(
        input,
        sessions
      );

      if (
        existing &&
        existing.kind !== prepared.kind
      ) {
        fail(409, "Record type cannot change.");
      }

      if (
        existing &&
        ["goal", "milestone"].includes(existing.kind)
      ) {
        fail(
          409,
          "Create a new goal or milestone instead."
        );
      }

      if (prepared.kind === "evaluation") {
        if (
          existing &&
          existing.sessionId !== prepared.sessionId
        ) {
          fail(409, "Evaluation session cannot change.");
        }

        const other = [...snapshot.records.values()]
          .find((item) =>
            !item.deletedAt &&
            item.kind === "evaluation" &&
            item.sessionId === prepared.sessionId &&
            item.id !== id
          );

        if (other) {
          fail(
            409,
            "This session already has a parent rating. Refresh first."
          );
        }
      }

      if (prepared.kind === "followup") {
        const history = await readAnalysisHistory();

        const analysis = history.find(
          (item) =>
            item.status === "completed" &&
            item.analysisId === prepared.analysisId
        );

        const recommendation =
          analysis?.analysis?.nextSession?.[prepared.index];

        if (
          !recommendation ||
          recommendation !== prepared.title
        ) {
          fail(
            400,
            "The recommendation does not match the saved analysis."
          );
        }

        if (
          existing &&
          (
            existing.analysisId !== prepared.analysisId ||
            existing.index !== prepared.index
          )
        ) {
          fail(
            409,
            "Recommendation identity cannot change."
          );
        }

        const other = [...snapshot.records.values()]
          .find((item) =>
            !item.deletedAt &&
            item.kind === "followup" &&
            item.analysisId === prepared.analysisId &&
            item.index === prepared.index &&
            item.id !== id
          );

        if (other) {
          fail(
            409,
            "This recommendation has changed. Refresh first."
          );
        }
      }
    }

    const record = {
      ...prepared,

      id,

      revision:
        (existing?.revision ?? 0) + 1,

      createdAt:
        existing?.createdAt ?? now,

      updatedAt: now,

      requestId: body.requestId,

      requestHash,
    };

    await appendRecord(
      snapshot.tab,
      record
    );

    return {
      ok: true,
      duplicate: false,
      record,
    };
  });
}
