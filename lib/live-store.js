/**
 * Learning4Kids
 * Phase 3B — Live observation persistence.
 */

import {
  sessionSheetsRequest,
  sessionRowData,
  spreadsheetColumnName,
  quoteSessionTab,
} from "./session-schema.js";

import {
  readSessionSnapshot,
  buildSessionWriteRequests,
} from "./session-store.js";

import {
  LIVE_SCHEMA_VERSION,
  LIVE_EVENT_HEADER,
  ensureLiveSchema,
  validateLiveHeader,
} from "./live-schema.js";

import {
  LIVE_EVENT_TYPES,
  LIVE_PERIODS,
  LIVE_LIMITS,
  formatLiveTime,
  isValidLiveEventId,
  validateLiveSession,
} from "../shared/live.js";

import {
  requireSessionId,
  requireRequestId,
  requireObservationId,
  requireRevision,
  isValidTimestamp,
} from "../shared/session.js";

import {
  getSkillById,
} from "../shared/skills.js";

import {
  isValidActionPoint,
} from "../shared/scoring.js";

/* ---------- Errors ---------- */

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

/* ---------- Spreadsheet helpers ---------- */

function isEmptyRow(row) {
  return !row.some(
    (value) =>
      value !== "" &&
      value != null
  );
}

function optionalText(value) {
  return value == null
    ? ""
    : String(value);
}

/* ---------- Event serialization ---------- */

export function createLiveEventRow(
  event,
  session,
  requestId,
  sequence,
  savedAt
) {
  requireSessionId(session.sessionId);

  requireRequestId(requestId);

  requireRevision(session.revision);

  if (!isValidTimestamp(savedAt)) {
    throw storageError(
      "Invalid live event save timestamp."
    );
  }

  if (
    !Number.isSafeInteger(sequence) ||
    sequence < 1
  ) {
    throw storageError(
      "Invalid live event sequence."
    );
  }

  if (!isValidLiveEventId(event.eventId)) {
    throw storageError(
      "Invalid live event ID."
    );
  }

  if (event.sessionId !== session.sessionId) {
    throw conflict(
      "Cross-session live event rejected."
    );
  }

  if (!LIVE_EVENT_TYPES.includes(event.type)) {
    throw storageError(
      "Unknown live event type."
    );
  }

  if (!LIVE_PERIODS.includes(event.period)) {
    throw storageError(
      "Invalid live event period."
    );
  }

  if (!isValidTimestamp(event.recordedAt)) {
    throw storageError(
      "Invalid live event timestamp."
    );
  }

  const skill =
    event.type === "period" ||
    event.skillId == null
      ? null
      : getSkillById(event.skillId);

  if (
    event.type !== "period" &&
    event.skillId != null &&
    (!skill || skill.id !== event.skillId)
  ) {
    throw storageError(
      "Unknown live event skill."
    );
  }

  let observationId = "";

  let points = "";

  let text = "";

  let previousPeriod = "";

  if (event.type === "action") {
    if (!skill) {
      throw storageError(
        "Action event is missing its skill."
      );
    }

    requireObservationId(
      event.observationId
    );

    if (!isValidActionPoint(event.points)) {
      throw storageError(
        "Invalid live action points."
      );
    }

    const observation =
      session.observations.find(
        (item) =>
          !item.deletedAt &&
          item.observationId ===
            event.observationId &&
          item.skillId === event.skillId
      );

    if (!observation) {
      throw conflict(
        "Live event references an unknown observation."
      );
    }

    observationId = event.observationId;

    points = event.points;
  }

  if (
    event.type === "note" ||
    event.type === "moment"
  ) {
    if (typeof event.text !== "string") {
      throw storageError(
        "Invalid live annotation text."
      );
    }

    const maximum = event.type === "note"
      ? LIVE_LIMITS.quickNote
      : LIVE_LIMITS.momentText;

    if (event.text.length > maximum) {
      throw storageError(
        "Live annotation exceeds its size limit."
      );
    }

    text = event.text;

    if (skill) {
      const observation =
        session.observations.find(
          (item) =>
            !item.deletedAt &&
            item.skillId === skill.id
        );

      observationId =
        observation?.observationId ?? "";
    }
  }

  if (event.type === "period") {
    if (
      !LIVE_PERIODS.includes(
        event.previousPeriod
      ) ||
      event.previousPeriod === event.period
    ) {
      throw storageError(
        "Invalid live period transition."
      );
    }

    previousPeriod = event.previousPeriod;
  }

  const row = [
    event.eventId,

    session.sessionId,

    LIVE_SCHEMA_VERSION,

    session.revision,

    requestId,

    sequence,

    event.type,

    session.information.date,

    session.information.type,

    event.period,

    previousPeriod,

    event.elapsedMs,

    formatLiveTime(event.elapsedMs),

    event.recordedAt,

    observationId,

    skill?.source ?? "",

    skill?.id ?? "",

    skill?.section ?? "",

    skill?.name ?? "",

    points,

    text,

    savedAt,
  ];

  if (row.length !== LIVE_EVENT_HEADER.length) {
    throw storageError(
      "Live event spreadsheet row length mismatch."
    );
  }

  return row;
}

