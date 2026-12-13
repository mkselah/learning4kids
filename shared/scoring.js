/**
 * Learning4Kids
 * Shared scoring and statistical calculations.
 *
 * This module is designed to work in:
 * - Node.js
 * - Browser ES modules
 *
 * It must not depend on:
 * - document
 * - window
 * - localStorage
 * - process.env
 * - Node.js-specific modules
 */

export const SCORING_VERSION = "1.0.0";

export const MIN_ACTION_POINTS = 0;

export const MAX_ACTION_POINTS = 3;

/**
 * Monthly percentage-to-score conversion.
 *
 * The upper boundary is exclusive except for 100%.
 */
export const MONTHLY_SCALE = Object.freeze([
  Object.freeze({
    from: 80,
    to: 100,
    score: 5,
    label: "80–100%",
  }),
  Object.freeze({
    from: 60,
    to: 80,
    score: 4,
    label: "60–<80%",
  }),
  Object.freeze({
    from: 40,
    to: 60,
    score: 3,
    label: "40–<60%",
  }),
  Object.freeze({
    from: 20,
    to: 40,
    score: 2,
    label: "20–<40%",
  }),
  Object.freeze({
    from: 0,
    to: 20,
    score: 1,
    label: "0–<20%",
  }),
]);

/**
 * Practical observation coverage guidelines.
 *
 * These indicators are not statistical confidence levels.
 */
export const DEFAULT_COVERAGE_THRESHOLDS = Object.freeze({
  limited: 5,
  moderate: 10,
  good: 20,
  extensive: 40,
});

/**
 * Practical consistency guidelines.
 *
 * Standard deviation is calculated on the 0–3 action scale.
 * These thresholds are configurable and are not validated
 * measures of player ability.
 */
export const DEFAULT_CONSISTENCY_THRESHOLDS = Object.freeze({
  moderate: 0.5,
  high: 1.1,
});

/**
 * Trend thresholds for ratings on a five-point scale.
 */
export const DEFAULT_RATING_TREND = Object.freeze({
  change: 0.1,
  strongChange: 0.3,
  minimumObservations: 3,
});

/**
 * Trend thresholds for raw skill-log percentages.
 *
 * Values are percentage points, not relative percentages.
 */
export const DEFAULT_PERCENTAGE_TREND = Object.freeze({
  change: 3,
  strongChange: 8,
  minimumObservations: 10,
});

/**
 * Round a finite number.
 *
 * Missing values remain null.
 */
export function roundNumber(value, decimals = 2) {
  if (!Number.isFinite(value)) {
    return null;
  }

  if (
    !Number.isInteger(decimals) ||
    decimals < 0 ||
    decimals > 10
  ) {
    throw new RangeError(
      "Decimals must be an integer between 0 and 10."
    );
  }

  const factor = 10 ** decimals;

  return Math.round(value * factor) / factor;
}

/**
 * Validate a percentage without silently clamping invalid input.
 */
export function isValidPercentage(value) {
  return (
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 100
  );
}

/**
 * Validate a single action score.
 */
export function isValidActionPoint(value) {
  return (
    Number.isInteger(value) &&
    value >= MIN_ACTION_POINTS &&
    value <= MAX_ACTION_POINTS
  );
}

/**
 * Validate the complete action sequence.
 *
 * Empty arrays are allowed because notes-only observations
 * are supported.
 */
export function validateTaps(taps) {
  if (!Array.isArray(taps)) {
    throw new TypeError("Actions must be an array.");
  }

  for (let i = 0; i < taps.length; i++) {
    if (!isValidActionPoint(taps[i])) {
      throw new RangeError(
        `Invalid action at index ${i}. Expected an integer from 0 to 3.`
      );
    }
  }

  return true;
}

/**
 * Convert a raw percentage into a monthly rating.
 *
 * Missing observations return null, never zero or score 1.
 */
export function monthlyScore(percentage) {
  if (percentage == null) {
    return null;
  }

  if (!isValidPercentage(percentage)) {
    throw new RangeError(
      "Percentage must be between 0 and 100."
    );
  }

  const row = MONTHLY_SCALE.find(
    (item) => percentage >= item.from
  );

  return row.score;
}

/**
 * Calculate a percentage from points and maximum points.
 */
