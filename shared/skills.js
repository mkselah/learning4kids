/**
 * Learning4Kids
 * Shared skill definitions and lookup functions.
 *
 * Compatible with:
 * - Node.js
 * - Browser ES modules
 *
 * No dependency on:
 * - document
 * - window
 * - localStorage
 * - process.env
 * - Google Sheets
 * - Node.js-specific modules
 */

import {
  WEEKLY_DEFINITIONS,
} from "./skills-weekly.js";

import {
  MONTHLY_DEFINITIONS,
} from "./skills-monthly.js";

export {
  WEEKLY_DEFINITIONS,
  MONTHLY_DEFINITIONS,
};

export const SKILLS_VERSION = "1.0.0";

/**
 * Supported assessment sources.
 */
export const SKILL_SOURCES = Object.freeze([
  "weekly",
  "monthly",
]);

/**
 * Original scoring descriptions are stored in this order.
 */
export const SKILL_POINT_ORDER = Object.freeze([
  3,
  2,
  1,
  0,
]);

/**
 * Sectioned definitions.
 *
 * Compatible with the original guide structure.
 */
export const WEEKLY_RUBRIC =
  WEEKLY_DEFINITIONS;

export const MONTHLY_RUBRIC =
  MONTHLY_DEFINITIONS;

/**
 * Flattened weekly definitions.
 */
export const WEEKLY_SKILLS = Object.freeze(
  WEEKLY_DEFINITIONS.flatMap(
    (section) => section.skills
  )
);

/**
 * Flattened monthly definitions.
 */
export const MONTHLY_SKILLS = Object.freeze(
  MONTHLY_DEFINITIONS.flatMap(
    (section) => section.skills
  )
);

/**
 * Complete list of all skill definitions.
 */
export const ALL_SKILLS = Object.freeze([
  ...WEEKLY_SKILLS,
  ...MONTHLY_SKILLS,
]);

/**
 * Dashboard-compatible weekly column names.
 */
export const WEEKLY_METRICS = Object.freeze(
  WEEKLY_SKILLS.map(
    (skill) => skill.dashboardName
  )
);

/**
 * Dashboard-compatible monthly sections.
 */
export const MONTHLY_SECTIONS = Object.freeze(
  MONTHLY_DEFINITIONS.map((section) =>
    Object.freeze({
      title: section.section,

      cols: Object.freeze(
        section.skills.map(
          (skill) => skill.dashboardName
        )
      ),
    })
  )
);

/**
 * Definitions grouped by assessment source.
 */
const DEFINITIONS_BY_SOURCE = Object.freeze({
  weekly: WEEKLY_DEFINITIONS,
  monthly: MONTHLY_DEFINITIONS,
});

const SKILLS_BY_SOURCE = Object.freeze({
  weekly: WEEKLY_SKILLS,
  monthly: MONTHLY_SKILLS,
});

/**
 * Internal lookup indexes.
 */
const SKILLS_BY_ID = new Map();

const SKILLS_BY_LEGACY_ID = new Map();

const DASHBOARD_INDEX = new Map();

const NAME_INDEX = new Map();

/**
 * Validate an assessment source.
 */
export function isValidSkillSource(source) {
  return SKILL_SOURCES.includes(source);
}

/**
 * Reject invalid assessment sources.
 */
function requireSource(source) {
  if (!isValidSkillSource(source)) {
    throw new RangeError(
      `Unknown assessment source: ${source}`
    );
  }
}

/**
 * Normalize names for historical matching.
 *
 * Examples:
 *
 * First touch / ball control
 * First touch/ball control
 *
 * Top-før-bund
 * Top før bund
 *
 * Støttespiller
 * Stoettespiller
 */
