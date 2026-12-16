import {
  aggregateStatistics,
  statisticsFromCounts,
  scoreForSource,
  mean,
  movingAverage,
  determineTrend,
  DEFAULT_RATING_TREND,
  DEFAULT_PERCENTAGE_TREND,
} from "./scoring.js";

import {
  getSkills,
  getSkillById,
  normalizeSkillName,
  isValidSkillSource,
} from "./skills.js";

import {
  isValidSessionDate,
} from "./observation.js";

export const DASHBOARD_VERSION = "1.0.0";

export const DASHBOARD_WINDOWS = Object.freeze([
  3,
  5,
  10,
]);

export const DASHBOARD_MIN_ACTIONS =
  DEFAULT_PERCENTAGE_TREND.minimumObservations;

export const DASHBOARD_MIN_REVIEWS =
  DEFAULT_RATING_TREND.minimumObservations;

/* ---------- General helpers ---------- */

function requireSource(source) {
  if (!isValidSkillSource(source)) {
    throw new RangeError(
      "Invalid dashboard source."
    );
  }
}

function text(value) {
  return String(value ?? "").trim();
}

function numeric(value) {
  if (
    value == null ||
    typeof value === "boolean" ||
    text(value) === ""
  ) {
    return null;
  }

  const result = Number(
    text(value).replace(",", ".")
  );

  return Number.isFinite(result)
    ? result
    : null;
}

function rating(value) {
  const result = numeric(value);

  return result != null &&
    result >= 1 &&
    result <= 5
    ? result
    : null;
}

function sortDates(a, b) {
  return (
    a.date.localeCompare(b.date) ||
    String(a.savedAt ?? "").localeCompare(
      String(b.savedAt ?? "")
    )
  );
}

export function normalizeEventType(value) {
  const original = text(value);

  const normalized = original
    .toLowerCase()
    .replace(/[\s-]+/g, "");

  switch (normalized) {
    case "training":
      return "Training";

    case "individualtraining":
      return "Individual training";

    case "match":
      return "Match";

    case "tournament":
      return "Tournament";

    case "freeplay":
      return "Free play";

    default:
      return original || "Unknown";
  }
}

export function eventCategory(value) {
  const type = normalizeEventType(value);

  if (
    type === "Training" ||
    type === "Individual training"
  ) {
    return "Training";
  }

  if (
    type === "Match" ||
    type === "Tournament"
  ) {
    return "Match";
  }

  return type;
}

/* ---------- Dates ---------- */

export function dashboardDate(value) {
  if (typeof value === "number") {
    const date = new Date(
      Math.round(
        (value - 25569) * 86400000
      )
    );

    if (!Number.isFinite(date.getTime())) {
      return null;
    }

    return date.toISOString().slice(0, 10);
  }

  const original = text(value);

  const iso = original.match(
    /^\d{4}-\d{2}-\d{2}/
  );

  if (iso && isValidSessionDate(iso[0])) {
    return iso[0];
  }

  const american = original.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})/
  );

  if (american) {
    const date =
      `${american[3]}-` +
      `${american[1].padStart(2, "0")}-` +
      `${american[2].padStart(2, "0")}`;

    return isValidSessionDate(date)
      ? date
      : null;
  }

  const european = original.match(
    /^(\d{1,2})[.-](\d{1,2})[.-](\d{4})/
  );

  if (european) {
    const date =
      `${european[3]}-` +
      `${european[2].padStart(2, "0")}-` +
      `${european[1].padStart(2, "0")}`;

    return isValidSessionDate(date)
      ? date
      : null;
  }

  return null;
}

export function dashboardShiftDays(date, days) {
  if (
    !isValidSessionDate(date) ||
    !Number.isInteger(days)
  ) {
    throw new RangeError("Invalid date.");
  }

  const result = new Date(
    `${date}T00:00:00Z`
  );

  result.setUTCDate(
    result.getUTCDate() + days
  );

  return result.toISOString().slice(0, 10);
}

/* ---------- Google Form conversion ---------- */

