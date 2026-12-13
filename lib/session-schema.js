/**
 * Learning4Kids
 * Phase 2A — Google Sheets session schema.
 */

import {
  GoogleAuth,
} from "google-auth-library";

import {
  parseSheetId,
} from "./sheets.js";

import {
  SESSION_HEADER,
  SESSION_OBSERVATION_HEADER,
  SESSION_SCHEMA_VERSION,
} from "../shared/session.js";

/* ---------- Configuration ---------- */

const BASE =
  "https://sheets.googleapis.com/v4/spreadsheets";

export const SESSION_TAB =
  process.env.SESSION_TAB || "Sessions";

export const SESSION_OBSERVATION_TAB =
  process.env.SESSION_OBSERVATION_TAB ||
  "Session observations";

const LOG_TAB =
  process.env.LOG_TAB || "Skill log";

const ANALYSIS_TAB =
  process.env.ANALYSIS_TAB || "Notes analysis";

export const SESSION_TABLES = Object.freeze([
  Object.freeze({
    key: "sessions",

    title: SESSION_TAB,

    header: SESSION_HEADER,
  }),

  Object.freeze({
    key: "observations",

    title: SESSION_OBSERVATION_TAB,

    header: SESSION_OBSERVATION_HEADER,
  }),
]);

const auth = new GoogleAuth({
  keyFile:
    process.env.GOOGLE_KEY_FILE ||
    "./service-account.json",

  scopes: [
    "https://www.googleapis.com/auth/spreadsheets",
  ],
});

/* ---------- Spreadsheet selection ---------- */

export function getSessionSheetId() {
  const configured =
    process.env.SESSION_SHEET_ID ||
    process.env.MONTHLY_SHEET_ID ||
    process.env.WEEKLY_SHEET_ID;

  const id = parseSheetId(configured);

  if (!id) {
    throw new Error(
      "Missing SESSION_SHEET_ID, " +
      "MONTHLY_SHEET_ID or WEEKLY_SHEET_ID."
    );
  }

  if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new Error(
      "Invalid session spreadsheet ID."
    );
  }

  return id;
}

/* ---------- Google Sheets helpers ---------- */

export function quoteSessionTab(title) {
  return `'${String(title).replace(/'/g, "''")}'`;
}

export async function sessionSheetsRequest(
  sheetId,
  suffix = "",
  options = {}
) {
  if (!/^[a-zA-Z0-9_-]+$/.test(sheetId)) {
    throw new Error(
      "Invalid spreadsheet ID."
    );
  }

  const client = await auth.getClient();

  const method = options.method || "GET";

  try {
    const response = await client.request({
      url: `${BASE}/${sheetId}${suffix}`,

      method,

      data: options.data,

      timeout: 60000,

      retry: false,
    });

    return response.data;
  } catch (error) {
    const message =
      error.response?.data?.error?.message ||
      error.message ||
      "Unknown Google Sheets error.";

    const wrapped = new Error(
      `Google Sheets: ${message}`
    );

    wrapped.status = 502;

    wrapped.googleStatus =
      error.response?.status;

    throw wrapped;
  }
}

/* ---------- Configuration validation ---------- */

export function validateSessionTableNames(
  tables = SESSION_TABLES
) {
  const used = new Set();

  const reserved = new Set([
    LOG_TAB.toLowerCase(),

    ANALYSIS_TAB.toLowerCase(),

    "form responses 1",
  ]);

  for (const table of tables) {
    const title = table.title;

    if (
      typeof title !== "string" ||
      !title.trim() ||
      title.length > 100 ||
      title !== title.trim() ||
      /[\\/?*[\]:]/.test(title)
    ) {
      throw new Error(
        `Invalid session tab name: "${title}".`
      );
    }

    const normalized = title.toLowerCase();

    if (reserved.has(normalized)) {
      throw new Error(
        `Session tab "${title}" conflicts with an existing application tab.`
      );
    }

    if (used.has(normalized)) {
      throw new Error(
        `Duplicate session tab name: "${title}".`
      );
    }

    used.add(normalized);

    if (
      !Array.isArray(table.header) ||
      !table.header.length ||
      new Set(table.header).size !==
        table.header.length
    ) {
      throw new Error(
        `Invalid header configuration for "${title}".`
      );
    }
  }

  return true;
}

/* ---------- Header validation ---------- */

