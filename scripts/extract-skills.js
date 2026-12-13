/**
 * Learning4Kids
 * One-time extraction of the original skill definitions.
 *
 * Run:
 * npm run extract:skills
 *
 * This script reads the original guide and dashboard definitions.
 *
 * It does not modify:
 * - public/guide.js
 * - public/app.js
 * - Google Sheets
 * - Browser storage
 *
 * Generated skill IDs must remain stable after extraction.
 */

import {
  readFile,
  writeFile,
  mkdir,
  access,
} from "node:fs/promises";

import assert from "node:assert/strict";

import { fileURLToPath } from "node:url";

import path from "node:path";

const ROOT = fileURLToPath(
  new URL("../", import.meta.url)
);

const GUIDE_FILE = path.join(
  ROOT,
  "public",
  "guide.js"
);

const DASHBOARD_FILE = path.join(
  ROOT,
  "public",
  "app.js"
);

const WEEKLY_OUTPUT = path.join(
  ROOT,
  "shared",
  "skills-weekly.js"
);

const MONTHLY_OUTPUT = path.join(
  ROOT,
  "shared",
  "skills-monthly.js"
);

const FIXTURE_OUTPUT = path.join(
  ROOT,
  "tests",
  "fixtures",
  "skills-original.json"
);

/**
 * Expected original definition counts.
 */
const EXPECTED = {
  weeklySkills: 7,
  monthlySkills: 46,
  totalSkills: 53,
  descriptions: 212,
  notes: 8,
};

/**
 * Permanent weekly skill identifiers.
 *
 * The keys are the original guide names.
 */
const WEEKLY_IDS = {
  "Technical execution": "weekly.technical-execution",

  "Decision-making": "weekly.decision-making",

  "Scanning and awareness":
    "weekly.scanning-awareness",

  "Off-ball movement and support":
    "weekly.off-ball-movement-support",

  "Defending, pressing, and recovery":
    "weekly.defending-pressing-recovery",

  "Mentality and body language":
    "weekly.mentality-body-language",

  "Coachability and listening":
    "weekly.coachability-listening",
};

/**
 * Permanent monthly skill identifiers.
 *
 * Each definition contains:
 *
 * [stable ID, exact dashboard column, optional aliases]
 */