export function prepareFormReviews(
  data,
  source
) {
  requireSource(source);

  const columns = data?.columns ?? [];

  const rows = data?.rows ?? [];

  const indexes = new Map(
    columns.map((column, index) => [
      normalizeSkillName(column.name),
      index,
    ])
  );

  function column(...names) {
    for (const name of names) {
      const index = indexes.get(
        normalizeSkillName(name)
      );

      if (index !== undefined) {
        return index;
      }
    }

    return -1;
  }

  const dateIndex = column(
    "Date of event",
    "Session date",
    "Date"
  );

  const timestampIndex = column(
    "Timestamp",
    "Saved at"
  );

  const fallbackDate = columns.findIndex(
    (item) => item.type === "date"
  );

  const typeIndex = source === "weekly"
    ? column("Type", "Event")
    : column("Event", "Type");

  const opponentIndex = column(
    "Opponent level"
  );

  const positionIndex = column(
    "Playing position",
    "Position"
  );

  const videoIndex = column(
    "Video analysis?",
    "Video analysis"
  );

  const skills = getSkills(source).map(
    (skill) => ({
      skill,

      index: column(
        skill.dashboardName
      ),

      notesIndex: column(
        `${skill.dashboardName} count`,
        `${skill.dashboardName} notes`
      ),
    })
  );

  const missingColumns = skills
    .filter((item) => item.index === -1)
    .map(
      (item) => item.skill.dashboardName
    );

  const reviews = [];

  let invalidDates = 0;

  rows.forEach((row, index) => {
    const date =
      dashboardDate(row[dateIndex]) ||
      dashboardDate(row[timestampIndex]) ||
      dashboardDate(row[fallbackDate]);

    if (!date) {
      invalidDates++;
    }

    const ratings = {};

    const notes = {};

    for (const item of skills) {
      const value = rating(
        row[item.index]
      );

      if (value != null) {
        ratings[item.skill.id] = value;
      }

      const note = text(
        row[item.notesIndex]
      );

      if (note) {
        notes[item.skill.id] = note;
      }
    }

    reviews.push({
      reviewId: `form:${source}:${index + 1}`,

      source,

      date: date ?? "",

      savedAt: text(
        row[timestampIndex]
      ),

      type: normalizeEventType(
        row[typeIndex]
      ),

      opponentLevel: text(
        row[opponentIndex]
      ),

      position: text(
        row[positionIndex]
      ),

      video: text(
        row[videoIndex]
      ),

      ratings,

      notes,

      rowIndex: index,
    });
  });

  return {
    reviews: reviews.sort(sortDates),

    missingColumns,

    invalidDates,
  };
}

/* ---------- Filters ---------- */

function matchesContext(item, filters) {
  if (
    filters.from &&
    (
      !item.date ||
      item.date < filters.from
    )
  ) {
    return false;
  }

  if (
    filters.to &&
    (
      !item.date ||
      item.date > filters.to
    )
  ) {
    return false;
  }

  if (
    filters.type &&
    normalizeEventType(item.type) !==
      filters.type
  ) {
    return false;
  }

  if (
    filters.opponentLevel &&
    item.opponentLevel !==
      filters.opponentLevel
  ) {
    return false;
  }

  if (
    filters.position &&
    item.position !== filters.position
  ) {
    return false;
  }

  if (
    filters.video &&
    item.video !== filters.video
  ) {
    return false;
  }

  return true;
}

export function filterDashboardData(
  data,
  filters = {}
) {
  const source = filters.source ?? "weekly";

  requireSource(source);

  if (
    filters.from &&
    !isValidSessionDate(filters.from)
  ) {
    throw new RangeError("Invalid start date.");
  }

  if (
    filters.to &&
    !isValidSessionDate(filters.to)
  ) {
    throw new RangeError("Invalid end date.");
  }

  if (
    filters.from &&
    filters.to &&
    filters.from > filters.to
  ) {
    throw new RangeError(
      "The start date must be before the end date."
    );
  }

  const mode = filters.mode ?? "combined";

  const skillId = filters.skillId || "";

  if (skillId) {
    const skill = getSkillById(skillId);

    if (!skill || skill.source !== source) {
      throw new RangeError(
        "Invalid skill filter."
      );
    }
  }

  const reviews = (
    mode === "observations"
      ? []
      : data.reviews ?? []
  ).filter((item) =>
    item.source === source &&
    matchesContext(item, filters) &&
    (
      !skillId ||
      Number.isFinite(
        item.ratings[skillId]
      ) ||
      Boolean(item.notes?.[skillId])
    )
  );

  const sessions = [];

  if (mode !== "forms") {
    for (const session of data.sessions ?? []) {
      if (
        session.deletedAt ||
        !["finished", "historical"]
          .includes(session.status)
      ) {
        continue;
      }

      if (
        filters.origin === "sessions" &&
        session.historical
      ) {
        continue;
      }

      if (
        filters.origin === "historical" &&
        !session.historical
      ) {
        continue;
      }

      const observations = (
        session.observations ?? []
      ).filter((item) => {
        if (
          item.deletedAt ||
          item.source !== source
        ) {
          return false;
        }

        if (
          skillId &&
          item.skillId !== skillId
        ) {
          return false;
        }

        return matchesContext({
          ...session,

          type: item.type || session.type,
        }, filters);
      });

      if (!observations.length) {
        continue;
      }

      sessions.push({
        ...session,
        observations,
      });
    }
  }

  const observations = sessions.flatMap(
    (session) =>
      session.observations.map((item) => ({
        ...item,

        sessionId: session.sessionId,

        date: session.date,

        title: session.title,

        historical: session.historical,

        type: normalizeEventType(
          item.type || session.type
        ),

        position: session.position,

        opponentLevel: session.opponentLevel,

        video: session.video,
      }))
  );

  return {
    source,

    reviews: [...reviews].sort(sortDates),

    sessions: [...sessions].sort(sortDates),

    observations: observations.sort(sortDates),
  };
}

