/**
 * Learning4Kids
 * Phase 2A — Shared session management.
 *
 * Compatible with:
 * - Node.js
 * - Browser ES modules
 *
 * No external dependencies.
 */

import {
  ALL_SKILLS,
  getSkillById,
} from "./skills.js";

import {
  prepareObservation,
  isValidSessionDate,
  MAX_ACTIONS,
  MAX_NOTES_LENGTH,
} from "./observation.js";

import {
  aggregateStatistics,
  SCORING_VERSION,
} from "./scoring.js";

/* ---------- Versions ---------- */

export const SESSION_VERSION = "1.0.0";

export const SESSION_SCHEMA_VERSION = 1;

/* ---------- Configuration ---------- */

export const SESSION_STATUS = Object.freeze({
  ACTIVE: "active",
  FINISHED: "finished",
});

export const SESSION_TYPES = Object.freeze([
  "Training",
  "Match",
  "Free play",
  "Tournament",
  "Individual training",
  "Other",
]);

export const OPPONENT_LEVELS = Object.freeze([
  "A",
  "B",
  "C",
  "Mixed",
  "Unknown",
]);

export const PLAYING_POSITIONS = Object.freeze([
  "Goalkeeper",
  "Centre-back",
  "Full-back",
  "Wing-back",
  "Defender",
  "Defensive midfielder",
  "Central midfielder",
  "Attacking midfielder",
  "Midfielder",
  "Winger",
  "Forward",
  "Striker",
  "Multiple positions",
  "Other",
]);

export const VIDEO_ANALYSIS_OPTIONS = Object.freeze([
  "No video",
  "Full video",
  "Partial video",
  "Highlights",
]);

export const SESSION_LIMITS = Object.freeze({
  title: 150,
  opponent: 150,
  location: 150,
  position: 100,
  trainingFocus: 2000,
  sessionNotes: 10000,
  videoNotes: 3000,
  videoUrl: 2000,
  playerReflection: 3000,
  playerStrengths: 2000,
  playerImprovements: 2000,
  durationMinutes: 1440,
  observations: ALL_SKILLS.length,
  actionsPerObservation: MAX_ACTIONS,
  observationNotes: MAX_NOTES_LENGTH,
});

/* ---------- Spreadsheet structure ---------- */

export const SESSION_HEADER = Object.freeze([
  "Session ID",
  "Schema version",
  "Revision",
  "Status",
  "Session date",
  "Session title",
  "Type",
  "Opponent",
  "Opponent level",
  "Playing position",
  "Duration minutes",
  "Location",
  "Video analysis",
  "Video URL",
  "Video notes",
  "Training focus",
  "Session notes",
  "Player rating",
  "Player enjoyment",
  "Player strengths",
  "Player improvements",
  "Player reflection",
  "Weekly observations",
  "Monthly observations",
  "Total observations",
  "Total actions",
  "Created at",
  "Updated at",
  "Finished at",
  "Last request ID",
  "Last request hash",
  "Deleted at",
]);

export const SESSION_OBSERVATION_HEADER = Object.freeze([
  "Observation ID",
  "Session ID",
  "Schema version",
  "Revision",
  "Source",
  "Skill ID",
  "Section",
  "Skill",
  "Session date",
  "Type",
  "Actions",
  "Points",
  "Max points",
  "Percentage",
  "Score",
  "Average (0–3)",
  "Variation (SD)",
  "0s",
  "1s",
  "2s",
  "3s",
  "Taps",
  "Notes",
  "Notes only",
  "3-point rate",
  "At least 2-point rate",
  "Below 2-point rate",
  "Zero-point rate",
  "Coverage",
  "Consistency",
  "Scoring version",
  "Created at",
  "Updated at",
  "Deleted at",
]);

/* ---------- Validation errors ---------- */

export class SessionValidationError extends Error {
  constructor(message, status = 400) {
    super(message);

    this.name = "SessionValidationError";

    this.status = status;
  }
}

function invalid(message) {
  throw new SessionValidationError(message);
}

