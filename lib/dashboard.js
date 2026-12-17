import {
  loadFirstTab,
  parseSheetId,
} from "./sheets.js";

import {
  SESSION_TAB,
  SESSION_OBSERVATION_TAB,
} from "./session-schema.js";

import {
  AI_ANALYSIS_TAB,
  SESSION_ANALYSIS_TAB,
} from "./analysis-store.js";

import {
  readSessionSnapshot,
} from "./session-store.js";

import {
  sessionOperationQueue,
} from "./live-service.js";

import {
  readHistoricalEntries,
  historicalCounts,
  todayISO,
} from "./analysis-data.js";

import {
  groupHistoricalSessions,
} from "../shared/session.js";

import {
  isValidSkillSource,
  getSkillById,
} from "../shared/skills.js";

import {
  countActions,
} from "../shared/scoring.js";

import {
  prepareFormReviews,
  normalizeEventType,
} from "../shared/dashboard.js";

const SOURCES = {
  weekly: parseSheetId(process.env.WEEKLY_SHEET_ID),
  monthly: parseSheetId(process.env.MONTHLY_SHEET_ID),
};

const SKIP_TABS = [
  process.env.LOG_TAB || "Skill log",
  process.env.ANALYSIS_TAB || "Notes analysis",
  process.env.LIVE_EVENT_TAB || "Live events",
  process.env.DEVELOPMENT_TAB || "Development",
  SESSION_TAB,
  SESSION_OBSERVATION_TAB,
  SESSION_ANALYSIS_TAB,
  AI_ANALYSIS_TAB,
];

/* ---------- Google Forms ---------- */

async function loadForms(source) {
  const sheetId = SOURCES[source];

  if (!sheetId) {
    return {
      reviews: [],
      missingColumns: [],
      invalidDates: 0,
    };
  }

  const data = await loadFirstTab(
    sheetId,
    SKIP_TABS
  );

  return prepareFormReviews(data, source);
}

/* ---------- Saved sessions ---------- */

export function dashboardSavedSessions(snapshot, source) {
  const sessions = [];

  for (const session of snapshot.sessions.values()) {
    if (
      session.deletedAt ||
      session.status !== "finished"
    ) {
      continue;
    }

    const info = session.information;

    const observations = session.observations
      .filter((item) =>
        !item.deletedAt &&
        item.source === source
      )
      .map((item) => {
        const skill = getSkillById(item.skillId);

        return {
          observationId: item.observationId,
          source: item.source,
          skillId: item.skillId,
          skill: skill.name,
          section: skill.section,
          type: normalizeEventType(info.type),
          counts: countActions(item.taps),
          notes: item.notes || "",
          verified: true,
        };
      });

    if (!observations.length) {
      continue;
    }

    sessions.push({
      sessionId: session.sessionId,
      status: "finished",
      historical: false,

      date: info.date,
      savedAt: session.createdAt,
      title: info.title || info.type,
      type: normalizeEventType(info.type),

      opponent: info.opponent || "",
      opponentLevel: info.opponentLevel || "",
      position: info.position || "",
      durationMinutes: info.durationMinutes,

      video: info.videoAnalysis || "",
      trainingFocus: info.trainingFocus || "",
      sessionNotes: info.sessionNotes || "",

      playerRating: info.playerRating,
      playerEnjoyment: info.playerEnjoyment,

      revision: session.revision,

      observations,
    });
  }

  return sessions;
}

/* ---------- Legacy observations ---------- */

export function dashboardHistoricalSessions(entries, source) {
  const groups = groupHistoricalSessions(entries, source);

  return groups.map((group) => {
    const types = [
      ...new Set(
        group.entries.map(
          (item) => normalizeEventType(item.type)
        )
      ),
    ];

    return {
      sessionId: group.sessionId,
      source,

      status: "historical",
      historical: true,
      readOnly: true,

      date: group.date,
      savedAt: "",

      title: `Legacy observations · ${group.date}`,

      type: types.length === 1
        ? types[0]
        : "Mixed / unknown",

      opponent: "",
      opponentLevel: "",
      position: "",
      durationMinutes: null,
      video: "",

      observations: group.entries.map((item, index) => {
        const skill = getSkillById(item.skillId);

        let counts = null;

        try {
          counts = historicalCounts(item);
        } catch {
          counts = null;
        }

        return {
          observationId: `${group.sessionId}:${index}`,

          source,

          skillId: skill?.id ?? null,

          skill: skill?.name || item.skill || "Unknown",

          section: skill?.section || item.section || "",

          type: normalizeEventType(item.type),

          counts,

          notes: item.notes || "",

          verified: Boolean(
            skill &&
            skill.source === source &&
            counts
          ),

          reportedActions: item.actions,
          reportedPercentage: item.percentage,
          reportedScore: item.score,
        };
      }),
    };
  });
}

/* ---------- Dashboard ---------- */

export async function loadDashboard(body = {}) {
  const source = body.source ?? "weekly";

  if (!isValidSkillSource(source)) {
    const error = new Error("Invalid assessment source.");

    error.status = 400;

    throw error;
  }

  const warnings = [];

  const results = await Promise.allSettled([
    loadForms(source),

    readHistoricalEntries(source),

    sessionOperationQueue(
      () => readSessionSnapshot()
    ),
  ]);

  const [formsResult, historyResult, sessionResult] = results;

  if (results.every((item) => item.status === "rejected")) {
    const error = new Error("Dashboard data could not be loaded.");

    error.status = 502;

    throw error;
  }

  let forms = {
    reviews: [],
    missingColumns: [],
    invalidDates: 0,
  };

  let historical = [];

  let saved = [];

  if (formsResult.status === "fulfilled") {
    forms = formsResult.value;
  } else {
    warnings.push("Google Form ratings could not be loaded.");
  }

  if (forms.invalidDates) {
    warnings.push(
      `${forms.invalidDates} Google Form reviews have invalid dates.`
    );
  }

  if (historyResult.status === "fulfilled") {
    historical = dashboardHistoricalSessions(
      historyResult.value,
      source
    );
  } else {
    warnings.push("Legacy observations could not be loaded.");
  }

  if (sessionResult.status === "fulfilled") {
    saved = dashboardSavedSessions(
      sessionResult.value,
      source
    );
  } else {
    warnings.push("Finished sessions could not be loaded.");
  }

  const sessions = [...saved, ...historical].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.savedAt.localeCompare(b.savedAt)
  );

  return {
    ok: true,

    source,

    today: todayISO(),

    loadedAt: new Date().toISOString(),

    reviews: forms.reviews,

    missingColumns: forms.missingColumns,

    sessions,

    warnings,
  };
}