/* ---------- Verified observations ---------- */

export function verifiedObservations(items) {
  return items.filter(
    (item) =>
      !item.deletedAt &&
      item.verified === true &&
      Array.isArray(item.counts) &&
      Boolean(getSkillById(item.skillId))
  );
}

export function dashboardStatistics(items) {
  return aggregateStatistics(
    verifiedObservations(items).map(
      (item) => ({
        counts: item.counts,
      })
    )
  );
}

/* ---------- Form ratings ---------- */

export function formReviewRating(
  review,
  skillId = ""
) {
  if (skillId) {
    return review.ratings[skillId] ?? null;
  }

  return mean(
    Object.values(review.ratings)
  );
}

export function formAverage(
  reviews,
  skillId = ""
) {
  return mean(
    reviews.map(
      (review) =>
        formReviewRating(review, skillId)
    )
  );
}

/* ---------- Trends ---------- */

function splitDates(items, windowSize) {
  const dates = [
    ...new Set(
      items.map(
        (item) => item.date
      ).filter(Boolean)
    ),
  ].sort();

  const currentDates = new Set(
    dates.slice(-windowSize)
  );

  const previousDates = new Set(
    dates.slice(
      -windowSize * 2,
      -windowSize
    )
  );

  return {
    current: items.filter(
      (item) =>
        currentDates.has(item.date)
    ),

    previous: items.filter(
      (item) =>
        previousDates.has(item.date)
    ),
  };
}

export function formTrend(
  reviews,
  skillId = "",
  windowSize = 3
) {
  const recorded = reviews.filter(
    (item) =>
      item.date &&
      Number.isFinite(
        formReviewRating(item, skillId)
      )
  );

  const {
    current,
    previous,
  } = splitDates(recorded, windowSize);

  const recent = formAverage(
    current,
    skillId
  );

  const before = formAverage(
    previous,
    skillId
  );

  return {
    recent,

    before,

    currentCount: current.length,

    previousCount: previous.length,

    ...determineTrend({
      current: recent,

      previous: before,

      currentObservations: current.length,

      previousObservations: previous.length,

      thresholds: DEFAULT_RATING_TREND,
    }),
  };
}

export function observationTrend(
  observations,
  windowSize = 3
) {
  const recorded = verifiedObservations(
    observations
  ).filter(
    (item) =>
      item.date &&
      item.counts.some(
        (count) => count > 0
      )
  );

  const {
    current,
    previous,
  } = splitDates(
    recorded,
    windowSize
  );

  const recent = dashboardStatistics(
    current
  );

  const before = dashboardStatistics(
    previous
  );

  return {
    recent: recent.percentage,

    before: before.percentage,

    currentCount: recent.actions,

    previousCount: before.actions,

    ...determineTrend({
      current: recent.percentage,

      previous: before.percentage,

      currentObservations: recent.actions,

      previousObservations: before.actions,

      thresholds: DEFAULT_PERCENTAGE_TREND,
    }),
  };
}

/* ---------- Skill comparison ---------- */

export function dashboardSkills(
  data,
  windowSize = 3
) {
  requireSource(data.source);

  return getSkills(data.source)
    .map((skill) => {
      const observations =
        data.observations.filter(
          (item) =>
            item.skillId === skill.id
        );

      const reviews = data.reviews.filter(
        (review) =>
          Number.isFinite(
            review.ratings[skill.id]
          )
      );

      const statistics =
        dashboardStatistics(observations);

      const sessionIds = new Set(
        observations
          .filter(
            (item) => !item.historical
          )
          .map(
            (item) => item.sessionId
          )
      );

      return {
        skillId: skill.id,

        name: skill.name,

        section: skill.section,

        source: skill.source,

        formRating: formAverage(
          reviews,
          skill.id
        ),

        formCount: reviews.length,

        calculatedRating: scoreForSource(
          data.source,
          statistics
        ),

        statistics,

        observations: observations.length,

        sessions: sessionIds.size,

        notes: observations.filter(
          (item) => Boolean(item.notes)
        ).length,

        enoughActions:
          statistics.actions >=
          DASHBOARD_MIN_ACTIONS,

        enoughReviews:
          reviews.length >=
          DASHBOARD_MIN_REVIEWS,

        formTrend: formTrend(
          reviews,
          skill.id,
          windowSize
        ),

        observationTrend: observationTrend(
          observations,
          windowSize
        ),
      };
    });
}

