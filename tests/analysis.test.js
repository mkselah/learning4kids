import test from "node:test";

import assert from "node:assert/strict";

import {
  createSession,
  updateSession,
  finishSession,
  createObservationId,
} from "../shared/session.js";

import {
  getSkillDescription,
} from "../shared/skills.js";

import {
  ANALYSIS_SCHEMA,
  createAnalysisRequest,
  calculateUsage,
  parseAnalysisResponse,
  analysisInstructions,
} from "../lib/analysis.js";

import {
  ANALYSIS_PERIODS,
  normalizeAnalysisOptions,
  selectAnalysisPeriod,
  buildAnalysisInput,
  summarizeSkills,
  compareSkills,
  historicalCounts,
  shiftDays,
  shiftMonths,
  seasonStart,
  sessionContentHash,
} from "../lib/analysis-data.js";

import {
  AI_ANALYSIS_HEADER,
  validateAnalysisTables,
  createAnalysisRow,
  analysisUsageTotals,
} from "../lib/analysis-store.js";

import {
  findPreviousRecommendation,
} from "../lib/session-analysis.js";

const TODAY = "2026-05-10";

const PASSING = "monthly.technical.passing";

const WEEKLY = "weekly.decision-making";

/* ---------- Helpers ---------- */

function observation(
  skillId = PASSING,
  taps = [0, 1, 2, 3],
  notes = "Good movement."
) {
  return {
    observationId: createObservationId(),

    source: skillId.startsWith("weekly.")
      ? "weekly"
      : "monthly",

    skillId,

    taps,

    notes,
  };
}

function session(
  date = TODAY,
  observations = [observation()],
  information = {}
) {
  const original = createSession({
    date,

    type: "Match",

    opponentLevel: "A",

    ...information,
  });

  const updated = updateSession(
    original,
    {
      expectedRevision: 0,

      information: original.information,

      observations,

      deletedObservationIds: [],
    }
  );

  return finishSession(updated);
}

function options(overrides = {}) {
  return normalizeAnalysisOptions({
    source: "combined",

    period: "last5",

    language: "en",

    compare: true,

    ...overrides,
  });
}

function sessions(count = 25) {
  return Array.from(
    { length: count },

    (_, index) =>
      session(
        shiftDays(TODAY, -index)
      )
  );
}

function mockAnalysis() {
  const focus = {
    area: "Passing",
    why: "Recorded passing actions.",
    ideas: "Practice short passes.",
  };

  return {
    summary: "A useful session.",

    strengths: ["Good passing."],

    weaknesses: ["Observe scanning."],

    main_focus: focus,

    secondary_focus: focus,

    evidence: [],

    coverage: "Limited observations.",

    technicalAnalysis: "Passing was observed.",

    tacticalAnalysis: "Insufficient data.",

    mentalityAnalysis: "Insufficient data.",

    historicalComparison: "Insufficient data.",

    trainingVsMatch: "Insufficient data.",

    opponentComparison: "Insufficient data.",

    developmentPriorities: [],

    exercises: [],

    nextSession: [],

    childFeedback: "Keep trying!",

    recommendationFollowUp: [],

    limitations: [],
  };
}

function responseFor(analysis) {
  return {
    status: "completed",

    output: [
      {
        type: "message",

        content: [
          {
            type: "output_text",

            text: JSON.stringify(analysis),
          },
        ],
      },
    ],
  };
}

/* ---------- Configuration ---------- */

test("All 10 analysis periods exist", () => {
  assert.equal(ANALYSIS_PERIODS.length, 10);
});

test("AI spreadsheet configuration is valid", () => {
  assert.equal(validateAnalysisTables(), true);
});

test("AI analysis has 22 spreadsheet columns", () => {
  assert.equal(AI_ANALYSIS_HEADER.length, 22);
});

test("AI spreadsheet headers are unique", () => {
  assert.equal(
    new Set(AI_ANALYSIS_HEADER).size,
    AI_ANALYSIS_HEADER.length
  );
});

/* ---------- Date calculations ---------- */

test("Day subtraction crosses year boundaries", () => {
  assert.equal(
    shiftDays("2026-01-01", -1),
    "2025-12-31"
  );
});

