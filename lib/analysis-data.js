import {
  calculateStatistics,
  statisticsFromCounts,
  aggregateStatistics,
  scoreForSource,
  determineTrend,
  roundNumber,
  MONTHLY_SCALE,
  SCORING_VERSION,
} from "../shared/scoring.js";

import {
  createSkillSummary,
  resolveSkill,
  isValidSkillSource,
} from "../shared/skills.js";

import {
  isValidSessionDate,
} from "../shared/observation.js";

import {
  groupHistoricalSessions,
  isValidSessionId,
} from "../shared/session.js";

import {
  readSessionSnapshot,
} from "./session-store.js";

import {
  loadTabIfExists,
  parseSheetId,
} from "./sheets.js";

import {
  sessionRequestHash,
} from "./session-service.js";

import {
  ANALYSIS_VERSION,
  analysisModel,
  defaultLanguage,
  analysisInstructions,
  ANALYSIS_SCHEMA,
} from "./analysis.js";

/* ---------- Configuration ---------- */

export const ANALYSIS_PERIODS = Object.freeze([
  "single",
  "last3",
  "last5",
  "last10",
  "days7",
  "days30",
  "days90",
  "months6",
  "custom",
  "season",
]);

export const MAX_ANALYSIS_CHARACTERS = 300000;

const LOG_TAB = process.env.LOG_TAB || "Skill log";

const SOURCES = {
  weekly: parseSheetId(process.env.WEEKLY_SHEET_ID),
  monthly: parseSheetId(process.env.MONTHLY_SHEET_ID),
};

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

/* ---------- Dates ---------- */

export function todayISO() {
  const timezone =
    process.env.ANALYSIS_TIMEZONE ||
    "Europe/Copenhagen";

  const parts = new Intl.DateTimeFormat(
    "en-GB",
    {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }
  ).formatToParts(new Date());

  const value = (type) =>
    parts.find((part) => part.type === type).value;

  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function shiftDays(iso, days) {
  const date = new Date(`${iso}T00:00:00Z`);

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
}

export function shiftMonths(iso, months) {
  const date = new Date(`${iso}T00:00:00Z`);

  const day = date.getUTCDate();

  date.setUTCDate(1);

  date.setUTCMonth(date.getUTCMonth() + months);

  const last = new Date(date);

  last.setUTCMonth(last.getUTCMonth() + 1);
  last.setUTCDate(0);

  date.setUTCDate(
    Math.min(day, last.getUTCDate())
  );

  return date.toISOString().slice(0, 10);
}

export function seasonStart(
  today,
  month = Number(
    process.env.SEASON_START_MONTH || 7
  )
) {
  if (
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  ) {
    fail(500, "Invalid SEASON_START_MONTH.");
  }

  const currentYear = Number(today.slice(0, 4));

  const currentMonth = Number(today.slice(5, 7));

  const year = currentMonth >= month
    ? currentYear
    : currentYear - 1;

  return `${year}-${String(month).padStart(2, "0")}-01`;
}

export function parseHistoricalDate(value) {
  if (typeof value === "number") {
    const date = new Date(
      Math.round((value - 25569) * 86400000)
    );

    return Number.isFinite(date.getTime())
      ? date.toISOString().slice(0, 10)
      : "";
  }

  const text = String(value ?? "").trim();

  const iso = text.match(/^\d{4}-\d{2}-\d{2}/);

  if (iso) {
    return iso[0];
  }

  const match = text.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})/
  );

  if (!match) {
    return "";
  }

  return (
    `${match[3]}-` +
    `${match[1].padStart(2, "0")}-` +
    `${match[2].padStart(2, "0")}`
  );
}

/* ---------- Request validation ---------- */

export function normalizeAnalysisOptions(body = {}) {
  const source = body.source ?? "combined";

  const period = body.period ?? "last5";

  const language = body.language ?? defaultLanguage();

  if (
    source !== "combined" &&
    !isValidSkillSource(source)
  ) {
    fail(400, "Invalid assessment source.");
  }

  if (!ANALYSIS_PERIODS.includes(period)) {
    fail(400, "Invalid analysis period.");
  }

  if (!["en", "da"].includes(language)) {
    fail(400, "Invalid analysis language.");
  }

  const options = {
    source,
    period,
    language,

    includeHistorical:
      body.includeHistorical === true,

    compare:
      body.compare !== false,

    followUp:
      body.followUp === true,

    includeNotes:
      body.includeNotes !== false,
  };

  if (period === "single") {
    const id = body.sessionId;

    const historical =
      typeof id === "string" &&
      /^legacy:(weekly|monthly):\d{4}-\d{2}-\d{2}$/
        .test(id) &&
      isValidSessionDate(id.split(":")[2]);

    if (!isValidSessionId(id) && !historical) {
      fail(400, "Select a valid session.");
    }

    if (historical) {
      options.includeHistorical = true;
    }

    options.sessionId = id;
  }

  if (period === "custom") {
    if (
      !isValidSessionDate(body.from) ||
      !isValidSessionDate(body.to) ||
      body.from > body.to
    ) {
      fail(400, "Select a valid date range.");
    }

    options.from = body.from;
    options.to = body.to;
  }

  return options;
}