/* ---------- Event reconstruction ---------- */

export function liveEventFromRow(row) {
  if (!Array.isArray(row)) {
    throw storageError(
      "Invalid live event spreadsheet row."
    );
  }

  if (!isValidLiveEventId(row[0])) {
    throw storageError(
      "Invalid stored live event ID."
    );
  }

  requireSessionId(row[1]);

  if (row[2] !== LIVE_SCHEMA_VERSION) {
    throw storageError(
      "Unsupported live event schema version."
    );
  }

  requireRevision(row[3]);

  requireRequestId(row[4]);

  if (
    !Number.isSafeInteger(row[5]) ||
    row[5] < 1
  ) {
    throw storageError(
      "Invalid stored live event sequence."
    );
  }

  if (!LIVE_EVENT_TYPES.includes(row[6])) {
    throw storageError(
      "Invalid stored live event type."
    );
  }

  if (!LIVE_PERIODS.includes(row[9])) {
    throw storageError(
      "Invalid stored live event period."
    );
  }

  if (
    !Number.isSafeInteger(row[11]) ||
    row[11] < 0 ||
    row[11] > LIVE_LIMITS.durationMs
  ) {
    throw storageError(
      "Invalid stored elapsed time."
    );
  }

  if (
    !isValidTimestamp(row[13]) ||
    !isValidTimestamp(row[21])
  ) {
    throw storageError(
      "Invalid stored live event timestamp."
    );
  }

  const event = {
    eventId: row[0],

    sessionId: row[1],

    schemaVersion: row[2],

    revision: row[3],

    requestId: row[4],

    sequence: row[5],

    type: row[6],

    sessionDate: optionalText(row[7]),

    sessionType: optionalText(row[8]),

    period: row[9],

    elapsedMs: row[11],

    recordedAt: row[13],

    savedAt: row[21],
  };

  if (event.type === "period") {
    if (
      !LIVE_PERIODS.includes(row[10]) ||
      row[10] === row[9]
    ) {
      throw storageError(
        "Invalid stored live period transition."
      );
    }

    event.previousPeriod = row[10];

    return event;
  }

  event.skillId = row[16] || null;

  event.source = row[15] || null;

  event.section = row[17] || null;

  event.skillName = row[18] || null;

  if (event.skillId) {
    const skill = getSkillById(
      event.skillId
    );

    if (
      !skill ||
      skill.id !== event.skillId ||
      skill.source !== event.source
    ) {
      throw storageError(
        "Invalid stored live event skill."
      );
    }
  }

  if (row[14]) {
    requireObservationId(row[14]);

    event.observationId = row[14];
  }

  if (event.type === "action") {
    if (
      !event.skillId ||
      !event.observationId ||
      !isValidActionPoint(row[19])
    ) {
      throw storageError(
        "Invalid stored live action."
      );
    }

    event.points = row[19];
  } else {
    event.text = optionalText(row[20]);

    const maximum = event.type === "note"
      ? LIVE_LIMITS.quickNote
      : LIVE_LIMITS.momentText;

    if (
      event.text.length > maximum ||
      (
        event.type === "note" &&
        !event.text.trim()
      )
    ) {
      throw storageError(
        "Invalid stored live annotation."
      );
    }
  }

  return event;
}

/* ---------- Read live event rows ---------- */

export async function readLiveEventRows(
  sheetId,
  tab
) {
  const lastColumn =
    spreadsheetColumnName(
      LIVE_EVENT_HEADER.length
    );

  const range = encodeURIComponent(
    `${quoteSessionTab(tab.title)}!A1:${lastColumn}`
  );

  const result = await sessionSheetsRequest(
    sheetId,

    `/values/${range}?valueRenderOption=UNFORMATTED_VALUE`
  );

  const rows = result.values ?? [];

  validateLiveHeader(
    rows[0] ?? []
  );

  return rows.slice(1);
}

/* ---------- Build event indexes ---------- */

export function indexLiveEvents(rows) {
  const eventIndex = new Map();

  const eventsBySession = new Map();

  const requests = new Map();

  for (let index = 0; index < rows.length; index++) {
    const row = rows[index] ?? [];

    if (isEmptyRow(row)) {
      continue;
    }

    const event = liveEventFromRow(row);

    if (eventIndex.has(event.eventId)) {
      throw storageError(
        `Duplicate stored live event: ${event.eventId}.`
      );
    }

    const previousRequest =
      requests.get(event.requestId);

    if (
      previousRequest &&
      (
        previousRequest.sessionId !==
          event.sessionId ||
        previousRequest.revision !==
          event.revision
      )
    ) {
      throw storageError(
        "A live request ID is shared by different sessions or revisions."
      );
    }

    requests.set(
      event.requestId,

      {
        sessionId: event.sessionId,

        revision: event.revision,
      }
    );

    eventIndex.set(
      event.eventId,

      {
        row,

        rowIndex: index + 1,

        event,
      }
    );

    if (!eventsBySession.has(event.sessionId)) {
      eventsBySession.set(
        event.sessionId,

        []
      );
    }

    eventsBySession
      .get(event.sessionId)
      .push(event);
  }

  for (const events of eventsBySession.values()) {
    events.sort(
      (a, b) =>
        a.revision - b.revision ||
        a.sequence - b.sequence
    );

    const sequences = new Set();

    for (const event of events) {
      const key =
        `${event.revision}:${event.sequence}`;

      if (sequences.has(key)) {
        throw storageError(
          "Duplicate live event sequence detected."
        );
      }

      sequences.add(key);
    }
  }

  return {
    eventIndex,

    eventsBySession,

    liveRequestIndex: requests,
  };
}