function conflict(message) {
  throw new SessionValidationError(
    message,
    409
  );
}

/* ---------- General validation ---------- */

function requireObject(value, label) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    invalid(`Invalid ${label}.`);
  }

  return value;
}

function optionalText(
  value,
  maximumLength,
  label
) {
  if (value == null) {
    return "";
  }

  if (typeof value !== "string") {
    invalid(`${label} must be text.`);
  }

  const text = value.trim();

  if (text.length > maximumLength) {
    invalid(
      `${label} may contain at most ` +
      `${maximumLength} characters.`
    );
  }

  return text;
}

function optionalChoice(
  value,
  allowed,
  label
) {
  if (value == null || value === "") {
    return "";
  }

  if (!allowed.includes(value)) {
    invalid(`Invalid ${label}.`);
  }

  return value;
}

function optionalInteger(
  value,
  minimum,
  maximum,
  label
) {
  if (value == null || value === "") {
    return null;
  }

  if (
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    invalid(
      `${label} must be an integer between ` +
      `${minimum} and ${maximum}.`
    );
  }

  return value;
}

function optionalUrl(value) {
  const text = optionalText(
    value,
    SESSION_LIMITS.videoUrl,
    "Video URL"
  );

  if (!text) {
    return "";
  }

  let url;

  try {
    url = new URL(text);
  } catch {
    invalid("Invalid video URL.");
  }

  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    invalid(
      "Video URL must be an HTTP or HTTPS address without credentials."
    );
  }

  return text;
}

/* ---------- Unique identifiers ---------- */

const UUID_PATTERN =
  "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";

const SESSION_ID_PATTERN = new RegExp(
  `^ses_${UUID_PATTERN}$`
);

const OBSERVATION_ID_PATTERN = new RegExp(
  `^obs_${UUID_PATTERN}$`
);

const REQUEST_ID_PATTERN = new RegExp(
  `^req_${UUID_PATTERN}$`
);

function createUUID() {
  const crypto = globalThis.crypto;

  if (crypto?.randomUUID) {
    return crypto.randomUUID();
  }

  if (!crypto?.getRandomValues) {
    throw new Error(
      "Secure random ID generation is unavailable."
    );
  }

  const bytes = new Uint8Array(16);

  crypto.getRandomValues(bytes);

  bytes[6] =
    (bytes[6] & 0x0f) | 0x40;

  bytes[8] =
    (bytes[8] & 0x3f) | 0x80;

  const hex = [...bytes]
    .map((byte) =>
      byte.toString(16).padStart(2, "0")
    )
    .join("");

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

export function createSessionId() {
  return `ses_${createUUID()}`;
}

export function createObservationId() {
  return `obs_${createUUID()}`;
}

export function createRequestId() {
  return `req_${createUUID()}`;
}

export function isValidSessionId(value) {
  return (
    typeof value === "string" &&
    SESSION_ID_PATTERN.test(value)
  );
}

export function isValidObservationId(value) {
  return (
    typeof value === "string" &&
    OBSERVATION_ID_PATTERN.test(value)
  );
}

export function isValidRequestId(value) {
  return (
    typeof value === "string" &&
    REQUEST_ID_PATTERN.test(value)
  );
}

export function requireSessionId(value) {
  if (!isValidSessionId(value)) {
    invalid("Invalid session ID.");
  }

  return value;
}

export function requireObservationId(value) {
  if (!isValidObservationId(value)) {
    invalid("Invalid observation ID.");
  }

  return value;
}

export function requireRequestId(value) {
  if (!isValidRequestId(value)) {
    invalid("Invalid request ID.");
  }

  return value;
}

/* ---------- Dates and timestamps ---------- */

export function localSessionDate(
  date = new Date()
) {
  const pad = (number) =>
    String(number).padStart(2, "0");

  return (
    `${date.getFullYear()}-` +
    `${pad(date.getMonth() + 1)}-` +
    `${pad(date.getDate())}`
  );
}

export function isValidTimestamp(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
      .test(value)
  ) {
    return false;
  }

  const date = new Date(value);

  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString() === value
  );
}

