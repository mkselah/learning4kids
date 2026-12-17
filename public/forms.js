import {
  api,
} from "/api.js";

import {
  getSkills,
  getSkillById,
  getSkillDisplayName,
  isValidSkillSource,
} from "/shared/skills.js";

import {
  formatPercentage,
  roundNumber,
  scoreForSource,
  statisticsFromCounts,
  monthlyScore,
} from "/shared/scoring.js";

import {
  DASHBOARD_MIN_ACTIONS,
  DASHBOARD_MIN_REVIEWS,
  dashboardShiftDays,
  filterDashboardData,
  dashboardStatistics,
  dashboardOverview,
  dashboardSeries,
  dashboardHeatmap,
  dashboardHalves,
  compareDashboardGroups,
  formReviewRating,
  normalizeEventType,
} from "/shared/dashboard.js";

/* ---------- Helpers ---------- */

const $ = (id) => document.getElementById(id);

const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character]
  );

const number = (value, decimals = 2) =>
  Number.isFinite(value)
    ? String(roundNumber(value, decimals))
    : "–";

const percent = (value) =>
  formatPercentage(value);

const score = (value, maximum) =>
  Number.isFinite(value)
    ? `${number(value)}/${maximum}`
    : "–";

const signed = (value, suffix = "") =>
  Number.isFinite(value)
    ? `${value > 0 ? "+" : ""}${number(value)}${suffix}`
    : "–";

function skillName(id) {
  const skill = getSkillById(id);

  return skill
    ? getSkillDisplayName(
      id,
      {
        includeSection: true,
      }
    )
    : "Unknown skill";
}

function empty(message) {
  return `
    <p class="empty">
      ${esc(message)}
    </p>
  `;
}

function metric(
  title,
  value,
  style = "",
  description = ""
) {
  return `
    <div class="dashboard-metric ${style}">

      <span>${esc(title)}</span>

      <strong>${esc(value)}</strong>

      ${description
        ? `<small>${esc(description)}</small>`
        : ""}

    </div>
  `;
}

function metrics(items) {
  return `
    <div class="dashboard-metrics">
      ${items.join("")}
    </div>
  `;
}

function table(headers, rows, className = "") {
  if (!rows.length) {
    return empty("No matching data.");
  }

  return `
    <table class="${className}">

      <thead>

        <tr>

          ${headers.map(
            (header) =>
              `<th>${esc(header)}</th>`
          ).join("")}

        </tr>

      </thead>

      <tbody>
        ${rows.join("")}
      </tbody>

    </table>
  `;
}

function trendHtml(trend, suffix = "") {
  const style =
    trend.direction == null
      ? "insufficient"
      : trend.direction > 0
        ? "up"
        : trend.direction < 0
          ? "down"
          : "stable";

  if (trend.direction == null) {
    return `
      <span
        class="dashboard-trend insufficient"
        title="Not enough observations"
      >
        – Insufficient data
      </span>
    `;
  }

  return `
    <span class="dashboard-trend ${style}">

      ${esc(trend.symbol)}

      ${esc(trend.label)}

      <br>

      ${esc(
        signed(
          trend.difference,
          suffix
        )
      )}

    </span>
  `;
}

function sampleLabel(count, minimum) {
  if (!count || count >= minimum) {
    return "";
  }

  return `
    <span class="small-label low-sample">
      Limited sample
    </span>
  `;
}

/* ---------- State ---------- */

let source = "weekly";

let mode = "combined";

let data = null;

let filtered = null;

let overview = null;

let charts = [];

let loadToken = 0;

let busy = false;

let selectedDate = null;

function maximumScore() {
  return source === "weekly" ? 3 : 5;
}

function showForms() {
  return mode !== "observations";
}

function showObservations() {
  return mode !== "forms";
}

function windowSize() {
  return Number($("windowSize").value);
}

function selectedSkill() {
  return $("skill").value;
}

/* ---------- Messages ---------- */

function showError(error) {
  $("message").className =
    "message error";

  $("message").textContent =
    error.message || "Dashboard error.";

  $("message").hidden = false;
}

function clearError() {
  $("message").hidden = true;

  $("message").textContent = "";
}

function showWarnings() {
  const warnings = [
    ...(data.warnings ?? []),
  ];

  if (
    showForms() &&
    data.missingColumns?.length
  ) {
    warnings.push(
      "Missing Google Form columns: " +
      data.missingColumns.join(", ")
    );
  }

  if (
    showObservations() &&
    overview.unverified
  ) {
    warnings.push(
      `${overview.unverified} unverified observations ` +
      "are excluded from calculated statistics."
    );
  }

  if (!window.Chart) {
    warnings.push(
      "Chart.js could not be loaded. Tables and statistics are still available."
    );
  }

  $("warnings").hidden = !warnings.length;

  $("warnings").textContent =
    warnings.join("\n\n");
}

/* ---------- Assessment selection ---------- */

function sourceFromHash() {
  const hash = location.hash
    .slice(1)
    .toLowerCase();

  return isValidSkillSource(hash)
    ? hash
    : "weekly";
}