export function normalizeSkillName(value) {
  if (typeof value !== "string") {
    return "";
  }

  return value
    .trim()
    .toLowerCase()
    .replace(/æ/g, "ae")
    .replace(/ø/g, "oe")
    .replace(/å/g, "aa")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * Generate a source-specific index key.
 */
function sourceKey(source, value) {
  return `${source}:${normalizeSkillName(value)}`;
}

/**
 * Register a name or alias.
 *
 * Multiple skills may share the same name.
 *
 * Example:
 * Scanning exists in four monthly sections.
 */
function registerName(skill, name) {
  const normalized = normalizeSkillName(name);

  if (!normalized) {
    return;
  }

  const key = sourceKey(
    skill.source,
    name
  );

  if (!NAME_INDEX.has(key)) {
    NAME_INDEX.set(key, new Map());
  }

  NAME_INDEX
    .get(key)
    .set(skill.id, skill);
}

/**
 * Validate one skill definition.
 */
function validateSkillDefinition(skill) {
  requireSource(skill.source);

  if (
    typeof skill.id !== "string" ||
    !/^(weekly|monthly)\.[a-z0-9-]+(?:\.[a-z0-9-]+)*$/.test(
      skill.id
    )
  ) {
    throw new Error(
      `Invalid skill ID: ${skill.id}`
    );
  }

  if (
    !skill.id.startsWith(
      `${skill.source}.`
    )
  ) {
    throw new Error(
      `Incorrect source for skill ${skill.id}.`
    );
  }

  for (const property of [
    "name",
    "section",
    "dashboardName",
    "legacyId",
  ]) {
    if (
      typeof skill[property] !== "string" ||
      !skill[property].trim()
    ) {
      throw new Error(
        `Missing ${property} for ${skill.id}.`
      );
    }
  }

  if (
    !Array.isArray(skill.levels) ||
    skill.levels.length !== 4
  ) {
    throw new Error(
      `Skill ${skill.id} requires four descriptions.`
    );
  }

  for (const description of skill.levels) {
    if (
      typeof description !== "string" ||
      !description.trim()
    ) {
      throw new Error(
        `Invalid description for ${skill.id}.`
      );
    }
  }

  if (
    skill.note !== null &&
    (
      typeof skill.note !== "string" ||
      !skill.note.trim()
    )
  ) {
    throw new Error(
      `Invalid note for ${skill.id}.`
    );
  }

  if (
    !Array.isArray(skill.aliases) ||
    !skill.aliases.every(
      (alias) =>
        typeof alias === "string" &&
        alias.trim().length > 0
    )
  ) {
    throw new Error(
      `Invalid aliases for ${skill.id}.`
    );
  }
}

/**
 * Build indexes once when the module is imported.
 */
function buildIndexes() {
  for (const skill of ALL_SKILLS) {
    validateSkillDefinition(skill);

    if (SKILLS_BY_ID.has(skill.id)) {
      throw new Error(
        `Duplicate skill ID: ${skill.id}`
      );
    }

    SKILLS_BY_ID.set(
      skill.id,
      skill
    );

    const legacyKey = sourceKey(
      skill.source,
      skill.legacyId
    );

    if (SKILLS_BY_LEGACY_ID.has(legacyKey)) {
      throw new Error(
        `Duplicate legacy ID: ${skill.legacyId}`
      );
    }

    SKILLS_BY_LEGACY_ID.set(
      legacyKey,
      skill
    );

    const dashboardKey = sourceKey(
      skill.source,
      skill.dashboardName
    );

    if (DASHBOARD_INDEX.has(dashboardKey)) {
      throw new Error(
        `Duplicate dashboard column: ${skill.dashboardName}`
      );
    }

    DASHBOARD_INDEX.set(
      dashboardKey,
      skill
    );

    registerName(skill, skill.name);

    registerName(skill, skill.dashboardName);

    registerName(skill, skill.legacyId);

    registerName(
      skill,
      `${skill.name} (${skill.section})`
    );

    registerName(
      skill,
      `${skill.section} · ${skill.name}`
    );

    registerName(
      skill,
      `${skill.section}: ${skill.name}`
    );

    for (const alias of skill.aliases) {
      registerName(skill, alias);

      registerName(
        skill,
        `${alias} (${skill.section})`
      );

      registerName(
        skill,
        `${skill.section} · ${alias}`
      );

      registerName(
        skill,
        `${skill.section}: ${alias}`
      );
    }
  }
}

buildIndexes();

/**
 * Return all sectioned definitions for a source.
 */
export function getSkillSections(source) {
  requireSource(source);

  return DEFINITIONS_BY_SOURCE[source];
}

/**
 * Return a flat skill list for a source.
 */
export function getSkills(source) {
  requireSource(source);

  return SKILLS_BY_SOURCE[source];
}

/**
 * Return the skills within one section.
 */
export function getSkillsBySection(
  source,
  section
) {
  requireSource(source);

  const normalized =
    normalizeSkillName(section);

  if (!normalized) {
    return Object.freeze([]);
  }

  const group = DEFINITIONS_BY_SOURCE[
    source
  ].find(
    (item) =>
      normalizeSkillName(item.section) ===
      normalized
  );

  return group?.skills ?? Object.freeze([]);
}

/**
 * Find one skill by its permanent ID.
 *
 * Unknown IDs return null.
 */
export function getSkillById(id) {
  if (typeof id !== "string") {
    return null;
  }

  return SKILLS_BY_ID.get(id.trim()) ?? null;
}

/**
 * Find one skill by its permanent ID.
 *
 * Unknown IDs throw an error.
 */
export function requireSkillById(id) {
  const skill = getSkillById(id);

  if (!skill) {
    throw new RangeError(
      `Unknown skill ID: ${id}`
    );
  }

  return skill;
}

/**
 * Find the original localStorage identifier.
 *
 * Example:
 * Technical skills · Passing
 */
export function getSkillByLegacyId(
  source,
  legacyId
) {
  requireSource(source);

  if (
    typeof legacyId !== "string" ||
    !legacyId.trim()
  ) {
    return null;
  }

  return SKILLS_BY_LEGACY_ID.get(
    sourceKey(source, legacyId)
  ) ?? null;
}

/**
 * Return the original localStorage identifier.
 *
 * This allows existing drafts to be migrated later.
 */
export function getLegacySkillId(id) {
  return requireSkillById(id).legacyId;
}

/**
 * Find one skill using an existing dashboard
 * or Google Form column name.
 */
export function getSkillByDashboardName(
  source,
  dashboardName
) {
  requireSource(source);

  if (
    typeof dashboardName !== "string" ||
    !dashboardName.trim()
  ) {
    return null;
  }

  return DASHBOARD_INDEX.get(
    sourceKey(source, dashboardName)
  ) ?? null;
}

/**
 * Return the exact dashboard column name.
 */
export function getDashboardName(id) {
  return requireSkillById(id).dashboardName;
}

/**
 * Return all possible matches for a historical name.
 *
 * This intentionally returns multiple matches when
 * a skill name is ambiguous.
 */
export function findSkillMatches({
  source,
  name,
  section,
}) {
  requireSource(source);

  if (
    typeof name !== "string" ||
    !name.trim()
  ) {
    return [];
  }

  const normalizedSection =
    normalizeSkillName(section);

  if (
    section != null &&
    !normalizedSection
  ) {
    return [];
  }

  const byId = getSkillById(name);

  if (byId) {
    if (byId.source !== source) {
      return [];
    }

    if (
      normalizedSection &&
      normalizeSkillName(byId.section) !==
        normalizedSection
    ) {
      return [];
    }

    return [byId];
  }

  const key = sourceKey(
    source,
    name
  );

  const indexed = NAME_INDEX.get(key);

  if (!indexed) {
    return [];
  }

  const candidates = [
    ...indexed.values(),
  ];

  if (!normalizedSection) {
    return candidates;
  }

  return candidates.filter(
    (skill) =>
      normalizeSkillName(skill.section) ===
      normalizedSection
  );
}

/**
 * Resolve a historical guide name or skill-log entry.
 *
 * Unknown names return null.
 * Ambiguous names return null.
 *
 * This prevents accidentally merging different skills.
 */
export function findSkill({
  source,
  name,
  section,
}) {
  const candidates = findSkillMatches({
    source,
    name,
    section,
  });

  return candidates.length === 1
    ? candidates[0]
    : null;
}

/**
 * Resolve a historical observation.
 *
 * Supported formats:
 *
 * { source, skillId }
 *
 * { source, section, skill }
 *
 * { source, section, name }
 *
 * { source, legacyId }
 *
 * { source, dashboardName }
 *
 * An explicitly supplied unknown ID is never
 * silently replaced with another skill.
 */
export function resolveSkill({
  source,
  skillId,
  section,
  skill,
  name,
  legacyId,
  dashboardName,
}) {
  requireSource(source);

  const normalizedSection =
    normalizeSkillName(section);

  if (
    section != null &&
    !normalizedSection
  ) {
    return null;
  }

  function matchesSourceAndSection(definition) {
    if (!definition) {
      return false;
    }

    if (definition.source !== source) {
      return false;
    }

    if (
      normalizedSection &&
      normalizeSkillName(
        definition.section
      ) !== normalizedSection
    ) {
      return false;
    }

    return true;
  }

  if (skillId != null) {
    const definition =
      getSkillById(skillId);

    return matchesSourceAndSection(definition)
      ? definition
      : null;
  }

  if (legacyId != null) {
    const definition =
      getSkillByLegacyId(
        source,
        legacyId
      );

    return matchesSourceAndSection(definition)
      ? definition
      : null;
  }

  if (dashboardName != null) {
    const definition =
      getSkillByDashboardName(
        source,
        dashboardName
      );

    return matchesSourceAndSection(definition)
      ? definition
      : null;
  }

  return findSkill({
    source,

    section,

    name: skill ?? name,
  });
}

/**
 * Get a scoring description for a specific point value.
 *
 * Example:
 *
 * getSkillDescription(
 *   "monthly.technical.passing",
 *   3
 * )
 */
export function getSkillDescription(
  skillId,
  points
) {
  if (
    !Number.isInteger(points) ||
    points < 0 ||
    points > 3
  ) {
    throw new RangeError(
      "Points must be an integer from 0 to 3."
    );
  }

  const skill = requireSkillById(skillId);

  return skill.levels[3 - points];
}

/**
 * Return all scoring descriptions with explicit
 * point values.
 */
export function getSkillLevels(skillId) {
  const skill = requireSkillById(skillId);

  return Object.freeze(
    SKILL_POINT_ORDER.map((points) =>
      Object.freeze({
        points,

        description:
          skill.levels[3 - points],
      })
    )
  );
}

/**
 * Return a readable skill name.
 *
 * Including the section is useful when the same
 * name exists in several sections.
 */
export function getSkillDisplayName(
  skillId,
  options = {}
) {
  const skill = requireSkillById(skillId);

  const {
    includeSection = false,
  } = options;

  if (!includeSection) {
    return skill.name;
  }

  return `${skill.name} · ${skill.section}`;
}

/**
 * Search skill names, sections, dashboard names
 * and historical aliases.
 *
 * An empty search returns all skills in the source.
 */
export function searchSkills(
  source,
  query = ""
) {
  requireSource(source);

  if (typeof query !== "string") {
    throw new TypeError(
      "Search query must be a string."
    );
  }

  const words = query
    .trim()
    .split(/\s+/)
    .map(normalizeSkillName)
    .filter(Boolean);

  const skills = getSkills(source);

  if (!words.length) {
    return [...skills];
  }

  return skills.filter((skill) => {
    const searchable = [
      skill.name,
      skill.section,
      skill.dashboardName,
      ...skill.aliases,
    ].map(normalizeSkillName);

    return words.every((word) =>
      searchable.some((value) =>
        value.includes(word)
      )
    );
  });
}

/**
 * Return aggregate definition counts.
 */
export function getSkillDefinitionSummary() {
  const descriptions = ALL_SKILLS.reduce(
    (sum, skill) =>
      sum + skill.levels.length,
    0
  );

  const notes = ALL_SKILLS.filter(
    (skill) => skill.note !== null
  ).length;

  return Object.freeze({
    version: SKILLS_VERSION,

    weeklySections:
      WEEKLY_DEFINITIONS.length,

    monthlySections:
      MONTHLY_DEFINITIONS.length,

    weeklySkills:
      WEEKLY_SKILLS.length,

    monthlySkills:
      MONTHLY_SKILLS.length,

    totalSkills:
      ALL_SKILLS.length,

    descriptions,

    notes,
  });
}

/**
 * Create a compact skill definition for future
 * server-side and AI analysis.
 *
 * No personal player information is included.
 */
export function createSkillSummary(skillId) {
  const skill = requireSkillById(skillId);

  return {
    skillsVersion: SKILLS_VERSION,

    id: skill.id,

    source: skill.source,

    section: skill.section,

    name: skill.name,

    dashboardName: skill.dashboardName,

    note: skill.note,

    scoringDescriptions: {
      0: skill.levels[3],
      1: skill.levels[2],
      2: skill.levels[1],
      3: skill.levels[0],
    },
  };
}