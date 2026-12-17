import {
  api,
} from "/api.js";

import {
  getSkills,
} from "/shared/skills.js";

import {
  formatPercentage,
  roundNumber,
} from "/shared/scoring.js";

import {
  dashboardShiftDays,
  filterDashboardData,
  dashboardOverview,
  dashboardSeries,
  compareDashboardGroups,
} from "/shared/dashboard.js";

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

const number = (value) =>
  Number.isFinite(value)
    ? roundNumber(value, 2)
    : "–";

let source = location.hash === "#monthly"
  ? "monthly"
  : "weekly";

let data = null;
let chart = null;
let loadId = 0;

function metric(label, value) {
  return `
    <div class="dashboard-metric observation">

      <span>${esc(label)}</span>

      <strong>${esc(value)}</strong>

    </div>
  `;
}

function table(headers, rows) {
  if (!rows.length) {
    return '<p class="empty">No matching data.</p>';
  }

  return `
    <div class="table-wrap">

      <table>

        <thead>

          <tr>
            ${headers.map((header) =>
              `<th>${esc(header)}</th>`
            ).join("")}
          </tr>

        </thead>

        <tbody>

          ${rows.map((row) => `
            <tr>
              ${row.map((value) =>
                `<td>${esc(value)}</td>`
              ).join("")}
            </tr>
          `).join("")}

        </tbody>

      </table>

    </div>
  `;
}

function showMessage(text = "", error = false) {
  $("message").hidden = !text;

  $("message").className =
    error ? "message error" : "message warning";

  $("message").textContent = text;
}

function fillSelect(id, values, label) {
  const select = $(id);

  select.replaceChildren();

  select.add(new Option(label, ""));

  const unique = [...new Set(values.filter(Boolean))].sort();

  for (const value of unique) {
    select.add(new Option(value, value));
  }
}

function populateFilters() {
  const skill = $("skill");

  skill.replaceChildren();

  skill.add(new Option("All skills", ""));

  for (const item of getSkills(source)) {
    skill.add(
      new Option(
        `${item.section} · ${item.name}`,
        item.id
      )
    );
  }

  const contexts = [
    ...data.sessions,
    ...data.reviews,
  ];

  fillSelect(
    "type",
    [
      ...contexts.map((item) => item.type),
      ...data.sessions.flatMap(
        (item) => item.observations.map(
          (observation) => observation.type
        )
      ),
    ],
    "All event types"
  );

  fillSelect(
    "position",
    contexts.map((item) => item.position),
    "All positions"
  );

  fillSelect(
    "level",
    contexts.map((item) => item.opponentLevel),
    "All levels"
  );

  fillSelect(
    "video",
    contexts.map((item) => item.video),
    "All video settings"
  );
}

function filters() {
  const period = $("period").value;

  return {
    source,
    mode: "combined",

    skillId: $("skill").value,

    type: $("type").value,

    position: $("position").value,

    opponentLevel: $("level").value,

    video: $("video").value,

    origin: $("origin").value,

    from: period === "all"
      ? ""
      : dashboardShiftDays(
        data.today,
        1 - Number(period)
      ),

    to: period === "all"
      ? ""
      : data.today,
  };
}

function renderChart(filtered) {
  chart?.destroy();

  chart = null;

  const series = dashboardSeries(
    filtered,
    $("skill").value,
    3
  );

  const available =
    Boolean(window.Chart) &&
    series.percentage.some(Number.isFinite);

  $("chartBox").hidden = !available;

  $("chartEmpty").hidden = available;

  if (!available) {
    $("chartEmpty").textContent = window.Chart
      ? "No numerical observations available."
      : "Chart library unavailable.";

    return;
  }

  chart = new window.Chart($("chart"), {
    type: "line",

    data: {
      labels: series.labels,

      datasets: [
        {
          label: "Performance %",
          data: series.percentage,
          borderColor: "#16834c",
          backgroundColor: "#16834c",
          pointRadius: 4,
          tension: 0.2,
          spanGaps: true,
        },

        {
          label: "3-date average",
          data: series.percentageMoving,
          borderColor: "#245ed0",
          borderDash: [6, 4],
          pointRadius: 2,
          tension: 0.2,
          spanGaps: true,
        },
      ],
    },

    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,

      scales: {
        y: {
          min: 0,
          max: 100,

          ticks: {
            callback: (value) => `${value}%`,
          },
        },
      },
    },
  });
}