export function calculatePercentage(points, maximumPoints) {
  if (
    !Number.isFinite(points) ||
    !Number.isFinite(maximumPoints) ||
    points < 0 ||
    maximumPoints < 0 ||
    points > maximumPoints
  ) {
    throw new RangeError(
      "Invalid points or maximum points."
    );
  }

  if (maximumPoints === 0) {
    return null;
  }

  return (points * 100) / maximumPoints;
}

/**
 * Calculate a rate as a percentage.
 */
export function calculateRate(count, total) {
  if (
    !Number.isInteger(count) ||
    !Number.isInteger(total) ||
    count < 0 ||
    total < 0 ||
    count > total
  ) {
    throw new RangeError(
      "Invalid count or total."
    );
  }

  if (total === 0) {
    return null;
  }

  return (count * 100) / total;
}

/**
 * Calculate an arithmetic mean.
 *
 * Missing values are ignored.
 * Zero is a valid observation.
 */
export function mean(values) {
  if (!Array.isArray(values)) {
    throw new TypeError("Values must be an array.");
  }

  const valid = values.filter(Number.isFinite);

  if (!valid.length) {
    return null;
  }

  return valid.reduce(
    (sum, value) => sum + value,
    0
  ) / valid.length;
}

/**
 * Calculate population standard deviation.
 *
 * This matches the calculation in the original guide.
 */
export function standardDeviation(values) {
  if (!Array.isArray(values)) {
    throw new TypeError("Values must be an array.");
  }

  const valid = values.filter(Number.isFinite);

  if (!valid.length) {
    return null;
  }

  const average = mean(valid);

  const variance = valid.reduce(
    (sum, value) => sum + (value - average) ** 2,
    0
  ) / valid.length;

  return Math.sqrt(variance);
}

/**
 * Count actions by point value.
 *
 * Result:
 * [numberOfZeros, numberOfOnes, numberOfTwos, numberOfThrees]
 */
export function countActions(taps) {
  validateTaps(taps);

  const counts = [0, 0, 0, 0];

  for (const point of taps) {
    counts[point]++;
  }

  return counts;
}

/**
 * Validate a four-element action distribution.
 */
export function validateCounts(counts) {
  if (!Array.isArray(counts) || counts.length !== 4) {
    throw new TypeError(
      "Action counts must contain exactly four values."
    );
  }

  for (let i = 0; i < counts.length; i++) {
    const count = counts[i];

    if (!Number.isSafeInteger(count) || count < 0) {
      throw new RangeError(
        `Invalid action count at index ${i}.`
      );
    }
  }

  return true;
}

/**
 * Determine observation coverage.
 */
export function observationCoverage(
  actions,
  thresholds = DEFAULT_COVERAGE_THRESHOLDS
) {
  if (!Number.isSafeInteger(actions) || actions < 0) {
    throw new RangeError(
      "Action count must be a non-negative integer."
    );
  }

  const {
    limited,
    moderate,
    good,
    extensive,
  } = thresholds;

  if (
    ![limited, moderate, good, extensive].every(
      (value) => Number.isInteger(value) && value > 0
    ) ||
    limited >= moderate ||
    moderate >= good ||
    good >= extensive
  ) {
    throw new RangeError(
      "Invalid observation coverage thresholds."
    );
  }

  if (actions === 0) {
    return {
      id: "none",
      label: "Not observed",
      color: "#94a3b8",
      level: 0,
    };
  }

  if (actions < limited) {
    return {
      id: "very-limited",
      label: "Very limited",
      color: "#dc2626",
      level: 1,
    };
  }

  if (actions < moderate) {
    return {
      id: "limited",
      label: "Limited",
      color: "#ea580c",
      level: 2,
    };
  }

  if (actions < good) {
    return {
      id: "moderate",
      label: "Moderate",
      color: "#ca8a04",
      level: 3,
    };
  }

  if (actions < extensive) {
    return {
      id: "good",
      label: "Good coverage",
      color: "#16a34a",
      level: 4,
    };
  }

  return {
    id: "extensive",
    label: "Extensive coverage",
    color: "#15803d",
    level: 5,
  };
}

/**
 * Interpret standard deviation on the 0–3 action scale.
 */