function requireTimestamp(value) {
  if (!isValidTimestamp(value)) {
    invalid("Invalid timestamp.");
  }

  return value;
}

/* ---------- Revision protection ---------- */

export function requireRevision(value) {
  if (
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    invalid("Invalid session revision.");
  }

  return value;
}

export function checkSessionRevision(
  expectedRevision,
  currentRevision
) {
  requireRevision(expectedRevision);

  requireRevision(currentRevision);

  if (expectedRevision !== currentRevision) {
    conflict(
      "This session has changed since it was opened. " +
      "Reload it before saving."
    );
  }

  return true;
}

/* ---------- Session information ---------- */

export function prepareSessionInformation(
  input = {}
) {
  requireObject(
    input,
    "session information"
  );

  if (!isValidSessionDate(input.date)) {
    invalid(
      "Session date is missing or invalid."
    );
  }

  const type = optionalChoice(
    input.type,
    SESSION_TYPES,
    "session type"
  );

  if (!type) {
    invalid("Select a session type.");
  }

  return {
    date: input.date,

    title: optionalText(
      input.title,
      SESSION_LIMITS.title,
      "Session title"
    ),

    type,

    opponent: optionalText(
      input.opponent,
      SESSION_LIMITS.opponent,
      "Opponent"
    ),

    opponentLevel: optionalChoice(
      input.opponentLevel,
      OPPONENT_LEVELS,
      "opponent level"
    ),

    position: optionalText(
      input.position,
      SESSION_LIMITS.position,
      "Playing position"
    ),

    durationMinutes: optionalInteger(
      input.durationMinutes,
      1,
      SESSION_LIMITS.durationMinutes,
      "Duration"
    ),

    location: optionalText(
      input.location,
      SESSION_LIMITS.location,
      "Location"
    ),

    videoAnalysis: optionalChoice(
      input.videoAnalysis,
      VIDEO_ANALYSIS_OPTIONS,
      "video analysis option"
    ),

    videoUrl: optionalUrl(
      input.videoUrl
    ),

    videoNotes: optionalText(
      input.videoNotes,
      SESSION_LIMITS.videoNotes,
      "Video notes"
    ),

    trainingFocus: optionalText(
      input.trainingFocus,
      SESSION_LIMITS.trainingFocus,
      "Training focus"
    ),

    sessionNotes: optionalText(
      input.sessionNotes,
      SESSION_LIMITS.sessionNotes,
      "Session notes"
    ),

    playerRating: optionalInteger(
      input.playerRating,
      1,
      5,
      "Player rating"
    ),

    playerEnjoyment: optionalInteger(
      input.playerEnjoyment,
      1,
      5,
      "Player enjoyment"
    ),

    playerStrengths: optionalText(
      input.playerStrengths,
      SESSION_LIMITS.playerStrengths,
      "Player strengths"
    ),

    playerImprovements: optionalText(
      input.playerImprovements,
      SESSION_LIMITS.playerImprovements,
      "Player improvements"
    ),

    playerReflection: optionalText(
      input.playerReflection,
      SESSION_LIMITS.playerReflection,
      "Player reflection"
    ),
  };
}

/* ---------- Create session ---------- */

export function createSession(
  information,
  options = {}
) {
  const sessionId =
    options.sessionId ?? createSessionId();

  requireSessionId(sessionId);

  const now =
    options.now ?? new Date().toISOString();

  requireTimestamp(now);

  return {
    version: SESSION_VERSION,

    schemaVersion: SESSION_SCHEMA_VERSION,

    sessionId,

    revision: 0,

    status: SESSION_STATUS.ACTIVE,

    information:
      prepareSessionInformation(information),

    observations: [],

    createdAt: now,

    updatedAt: now,

    finishedAt: null,

    deletedAt: null,

    lastRequestId: null,

    lastRequestHash: null,
  };
}

/* ---------- Session drafts ---------- */

export function sessionDraftKey(sessionId) {
  requireSessionId(sessionId);

  return `learning4kids:session:v1:${sessionId}`;
}

