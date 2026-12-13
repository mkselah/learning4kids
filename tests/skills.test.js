/**
 * Learning4Kids
 * Shared skill definition tests.
 */

import test from "node:test";

import assert from "node:assert/strict";

import { readFile } from "node:fs/promises";

import {
  SKILLS_VERSION,
  SKILL_SOURCES,
  SKILL_POINT_ORDER,
  WEEKLY_DEFINITIONS,
  MONTHLY_DEFINITIONS,
  WEEKLY_RUBRIC,
  MONTHLY_RUBRIC,
  WEEKLY_SKILLS,
  MONTHLY_SKILLS,
  ALL_SKILLS,
  WEEKLY_METRICS,
  MONTHLY_SECTIONS,
  isValidSkillSource,
  normalizeSkillName,
  getSkillSections,
  getSkills,
  getSkillsBySection,
  getSkillById,
  requireSkillById,
  getSkillByLegacyId,
  getLegacySkillId,
  getSkillByDashboardName,
  getDashboardName,
  findSkillMatches,
  findSkill,
  resolveSkill,
  getSkillDescription,
  getSkillLevels,
  getSkillDisplayName,
  searchSkills,
  getSkillDefinitionSummary,
  createSkillSummary,
} from "../shared/skills.js";

import {
  calculateStatistics,
  scoreForSource,
} from "../shared/scoring.js";

/**
 * Frozen reference to the original guide and dashboard.
 *
 * This remains available after Phase 1C removes the
 * duplicated definitions from the original frontend.
 */
const ORIGINAL = JSON.parse(
  await readFile(
    new URL(
      "./fixtures/skills-original.json",
      import.meta.url
    ),
    "utf8"
  )
);

/**
 * Reconstruct the original guide format for exact
 * comparison with the historical fixture.
 */
function originalRubricFormat(definitions) {
  return definitions.map((section) => ({
    section: section.section,

    skills: section.skills.map((skill) => ({
      name: skill.name,

      ...(skill.note !== null
        ? { note: skill.note }
        : {}),

      levels: [...skill.levels],
    })),
  }));
}

/* ---------- General structure ---------- */

test("Skill definition version exists", () => {
  assert.equal(
    typeof SKILLS_VERSION,
    "string"
  );

  assert.match(
    SKILLS_VERSION,
    /^\d+\.\d+\.\d+$/
  );
});

test("Weekly and monthly sources are supported", () => {
  assert.deepEqual(
    SKILL_SOURCES,
    ["weekly", "monthly"]
  );

  assert.equal(
    isValidSkillSource("weekly"),
    true
  );

  assert.equal(
    isValidSkillSource("monthly"),
    true
  );
});

test("Invalid assessment sources are rejected", () => {
  assert.equal(
    isValidSkillSource("daily"),
    false
  );

  assert.equal(
    isValidSkillSource(null),
    false
  );

  assert.equal(
    isValidSkillSource("constructor"),
    false
  );

  assert.throws(
    () => getSkills("daily"),
    RangeError
  );

  assert.throws(
    () => getSkillSections("unknown"),
    RangeError
  );

  assert.throws(
    () => findSkill({
      source: "invalid",
      name: "Passing",
    }),
    RangeError
  );
});

test("There are exactly 53 skills", () => {
  assert.equal(
    ALL_SKILLS.length,
    53
  );
});

test("There are exactly 7 weekly skills", () => {
  assert.equal(
    WEEKLY_SKILLS.length,
    7
  );

  assert.equal(
    getSkills("weekly").length,
    7
  );
});

test("There are exactly 46 monthly skills", () => {
  assert.equal(
    MONTHLY_SKILLS.length,
    46
  );

  assert.equal(
    getSkills("monthly").length,
    46
  );
});

test("Weekly definitions contain one section", () => {
  assert.equal(
    WEEKLY_DEFINITIONS.length,
    1
  );

  assert.equal(
    WEEKLY_DEFINITIONS[0].section,
    "Weekly"
  );
});

test("Monthly definitions contain six sections", () => {
  assert.equal(
    MONTHLY_DEFINITIONS.length,
    6
  );
});