export function consistencyIndicator(
  deviation,
  actions,
  thresholds = DEFAULT_CONSISTENCY_THRESHOLDS
) {
  if (!Number.isSafeInteger(actions) || actions < 0) {
    throw new RangeError(
      "Action count must be a non-negative integer."
    );
  }

  if (
    !Number.isFinite(thresholds.moderate) ||
    !Number.isFinite(thresholds.high) ||
    thresholds.moderate < 0 ||
    thresholds.high <= thresholds.moderate
  ) {
    throw new RangeError(
      "Invalid consistency thresholds."
    );
  }

  if (actions < 2 || deviation == null) {
    return {
      id: "insufficient",
      label: "Not enough observations",
      description:
        "More observations are required to describe variation.",
    };
  }

  if (!Number.isFinite(deviation) || deviation < 0) {
    throw new RangeError(
      "Standard deviation must be a non-negative number."
    );
  }

  if (deviation < thresholds.moderate) {
    return {
      id: "low",
      label: "Low variation",
      description:
        "The recorded action scores are relatively similar.",
    };
  }

  if (deviation < thresholds.high) {
    return {
      id: "moderate",
      label: "Moderate variation",
      description:
        "The recorded action scores show some variation.",
    };
  }

  return {
    id: "high",
    label: "High variation",
    description:
      "The recorded action scores vary considerably.",
  };
}

/**
 * Calculate complete observation statistics from action counts.
 *
 * This allows historical observations and aggregated observations
 * to be calculated without reconstructing individual action arrays.
 */
export function statisticsFromCounts(counts) {
  validateCounts(counts);

  const safeCounts = [...counts];

  const actions = safeCounts.reduce(
    (sum, count) => sum + count,
    0
  );

  const points = safeCounts.reduce(
    (sum, count, point) => sum + count * point,
    0
  );

  const maxPoints = actions * MAX_ACTION_POINTS;

  if (
    !Number.isSafeInteger(actions) ||
    !Number.isSafeInteger(points) ||
    !Number.isSafeInteger(maxPoints)
  ) {
    throw new RangeError(
      "The observation total is too large."
    );
  }

  const percentage = calculatePercentage(
    points,
    maxPoints
  );

  const average = actions > 0
    ? points / actions
    : null;

  let deviation = null;

  if (actions > 0) {
    const variance = safeCounts.reduce(
      (sum, count, point) =>
        sum + count * (point - average) ** 2,
      0
    ) / actions;

    deviation = Math.sqrt(variance);
  }

  const distribution = safeCounts.map(
    (count, point) => ({
      point,
      count,
      percentage: calculateRate(count, actions),
    })
  );

  const highQualityActions = safeCounts[3];

  const atLeastTwoActions =
    safeCounts[2] + safeCounts[3];

  const belowTwoActions =
    safeCounts[0] + safeCounts[1];

  const zeroPointActions = safeCounts[0];

  return {
    scoringVersion: SCORING_VERSION,

    actions,
    points,
    maxPoints,

    average,
    percentage,

    weeklyScore: average,
    monthlyScore: monthlyScore(percentage),

    standardDeviation: deviation,

    counts: safeCounts,
    distribution,

    highQualityActions,
    atLeastTwoActions,
    belowTwoActions,
    zeroPointActions,

    highQualityRate: calculateRate(
      highQualityActions,
      actions
    ),

    atLeastTwoRate: calculateRate(
      atLeastTwoActions,
      actions
    ),

    belowTwoRate: calculateRate(
      belowTwoActions,
      actions
    ),

    zeroPointRate: calculateRate(
      zeroPointActions,
      actions
    ),

    coverage: observationCoverage(actions),

    consistency: consistencyIndicator(
      deviation,
      actions
    ),
  };
}

/**
 * Calculate complete observation statistics from individual taps.
 */
export function calculateStatistics(taps) {
  return statisticsFromCounts(
    countActions(taps)
  );
}

/**
 * Combine multiple observation datasets.
 *
 * Every observed action has equal weight.
 *
 * A session with 40 actions contributes more observations than
 * a session with 2 actions.
 */
export function aggregateStatistics(observations) {
  if (!Array.isArray(observations)) {
    throw new TypeError(
      "Observations must be an array."
    );
  }

  const combinedCounts = [0, 0, 0, 0];

  for (const observation of observations) {
    if (!observation || typeof observation !== "object") {
      throw new TypeError(
        "Invalid observation."
      );
    }

    let counts;

    if (Array.isArray(observation.taps)) {
      counts = countActions(observation.taps);
    } else if (Array.isArray(observation.counts)) {
      validateCounts(observation.counts);
      counts = observation.counts;
    } else {
      throw new TypeError(
        "Every observation must contain taps or counts."
      );
    }

    for (let i = 0; i < 4; i++) {
      combinedCounts[i] += counts[i];
    }
  }

  return statisticsFromCounts(combinedCounts);
}