export function inspectSessionHeader(
  currentHeader,
  expectedHeader
) {
  if (
    !Array.isArray(currentHeader) ||
    !Array.isArray(expectedHeader)
  ) {
    throw new Error(
      "Spreadsheet headers must be arrays."
    );
  }

  const current = currentHeader.map(
    (value) => String(value ?? "")
  );

  const expected = expectedHeader.map(
    (value) => String(value)
  );

  while (
    current.length &&
    current.at(-1) === ""
  ) {
    current.pop();
  }

  if (!current.length) {
    return {
      status: "empty",

      missing: [...expected],

      compatible: true,
    };
  }

  const commonLength = Math.min(
    current.length,
    expected.length
  );

  for (
    let index = 0;
    index < commonLength;
    index++
  ) {
    if (current[index] !== expected[index]) {
      return {
        status: "incompatible",

        compatible: false,

        column: index + 1,

        expected: expected[index],

        actual: current[index],

        missing: [],
      };
    }
  }

  if (current.length < expected.length) {
    return {
      status: "extend",

      compatible: true,

      missing: expected.slice(
        current.length
      ),
    };
  }

  return {
    status:
      current.length === expected.length
        ? "current"
        : "additional-columns",

    compatible: true,

    missing: [],
  };
}

/* ---------- Column names ---------- */

export function spreadsheetColumnName(
  number
) {
  if (
    !Number.isSafeInteger(number) ||
    number < 1
  ) {
    throw new Error(
      "Invalid spreadsheet column number."
    );
  }

  let result = "";

  while (number > 0) {
    number--;

    result =
      String.fromCharCode(
        65 + (number % 26)
      ) +
      result;

    number = Math.floor(number / 26);
  }

  return result;
}

/* ---------- Read spreadsheet structure ---------- */

export async function readSessionMetadata(
  sheetId
) {
  const fields = [
    "spreadsheetId",
    "properties(title)",
    "sheets(properties(sheetId,title,sheetType,gridProperties(rowCount,columnCount,frozenRowCount)))",
  ].join(",");

  return sessionSheetsRequest(
    sheetId,

    `?fields=${encodeURIComponent(fields)}`
  );
}

async function readSessionHeader(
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

/**
 * Never write a new header above unidentified
 * existing spreadsheet data.
 */

async function sessionTableHasData(
  sheetId,
  title
) {
  const range = encodeURIComponent(
    quoteSessionTab(title)
  );

  const result = await sessionSheetsRequest(
    sheetId,

    `/values/${range}?valueRenderOption=FORMULA`
  );

  const rows = result.values ?? [];

  return rows.some(
    (row) =>
      row.some(
        (cell) =>
          cell !== "" &&
          cell != null
      )
  );
}

/**
 * Ensure extending a header will not assign
 * names to unidentified existing values.
 */

async function extensionHasData(
  sheetId,
  properties,
  firstColumn,
  lastColumn
) {
  const availableColumns =
    properties.gridProperties?.columnCount ?? 0;

  const endColumn = Math.min(
    availableColumns,
    lastColumn
  );

  if (firstColumn > endColumn) {
    return false;
  }

  const start = spreadsheetColumnName(
    firstColumn
  );

  const end = spreadsheetColumnName(
    endColumn
  );

  const range = encodeURIComponent(
    `${quoteSessionTab(properties.title)}!` +
    `${start}2:${end}`
  );

  const result = await sessionSheetsRequest(
    sheetId,

    `/values/${range}?valueRenderOption=FORMULA`
  );

  return (result.values ?? []).some(
    (row) =>
      row.some(
        (cell) =>
          cell !== "" &&
          cell != null
      )
  );
}

/* ---------- Google Sheets cell helpers ---------- */

export function sessionCell(value) {
  if (value == null || value === "") {
    return {};
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(
        "Cannot write a non-finite number."
      );
    }

    return {
      userEnteredValue: {
        numberValue: value,
      },
    };
  }

  if (typeof value === "boolean") {
    return {
      userEnteredValue: {
        boolValue: value,
      },
    };
  }

  if (typeof value !== "string") {
    throw new Error(
      "Unsupported spreadsheet cell value."
    );
  }

  if (value.length > 50000) {
    throw new Error(
      "Spreadsheet cell exceeds 50,000 characters."
    );
  }

  /*
   * Explicit stringValue prevents formulas,
   * automatic date parsing and numeric conversion.
   */

  return {
    userEnteredValue: {
      stringValue: value,
    },
  };
}