test("Monthly section names and order are preserved", () => {
  assert.deepEqual(
    MONTHLY_DEFINITIONS.map(
      (group) => group.section
    ),
    [
      "Technical skills",
      "Boldholder",
      "Medspiller",
      "Presspiller",
      "Støttespiller",
      "Mentality",
    ]
  );
});

test("Monthly section skill counts are correct", () => {
  assert.deepEqual(
    MONTHLY_DEFINITIONS.map(
      (group) => group.skills.length
    ),
    [
      9,
      7,
      7,
      8,
      7,
      8,
    ]
  );
});

test("Guide-compatible rubric exports exist", () => {
  assert.equal(
    WEEKLY_RUBRIC,
    WEEKLY_DEFINITIONS
  );

  assert.equal(
    MONTHLY_RUBRIC,
    MONTHLY_DEFINITIONS
  );
});

test("Section access returns the correct definitions", () => {
  assert.equal(
    getSkillSections("weekly"),
    WEEKLY_DEFINITIONS
  );

  assert.equal(
    getSkillSections("monthly"),
    MONTHLY_DEFINITIONS
  );
});

test("Section filtering returns the correct skills", () => {
  assert.equal(
    getSkillsBySection(
      "monthly",
      "Technical skills"
    ).length,
    9
  );

  assert.equal(
    getSkillsBySection(
      "monthly",
      "Boldholder"
    ).length,
    7
  );

  assert.equal(
    getSkillsBySection(
      "monthly",
      "Presspiller"
    ).length,
    8
  );

  assert.equal(
    getSkillsBySection(
      "monthly",
      "Unknown"
    ).length,
    0
  );
});

/* ---------- Original content preservation ---------- */

test("All original weekly names, descriptions and notes are preserved exactly", () => {
  assert.deepEqual(
    originalRubricFormat(
      WEEKLY_DEFINITIONS
    ),
    ORIGINAL.weekly
  );
});

test("All original monthly names, descriptions and notes are preserved exactly", () => {
  assert.deepEqual(
    originalRubricFormat(
      MONTHLY_DEFINITIONS
    ),
    ORIGINAL.monthly
  );
});

test("There are exactly 212 scoring descriptions", () => {
  const total = ALL_SKILLS.reduce(
    (sum, skill) =>
      sum + skill.levels.length,
    0
  );

  assert.equal(
    total,
    212
  );
});

test("Every skill contains exactly four scoring descriptions", () => {
  for (const skill of ALL_SKILLS) {
    assert.equal(
      skill.levels.length,
      4,
      skill.id
    );
  }
});

test("Every scoring description contains text", () => {
  for (const skill of ALL_SKILLS) {
    for (const description of skill.levels) {
      assert.equal(
        typeof description,
        "string",
        skill.id
      );

      assert.ok(
        description.trim().length > 0,
        skill.id
      );
    }
  }
});

test("All eight additional skill notes are preserved", () => {
  const withNotes = ALL_SKILLS.filter(
    (skill) => skill.note !== null
  );

  assert.equal(
    withNotes.length,
    8
  );

  assert.equal(
    WEEKLY_SKILLS.filter(
      (skill) => skill.note !== null
    ).length,
    7
  );

  assert.equal(
    MONTHLY_SKILLS.filter(
      (skill) => skill.note !== null
    ).length,
    1
  );
});

test("Weak foot note is preserved exactly", () => {
  const skill = getSkillById(
    "monthly.technical.weak-foot"
  );

  assert.equal(
    skill.note,
    "Score only actions using weak foot."
  );
});

test("Original bold formatting is preserved", () => {
  const skill = getSkillById(
    "weekly.technical-execution"
  );

  assert.ok(
    skill.note.includes("**Includes:**")
  );

  assert.ok(
    skill.levels[0].includes("**and**")
  );
});

test("Original Danish characters are preserved", () => {
  const movement = getSkillById(
    "monthly.medspiller.movement"
  );

  const support = getSkillById(
    "monthly.stoettespiller.scanning"
  );

  assert.equal(
    movement.name,
    "Movement / Bevægelse"
  );

  assert.equal(
    support.section,
    "Støttespiller"
  );
});

/* ---------- Stable IDs ---------- */

