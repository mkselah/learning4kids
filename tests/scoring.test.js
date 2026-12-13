import test from "node:test";

import assert from "node:assert/strict";

import {
  SCORING_VERSION,
  MONTHLY_SCALE,
  DEFAULT_RATING_TREND,
  DEFAULT_PERCENTAGE_TREND,
  roundNumber,
  isValidPercentage,
  isValidActionPoint,
  validateTaps,
  monthlyScore,
  calculatePercentage,
  calculateRate,
  mean,
  standardDeviation,
  countActions,
  validateCounts,
  observationCoverage,
  consistencyIndicator,
  statisticsFromCounts,
  calculateStatistics,
  aggregateStatistics,
  scoreForSource,
  formatPercentage,
  percentagePointChange,
  determineTrend,
  movingAverage,
  goalProgress,
  createStatisticsSummary,
} from "../shared/scoring.js";

function approximatelyEqual(
  actual,
  expected,
  tolerance = 0.000001
) {
  assert.ok(
    Number.isFinite(actual),
    `Expected a number but received ${actual}`
  );

  assert.ok(
    Math.abs(actual - expected) < tolerance,
    `Expected ${actual} to be approximately ${expected}`
  );
}

test("Scoring version is available", () => {
  assert.equal(
    typeof SCORING_VERSION,
    "string"
  );

  assert.ok(
    SCORING_VERSION.length > 0
  );
});

test("Monthly scale has five rating bands", () => {
  assert.equal(
    MONTHLY_SCALE.length,
    5
  );
});

test("Monthly score is correct at all boundaries", () => {
  assert.equal(monthlyScore(0), 1);
  assert.equal(monthlyScore(19.999), 1);
  assert.equal(monthlyScore(20), 2);
  assert.equal(monthlyScore(39.999), 2);
  assert.equal(monthlyScore(40), 3);
  assert.equal(monthlyScore(59.999), 3);
  assert.equal(monthlyScore(60), 4);
  assert.equal(monthlyScore(79.999), 4);
  assert.equal(monthlyScore(80), 5);
  assert.equal(monthlyScore(100), 5);
});

test("Missing monthly percentage returns null", () => {
  assert.equal(monthlyScore(null), null);
  assert.equal(monthlyScore(undefined), null);
});

test("Invalid monthly percentages are rejected", () => {
  assert.throws(
    () => monthlyScore(-1),
    RangeError
  );

  assert.throws(
    () => monthlyScore(101),
    RangeError
  );

  assert.throws(
    () => monthlyScore(NaN),
    RangeError
  );
});

test("Percentage validation accepts correct values", () => {
  assert.equal(isValidPercentage(0), true);
  assert.equal(isValidPercentage(65.5), true);
  assert.equal(isValidPercentage(100), true);
  assert.equal(isValidPercentage(-1), false);
  assert.equal(isValidPercentage(101), false);
  assert.equal(isValidPercentage(null), false);
  assert.equal(isValidPercentage("80"), false);
});

test("Action validation accepts 0, 1, 2 and 3", () => {
  assert.equal(isValidActionPoint(0), true);
  assert.equal(isValidActionPoint(1), true);
  assert.equal(isValidActionPoint(2), true);
  assert.equal(isValidActionPoint(3), true);
});

test("Action validation rejects invalid point values", () => {
  assert.equal(isValidActionPoint(-1), false);
  assert.equal(isValidActionPoint(4), false);
  assert.equal(isValidActionPoint(1.5), false);
  assert.equal(isValidActionPoint("3"), false);
  assert.equal(isValidActionPoint(null), false);
});

test("Empty action arrays are allowed", () => {
  assert.equal(
    validateTaps([]),
    true
  );
});

test("Invalid action arrays are rejected", () => {
  assert.throws(
    () => validateTaps("0 1 2 3"),
    TypeError
  );

  assert.throws(
    () => validateTaps([0, 1, 4]),
    RangeError
  );

  assert.throws(
    () => validateTaps([0, 1, -1]),
    RangeError
  );
});