const MONTHLY_MAPPING = {
  "Technical skills": {
    "First touch / ball control": [
      "monthly.technical.first-touch",
      "First touch/ball control",
      [
        "First touch",
        "Ball control",
        "First touch and ball control",
      ],
    ],

    "Passing": [
      "monthly.technical.passing",
      "Passing",
    ],

    "Dribbling / 1v1": [
      "monthly.technical.dribbling",
      "Dribbling/1v1",
      [
        "Dribbling",
        "1v1",
        "Dribbling / 1 vs 1",
      ],
    ],

    "Shooting": [
      "monthly.technical.shooting",
      "Shooting",
    ],

    "Finishing": [
      "monthly.technical.finishing",
      "Finishing",
    ],

    "Weak foot": [
      "monthly.technical.weak-foot",
      "Weak foot",
      [
        "Weaker foot",
      ],
    ],

    "Turns / change direction": [
      "monthly.technical.turns",
      "Turns/change direction",
      [
        "Turns",
        "Change direction",
        "Change of direction",
      ],
    ],

    "Finter / body feints": [
      "monthly.technical.body-feints",
      "Finter/body feints",
      [
        "Finter",
        "Body feints",
      ],
    ],

    "Top før bund": [
      "monthly.technical.top-for-bund",
      "Top før bund",
      [
        "Top-før-bund",
        "Top for bund",
      ],
    ],
  },

  "Boldholder": {
    "Technique": [
      "monthly.boldholder.technique",
      "Technique (boldholder)",
    ],

    "Decision-making": [
      "monthly.boldholder.decision-making",
      "Decision-making (boldholder)",
      [
        "Decision making",
      ],
    ],

    "Scanning": [
      "monthly.boldholder.scanning",
      "Scanning (boldholder)",
    ],

    "Timing": [
      "monthly.boldholder.timing",
      "Timing (boldholder)",
    ],

    "Positioning / body orientation": [
      "monthly.boldholder.body-orientation",
      "Positioning/body orientation (boldholder)",
      [
        "Positioning",
        "Body orientation",
      ],
    ],

    "Pressure handling": [
      "monthly.boldholder.pressure-handling",
      "Pressure handling (boldholder)",
    ],

    "Maskering / disguise": [
      "monthly.boldholder.disguise",
      "Maskering/disguise (boldholder)",
      [
        "Maskering",
        "Disguise",
      ],
    ],
  },

  "Medspiller": {
    "Support position / Positionering": [
      "monthly.medspiller.support-position",
      "Support position (medspiller)",
      [
        "Support position",
        "Positionering",
      ],
    ],

    "Scanning": [
      "monthly.medspiller.scanning",
      "Scanning (medspiller)",
    ],

    "Movement / Bevægelse": [
      "monthly.medspiller.movement",
      "Movement (medspiller)",
      [
        "Movement",
        "Bevægelse",
        "Bevaegelse",
      ],
    ],

    "Timing": [
      "monthly.medspiller.timing",
      "Timing (medspiller)",
    ],

    "Body position / Kropsposition": [
      "monthly.medspiller.body-position",
      "Body position (medspiller)",
      [
        "Body position",
        "Kropsposition",
      ],
    ],

    "Communication": [
      "monthly.medspiller.communication",
      "Communication (Medspiller)",
    ],

    "Forfinteløb": [
      "monthly.medspiller.forfinteloeb",
      "Forfinteløb (medspiller)",
      [
        "Forfinteloeb",
        "Fake run",
      ],
    ],
  },

  "Presspiller": {
    "Press timing": [
      "monthly.presspiller.press-timing",
      "Press timing (presspiller)",
    ],

    "Press angle": [
      "monthly.presspiller.press-angle",
      "Press angle (presspiller)",
    ],

    "Speed intensity": [
      "monthly.presspiller.speed-intensity",
      "Speed intensity (presspiller)",
      [
        "Speed / intensity",
        "Speed and intensity",
      ],
    ],

    "Body position": [
      "monthly.presspiller.body-position",
      "Body position (presspiller)",
    ],

    "Top-før-bund": [
      "monthly.presspiller.top-for-bund",
      "Top-før-bund (presspiller)",
      [
        "Top før bund",
        "Top for bund",
      ],
    ],

    "Reaction after trigger": [
      "monthly.presspiller.reaction-after-trigger",
      "Reaction after trigger (presspiller)",
    ],

    "Discipline": [
      "monthly.presspiller.discipline",
      "Discipline (presspiller)",
    ],

    "Scanning": [
      "monthly.presspiller.scanning",
      "Scanning (presspiller)",
    ],
  },

  "Støttespiller": {
    "Cover position": [
      "monthly.stoettespiller.cover-position",
      "Cover position (Støttespiller)",
    ],

    "Tracking": [
      "monthly.stoettespiller.tracking",
      "Tracking (Støttespiller)",
    ],

    "Distance": [
      "monthly.stoettespiller.distance",
      "Distance (Støttespiller)",
    ],

    "Scanning": [
      "monthly.stoettespiller.scanning",
      "Scanning (Støttespiller)",
    ],

    "Blocking lanes": [
      "monthly.stoettespiller.blocking-lanes",
      "Blocking lanes (Støttespiller)",
    ],

    "Recovery movement": [
      "monthly.stoettespiller.recovery-movement",
      "Recovery movement (Støttespiller)",
    ],

    "Communication": [
      "monthly.stoettespiller.communication",
      "Communication (Støttespiller)",
    ],
  },

  "Mentality": {
    "Confidence / bravery": [
      "monthly.mentality.confidence",
      "Confidence/bravery",
      [
        "Confidence",
        "Bravery",
      ],
    ],

    "Handling mistakes": [
      "monthly.mentality.handling-mistakes",
      "Handling mistakes",
    ],

    "Work rate": [
      "monthly.mentality.work-rate",
      "Work rate",
    ],

    "Concentration": [
      "monthly.mentality.concentration",
      "Concentration",
    ],

    "Coachability / listening": [
      "monthly.mentality.coachability",
      "Coachability/listening",
      [
        "Coachability",
        "Listening",
        "Coachability and listening",
      ],
    ],

    "Teamwork / kindness": [
      "monthly.mentality.teamwork",
      "Teamwork/kindness",
      [
        "Teamwork",
        "Kindness",
      ],
    ],

    "Communication": [
      "monthly.mentality.communication",
      "Communication",
    ],

    "Enjoyment / fun": [
      "monthly.mentality.enjoyment",
      "Enjoyment/fun",
      [
        "Enjoyment",
        "Fun",
      ],
    ],
  },
};