test("All skill IDs are unique", () => {
  const ids = ALL_SKILLS.map(
    (skill) => skill.id
  );

  assert.equal(
    new Set(ids).size,
    53
  );
});

test("All skill IDs use stable machine-readable formatting", () => {
  for (const skill of ALL_SKILLS) {
    assert.match(
      skill.id,
      /^(weekly|monthly)\.[a-z0-9-]+(?:\.[a-z0-9-]+)*$/
    );
  }
});

test("All original stable IDs remain unchanged", () => {
  const current = ALL_SKILLS.map(
    (skill) => ({
      id: skill.id,
      legacyId: skill.legacyId,
    })
  );

  assert.deepEqual(
    current,
    ORIGINAL.stableIds
  );
});

test("Weekly IDs cannot reference monthly skills", () => {
  for (const skill of WEEKLY_SKILLS) {
    assert.equal(
      skill.source,
      "weekly"
    );

    assert.ok(
      skill.id.startsWith("weekly.")
    );
  }
});

test("Monthly IDs cannot reference weekly skills", () => {
  for (const skill of MONTHLY_SKILLS) {
    assert.equal(
      skill.source,
      "monthly"
    );

    assert.ok(
      skill.id.startsWith("monthly.")
    );
  }
});

test("Every skill can be retrieved by stable ID", () => {
  for (const skill of ALL_SKILLS) {
    assert.equal(
      getSkillById(skill.id),
      skill
    );
  }
});

test("Unknown skill IDs return null", () => {
  assert.equal(
    getSkillById("monthly.unknown"),
    null
  );

  assert.equal(
    getSkillById(null),
    null
  );

  assert.equal(
    getSkillById("constructor"),
    null
  );
});

test("Required unknown skill IDs throw an error", () => {
  assert.throws(
    () => requireSkillById(
      "monthly.unknown"
    ),
    RangeError
  );
});

/* ---------- Dashboard compatibility ---------- */

test("All weekly dashboard columns are preserved exactly", () => {
  assert.deepEqual(
    WEEKLY_METRICS,
    ORIGINAL.weeklyMetrics
  );
});

test("All monthly dashboard columns and sections are preserved exactly", () => {
  assert.deepEqual(
    MONTHLY_SECTIONS,
    ORIGINAL.monthlySections
  );
});

test("Every skill has an exact dashboard mapping", () => {
  for (const skill of ALL_SKILLS) {
    assert.equal(
      typeof skill.dashboardName,
      "string"
    );

    assert.ok(
      skill.dashboardName.trim()
    );

    assert.equal(
      getDashboardName(skill.id),
      skill.dashboardName
    );
  }
});

test("Every dashboard column resolves to its original skill", () => {
  for (const skill of ALL_SKILLS) {
    const found = getSkillByDashboardName(
      skill.source,
      skill.dashboardName
    );

    assert.equal(
      found,
      skill,
      skill.dashboardName
    );
  }
});

test("First touch uses the original dashboard column", () => {
  assert.equal(
    getDashboardName(
      "monthly.technical.first-touch"
    ),
    "First touch/ball control"
  );
});

test("Medspiller support position uses the original dashboard column", () => {
  assert.equal(
    getDashboardName(
      "monthly.medspiller.support-position"
    ),
    "Support position (medspiller)"
  );
});

test("Dashboard capitalization is preserved", () => {
  assert.equal(
    getDashboardName(
      "monthly.medspiller.communication"
    ),
    "Communication (Medspiller)"
  );

  assert.equal(
    getDashboardName(
      "monthly.stoettespiller.communication"
    ),
    "Communication (Støttespiller)"
  );
});

test("Dashboard column lookup ignores spacing and case", () => {
  const skill = getSkillByDashboardName(
    "monthly",
    " FIRST TOUCH / BALL CONTROL "
  );

  assert.equal(
    skill.id,
    "monthly.technical.first-touch"
  );
});

test("Unknown dashboard columns return null", () => {
  assert.equal(
    getSkillByDashboardName(
      "monthly",
      "Unknown column"
    ),
    null
  );
});

/* ---------- Historical compatibility ---------- */