export function createSessionDraft(
  session
) {
  requireObject(session, "session");

  requireSessionId(session.sessionId);

  const observations = {};

  for (const observation of session.observations) {
    observations[observation.skillId] = {
      observationId:
        observation.observationId,

      skillId:
        observation.skillId,

      source:
        observation.source,

      taps: [...observation.taps],

      notes: observation.notes,
    };
  }

  return {
    version: SESSION_VERSION,

    sessionId: session.sessionId,

    baseRevision: session.revision,

    information: {
      ...session.information,
    },

    observations,

    selectedSkillIds: Object.keys(
      observations
    ),

    draftUpdatedAt:
      new Date().toISOString(),
  };
}

export function createObservationDraft(
  skillId
) {
  const skill = getSkillById(skillId);

  if (!skill) {
    invalid("Unknown skill ID.");
  }

  return {
    observationId: createObservationId(),

    skillId: skill.id,

    source: skill.source,

    taps: [],

    notes: "",
  };
}

/* ---------- Session observations ---------- */

function observationType(
  sessionType,
  source
) {
  if (
    source === "weekly" &&
    sessionType === "Free play"
  ) {
    return "Freeplay";
  }

  return sessionType;
}

export function prepareSessionObservation(
  input,
  session,
  options = {}
) {
  requireObject(input, "session observation");

  requireObject(session, "session");

  requireSessionId(session.sessionId);

  requireObservationId(
    input.observationId
  );

  if (
    input.sessionId != null &&
    input.sessionId !== session.sessionId
  ) {
    invalid(
      "Observation belongs to another session."
    );
  }

  const skill = getSkillById(input.skillId);

  if (!skill) {
    invalid("Unknown skill ID.");
  }

  if (
    input.source != null &&
    input.source !== skill.source
  ) {
    invalid(
      "Observation source does not match its skill."
    );
  }

  const now =
    options.now ?? new Date().toISOString();

  requireTimestamp(now);

  const existing =
    options.existing ?? null;

  if (existing) {
    if (
      existing.sessionId !== session.sessionId ||
      existing.skillId !== skill.id ||
      existing.observationId !== input.observationId
    ) {
      conflict(
        "Observation identity cannot be changed."
      );
    }
  }

  const prepared = prepareObservation({
    source: skill.source,

    skillId: skill.id,

    sessionDate:
      session.information.date,

    type: observationType(
      session.information.type,
      skill.source
    ),

    taps: input.taps,

    notes: input.notes,

    savedAt: now
      .slice(0, 16)
      .replace("T", " "),
  });

  return {
    ...prepared,

    observationId: input.observationId,

    sessionId: session.sessionId,

    schemaVersion: SESSION_SCHEMA_VERSION,

    revision: existing
      ? requireRevision(existing.revision) + 1
      : 1,

    createdAt: existing
      ? requireTimestamp(existing.createdAt)
      : now,

    updatedAt: now,

    deletedAt: null,
  };
}

/* ---------- Batch validation ---------- */

export function prepareSessionObservations(
  inputs,
  session,
  options = {}
) {
  if (!Array.isArray(inputs)) {
    invalid(
      "Session observations must be an array."
    );
  }

  if (
    inputs.length > SESSION_LIMITS.observations
  ) {
    invalid(
      `A session may contain at most ` +
      `${SESSION_LIMITS.observations} skills.`
    );
  }

  const now =
    options.now ?? new Date().toISOString();

  requireTimestamp(now);

  const existingObservations =
    options.existingObservations ?? [];

  const existingById = new Map(
    existingObservations.map(
      (observation) => [
        observation.observationId,
        observation,
      ]
    )
  );

  const existingBySkill = new Map(
    existingObservations
      .filter(
        (observation) => !observation.deletedAt
      )
      .map((observation) => [
        observation.skillId,
        observation,
      ])
  );

  const skillIds = new Set();

  const observationIds = new Set();

  const result = [];

  for (const input of inputs) {
    requireObject(
      input,
      "session observation"
    );

    requireObservationId(
      input.observationId
    );

    const skill = getSkillById(
      input.skillId
    );

    if (!skill) {
      invalid("Unknown observation skill.");
    }

    if (skillIds.has(skill.id)) {
      invalid(
        `Duplicate skill in session: ${skill.name}.`
      );
    }

    if (
      observationIds.has(input.observationId)
    ) {
      invalid(
        "Duplicate observation ID in session."
      );
    }

    const existing = existingById.get(
      input.observationId
    );

    const previousSkill = existingBySkill.get(
      skill.id
    );

    if (existing?.deletedAt) {
      conflict(
        "A deleted observation ID cannot be reused."
      );
    }

    if (
      previousSkill &&
      previousSkill.observationId !==
        input.observationId
    ) {
      conflict(
        "An existing skill must retain its observation ID."
      );
    }

    const observation =
      prepareSessionObservation(
        input,
        session,
        {
          now,
          existing,
        }
      );

    skillIds.add(skill.id);

    observationIds.add(
      input.observationId
    );

    result.push(observation);
  }

  return result;
}

