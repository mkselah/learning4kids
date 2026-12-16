import test from "node:test";

import assert from "node:assert/strict";

import {
  once,
} from "node:events";

import {
  EXERCISES,
  MIN_ACTIONS,
  monthRange,
  previousMonth,
  shiftDate,
  finishedSessions,
  developmentReport,
  skillStatistics,
  calculateGoal,
  positionPerformance,
  evaluationComparison,
  achievementTimeline,
} from "../shared/development.js";

import {
  DEVELOPMENT_HEADER,
  validateDevelopmentTables,
  prepareDevelopmentRecord,
} from "../lib/development.js";

import {
  createAppServer,
} from "../server.js";

import {
  createSessionId,
} from "../shared/session.js";

const PASSING = "monthly.technical.passing";

const WEEKLY = "weekly.decision-making";

const TODAY = "2026-05-20";

function session(
  date,
  counts,
  overrides = {}
) {
  return {
    sessionId: createSessionId(),

    date,

    status: "finished",

    title: "Football session",

    type: "Training",

    position: "Midfielder",

    durationMinutes: 60,

    playerRating: 4,

    playerEnjoyment: 5,

    observations: [
      {
        source: "monthly",

        skillId: PASSING,

        counts,
      },
    ],

    ...overrides,
  };
}

function reportFor(items) {
  return developmentReport(
    items,
    "monthly",
    "2026-05",
    TODAY
  );
}

/* ---------- Configuration ---------- */

test("Development spreadsheet header is unique", () => {
  assert.equal(
    new Set(DEVELOPMENT_HEADER).size,

    DEVELOPMENT_HEADER.length
  );
});

test("Development tab configuration is valid", () => {
  assert.equal(
    validateDevelopmentTables(),
    true
  );
});

test("Exercise library contains 12 exercises", () => {
  assert.equal(EXERCISES.length, 12);
});

test("Every exercise has instructions and a target", () => {
  for (const exercise of EXERCISES) {
    assert.ok(exercise.name);

    assert.ok(exercise.instructions);

    assert.ok(exercise.target);

    assert.ok(exercise.minutes > 0);
  }
});

/* ---------- Dates ---------- */

test("Month range handles leap years", () => {
  assert.deepEqual(
    monthRange("2024-02"),

    {
      from: "2024-02-01",
      to: "2024-02-29",
    }
  );
});

test("Month range handles December", () => {
  assert.equal(
    monthRange("2026-12").to,

    "2026-12-31"
  );
});

test("Previous month handles January", () => {
  assert.equal(
    previousMonth("2026-01"),

    "2025-12"
  );
});

test("Invalid months are rejected", () => {
  assert.throws(
    () => monthRange("2026-13")
  );
});

test("Date shifting crosses month boundaries", () => {
  assert.equal(
    shiftDate("2026-05-01", -1),

    "2026-04-30"
  );
});

/* ---------- Session selection ---------- */

test("Active sessions are excluded", () => {
  const result = finishedSessions([
    session(
      TODAY,
      [0, 0, 0, 10],
      { status: "active" }
    ),
  ]);

  assert.equal(result.length, 0);
});

test("Deleted sessions are excluded", () => {
  const result = finishedSessions([
    session(
      TODAY,
      [0, 0, 0, 10],
      { deletedAt: "deleted" }
    ),
  ]);

  assert.equal(result.length, 0);
});

test("Future sessions are excluded from reports", () => {
  const result = reportFor([
    session(
      "2026-05-25",
      [0, 0, 0, 10]
    ),
  ]);

  assert.equal(result.current.length, 0);
});

test("Same-day sessions remain separate", () => {
  const result = reportFor([
    session(TODAY, [0, 0, 0, 5]),

    session(TODAY, [0, 0, 0, 5]),
  ]);

  assert.equal(result.current.length, 2);

  assert.equal(result.statistics.actions, 10);
});

/* ---------- Development ---------- */

test("All 46 monthly skills are included", () => {
  assert.equal(
    reportFor([]).skills.length,

    46
  );
});

test("All 7 weekly skills are included", () => {
  const result = developmentReport(
    [],
    "weekly",
    "2026-05",
    TODAY
  );

  assert.equal(result.skills.length, 7);
});

test("Development calculations are action weighted", () => {
  const result = reportFor([
    session(TODAY, [0, 0, 0, 1]),

    session(TODAY, [3, 0, 0, 0]),
  ]);

  assert.equal(
    result.statistics.percentage,
    25
  );
});