function updateSourceSwitch() {
  document.querySelectorAll(
    "#sourceSwitch button"
  ).forEach((button) => {
    const active =
      button.dataset.source === source;

    button.classList.toggle(
      "active",
      active
    );

    button.setAttribute(
      "aria-pressed",
      String(active)
    );
  });

  const label = source === "weekly"
    ? "Weekly"
    : "Monthly";

  $("dashboardTitle").textContent =
    `${label} performance`;

  $("assessmentBadge").textContent =
    `${label} · calculated 0–3`;

  if (source === "monthly") {
    $("assessmentBadge").textContent =
      "Monthly · calculated 1–5";
  }

  $("guideLink").href = `/guide#${source}`;

  $("originalLink").href =
    `/forms#${source}`;

  document.title =
    `${label} football dashboard`;
}

function updateModeSwitch() {
  document.querySelectorAll(
    "#viewSwitch button"
  ).forEach((button) => {
    const active =
      button.dataset.mode === mode;

    button.classList.toggle(
      "active",
      active
    );

    button.setAttribute(
      "aria-pressed",
      String(active)
    );
  });

  $("origin").disabled =
    !showObservations();
}

/* ---------- Filter options ---------- */

function fillSelect(
  id,
  values,
  allLabel = "All"
) {
  const select = $(id);

  const previous = select.value;

  select.replaceChildren();

  select.add(
    new Option(allLabel, "")
  );

  const unique = [
    ...new Set(
      values.filter(Boolean)
    ),
  ].sort(
    (a, b) => a.localeCompare(b)
  );

  for (const value of unique) {
    select.add(
      new Option(value, value)
    );
  }

  if (unique.includes(previous)) {
    select.value = previous;
  }
}

function populateSkills() {
  const select = $("skill");

  const previous = select.value;

  select.replaceChildren();

  select.add(
    new Option("All skills", "")
  );

  const groups = new Map();

  for (const skill of getSkills(source)) {
    if (!groups.has(skill.section)) {
      const group =
        document.createElement("optgroup");

      group.label = skill.section;

      groups.set(
        skill.section,
        group
      );

      select.appendChild(group);
    }

    groups.get(skill.section).appendChild(
      new Option(
        skill.name,
        skill.id
      )
    );
  }

  if (
    getSkillById(previous)?.source === source
  ) {
    select.value = previous;
  }
}

function populateFilters() {
  populateSkills();

  const contexts = [
    ...data.reviews,

    ...data.sessions.filter(
      (item) => !item.historical
    ),
  ];

  const types = [
    ...contexts.map(
      (item) =>
        normalizeEventType(item.type)
    ),

    ...data.sessions.flatMap(
      (session) =>
        session.observations.map(
          (item) =>
            normalizeEventType(item.type)
        )
    ),
  ];

  fillSelect(
    "type",
    types,
    "All types"
  );

  fillSelect(
    "level",

    contexts.map(
      (item) => item.opponentLevel
    ),

    "All levels"
  );

  fillSelect(
    "position",

    contexts.map(
      (item) => item.position
    ),

    "All positions"
  );

  fillSelect(
    "video",

    contexts.map(
      (item) => item.video
    ),

    "All video settings"
  );

  if (!$("to").value) {
    $("to").value = data.today;
  }

  if (!$("from").value) {
    $("from").value =
      dashboardShiftDays(
        data.today,
        -29
      );
  }
}

function updateDateFields() {
  const custom =
    $("period").value === "custom";

  $("fromField").hidden = !custom;

  $("toField").hidden = !custom;
}

function readFilters() {
  const period = $("period").value;

  let from = "";

  let to = "";

  if (period === "custom") {
    from = $("from").value;

    to = $("to").value;

    if (!from || !to) {
      throw new Error(
        "Select both start and end dates."
      );
    }
  } else if (period !== "all") {
    to = data.today;

    from = dashboardShiftDays(
      to,
      1 - Number(period)
    );
  }

  return {
    source,

    mode,

    from,

    to,

    skillId: selectedSkill(),

    type: $("type").value,

    opponentLevel: $("level").value,

    position: $("position").value,

    video: $("video").value,

    origin: $("origin").value,
  };
}

function resetFilters() {
  mode = "combined";

  $("period").value = "all";

  $("skill").value = "";

  $("type").value = "";

  $("level").value = "";

  $("position").value = "";

  $("video").value = "";

  $("origin").value = "all";

  $("windowSize").value = "3";

  $("showMoving").checked = true;

  $("observedOnly").checked = false;

  if (data) {
    $("to").value = data.today;

    $("from").value =
      dashboardShiftDays(
        data.today,
        -29
      );
  }

  updateModeSwitch();

  updateDateFields();

  render();
}

/* ---------- Loading ---------- */

function destroyCharts() {
  for (const chart of charts) {
    chart.destroy();
  }

  charts = [];
}

function updateBusy() {
  $("filters").disabled = busy;

  $("reloadBtn").disabled = busy;

  $("resetBtn").disabled = busy;
}

async function load() {
  const token = ++loadToken;

  const requested = source;

  busy = true;

  updateBusy();

  clearError();

  destroyCharts();

  $("content").hidden = true;

  $("warnings").hidden = true;

  $("status").textContent =
    `Loading ${requested} football data…`;

  try {
    const result = await api(
      "/api/dashboard",

      {
        source: requested,
      },

      {
        timeout: 180000,
      }
    );

    if (token !== loadToken) {
      return;
    }

    if (
      result.ok !== true ||
      result.source !== requested ||
      !Array.isArray(result.sessions) ||
      !Array.isArray(result.reviews)
    ) {
      throw new Error(
        "Invalid dashboard response."
      );
    }

    data = result;

    populateFilters();

    updateDateFields();

    updateModeSwitch();

    render();
  } catch (error) {
    if (token === loadToken) {
      data = null;

      $("status").textContent =
        "Dashboard could not be loaded.";

      showError(error);
    }
  } finally {
    if (token === loadToken) {
      busy = false;

      updateBusy();
    }
  }
}