/**
 * Extract an array literal from the original source file.
 *
 * Only the expected data declaration is extracted.
 * The original application code is never executed.
 */
function extractArray(source, variableName) {
  const declaration = new RegExp(
    `\\bconst\\s+${variableName}\\s*=\\s*\\[`
  );

  const match = declaration.exec(source);

  if (!match) {
    throw new Error(
      `Could not find ${variableName}.`
    );
  }

  const start =
    match.index + match[0].length - 1;

  let depth = 0;
  let insideString = false;
  let escaped = false;

  for (let i = start; i < source.length; i++) {
    const character = source[i];

    if (insideString) {
      if (escaped) {
        escaped = false;
        continue;
      }

      if (character === "\\") {
        escaped = true;
        continue;
      }

      if (character === '"') {
        insideString = false;
      }

      continue;
    }

    if (character === '"') {
      insideString = true;
      continue;
    }

    if (character === "[") {
      depth++;
    }

    if (character === "]") {
      depth--;

      if (depth === 0) {
        const literal = source.slice(
          start,
          i + 1
        );

        return parseDataLiteral(
          literal,
          variableName
        );
      }
    }
  }

  throw new Error(
    `Could not find the end of ${variableName}.`
  );
}

/**
 * Convert the original JavaScript data literals into JSON.
 *
 * Supports the original:
 * - Double-quoted strings
 * - Unquoted property names
 * - Trailing commas
 *
 * String contents are preserved exactly.
 */
function parseDataLiteral(literal, variableName) {
  let result = "";

  for (let i = 0; i < literal.length;) {
    const character = literal[i];

    if (character === '"') {
      const start = i;

      i++;

      while (i < literal.length) {
        if (literal[i] === "\\") {
          i += 2;
          continue;
        }

        if (literal[i] === '"') {
          i++;
          break;
        }

        i++;
      }

      result += literal.slice(start, i);

      continue;
    }

    if (/[A-Za-z_$]/.test(character)) {
      const start = i;

      while (
        i < literal.length &&
        /[A-Za-z0-9_$]/.test(literal[i])
      ) {
        i++;
      }

      const key = literal.slice(start, i);

      if (!/^\s*:/.test(literal.slice(i))) {
        throw new Error(
          `Unexpected identifier "${key}" in ${variableName}.`
        );
      }

      result += JSON.stringify(key);

      continue;
    }

    if (character === ",") {
      let next = i + 1;

      while (
        next < literal.length &&
        /\s/.test(literal[next])
      ) {
        next++;
      }

      if (
        literal[next] === "]" ||
        literal[next] === "}"
      ) {
        i++;
        continue;
      }
    }

    result += character;

    i++;
  }

  try {
    return JSON.parse(result);
  } catch (error) {
    throw new Error(
      `Could not parse ${variableName}: ${error.message}`
    );
  }
}

/**
 * Validate an original skill.
 */
function validateOriginalSkill(skill, section) {
  assert.equal(
    typeof skill.name,
    "string",
    `Missing skill name in ${section}.`
  );

  assert.ok(
    skill.name.trim(),
    `Empty skill name in ${section}.`
  );

  assert.ok(
    Array.isArray(skill.levels),
    `Missing scoring levels for ${skill.name}.`
  );

  assert.equal(
    skill.levels.length,
    4,
    `${skill.name} must have four scoring descriptions.`
  );

  for (const description of skill.levels) {
    assert.equal(
      typeof description,
      "string"
    );

    assert.ok(
      description.trim(),
      `Empty description for ${skill.name}.`
    );
  }

  if (skill.note !== undefined) {
    assert.equal(
      typeof skill.note,
      "string"
    );

    assert.ok(
      skill.note.trim()
    );
  }
}

/**
 * Create a new shared skill definition.
 *
 * Original level order:
 * [3 points, 2 points, 1 point, 0 points]
 */
function createDefinition({
  source,
  section,
  skill,
  id,
  dashboardName,
  aliases = [],
}) {
  validateOriginalSkill(
    skill,
    section
  );

  return {
    id,

    source,

    section,

    name: skill.name,

    dashboardName,

    legacyId:
      `${section} · ${skill.name}`,

    aliases: [...new Set(aliases)],

    note: skill.note ?? null,

    levels: [...skill.levels],
  };
}

/**
 * Extract weekly definitions.
 */