/* ---------- Historical skill log ---------- */

function numeric(value) {
  if (
    value == null ||
    value === "" ||
    typeof value === "boolean"
  ) {
    return null;
  }

  const result = Number(
    String(value).trim().replace(",", ".")
  );

  return Number.isFinite(result)
    ? result
    : null;
}

export async function readHistoricalEntries(source) {
  if (!isValidSkillSource(source)) {
    fail(400, "Invalid historical source.");
  }

  const id = SOURCES[source];

  if (!id) {
    return [];
  }

  const table = await loadTabIfExists(
    id,
    LOG_TAB
  );

  if (!table?.rows?.length) {
    return [];
  }

  const indexes = new Map(
    table.columns.map(
      (column, index) => [
        column.name.trim().toLowerCase(),
        index,
      ]
    )
  );

  for (const required of [
    "session date",
    "section",
    "skill",
    "notes",
  ]) {
    if (!indexes.has(required)) {
      fail(
        500,
        `Missing "${required}" in ${LOG_TAB}.`
      );
    }
  }

  return table.rows.map((row) => {
    const get = (name) =>
      row[indexes.get(name.toLowerCase())] ?? null;

    const section = String(
      get("Section") ?? ""
    ).trim();

    const skill = String(
      get("Skill") ?? ""
    ).trim();

    const definition = resolveSkill({
      source,
      section: section || undefined,
      skill,
    });

    const counts = [0, 1, 2, 3].map(
      (point) => numeric(get(`${point}s`))
    );

    return {
      date: parseHistoricalDate(get("Session date")),
      savedAt: get("Saved at"),
      type: String(get("Type") ?? ""),
      source,
      section,
      skill,
      skillId: definition?.id ?? null,
      notes: String(get("Notes") ?? "").trim(),

      actions: numeric(get("Actions")),
      points: numeric(get("Points")),
      percentage: numeric(get("Percentage")),
      score: numeric(get("Score")),
      taps: get("Taps"),
      counts,
    };
  }).filter(
    (entry) => isValidSessionDate(entry.date)
  );
}

export function historicalCounts(entry) {
  const text = String(entry.taps ?? "").trim();

  let statistics = null;

  if (/^[0-3](?:\s+[0-3])*$/.test(text)) {
    statistics = calculateStatistics(
      text.split(/\s+/).map(Number)
    );
  } else if (
    Array.isArray(entry.counts) &&
    entry.counts.length === 4 &&
    entry.counts.every(
      (value) =>
        Number.isSafeInteger(value) &&
        value >= 0
    )
  ) {
    statistics = statisticsFromCounts(entry.counts);
  } else if (
    entry.actions === 0 ||
    (
      entry.actions == null &&
      entry.score == null &&
      entry.percentage == null &&
      !text
    )
  ) {
    statistics = calculateStatistics([]);
  }

  if (!statistics) {
    return null;
  }

  if (
    entry.actions != null &&
    entry.actions !== statistics.actions
  ) {
    return null;
  }

  if (
    entry.points != null &&
    entry.points !== statistics.points
  ) {
    return null;
  }

  return statistics.counts;
}

function historicalGroup(group) {
  const types = [
    ...new Set(
      group.entries.map(
        (entry) => entry.type
      ).filter(Boolean)
    ),
  ];

  return {
    sessionId: group.sessionId,

    historical: true,

    status: "historical",

    createdAt: "",

    revision: null,

    information: {
      date: group.date,

      type: types.length === 1
        ? types[0]
        : "Mixed / unknown",

      title: `Historical ${group.source}`,
    },

    observations: group.entries.map((entry) => ({
      ...entry,

      counts: historicalCounts(entry),

      historical: true,
    })),
  };
}