function comparison(filtered, field) {
  const groups = compareDashboardGroups(
    filtered,
    field,
    $("skill").value
  ).filter((item) => item.observations > 0);

  return table(
    ["Group", "Actions", "Percentage", "Score"],

    groups.map((group) => [
      group.name,
      group.statistics.actions,
      formatPercentage(group.statistics.percentage),
      number(group.calculatedRating),
    ])
  );
}

function render() {
  if (!data) {
    return;
  }

  try {
    const selected = filters();

    const filtered = filterDashboardData(
      data,
      selected
    );

    const overview = dashboardOverview(
      filtered,
      selected.skillId,
      3
    );

    const st = overview.statistics;

    const maximum = source === "weekly" ? 3 : 5;

    $("summary").innerHTML = `
      <div class="dashboard-metrics">

        ${metric("Finished sessions", overview.sessions)}

        ${metric("Observations", overview.observations)}

        ${metric("Actions", st.actions)}

        ${metric(
          "Percentage",
          formatPercentage(st.percentage)
        )}

        ${metric(
          `Score / ${maximum}`,
          number(overview.calculatedRating)
        )}

        ${metric(
          "Skills observed",
          `${overview.observedSkills}/${overview.totalSkills}`
        )}

        ${metric("Notes only", overview.notesOnly)}

        ${metric("Coverage", st.coverage.label)}

      </div>

      <p class="subtle">
        Trend: ${esc(overview.observationTrend.label)}
      </p>
    `;

    const skills = overview.skills.filter(
      (item) => item.observations > 0
    );

    $("skillTable").innerHTML = table(
      [
        "Skill",
        "Actions",
        "Percentage",
        `Score / ${maximum}`,
        "Trend",
        "0 / 1 / 2 / 3",
      ],

      skills.map((item) => [
        `${item.name} · ${item.section}`,
        item.statistics.actions,
        formatPercentage(item.statistics.percentage),
        number(item.calculatedRating),
        item.observationTrend.label,
        item.statistics.counts.join(" / "),
      ])
    );

    $("distribution").innerHTML = st.actions
      ? [...st.distribution].reverse().map((item) => `
        <div class="distribution-row">

          <span class="distribution-point point-${item.point}">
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
            ${esc(formatPercentage(item.percentage))}
          </span>

        </div>
      `).join("")
      : '<p class="empty">No recorded actions.</p>';

    $("categories").innerHTML =
      comparison(filtered, "category");

    $("levels").innerHTML =
      comparison(filtered, "opponentLevel");

    $("positions").innerHTML =
      comparison(filtered, "position");

    $("forms").innerHTML = table(
      ["Skill", "Reviews", "Rating / 5"],

      overview.skills
        .filter((item) => item.formCount > 0)
        .map((item) => [
          `${item.name} · ${item.section}`,
          item.formCount,
          number(item.formRating),
        ])
    );

    $("content").hidden = false;

    renderChart(filtered);

    $("status").textContent =
      `${overview.sessions} finished sessions · ` +
      `${overview.historicalGroups} legacy groups`;

    const warnings = [...(data.warnings ?? [])];

    if (overview.unverified) {
      warnings.push(
        `${overview.unverified} unverified observations excluded from calculations.`
      );
    }

    showMessage(warnings.join("\n"));
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function load() {
  const token = ++loadId;

  $("content").hidden = true;

  $("filters").disabled = true;

  $("reloadBtn").disabled = true;

  $("status").textContent = "Loading statistics…";

  showMessage();

  document.querySelectorAll("[data-source]")
    .forEach((button) => {
      const selected = button.dataset.source === source;

      button.classList.toggle("active", selected);

      button.setAttribute(
        "aria-pressed",
        String(selected)
      );
    });

  try {
    const result = await api(
      "/api/dashboard",
      { source },
      { timeout: 180000 }
    );

    if (token !== loadId) {
      return;
    }

    if (
      !result.ok ||
      !Array.isArray(result.sessions) ||
      !Array.isArray(result.reviews)
    ) {
      throw new Error("Invalid statistics response.");
    }

    data = result;

    populateFilters();

    render();
  } catch (error) {
    if (token === loadId) {
      data = null;

      $("status").textContent = "Could not load statistics.";

      showMessage(error.message, true);
    }
  } finally {
    if (token === loadId) {
      $("filters").disabled = false;

      $("reloadBtn").disabled = false;
    }
  }
}

document.querySelectorAll("[data-source]")
  .forEach((button) => {
    button.onclick = () => {
      source = button.dataset.source;

      history.replaceState(null, "", `#${source}`);

      load();
    };
  });

$("filters").onchange = render;

$("reloadBtn").onclick = load;

load();
