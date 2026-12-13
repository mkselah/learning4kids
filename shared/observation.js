/**
 * Learning4Kids
 * Shared observation validation and spreadsheet serialization.
 *
 * Compatible with Node.js and browser ES modules.
 *
 * Phase 1C + 1D.
 */

import {
  calculateStatistics,
  scoreForSource,
  roundNumber,
  formatPercentage,
} from "./scoring.js";

import {
  isValidSkillSource,
  resolveSkill,
  findSkill,
} from "./skills.js";

export const OBSERVATION_VERSION = "1.0.0";

export const MAX_ACTIONS = 2000;

export const MAX_NOTES_LENGTH = 5000;

export const MAX_TYPE_LENGTH = 40;

/**
 * Existing Google Sheets layout.
 *
 * Do not change the order or names of these columns.
 */
export const LOG_HEADER = Object.freeze([
  "Saved at",
  "Session date",
  "Type",
  "Section",
  "Skill",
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
]);

export const OBSERVATION_TYPES = Object.freeze({
  weekly: Object.freeze([
    "Training",
    "Match",
    "Freeplay",
  ]),

  monthly: Object.freeze([
    "Match",
    "Training",
    "Free play",
  ]),
});

/**
 * Validation errors are safe to return to the browser.
 */
export class ObservationValidationError extends Error {
  constructor(message) {
    super(message);

    this.name = "ObservationValidationError";
    this.status = 400;
  }
}

function invalid(message) {
  throw new ObservationValidationError(message);
}

/**
 * Check YYYY-MM-DD and reject impossible dates.
 */
export function isValidSessionDate(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const date = new Date(
    `${value}T00:00:00.000Z`
  );

  if (!Number.isFinite(date.getTime())) {
    return false;
  }

  return date.toISOString().slice(0, 10) === value;
}

/**
 * Validate the timestamp supplied by the browser.
 */
export function isValidSavedAt(value) {
  if (typeof value !== "string") {
    return false;
  }

  const match = value.match(
    /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/
  );

  if (!match || !isValidSessionDate(match[1])) {
    return false;
  }

  return (
    Number(match[2]) <= 23 &&
    Number(match[3]) <= 59 &&
    Number(match[4] ?? 0) <= 59
  );
}

/**
 * Prefix text with an apostrophe so Google Sheets
 * treats it as text rather than a formula or number.
 */
export function asSheetText(value, maximumLength = 5000) {
  const text = String(value ?? "")
    .trim()
    .slice(0, maximumLength);

  return text ? "'" + text : "";
}

/**
 * Determine whether a draft contains an observation.
 *
 * Notes without actions are valid observations.
 * A zero-point action is also a valid observation.
 */
export function hasObservation(taps, notes) {
  const hasActions =
    Array.isArray(taps) && taps.length > 0;

  const hasNotes =
    typeof notes === "string" && notes.trim().length > 0;

  return hasActions || hasNotes;
}

/**
 * Resolve a stable ID or a historical skill name.
 */
function resolveObservationSkill(input) {
  const definition = resolveSkill({
    source: input.source,
    skillId: input.skillId,
    section: input.section,
    skill: input.skill,
    name: input.name,
    legacyId: input.legacyId,
    dashboardName: input.dashboardName,
  });

  if (!definition) {
    invalid(
      "Unknown, ambiguous or incompatible skill."
    );
  }

  /*
   * When both an ID and a name are provided,
   * ensure they describe the same skill.
   */
  if (input.skillId != null && input.skill != null) {
    const namedSkill = findSkill({
      source: input.source,
      section: definition.section,
      name: input.skill,
    });

    if (!namedSkill || namedSkill.id !== definition.id) {
      invalid(
        "The skill name does not match the skill ID."
      );
    }
  }

  return definition;
}

/**
 * Validate and calculate an observation.
 *
 * Scores supplied by the frontend are intentionally
 * ignored. The server always recalculates them.
 */
export function prepareObservation(input) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    invalid("Invalid observation.");
  }

  if (!isValidSkillSource(input.source)) {
    invalid("Unknown assessment source.");
  }

  if (!isValidSessionDate(input.sessionDate)) {
    invalid("Session date is missing or invalid.");
  }

  const skill = resolveObservationSkill(input);

  const taps = input.taps ?? [];

  if (!Array.isArray(taps)) {
    invalid("Actions must be an array.");
  }

  if (taps.length > MAX_ACTIONS) {
    invalid(
      `An observation may contain at most ${MAX_ACTIONS} actions.`
    );
  }

  if (
    input.notes != null &&
    typeof input.notes !== "string"
  ) {
    invalid("Notes must be text.");
  }

  if (
    input.type != null &&
    typeof input.type !== "string"
  ) {
    invalid("Observation type must be text.");
  }

  const notes = (input.notes ?? "").trim();

  const type = (input.type ?? "").trim();

  if (notes.length > MAX_NOTES_LENGTH) {
    invalid(
      `Notes may contain at most ${MAX_NOTES_LENGTH} characters.`
    );
  }

  if (type.length > MAX_TYPE_LENGTH) {
    invalid("Observation type is too long.");
  }

  if (!hasObservation(taps, notes)) {
    invalid(
      "Record at least one action or enter a note."
    );
  }

  let statistics;

  try {
    statistics = calculateStatistics(taps);
  } catch (error) {
    invalid(error.message);
  }

  const score = scoreForSource(
    input.source,
    statistics
  );

  const savedAt = isValidSavedAt(input.savedAt)
    ? input.savedAt
    : new Date()
      .toISOString()
      .slice(0, 16)
      .replace("T", " ");

  return {
    version: OBSERVATION_VERSION,

    source: input.source,
    sessionDate: input.sessionDate,
    savedAt,

    type,

    skillId: skill.id,
    skill,

    taps: [...taps],
    notes,

    statistics,
    score,

    notesOnly: statistics.actions === 0,
  };
}

/**
 * Create an existing-format Google Sheets row.
 *
 * Notes-only observations:
 * - Actions = 0
 * - Points = 0
 * - Max points = 0
 * - Percentage = blank
 * - Score = blank
 * - Average = blank
 * - Variation = blank
 */
export function createObservationRow(observation) {
  const {
    savedAt,
    sessionDate,
    type,
    skill,
    taps,
    notes,
    statistics,
    score,
  } = observation;

  const st = statistics;

  return [
    savedAt,

    sessionDate,

    asSheetText(type, MAX_TYPE_LENGTH),

    asSheetText(skill.section, 100),

    asSheetText(skill.name, 200),

    st.actions,

    st.points,

    st.maxPoints,

    roundNumber(st.percentage, 1) ?? "",

    roundNumber(score, 2) ?? "",

    roundNumber(st.average, 2) ?? "",

    roundNumber(st.standardDeviation, 2) ?? "",

    ...st.counts,

    asSheetText(
      taps.join(" "),
      MAX_ACTIONS * 2
    ),

    asSheetText(
      notes,
      MAX_NOTES_LENGTH
    ),
  ];
}

/**
 * Human-readable save confirmation.
 */
export function observationSummary(observation) {
  if (observation.notesOnly) {
    return "Notes only · no score";
  }

  const st = observation.statistics;

  const score = roundNumber(
    observation.score,
    2
  );

  const scoreLabel = observation.source === "monthly"
    ? `score ${score}/5`
    : `average ${score}/3`;

  return [
    `${st.actions} actions`,
    formatPercentage(st.percentage),
    scoreLabel,
  ].join(" · ");
}