/**
 * Return the appropriate score for an assessment type.
 */
export function scoreForSource(source, statistics) {
  if (!statistics || typeof statistics !== "object") {
    throw new TypeError(
      "Statistics are required."
    );
  }

  if (source === "weekly") {
    return statistics.weeklyScore;
  }

  if (source === "monthly") {
    return statistics.monthlyScore;
  }

  throw new RangeError(
    `Unknown assessment source: ${source}`
  );
}

/**
 * Format a percentage for display.
 *
 * Avoid displaying a rounded value that falls into a different
 * monthly score band.
 *
 * Example:
 * 79.99% must not appear as 80.0% with a monthly score of 4.
 */
export function formatPercentage(
  percentage,
  decimals = 1,
  locale = "en-GB"
) {
  if (percentage == null) {
    return "–";
  }

  if (!isValidPercentage(percentage)) {
    throw new RangeError(
      "Percentage must be between 0 and 100."
    );
  }

  if (
    !Number.isInteger(decimals) ||
    decimals < 0 ||
    decimals > 6
  ) {
    throw new RangeError(
      "Decimals must be between 0 and 6."
    );
  }

  const rounded = roundNumber(
    percentage,
    decimals
  );

  const originalScore = monthlyScore(percentage);

  const roundedScore = monthlyScore(rounded);

  const formatter = new Intl.NumberFormat(
    locale,
    {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }
  );

  if (originalScore !== roundedScore) {
    const boundary = MONTHLY_SCALE.find(
      (item) => item.score === roundedScore
    );

    return `<${formatter.format(boundary.from)}%`;
  }

  if (rounded === 100 && percentage < 100) {
    return `<${formatter.format(100)}%`;
  }

  if (rounded === 0 && percentage > 0) {
    const smallestDisplayedValue = 1 / (10 ** decimals);

    return `<${formatter.format(smallestDisplayedValue)}%`;
  }

  return `${formatter.format(rounded)}%`;
}

/**
 * Compare two percentages.
 *
 * The result is measured in percentage points.
 *
 * 60% to 75% = +15 percentage points.
 */
export function percentagePointChange(
  current,
  previous
) {
  if (current == null || previous == null) {
    return null;
  }

  if (
    !isValidPercentage(current) ||
    !isValidPercentage(previous)
  ) {
    throw new RangeError(
      "Both percentages must be between 0 and 100."
    );
  }

  return current - previous;
}

/**
 * Determine a trend using configurable practical thresholds.
 *
 * These results describe observed changes.
 * They do not imply statistical significance.
 */
export function determineTrend({
  current,
  previous,
  currentObservations,
  previousObservations,
  thresholds = DEFAULT_PERCENTAGE_TREND,
}) {
  const {
    change,
    strongChange,
    minimumObservations,
  } = thresholds;

  if (
    !Number.isFinite(change) ||
    !Number.isFinite(strongChange) ||
    change <= 0 ||
    strongChange <= change ||
    !Number.isSafeInteger(minimumObservations) ||
    minimumObservations < 1
  ) {
    throw new RangeError(
      "Invalid trend thresholds."
    );
  }

  const difference =
    Number.isFinite(current) &&
    Number.isFinite(previous)
      ? current - previous
      : null;

  if (
    difference == null ||
    !Number.isSafeInteger(currentObservations) ||
    !Number.isSafeInteger(previousObservations) ||
    currentObservations < minimumObservations ||
    previousObservations < minimumObservations
  ) {
    return {
      id: "insufficient",
      label: "Not enough observations",
      direction: null,
      difference,
      symbol: "–",
    };
  }

  // Avoid floating-point errors such as:
  // 3.6 - 3.5 = 0.10000000000000009
  const comparableDifference = roundNumber(
    difference,
    10
  );

  if (comparableDifference >= strongChange) {
    return {
      id: "strong-improvement",
      label: "Strong improvement",
      direction: 2,
      difference,
      symbol: "▲▲",
    };
  }

  if (comparableDifference >= change) {
    return {
      id: "improvement",
      label: "Improvement",
      direction: 1,
      difference,
      symbol: "▲",
    };
  }

  if (comparableDifference <= -strongChange) {
    return {
      id: "strong-decline",
      label: "Strong decline",
      direction: -2,
      difference,
      symbol: "▼▼",
    };
  }

  if (comparableDifference <= -change) {
    return {
      id: "decline",
      label: "Decline",
      direction: -1,
      difference,
      symbol: "▼",
    };
  }

  return {
    id: "stable",
    label: "Stable",
    direction: 0,
    difference,
    symbol: "▶",
  };
}

