import {
  aggregateStatistics,
  determineTrend,
  goalProgress,
  mean,
  DEFAULT_PERCENTAGE_TREND,
} from "./scoring.js";

import {
  getSkills,
  getSkillById,
  isValidSkillSource,
} from "./skills.js";

import {
  isValidSessionDate,
} from "./observation.js";

export const MIN_ACTIONS =
  DEFAULT_PERCENTAGE_TREND.minimumObservations;

export const STRENGTH_PERCENTAGE = 80;

export const PRIORITY_PERCENTAGE = 60;

export const GOAL_METRICS = Object.freeze({
  percentage: "Raw percentage",
  highQualityRate: "3-point actions",
  atLeastTwoRate: "At least 2 points",
  zeroPointRate: "Reduce zero-point actions",
});

/* ---------- Exercise library ---------- */

export const EXERCISES = Object.freeze([
  {
    name: "First-touch gates",
    category: "First touch",
    minutes: 10,
    instructions:
      "Place two small gates beside the player. Pass the ball towards them. Use the first touch to move through either gate.",
    target:
      "Control 8 out of 10 passes through a gate.",
  },

  {
    name: "Pass and move",
    category: "Passing",
    minutes: 10,
    instructions:
      "Make three passing stations. After every pass, move to a different station and offer a new passing angle.",
    target:
      "Complete 10 accurate passes while moving.",
  },

  {
    name: "Shoulder check",
    category: "Scanning",
    minutes: 8,
    instructions:
      "A partner holds up coloured cones behind the receiver. The receiver checks their shoulder and calls the colour before controlling the pass.",
    target:
      "Identify the correct colour 8 times out of 10.",
  },

  {
    name: "Two-way dribbling",
    category: "Dribbling",
    minutes: 10,
    instructions:
      "Set up two exit gates. Approach a passive defender, use a body feint and dribble through the free gate.",
    target:
      "Keep possession during 7 out of 10 attempts.",
  },

  {
    name: "Weak-foot challenge",
    category: "Weak foot",
    minutes: 8,
    instructions:
      "Use the weaker foot for short passes against a wall or with a partner. Alternate receiving and passing.",
    target:
      "Complete 15 controlled passes.",
  },

  {
    name: "Find the free player",
    category: "Decision-making",
    minutes: 12,
    instructions:
      "Play a small 3 versus 1 possession game. Look for the free teammate before receiving the ball.",
    target:
      "Complete five consecutive passes.",
  },

  {
    name: "Move after passing",
    category: "Off-ball movement",
    minutes: 10,
    instructions:
      "Pass to a teammate and immediately move into an open passing lane. Avoid standing behind the defender.",
    target:
      "Create a new passing option after 8 of 10 passes.",
  },

  {
    name: "Controlled pressing",
    category: "Defending",
    minutes: 10,
    instructions:
      "A partner receives a pass. Approach at an angle, slow down under control and guide play towards the outside.",
    target:
      "Guide play outside in 6 of 10 attempts.",
  },

  {
    name: "Corner targets",
    category: "Shooting",
    minutes: 10,
    instructions:
      "Mark two target areas inside a goal. Take a controlled first touch and finish towards the selected target.",
    target:
      "Hit a target area 5 times in 10 attempts.",
  },

  {
    name: "Turn and escape",
    category: "Turning",
    minutes: 8,
    instructions:
      "Receive the ball near a cone. Turn into free space using different turns and accelerate away with control.",
    target:
      "Complete five controlled turns in each direction.",
  },

  {
    name: "Positive reset",
    category: "Mentality",
    minutes: 5,
    instructions:
      "During a small game, practise returning to the next action after a mistake. Encourage effort and trying again.",
    target:
      "Identify three examples of a positive response.",
  },

  {
    name: "Communication game",
    category: "Teamwork",
    minutes: 10,
    instructions:
      "Play a small passing game. Encourage useful calls such as turn, time, support and man on.",
    target:
      "Use five clear and helpful calls.",
  },
]);

/* ---------- Dates ---------- */

export function monthRange(month) {
  if (
    typeof month !== "string" ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)
  ) {
    throw new RangeError("Invalid month.");
  }

  const from = `${month}-01`;

  const date = new Date(`${from}T00:00:00Z`);

  date.setUTCMonth(date.getUTCMonth() + 1);
  date.setUTCDate(0);

  return {
    from,
    to: date.toISOString().slice(0, 10),
  };
}

export function previousMonth(month) {
  const { from } = monthRange(month);

  const date = new Date(`${from}T00:00:00Z`);

  date.setUTCMonth(date.getUTCMonth() - 1);

  return date.toISOString().slice(0, 7);
}

export function shiftDate(date, days) {
  if (
    !isValidSessionDate(date) ||
    !Number.isInteger(days)
  ) {
    throw new RangeError("Invalid date.");
  }

  const result = new Date(`${date}T00:00:00Z`);

  result.setUTCDate(result.getUTCDate() + days);

  return result.toISOString().slice(0, 10);
}