test("All original localStorage identifiers are preserved", () => {
  for (const skill of ALL_SKILLS) {
    const expected =
      `${skill.section} · ${skill.name}`;

    assert.equal(
      skill.legacyId,
      expected
    );

    assert.equal(
      getLegacySkillId(skill.id),
      expected
    );
  }
});

test("All legacy IDs resolve to their original definitions", () => {
  for (const skill of ALL_SKILLS) {
    const found = getSkillByLegacyId(
      skill.source,
      skill.legacyId
    );

    assert.equal(
      found,
      skill
    );
  }
});

test("Legacy passing draft resolves correctly", () => {
  const skill = getSkillByLegacyId(
    "monthly",
    "Technical skills · Passing"
  );

  assert.equal(
    skill.id,
    "monthly.technical.passing"
  );
});

test("Legacy weekly draft resolves correctly", () => {
  const skill = getSkillByLegacyId(
    "weekly",
    "Weekly · Decision-making"
  );

  assert.equal(
    skill.id,
    "weekly.decision-making"
  );
});

test("Every historical section and skill pair resolves correctly", () => {
  for (const skill of ALL_SKILLS) {
    const found = findSkill({
      source: skill.source,
      section: skill.section,
      name: skill.name,
    });

    assert.equal(
      found,
      skill,
      skill.id
    );
  }
});

test("Every configured alias resolves within its section", () => {
  for (const skill of ALL_SKILLS) {
    for (const alias of skill.aliases) {
      const found = findSkill({
        source: skill.source,
        section: skill.section,
        name: alias,
      });

      assert.equal(
        found,
        skill,
        `${skill.id}: ${alias}`
      );
    }
  }
});

test("Historical short name First touch is recognized", () => {
  const skill = findSkill({
    source: "monthly",
    name: "First touch",
  });

  assert.equal(
    skill.id,
    "monthly.technical.first-touch"
  );
});

test("Historical Danish Positionering is recognized", () => {
  const skill = findSkill({
    source: "monthly",
    section: "Medspiller",
    name: "Positionering",
  });

  assert.equal(
    skill.id,
    "monthly.medspiller.support-position"
  );
});

test("Historical Danish Bevægelse is recognized", () => {
  const skill = findSkill({
    source: "monthly",
    section: "Medspiller",
    name: "Bevægelse",
  });

  assert.equal(
    skill.id,
    "monthly.medspiller.movement"
  );
});

test("Historical Danish Kropsposition is recognized", () => {
  const skill = findSkill({
    source: "monthly",
    section: "Medspiller",
    name: "Kropsposition",
  });

  assert.equal(
    skill.id,
    "monthly.medspiller.body-position"
  );
});

test("ASCII Danish section names are supported", () => {
  const skill = findSkill({
    source: "monthly",
    section: "Stoettespiller",
    name: "Scanning",
  });

  assert.equal(
    skill.id,
    "monthly.stoettespiller.scanning"
  );
});

test("Historical skill lookup handles slash spacing", () => {
  const skill = findSkill({
    source: "monthly",
    section: "Technical skills",
    name: "First touch/ball control",
  });

  assert.equal(
    skill.id,
    "monthly.technical.first-touch"
  );
});

test("Skill normalization handles capitalization and punctuation", () => {
  assert.equal(
    normalizeSkillName(
      " First TOUCH / Ball Control "
    ),
    normalizeSkillName(
      "First touch/ball control"
    )
  );

  assert.equal(
    normalizeSkillName(
      "Top-før-bund"
    ),
    normalizeSkillName(
      "Top før bund"
    )
  );

  assert.equal(
    normalizeSkillName(
      "Støttespiller"
    ),
    normalizeSkillName(
      "Stoettespiller"
    )
  );
});

test("Invalid normalization input returns an empty string", () => {
  assert.equal(
    normalizeSkillName(null),
    ""
  );

  assert.equal(
    normalizeSkillName(undefined),
    ""
  );

  assert.equal(
    normalizeSkillName(123),
    ""
  );
});

/* ---------- Ambiguous skill protection ---------- */

test("Scanning exists in four monthly sections", () => {
  const matches = findSkillMatches({
    source: "monthly",
    name: "Scanning",
  });

  assert.equal(
    matches.length,
    4
  );
});