async function switchSource() {
  source = sourceFromHash();

  if (location.hash !== `#${source}`) {
    history.replaceState(
      null,
      "",
      `#${source}`
    );
  }

  data = null;

  $("skill").replaceChildren();

  $("type").replaceChildren();

  $("level").replaceChildren();

  $("position").replaceChildren();

  $("video").replaceChildren();

  updateSourceSwitch();

  await load();
}

/* ---------- Overview ---------- */

function renderOverview() {
  const st = overview.statistics;

  const items = [];

  if (showForms()) {
    items.push(
      metric(
        "Google Form rating",

        score(
          overview.formRating,
          5
        ),

        "form",

        `${overview.reviews} rated reviews`
      )
    );

    items.push(
      metric(
        "Google Form trend",

        overview.formTrend.symbol,

        "form",

        overview.formTrend.label
      )
    );
  }

  if (showObservations()) {
    items.push(
      metric(
        source === "weekly"
          ? "Calculated average"
          : "Calculated rating",

        score(
          overview.calculatedRating,
          maximumScore()
        ),

        "observation",

        source === "weekly"
          ? "Average points per action"
          : "Based on raw percentage"
      )
    );

    items.push(
      metric(
        "Raw percentage",

        percent(st.percentage),

        "observation",

        `${st.points} / ${st.maxPoints} points`
      )
    );

    items.push(
      metric(
        "Observation trend",

        overview.observationTrend.symbol,

        "observation",

        overview.observationTrend.label
      )
    );

    items.push(
      metric(
        "Actions",

        st.actions,

        "observation",

        st.coverage.label
      )
    );

    items.push(
      metric(
        "Finished sessions",

        overview.sessions
      )
    );

    items.push(
      metric(
        "Skill log entries",

        overview.historicalObservations,

        "",

        `${overview.historicalGroups} date groups`
      )
    );

    items.push(
      metric(
        "Observations",

        overview.observations,

        "",

        `${overview.notesOnly} notes only`
      )
    );

    items.push(
      metric(
        "Skills observed",

        `${overview.observedSkills}/${overview.totalSkills}`,

        "",

        `${overview.sufficientlyObservedSkills} with 10+ actions`
      )
    );
  }

  const trendDetails = [];

  if (showForms()) {
    const trend = overview.formTrend;

    trendDetails.push(`
      <p>

        <b class="form-text">
          Google Forms:
        </b>

        ${trendHtml(trend)}

        <br>

        <span class="subtle">
          Previous: ${number(trend.before)}
          (${trend.previousCount} reviews)
          →
          Recent: ${number(trend.recent)}
          (${trend.currentCount} reviews)
        </span>

      </p>
    `);
  }

  if (showObservations()) {
    const trend = overview.observationTrend;

    trendDetails.push(`
      <p>

        <b class="observation-text">
          Observations:
        </b>

        ${trendHtml(trend, " pp")}

        <br>

        <span class="subtle">
          Previous: ${esc(percent(trend.before))}
          (${trend.previousCount} actions)
          →
          Recent: ${esc(percent(trend.recent))}
          (${trend.currentCount} actions)
        </span>

      </p>
    `);
  }

  $("overview").innerHTML = `
    ${metrics(items)}

    ${trendDetails.join("")}

    ${!selectedSkill()
      ? `
        <p class="subtle">
          Overall results include all selected skills.
          Changes in the mix of recorded skills can
          affect the overall result.
        </p>
      `
      : ""}
  `;
}

/* ---------- Charts ---------- */

function lineDataset(
  label,
  values,
  color,
  dashed = false
) {
  return {
    label,

    data: values,

    borderColor: color,

    backgroundColor: color,

    borderWidth: dashed ? 3 : 2,

    borderDash: dashed ? [7, 4] : [],

    pointRadius: dashed ? 2 : 4,

    pointHoverRadius: 7,

    pointHitRadius: 12,

    tension: 0.2,

    spanGaps: true,

    fill: false,
  };
}

function drawChart(
  id,
  labels,
  datasets,
  minimum,
  maximum,
  percentage = false
) {
  const canvas = $(id);

  const parent = canvas.parentElement;

  const emptyLabel = $(`${id}Empty`);

  const available = datasets.some(
    (dataset) =>
      dataset.data.some(Number.isFinite)
  );

  parent.hidden = !available || !window.Chart;

  emptyLabel.hidden =
    available && Boolean(window.Chart);

  if (!available || !window.Chart) {
    emptyLabel.textContent = !window.Chart
      ? "Chart library unavailable."
      : "No numerical results for this selection.";

    return;
  }

  const chart = new window.Chart(
    canvas,

    {
      type: "line",

      data: {
        labels,
        datasets,
      },

      options: {
        responsive: true,

        maintainAspectRatio: false,

        animation: false,

        interaction: {
          mode: "index",
          intersect: false,
        },

        onClick(event, elements) {
          if (!elements.length) {
            return;
          }

          selectChartDate(
            labels[elements[0].index]
          );
        },

        plugins: {
          legend: {
            position: "bottom",
          },

          tooltip: {
            callbacks: {
              label(context) {
                const value = context.parsed.y;

                return (
                  `${context.dataset.label}: ` +
                  (
                    percentage
                      ? percent(value)
                      : number(value)
                  )
                );
              },
            },
          },
        },

        scales: {
          x: {
            grid: {
              display: false,
            },

            ticks: {
              maxTicksLimit: 10,
              maxRotation: 40,
            },
          },

          y: {
            min: minimum,

            max: maximum,

            ticks: {
              stepSize: percentage ? 20 : 1,

              callback(value) {
                return percentage
                  ? `${value}%`
                  : value;
              },
            },
          },
        },
      },
    }
  );

  charts.push(chart);
}