test("Percentage calculation is correct", () => {
  assert.equal(
    calculatePercentage(60, 100),
    60
  );

  approximatelyEqual(
    calculatePercentage(61, 90),
    67.7777777778
  );

  assert.equal(
    calculatePercentage(0, 0),
    null
  );
});

test("Invalid points are rejected", () => {
  assert.throws(
    () => calculatePercentage(10, 5),
    RangeError
  );

  assert.throws(
    () => calculatePercentage(-1, 5),
    RangeError
  );
});

test("Rate calculations are correct", () => {
  assert.equal(
    calculateRate(12, 30),
    40
  );

  assert.equal(
    calculateRate(3, 30),
    10
  );

  assert.equal(
    calculateRate(0, 0),
    null
  );
});

test("Mean includes valid zero values", () => {
  assert.equal(
    mean([0, 1, 2, 3]),
    1.5
  );

  assert.equal(
    mean([0, 0, 0]),
    0
  );
});

test("Mean ignores missing values", () => {
  assert.equal(
    mean([null, 2, undefined, 4]),
    3
  );

  assert.equal(
    mean([]),
    null
  );
});

test("Standard deviation is zero for identical results", () => {
  assert.equal(
    standardDeviation([2, 2, 2, 2, 2, 2]),
    0
  );
});

test("Standard deviation is correct for alternating 1 and 3", () => {
  assert.equal(
    standardDeviation([1, 3, 1, 3, 1, 3]),
    1
  );
});

test("Standard deviation is correct for high variation", () => {
  approximatelyEqual(
    standardDeviation([0, 3, 3, 0, 3, 3]),
    Math.sqrt(2)
  );
});

test("Action distribution is calculated correctly", () => {
  assert.deepEqual(
    countActions([0, 1, 1, 2, 2, 2, 3, 3]),
    [1, 2, 3, 2]
  );
});

test("Invalid action counts are rejected", () => {
  assert.throws(
    () => validateCounts([1, 2, 3]),
    TypeError
  );

  assert.throws(
    () => validateCounts([0, -1, 2, 3]),
    RangeError
  );

  assert.throws(
    () => validateCounts([0, 1.5, 2, 3]),
    RangeError
  );
});

test("Observation coverage uses correct boundaries", () => {
  const cases = [
    [0, "none"],
    [1, "very-limited"],
    [4, "very-limited"],
    [5, "limited"],
    [9, "limited"],
    [10, "moderate"],
    [19, "moderate"],
    [20, "good"],
    [39, "good"],
    [40, "extensive"],
    [100, "extensive"],
  ];

  for (const [actions, expected] of cases) {
    assert.equal(
      observationCoverage(actions).id,
      expected
    );
  }
});

test("Consistency requires at least two observations", () => {
  assert.equal(
    consistencyIndicator(0, 1).id,
    "insufficient"
  );
});

test("Consistency distinguishes different variations", () => {
  assert.equal(
    consistencyIndicator(0, 6).id,
    "low"
  );

  assert.equal(
    consistencyIndicator(1, 6).id,
    "moderate"
  );

  assert.equal(
    consistencyIndicator(Math.sqrt(2), 6).id,
    "high"
  );
});

test("Empty observations do not produce an artificial score", () => {
  const result = calculateStatistics([]);

  assert.equal(result.actions, 0);
  assert.equal(result.points, 0);
  assert.equal(result.maxPoints, 0);
  assert.equal(result.average, null);
  assert.equal(result.percentage, null);
  assert.equal(result.monthlyScore, null);
  assert.equal(result.weeklyScore, null);
  assert.equal(result.standardDeviation, null);
  assert.equal(result.highQualityRate, null);
  assert.equal(result.zeroPointRate, null);
  assert.equal(result.coverage.id, "none");
});

test("Observed zero-point actions are not missing observations", () => {
  const result = calculateStatistics(
    [0, 0, 0, 0]
  );

  assert.equal(result.actions, 4);
  assert.equal(result.percentage, 0);
  assert.equal(result.weeklyScore, 0);
  assert.equal(result.monthlyScore, 1);
  assert.equal(result.zeroPointRate, 100);
});