/* ---------- Session selection ---------- */

export function finishedSessions(
  sessions,
  from = "",
  to = ""
) {
  return sessions
    .filter((session) =>
      session.status === "finished" &&
      !session.deletedAt &&
      (!from || session.date >= from) &&
      (!to || session.date <= to)
    )
    .sort((a, b) =>
      a.date.localeCompare(b.date) ||
      String(a.createdAt ?? "").localeCompare(
        String(b.createdAt ?? "")
      )
    );
}

export function observationsFor(
  sessions,
  source,
  skillId = ""
) {
  if (!isValidSkillSource(source)) {
    throw new RangeError("Invalid assessment source.");
  }

  return sessions.flatMap((session) =>
    session.observations
      .filter((item) =>
        !item.deletedAt &&
        item.source === source &&
        (!skillId || item.skillId === skillId) &&
        getSkillById(item.skillId)?.source === source
      )
      .map((item) => ({
        ...item,
        date: session.date,
        sessionId: session.sessionId,
        position: session.position,
      }))
  );
}

/* ---------- Development report ---------- */

export function developmentReport(
  sessions,
  source,
  month,
  today = "9999-12-31"
) {
  const range = monthRange(month);

  const previousRange = monthRange(
    previousMonth(month)
  );

  const current = finishedSessions(
    sessions,
    range.from,
    range.to < today ? range.to : today
  );

  const previous = finishedSessions(
    sessions,
    previousRange.from,
    previousRange.to < today
      ? previousRange.to
      : today
  );

  const observations = observationsFor(
    current,
    source
  );

  const previousObservations = observationsFor(
    previous,
    source
  );

  const skills = getSkills(source).map((skill) => {
    const items = observations.filter(
      (item) => item.skillId === skill.id
    );

    const oldItems = previousObservations.filter(
      (item) => item.skillId === skill.id
    );

    const statistics = aggregateStatistics(items);

    const before = aggregateStatistics(oldItems);

    const trend = determineTrend({
      current: statistics.percentage,
      previous: before.percentage,

      currentObservations: statistics.actions,
      previousObservations: before.actions,
    });

    const recordedSessions = new Set(
      items
        .filter((item) =>
          item.counts.some((count) => count > 0)
        )
        .map((item) => item.sessionId)
    ).size;

    return {
      skillId: skill.id,
      name: skill.name,
      section: skill.section,
      source,
      statistics,
      before,
      trend,
      recordedSessions,
    };
  });

  const improved = skills
    .filter((item) => item.trend.direction > 0)
    .sort(
      (a, b) =>
        b.trend.difference - a.trend.difference
    );

  const strengths = skills
    .filter((item) =>
      item.statistics.actions >= MIN_ACTIONS &&
      item.recordedSessions >= 2 &&
      item.statistics.percentage >= STRENGTH_PERCENTAGE
    )
    .sort(
      (a, b) =>
        b.statistics.percentage -
        a.statistics.percentage
    );

  const priorities = skills
    .filter((item) =>
      item.statistics.actions >= MIN_ACTIONS &&
      item.statistics.percentage < PRIORITY_PERCENTAGE
    )
    .sort(
      (a, b) =>
        a.statistics.percentage -
        b.statistics.percentage
    );

  const needsObservations = skills
    .filter(
      (item) => item.statistics.actions < MIN_ACTIONS
    )
    .sort(
      (a, b) =>
        b.statistics.actions - a.statistics.actions
    );

  const statistics = aggregateStatistics(
    observations
  );

  return {
    source,
    month,
    range,
    current,
    previous,
    observations,
    statistics,
    skills,
    improved,
    strengths,
    priorities,
    needsObservations,

    latest: current.at(-1) ?? null,

    observedSkills: skills.filter(
      (item) => item.statistics.actions > 0
    ).length,

    playerRating: mean(
      current.map((item) => item.playerRating)
    ),

    playerEnjoyment: mean(
      current.map((item) => item.playerEnjoyment)
    ),

    minutes: current.reduce(
      (sum, item) =>
        sum + (item.durationMinutes ?? 0),
      0
    ),

    recordedDurations: current.filter(
      (item) => item.durationMinutes != null
    ).length,
  };
}

/* ---------- Goals ---------- */

export function skillStatistics(
  sessions,
  skillId,
  from = "",
  to = ""
) {
  const skill = getSkillById(skillId);

  if (!skill) {
    throw new RangeError("Unknown skill.");
  }

  const selected = finishedSessions(
    sessions,
    from,
    to
  );

  return aggregateStatistics(
    observationsFor(
      selected,
      skill.source,
      skillId
    )
  );
}