function renderCharts() {
  destroyCharts();

  const series = dashboardSeries(
    filtered,

    selectedSkill(),

    windowSize()
  );

  const moving = $("showMoving").checked;

  const label =
    `${windowSize()}-date moving average`;

  $("ratingChartBlock").hidden =
    !showForms();

  $("observationChartBlock").hidden =
    !showObservations();

  if (showForms()) {
    const datasets = [
      lineDataset(
        "Google Form / 5",

        series.form,

        "#2d6cdf"
      ),
    ];

    if (moving) {
      datasets.push(
        lineDataset(
          label,

          series.formMoving,

          "#12346b",

          true
        )
      );
    }

    drawChart(
      "formChart",

      series.labels,

      datasets,

      1,

      5
    );
  }

  if (showObservations()) {
    const datasets = [
      lineDataset(
        "Raw percentage",

        series.percentage,

        "#16834c"
      ),
    ];

    if (moving) {
      datasets.push(
        lineDataset(
          label,

          series.percentageMoving,

          "#0f5132",

          true
        )
      );
    }

    drawChart(
      "percentageChart",

      series.labels,

      datasets,

      0,

      100,

      true
    );

    $("scoreChartTitle").textContent =
      source === "weekly"
        ? "Calculated weekly average (0–3)"
        : "Calculated monthly rating (1–5)";

    drawChart(
      "scoreChart",

      series.labels,

      [
        lineDataset(
          `Calculated / ${maximumScore()}`,

          series.calculated,

          "#7c3aed"
        ),
      ],

      source === "weekly" ? 0 : 1,

      maximumScore()
    );
  }
}

function selectChartDate(date) {
  if (!date || !filtered) {
    return;
  }

  selectedDate = date;

  const reviews = filtered.reviews.filter(
    (item) => item.date === date
  );

  const sessions = filtered.sessions.filter(
    (item) => item.date === date
  );

  const observations =
    filtered.observations.filter(
      (item) => item.date === date
    );

  const statistics =
    dashboardStatistics(observations);

  $("chartSelection").hidden = false;

  $("chartSelection").innerHTML = `
    <b>${esc(date)}</b>

    ${showForms()
      ? `
        <p>
          Google Form reviews: ${reviews.length}
        </p>
      `
      : ""}

    ${showObservations()
      ? `
        <p>
          Finished sessions:
          ${sessions.filter(
            (item) => !item.historical
          ).length}

          · Skill log groups:
          ${sessions.filter(
            (item) => item.historical
          ).length}
        </p>

        <p>
          ${statistics.actions} actions
          · ${esc(percent(statistics.percentage))}
          · ${esc(
            score(
              scoreForSource(
                source,
                statistics
              ),
              maximumScore()
            )
          )}
        </p>
      `
      : ""}

    <button
      type="button"
      id="inspectDate"
      class="primary"
    >
      Inspect this date
    </button>
  `;

  $("inspectDate").onclick = () => {
    $("period").value = "custom";

    $("from").value = selectedDate;

    $("to").value = selectedDate;

    updateDateFields();

    render();

    const target = showObservations()
      ? $("sessionsCard")
      : $("formsCard");

    target.open = true;

    target.scrollIntoView({
      behavior: "smooth",
    });
  };
}

/* ---------- Skill comparison ---------- */

function renderSkillTable() {
  const headers = ["Skill"];

  if (showForms()) {
    headers.push(
      "Form / 5",

      "Reviews",

      "Form trend"
    );
  }

  if (showObservations()) {
    headers.push(
      `Calculated / ${maximumScore()}`,

      "Raw %",

      "Actions",

      "Observation trend",

      "Coverage",

      "Variation (SD)",

      "0 / 1 / 2 / 3"
    );
  }

  const rows = [];

  let currentSection = "";

  for (const item of overview.skills) {
    if (
      $("observedOnly").checked &&
      !item.formCount &&
      !item.observations
    ) {
      continue;
    }

    if (currentSection !== item.section) {
      currentSection = item.section;

      rows.push(`
        <tr class="section-row">
          <td colspan="${headers.length}">
            ${esc(currentSection)}
          </td>
        </tr>
      `);
    }

    const st = item.statistics;

    rows.push(`
      <tr>

        <td>

          <button
            type="button"
            class="skill-button"
            data-skill="${esc(item.skillId)}"
          >
            ${esc(item.name)}
          </button>

          ${showObservations()
            ? `
              <span class="small-label">
                ${item.observations} observations
              </span>
            `
            : ""}

        </td>

        ${showForms()
          ? `
            <td class="form-text">
              ${number(item.formRating)}

              ${sampleLabel(
                item.formCount,
                DASHBOARD_MIN_REVIEWS
              )}
            </td>

            <td>${item.formCount}</td>

            <td>
              ${trendHtml(item.formTrend)}
            </td>
          `
          : ""}

        ${showObservations()
          ? `
            <td class="observation-text">
              ${number(item.calculatedRating)}
            </td>

            <td class="observation-text">
              ${esc(percent(st.percentage))}

              ${sampleLabel(
                st.actions,
                DASHBOARD_MIN_ACTIONS
              )}
            </td>

            <td>${st.actions}</td>

            <td>
              ${trendHtml(
                item.observationTrend,
                " pp"
              )}
            </td>

            <td>
              ${esc(st.coverage.label)}
            </td>

            <td>
              ${st.actions >= 2
                ? number(st.standardDeviation)
                : "–"}

              <span class="small-label">
                ${esc(st.consistency.label)}
              </span>
            </td>

            <td>
              ${st.counts.join(" / ")}
            </td>
          `
          : ""}

      </tr>
    `);
  }

  $("skillTable").innerHTML = table(
    headers,
    rows
  );
}