test("Perfect observations receive the highest score", () => {
  const result = calculateStatistics(
    [3, 3, 3, 3]
  );

  assert.equal(result.percentage, 100);
  assert.equal(result.weeklyScore, 3);
  assert.equal(result.monthlyScore, 5);
  assert.equal(result.highQualityRate, 100);
  assert.equal(result.zeroPointRate, 0);
});

test("Weekly average uses the 0–3 scale", () => {
  const result = calculateStatistics(
    [1, 2, 2, 3]
  );

  assert.equal(result.weeklyScore, 2);

  assert.equal(
    scoreForSource("weekly", result),
    2
  );
});

test("Monthly score uses the original conversion rules", () => {
  const result = calculateStatistics(
    [1, 2, 2, 3]
  );

  assert.equal(result.monthlyScore, 4);

  assert.equal(
    scoreForSource("monthly", result),
    4
  );
});

test("Passing example produces correct statistics", () => {
  const result = statisticsFromCounts(
    [3, 5, 10, 12]
  );

  assert.equal(result.actions, 30);
  assert.equal(result.points, 61);
  assert.equal(result.maxPoints, 90);

  approximatelyEqual(
    result.average,
    61 / 30
  );

  approximatelyEqual(
    result.percentage,
    61 / 90 * 100
  );

  assert.equal(result.monthlyScore, 4);

  assert.equal(
    result.highQualityRate,
    40
  );

  approximatelyEqual(
    result.atLeastTwoRate,
    22 / 30 * 100
  );

  approximatelyEqual(
    result.belowTwoRate,
    8 / 30 * 100
  );

  assert.equal(
    result.zeroPointRate,
    10
  );

  assert.equal(
    result.coverage.id,
    "good"
  );
});

test("Statistics from counts match statistics from taps", () => {
  const taps = [
    0, 1, 2, 3,
    2, 3, 1, 0,
    3, 3, 2,
  ];

  const fromTaps = calculateStatistics(taps);

  const fromCounts = statisticsFromCounts(
    countActions(taps)
  );

  assert.deepEqual(
    fromTaps,
    fromCounts
  );
});

test("Aggregated statistics weight individual actions equally", () => {
  const first = {
    taps: [3, 3],
  };

  const second = {
    taps: [
      1, 2, 1, 2, 1,
      2, 1, 2, 1, 2,
      1, 2, 1, 2, 1,
      2, 1, 2, 1, 2,
    ],
  };

  const result = aggregateStatistics(
    [first, second]
  );

  assert.equal(result.actions, 22);
  assert.equal(result.points, 36);
  assert.equal(result.maxPoints, 66);

  approximatelyEqual(
    result.percentage,
    36 / 66 * 100
  );
});

test("Aggregation supports historical action counts", () => {
  const result = aggregateStatistics([
    {
      counts: [1, 2, 3, 4],
    },
    {
      counts: [4, 3, 2, 1],
    },
  ]);

  assert.deepEqual(
    result.counts,
    [5, 5, 5, 5]
  );

  assert.equal(result.actions, 20);
  assert.equal(result.percentage, 50);
});

test("Percentage display does not cross monthly score boundaries", () => {
  assert.equal(
    formatPercentage(79.999, 1, "en-GB"),
    "<80.0%"
  );

  assert.equal(
    formatPercentage(59.999, 1, "en-GB"),
    "<60.0%"
  );

  assert.equal(
    formatPercentage(80, 1, "en-GB"),
    "80.0%"
  );

  assert.equal(
    formatPercentage(null),
    "–"
  );
});

test("Percentage change uses percentage points", () => {
  assert.equal(
    percentagePointChange(75, 60),
    15
  );

  assert.equal(
    percentagePointChange(60, 75),
    -15
  );

  assert.equal(
    percentagePointChange(null, 75),
    null
  );
});

test("Very small rating changes remain stable", () => {
  const trend = determineTrend({
    current: 3.51,
    previous: 3.5,
    currentObservations: 5,
    previousObservations: 5,
    thresholds: DEFAULT_RATING_TREND,
  });

  assert.equal(
    trend.id,
    "stable"
  );
});

test("A rating improvement of 0.10 is detected", () => {
  const trend = determineTrend({
    current: 3.6,
    previous: 3.5,
    currentObservations: 5,
    previousObservations: 5,
    thresholds: DEFAULT_RATING_TREND,
  });

  assert.equal(
    trend.id,
    "improvement"
  );
});