/* ---------- Session lifecycle ---------- */

export function assertSessionEditable(session) {
  requireObject(session, "session");

  requireSessionId(session.sessionId);

  if (session.deletedAt) {
    conflict("This session has been deleted.");
  }

  if (session.status !== SESSION_STATUS.ACTIVE) {
    conflict(
      "This session is finished. Reopen it before editing."
    );
  }

  return true;
}

export function updateSession(
  session,
  input,
  options = {}
) {
  assertSessionEditable(session);

  requireObject(input, "session update");

  checkSessionRevision(
    input.expectedRevision,
    session.revision
  );

  const now =
    options.now ?? new Date().toISOString();

  requireTimestamp(now);

  const information =
    prepareSessionInformation(
      input.information
    );

  const updated = {
    ...session,

    information,

    updatedAt: now,

    revision: session.revision + 1,
  };

  const observations =
    prepareSessionObservations(
      input.observations,
      updated,
      {
        now,

        existingObservations:
          session.observations,
      }
    );

  /*
   * Missing observations must not silently
   * delete previously saved observations.
   */
  const receivedIds = new Set(
    observations.map(
      (observation) =>
        observation.observationId
    )
  );

  const requestedDeletions =
    input.deletedObservationIds ?? [];

  if (!Array.isArray(requestedDeletions)) {
    invalid(
      "Deleted observation IDs must be an array."
    );
  }

  const deletedIds = new Set();

  for (const id of requestedDeletions) {
    requireObservationId(id);

    if (deletedIds.has(id)) {
      invalid("Duplicate deletion request.");
    }

    if (receivedIds.has(id)) {
      invalid(
        "An observation cannot be saved and deleted together."
      );
    }

    const existing = session.observations.find(
      (observation) =>
        observation.observationId === id
    );

    if (!existing || existing.deletedAt) {
      invalid(
        "Cannot delete an unknown observation."
      );
    }

    deletedIds.add(id);
  }

  for (const existing of session.observations) {
    if (existing.deletedAt) {
      continue;
    }

    if (
      !receivedIds.has(existing.observationId) &&
      !deletedIds.has(existing.observationId)
    ) {
      conflict(
        "A saved observation is missing. " +
        "Explicit deletion is required."
      );
    }
  }

  const deletedObservations =
    session.observations
      .filter(
        (observation) =>
          observation.deletedAt ||
          deletedIds.has(
            observation.observationId
          )
      )
      .map((observation) => {
        if (observation.deletedAt) {
          return observation;
        }

        return {
          ...observation,

          revision: observation.revision + 1,

          updatedAt: now,

          deletedAt: now,
        };
      });

  return {
    ...updated,

    observations: [
      ...observations,
      ...deletedObservations,
    ],
  };
}

