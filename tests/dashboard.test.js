import test from "node:test";

import assert from "node:assert/strict";

import {
  prepareFormReviews,
  dashboardDate,
  dashboardShiftDays,
  filterDashboardData,
  dashboardStatistics,
  dashboardOverview,
  dashboardSkills,
  dashboardSeries,
  dashboardHeatmap,
  dashboardHalves,
  compareDashboardGroups,
  formTrend,
  observationTrend,
  normalizeEventType,
  eventCategory,
} from "../shared/dashboard.js";

import {
  dashboardLivePeriods,
  dashboardSavedSessions,
  dashboardHistoricalSessions,
} from "../lib/dashboard.js";

import {
  createSession,
  createObservationId,
  updateSession,
  finishSession,
} from "../shared/session.js";

const PASSING =
  "monthly.technical.passing";

const WEEKLY =
  "weekly.decision-making";

function observation(
  date,
  counts,
  overrides = {}
) {
  return {
    source: "monthly",

    date,

    skillId: PASSING,

    skill: "Passing",

    section: "Technical skills",

    type: "Match",

    sessionId: `session:${date}`,

    verified: true,

    historical: false,

    counts,

    notes: "",

    position: "Midfielder",

    opponentLevel: "A",

    firstHalf: [0, 0, 0, 0],

    secondHalf: [0, 0, 0, 0],

    ...overrides,
  };
}

function review(date, value, overrides = {}) {
  return {
    source: "monthly",

    date,

    type: "Match",

    opponentLevel: "A",

    position: "Midfielder",

    ratings: {
      [PASSING]: value,
    },

    notes: {},

    ...overrides,
  };
}

function session(date, items, overrides = {}) {
  return {
    sessionId: `session:${date}`,

    status: "finished",

    date,

    type: "Match",

    position: "Midfielder",

    opponentLevel: "A",

    historical: false,

    observations: items,

    ...overrides,
  };
}

function dashboard() {
  const first = observation(
    "2026-05-01",
    [3, 0, 0, 1]
  );

  const second = observation(
    "2026-05-02",
    [0, 0, 0, 6]
  );

  return {
    source: "monthly",

    reviews: [
      review("2026-05-01", 5),

      review("2026-05-02", 3),
    ],

    observations: [
      first,
      second,
    ],

    sessions: [
      session(first.date, [first]),

      session(second.date, [second]),
    ],
  };
}

/* ---------- Dates ---------- */

test("Dashboard reads ISO dates", () => {
  assert.equal(
    dashboardDate("2026-05-10 15:00"),
    "2026-05-10"
  );
});

test("Dashboard reads American dates", () => {
  assert.equal(
    dashboardDate("5/10/2026"),
    "2026-05-10"
  );
});

test("Dashboard reads European dates", () => {
  assert.equal(
    dashboardDate("10-05-2026"),
    "2026-05-10"
  );
});

test("Impossible dashboard dates are rejected", () => {
  assert.equal(
    dashboardDate("2026-02-30"),
    null
  );
});

test("Dashboard day shifting handles year boundaries", () => {
  assert.equal(
    dashboardShiftDays("2026-01-01", -1),
    "2025-12-31"
  );
});

/* ---------- Google Forms ---------- */

test("Form reviews use dashboard column mappings", () => {
  const result = prepareFormReviews(
    {
      columns: [
        {
          name: "Date of event",
          type: "date",
        },

        {
          name: "Passing",
          type: "number",
        },
      ],

      rows: [
        ["2026-05-10", 4],
      ],
    },

    "monthly"
  );

  assert.equal(
    result.reviews[0].ratings[PASSING],
    4
  );
});

test("Ambiguous skill names use the correct form mapping", () => {
  const result = prepareFormReviews(
    {
      columns: [
        {
          name: "Timestamp",
          type: "date",
        },

        {
          name: "Communication",
          type: "number",
        },

        {
          name: "Communication (Medspiller)",
          type: "number",
        },
      ],

      rows: [
        ["2026-05-10", 5, 2],
      ],
    },

    "monthly"
  );

  const ratings = result.reviews[0].ratings;

  assert.equal(
    ratings["monthly.mentality.communication"],
    5
  );

  assert.equal(
    ratings["monthly.medspiller.communication"],
    2
  );
});

test("Missing form ratings are not zero", () => {
  const result = prepareFormReviews(
    {
      columns: [
        {
          name: "Passing",
          type: "number",
        },
      ],

      rows: [
        [null],
      ],
    },

    "monthly"
  );

  assert.equal(
    result.reviews[0].ratings[PASSING],
    undefined
  );
});

