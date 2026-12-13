/**
 * Learning4Kids
 * Phase 2B — Google Sheets session persistence.
 */

import {
  ensureSessionSchema,
  getSessionSheetId,
  quoteSessionTab,
  sessionSheetsRequest,
  sessionRowData,
  spreadsheetColumnName,
  inspectSessionHeader,
} from "./session-schema.js";

import {
  SESSION_SCHEMA_VERSION,
  SESSION_VERSION,
  SESSION_HEADER,
  SESSION_OBSERVATION_HEADER,
  createSession,
  createSessionRow,
  createSessionObservationRow,
  prepareSessionObservation,
  requireSessionId,
  requireObservationId,
  requireRevision,
  isValidTimestamp,
} from "../shared/session.js";

function storageError(message) {
  const error = new Error(message);

  error.status = 500;

  return error;
}

function conflict(message) {
  const error = new Error(message);

  error.status = 409;

  return error;
}

function text(value) {
  return String(value ?? "");
}

function nullable(value) {
  return value === "" || value == null
    ? null
    : value;
}

function timestamp(value, optional = false) {
  if (
    optional &&
    (value == null || value === "")
  ) {
    return null;
  }

  if (!isValidTimestamp(value)) {
    throw storageError(
      "Invalid timestamp in a session spreadsheet row."
    );
  }

  return value;
}

function validateSchemaVersion(value) {
  if (value !== SESSION_SCHEMA_VERSION) {
    throw storageError(
      `Unsupported session schema version: ${value}.`
    );
  }
}

function validateHeader(actual, expected, title) {
  const inspection = inspectSessionHeader(
    actual,
    expected
  );

  if (
    !inspection.compatible ||
    inspection.missing.length
  ) {
    throw storageError(
      `Unexpected header in "${title}". ` +
      "Run npm run sessions:preview."
    );
  }
}

function isEmptyRow(row) {
  return !row.some(
    (value) =>
      value !== "" &&
      value != null
  );
}

/* ---------- Session reconstruction ---------- */

export function sessionFromRow(row) {
  requireSessionId(row[0]);

  validateSchemaVersion(row[1]);

  const information = {
    date: text(row[4]),
    title: text(row[5]),
    type: text(row[6]),
    opponent: text(row[7]),
    opponentLevel: text(row[8]),
    position: text(row[9]),
    durationMinutes: nullable(row[10]),
    location: text(row[11]),
    videoAnalysis: text(row[12]),
    videoUrl: text(row[13]),
    videoNotes: text(row[14]),
    trainingFocus: text(row[15]),
    sessionNotes: text(row[16]),
    playerRating: nullable(row[17]),
    playerEnjoyment: nullable(row[18]),
    playerStrengths: text(row[19]),
    playerImprovements: text(row[20]),
    playerReflection: text(row[21]),
  };

  const createdAt = timestamp(row[26]);

  const session = createSession(
    information,
    {
      sessionId: row[0],
      now: createdAt,
    }
  );

  if (!["active", "finished"].includes(row[3])) {
    throw storageError(
      `Invalid session status for ${row[0]}.`
    );
  }

  return {
    ...session,

    version: SESSION_VERSION,

    revision: requireRevision(row[2]),

    status: row[3],

    createdAt,

    updatedAt: timestamp(row[27]),

    finishedAt: timestamp(row[28], true),

    lastRequestId: nullable(row[29]),

    lastRequestHash: nullable(row[30]),

    deletedAt: timestamp(row[31], true),
  };
}

/* ---------- Observation reconstruction ---------- */

export function observationFromRow(
  row,
  session
) {
  requireObservationId(row[0]);

  requireSessionId(row[1]);

  validateSchemaVersion(row[2]);

  if (row[1] !== session.sessionId) {
    throw storageError(
      "Observation belongs to a different session."
    );
  }

  const tapsText = text(row[21]).trim();

  if (
    tapsText &&
    !/^[0-3](?: [0-3])*$/.test(tapsText)
  ) {
    throw storageError(
      `Invalid action sequence for ${row[0]}.`
    );
  }

  const taps = tapsText
    ? tapsText.split(" ").map(Number)
    : [];

  const updatedAt = timestamp(row[32]);

  const observation =
    prepareSessionObservation(
      {
        observationId: row[0],

        sessionId: row[1],

        source: row[4],

        skillId: row[5],

        taps,

        notes: text(row[22]),
      },

      session,

      {
        now: updatedAt,
      }
    );

  if (
    row[10] !== observation.statistics.actions ||
    row[11] !== observation.statistics.points
  ) {
    throw storageError(
      `Observation totals do not match its actions: ${row[0]}.`
    );
  }

  return {
    ...observation,

    revision: requireRevision(row[3]),

    sessionDate: text(row[8]),

    type: text(row[9]),

    createdAt: timestamp(row[31]),

    updatedAt,

    deletedAt: timestamp(row[33], true),
  };
}

/* ---------- Row indexes ---------- */

function indexRows(rows, label) {
  const index = new Map();

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] ?? [];

    if (isEmptyRow(row)) {
      continue;
    }

    const id = row[0];

    if (!id) {
      throw storageError(
        `Missing ${label} ID in spreadsheet row ${i + 1}.`
      );
    }

    if (index.has(id)) {
      throw storageError(
        `Duplicate ${label} ID detected: ${id}.`
      );
    }

    index.set(id, {
      row,

      rowIndex: i,
    });
  }

  return index;
}

/* ---------- Read both tabs ---------- */