function createWeeklyDefinitions(
  original,
  dashboardMetrics
) {
  assert.equal(
    original.length,
    1
  );

  assert.equal(
    original[0].section,
    "Weekly"
  );

  assert.equal(
    original[0].skills.length,
    EXPECTED.weeklySkills
  );

  assert.equal(
    dashboardMetrics.length,
    EXPECTED.weeklySkills
  );

  return original.map((group) => ({
    section: group.section,

    skills: group.skills.map((skill, index) => {
      const id = WEEKLY_IDS[skill.name];

      if (!id) {
        throw new Error(
          `Missing weekly ID for ${skill.name}.`
        );
      }

      assert.equal(
        dashboardMetrics[index],
        skill.name,
        `Weekly dashboard mismatch: ${skill.name}.`
      );

      return createDefinition({
        source: "weekly",

        section: group.section,

        skill,

        id,

        dashboardName:
          dashboardMetrics[index],
      });
    }),
  }));
}

/**
 * Extract monthly definitions.
 */
function createMonthlyDefinitions(
  original,
  dashboardSections
) {
  assert.equal(
    original.length,
    6
  );

  assert.equal(
    dashboardSections.length,
    6
  );

  return original.map((group, sectionIndex) => {
    const mapping =
      MONTHLY_MAPPING[group.section];

    const dashboard =
      dashboardSections[sectionIndex];

    if (!mapping) {
      throw new Error(
        `Missing monthly section mapping: ${group.section}.`
      );
    }

    assert.equal(
      dashboard.title,
      group.section,
      "Monthly section order mismatch."
    );

    assert.equal(
      dashboard.cols.length,
      group.skills.length,
      `Column count mismatch in ${group.section}.`
    );

    assert.equal(
      Object.keys(mapping).length,
      group.skills.length,
      `Mapping count mismatch in ${group.section}.`
    );

    const skills = group.skills.map(
      (skill, skillIndex) => {
        const definition =
          mapping[skill.name];

        if (!definition) {
          throw new Error(
            `Missing mapping: ${group.section} / ${skill.name}.`
          );
        }

        const [
          id,
          dashboardName,
          aliases = [],
        ] = definition;

        assert.equal(
          dashboard.cols[skillIndex],
          dashboardName,
          `Dashboard mismatch: ${group.section} / ${skill.name}.`
        );

        return createDefinition({
          source: "monthly",

          section: group.section,

          skill,

          id,

          dashboardName,

          aliases,
        });
      }
    );

    return {
      section: group.section,
      skills,
    };
  });
}

/**
 * Validate the complete extraction before writing any files.
 */
function validateExtraction(weekly, monthly) {
  const weeklySkills =
    weekly.flatMap((group) => group.skills);

  const monthlySkills =
    monthly.flatMap((group) => group.skills);

  const allSkills = [
    ...weeklySkills,
    ...monthlySkills,
  ];

  assert.equal(
    weeklySkills.length,
    EXPECTED.weeklySkills
  );

  assert.equal(
    monthlySkills.length,
    EXPECTED.monthlySkills
  );

  assert.equal(
    allSkills.length,
    EXPECTED.totalSkills
  );

  const ids = new Set(
    allSkills.map((skill) => skill.id)
  );

  assert.equal(
    ids.size,
    EXPECTED.totalSkills,
    "Duplicate skill IDs detected."
  );

  const legacyIds = new Set(
    allSkills.map((skill) => skill.legacyId)
  );

  assert.equal(
    legacyIds.size,
    EXPECTED.totalSkills,
    "Duplicate legacy IDs detected."
  );

  const descriptions = allSkills.reduce(
    (total, skill) =>
      total + skill.levels.length,
    0
  );

  assert.equal(
    descriptions,
    EXPECTED.descriptions
  );

  const notes = allSkills.filter(
    (skill) => skill.note !== null
  );

  assert.equal(
    notes.length,
    EXPECTED.notes
  );

  for (const skill of allSkills) {
    assert.match(
      skill.id,
      /^(weekly|monthly)\.[a-z0-9-]+(?:\.[a-z0-9-]+)*$/
    );

    assert.ok(
      skill.id.startsWith(
        `${skill.source}.`
      )
    );
  }

  return {
    weekly: weeklySkills.length,

    monthly: monthlySkills.length,

    total: allSkills.length,

    descriptions,

    notes: notes.length,
  };
}

/**
 * Generate a complete standalone ES module.
 */