/* ---------- Distribution ---------- */

function renderDistribution() {
  const st = overview.statistics;

  if (!st.actions) {
    $("distribution").innerHTML = empty(
      "No verified actions recorded."
    );

    $("rates").replaceChildren();

    return;
  }

  $("distribution").innerHTML =
    [...st.distribution]
      .reverse()
      .map((item) => `
        <div class="distribution-row">

          <span
            class="distribution-point point-${item.point}"
          >
            ${item.point}
          </span>

          <div class="distribution-track">

            <div
              class="distribution-bar point-${item.point}"
              style="width:${item.percentage ?? 0}%"
            ></div>

          </div>

          <span class="distribution-count">
            ${item.count}
          </span>

          <span class="distribution-rate">
            ${esc(percent(item.percentage))}
          </span>

        </div>
      `).join("");

  $("rates").innerHTML = metrics([
    metric(
      "3-point actions",

      percent(st.highQualityRate),

      "observation",

      `${st.highQualityActions} actions`
    ),

    metric(
      "At least 2 points",

      percent(st.atLeastTwoRate),

      "observation",

      `${st.atLeastTwoActions} actions`
    ),

    metric(
      "Below 2 points",

      percent(st.belowTwoRate),

      "warning",

      `${st.belowTwoActions} actions`
    ),

    metric(
      "Zero-point actions",

      percent(st.zeroPointRate),

      "warning",

      `${st.zeroPointActions} actions`
    ),
  ]);
}

/* ---------- Observation coverage ---------- */

function renderCoverage() {
  const st = overview.statistics;

  const insufficient = overview.skills
    .filter(
      (item) => !item.enoughActions
    );

  $("coverage").innerHTML = `
    ${metrics([
      metric(
        "Coverage",

        st.coverage.label,

        "observation",

        `${st.actions} recorded actions`
      ),

      metric(
        "Variation (SD)",

        st.actions >= 2
          ? number(st.standardDeviation)
          : "–",

        "",

        st.consistency.label
      ),

      metric(
        "Sufficiently observed",

        `${overview.sufficientlyObservedSkills}/${overview.totalSkills}`,

        "observation",

        "At least 10 actions per skill"
      ),

      metric(
        "Need more observations",

        insufficient.length,

        insufficient.length
          ? "warning"
          : "observation"
      ),
    ])}

    <p class="subtle">
      ${esc(st.consistency.description)}
    </p>

    ${insufficient.length
      ? `
        <details>

          <summary>
            Skills needing more actions
            (${insufficient.length})
          </summary>

          <div class="table-wrap">

            ${table(
              [
                "Skill",
                "Actions",
                "Needed for 10",
              ],

              insufficient.map(
                (item) => `
                  <tr>

                    <td>

                      <button
                        type="button"
                        class="skill-button"
                        data-skill="${esc(item.skillId)}"
                      >
                        ${esc(skillName(item.skillId))}
                      </button>

                    </td>

                    <td>
                      ${item.statistics.actions}
                    </td>

                    <td>
                      ${Math.max(
                        0,

                        DASHBOARD_MIN_ACTIONS -
                          item.statistics.actions
                      )}
                    </td>

                  </tr>
                `
              )
            )}

          </div>

        </details>
      `
      : ""}
  `;
}

/* ---------- Heatmap ---------- */

function renderHeatmap() {
  const heatmap = dashboardHeatmap(
    filtered
  );

  if (!heatmap.months.length) {
    $("heatmap").innerHTML = empty(
      "No verified action data for the heatmap."
    );

    return;
  }

  const rows = [];

  const visibleSkills = heatmap.skills.filter(
    (item) => {
      if (
        selectedSkill() &&
        item.skillId !== selectedSkill()
      ) {
        return false;
      }

      if (
        $("observedOnly").checked &&
        !item.cells.some(
          (cell) => cell.actions > 0
        )
      ) {
        return false;
      }

      return true;
    }
  );

  for (const item of visibleSkills) {
    rows.push(`
      <tr>

        <td>

          <button
            type="button"
            class="skill-button"
            data-skill="${esc(item.skillId)}"
          >
            ${esc(item.name)}
          </button>

          <span class="small-label">
            ${esc(item.section)}
          </span>

        </td>

        ${item.cells.map((cell) => {
          if (!cell.actions) {
            return `
              <td class="heat-none">
                –
              </td>
            `;
          }

          const band = monthlyScore(
            cell.percentage
          );

          return `
            <td
              class="heat-${band} ${
                cell.sufficient
                  ? ""
                  : "insufficient-cell"
              }"
              title="${esc(
                `${item.name} · ${cell.month} · ` +
                `${cell.actions} actions`
              )}"
            >

              <b>
                ${esc(percent(cell.percentage))}
              </b>

              <small>
                ${cell.actions} actions
              </small>

            </td>
          `;
        }).join("")}

      </tr>
    `);
  }

  $("heatmap").innerHTML = table(
    [
      "Skill",
      ...heatmap.months,
    ],

    rows,

    "heatmap-table"
  );
}