/* ---------- Load saved data ---------- */

export async function loadAnalysisSessions(
  includeHistorical = false
) {
  const snapshot = await readSessionSnapshot();

  const sessions = [...snapshot.sessions.values()]
    .filter(
      (session) =>
        !session.deletedAt &&
        session.status === "finished"
    );

  if (includeHistorical) {
    const sources = Object.keys(SOURCES)
      .filter((source) => SOURCES[source]);

    const results = await Promise.all(
      sources.map(async (source) => {
        const entries =
          await readHistoricalEntries(source);

        return groupHistoricalSessions(
          entries,
          source
        ).map(historicalGroup);
      })
    );

    sessions.push(...results.flat());
  }

  return sortSessions(sessions);
}

export function sortSessions(sessions) {
  return [...sessions].sort(
    (a, b) =>
      b.information.date.localeCompare(
        a.information.date
      ) ||
      String(b.createdAt ?? "").localeCompare(
        String(a.createdAt ?? "")
      ) ||
      b.sessionId.localeCompare(a.sessionId)
  );
}

function eligibleSessions(sessions, options) {
  return sortSessions(sessions)
    .filter(
      (session) =>
        !session.deletedAt &&
        (
          session.status === "finished" ||
          (
            options.includeHistorical &&
            session.status === "historical"
          )
        )
    )
    .map((session) => ({
      ...session,

      observations: session.observations.filter(
        (item) =>
          !item.deletedAt &&
          (
            options.source === "combined" ||
            item.source === options.source
          )
      ),
    }))
    .filter(
      (session) =>
        session.observations.length > 0 ||
        options.source === "combined"
    );
}

/* ---------- Period selection ---------- */

export function selectAnalysisPeriod(
  sessions,
  options,
  today = todayISO()
) {
  const eligible = eligibleSessions(
    sessions,
    options
  );

  let current = [];
  let previous = [];

  let from = null;
  let to = null;

  const period = options.period;

  const size = {
    last3: 3,
    last5: 5,
    last10: 10,
  }[period];

  if (period === "single") {
    const index = eligible.findIndex(
      (item) =>
        item.sessionId === options.sessionId
    );

    if (index !== -1) {
      current = [eligible[index]];

      previous = eligible.slice(
        index + 1,
        index + 4
      );
    }
  } else if (size) {
    const available = eligible.filter(
      (item) => item.information.date <= today
    );

    current = available.slice(0, size);
    previous = available.slice(size, size * 2);
  } else {
    to = period === "custom"
      ? options.to
      : today;

    if (period === "custom") {
      from = options.from;
    } else if (period === "season") {
      from = seasonStart(today);
    } else if (period === "months6") {
      from = shiftMonths(today, -6);
    } else {
      const days = {
        days7: 7,
        days30: 30,
        days90: 90,
      }[period];

      from = shiftDays(today, 1 - days);
    }

    current = eligible.filter(
      (item) =>
        item.information.date >= from &&
        item.information.date <= to
    );

    const duration = Math.round(
      (
        Date.parse(to) -
        Date.parse(from)
      ) / 86400000
    ) + 1;

    const previousFrom = period === "season"
      ? shiftMonths(from, -12)
      : shiftDays(from, -duration);

    const previousTo = period === "season"
      ? shiftMonths(to, -12)
      : shiftDays(from, -1);

    previous = eligible.filter(
      (item) =>
        item.information.date >= previousFrom &&
        item.information.date <= previousTo
    );
  }

  if (!current.length) {
    fail(
      404,
      "No matching finished sessions or observations."
    );
  }

  return {
    from: from ?? current.at(-1).information.date,

    to: to ?? current[0].information.date,

    current,

    previous: options.compare
      ? previous
      : [],
  };
}

/* ---------- Statistics ---------- */

function observationCounts(item) {
  if (Array.isArray(item.taps)) {
    return calculateStatistics(item.taps).counts;
  }

  return item.counts ?? null;
}

export function compactStatistics(source, statistics) {
  return {
    actions: statistics.actions,

    points: statistics.points,

    maximumPoints: statistics.maxPoints,

    percentage: statistics.percentage,

    score: scoreForSource(
      source,
      statistics
    ),

    scale: source === "weekly"
      ? "0–3"
      : "1–5",

    counts0to3: statistics.counts,

    coverage: statistics.coverage.label,

    variation: statistics.consistency.label,

    standardDeviation: roundNumber(
      statistics.standardDeviation,
      3
    ),

    atLeastTwoPercent: roundNumber(
      statistics.atLeastTwoRate,
      2
    ),

    threePointPercent: roundNumber(
      statistics.highQualityRate,
      2
    ),

    zeroPointPercent: roundNumber(
      statistics.zeroPointRate,
      2
    ),
  };
}