test("Improvement compares consecutive calendar months", () => {
  const result = reportFor([
    session("2026-04-20", [5, 0, 0, 5]),

    session("2026-05-15", [2, 0, 0, 8]),
  ]);

  assert.equal(result.improved.length, 1);

  assert.equal(
    result.improved[0].trend.difference,
    30
  );
});

test("Small samples do not create improvements", () => {
  const result = reportFor([
    session("2026-04-20", [1, 0, 0, 0]),

    session("2026-05-15", [0, 0, 0, 1]),
  ]);

  assert.equal(result.improved.length, 0);
});

test("Strengths require two recorded sessions", () => {
  const result = reportFor([
    session(TODAY, [0, 0, 0, 20]),
  ]);

  assert.equal(result.strengths.length, 0);
});

test("Repeated high performance becomes a strength", () => {
  const result = reportFor([
    session("2026-05-10", [0, 0, 0, 5]),

    session("2026-05-15", [0, 0, 0, 5]),
  ]);

  assert.equal(result.strengths.length, 1);

  assert.equal(
    result.strengths[0].skillId,
    PASSING
  );
});

test("Low performance with sufficient actions becomes a priority", () => {
  const result = reportFor([
    session(TODAY, [10, 0, 0, 0]),
  ]);

  assert.equal(result.priorities.length, 1);

  assert.equal(
    result.priorities[0].statistics.percentage,
    0
  );
});

test("Unobserved skills are not weaknesses", () => {
  const result = reportFor([]);

  assert.equal(result.priorities.length, 0);

  assert.equal(
    result.needsObservations.length,
    46
  );
});

test("Notes-only observations remain unscored", () => {
  const result = reportFor([
    session(TODAY, [0, 0, 0, 0]),
  ]);

  assert.equal(
    result.statistics.percentage,
    null
  );

  assert.equal(result.priorities.length, 0);
});

test("Recorded zero actions remain valid", () => {
  const result = reportFor([
    session(TODAY, [10, 0, 0, 0]),
  ]);

  assert.equal(result.statistics.actions, 10);

  assert.equal(result.statistics.percentage, 0);
});

test("Source calculations remain separate", () => {
  const item = session(
    TODAY,
    [0, 0, 0, 10]
  );

  item.observations.push({
    source: "weekly",
    skillId: WEEKLY,
    counts: [10, 0, 0, 0],
  });

  const monthly = reportFor([item]);

  const weekly = developmentReport(
    [item],
    "weekly",
    "2026-05",
    TODAY
  );

  assert.equal(monthly.statistics.percentage, 100);

  assert.equal(weekly.statistics.percentage, 0);
});

test("Deleted observations do not affect development", () => {
  const item = session(
    TODAY,
    [0, 0, 0, 10]
  );

  item.observations[0].deletedAt = "deleted";

  const result = reportFor([item]);

  assert.equal(result.statistics.actions, 0);
});

/* ---------- Goals ---------- */

function goal(overrides = {}) {
  return {
    kind: "goal",

    title: "Improve passing",

    skillId: PASSING,

    date: "2026-05-01",

    dueDate: "2026-05-31",

    baseline: 50,

    target: 80,

    metric: "percentage",

    ...overrides,
  };
}

test("Goal progress uses the shared calculation", () => {
  const result = calculateGoal(
    goal(),

    [
      session(
        "2026-05-10",
        [3, 0, 0, 7]
      ),
    ],

    TODAY
  );

  assert.ok(
    Math.abs(result.progress - 66.6666667) < 0.001
  );

  assert.equal(result.achieved, false);
});

test("Achieved goals are identified", () => {
  const result = calculateGoal(
    goal(),

    [session(TODAY, [2, 0, 0, 8])],

    TODAY
  );

  assert.equal(result.achieved, true);

  assert.equal(result.progress, 100);
});

test("Goals require sufficient observations", () => {
  const result = calculateGoal(
    goal(),

    [session(TODAY, [0, 0, 0, 1])],

    TODAY
  );

  assert.equal(result.progress, null);

  assert.equal(result.achieved, false);
});

test("Goals exclude sessions before the start date", () => {
  const result = calculateGoal(
    goal(),

    [
      session(
        "2026-04-30",
        [0, 0, 0, 100]
      ),

      session(
        TODAY,
        [10, 0, 0, 0]
      ),
    ],

    TODAY
  );

  assert.equal(result.currentValue, 0);

  assert.equal(result.actions, 10);
});