test("Month subtraction handles shorter months", () => {
  assert.equal(
    shiftMonths("2026-08-31", -6),
    "2026-02-28"
  );
});

test("Month subtraction handles leap years", () => {
  assert.equal(
    shiftMonths("2024-08-31", -6),
    "2024-02-29"
  );
});

test("Season beginning in July handles January", () => {
  assert.equal(
    seasonStart("2026-01-01", 7),
    "2025-07-01"
  );
});

test("Season beginning in July handles August", () => {
  assert.equal(
    seasonStart("2026-08-01", 7),
    "2026-07-01"
  );
});

/* ---------- Period selection ---------- */

for (const count of [3, 5, 10]) {
  test(`Last ${count} sessions`, () => {
    const result = selectAnalysisPeriod(
      sessions(),

      options({
        period: `last${count}`,
      }),

      TODAY
    );

    assert.equal(result.current.length, count);

    assert.equal(result.previous.length, count);

    assert.equal(
      result.current[0].information.date,
      TODAY
    );
  });
}

for (const count of [7, 30, 90]) {
  test(`Last ${count} days`, () => {
    const result = selectAnalysisPeriod(
      sessions(190),

      options({
        period: `days${count}`,
      }),

      TODAY
    );

    assert.equal(result.current.length, count);

    assert.equal(result.previous.length, count);
  });
}

test("Single-session analysis selects exact session ID", () => {
  const first = session();

  const second = session();

  const result = selectAnalysisPeriod(
    [first, second],

    options({
      period: "single",
      sessionId: second.sessionId,
    }),

    TODAY
  );

  assert.equal(result.current.length, 1);

  assert.equal(
    result.current[0].sessionId,
    second.sessionId
  );
});

test("Custom period includes both boundaries", () => {
  const result = selectAnalysisPeriod(
    sessions(),

    options({
      period: "custom",

      from: "2026-05-01",

      to: "2026-05-05",
    }),

    TODAY
  );

  assert.equal(result.current.length, 5);
});

test("Last six months selects the expected start date", () => {
  const result = selectAnalysisPeriod(
    sessions(),

    options({
      period: "months6",
    }),

    TODAY
  );

  assert.equal(result.from, "2025-11-10");
});

test("Season selection uses configured season start", () => {
  const result = selectAnalysisPeriod(
    sessions(),

    options({
      period: "season",
    }),

    TODAY
  );

  assert.equal(
    result.from,
    seasonStart(TODAY)
  );
});

test("Invalid period is rejected", () => {
  assert.throws(
    () => options({ period: "invalid" })
  );
});

test("Invalid language is rejected", () => {
  assert.throws(
    () => options({ language: "invalid" })
  );
});

test("Invalid assessment is rejected", () => {
  assert.throws(
    () => options({ source: "constructor" })
  );
});

test("Invalid custom range is rejected", () => {
  assert.throws(
    () => options({
      period: "custom",

      from: "2026-05-20",

      to: "2026-05-01",
    })
  );
});

test("Empty selections return 404", () => {
  assert.throws(
    () => selectAnalysisPeriod(
      [],
      options(),
      TODAY
    ),

    (error) => error.status === 404
  );
});

/* ---------- Scoring ---------- */

test("Monthly scores use the original scale", () => {
  const result = summarizeSkills([
    session(),
  ]);

  assert.equal(result[0].score, 3);

  assert.equal(result[0].percentage, 50);
});

test("Weekly scores use the 0–3 average", () => {
  const result = summarizeSkills([
    session(
      TODAY,
      [observation(WEEKLY, [3, 1])]
    ),
  ]);

  assert.equal(result[0].score, 2);
});

test("Weekly and monthly remain separate", () => {
  const result = summarizeSkills([
    session(
      TODAY,

      [
        observation(PASSING, [3]),
        observation(WEEKLY, [0]),
      ]
    ),
  ]);

  assert.equal(result.length, 2);

  assert.equal(
    result.find(
      (item) => item.source === "weekly"
    ).score,

    0
  );

  assert.equal(
    result.find(
      (item) => item.source === "monthly"
    ).score,

    5
  );
});

test("Notes-only observations have no score", () => {
  const result = summarizeSkills([
    session(
      TODAY,
      [observation(PASSING, [], "Good effort.")]
    ),
  ]);

  assert.equal(result[0].score, null);

  assert.equal(result[0].percentage, null);

  assert.equal(result[0].actions, 0);
});