/* ---------- Daily chart data ---------- */

function groupBy(items, getKey) {
  const groups = new Map();

  for (const item of items) {
    const key = getKey(item);

    if (!key) {
      continue;
    }

    if (!groups.has(key)) {
      groups.set(key, []);
    }

    groups.get(key).push(item);
  }

  return groups;
}

export function dashboardSeries(
  data,
  skillId = "",
  windowSize = 3
) {
  requireSource(data.source);

  if (!DASHBOARD_WINDOWS.includes(windowSize)) {
    throw new RangeError(
      "Invalid moving average window."
    );
  }

  const forms = groupBy(
    data.reviews.filter(
      (review) =>
        Number.isFinite(
          formReviewRating(
            review,
            skillId
          )
        )
    ),

    (item) => item.date
  );

  const observations = groupBy(
    verifiedObservations(
      data.observations
    ).filter(
      (item) =>
        (
          !skillId ||
          item.skillId === skillId
        ) &&
        item.counts.some(
          (count) => count > 0
        )
    ),

    (item) => item.date
  );

  const formDates = [...forms.keys()]
    .sort();

  const observationDates = [
    ...observations.keys(),
  ].sort();

  const formValues = formDates.map(
    (date) =>
      formAverage(
        forms.get(date),
        skillId
      )
  );

  const observationStatistics =
    observationDates.map(
      (date) =>
        dashboardStatistics(
          observations.get(date)
        )
    );

  const percentages =
    observationStatistics.map(
      (item) => item.percentage
    );

  const scores =
    observationStatistics.map(
      (item) =>
        scoreForSource(data.source, item)
    );

  const formMoving = movingAverage(
    formValues,
    windowSize
  );

  const percentageMoving = movingAverage(
    percentages,
    windowSize
  );

  const labels = [
    ...new Set([
      ...formDates,
      ...observationDates,
    ]),
  ].sort();

  function align(dates, values) {
    const byDate = new Map(
      dates.map(
        (date, index) => [
          date,
          values[index],
        ]
      )
    );

    return labels.map(
      (date) => byDate.get(date) ?? null
    );
  }

  return {
    labels,

    form: align(
      formDates,
      formValues
    ),

    formMoving: align(
      formDates,
      formMoving
    ),

    calculated: align(
      observationDates,
      scores
    ),

    percentage: align(
      observationDates,
      percentages
    ),

    percentageMoving: align(
      observationDates,
      percentageMoving
    ),

    actions: align(
      observationDates,

      observationStatistics.map(
        (item) => item.actions
      )
    ),
  };
}

/* ---------- Context comparisons ---------- */

export function compareDashboardGroups(
  data,
  field,
  skillId = ""
) {
  const validFields = [
    "category",
    "opponentLevel",
    "position",
    "origin",
  ];

  if (!validFields.includes(field)) {
    throw new RangeError(
      "Invalid comparison field."
    );
  }

  function groupName(item) {
    if (field === "category") {
      const category = eventCategory(
        item.type
      );

      return ["Training", "Match"]
        .includes(category)
        ? category
        : null;
    }

    if (field === "opponentLevel") {
      if (
        eventCategory(item.type) !== "Match"
      ) {
        return null;
      }

      return ["A", "B", "C", "Mixed"]
        .includes(item.opponentLevel)
        ? item.opponentLevel
        : null;
    }

    if (field === "position") {
      return text(item.position) || null;
    }

    if (field === "origin") {
      return item.historical
        ? "Skill log"
        : "Finished sessions";
    }

    return null;
  }

  const reviews = field === "origin"
    ? new Map()
    : groupBy(
      data.reviews,
      groupName
    );

  const observations = groupBy(
    data.observations.filter(
      (item) =>
        !skillId ||
        item.skillId === skillId
    ),

    groupName
  );

  const names = [
    ...new Set([
      ...reviews.keys(),
      ...observations.keys(),
    ]),
  ].sort();

  return names.map((name) => {
    const formItems = (
      reviews.get(name) ?? []
    ).filter(
      (item) =>
        Number.isFinite(
          formReviewRating(item, skillId)
        )
    );

    const items = observations.get(name) ?? [];

    const statistics =
      dashboardStatistics(items);

    return {
      name,

      formRating: formAverage(
        formItems,
        skillId
      ),

      formCount: formItems.length,

      calculatedRating: scoreForSource(
        data.source,
        statistics
      ),

      statistics,

      sessions: new Set(
        items
          .filter(
            (item) => !item.historical
          )
          .map(
            (item) => item.sessionId
          )
      ).size,
    };
  });
}