export function finishSession(
  session,
  options = {}
) {
  assertSessionEditable(session);

  const now =
    options.now ?? new Date().toISOString();

  requireTimestamp(now);

  const activeObservations =
    session.observations.filter(
      (observation) => !observation.deletedAt
    );

  const information = session.information;

  const hasSessionNotes = Boolean(
    information.sessionNotes ||
    information.playerReflection ||
    information.playerStrengths ||
    information.playerImprovements ||
    information.playerRating != null ||
    information.playerEnjoyment != null
  );

  if (
    !activeObservations.length &&
    !hasSessionNotes
  ) {
    invalid(
      "Record observations, session notes or a player evaluation before finishing."
    );
  }

  return {
    ...session,

    revision: session.revision + 1,

    status: SESSION_STATUS.FINISHED,

    updatedAt: now,

    finishedAt: now,
  };
}

export function reopenSession(
  session,
  options = {}
) {
  requireObject(session, "session");

  requireSessionId(session.sessionId);

  if (session.deletedAt) {
    conflict(
      "A deleted session cannot be reopened."
    );
  }

  if (
    session.status !== SESSION_STATUS.FINISHED
  ) {
    conflict(
      "Only a finished session can be reopened."
    );
  }

  const now =
    options.now ?? new Date().toISOString();

  requireTimestamp(now);

  return {
    ...session,

    revision: session.revision + 1,

    status: SESSION_STATUS.ACTIVE,

    updatedAt: now,

    finishedAt: null,
  };
}

/* ---------- Session summaries ---------- */

export function activeObservations(session) {
  return session.observations.filter(
    (observation) => !observation.deletedAt
  );
}

export function sessionSummary(session) {
  requireObject(session, "session");

  const observations =
    activeObservations(session);

  const weekly = observations.filter(
    (observation) =>
      observation.source === "weekly"
  );

  const monthly = observations.filter(
    (observation) =>
      observation.source === "monthly"
  );

  const weeklyStatistics =
    aggregateStatistics(weekly);

  const monthlyStatistics =
    aggregateStatistics(monthly);

  return {
    sessionId: session.sessionId,

    date: session.information.date,

    type: session.information.type,

    title: session.information.title,

    status: session.status,

    revision: session.revision,

    weeklyObservations: weekly.length,

    monthlyObservations: monthly.length,

    totalObservations: observations.length,

    totalActions:
      weeklyStatistics.actions +
      monthlyStatistics.actions,

    observationsWithNotes:
      observations.filter(
        (observation) =>
          Boolean(observation.notes)
      ).length,

    notesOnlyObservations:
      observations.filter(
        (observation) =>
          observation.notesOnly
      ).length,

    weeklyStatistics,

    monthlyStatistics,

    createdAt: session.createdAt,

    updatedAt: session.updatedAt,

    finishedAt: session.finishedAt,
  };
}

/* ---------- Duplicate request protection ---------- */

export function checkDuplicateRequest(
  session,
  requestId,
  requestHash
) {
  requireRequestId(requestId);

  if (
    typeof requestHash !== "string" ||
    !/^[a-f0-9]{64}$/.test(requestHash)
  ) {
    invalid("Invalid request hash.");
  }

  if (
    session.lastRequestId !== requestId
  ) {
    return false;
  }

  if (
    session.lastRequestHash !== requestHash
  ) {
    conflict(
      "This request ID was already used for different data."
    );
  }

  return true;
}

export function recordSessionRequest(
  session,
  requestId,
  requestHash
) {
  requireRequestId(requestId);

  if (
    typeof requestHash !== "string" ||
    !/^[a-f0-9]{64}$/.test(requestHash)
  ) {
    invalid("Invalid request hash.");
  }

  return {
    ...session,

    lastRequestId: requestId,

    lastRequestHash: requestHash,
  };
}

/* ---------- Spreadsheet serialization ---------- */

/**
 * IMPORTANT:
 *
 * These rows must be written using the Google
 * Sheets API RAW input mode or explicit stringValue.
 *
 * Do not use USER_ENTERED.
 *
 * RAW preserves:
 * - Unique IDs
 * - ISO timestamps
 * - User notes
 * - Leading zeroes
 * - Text starting with "="
 *
 * Existing Phase 1 observation serialization
 * remains unchanged.
 */

function cell(value) {
  return value ?? "";
}