test("Ambiguous Scanning is not assigned automatically", () => {
  const skill = findSkill({
    source: "monthly",
    name: "Scanning",
  });

  assert.equal(
    skill,
    null
  );
});

test("Scanning resolves correctly for all four sections", () => {
  const cases = [
    [
      "Boldholder",
      "monthly.boldholder.scanning",
    ],
    [
      "Medspiller",
      "monthly.medspiller.scanning",
    ],
    [
      "Presspiller",
      "monthly.presspiller.scanning",
    ],
    [
      "Støttespiller",
      "monthly.stoettespiller.scanning",
    ],
  ];

  for (const [section, expected] of cases) {
    const skill = findSkill({
      source: "monthly",
      section,
      name: "Scanning",
    });

    assert.equal(
      skill.id,
      expected
    );
  }
});

test("Dashboard-qualified Scanning resolves without a separate section", () => {
  const skill = findSkill({
    source: "monthly",
    name: "Scanning (boldholder)",
  });

  assert.equal(
    skill.id,
    "monthly.boldholder.scanning"
  );
});

test("Communication has three different monthly definitions", () => {
  const matches = findSkillMatches({
    source: "monthly",
    name: "Communication",
  });

  assert.equal(
    matches.length,
    3
  );
});

test("Ambiguous Communication does not merge different skills", () => {
  assert.equal(
    findSkill({
      source: "monthly",
      name: "Communication",
    }),
    null
  );
});

test("Explicit dashboard Communication resolves to Mentality", () => {
  const skill = getSkillByDashboardName(
    "monthly",
    "Communication"
  );

  assert.equal(
    skill.id,
    "monthly.mentality.communication"
  );
});

test("Top før bund does not merge different sections", () => {
  const technical = findSkill({
    source: "monthly",
    section: "Technical skills",
    name: "Top før bund",
  });

  const pressing = findSkill({
    source: "monthly",
    section: "Presspiller",
    name: "Top før bund",
  });

  assert.equal(
    technical.id,
    "monthly.technical.top-for-bund"
  );

  assert.equal(
    pressing.id,
    "monthly.presspiller.top-for-bund"
  );

  assert.notEqual(
    technical.id,
    pressing.id
  );
});

test("Weekly and monthly Decision-making remain separate", () => {
  const weekly = findSkill({
    source: "weekly",
    name: "Decision-making",
  });

  const monthly = findSkill({
    source: "monthly",
    section: "Boldholder",
    name: "Decision-making",
  });

  assert.equal(
    weekly.id,
    "weekly.decision-making"
  );

  assert.equal(
    monthly.id,
    "monthly.boldholder.decision-making"
  );

  assert.notEqual(
    weekly.id,
    monthly.id
  );
});

test("Incorrect section does not resolve to an unrelated skill", () => {
  const skill = findSkill({
    source: "monthly",
    section: "Mentality",
    name: "Passing",
  });

  assert.equal(
    skill,
    null
  );
});

test("Unknown historical names return null", () => {
  assert.equal(
    findSkill({
      source: "monthly",
      name: "Unknown historical skill",
    }),
    null
  );
});

/* ---------- Observation resolution ---------- */

test("Observation resolves using a stable ID", () => {
  const skill = resolveSkill({
    source: "monthly",
    skillId: "monthly.technical.passing",
  });

  assert.equal(
    skill.name,
    "Passing"
  );
});

test("Observation resolves using original sheet fields", () => {
  const skill = resolveSkill({
    source: "monthly",
    section: "Boldholder",
    skill: "Scanning",
  });

  assert.equal(
    skill.id,
    "monthly.boldholder.scanning"
  );
});

test("Observation resolves using a legacy draft ID", () => {
  const skill = resolveSkill({
    source: "monthly",
    legacyId: "Technical skills · Passing",
  });

  assert.equal(
    skill.id,
    "monthly.technical.passing"
  );
});

test("Observation resolves using dashboard column name", () => {
  const skill = resolveSkill({
    source: "monthly",
    dashboardName: "Scanning (medspiller)",
  });

  assert.equal(
    skill.id,
    "monthly.medspiller.scanning"
  );
});