test("A recorded zero stays zero", () => {
  const result = summarizeSkills([
    session(
      TODAY,
      [observation(WEEKLY, [0])]
    ),
  ]);

  assert.equal(result[0].score, 0);

  assert.equal(result[0].percentage, 0);
});

test("Distribution order remains 0, 1, 2, 3", () => {
  const result = summarizeSkills([
    session(
      TODAY,

      [
        observation(
          PASSING,
          [0, 1, 1, 2, 2, 2, 3]
        ),
      ]
    ),
  ]);

  assert.deepEqual(
    result[0].counts0to3,
    [1, 2, 3, 1]
  );
});

test("Action aggregation weights individual actions", () => {
  const result = summarizeSkills([
    session(
      TODAY,
      [observation(PASSING, [3])]
    ),

    session(
      "2026-05-09",
      [observation(PASSING, [0, 0, 0])]
    ),
  ]);

  assert.equal(result[0].percentage, 25);
});

test("Limited samples do not produce confident trends", () => {
  const current = summarizeSkills([
    session(TODAY, [observation(PASSING, [3])]),
  ]);

  const previous = summarizeSkills([
    session(TODAY, [observation(PASSING, [0])]),
  ]);

  const comparison = compareSkills(
    current,
    previous
  );

  assert.equal(
    comparison[0].trend,
    "Not enough observations"
  );
});

/* ---------- AI evidence ---------- */

test("Original scoring descriptions are included", () => {
  const result = buildAnalysisInput(
    [session()],
    options(),
    null,
    TODAY
  );

  const definition =
    result.input.skillDefinitions[0];

  assert.equal(
    definition.scoringDescriptions[3],

    getSkillDescription(PASSING, 3)
  );
});

test("Session context includes opponent level", () => {
  const result = buildAnalysisInput(
    [session()],
    options(),
    null,
    TODAY
  );

  assert.equal(
    result.input.current.sessions[0]
      .information.opponentLevel,

    "A"
  );
});

test("Training and matches have separate groups", () => {
  const result = buildAnalysisInput(
    [
      session(),

      session(
        "2026-05-09",
        [observation()],
        { type: "Training" }
      ),
    ],

    options(),

    null,

    TODAY
  );

  assert.equal(
    result.input.trainingAndMatches.length,
    2
  );
});

test("Opponent levels are separated", () => {
  const result = buildAnalysisInput(
    [
      session(),

      session(
        "2026-05-09",
        [observation()],
        { opponentLevel: "B" }
      ),
    ],

    options(),

    null,

    TODAY
  );

  assert.equal(
    result.input.opponentLevels.length,
    2
  );
});

test("Weekly filter excludes monthly observations", () => {
  const result = buildAnalysisInput(
    [
      session(
        TODAY,

        [
          observation(PASSING),
          observation(WEEKLY),
        ]
      ),
    ],

    options({ source: "weekly" }),

    null,

    TODAY
  );

  assert.equal(
    result.input.current.skills.length,
    1
  );

  assert.equal(
    result.input.current.skills[0].skillId,
    WEEKLY
  );
});

test("Disabled historical comparison excludes earlier sessions", () => {
  const result = buildAnalysisInput(
    sessions(),

    options({ compare: false }),

    null,

    TODAY
  );

  assert.equal(
    result.input.historicalComparison.previousSkills.length,

    0
  );
});

test("Dedicated sensitive fields are excluded", () => {
  const original = session(
    TODAY,

    [observation()],

    {
      title: "PRIVATE_TITLE",
      location: "PRIVATE_LOCATION",
      opponent: "PRIVATE_OPPONENT",
      videoUrl: "https://example.com/secret",
    }
  );

  const result = buildAnalysisInput(
    [original],
    options(),
    null,
    TODAY
  );

  const text = JSON.stringify(result.input);

  assert.ok(!text.includes("PRIVATE_TITLE"));

  assert.ok(!text.includes("PRIVATE_LOCATION"));

  assert.ok(!text.includes("PRIVATE_OPPONENT"));

  assert.ok(!text.includes("example.com/secret"));
});

