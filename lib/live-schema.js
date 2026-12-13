/**
 * Learning4Kids
 * Phase 3B — Live events spreadsheet schema.
 */

import {
  SESSION_TABLES,
  getSessionSheetId,
  ensureSessionSchema,
  sessionSheetsRequest,
  quoteSessionTab,
  readSessionMetadata,
  allocateSessionTabId,
  createHeaderRequest,
  inspectSessionHeader,
  validateSessionTableNames,
} from "./session-schema.js";

/* ---------- Configuration ---------- */

export const LIVE_SCHEMA_VERSION = 1;

export const LIVE_EVENT_TAB =
  process.env.LIVE_EVENT_TAB ||
  "Live events";

export const LIVE_EVENT_HEADER = Object.freeze([
  "Event ID",
  "Session ID",
  "Schema version",
  "Session revision",
  "Request ID",
  "Sequence",
  "Event type",
  "Session date",
  "Session type",
  "Period",
  "Previous period",
  "Elapsed milliseconds",
  "Elapsed time",
  "Recorded at",
  "Observation ID",
  "Source",
  "Skill ID",
  "Section",
  "Skill",
  "Points",
  "Text",
  "Saved at",
]);

const SESSION_ANALYSIS_TAB =
  process.env.SESSION_ANALYSIS_TAB ||
  "Session analysis";

/* ---------- Errors ---------- */

function fail(message) {
  const error = new Error(message);

  error.status = 500;

  throw error;
}

/* ---------- Configuration validation ---------- */

export function validateLiveTableNames() {
  return validateSessionTableNames([
    ...SESSION_TABLES,

    {
      title: SESSION_ANALYSIS_TAB,

      header: ["Analysis ID"],
    },

    {
      title: LIVE_EVENT_TAB,

      header: LIVE_EVENT_HEADER,
    },
  ]);
}

/* ---------- Header validation ---------- */

export function validateLiveHeader(header) {
  const inspection = inspectSessionHeader(
    header,

    LIVE_EVENT_HEADER
  );

  if (
    !inspection.compatible ||
    inspection.missing.length
  ) {
    fail(
      `The "${LIVE_EVENT_TAB}" tab has an ` +
      "incompatible or incomplete header. " +
      "No existing data was overwritten."
    );
  }

  return true;
}

/* ---------- New spreadsheet tab ---------- */

export function buildLiveSchemaRequests(
  tabId
) {
  if (
    !Number.isSafeInteger(tabId) ||
    tabId < 0
  ) {
    fail("Invalid live event spreadsheet tab ID.");
  }

  return [
    {
      addSheet: {
        properties: {
          sheetId: tabId,

          title: LIVE_EVENT_TAB,

          gridProperties: {
            rowCount: 1000,

            columnCount: Math.max(
              26,
              LIVE_EVENT_HEADER.length
            ),

            frozenRowCount: 1,
          },
        },
      },
    },

    createHeaderRequest(
      tabId,

      LIVE_EVENT_HEADER
    ),

    {
      updateDimensionProperties: {
        range: {
          sheetId: tabId,

          dimension: "ROWS",

          startIndex: 0,

          endIndex: 1,
        },

        properties: {
          pixelSize: 42,
        },

        fields: "pixelSize",
      },
    },
  ];
}

/* ---------- Read existing header ---------- */

async function readLiveHeader(
  sheetId,
  title
) {
  const range = encodeURIComponent(
    `${quoteSessionTab(title)}!1:1`
  );

  const result = await sessionSheetsRequest(
    sheetId,

    `/values/${range}?valueRenderOption=FORMULA`
  );

  return result.values?.[0] ?? [];
}

/* ---------- Upgrade planning ---------- */