/* ---------- Comparisons ---------- */

function comparisonHtml(
  field,
  emptyMessage
) {
  const groups = compareDashboardGroups(
    filtered,

    field,

    selectedSkill()
  );

  if (!groups.length) {
    return empty(emptyMessage);
  }

  const headers = ["Group"];

  const forms =
    showForms() && field !== "origin";

  if (forms) {
    headers.push(
      "Form / 5",
      "Reviews"
    );
  }

  if (showObservations()) {
    headers.push(
      `Calculated / ${maximumScore()}`,

      "Raw %",

      "Actions",

      "Coverage"
    );
  }

  const rows = groups.map((group) => {
    const st = group.statistics;

    return `
      <tr>

        <td>
          <b>${esc(group.name)}</b>
        </td>

        ${forms
          ? `
            <td class="form-text">

              ${number(group.formRating)}

              ${sampleLabel(
                group.formCount,
                DASHBOARD_MIN_REVIEWS
              )}

            </td>

            <td>
              ${group.formCount}
            </td>
          `
          : ""}

        ${showObservations()
          ? `
            <td class="observation-text">
              ${number(group.calculatedRating)}
            </td>

            <td class="observation-text">

              ${esc(percent(st.percentage))}

              ${sampleLabel(
                st.actions,
                DASHBOARD_MIN_ACTIONS
              )}

            </td>

            <td>${st.actions}</td>

            <td>
              ${esc(st.coverage.label)}
            </td>
          `
          : ""}

      </tr>
    `;
  });

  return `
    <div class="table-wrap">

      ${table(headers, rows)}

    </div>

    ${groups.length < 2
      ? `
        <p class="subtle">
          At least two groups are needed for comparison.
        </p>
      `
      : ""}
  `;
}

function renderComparisons() {
  $("typeComparison").innerHTML =
    comparisonHtml(
      "category",

      "No training or match results available."
    );

  $("levelComparison").innerHTML =
    comparisonHtml(
      "opponentLevel",

      "No match opponent levels recorded."
    );

  $("positionComparison").innerHTML =
    comparisonHtml(
      "position",

      "No playing positions recorded."
    );

  $("originBlock").hidden =
    !showObservations();

  if (showObservations()) {
    $("originComparison").innerHTML =
      comparisonHtml(
        "origin",

        "No observations available."
      );
  }
}

/* ---------- First and second half ---------- */

function renderHalves() {
  const result = dashboardHalves(
    filtered,

    selectedSkill()
  );

  const first = result.first;

  const second = result.second;

  if (!first.actions && !second.actions) {
    $("halves").innerHTML = empty(
      "No timestamped first-half or second-half actions recorded."
    );

    return;
  }

  $("halves").innerHTML = `
    ${metrics([
      metric(
        "First half",

        percent(first.percentage),

        "observation",

        `${first.actions} actions`
      ),

      metric(
        "Second half",

        percent(second.percentage),

        "observation",

        `${second.actions} actions`
      ),

      metric(
        "Difference",

        signed(
          result.difference,
          " pp"
        ),

        "",

        "Second half minus first half"
      ),
    ])}

    <div class="table-wrap">

      ${table(
        [
          "Period",
          "Actions",
          "Raw %",
          "0 / 1 / 2 / 3",
          "3-point rate",
          "Variation",
        ],

        [
          ["First half", first],
          ["Second half", second],
        ].map(([label, st]) => `
          <tr>

            <td>${esc(label)}</td>

            <td>${st.actions}</td>

            <td>
              ${esc(percent(st.percentage))}
            </td>

            <td>
              ${st.counts.join(" / ")}
            </td>

            <td>
              ${esc(percent(st.highQualityRate))}
            </td>

            <td>
              ${st.actions >= 2
                ? number(st.standardDeviation)
                : "–"}
            </td>

          </tr>
        `)
      )}

    </div>

    <p>
      ${trendHtml(result.trend, " pp")}
    </p>

    ${result.trend.direction == null
      ? `
        <p class="subtle">
          At least 10 recorded actions in each half
          are required for a trend.
        </p>
      `
      : ""}
  `;
}

/* ---------- Session drill-down ---------- */

function observationTable(items) {
  const rows = items.map((item) => {
    const st = item.verified
      ? statisticsFromCounts(
        item.counts
      )
      : null;

    return `
      <tr>

        <td>

          ${item.skillId
            ? `
              <button
                type="button"
                class="skill-button"
                data-skill="${esc(item.skillId)}"
              >
                ${esc(item.skill)}
              </button>
            `
            : esc(item.skill)}

          <span class="small-label">
            ${esc(item.section)}
          </span>

        </td>

        <td>
          ${esc(item.type)}
        </td>

        <td>
          ${st
            ? st.actions
            : esc(item.reportedActions ?? "–")}
        </td>

        <td>
          ${st
            ? esc(percent(st.percentage))
            : "Unverified"}
        </td>

        <td>
          ${st
            ? esc(
              score(
                scoreForSource(source, st),
                maximumScore()
              )
            )
            : "–"}
        </td>

        <td>
          ${st
            ? st.counts.join(" / ")
            : "–"}
        </td>

        <td>
          ${st
            ? esc(st.coverage.label)
            : "Unavailable"}
        </td>

        <td class="note">
          ${esc(item.notes || "–")}
        </td>

      </tr>
    `;
  });

  return table(
    [
      "Skill",
      "Type",
      "Actions",
      "Raw %",
      "Calculated",
      "0 / 1 / 2 / 3",
      "Coverage",
      "Notes",
    ],

    rows
  );
}

