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

export const AI_ANALYSIS_TAB =
  process.env.AI_ANALYSIS_TAB || "AI analysis";

export const SESSION_ANALYSIS_TAB =
  process.env.SESSION_ANALYSIS_TAB ||
  "Session analysis";

export const AI_ANALYSIS_HEADER = Object.freeze([
  "Analysis ID",
  "Scope hash",
  "Version",
  "Analyzed at",
  "Assessment",
  "Period",
  "From",
  "To",
  "Session ID",
  "Sessions",
  "Observations",
  "Language",
  "Provider",
  "Model",
  "Content hash",
  "Input tokens",
  "Cached input tokens",
  "Output tokens",
  "Total tokens",
  "Estimated USD",
  "Summary",
  "Data (JSON)",
]);

function fail(message) {
  const error = new Error(message);
  error.status = 500;
  throw error;
}

export function validateAnalysisTables() {
  return validateSessionTableNames([
    ...SESSION_TABLES,

    {
      title: SESSION_ANALYSIS_TAB,
      header: ["Analysis ID"],
    },

    {
      title: LIVE_EVENT_TAB,
      header: ["Event ID"],
    },

    {
      title: AI_ANALYSIS_TAB,
      header: AI_ANALYSIS_HEADER,
    },
  ]);
}

function validateHeader(header) {
  const result = inspectSessionHeader(
    header,
    AI_ANALYSIS_HEADER
  );

  if (
    !result.compatible ||
    result.missing.length
  ) {
    fail(
      `Incompatible "${AI_ANALYSIS_TAB}" header. ` +
      "No existing records were overwritten."
    );
  }
}

/* ---------- Tab initialization ---------- */

let initialization = null;

async function initialize() {
  validateAnalysisTables();

  const sheetId = getSessionSheetId();

  const metadata = await readSessionMetadata(
    sheetId
  );

  const sheets = (metadata.sheets ?? [])
    .map((sheet) => sheet.properties);

  const existing = sheets.find(
    (sheet) =>
      sheet.title.toLowerCase() ===
      AI_ANALYSIS_TAB.toLowerCase()
  );

  if (existing) {
    if (
      existing.sheetType &&
      existing.sheetType !== "GRID"
    ) {
      fail("AI analysis must be a spreadsheet grid.");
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

                title: AI_ANALYSIS_TAB,

                gridProperties: {
                  rowCount: 1000,
                  columnCount: 26,
                  frozenRowCount: 1,
                },
              },
            },
          },

          createHeaderRequest(
            tabId,
            AI_ANALYSIS_HEADER
          ),
        ],
      },
    }
  );

  return {
    sheetId,
    tabId,
    title: AI_ANALYSIS_TAB,
  };
}

export function ensureAnalysisTab() {
  if (!initialization) {
    initialization = initialize()
      .catch((error) => {
        initialization = null;

        throw error;
      });
  }

  return initialization;
}

/* ---------- Read new analysis history ---------- */

export async function readAnalysisHistory() {
  const tab = await ensureAnalysisTab();

  const range = encodeURIComponent(
    `${quoteSessionTab(tab.title)}!A1:V`
  );

  const result = await sessionSheetsRequest(
    tab.sheetId,

    `/values/${range}?valueRenderOption=UNFORMATTED_VALUE`
  );

  const rows = result.values ?? [];

  validateHeader(rows[0] ?? []);

  const records = [];

  const ids = new Set();

  for (const row of rows.slice(1)) {
    if (!row.some((value) => value != null && value !== "")) {
      continue;
    }

    let record;

    try {
      record = JSON.parse(row[21]);
    } catch {
      fail(
        "An AI history row contains invalid JSON. " +
        "Repair or back up the row before continuing."
      );
    }

    if (
      !record ||
      typeof record.analysisId !== "string" ||
      record.analysisId !== row[0] ||
      record.scopeHash !== row[1] ||
      record.contentHash !== row[14] ||
      !Number.isSafeInteger(record.version) ||
      record.version !== row[2] ||
      typeof record.analyzedAt !== "string" ||
      !record.options ||
      !["completed", "failed"].includes(record.status)
    ) {
      fail("An AI history record is inconsistent.");
    }

    if (ids.has(record.analysisId)) {
      fail("Duplicate AI analysis ID found.");
    }

    ids.add(record.analysisId);

    records.push(record);
  }

  return records.sort(
    (a, b) =>
      b.analyzedAt.localeCompare(a.analyzedAt) ||
      b.version - a.version
  );
}

