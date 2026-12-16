import {
  loadFirstTab,
  parseSheetId,
} from "./sheets.js";

import {
  SESSION_TAB,
  SESSION_OBSERVATION_TAB,
} from "./session-schema.js";

import {
  LIVE_EVENT_TAB,
} from "./live-schema.js";

import {
  AI_ANALYSIS_TAB,
  SESSION_ANALYSIS_TAB,
} from "./analysis-store.js";

import {
  readLiveSnapshot,
} from "./live-store.js";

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

const LOG_TAB =
  process.env.LOG_TAB || "Skill log";

const ANALYSIS_TAB =
  process.env.ANALYSIS_TAB || "Notes analysis";

const SOURCES = {
  weekly: parseSheetId(
    process.env.WEEKLY_SHEET_ID
  ),

  monthly: parseSheetId(
    process.env.MONTHLY_SHEET_ID
  ),
};

const SKIP_TABS = [
  LOG_TAB,
  ANALYSIS_TAB,
  SESSION_TAB,
  SESSION_OBSERVATION_TAB,
  SESSION_ANALYSIS_TAB,
  LIVE_EVENT_TAB,
  AI_ANALYSIS_TAB,
];

function fail(status, message) {
  const error = new Error(message);

  error.status = status;

  throw error;
}

/* ---------- Google Form reviews ---------- */

async function loadForms(source) {
  const sheetId = SOURCES[source];

  if (!sheetId) {
    return {
      title: "",

      tab: "",

      columns: [],

      rows: [],

      reviews: [],

      missingColumns: [],

      invalidDates: 0,

      warning:
        `${source} Google Form spreadsheet is not configured.`,
    };
  }

  const data = await loadFirstTab(
    sheetId,
    SKIP_TABS
  );

  const prepared = prepareFormReviews(
    data,
    source
  );

  return {
    title: data.title,

    tab: data.tab,

    columns: data.columns,

    rows: data.rows,

    ...prepared,
  };
}

/* ---------- Live event periods ---------- */

export function dashboardLivePeriods(
  observation,
  events
) {
  const first = [];

  const second = [];

  const relevant = events.filter(
    (event) =>
      event.type === "action" &&
      event.observationId ===
        observation.observationId &&
      event.skillId === observation.skillId &&
      event.source === observation.source
  );

  /*
   * Live actions are already included in the saved
   * session observation.
   *
   * Events are used only for period comparisons.
   */

  const savedCounts = countActions(
    observation.taps
  );

  const eventCounts = countActions(
    relevant.map(
      (event) => event.points
    )
  );

  /*
   * A reopened session may have been manually
   * corrected after live recording.
   *
   * Do not use historical events that contradict
   * the current saved observation.
   */

  const consistent = eventCounts.every(
    (count, index) =>
      count <= savedCounts[index]
  );

  if (!consistent) {
    return {
      firstHalf: null,

      secondHalf: null,

      liveActions: 0,

      periodConflict: true,
    };
  }

  for (const event of relevant) {
    if (event.period === "first-half") {
      first.push(event.points);
    }

    if (event.period === "second-half") {
      second.push(event.points);
    }
  }

  return {
    firstHalf: countActions(first),

    secondHalf: countActions(second),

    liveActions: relevant.length,

    periodConflict: false,
  };
}

/* ---------- Finished sessions ---------- */