test("Goals exclude observations after the deadline", () => {
  const result = calculateGoal(
    goal({
      dueDate: "2026-05-10",
    }),

    [
      session(
        "2026-05-05",
        [10, 0, 0, 0]
      ),

      session(
        "2026-05-15",
        [0, 0, 0, 100]
      ),
    ],

    TODAY
  );

  assert.equal(result.currentValue, 0);

  assert.equal(
    result.status,
    "Target not reached"
  );
});

test("Decreasing zero-point goals work", () => {
  const result = calculateGoal(
    goal({
      metric: "zeroPointRate",
      baseline: 30,
      target: 10,
    }),

    [
      session(
        TODAY,
        [2, 0, 0, 8]
      ),
    ],

    TODAY
  );

  assert.equal(result.progress, 50);
});

test("Goal baselines are calculated from stored observations", () => {
  const result = prepareDevelopmentRecord(
    goal({
      baseline: 999,
    }),

    [
      session(
        "2026-04-15",
        [5, 0, 0, 5]
      ),
    ],

    TODAY
  );

  assert.equal(result.baseline, 50);

  assert.equal(result.baselineActions, 10);
});

test("Invalid goal targets are rejected", () => {
  assert.throws(
    () => prepareDevelopmentRecord(
      goal({
        target: 101,
      }),

      [],

      TODAY
    )
  );
});

test("Goals cannot use insufficient baselines", () => {
  assert.throws(
    () => prepareDevelopmentRecord(
      goal(),

      [
        session(
          "2026-04-15",
          [0, 0, 0, 1]
        ),
      ],

      TODAY
    )
  );
});

test("Unknown skills cannot become goals", () => {
  assert.throws(
    () => skillStatistics(
      [],
      "unknown"
    )
  );
});

/* ---------- Training ---------- */

test("Training activities are validated", () => {
  const result = prepareDevelopmentRecord(
    {
      kind: "activity",

      title: "Passing practice",

      date: TODAY,

      minutes: 15,

      completed: true,
    },

    [],

    TODAY
  );

  assert.equal(result.minutes, 15);

  assert.equal(result.completed, true);
});

test("Future training cannot be marked completed", () => {
  assert.throws(
    () => prepareDevelopmentRecord(
      {
        kind: "activity",

        title: "Passing practice",

        date: "2026-06-01",

        minutes: 15,

        completed: true,
      },

      [],

      TODAY
    )
  );
});

test("Invalid activity durations are rejected", () => {
  assert.throws(
    () => prepareDevelopmentRecord(
      {
        kind: "activity",

        title: "Test",

        date: TODAY,

        minutes: -10,
      },

      [],

      TODAY
    )
  );
});

/* ---------- Positions ---------- */

test("Performance is grouped by playing position", () => {
  const result = positionPerformance(
    [
      session(
        TODAY,
        [0, 0, 0, 10],
        { position: "Striker" }
      ),

      session(
        TODAY,
        [10, 0, 0, 0],
        { position: "Midfielder" }
      ),
    ],

    "monthly"
  );

  assert.equal(result.length, 2);

  assert.equal(
    result.find(
      (item) => item.position === "Striker"
    ).statistics.percentage,

    100
  );
});

/* ---------- Parent evaluation ---------- */

test("Parent and player ratings remain separate", () => {
  const original = session(
    TODAY,
    [0, 0, 0, 10],
    { playerRating: 4 }
  );

  const result = evaluationComparison(
    [original],

    [
      {
        kind: "evaluation",

        sessionId: original.sessionId,

        rating: 3,
      },
    ]
  );

  assert.equal(result.playerAverage, 4);

  assert.equal(result.parentAverage, 3);

  assert.equal(result.difference, -1);
});

test("Unpaired evaluations do not affect averages", () => {
  const result = evaluationComparison(
    [
      session(
        TODAY,
        [0, 0, 0, 10]
      ),
    ],

    []
  );

  assert.equal(result.pairedCount, 0);

  assert.equal(result.playerAverage, null);
});

test("Invalid parent ratings are rejected", () => {
  const original = session(
    TODAY,
    [0, 0, 0, 10]
  );

  assert.throws(
    () => prepareDevelopmentRecord(
      {
        kind: "evaluation",

        sessionId: original.sessionId,

        rating: 6,
      },

      [original],

      TODAY
    )
  );
});