test("Unknown explicit ID does not silently fall back to a skill name", () => {
  const skill = resolveSkill({
    source: "monthly",
    skillId: "monthly.unknown",
    section: "Technical skills",
    skill: "Passing",
  });

  assert.equal(
    skill,
    null
  );
});

test("Stable ID cannot cross assessment sources", () => {
  const skill = resolveSkill({
    source: "weekly",
    skillId: "monthly.technical.passing",
  });

  assert.equal(
    skill,
    null
  );
});

test("Stable ID cannot cross sections", () => {
  const skill = resolveSkill({
    source: "monthly",
    section: "Mentality",
    skillId: "monthly.technical.passing",
  });

  assert.equal(
    skill,
    null
  );
});

/* ---------- Scoring descriptions ---------- */

test("Scoring description order is 3, 2, 1, 0", () => {
  assert.deepEqual(
    SKILL_POINT_ORDER,
    [3, 2, 1, 0]
  );
});

test("Every point value retrieves the correct original description", () => {
  for (const skill of ALL_SKILLS) {
    for (const points of [0, 1, 2, 3]) {
      assert.equal(
        getSkillDescription(
          skill.id,
          points
        ),
        skill.levels[3 - points],
        `${skill.id}: ${points}`
      );
    }
  }
});

test("Passing three-point description is preserved exactly", () => {
  const description = getSkillDescription(
    "monthly.technical.passing",
    3
  );

  assert.equal(
    description,
    "Pass reaches teammate **and** improves play: breaks line, creates chance, escapes pressure, or gives teammate forward advantage."
  );
});

test("Passing zero-point description is preserved exactly", () => {
  const description = getSkillDescription(
    "monthly.technical.passing",
    0
  );

  assert.equal(
    description,
    "Pass goes to opponent/out, is not reachable, or creates immediate danger for own team."
  );
});

test("Invalid description point values are rejected", () => {
  const id = "monthly.technical.passing";

  for (const value of [
    -1,
    4,
    1.5,
    "3",
    null,
    undefined,
  ]) {
    assert.throws(
      () => getSkillDescription(
        id,
        value
      ),
      RangeError
    );
  }
});

test("Explicit scoring levels contain all four point values", () => {
  const levels = getSkillLevels(
    "monthly.technical.passing"
  );

  assert.equal(
    levels.length,
    4
  );

  assert.deepEqual(
    levels.map((level) => level.points),
    [3, 2, 1, 0]
  );
});

/* ---------- Display and search ---------- */

test("Display name can include the skill section", () => {
  assert.equal(
    getSkillDisplayName(
      "monthly.boldholder.scanning",
      {
        includeSection: true,
      }
    ),
    "Scanning · Boldholder"
  );
});

test("Display name can exclude the skill section", () => {
  assert.equal(
    getSkillDisplayName(
      "monthly.boldholder.scanning"
    ),
    "Scanning"
  );
});

test("Empty skill search returns the complete source", () => {
  assert.equal(
    searchSkills("weekly", "").length,
    7
  );

  assert.equal(
    searchSkills("monthly", "").length,
    46
  );
});

test("Searching Scanning returns four monthly skills", () => {
  const matches = searchSkills(
    "monthly",
    "Scanning"
  );

  assert.equal(
    matches.length,
    4
  );
});

test("Search supports section and skill together", () => {
  const matches = searchSkills(
    "monthly",
    "Scanning Boldholder"
  );

  assert.equal(
    matches.length,
    1
  );

  assert.equal(
    matches[0].id,
    "monthly.boldholder.scanning"
  );
});

test("Search supports Danish aliases", () => {
  const matches = searchSkills(
    "monthly",
    "Kropsposition"
  );

  assert.equal(
    matches.length,
    1
  );

  assert.equal(
    matches[0].id,
    "monthly.medspiller.body-position"
  );
});

test("Search does not modify the original skill list", () => {
  const results = searchSkills(
    "monthly",
    ""
  );

  results.pop();

  assert.equal(
    MONTHLY_SKILLS.length,
    46
  );
});

/* ---------- Immutability ---------- */