/**
 * Calculate a rolling arithmetic average.
 *
 * Values must be ordered from oldest to newest.
 *
 * Missing values do not count as zero.
 *
 * By default, a full window is required before a moving
 * average is returned.
 */
export function movingAverage(
  values,
  windowSize,
  options = {}
) {
  if (!Array.isArray(values)) {
    throw new TypeError(
      "Values must be an array."
    );
  }

  if (
    !Number.isSafeInteger(windowSize) ||
    windowSize < 1
  ) {
    throw new RangeError(
      "Window size must be a positive integer."
    );
  }

  const {
    requireFullWindow = true,
  } = options;

  return values.map((value, index) => {
    if (!Number.isFinite(value)) {
      return null;
    }

    const start = Math.max(
      0,
      index - windowSize + 1
    );

    const windowValues = values
      .slice(start, index + 1)
      .filter(Number.isFinite);

    if (
      requireFullWindow &&
      windowValues.length < windowSize
    ) {
      return null;
    }

    return mean(windowValues);
  });
}

/**
 * Calculate development goal progress.
 *
 * Supports both increasing and decreasing targets.
 *
 * Examples:
 * Improve percentage from 48 to 70.
 * Reduce zero-point rate from 30 to 10.
 */
export function goalProgress({
  startingValue,
  currentValue,
  targetValue,
}) {
  if (
    !Number.isFinite(startingValue) ||
    !Number.isFinite(currentValue) ||
    !Number.isFinite(targetValue)
  ) {
    return {
      progress: null,
      rawProgress: null,
      achieved: false,
      direction: null,
    };
  }

  if (startingValue === targetValue) {
    throw new RangeError(
      "Target value must differ from starting value."
    );
  }

  const direction =
    targetValue > startingValue
      ? "increase"
      : "decrease";

  const rawProgress =
    ((currentValue - startingValue) /
      (targetValue - startingValue)) *
    100;

  const achieved =
    direction === "increase"
      ? currentValue >= targetValue
      : currentValue <= targetValue;

  return {
    progress: Math.min(
      100,
      Math.max(0, rawProgress)
    ),

    rawProgress,
    achieved,
    direction,
  };
}

/**
 * Create a compact statistical summary suitable for an AI input.
 *
 * This function deliberately contains no personal information.
 */
export function createStatisticsSummary(statistics) {
  if (!statistics || typeof statistics !== "object") {
    throw new TypeError(
      "Statistics are required."
    );
  }

  validateCounts(statistics.counts);

  const calculated = statisticsFromCounts(
    statistics.counts
  );

  return {
    scoringVersion: calculated.scoringVersion,

    actions: calculated.actions,
    points: calculated.points,
    maximumPoints: calculated.maxPoints,

    percentage: calculated.percentage,

    averagePoints: roundNumber(
      calculated.average,
      3
    ),

    monthlyScore: calculated.monthlyScore,

    standardDeviation: roundNumber(
      calculated.standardDeviation,
      3
    ),

    distribution: {
      zeroPoints: calculated.counts[0],
      onePoint: calculated.counts[1],
      twoPoints: calculated.counts[2],
      threePoints: calculated.counts[3],
    },

    rates: {
      threePointRate: roundNumber(
        calculated.highQualityRate,
        2
      ),

      atLeastTwoPointRate: roundNumber(
        calculated.atLeastTwoRate,
        2
      ),

      belowTwoPointRate: roundNumber(
        calculated.belowTwoRate,
        2
      ),

      zeroPointRate: roundNumber(
        calculated.zeroPointRate,
        2
      ),
    },

    observationCoverage: {
      id: calculated.coverage.id,
      label: calculated.coverage.label,
      statisticalConfidence: false,
    },

    variation: {
      id: calculated.consistency.id,
      label: calculated.consistency.label,
    },
  };
}