export function sessionRowData(row) {
  if (!Array.isArray(row)) {
    throw new Error(
      "Spreadsheet row must be an array."
    );
  }

  return {
    values: row.map(sessionCell),
  };
}

function headerCells(header) {
  return header.map((title) => ({
    ...sessionCell(title),

    userEnteredFormat: {
      backgroundColor: {
        red: 0.176,
        green: 0.424,
        blue: 0.875,
      },

      textFormat: {
        bold: true,

        foregroundColor: {
          red: 1,
          green: 1,
          blue: 1,
        },
      },

      horizontalAlignment: "CENTER",

      verticalAlignment: "MIDDLE",

      wrapStrategy: "WRAP",
    },
  }));
}

/* ---------- Schema request builders ---------- */

export function createHeaderRequest(
  sheetId,
  header,
  startColumn = 0
) {
  if (
    !Number.isSafeInteger(sheetId) ||
    sheetId < 0
  ) {
    throw new Error(
      "Invalid numeric tab ID."
    );
  }

  if (
    !Number.isSafeInteger(startColumn) ||
    startColumn < 0
  ) {
    throw new Error(
      "Invalid starting column."
    );
  }

  return {
    updateCells: {
      start: {
        sheetId,

        rowIndex: 0,

        columnIndex: startColumn,
      },

      rows: [
        {
          values: headerCells(header),
        },
      ],

      fields:
        "userEnteredValue,userEnteredFormat",
    },
  };
}

function createTableRequest(
  table,
  sheetId
) {
  return {
    addSheet: {
      properties: {
        sheetId,

        title: table.title,

        gridProperties: {
          rowCount: 1000,

          columnCount: Math.max(
            40,
            table.header.length
          ),

          frozenRowCount: 1,
        },
      },
    },
  };
}

function expandColumnsRequest(
  sheetId,
  count
) {
  return {
    appendDimension: {
      sheetId,

      dimension: "COLUMNS",

      length: count,
    },
  };
}

function freezeHeaderRequest(sheetId) {
  return {
    updateSheetProperties: {
      properties: {
        sheetId,

        gridProperties: {
          frozenRowCount: 1,
        },
      },

      fields:
        "gridProperties.frozenRowCount",
    },
  };
}

function headerHeightRequest(sheetId) {
  return {
    updateDimensionProperties: {
      range: {
        sheetId,

        dimension: "ROWS",

        startIndex: 0,

        endIndex: 1,
      },

      properties: {
        pixelSize: 42,
      },

      fields: "pixelSize",
    },
  };
}

/* ---------- Numeric sheet IDs ---------- */

export function allocateSessionTabId(
  usedIds
) {
  let candidate = 1000000000;

  while (usedIds.has(candidate)) {
    candidate++;

    if (candidate > 2147483647) {
      throw new Error(
        "Unable to allocate a spreadsheet tab ID."
      );
    }
  }

  usedIds.add(candidate);

  return candidate;
}

/* ---------- Upgrade planning ---------- */