/* ---------- Complete live snapshot ---------- */

export async function readLiveSnapshot() {
  const snapshot =
    await readSessionSnapshot();

  const liveTab =
    await ensureLiveSchema(
      snapshot.sheetId
    );

  const rows = await readLiveEventRows(
    snapshot.sheetId,

    liveTab
  );

  const indexes = indexLiveEvents(rows);

  return {
    ...snapshot,

    liveTab,

    ...indexes,
  };
}

/* ---------- Live timeline ---------- */

export async function readSavedLiveEvents(
  sessionId
) {
  requireSessionId(sessionId);

  const snapshot = await readLiveSnapshot();

  const session =
    snapshot.sessions.get(sessionId);

  if (!session || session.deletedAt) {
    const error = new Error(
      "Session not found."
    );

    error.status = 404;

    throw error;
  }

  return (
    snapshot.eventsBySession.get(sessionId) ??
    []
  );
}

/* ---------- Event append request ---------- */

export function buildLiveEventAppendRequest(
  tabId,
  rows
) {
  if (
    !Number.isSafeInteger(tabId) ||
    tabId < 0
  ) {
    throw storageError(
      "Invalid live events tab ID."
    );
  }

  if (
    !Array.isArray(rows) ||
    !rows.length
  ) {
    throw storageError(
      "Live event rows are required."
    );
  }

  for (const row of rows) {
    if (
      !Array.isArray(row) ||
      row.length !== LIVE_EVENT_HEADER.length
    ) {
      throw storageError(
        "Invalid live event row length."
      );
    }
  }

  return {
    appendCells: {
      sheetId: tabId,

      rows: rows.map(sessionRowData),

      fields: "userEnteredValue",
    },
  };
}

/* ---------- Atomic request builder ---------- */

export function buildLiveWriteRequests(
  snapshot,
  session,
  live,
  requestId,
  savedAt = new Date().toISOString()
) {
  requireSessionId(session.sessionId);

  requireRequestId(requestId);

  validateLiveSession(live);

  if (
    session.sessionId !== live.sessionId
  ) {
    throw conflict(
      "Live session identity mismatch."
    );
  }

  if (session.status !== "finished") {
    throw conflict(
      "The session must be finished before saving live events."
    );
  }

  if (live.timer.running) {
    throw conflict(
      "Pause the live timer before saving."
    );
  }

  if (
    session.lastRequestId !== requestId
  ) {
    throw conflict(
      "Live request identity mismatch."
    );
  }

  if (
    !snapshot.liveTab ||
    snapshot.liveTab.sheetId !== snapshot.sheetId
  ) {
    throw storageError(
      "Live events and session observations must use the same spreadsheet."
    );
  }

  if (
    snapshot.liveRequestIndex.has(requestId)
  ) {
    throw conflict(
      "This live request has already been stored."
    );
  }

  /*
   * Reuse Phase 2 request builders.
   *
   * No Google Sheets writes have occurred yet.
   */

  const requests =
    buildSessionWriteRequests(
      snapshot,

      session
    );

  const rows = [];

  const incomingIds = new Set();

  for (
    let index = 0;
    index < live.events.length;
    index++
  ) {
    const event = live.events[index];

    if (
      incomingIds.has(event.eventId) ||
      snapshot.eventIndex.has(event.eventId)
    ) {
      throw conflict(
        `Live event ID already exists: ${event.eventId}.`
      );
    }

    incomingIds.add(event.eventId);

    rows.push(
      createLiveEventRow(
        event,

        session,

        requestId,

        index + 1,

        savedAt
      )
    );
  }

  if (rows.length) {
    requests.push(
      buildLiveEventAppendRequest(
        snapshot.liveTab.tabId,

        rows
      )
    );
  }

  return requests;
}

/* ---------- Atomic Google Sheets save ---------- */

export async function writeLiveSnapshot(
  snapshot,
  session,
  live,
  requestId,
  request = sessionSheetsRequest
) {
  const requests =
    buildLiveWriteRequests(
      snapshot,

      session,

      live,

      requestId
    );

  /*
   * One Google Sheets batchUpdate:
   *
   * 1. Update Sessions.
   * 2. Update existing observations.
   * 3. Append new observations.
   * 4. Append live events.
   *
   * Google validates all requests before
   * applying the batch atomically.
   */

  await request(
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

export const liveStore = Object.freeze({
  read: readLiveSnapshot,

  write: writeLiveSnapshot,

  events: readSavedLiveEvents,
});