/* ---------- Achievements ---------- */

test("First finished session creates a milestone", () => {
  const result = achievementTimeline(
    [
      session(
        TODAY,
        [0, 0, 0, 1]
      ),
    ],

    [],

    TODAY
  );

  assert.ok(
    result.some(
      (item) =>
        item.title === "First finished session"
    )
  );
});

test("Recorded action milestones are not duplicated", () => {
  const result = achievementTimeline(
    [
      session(
        TODAY,
        [0, 0, 0, 10]
      ),

      session(
        TODAY,
        [0, 0, 0, 10]
      ),
    ],

    [],

    TODAY
  );

  assert.equal(
    result.filter(
      (item) =>
        item.title === "10 recorded actions"
    ).length,

    1
  );
});

test("Personal achievements appear in the timeline", () => {
  const result = achievementTimeline(
    [],

    [
      {
        kind: "milestone",

        title: "First tournament",

        date: TODAY,
      },
    ],

    TODAY
  );

  assert.equal(
    result[0].title,
    "First tournament"
  );
});

test("Future achievements are rejected", () => {
  assert.throws(
    () => prepareDevelopmentRecord(
      {
        kind: "milestone",

        title: "Future milestone",

        date: "2026-06-01",
      },

      [],

      TODAY
    )
  );
});

test("Minimum observation count is shared", () => {
  assert.equal(MIN_ACTIONS, 10);
});

/* ---------- HTTP integration ---------- */

async function setupServer(t) {
  const server = createAppServer({
    password: "test-password",

    logErrors: false,

    developmentService: async () => ({
      ok: true,

      today: TODAY,

      sessions: [],

      records: [],

      analyses: [],
    }),

    developmentSaveService: async (body) => ({
      ok: true,

      operation: body.operation,
    }),
  });

  server.listen(0, "127.0.0.1");

  await once(server, "listening");

  const base =
    `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    server.closeAllConnections();

    await new Promise(
      (resolve) => server.close(resolve)
    );
  });

  return base;
}

test("Overview page is available", async (t) => {
  const base = await setupServer(t);

  const response = await fetch(
    base + "/overview"
  );

  assert.equal(response.status, 200);

  const html = await response.text();

  assert.match(html, /id="overviewPage"/);

  assert.match(html, /id="goalsPage"/);

  assert.match(html, /id="trainingPage"/);

  assert.match(html, /id="calendarPage"/);

  assert.match(html, /id="reportsPage"/);
});

test("Original dashboard is available at /dashboard", async (t) => {
  const base = await setupServer(t);

  const response = await fetch(
    base + "/dashboard"
  );

  assert.equal(response.status, 200);

  const html = await response.text();

  assert.match(html, /id="sourceSwitch"/);

  assert.match(html, /src="\/app.js"/);
});

test("Development files are available", async (t) => {
  const base = await setupServer(t);

  for (const path of [
    "/overview.js",
    "/overview.css",
    "/shared/development.js",
    "/manifest.webmanifest",
    "/sw.js",
    "/icon-192.png",
    "/icon-512.png",
  ]) {
    const response = await fetch(
      base + path
    );

    assert.equal(response.status, 200, path);
  }
});

test("PWA manifest starts on the overview", async (t) => {
  const base = await setupServer(t);

  const response = await fetch(
    base + "/manifest.webmanifest"
  );

  const manifest = await response.json();

  assert.equal(manifest.start_url, "/overview");

  assert.equal(manifest.display, "standalone");
});

test("Development API requires a password", async (t) => {
  const base = await setupServer(t);

  for (const path of [
    "/api/development",
    "/api/development/save",
  ]) {
    const response = await fetch(
      base + path,

      {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
        },

        body: "{}",
      }
    );

    assert.equal(response.status, 401);
  }
});

test("Development API accepts authenticated requests", async (t) => {
  const base = await setupServer(t);

  const response = await fetch(
    base + "/api/development",

    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",

        "X-App-Password": "test-password",
      },

      body: "{}",
    }
  );

  assert.equal(response.status, 200);

  const result = await response.json();

  assert.equal(result.ok, true);

  assert.deepEqual(result.records, []);
});

test("Development server module is private", async (t) => {
  const base = await setupServer(t);

  const response = await fetch(
    base + "/lib/development.js"
  );

  assert.equal(response.status, 404);
});