export async function planSessionUpgrade(
  sheetId = getSessionSheetId()
) {
  validateSessionTableNames();

  const metadata =
    await readSessionMetadata(sheetId);

  const properties = (
    metadata.sheets ?? []
  ).map(
    (sheet) => sheet.properties
  );

  const usedIds = new Set(
    properties.map(
      (sheet) => sheet.sheetId
    )
  );

  const operations = [];

  const requests = [];

  const tabs = {};

  for (const table of SESSION_TABLES) {
    const existing = properties.find(
      (sheet) =>
        sheet.title.toLowerCase() ===
        table.title.toLowerCase()
    );

    if (!existing) {
      const numericId =
        allocateSessionTabId(usedIds);

      requests.push(
        createTableRequest(
          table,
          numericId
        ),

        createHeaderRequest(
          numericId,
          table.header
        ),

        headerHeightRequest(numericId)
      );

      operations.push({
        tab: table.title,

        action: "Create tab",

        columns: table.header.length,
      });

      tabs[table.key] = {
        sheetId: numericId,

        title: table.title,

        header: table.header,
      };

      continue;
    }

    if (
      existing.sheetType &&
      existing.sheetType !== "GRID"
    ) {
      throw new Error(
        `Tab "${existing.title}" is not a standard spreadsheet grid.`
      );
    }

    tabs[table.key] = {
      sheetId: existing.sheetId,

      title: existing.title,

      header: table.header,
    };

    const currentHeader =
      await readSessionHeader(
        sheetId,
        existing.title
      );

    const inspection =
      inspectSessionHeader(
        currentHeader,
        table.header
      );

    if (!inspection.compatible) {
      throw new Error(
        `Incompatible header in "${existing.title}", ` +
        `column ${inspection.column}. ` +
        `Expected "${inspection.expected}", ` +
        `found "${inspection.actual}". ` +
        "No spreadsheet changes were applied."
      );
    }

    if (inspection.status === "empty") {
      const hasData =
        await sessionTableHasData(
          sheetId,
          existing.title
        );

      if (hasData) {
        throw new Error(
          `Tab "${existing.title}" contains data without a recognized header. ` +
          "No spreadsheet changes were applied."
        );
      }
    }

    if (inspection.status === "extend") {
      const firstColumn =
        table.header.length -
        inspection.missing.length +
        1;

      const occupied =
        await extensionHasData(
          sheetId,
          existing,
          firstColumn,
          table.header.length
        );

      if (occupied) {
        throw new Error(
          `Tab "${existing.title}" contains unidentified data in new columns. ` +
          "No spreadsheet changes were applied."
        );
      }
    }

    const columnCount =
      existing.gridProperties?.columnCount ?? 0;

    if (columnCount < table.header.length) {
      requests.push(
        expandColumnsRequest(
          existing.sheetId,

          table.header.length -
            columnCount
        )
      );

      operations.push({
        tab: existing.title,

        action: "Expand grid",

        columns:
          table.header.length -
          columnCount,
      });
    }

    if (inspection.status === "empty") {
      requests.push(
        createHeaderRequest(
          existing.sheetId,
          table.header
        ),

        headerHeightRequest(
          existing.sheetId
        )
      );

      operations.push({
        tab: existing.title,

        action: "Create header",

        columns: table.header.length,
      });
    } else if (
      inspection.status === "extend"
    ) {
      const startColumn =
        table.header.length -
        inspection.missing.length;

      requests.push(
        createHeaderRequest(
          existing.sheetId,

          inspection.missing,

          startColumn
        )
      );

      operations.push({
        tab: existing.title,

        action: "Append missing headers",

        columns: inspection.missing.length,
      });
    } else {
      operations.push({
        tab: existing.title,

        action:
          inspection.status ===
            "additional-columns"
            ? "Compatible; additional columns preserved"
            : "Already current",

        columns: table.header.length,
      });
    }

    if (
      !existing.gridProperties?.frozenRowCount
    ) {
      requests.push(
        freezeHeaderRequest(
          existing.sheetId
        )
      );

      operations.push({
        tab: existing.title,

        action: "Freeze header",

        columns: 0,
      });
    }
  }

  return {
    schemaVersion: SESSION_SCHEMA_VERSION,

    spreadsheetTitle:
      metadata.properties?.title ?? "",

    sheetId,

    tabs,

    operations,

    requests,

    requiresUpgrade: requests.length > 0,
  };
}

/* ---------- Apply upgrade ---------- */

export async function upgradeSessionSchema(
  sheetId = getSessionSheetId()
) {
  const plan = await planSessionUpgrade(
    sheetId
  );

  if (!plan.requiresUpgrade) {
    return {
      ...plan,

      upgraded: false,
    };
  }

  /*
   * All schema changes are submitted in one
   * atomic Google Sheets batchUpdate request.
   */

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

  const verification =
    await planSessionUpgrade(sheetId);

  if (verification.requiresUpgrade) {
    throw new Error(
      "Spreadsheet upgrade was applied but verification was not completed."
    );
  }

  return {
    ...verification,

    upgraded: true,

    operations: plan.operations,
  };
}

/* ---------- Automatic initialization ---------- */

/**
 * Shared initialization promise.
 *
 * Concurrent calls in a single Node.js process
 * wait for the same initialization operation.
 */

const initialization = new Map();

export function ensureSessionSchema(
  sheetId = getSessionSheetId()
) {
  if (initialization.has(sheetId)) {
    return initialization.get(sheetId);
  }

  const promise =
    upgradeSessionSchema(sheetId)
      .catch((error) => {
        initialization.delete(sheetId);

        throw error;
      });

  initialization.set(
    sheetId,
    promise
  );

  return promise;
}

export function resetSessionSchemaCache(
  sheetId
) {
  if (sheetId) {
    initialization.delete(sheetId);
  } else {
    initialization.clear();
  }
}