function sessionHtml(session) {
  const st = dashboardStatistics(
    session.observations
  );

  const historical = session.historical;

  const id = encodeURIComponent(
    session.sessionId
  );

  const information = [
    session.type,

    session.opponent,

    session.opponentLevel
      ? `Level ${session.opponentLevel}`
      : "",

    session.position,

    session.durationMinutes
      ? `${session.durationMinutes} min`
      : "",
  ].filter(Boolean);

  return `
    <details
      class="session-item ${historical ? "historical" : ""}"
    >

      <summary>

        ${esc(session.date)}

        · ${esc(session.title)}

        · ${st.actions} actions

        · ${esc(percent(st.percentage))}

      </summary>

      <span
        class="badge ${historical ? "historical" : "good"}"
      >
        ${historical
          ? "Skill log date group"
          : "Finished session"}
      </span>

      <div class="session-meta">

        ${information.map(
          (value) =>
            `<span>${esc(value)}</span>`
        ).join("")}

      </div>

      ${metrics([
        metric(
          "Observations",

          session.observations.length
        ),

        metric(
          "Actions",

          st.actions
        ),

        metric(
          "Raw percentage",

          percent(st.percentage),

          "observation"
        ),

        metric(
          "Calculated",

          score(
            scoreForSource(source, st),
            maximumScore()
          ),

          "observation"
        ),
      ])}

      ${session.trainingFocus
        ? `
          <p class="preserve">
            <b>Training focus:</b>
            ${esc(session.trainingFocus)}
          </p>
        `
        : ""}

      ${session.sessionNotes
        ? `
          <p class="preserve">
            <b>Session notes:</b>
            ${esc(session.sessionNotes)}
          </p>
        `
        : ""}

      ${session.playerRating != null
        ? `
          <p>

            Player self-rating:
            <b>${session.playerRating}/5</b>

          </p>
        `
        : ""}

      <div class="table-wrap">

        ${observationTable(
          session.observations
        )}

      </div>

      ${historical
        ? `
          <p class="subtle">
            Historical entries are grouped by date.
            They are not confirmed individual sessions.
          </p>
        `
        : `
          <p class="subtle">
            Session ID:
            ${esc(session.sessionId.slice(-8))}

            · Revision ${session.revision}

            · ${session.liveEvents} saved live events
          </p>
        `}

      <div class="session-links">

        ${!historical
          ? `
            <a href="/sessions?sessionId=${id}">
              Open session
            </a>

            <a href="/live?timeline=${id}">
              View timeline
            </a>
          `
          : ""}

        <a href="/analysis?sessionId=${id}">
          AI analysis
        </a>

      </div>

    </details>
  `;
}

function renderSessions() {
  const sessions = [
    ...filtered.sessions,
  ].reverse();

  $("sessionHeading").textContent =
    `📅 Session drill-down (${sessions.length} groups)`;

  $("sessionList").innerHTML =
    sessions.length
      ? sessions.map(sessionHtml).join("")
      : empty(
        "No matching finished sessions or skill logs."
      );
}

/* ---------- Google Form reviews ---------- */

function formHtml(review) {
  const skills = getSkills(source)
    .filter(
      (skill) =>
        !selectedSkill() ||
        skill.id === selectedSkill()
    )
    .filter(
      (skill) =>
        Number.isFinite(
          review.ratings[skill.id]
        ) ||
        review.notes?.[skill.id]
    );

  const rows = skills.map((skill) => `
    <tr>

      <td>

        <button
          type="button"
          class="skill-button"
          data-skill="${esc(skill.id)}"
        >
          ${esc(skill.name)}
        </button>

        <span class="small-label">
          ${esc(skill.section)}
        </span>

      </td>

      <td class="form-text">
        ${esc(
          score(
            review.ratings[skill.id],
            5
          )
        )}
      </td>

      <td class="note">
        ${esc(
          review.notes?.[skill.id] || "–"
        )}
      </td>

    </tr>
  `);

  const average = formReviewRating(
    review,
    selectedSkill()
  );

  return `
    <details class="session-item form">

      <summary>

        ${esc(review.date || "Undated")}

        · ${esc(review.type)}

        · ${esc(score(average, 5))}

      </summary>

      <div class="session-meta">

        ${[
          review.opponentLevel
            ? `Level ${review.opponentLevel}`
            : "",

          review.position,

          review.video,

          review.savedAt,
        ].filter(Boolean).map(
          (item) =>
            `<span>${esc(item)}</span>`
        ).join("")}

      </div>

      <div class="table-wrap">

        ${table(
          [
            "Skill",
            "Google Form rating",
            "Notes / count",
          ],

          rows
        )}

      </div>

    </details>
  `;
}