test("Out-of-scale form ratings are ignored", () => {
  const result = prepareFormReviews(
    {
      columns: [
        {
          name: "Passing",
          type: "number",
        },
      ],

      rows: [
        [8],
      ],
    },

    "monthly"
  );

  assert.equal(
    result.reviews[0].ratings[PASSING],
    undefined
  );
});

/* ---------- Filters ---------- */

test("Date filters include both boundaries", () => {
  const result = filterDashboardData(
    dashboard(),

    {
      source: "monthly",

      from: "2026-05-01",

      to: "2026-05-02",
    }
  );

  assert.equal(result.reviews.length, 2);

  assert.equal(result.sessions.length, 2);
});

test("Date filtering excludes earlier records", () => {
  const result = filterDashboardData(
    dashboard(),

    {
      source: "monthly",

      from: "2026-05-02",
    }
  );

  assert.equal(result.reviews.length, 1);

  assert.equal(result.sessions.length, 1);
});

test("Invalid date ranges are rejected", () => {
  assert.throws(
    () => filterDashboardData(
      dashboard(),

      {
        source: "monthly",

        from: "2026-05-03",

        to: "2026-05-01",
      }
    )
  );
});

test("Forms-only mode excludes observations", () => {
  const result = filterDashboardData(
    dashboard(),

    {
      source: "monthly",

      mode: "forms",
    }
  );

  assert.equal(result.sessions.length, 0);

  assert.equal(result.observations.length, 0);

  assert.equal(result.reviews.length, 2);
});

test("Observations-only mode excludes forms", () => {
  const result = filterDashboardData(
    dashboard(),

    {
      source: "monthly",

      mode: "observations",
    }
  );

  assert.equal(result.reviews.length, 0);

  assert.equal(result.observations.length, 2);
});

test("Position filters are supported", () => {
  const result = filterDashboardData(
    dashboard(),

    {
      source: "monthly",

      position: "Striker",
    }
  );

  assert.equal(result.observations.length, 0);

  assert.equal(result.reviews.length, 0);
});

test("Opponent-level filters are supported", () => {
  const result = filterDashboardData(
    dashboard(),

    {
      source: "monthly",

      opponentLevel: "A",
    }
  );

  assert.equal(result.observations.length, 2);
});

test("Cross-source skill filters are rejected", () => {
  assert.throws(
    () => filterDashboardData(
      dashboard(),

      {
        source: "monthly",

        skillId: WEEKLY,
      }
    )
  );
});

test("Active sessions are excluded", () => {
  const data = dashboard();

  data.sessions[0].status = "active";

  const result = filterDashboardData(
    data,

    {
      source: "monthly",
    }
  );

  assert.equal(result.sessions.length, 1);
});

test("Deleted sessions are excluded", () => {
  const data = dashboard();

  data.sessions[0].deletedAt =
    new Date().toISOString();

  const result = filterDashboardData(
    data,

    {
      source: "monthly",
    }
  );

  assert.equal(result.sessions.length, 1);
});

test("Deleted observations are excluded", () => {
  const data = dashboard();

  data.sessions[0].observations[0].deletedAt =
    new Date().toISOString();

  const result = filterDashboardData(
    data,

    {
      source: "monthly",
    }
  );

  assert.equal(result.observations.length, 1);
});

/* ---------- Scoring ---------- */

test("Calculated results are action weighted", () => {
  const result = dashboardStatistics([
    observation(
      "2026-05-01",
      [0, 0, 0, 1]
    ),

    observation(
      "2026-05-02",
      [3, 0, 0, 0]
    ),
  ]);

  assert.equal(result.actions, 4);

  assert.equal(result.percentage, 25);
});

test("Form ratings and calculated results remain separate", () => {
  const result = dashboardOverview(
    dashboard()
  );

  assert.equal(result.formRating, 4);

  assert.equal(
    result.statistics.percentage,
    70
  );

  assert.equal(result.calculatedRating, 4);

  assert.equal(
    Object.hasOwn(result, "combinedRating"),
    false
  );
});

test("Different form and calculated ratings are not averaged", () => {
  const data = dashboard();

  data.observations = [
    observation(
      "2026-05-01",
      [10, 0, 0, 0]
    ),
  ];

  const result = dashboardOverview(data);

  assert.equal(result.formRating, 4);

  assert.equal(result.calculatedRating, 1);
});

test("Recorded zero-point actions remain zero", () => {
  const result = dashboardStatistics([
    observation(
      "2026-05-01",
      [10, 0, 0, 0]
    ),
  ]);

  assert.equal(result.percentage, 0);

  assert.equal(result.actions, 10);
});