function generateModule(source, sections) {
  const constant =
    source === "weekly"
      ? "WEEKLY_DEFINITIONS"
      : "MONTHLY_DEFINITIONS";

  const serialized = JSON.stringify(
    sections,
    null,
    2
  );

  return `/**
 * Learning4Kids
 * Shared ${source} skill definitions.
 *
 * Extracted from the original skill guide.
 *
 * Stable skill IDs must not be changed when
 * display names or descriptions are edited.
 *
 * Scoring descriptions are ordered:
 * [3 points, 2 points, 1 point, 0 points]
 *
 * Compatible with Node.js and browser ES modules.
 */

function freezeDefinitions(sections) {
  for (const section of sections) {
    for (const skill of section.skills) {
      Object.freeze(skill.levels);
      Object.freeze(skill.aliases);
      Object.freeze(skill);
    }

    Object.freeze(section.skills);
    Object.freeze(section);
  }

  return Object.freeze(sections);
}

export const ${constant} = freezeDefinitions(
${serialized}
);
`;
}

/**
 * Prevent accidental overwriting of edited definitions.
 */
async function ensureMissing(filename) {
  try {
    await access(filename);
  } catch (error) {
    if (error.code === "ENOENT") {
      return;
    }

    throw error;
  }

  throw new Error(
    `File already exists: ${filename}\n` +
    "Extraction stopped to protect existing definitions."
  );
}

/**
 * Main migration.
 */
async function main() {
  console.log("");
  console.log("Learning4Kids — Skill extraction");
  console.log("--------------------------------");
  console.log("");

  await Promise.all([
    ensureMissing(WEEKLY_OUTPUT),
    ensureMissing(MONTHLY_OUTPUT),
    ensureMissing(FIXTURE_OUTPUT),
  ]);

  const [
    guideSource,
    dashboardSource,
  ] = await Promise.all([
    readFile(GUIDE_FILE, "utf8"),
    readFile(DASHBOARD_FILE, "utf8"),
  ]);

  console.log("Reading original skill guide...");

  const weeklyOriginal = extractArray(
    guideSource,
    "WEEKLY_RUBRIC"
  );

  const monthlyOriginal = extractArray(
    guideSource,
    "MONTHLY_RUBRIC"
  );

  console.log("Reading original dashboard...");

  const weeklyMetrics = extractArray(
    dashboardSource,
    "WEEKLY_METRICS"
  );

  const monthlySections = extractArray(
    dashboardSource,
    "MONTHLY_SECTIONS"
  );

  console.log("Creating permanent skill IDs...");

  const weekly = createWeeklyDefinitions(
    weeklyOriginal,
    weeklyMetrics
  );

  const monthly = createMonthlyDefinitions(
    monthlyOriginal,
    monthlySections
  );

  console.log("Validating extracted definitions...");

  const totals = validateExtraction(
    weekly,
    monthly
  );

  /**
   * Independent historical reference.
   *
   * The tests compare the shared definitions against
   * these original guide and dashboard structures.
   */
  const fixture = {
    version: "1.0.0",

    weekly: weeklyOriginal,

    monthly: monthlyOriginal,

    weeklyMetrics,

    monthlySections,

    stableIds: [
      ...weekly,
      ...monthly,
    ].flatMap((group) =>
      group.skills.map((skill) => ({
        id: skill.id,
        legacyId: skill.legacyId,
      }))
    ),
  };

  await mkdir(
    path.dirname(WEEKLY_OUTPUT),
    { recursive: true }
  );

  await mkdir(
    path.dirname(FIXTURE_OUTPUT),
    { recursive: true }
  );

  await writeFile(
    WEEKLY_OUTPUT,
    generateModule("weekly", weekly),
    {
      encoding: "utf8",
      flag: "wx",
    }
  );

  await writeFile(
    MONTHLY_OUTPUT,
    generateModule("monthly", monthly),
    {
      encoding: "utf8",
      flag: "wx",
    }
  );

  await writeFile(
    FIXTURE_OUTPUT,
    JSON.stringify(fixture, null, 2) + "\n",
    {
      encoding: "utf8",
      flag: "wx",
    }
  );

  console.log("");
  console.log("Extraction completed successfully.");
  console.log("");

  console.table(totals);

  console.log("");
  console.log("Created:");
  console.log("  shared/skills-weekly.js");
  console.log("  shared/skills-monthly.js");
  console.log("  tests/fixtures/skills-original.json");
  console.log("");

  console.log("Next command:");
  console.log("  npm test");
  console.log("");
}

main().catch((error) => {
  console.error("");
  console.error("Skill extraction failed.");
  console.error(error);
  console.error("");

  process.exitCode = 1;
});