export function dashboardSavedSessions(
  snapshot,
  source
) {
  const sessions = [];

  for (const session of snapshot.sessions.values()) {
    if (
      session.deletedAt ||
      session.status !== "finished"
    ) {
      continue;
    }

    const info = session.information;

    const events =
      snapshot.eventsBySession.get(
        session.sessionId
      ) ?? [];

    const observations = session.observations
      .filter(
        (item) =>
          !item.deletedAt &&
          item.source === source
      )
      .map((item) => {
        const skill = getSkillById(
          item.skillId
        );

        const periods =
          dashboardLivePeriods(
            item,
            events
          );

        return {
          observationId:
            item.observationId,

          source: item.source,

          skillId: item.skillId,

          skill: skill.name,

          section: skill.section,

          type: normalizeEventType(
            info.type
          ),

          counts: countActions(
            item.taps
          ),

          notes: item.notes || "",

          verified: true,

          ...periods,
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

      type: normalizeEventType(
        info.type
      ),

      opponent: info.opponent || "",

      opponentLevel:
        info.opponentLevel || "",

      position: info.position || "",

      durationMinutes:
        info.durationMinutes,

      video: info.videoAnalysis || "",

      trainingFocus:
        info.trainingFocus || "",

      sessionNotes:
        info.sessionNotes || "",

      playerRating: info.playerRating,

      playerEnjoyment:
        info.playerEnjoyment,

      revision: session.revision,

      liveEvents: events.length,

      observations,
    });
  }

  return sessions;
}

/* ---------- Historical skill log ---------- */

export function dashboardHistoricalSessions(
  entries,
  source
) {
  const groups = groupHistoricalSessions(
    entries,
    source
  );

  return groups.map((group) => {
    const types = [
      ...new Set(
        group.entries.map(
          (item) =>
            normalizeEventType(item.type)
        )
      ),
    ];

    return {
      sessionId: group.sessionId,

      source,

      status: "historical",

      historical: true,

      date: group.date,

      savedAt: "",

      title: `Skill log · ${group.date}`,

      type: types.length === 1
        ? types[0]
        : "Mixed / unknown",

      opponent: "",

      opponentLevel: "",

      position: "",

      durationMinutes: null,

      video: "",

      trainingFocus: "",

      sessionNotes: "",

      playerRating: null,

      playerEnjoyment: null,

      liveEvents: 0,

      observations: group.entries.map(
        (item, index) => {
          let counts = null;

          try {
            counts = historicalCounts(item);
          } catch {
            counts = null;
          }

          const skill = getSkillById(
            item.skillId
          );

          const verified = Boolean(
            skill &&
            skill.source === source &&
            counts
          );

          return {
            observationId:
              `${group.sessionId}:${index}`,

            source,

            skillId: skill?.id ?? null,

            skill: skill?.name ||
              item.skill ||
              "Unknown skill",

            section: skill?.section ||
              item.section ||
              "",

            type: normalizeEventType(
              item.type
            ),

            counts,

            notes: item.notes || "",

            verified,

            reportedActions:
              item.actions,

            reportedPercentage:
              item.percentage,

            reportedScore:
              item.score,

            firstHalf: null,

            secondHalf: null,

            liveActions: 0,

            periodConflict: false,
          };
        }
      ),
    };
  });
}

/* ---------- Complete dashboard ---------- */

export async function loadDashboard(body = {}) {
  const source = body.source ?? "weekly";

  if (!isValidSkillSource(source)) {
    fail(400, "Invalid dashboard source.");
  }

  const warnings = [];

  const [
    formsResult,
    historicalResult,
    savedResult,
  ] = await Promise.allSettled([
    loadForms(source),

    readHistoricalEntries(source),

    sessionOperationQueue(
      () => readLiveSnapshot()
    ),
  ]);

  const forms = formsResult.status === "fulfilled"
    ? formsResult.value
    : {
      title: "",
      tab: "",
      columns: [],
      rows: [],
      reviews: [],
      missingColumns: [],
      invalidDates: 0,
    };

  if (formsResult.status === "rejected") {
    console.error(
      "Dashboard forms:",
      formsResult.reason.message
    );

    warnings.push(
      "Google Form reviews could not be loaded."
    );
  }

  if (forms.warning) {
    warnings.push(forms.warning);
  }

  if (forms.invalidDates) {
    warnings.push(
      `${forms.invalidDates} Google Form reviews ` +
      "have no valid date and are excluded from date-based calculations."
    );
  }

  let historical = [];

  if (historicalResult.status === "fulfilled") {
    historical = dashboardHistoricalSessions(
      historicalResult.value,
      source
    );
  } else {
    console.error(
      "Dashboard skill log:",
      historicalResult.reason.message
    );

    warnings.push(
      "Historical skill log could not be loaded."
    );
  }

  let saved = [];

  if (savedResult.status === "fulfilled") {
    saved = dashboardSavedSessions(
      savedResult.value,
      source
    );
  } else {
    console.error(
      "Dashboard sessions:",
      savedResult.reason.message
    );

    warnings.push(
      "Finished sessions and live events could not be loaded."
    );
  }

  if (
    formsResult.status === "rejected" &&
    historicalResult.status === "rejected" &&
    savedResult.status === "rejected"
  ) {
    fail(
      502,
      "Dashboard data could not be loaded."
    );
  }

  const sessions = [
    ...saved,
    ...historical,
  ].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.savedAt.localeCompare(b.savedAt)
  );

  const conflicts = saved
    .flatMap(
      (session) => session.observations
    )
    .filter(
      (item) => item.periodConflict
    ).length;

  if (conflicts) {
    warnings.push(
      `${conflicts} observations have conflicting live histories. ` +
      "Their half-period results have been excluded."
    );
  }

  return {
    ok: true,

    source,

    today: todayISO(),

    loadedAt: new Date().toISOString(),

    title: forms.title,

    tab: forms.tab,

    columns: forms.columns,

    rows: forms.rows,

    reviews: forms.reviews,

    missingColumns: forms.missingColumns,

    sessions,

    warnings,
  };
}