export function createSessionRow(session) {
  requireSessionId(session.sessionId);

  const information =
    session.information;

  const summary =
    sessionSummary(session);

  const row = [
    session.sessionId,

    SESSION_SCHEMA_VERSION,

    session.revision,

    session.status,

    information.date,

    information.title,

    information.type,

    information.opponent,

    information.opponentLevel,

    information.position,

    cell(information.durationMinutes),

    information.location,

    information.videoAnalysis,

    information.videoUrl,

    information.videoNotes,

    information.trainingFocus,

    information.sessionNotes,

    cell(information.playerRating),

    cell(information.playerEnjoyment),

    information.playerStrengths,

    information.playerImprovements,

    information.playerReflection,

    summary.weeklyObservations,

    summary.monthlyObservations,

    summary.totalObservations,

    summary.totalActions,

    session.createdAt,

    session.updatedAt,

    cell(session.finishedAt),

    cell(session.lastRequestId),

    cell(session.lastRequestHash),

    cell(session.deletedAt),
  ];

  if (row.length !== SESSION_HEADER.length) {
    throw new Error(
      "Session spreadsheet row length mismatch."
    );
  }

  return row;
}

export function createSessionObservationRow(
  observation
) {
  requireSessionId(
    observation.sessionId
  );

  requireObservationId(
    observation.observationId
  );

  const st = observation.statistics;

  const row = [
    observation.observationId,

    observation.sessionId,

    SESSION_SCHEMA_VERSION,

    observation.revision,

    observation.source,

    observation.skillId,

    observation.skill.section,

    observation.skill.name,

    observation.sessionDate,

    observation.type,

    st.actions,

    st.points,

    st.maxPoints,

    cell(st.percentage),

    cell(observation.score),

    cell(st.average),

    cell(st.standardDeviation),

    ...st.counts,

    observation.taps.join(" "),

    observation.notes,

    observation.notesOnly,

    cell(st.highQualityRate),

    cell(st.atLeastTwoRate),

    cell(st.belowTwoRate),

    cell(st.zeroPointRate),

    st.coverage.id,

    st.consistency.id,

    SCORING_VERSION,

    observation.createdAt,

    observation.updatedAt,

    cell(observation.deletedAt),
  ];

  if (
    row.length !==
      SESSION_OBSERVATION_HEADER.length
  ) {
    throw new Error(
      "Session observation spreadsheet row length mismatch."
    );
  }

  return row;
}

/* ---------- Historical session support ---------- */

/**
 * Historical observations have no reliable
 * session ID.
 *
 * Group them by source and date without
 * pretending that separate sessions on the
 * same historical date can be reconstructed.
 */

export function historicalSessionId(
  source,
  date
) {
  if (!["weekly", "monthly"].includes(source)) {
    invalid("Invalid historical source.");
  }

  if (!isValidSessionDate(date)) {
    invalid("Invalid historical date.");
  }

  return `legacy:${source}:${date}`;
}

export function groupHistoricalSessions(
  entries,
  source
) {
  if (!Array.isArray(entries)) {
    invalid(
      "Historical entries must be an array."
    );
  }

  if (!["weekly", "monthly"].includes(source)) {
    invalid("Invalid historical source.");
  }

  const groups = new Map();

  for (const entry of entries) {
    if (
      !entry ||
      !isValidSessionDate(entry.date)
    ) {
      continue;
    }

    const id = historicalSessionId(
      source,
      entry.date
    );

    if (!groups.has(id)) {
      groups.set(id, {
        sessionId: id,

        source,

        date: entry.date,

        status: "historical",

        historical: true,

        readOnly: true,

        entries: [],

        withNotes: 0,

        totalObservations: 0,
      });
    }

    const group = groups.get(id);

    group.entries.push({
      ...entry,
    });

    group.totalObservations++;

    if (
      typeof entry.notes === "string" &&
      entry.notes.trim()
    ) {
      group.withNotes++;
    }
  }

  return [...groups.values()].sort(
    (a, b) => b.date.localeCompare(a.date)
  );
}