test("A rating improvement of 0.30 is strong", () => {
  const trend = determineTrend({
    current: 3.8,
    previous: 3.5,
    currentObservations: 5,
    previousObservations: 5,
    thresholds: DEFAULT_RATING_TREND,
  });

  assert.equal(
    trend.id,
    "strong-improvement"
  );
});

test("A rating decline of 0.30 is strong", () => {
  const trend = determineTrend({
    current: 3.2,
    previous: 3.5,
    currentObservations: 5,
    previousObservations: 5,
    thresholds: DEFAULT_RATING_TREND,
  });

  assert.equal(
    trend.id,
    "strong-decline"
  );
});

test("Percentage trend requires enough observations", () => {
  const trend = determineTrend({
    current: 90,
    previous: 40,
    currentObservations: 2,
    previousObservations: 20,
    thresholds: DEFAULT_PERCENTAGE_TREND,
  });

  assert.equal(
    trend.id,
    "insufficient"
  );
});

test("Percentage improvement is detected", () => {
  const trend = determineTrend({
    current: 76,
    previous: 71,
    currentObservations: 30,
    previousObservations: 30,
    thresholds: DEFAULT_PERCENTAGE_TREND,
  });

  assert.equal(
    trend.id,
    "improvement"
  );
});

test("Moving average requires a complete window by default", () => {
  assert.deepEqual(
    movingAverage([10, 20, 30, 40, 50], 3),
    [null, null, 20, 30, 40]
  );
});

test("Moving average can allow incomplete windows", () => {
  assert.deepEqual(
    movingAverage(
      [10, 20, 30, 40],
      3,
      {
        requireFullWindow: false,
      }
    ),
    [10, 15, 20, 30]
  );
});

test("Moving average does not treat missing observations as zero", () => {
  assert.deepEqual(
    movingAverage(
      [10, null, 30],
      3,
      {
        requireFullWindow: false,
      }
    ),
    [10, null, 20]
  );
});

test("Development goal progress is calculated correctly", () => {
  const result = goalProgress({
    startingValue: 48,
    currentValue: 61,
    targetValue: 70,
  });

  approximatelyEqual(
    result.progress,
    59.0909090909
  );

  assert.equal(result.achieved, false);
  assert.equal(result.direction, "increase");
});

test("Development goal progress is capped at 100 percent", () => {
  const result = goalProgress({
    startingValue: 48,
    currentValue: 75,
    targetValue: 70,
  });

  assert.equal(result.progress, 100);
  assert.equal(result.achieved, true);

  assert.ok(
    result.rawProgress > 100
  );
});

test("Decreasing development targets are supported", () => {
  const result = goalProgress({
    startingValue: 30,
    currentValue: 20,
    targetValue: 10,
  });

  assert.equal(result.progress, 50);
  assert.equal(result.achieved, false);
  assert.equal(result.direction, "decrease");
});

test("Invalid development goals are rejected", () => {
  assert.throws(
    () => goalProgress({
      startingValue: 50,
      currentValue: 60,
      targetValue: 50,
    }),
    RangeError
  );
});

test("AI statistics summary contains correct evidence", () => {
  const statistics = statisticsFromCounts(
    [3, 5, 10, 12]
  );

  const summary = createStatisticsSummary(
    statistics
  );

  assert.equal(summary.actions, 30);

  assert.equal(
    summary.distribution.zeroPoints,
    3
  );

  assert.equal(
    summary.distribution.threePoints,
    12
  );

  assert.equal(
    summary.rates.threePointRate,
    40
  );

  assert.equal(
    summary.observationCoverage.statisticalConfidence,
    false
  );
});

test("Rounding missing values returns null", () => {
  assert.equal(roundNumber(null), null);
  assert.equal(roundNumber(undefined), null);
  assert.equal(roundNumber(NaN), null);
});

test("Numbers are rounded correctly", () => {
  assert.equal(
    roundNumber(67.7777777, 2),
    67.78
  );

  assert.equal(
    roundNumber(2.0333333, 2),
    2.03
  );
});