/* ---------- Half comparison ---------- */

export function dashboardHalves(
  data,
  skillId = ""
) {
  const observations = data.observations
    .filter(
      (item) =>
        !item.historical &&
        eventCategory(item.type) === "Match" &&
        (
          !skillId ||
          item.skillId === skillId
        )
    );

  function period(field) {
    return aggregateStatistics(
      observations
        .filter(
          (item) =>
            Array.isArray(item[field])
        )
        .map(
          (item) => ({
            counts: item[field],
          })
        )
    );
  }

  const first = period("firstHalf");

  const second = period("secondHalf");

  const trend = determineTrend({
    current: second.percentage,

    previous: first.percentage,

    currentObservations: second.actions,

    previousObservations: first.actions,

    thresholds: DEFAULT_PERCENTAGE_TREND,
  });

  return {
    first,

    second,

    trend,

    difference:
      first.percentage != null &&
      second.percentage != null
        ? second.percentage -
          first.percentage
        : null,
  };
}

/* ---------- Heatmap ---------- */

export function dashboardHeatmap(
  data,
  maximumMonths = 12
) {
  const recorded = verifiedObservations(
    data.observations
  ).filter(
    (item) =>
      item.date &&
      item.counts.some(
        (count) => count > 0
      )
  );

  const months = [
    ...new Set(
      recorded.map(
        (item) => item.date.slice(0, 7)
      )
    ),
  ].sort().slice(-maximumMonths);

  const groups = groupBy(
    recorded,

    (item) =>
      `${item.skillId}:${item.date.slice(0, 7)}`
  );

  const skills = getSkills(data.source)
    .map((skill) => ({
      skillId: skill.id,

      name: skill.name,

      section: skill.section,

      cells: months.map((month) => {
        const items = groups.get(
          `${skill.id}:${month}`
        ) ?? [];

        const statistics =
          dashboardStatistics(items);

        return {
          month,

          percentage:
            statistics.percentage,

          actions:
            statistics.actions,

          sufficient:
            statistics.actions >=
            DASHBOARD_MIN_ACTIONS,
        };
      }),
    }));

  return {
    months,
    skills,
  };
}

/* ---------- Complete overview ---------- */

export function dashboardOverview(
  data,
  skillId = "",
  windowSize = 3
) {
  const statistics = dashboardStatistics(
    data.observations
  );

  const skills = dashboardSkills(
    data,
    windowSize
  ).filter(
    (item) =>
      !skillId ||
      item.skillId === skillId
  );

  const recordedReviews = data.reviews.filter(
    (review) =>
      Number.isFinite(
        formReviewRating(review, skillId)
      )
  );

  return {
    reviews: recordedReviews.length,

    formRating: formAverage(
      recordedReviews,
      skillId
    ),

    calculatedRating: scoreForSource(
      data.source,
      statistics
    ),

    statistics,

    sessions: data.sessions.filter(
      (item) => !item.historical
    ).length,

    historicalGroups: data.sessions.filter(
      (item) => item.historical
    ).length,

    historicalObservations:
      data.observations.filter(
        (item) => item.historical
      ).length,

    observations: data.observations.length,

    notesOnly: data.observations.filter(
      (item) =>
        item.verified &&
        item.counts.every(
          (count) => count === 0
        ) &&
        item.notes
    ).length,

    unverified: data.observations.filter(
      (item) => !item.verified
    ).length,

    observedSkills: skills.filter(
      (item) => item.statistics.actions > 0
    ).length,

    sufficientlyObservedSkills:
      skills.filter(
        (item) => item.enoughActions
      ).length,

    totalSkills: skills.length,

    skills,

    formTrend: formTrend(
      recordedReviews,
      skillId,
      windowSize
    ),

    observationTrend: observationTrend(
      data.observations,
      windowSize
    ),
  };
}

/* ---------- Empty statistics ---------- */

export function emptyDashboardStatistics() {
  return statisticsFromCounts(
    [0, 0, 0, 0]
  );
}