/* ---------- Read previous Phase 2 history ---------- */

export async function readOldSessionHistory(
  sessionId
) {
  const id = getSessionSheetId();

  const metadata = await readSessionMetadata(id);

  const existing = metadata.sheets?.find(
    (sheet) =>
      sheet.properties.title.toLowerCase() ===
      SESSION_ANALYSIS_TAB.toLowerCase()
  );

  if (!existing) {
    return [];
  }

  const range = encodeURIComponent(
    `${quoteSessionTab(existing.properties.title)}!A2:K`
  );

  const result = await sessionSheetsRequest(
    id,
    `/values/${range}?valueRenderOption=UNFORMATTED_VALUE`
  );

  const records = [];

  for (const row of result.values ?? []) {
    if (row[1] !== sessionId || !row[10]) {
      continue;
    }

    try {
      const record = JSON.parse(row[10]);

      if (
        record.sessionId === sessionId &&
        record.analysis
      ) {
        records.push({
          ...record,
          legacy: true,
        });
      }
    } catch {
      // Existing historical rows remain untouched.
    }
  }

  return records.sort(
    (a, b) =>
      String(b.analyzedAt).localeCompare(
        String(a.analyzedAt)
      )
  );
}

/* ---------- Spreadsheet serialization ---------- */

export function createAnalysisRow(record) {
  const serialized = JSON.stringify(record);

  if (serialized.length > 49000) {
    fail("Analysis exceeds the spreadsheet cell limit.");
  }

  const usage = record.usage ?? {};

  return [
    record.analysisId,
    record.scopeHash,
    record.version,
    record.analyzedAt,
    record.options.source,
    record.options.period,
    record.from,
    record.to,
    record.sessionId ?? "",
    record.sessionCount,
    record.observationCount,
    record.options.language,
    record.provider,
    record.model,
    record.contentHash,
    usage.inputTokens ?? "",
    usage.cachedInputTokens ?? "",
    usage.outputTokens ?? "",
    usage.totalTokens ?? "",
    usage.estimatedCostUSD ?? "",
    record.analysis?.summary ?? "Incomplete analysis",
    serialized,
  ];
}

/* ---------- Append new version ---------- */

export async function appendAnalysis(record) {
  const tab = await ensureAnalysisTab();

  const row = createAnalysisRow(record);

  if (row.length !== AI_ANALYSIS_HEADER.length) {
    fail("AI analysis row length mismatch.");
  }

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

/* ---------- Usage totals ---------- */

export function analysisUsageTotals(records) {
  const totals = {
    requests: records.length,
    completed: 0,
    failed: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    estimatedCostUSD: 0,
    unknownCostRequests: 0,
  };

  for (const record of records) {
    const usage = record.usage ?? {};

    if (record.status === "completed") {
      totals.completed++;
    } else {
      totals.failed++;
    }

    totals.inputTokens += usage.inputTokens ?? 0;

    totals.cachedInputTokens +=
      usage.cachedInputTokens ?? 0;

    totals.outputTokens += usage.outputTokens ?? 0;

    totals.totalTokens += usage.totalTokens ?? 0;

    if (Number.isFinite(usage.estimatedCostUSD)) {
      totals.estimatedCostUSD += usage.estimatedCostUSD;
    } else {
      totals.unknownCostRequests++;
    }
  }

  totals.estimatedCostUSD = Number(
    totals.estimatedCostUSD.toFixed(8)
  );

  return totals;
}