export async function readSessionSnapshot() {
  const sheetId = getSessionSheetId();

  const schema = await ensureSessionSchema(
    sheetId
  );

  const sessionTab = schema.tabs.sessions;

  const observationTab =
    schema.tabs.observations;

  const sessionRange =
    `${quoteSessionTab(sessionTab.title)}!` +
    `A1:${spreadsheetColumnName(
      SESSION_HEADER.length
    )}`;

  const observationRange =
    `${quoteSessionTab(observationTab.title)}!` +
    `A1:${spreadsheetColumnName(
      SESSION_OBSERVATION_HEADER.length
    )}`;

  const query = new URLSearchParams();

  query.append("ranges", sessionRange);

  query.append("ranges", observationRange);

  query.set(
    "valueRenderOption",
    "UNFORMATTED_VALUE"
  );

  const result = await sessionSheetsRequest(
    sheetId,

    `/values:batchGet?${query.toString()}`
  );

  const sessionRows =
    result.valueRanges?.[0]?.values ?? [];

  const observationRows =
    result.valueRanges?.[1]?.values ?? [];

  validateHeader(
    sessionRows[0] ?? [],
    SESSION_HEADER,
    sessionTab.title
  );

  validateHeader(
    observationRows[0] ?? [],
    SESSION_OBSERVATION_HEADER,
    observationTab.title
  );

  const sessionIndex = indexRows(
    sessionRows,
    "session"
  );

  const observationIndex = indexRows(
    observationRows,
    "observation"
  );

  const sessions = new Map();

  for (const [id, item] of sessionIndex) {
    const session = sessionFromRow(
      item.row
    );

    sessions.set(id, session);
  }

  for (const [, item] of observationIndex) {
    const parentId = item.row[1];

    const session = sessions.get(parentId);

    if (!session) {
      throw storageError(
        `Observation references missing session ${parentId}.`
      );
    }

    const observation = observationFromRow(
      item.row,
      session
    );

    session.observations.push(observation);
  }

  for (const session of sessions.values()) {
    const skills = new Set();

    for (const observation of session.observations) {
      if (observation.deletedAt) {
        continue;
      }

      if (skills.has(observation.skillId)) {
        throw storageError(
          `Duplicate active skill in session ${session.sessionId}.`
        );
      }

      skills.add(observation.skillId);
    }
  }

  return {
    sheetId,

    schema,

    sessions,

    sessionIndex,

    observationIndex,
  };
}

/* ---------- Google Sheets requests ---------- */

function updateRowRequest(
  sheetId,
  rowIndex,
  row
) {
  return {
    updateCells: {
      start: {
        sheetId,

        rowIndex,

        columnIndex: 0,
      },

      rows: [
        sessionRowData(row),
      ],

      fields: "userEnteredValue",
    },
  };
}

function appendRowsRequest(
  sheetId,
  rows
) {
  return {
    appendCells: {
      sheetId,

      rows: rows.map(sessionRowData),

      fields: "userEnteredValue",
    },
  };
}

/* ---------- Atomic save request builder ---------- */

export function buildSessionWriteRequests(
  snapshot,
  session
) {
  const requests = [];

  const sessionSheetId =
    snapshot.schema.tabs.sessions.sheetId;

  const observationSheetId =
    snapshot.schema.tabs.observations.sheetId;

  const existingSession =
    snapshot.sessionIndex.get(
      session.sessionId
    );

  const sessionRow = createSessionRow(
    session
  );

  if (existingSession) {
    requests.push(
      updateRowRequest(
        sessionSheetId,
        existingSession.rowIndex,
        sessionRow
      )
    );
  } else {
    requests.push(
      appendRowsRequest(
        sessionSheetId,
        [sessionRow]
      )
    );
  }

  const newRows = [];

  const receivedIds = new Set();

  for (const observation of session.observations) {
    if (
      observation.sessionId !==
      session.sessionId
    ) {
      throw conflict(
        "Cross-session observation rejected."
      );
    }

    const id = observation.observationId;

    if (receivedIds.has(id)) {
      throw conflict(
        "Duplicate observation ID."
      );
    }

    receivedIds.add(id);

    const existing =
      snapshot.observationIndex.get(id);

    if (
      existing &&
      existing.row[1] !== session.sessionId
    ) {
      throw conflict(
        "An observation ID is already used by another session."
      );
    }

    if (
      existing &&
      existing.row[5] !== observation.skillId
    ) {
      throw conflict(
        "An observation cannot change its skill."
      );
    }

    if (
      existing &&
      existing.row[33] &&
      !observation.deletedAt
    ) {
      throw conflict(
        "A deleted observation cannot be restored using its old ID."
      );
    }

    if (
      existing &&
      existing.row[3] === observation.revision
    ) {
      continue;
    }

    const row =
      createSessionObservationRow(
        observation
      );

    if (existing) {
      requests.push(
        updateRowRequest(
          observationSheetId,
          existing.rowIndex,
          row
        )
      );
    } else {
      newRows.push(row);
    }
  }

  if (newRows.length) {
    requests.push(
      appendRowsRequest(
        observationSheetId,
        newRows
      )
    );
  }

  return requests;
}

/* ---------- Write both tabs atomically ---------- */

export async function writeSessionSnapshot(
  snapshot,
  session
) {
  const requests =
    buildSessionWriteRequests(
      snapshot,
      session
    );

  await sessionSheetsRequest(
    snapshot.sheetId,

    ":batchUpdate",

    {
      method: "POST",

      data: {
        requests,

        includeSpreadsheetInResponse: false,
      },
    }
  );

  return session;
}

/* ---------- Public storage adapter ---------- */

export const sessionStore = Object.freeze({
  read: readSessionSnapshot,

  write: writeSessionSnapshot,
});