function renderForms() {
  const reviews = [
    ...filtered.reviews,
  ].reverse();

  $("formHeading").textContent =
    `📝 Google Form reviews (${reviews.length})`;

  $("formList").innerHTML =
    reviews.length
      ? reviews.map(formHtml).join("")
      : empty(
        "No matching Google Form reviews."
      );
}

/* ---------- Raw data ---------- */

function renderRawObservations() {
  const items = [
    ...filtered.observations,
  ].reverse();

  const rows = items.map((item) => {
    const st = item.verified
      ? statisticsFromCounts(item.counts)
      : null;

    return `
      <tr>

        <td>${esc(item.date)}</td>

        <td>
          ${item.historical
            ? "Skill log"
            : "Session"}
        </td>

        <td>${esc(item.type)}</td>

        <td>${esc(item.section)}</td>

        <td>${esc(item.skill)}</td>

        <td>
          ${st
            ? st.actions
            : esc(item.reportedActions ?? "–")}
        </td>

        <td>
          ${st ? st.points : "–"}
        </td>

        <td>
          ${st ? st.maxPoints : "–"}
        </td>

        <td>

          ${st?.percentage != null
            ? esc(
              `${number(st.percentage, 6)}%`
            )
            : "–"}

        </td>

        <td>
          ${st
            ? number(
              scoreForSource(source, st)
            )
            : "–"}
        </td>

        <td>
          ${st
            ? st.counts.join(" / ")
            : "–"}
        </td>

        <td>
          ${item.verified
            ? "Verified"
            : "Unverified"}
        </td>

        <td>
          ${item.verified
            ? "–"
            : esc(
              item.reportedPercentage ?? "–"
            )}
        </td>

        <td>
          ${item.verified
            ? "–"
            : esc(item.reportedScore ?? "–")}
        </td>

        <td class="note">
          ${esc(item.notes)}
        </td>

      </tr>
    `;
  });

  $("rawObservations").innerHTML = table(
    [
      "Date",
      "Origin",
      "Type",
      "Section",
      "Skill",
      "Actions",
      "Points",
      "Maximum",
      "Raw %",
      "Calculated",
      "0 / 1 / 2 / 3",
      "Status",
      "Reported %",
      "Reported score",
      "Notes",
    ],

    rows
  );
}

function renderRawForms() {
  const headers = data.columns.map(
    (column) => column.name
  );

  const rows = [...filtered.reviews]
    .reverse()
    .map((review) => {
      const row =
        data.rows[review.rowIndex] ?? [];

      return `
        <tr>

          ${data.columns.map(
            (column, index) => `
              <td>
                ${esc(row[index] ?? "")}
              </td>
            `
          ).join("")}

        </tr>
      `;
    });

  $("rawForms").innerHTML = table(
    headers,
    rows
  );
}

/* ---------- Complete rendering ---------- */

function render() {
  if (!data) {
    return;
  }

  try {
    clearError();

    updateModeSwitch();

    updateDateFields();

    const filters = readFilters();

    filtered = filterDashboardData(
      data,
      filters
    );

    overview = dashboardOverview(
      filtered,

      selectedSkill(),

      windowSize()
    );

    selectedDate = null;

    $("chartSelection").hidden = true;

    $("content").hidden = false;

    const formVisible = showForms();

    const observationVisible =
      showObservations();

    for (const id of [
      "distributionCard",
      "coverageCard",
      "heatmapCard",
      "halfCard",
      "sessionsCard",
      "rawObservationCard",
    ]) {
      $(id).hidden = !observationVisible;
    }

    $("formsCard").hidden = !formVisible;

    $("rawFormCard").hidden = !formVisible;

    renderOverview();

    renderCharts();

    renderSkillTable();

    renderComparisons();

    if (observationVisible) {
      renderDistribution();

      renderCoverage();

      renderHeatmap();

      renderHalves();

      renderSessions();

      renderRawObservations();
    }

    if (formVisible) {
      renderForms();

      renderRawForms();
    }

    showWarnings();

    $("status").textContent = [
      formVisible
        ? `${filtered.reviews.length} forms`
        : "",

      observationVisible
        ? `${filtered.observations.length} observations`
        : "",

      observationVisible
        ? `${overview.statistics.actions} actions`
        : "",

      `Updated ${new Date(
        data.loadedAt
      ).toLocaleTimeString()}`,
    ].filter(Boolean).join(" · ");
  } catch (error) {
    destroyCharts();

    $("content").hidden = true;

    showError(error);
  }
}

/* ---------- Events ---------- */

document.querySelectorAll(
  "#sourceSwitch button"
).forEach((button) => {
  button.onclick = () => {
    if (
      button.dataset.source !== source
    ) {
      location.hash =
        button.dataset.source;
    }
  };
});

document.querySelectorAll(
  "#viewSwitch button"
).forEach((button) => {
  button.onclick = () => {
    mode = button.dataset.mode;

    render();
  };
});

$("filters").addEventListener(
  "change",

  () => render()
);

$("reloadBtn").onclick = load;

$("resetBtn").onclick = resetFilters;

$("content").addEventListener(
  "click",

  (event) => {
    const button = event.target.closest(
      "button[data-skill]"
    );

    if (!button) {
      return;
    }

    const skill = getSkillById(
      button.dataset.skill
    );

    if (
      !skill ||
      skill.source !== source
    ) {
      return;
    }

    $("skill").value = skill.id;

    render();

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }
);

window.addEventListener(
  "hashchange",

  () => switchSource().catch(showError)
);

/* ---------- Initialize ---------- */

switchSource().catch(showError);