test("Notes-only observations have no percentage", () => {
  const result = dashboardStatistics([
    observation(
      "2026-05-01",
      [0, 0, 0, 0],
      {
        notes: "Good concentration.",
      }
    ),
  ]);

  assert.equal(result.actions, 0);

  assert.equal(result.percentage, null);
});

test("Unverified historical records do not affect scores", () => {
  const result = dashboardStatistics([
    observation(
      "2026-05-01",
      [0, 0, 0, 100],
      {
        verified: false,
      }
    ),

    observation(
      "2026-05-02",
      [1, 0, 0, 0]
    ),
  ]);

  assert.equal(result.actions, 1);

  assert.equal(result.percentage, 0);
});

test("All 46 monthly skills are available", () => {
  const result = dashboardSkills(
    dashboard()
  );

  assert.equal(result.length, 46);
});

test("Action distribution is preserved", () => {
  const result = dashboardStatistics([
    observation(
      "2026-05-01",
      [1, 2, 3, 4]
    ),
  ]);

  assert.deepEqual(
    result.counts,
    [1, 2, 3, 4]
  );

  assert.equal(result.highQualityRate, 40);
});

/* ---------- Trends ---------- */

test("Small observation samples have no trend", () => {
  const result = observationTrend([
    observation(
      "2026-05-01",
      [1, 0, 0, 0]
    ),

    observation(
      "2026-05-02",
      [0, 0, 0, 1]
    ),
  ]);

  assert.equal(
    result.id,
    "insufficient"
  );
});

test("Observation trends compare separate date windows", () => {
  const items = [];

  for (let day = 1; day <= 6; day++) {
    items.push(
      observation(
        `2026-05-0${day}`,

        day <= 3
          ? [10, 0, 0, 0]
          : [0, 0, 0, 10]
      )
    );
  }

  const result = observationTrend(
    items,
    3
  );

  assert.equal(
    result.id,
    "strong-improvement"
  );

  assert.equal(result.difference, 100);
});

test("Form trends require enough reviews", () => {
  const result = formTrend([
    review("2026-05-01", 1),

    review("2026-05-02", 5),
  ]);

  assert.equal(
    result.id,
    "insufficient"
  );
});

test("Form trends use rating thresholds", () => {
  const items = [];

  for (let day = 1; day <= 6; day++) {
    items.push(
      review(
        `2026-05-0${day}`,

        day <= 3 ? 3 : 4
      )
    );
  }

  const result = formTrend(
    items,
    PASSING,
    3
  );

  assert.equal(
    result.id,
    "strong-improvement"
  );
});

/* ---------- Moving averages ---------- */

test("Moving average requires a full window", () => {
  const data = dashboard();

  data.reviews = [
    review("2026-05-01", 1),

    review("2026-05-02", 2),

    review("2026-05-03", 3),
  ];

  const result = dashboardSeries(
    data,
    PASSING,
    3
  );

  assert.deepEqual(
    result.formMoving,
    [null, null, 2]
  );
});

test("Form-only dates do not interrupt observation averages", () => {
  const data = dashboard();

  data.reviews = [
    review("2026-05-02", 5),
  ];

  data.observations = [
    observation(
      "2026-05-01",
      [1, 0, 0, 0]
    ),

    observation(
      "2026-05-03",
      [0, 0, 0, 1]
    ),

    observation(
      "2026-05-04",
      [1, 0, 0, 1]
    ),
  ];

  const result = dashboardSeries(
    data,
    PASSING,
    3
  );

  assert.equal(
    result.percentageMoving.at(-1),
    50
  );
});

test("Raw percentage series keeps the underlying precision", () => {
  const data = dashboard();

  data.observations = [
    observation(
      "2026-05-01",
      [0, 1, 0, 0]
    ),
  ];

  const result = dashboardSeries(
    data,
    PASSING,
    3
  );

  assert.equal(
    result.percentage[0],
    100 / 3
  );
});

/* ---------- Context ---------- */

test("Training categories are normalized", () => {
  assert.equal(
    eventCategory("Individual training"),
    "Training"
  );

  assert.equal(
    eventCategory("Tournament"),
    "Match"
  );

  assert.equal(
    normalizeEventType("Freeplay"),
    "Free play"
  );
});

test("Training and matches remain separate", () => {
  const data = dashboard();

  data.observations[0].type = "Training";

  const groups = compareDashboardGroups(
    data,
    "category"
  );

  assert.equal(groups.length, 2);
});

test("Opponent levels remain separate", () => {
  const data = dashboard();

  data.observations[0].opponentLevel = "B";

  const groups = compareDashboardGroups(
    data,
    "opponentLevel"
  );

  assert.equal(groups.length, 2);
});