export function calculateGoal(
  goal,
  sessions,
  today
) {
  if (!Object.hasOwn(GOAL_METRICS, goal.metric)) {
    throw new RangeError("Invalid goal metric.");
  }

  const end =
    goal.dueDate < today
      ? goal.dueDate
      : today;

  const statistics = skillStatistics(
    sessions,
    goal.skillId,
    goal.date,
    end
  );

  const currentValue = statistics[goal.metric];

  const progress = goalProgress({
    startingValue: goal.baseline,
    currentValue,
    targetValue: goal.target,
  });

  const enoughActions =
    statistics.actions >= MIN_ACTIONS;

  let status = "In progress";

  if (goal.date > today) {
    status = "Not started";
  } else if (!enoughActions) {
    status = "More observations needed";
  } else if (progress.achieved) {
    status = "Achieved";
  } else if (goal.dueDate < today) {
    status = "Target not reached";
  }

  return {
    ...goal,
    currentValue,
    actions: statistics.actions,

    progress:
      enoughActions
        ? progress.progress
        : null,

    achieved:
      enoughActions && progress.achieved,

    status,
  };
}

/* ---------- Playing positions ---------- */

export function positionPerformance(
  sessions,
  source
) {
  const groups = new Map();

  for (const session of finishedSessions(sessions)) {
    const position = session.position?.trim();

    if (!position) {
      continue;
    }

    const items = observationsFor(
      [session],
      source
    );

    if (!items.length) {
      continue;
    }

    if (!groups.has(position)) {
      groups.set(position, {
        sessions: 0,
        observations: [],
      });
    }

    const group = groups.get(position);

    group.sessions++;

    group.observations.push(...items);
  }

  return [...groups.entries()]
    .map(([position, group]) => ({
      position,
      sessions: group.sessions,

      statistics: aggregateStatistics(
        group.observations
      ),
    }))
    .sort(
      (a, b) =>
        b.statistics.actions -
        a.statistics.actions
    );
}

/* ---------- Parent versus player ---------- */

export function evaluationComparison(
  sessions,
  records
) {
  const evaluations = new Map(
    records
      .filter((item) => item.kind === "evaluation")
      .map((item) => [
        item.sessionId,
        item,
      ])
  );

  const items = finishedSessions(sessions)
    .map((session) => {
      const parent = evaluations.get(
        session.sessionId
      );

      const playerRating =
        session.playerRating ?? null;

      const parentRating =
        parent?.rating ?? null;

      return {
        sessionId: session.sessionId,
        date: session.date,
        title: session.title || session.type,
        playerRating,
        parentRating,
        enjoyment: session.playerEnjoyment,
        notes: parent?.notes || "",

        difference:
          playerRating != null &&
          parentRating != null
            ? parentRating - playerRating
            : null,
      };
    })
    .reverse();

  const paired = items.filter(
    (item) => item.difference != null
  );

  return {
    items,
    pairedCount: paired.length,

    playerAverage: mean(
      paired.map((item) => item.playerRating)
    ),

    parentAverage: mean(
      paired.map((item) => item.parentRating)
    ),

    difference: mean(
      paired.map((item) => item.difference)
    ),
  };
}

/* ---------- Personal achievements ---------- */

export function achievementTimeline(
  sessions,
  records,
  today
) {
  const items = [];

  const completed = finishedSessions(
    sessions,
    "",
    today
  );

  const sessionMilestones = [
    1, 5, 10, 25, 50, 75, 100, 150, 200, 250, 500,
  ];

  for (const count of sessionMilestones) {
    if (completed.length >= count) {
      items.push({
        date: completed[count - 1].date,

        title:
          count === 1
            ? "First finished session"
            : `${count} finished sessions`,

        type: "Session milestone",
      });
    }
  }

  let totalActions = 0;

  const actionMilestones = [
    10, 50, 100, 250, 500,
    1000, 2500, 5000, 10000,
  ];

  const awarded = new Set();

  for (const session of completed) {
    for (const observation of session.observations) {
      if (!observation.deletedAt) {
        totalActions += observation.counts.reduce(
          (sum, value) => sum + value,
          0
        );
      }
    }

    for (const count of actionMilestones) {
      if (
        totalActions >= count &&
        !awarded.has(count)
      ) {
        awarded.add(count);

        items.push({
          date: session.date,
          title: `${count.toLocaleString()} recorded actions`,
          type: "Observation milestone",
        });
      }
    }
  }

  for (const record of records) {
    if (
      record.kind === "milestone" &&
      record.date <= today
    ) {
      items.push({
        date: record.date,
        title: record.title,
        notes: record.notes,
        type: "Personal achievement",
      });
    }

    if (
      record.kind === "activity" &&
      record.completed &&
      record.date <= today
    ) {
      items.push({
        date: record.date,
        title: record.title,
        notes: `${record.minutes} minutes`,
        type: "Training completed",
      });
    }

    if (
      record.kind === "goal" &&
      record.dueDate <= today
    ) {
      const result = calculateGoal(
        record,
        sessions,
        today
      );

      if (result.achieved) {
        items.push({
          date: record.dueDate,
          title: record.title,
          type: "Goal achieved at review",
        });
      }
    }
  }

  return items.sort(
    (a, b) => b.date.localeCompare(a.date)
  );
}