test("Disabling notes excludes written reflections", () => {
  const original = session(
    TODAY,

    [
      observation(
        PASSING,
        [3],
        "PRIVATE_OBSERVATION"
      ),
    ],

    {
      playerReflection: "PRIVATE_REFLECTION",

      sessionNotes: "PRIVATE_SESSION",
    }
  );

  const result = buildAnalysisInput(
    [original],

    options({ includeNotes: false }),

    null,

    TODAY
  );

  const text = JSON.stringify(result.input);

  assert.ok(!text.includes("PRIVATE_OBSERVATION"));

  assert.ok(!text.includes("PRIVATE_REFLECTION"));

  assert.ok(!text.includes("PRIVATE_SESSION"));
});

/* ---------- Historical records ---------- */

test("Historical tap strings are reconstructed", () => {
  const counts = historicalCounts({
    taps: "3 2 1 0",

    actions: 4,

    points: 6,
  });

  assert.deepEqual(counts, [1, 1, 1, 1]);
});

test("Historical zero-point string is valid", () => {
  const counts = historicalCounts({
    taps: "0",

    actions: 1,

    points: 0,
  });

  assert.deepEqual(counts, [1, 0, 0, 0]);
});

test("Historical count columns are supported", () => {
  const counts = historicalCounts({
    counts: [1, 2, 3, 4],

    actions: 10,

    points: 20,
  });

  assert.deepEqual(counts, [1, 2, 3, 4]);
});

test("Inconsistent historical totals are not trusted", () => {
  const counts = historicalCounts({
    taps: "3 3",

    actions: 2,

    points: 0,
  });

  assert.equal(counts, null);
});

/* ---------- Outdated detection ---------- */

test("Changing notes changes the content hash", () => {
  const original = session();

  const changed = structuredClone(original);

  changed.observations[0].notes = "Changed.";

  assert.notEqual(
    sessionContentHash(original),

    sessionContentHash(changed)
  );
});

test("Revision-only changes do not change content", () => {
  const original = session();

  const changed = {
    ...original,
    revision: original.revision + 1,
  };

  assert.equal(
    sessionContentHash(original),

    sessionContentHash(changed)
  );
});

test("Analysis language changes the content hash", () => {
  const original = session();

  const first = buildAnalysisInput(
    [original],
    options({ language: "en" }),
    null,
    TODAY
  );

  const second = buildAnalysisInput(
    [original],
    options({ language: "da" }),
    null,
    TODAY
  );

  assert.notEqual(
    first.contentHash,
    second.contentHash
  );
});

test("Changing action counts invalidates the report", () => {
  const original = session();

  const changed = structuredClone(original);

  changed.observations[0].taps = [3, 3, 3];

  const first = buildAnalysisInput(
    [original],
    options(),
    null,
    TODAY
  );

  const second = buildAnalysisInput(
    [changed],
    options(),
    null,
    TODAY
  );

  assert.notEqual(
    first.contentHash,
    second.contentHash
  );
});

/* ---------- OpenAI ---------- */

test("OpenAI uses strict structured JSON", () => {
  const request = createAnalysisRequest(
    { example: true },
    "en"
  );

  assert.equal(
    request.text.format.type,
    "json_schema"
  );

  assert.equal(request.text.format.strict, true);

  assert.equal(request.store, false);

  assert.equal(
    request.text.format.schema,
    ANALYSIS_SCHEMA
  );
});

test("Danish instructions are supported", () => {
  assert.match(
    analysisInstructions("da"),
    /Danish/
  );
});

test("English instructions are supported", () => {
  assert.match(
    analysisInstructions("en"),
    /English/
  );
});

test("Valid OpenAI responses are parsed", () => {
  const analysis = mockAnalysis();

  const result = parseAnalysisResponse(
    responseFor(analysis)
  );

  assert.deepEqual(result, analysis);
});

test("Incomplete OpenAI responses are rejected", () => {
  assert.throws(
    () => parseAnalysisResponse({
      status: "incomplete",

      output: [],
    })
  );
});

test("Missing structured fields are rejected", () => {
  assert.throws(
    () => parseAnalysisResponse(
      responseFor({
        summary: "Only a summary.",
      })
    )
  );
});