export function summarizeSkills(sessions) {
  const groups = new Map();

  for (const session of sessions) {
    for (const item of session.observations) {
      if (
        item.deletedAt ||
        !item.skillId
      ) {
        continue;
      }

      const counts = observationCounts(item);

      if (!counts) {
        continue;
      }

      if (!groups.has(item.skillId)) {
        groups.set(item.skillId, {
          source: item.source,

          observations: [],

          sessions: new Set(),
        });
      }

      const group = groups.get(item.skillId);

      group.observations.push({ counts });

      group.sessions.add(session.sessionId);
    }
  }

  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([skillId, group]) => {
      const statistics = aggregateStatistics(
        group.observations
      );

      return {
        skillId,

        source: group.source,

        sessionGroups: group.sessions.size,

        observations: group.observations.length,

        ...compactStatistics(
          group.source,
          statistics
        ),
      };
    });
}

export function compareSkills(current, previous) {
  const before = new Map(
    previous.map(
      (item) => [item.skillId, item]
    )
  );

  return current.map((item) => {
    const old = before.get(item.skillId);

    if (!old) {
      return {
        skillId: item.skillId,

        trend: "No comparable previous observations",
      };
    }

    const trend = determineTrend({
      current: item.percentage,

      previous: old.percentage,

      currentObservations: item.actions,

      previousObservations: old.actions,
    });

    return {
      skillId: item.skillId,

      currentActions: item.actions,

      previousActions: old.actions,

      currentPercentage: item.percentage,

      previousPercentage: old.percentage,

      differencePercentagePoints: roundNumber(
        trend.difference,
        3
      ),

      trend: trend.label,
    };
  });
}

function groupedStatistics(sessions, groupName) {
  const groups = new Map();

  for (const session of sessions) {
    const name = groupName(session.information);

    if (!name) {
      continue;
    }

    if (!groups.has(name)) {
      groups.set(name, []);
    }

    groups.get(name).push(session);
  }

  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([group, items]) => ({
      group,

      sessionGroups: items.length,

      skills: summarizeSkills(items),
    }));
}

/* ---------- Private information filtering ---------- */

function sessionInformation(info, includeNotes) {
  const result = {
    date: info.date,

    type: info.type,

    opponentLevel: info.opponentLevel || null,

    durationMinutes: info.durationMinutes ?? null,

    videoAnalysis: info.videoAnalysis || null,

    playerRating: info.playerRating != null
      ? `${info.playerRating}/5`
      : null,

    playerEnjoyment: info.playerEnjoyment != null
      ? `${info.playerEnjoyment}/5`
      : null,
  };

  if (includeNotes) {
    result.position = info.position || null;

    result.trainingFocus = info.trainingFocus || null;

    result.sessionNotes = info.sessionNotes || null;

    result.videoNotes = info.videoNotes || null;

    result.playerStrengths = info.playerStrengths || null;

    result.playerImprovements =
      info.playerImprovements || null;

    result.playerReflection =
      info.playerReflection || null;
  }

  return result;
}

export function buildSessionAnalysisEntries(
  session,
  includeNotes = true
) {
  const information = sessionInformation(
    session.information,
    includeNotes
  );

  const observations = session.observations
    .filter((item) => !item.deletedAt)
    .map((item) => {
      const counts = observationCounts(item);

      const statistics = counts
        ? statisticsFromCounts(counts)
        : null;

      return {
        skillId: item.skillId,

        source: item.source,

        historicalSkill: !item.skillId
          ? String(item.skill ?? "")
          : undefined,

        historicalSection: !item.skillId
          ? item.section
          : undefined,

        type: item.type || information.type,

        notes: includeNotes
          ? item.notes || null
          : undefined,

        result: statistics
          ? compactStatistics(
            item.source,
            statistics
          )
          : null,

        unavailableReason: statistics
          ? undefined
          : "Historical action distribution missing or inconsistent.",

        historicalReportedResult:
          !statistics && item.historical
            ? {
              actions: item.actions,
              percentage: item.percentage,
              score: item.score,
              verified: false,
            }
            : undefined,
      };
    })
    .sort(
      (a, b) =>
        String(a.skillId).localeCompare(
          String(b.skillId)
        )
    );

  return {
    historicalDateGroup:
      session.historical === true,

    information,

    observations,
  };
}