export async function planLiveUpgrade(
  sheetId = getSessionSheetId()
) {
  validateLiveTableNames();

  const metadata =
    await readSessionMetadata(sheetId);

  const sheets = (
    metadata.sheets ?? []
  ).map(
    (sheet) => sheet.properties
  );

  const existing = sheets.find(
    (sheet) =>
      sheet.title.toLowerCase() ===
      LIVE_EVENT_TAB.toLowerCase()
  );

  if (existing) {
    if (
      existing.sheetType &&
      existing.sheetType !== "GRID"
    ) {
      fail(
        `The "${existing.title}" tab must be ` +
        "a standard spreadsheet grid."
      );
    }

    const header = await readLiveHeader(
      sheetId,

      existing.title
    );

    validateLiveHeader(header);

    return {
      schemaVersion: LIVE_SCHEMA_VERSION,

      spreadsheetTitle:
        metadata.properties?.title ?? "",

      sheetId,

      tabId: existing.sheetId,

      title: existing.title,

      header: LIVE_EVENT_HEADER,

      requiresUpgrade: false,

      operations: [
        {
          tab: existing.title,

          action: "Already current",

          columns: LIVE_EVENT_HEADER.length,
        },
      ],

      requests: [],
    };
  }

  const usedIds = new Set(
    sheets.map(
      (sheet) => sheet.sheetId
    )
  );

  const tabId =
    allocateSessionTabId(usedIds);

  return {
    schemaVersion: LIVE_SCHEMA_VERSION,

    spreadsheetTitle:
      metadata.properties?.title ?? "",

    sheetId,

    tabId,

    title: LIVE_EVENT_TAB,

    header: LIVE_EVENT_HEADER,

    requiresUpgrade: true,

    operations: [
      {
        tab: LIVE_EVENT_TAB,

        action: "Create live events tab",

        columns: LIVE_EVENT_HEADER.length,
      },
    ],

    requests: buildLiveSchemaRequests(
      tabId
    ),
  };
}

/* ---------- Apply upgrade ---------- */

export async function upgradeLiveSchema(
  sheetId = getSessionSheetId()
) {
  validateLiveTableNames();

  /*
   * Ensure Phase 2 tables exist before creating
   * the Phase 3 live events table.
   */

  await ensureSessionSchema(sheetId);

  const plan = await planLiveUpgrade(
    sheetId
  );

  if (!plan.requiresUpgrade) {
    return {
      ...plan,

      upgraded: false,
    };
  }

  try {
    await sessionSheetsRequest(
      sheetId,

      ":batchUpdate",

      {
        method: "POST",

        data: {
          requests: plan.requests,

          includeSpreadsheetInResponse: false,
        },
      }
    );
  } catch (error) {
    /*
     * Another server process might have created
     * the tab while this request was running.
     *
     * Only accept it after validating the schema.
     */

    if (
      error.googleStatus !== 400 ||
      !/already exists/i.test(error.message)
    ) {
      throw error;
    }

    const concurrentPlan =
      await planLiveUpgrade(sheetId);

    if (concurrentPlan.requiresUpgrade) {
      throw error;
    }

    return {
      ...concurrentPlan,

      upgraded: false,
    };
  }

  const verification =
    await planLiveUpgrade(sheetId);

  if (verification.requiresUpgrade) {
    fail(
      "The live events tab was created, " +
      "but verification failed."
    );
  }

  return {
    ...verification,

    upgraded: true,

    operations: plan.operations,
  };
}

/* ---------- Automatic initialization ---------- */

const initialization = new Map();

export function ensureLiveSchema(
  sheetId = getSessionSheetId()
) {
  if (initialization.has(sheetId)) {
    return initialization.get(sheetId);
  }

  const operation =
    upgradeLiveSchema(sheetId)
      .catch((error) => {
        initialization.delete(sheetId);

        throw error;
      });

  initialization.set(
    sheetId,

    operation
  );

  return operation;
}

/* ---------- Cache management ---------- */

export function resetLiveSchemaCache(
  sheetId
) {
  if (sheetId) {
    initialization.delete(sheetId);
  } else {
    initialization.clear();
  }
}