test("OpenAI refusals are handled", () => {
  assert.throws(
    () => parseAnalysisResponse({
      status: "completed",

      output: [
        {
          type: "message",

          content: [
            {
              type: "refusal",

              refusal: "Unable to respond.",
            },
          ],
        },
      ],
    }),

    (error) => error.status === 422
  );
});

/* ---------- Costs ---------- */

test("Token usage calculates input and output cost", () => {
  const result = calculateUsage(
    {
      input_tokens: 1000000,

      output_tokens: 1000000,
    },

    {
      input: 0.4,

      cachedInput: 0.1,

      output: 1.6,
    }
  );

  assert.equal(result.estimatedCostUSD, 2);

  assert.equal(result.totalTokens, 2000000);
});

test("Cached tokens are not charged twice", () => {
  const result = calculateUsage(
    {
      input_tokens: 1000000,

      input_tokens_details: {
        cached_tokens: 500000,
      },

      output_tokens: 0,
    },

    {
      input: 0.4,

      cachedInput: 0.1,

      output: 1.6,
    }
  );

  assert.equal(result.estimatedCostUSD, 0.25);
});

test("Missing pricing does not invent zero cost", () => {
  const result = calculateUsage(
    {
      input_tokens: 100,

      output_tokens: 50,
    },

    {
      input: null,

      cachedInput: null,

      output: null,
    }
  );

  assert.equal(result.estimatedCostUSD, null);
});

test("Missing API usage stays unknown", () => {
  const result = calculateUsage(null);

  assert.equal(result.totalTokens, null);

  assert.equal(result.estimatedCostUSD, null);
});

test("Usage totals include all saved requests", () => {
  const result = analysisUsageTotals([
    {
      status: "completed",

      usage: {
        inputTokens: 100,
        outputTokens: 50,
        totalTokens: 150,
        estimatedCostUSD: 0.01,
      },
    },

    {
      status: "failed",

      usage: {
        inputTokens: 50,
        outputTokens: 10,
        totalTokens: 60,
        estimatedCostUSD: 0.02,
      },
    },
  ]);

  assert.equal(result.requests, 2);

  assert.equal(result.completed, 1);

  assert.equal(result.failed, 1);

  assert.equal(result.totalTokens, 210);

  assert.equal(result.estimatedCostUSD, 0.03);
});

/* ---------- Version history ---------- */

test("Analysis rows preserve their version", () => {
  const record = {
    analysisId: "ana_test",

    scopeHash: "a".repeat(64),

    version: 3,

    analyzedAt: new Date().toISOString(),

    options: options(),

    from: TODAY,

    to: TODAY,

    sessionCount: 1,

    observationCount: 5,

    provider: "OpenAI",

    model: "test-model",

    contentHash: "b".repeat(64),

    analysis: mockAnalysis(),

    usage: {
      inputTokens: 500,

      cachedInputTokens: 0,

      outputTokens: 100,

      totalTokens: 600,

      estimatedCostUSD: 0.001,
    },
  };

  const row = createAnalysisRow(record);

  assert.equal(
    row.length,
    AI_ANALYSIS_HEADER.length
  );

  assert.equal(row[2], 3);

  assert.equal(row[16], 0);

  assert.deepEqual(
    JSON.parse(row[21]),
    record
  );
});

/* ---------- Recommendation follow-up ---------- */

test("Follow-up selects an earlier completed report", () => {
  const records = [
    {
      status: "completed",

      analysisId: "earlier",

      from: "2026-04-01",

      to: "2026-04-30",

      options: options(),

      analysis: mockAnalysis(),
    },
  ];

  const result = findPreviousRecommendation(
    records,

    options({ followUp: true }),

    "2026-05-01"
  );

  assert.equal(result.analysisId, "earlier");
});

test("Overlapping reports are not used as earlier recommendations", () => {
  const result = findPreviousRecommendation(
    [
      {
        status: "completed",

        from: "2026-05-01",

        to: "2026-05-10",

        options: options(),

        analysis: mockAnalysis(),
      },
    ],

    options({ followUp: true }),

    "2026-05-05"
  );

  assert.equal(result, null);
});

test("Disabled follow-up includes no recommendation", () => {
  assert.equal(
    findPreviousRecommendation(
      [],
      options({ followUp: false }),
      TODAY
    ),

    null
  );
});