/* ---------- Hashing ---------- */

export function sessionContentHash(session) {
  return sessionRequestHash(
    "session-analysis",
    {
      information: session.information,

      observations: session.observations
        .filter((item) => !item.deletedAt)
        .map((item) => ({
          observationId: item.observationId,
          source: item.source,
          skillId: item.skillId,
          taps: item.taps,
          notes: item.notes,
        }))
        .sort(
          (a, b) =>
            a.observationId.localeCompare(
              b.observationId
            )
        ),
    }
  );
}

export function analysisScopeHash(options) {
  return sessionRequestHash(
    "analysis-scope",
    options
  );
}

/* ---------- Complete evidence ---------- */

export function buildAnalysisInput(
  sessions,
  options,
  previousRecommendation = null,
  today = todayISO()
) {
  const selection = selectAnalysisPeriod(
    sessions,
    options,
    today
  );

  const current = selection.current;

  const previous = selection.previous;

  const currentSkills = summarizeSkills(current);

  const previousSkills = summarizeSkills(previous);

  const skillIds = [
    ...new Set(
      [...current, ...previous]
        .flatMap(
          (session) => session.observations
        )
        .map((item) => item.skillId)
        .filter(Boolean)
    ),
  ].sort();

  const input = {
    analysisVersion: ANALYSIS_VERSION,

    scoringVersion: SCORING_VERSION,

    assessment: options.source,

    requestedPeriod: options.period,

    language: options.language,

    range: {
      from: selection.from,
      to: selection.to,
    },

    scoring: {
      individualAction: "0–3",

      weekly: "Average points per action, 0–3",

      monthly: "Rating based on raw percentage, 1–5",

      monthlyScale: MONTHLY_SCALE,

      distributionOrder: [
        "0 points",
        "1 point",
        "2 points",
        "3 points",
      ],

      aggregation: "Action-weighted within each skill",

      observationCoverageIsConfidence: false,

      historicalDateGroupsAreNotConfirmedSessions: true,
    },

    skillDefinitions: skillIds.map(
      createSkillSummary
    ),

    current: {
      finishedSessions: current.filter(
        (item) => !item.historical
      ).length,

      historicalGroups: current.filter(
        (item) => item.historical
      ).length,

      skills: currentSkills,

      sessions: current.map(
        (session, index) => ({
          reference: `S${index + 1}`,

          ...buildSessionAnalysisEntries(
            session,
            options.includeNotes
          ),
        })
      ),
    },

    historicalComparison: {
      enabled: options.compare,

      previousSessionGroups: previous.length,

      previousDates: previous.map(
        (item) => item.information.date
      ),

      previousSkills,

      changes: compareSkills(
        currentSkills,
        previousSkills
      ),
    },

    trainingAndMatches: groupedStatistics(
      current,

      (info) => {
        if (
          ["Training", "Individual training"]
            .includes(info.type)
        ) {
          return "Training";
        }

        if (
          ["Match", "Tournament"].includes(info.type)
        ) {
          return "Match / tournament";
        }

        return null;
      }
    ),

    opponentLevels: groupedStatistics(
      current,

      (info) =>
        ["Match", "Tournament"].includes(info.type) &&
        ["A", "B", "C", "Mixed"]
          .includes(info.opponentLevel)
          ? info.opponentLevel
          : null
    ),

    previousRecommendation:
      options.followUp
        ? previousRecommendation
        : null,
  };

  const characterCount = JSON.stringify(input).length;

  const contentHash = sessionRequestHash(
    "football-analysis",
    {
      input,

      selectedSessionIds: current.map(
        (session) => session.sessionId
      ),

      previousSessionIds: previous.map(
        (session) => session.sessionId
      ),

      model: analysisModel(),

      instructions: analysisInstructions(
        options.language
      ),

      schema: ANALYSIS_SCHEMA,
    }
  );

  return {
    input,

    contentHash,

    scopeHash: analysisScopeHash(options),

    characterCount,

    tooLarge:
      characterCount > MAX_ANALYSIS_CHARACTERS,

    from: selection.from,

    to: selection.to,

    sessionCount: current.length,

    observationCount: current.reduce(
      (total, session) =>
        total + session.observations.length,
      0
    ),

    revision: options.period === "single"
      ? current[0].revision
      : null,
  };
}