test("Playing positions remain separate", () => {
  const data = dashboard();

  data.observations[0].position = "Striker";

  const groups = compareDashboardGroups(
    data,
    "position"
  );

  assert.equal(groups.length, 2);
});

/* ---------- Heatmap ---------- */

test("Heatmap groups results by month", () => {
  const data = dashboard();

  const result = dashboardHeatmap(data);

  assert.deepEqual(
    result.months,
    ["2026-05"]
  );

  const passing = result.skills.find(
    (item) => item.skillId === PASSING
  );

  assert.equal(
    passing.cells[0].percentage,
    70
  );
});

test("Heatmap missing values stay null", () => {
  const result = dashboardHeatmap(
    dashboard()
  );

  const shooting = result.skills.find(
    (item) =>
      item.skillId === "monthly.technical.shooting"
  );

  assert.equal(
    shooting.cells[0].percentage,
    null
  );
});

/* ---------- Live periods ---------- */

test("Half comparison uses saved live periods", () => {
  const data = dashboard();

  data.observations = [
    observation(
      "2026-05-01",

      [10, 0, 0, 10],

      {
        firstHalf: [10, 0, 0, 0],

        secondHalf: [0, 0, 0, 10],
      }
    ),
  ];

  const result = dashboardHalves(data);

  assert.equal(result.first.percentage, 0);

  assert.equal(result.second.percentage, 100);

  assert.equal(result.difference, 100);
});

test("Manual observations do not receive invented half information", () => {
  const result = dashboardHalves(
    dashboard()
  );

  assert.equal(result.first.actions, 0);

  assert.equal(result.second.actions, 0);

  assert.equal(result.difference, null);
});

test("Training actions are excluded from match halves", () => {
  const data = dashboard();

  data.observations = [
    observation(
      "2026-05-01",

      [0, 0, 0, 10],

      {
        type: "Training",

        firstHalf: [0, 0, 0, 10],
      }
    ),
  ];

  const result = dashboardHalves(data);

  assert.equal(result.first.actions, 0);
});

test("Conflicting live events are excluded", () => {
  const item = {
    observationId: "test",

    skillId: PASSING,

    source: "monthly",

    taps: [0],
  };

  const result = dashboardLivePeriods(
    item,

    [
      {
        observationId: "test",

        type: "action",

        source: "monthly",

        skillId: PASSING,

        points: 3,

        period: "first-half",
      },
    ]
  );

  assert.equal(result.periodConflict, true);

  assert.equal(result.firstHalf, null);
});

test("Saved live actions are not counted twice", () => {
  const original = createSession({
    date: "2026-05-10",

    type: "Match",
  });

  const observationId = createObservationId();

  const saved = updateSession(
    original,

    {
      expectedRevision: 0,

      information: original.information,

      observations: [
        {
          observationId,

          skillId: PASSING,

          source: "monthly",

          taps: [3, 0],

          notes: "",
        },
      ],
    }
  );

  const finished = finishSession(saved);

  const snapshot = {
    sessions: new Map([
      [
        finished.sessionId,
        finished,
      ],
    ]),

    eventsBySession: new Map([
      [
        finished.sessionId,

        [
          {
            type: "action",

            source: "monthly",

            skillId: PASSING,

            observationId,

            period: "first-half",

            points: 3,
          },

          {
            type: "action",

            source: "monthly",

            skillId: PASSING,

            observationId,

            period: "second-half",

            points: 0,
          },
        ],
      ],
    ]),
  };

  const sessions = dashboardSavedSessions(
    snapshot,
    "monthly"
  );

  const result = dashboardStatistics(
    sessions[0].observations
  );

  assert.equal(result.actions, 2);

  assert.equal(result.percentage, 50);

  assert.equal(
    sessions[0].observations[0].liveActions,
    2
  );
});

/* ---------- Historical skill logs ---------- */

test("Historical entries preserve their original groups", () => {
  const result = dashboardHistoricalSessions(
    [
      {
        date: "2026-05-10",

        skillId: PASSING,

        skill: "Passing",

        taps: "3 2 1 0",

        actions: 4,

        points: 6,
      },
    ],

    "monthly"
  );

  assert.equal(result.length, 1);

  assert.equal(result[0].historical, true);

  assert.equal(
    result[0].observations[0].verified,
    true
  );
});

test("Unknown historical skills are not scored automatically", () => {
  const result = dashboardHistoricalSessions(
    [
      {
        date: "2026-05-10",

        skillId: null,

        skill: "Unknown",

        taps: "3 3",

        actions: 2,

        points: 6,
      },
    ],

    "monthly"
  );

  assert.equal(
    result[0].observations[0].verified,
    false
  );
});