test("Skill arrays cannot be modified", () => {
  assert.ok(
    Object.isFrozen(ALL_SKILLS)
  );

  assert.ok(
    Object.isFrozen(WEEKLY_SKILLS)
  );

  assert.ok(
    Object.isFrozen(MONTHLY_SKILLS)
  );

  assert.throws(
    () => ALL_SKILLS.pop(),
    TypeError
  );
});

test("Individual skill definitions cannot be modified", () => {
  const skill = getSkillById(
    "monthly.technical.passing"
  );

  assert.ok(
    Object.isFrozen(skill)
  );

  assert.throws(
    () => {
      skill.name = "Changed";
    },
    TypeError
  );
});

test("Scoring descriptions cannot be modified", () => {
  const skill = getSkillById(
    "monthly.technical.passing"
  );

  assert.ok(
    Object.isFrozen(skill.levels)
  );

  assert.throws(
    () => {
      skill.levels[0] = "Changed";
    },
    TypeError
  );
});

test("Historical aliases cannot be modified", () => {
  const skill = getSkillById(
    "monthly.technical.first-touch"
  );

  assert.ok(
    Object.isFrozen(skill.aliases)
  );

  assert.throws(
    () => skill.aliases.push("Changed"),
    TypeError
  );
});

test("Dashboard structures cannot be modified", () => {
  assert.ok(
    Object.isFrozen(WEEKLY_METRICS)
  );

  assert.ok(
    Object.isFrozen(MONTHLY_SECTIONS)
  );

  assert.ok(
    Object.isFrozen(
      MONTHLY_SECTIONS[0].cols
    )
  );
});

/* ---------- Phase 1A compatibility ---------- */

test("Weekly skills work with shared scoring calculations", () => {
  const skill = getSkillById(
    "weekly.technical-execution"
  );

  const statistics = calculateStatistics(
    [1, 2, 2, 3]
  );

  assert.equal(
    scoreForSource(
      skill.source,
      statistics
    ),
    2
  );
});

test("Monthly skills work with shared scoring calculations", () => {
  const skill = getSkillById(
    "monthly.technical.passing"
  );

  const statistics = calculateStatistics(
    [1, 2, 2, 3]
  );

  assert.equal(
    scoreForSource(
      skill.source,
      statistics
    ),
    4
  );
});

test("Notes-only observations do not produce artificial scores", () => {
  const statistics = calculateStatistics([]);

  for (const skill of ALL_SKILLS) {
    assert.equal(
      scoreForSource(
        skill.source,
        statistics
      ),
      null
    );
  }
});

/* ---------- Summary and future AI support ---------- */

test("Skill definition summary is correct", () => {
  const summary =
    getSkillDefinitionSummary();

  assert.equal(
    summary.weeklySections,
    1
  );

  assert.equal(
    summary.monthlySections,
    6
  );

  assert.equal(
    summary.weeklySkills,
    7
  );

  assert.equal(
    summary.monthlySkills,
    46
  );

  assert.equal(
    summary.totalSkills,
    53
  );

  assert.equal(
    summary.descriptions,
    212
  );

  assert.equal(
    summary.notes,
    8
  );
});

test("AI skill summaries contain original scoring descriptions", () => {
  const summary = createSkillSummary(
    "monthly.technical.passing"
  );

  assert.equal(
    summary.id,
    "monthly.technical.passing"
  );

  assert.equal(
    summary.name,
    "Passing"
  );

  assert.equal(
    summary.section,
    "Technical skills"
  );

  assert.equal(
    summary.source,
    "monthly"
  );

  assert.equal(
    summary.scoringDescriptions[3],
    getSkillDescription(
      summary.id,
      3
    )
  );

  assert.equal(
    summary.scoringDescriptions[0],
    getSkillDescription(
      summary.id,
      0
    )
  );
});

test("AI skill summaries preserve additional notes", () => {
  const summary = createSkillSummary(
    "monthly.technical.weak-foot"
  );

  assert.equal(
    summary.note,
    "Score only actions using weak foot."
  );
});

test("AI skill summaries can be serialized as JSON", () => {
  for (const skill of ALL_SKILLS) {
    const summary = createSkillSummary(
      skill.id
    );

    const serialized =
      JSON.stringify(summary);

    const restored =
      JSON.parse(serialized);

    assert.deepEqual(
      restored,
      summary
    );
  }
});