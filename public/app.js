/**
 * Learning4Kids
 * Google Form dashboard.
 *
 * Phase 1C:
 * - Shared skill definitions
 * - Shared API client
 * - Shared mean calculation
 *
 * Skill log integration remains planned for Phase 5.
 */

import {
  WEEKLY_METRICS,
  MONTHLY_SECTIONS,
  isValidSkillSource,
} from "/shared/skills.js";

import {
  mean,
} from "/shared/scoring.js";

import {
  dashboardApi,
} from "/api.js";

const $ = (id) => document.getElementById(id);

const COLORS = [
  "#4e79a7",
  "#f28e2b",
  "#e15759",
  "#76b7b2",
  "#59a14f",
  "#edc948",
  "#b07aa1",
  "#ff9da7",
  "#9c755f",
  "#bab0ac",
];

const CONFIG = {
  weekly: {
    label: "Weekly",

    filters: [
      {
        col: "Type",
        label: "Type",
        options: [
          "Training",
          "Match",
          "Freeplay",
        ],
      },

      {
        col: "Opponent level",
        label: "Level",
        options: ["A", "B", "C"],
      },
    ],
  },

  monthly: {
    label: "Monthly",

    filters: [
      {
        col: "Event",
        label: "Event",
        options: [
          "Match",
          "Training",
          "Free play",
        ],
      },

      {
        col: "Video analysis?",
        label: "Video",
        options: [
          "Video",
          "No video",
        ],
      },

      {
        col: "Opponent level",
        label: "Level",
        options: ["A", "B", "C"],
      },
    ],
  },
};

let source = "weekly";

let data = {
  columns: [],
  rows: [],
};

const cache = {};

const filterState = {
  weekly: {},
  monthly: {},
};

let instances = [];

let dateCols = {
  ev: -1,
  ts: -1,
};

let loadToken = 0;

/* ---------- Helpers ---------- */

const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character]
  );

const fmt = (number) =>
  Number.isFinite(number)
    ? number.toLocaleString(
      undefined,
      {
        maximumFractionDigits: 2,
      }
    )
    : "–";

const setStatus = (text) => {
  $("status").textContent = text;
};

const showError = (error) => {
  setStatus(
    "Error: " + error.message
  );
};

const norm = (value) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/\s+/g, "");

const normVal = (value) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[\s-]+/g, "");

function findCol(name) {
  return data.columns.findIndex(
    (column) =>
      norm(column.name) === norm(name)
  );
}

function toNum(value) {
  if (Number.isFinite(value)) {
    return value;
  }

  if (value == null || value === "") {
    return null;
  }

  const number = parseFloat(
    String(value).replace(",", ".")
  );

  return Number.isFinite(number)
    ? number
    : null;
}

/* ---------- Mode switch ---------- */

function sourceFromHash() {
  const hash = location.hash
    .slice(1)
    .toLowerCase();

  return isValidSkillSource(hash)
    ? hash
    : "weekly";
}

function updateSwitch() {
  document
    .querySelectorAll("#sourceSwitch button")
    .forEach((button) => {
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

  $("guideLink").href =
    `/guide#${source}`;
}

document
  .querySelectorAll("#sourceSwitch button")
  .forEach((button) => {
    button.onclick = () => {
      location.hash = button.dataset.source;
    };
  });

window.addEventListener(
  "hashchange",

  () => switchSource().catch(showError)
);

async function switchSource() {
  source = sourceFromHash();

  if (location.hash !== `#${source}`) {
    history.replaceState(
      null,
      "",
      `#${source}`
    );
  }

  updateSwitch();

  clearDashboard();

  await load(false);
}

/* ---------- Data loading ---------- */

function destroyCharts() {
  for (const chart of instances) {
    chart.destroy();
  }

  instances = [];
}

function clearDashboard() {
  destroyCharts();

  $("filters").replaceChildren();

  $("kpis").replaceChildren();

  $("latest").replaceChildren();

  $("latest").hidden = true;

  $("sections").replaceChildren();

  $("dataTable").replaceChildren();

  $("tableNote").textContent = "";

  $("title").textContent =
    CONFIG[source].label;

  document.title = CONFIG[source].label;
}

async function load(force) {
  const token = ++loadToken;

  const requestedSource = source;

  try {
    if (force || !cache[requestedSource]) {
      setStatus(
        `Loading ${requestedSource} data…`
      );

      const result = await dashboardApi.load(
        requestedSource
      );

      if (token !== loadToken) {
        return;
      }

      cache[requestedSource] = {
        ...result,

        loadedAt: new Date(),
      };
    }

    if (token !== loadToken) {
      return;
    }

    data = cache[requestedSource];

    computeDateCols();

    const title =
      data.title ||
      CONFIG[requestedSource].label;

    $("title").textContent = title;

    document.title = title;

    renderFilters();

    render();

    setStatus(
      `${data.rows.length} rows · ` +
      `tab "${data.tab}" · loaded ` +
      data.loadedAt.toLocaleTimeString()
    );
  } catch (error) {
    if (token === loadToken) {
      throw error;
    }
  }
}

$("reloadBtn").onclick = () => {
  load(true).catch(showError);
};

/* ---------- Dates ---------- */

function computeDateCols() {
  const timestamp = findCol("Timestamp");

  dateCols = {
    ev: findCol("Date of event"),

    ts: timestamp !== -1
      ? timestamp
      : data.columns.findIndex(
        (column) => column.type === "date"
      ),
  };
}

function hasDates() {
  return (
    dateCols.ev !== -1 ||
    dateCols.ts !== -1
  );
}

const pad = (number) =>
  String(number).padStart(2, "0");

function toISODate(value) {
  if (value == null || value === "") {
    return null;
  }

  const text = String(value).trim();

  let match = text.match(
    /^(\d{4})-(\d{2})-(\d{2})/
  );

  if (match) {
    return match[0];
  }

  match = text.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})/
  );

  if (match) {
    return (
      `${match[3]}-` +
      `${pad(match[1])}-` +
      `${pad(match[2])}`
    );
  }

  return null;
}

function rowDate(row) {
  for (const index of [
    dateCols.ev,
    dateCols.ts,
  ]) {
    if (index === -1) {
      continue;
    }

    const date = toISODate(
      row[index]
    );

    if (date) {
      return date;
    }
  }

  return null;
}

function sortByDate(rows) {
  const key = (row) => {
    const date = rowDate(row) || "";

    const timestamp = dateCols.ts !== -1
      ? String(row[dateCols.ts] ?? "")
      : "";

    return `${date} ${timestamp}`;
  };

  return rows
    .map((row) => [key(row), row])
    .sort(
      (a, b) => a[0].localeCompare(b[0])
    )
    .map((item) => item[1]);
}

function shiftISO(
  iso,
  {
    days = 0,
    months = 0,
  }
) {
  const date = new Date(
    `${iso}T00:00:00Z`
  );

  date.setUTCMonth(
    date.getUTCMonth() + months
  );

  date.setUTCDate(
    date.getUTCDate() + days
  );

  return date.toISOString().slice(0, 10);
}

/* ---------- Quick filters ---------- */

function renderFilters() {
  const state = filterState[source];

  $("filters").innerHTML = CONFIG[source]
    .filters
    .map((filter, index) => {
      const current = state[filter.col] || "";

      const options = [
        ["", "All"],

        ...filter.options.map(
          (option) => [option, option]
        ),
      ];

      const buttons = options.map(
        ([value, label]) => `
          <button
            type="button"
            class="chip${value === current ? " active" : ""}"
            data-f="${index}"
            data-v="${esc(value)}"
          >
            ${esc(label)}
          </button>
        `
      ).join("");

      const missing = findCol(filter.col) === -1
        ? `
          <span class="missing-inline">
            (column not found)
          </span>
        `
        : "";

      return `
        <div class="filter-group">
          <span class="filter-label">
            ${esc(filter.label)}
          </span>

          ${buttons}

          ${missing}
        </div>
      `;
    })
    .join("");

  $("filters")
    .querySelectorAll("button")
    .forEach((button) => {
      button.onclick = () => {
        const filter = CONFIG[source]
          .filters[button.dataset.f];

        filterState[source][filter.col] =
          button.dataset.v;

        renderFilters();

        render();
      };
    });
}

function filteredRows() {
  const state = filterState[source];

  const active = CONFIG[source].filters
    .map(
      (filter) => [
        findCol(filter.col),
        state[filter.col],
      ]
    )
    .filter(
      ([index, value]) =>
        index !== -1 && value
    );

  return data.rows.filter(
    (row) =>
      active.every(
        ([index, value]) =>
          normVal(row[index]) === normVal(value)
      )
  );
}

/* ---------- Form rating series ---------- */

/**
 * First average every column per date.
 * Then give each available column equal weight.
 */
function series(rows, columns) {
  const list = Array.isArray(columns)
    ? columns
    : [columns];

  const dated = hasDates();

  const groups = new Map();

  rows.forEach((row, rowIndex) => {
    const key = dated
      ? rowDate(row)
      : String(rowIndex + 1);

    if (!key) {
      return;
    }

    list.forEach((columnIndex, index) => {
      const value = toNum(
        row[columnIndex]
      );

      if (value == null) {
        return;
      }

      if (!groups.has(key)) {
        groups.set(
          key,
          list.map(() => [])
        );
      }

      groups.get(key)[index].push(value);
    });
  });

  const entries = [...groups].map(
    ([key, values]) => {
      const averages = values.map(
        (columnValues) => mean(columnValues)
      );

      return [
        key,
        mean(averages),
      ];
    }
  );

  if (dated) {
    entries.sort(
      (a, b) => a[0].localeCompare(b[0])
    );
  }

  return {
    labels: entries.map(
      (entry) => entry[0]
    ),

    values: entries.map(
      (entry) => entry[1]
    ),
  };
}

function rowMean(row, columns) {
  return mean(
    columns.map(
      (index) => toNum(row[index])
    )
  );
}

function reviewSeries(rows, columns) {
  return sortByDate(rows)
    .map((row) => ({
      r: row,

      date: rowDate(row),

      v: rowMean(row, columns),
    }))
    .filter(
      (item) => Number.isFinite(item.v)
    );
}

/* ---------- Existing dashboard trends ---------- */

/**
 * Preserve current form trend rules until Phase 5.
 */
const TREND_EPS = 0.005;

const TREND = {
  1: [
    "▲",
    "up",
    "Improving",
  ],

  "-1": [
    "▼",
    "down",
    "Getting worse",
  ],

  0: [
    "▶",
    "flat",
    "No change",
  ],
};

function trendOf(recent, previous) {
  if (
    !Number.isFinite(recent) ||
    !Number.isFinite(previous)
  ) {
    return null;
  }

  if (recent > previous + TREND_EPS) {
    return 1;
  }

  if (recent < previous - TREND_EPS) {
    return -1;
  }

  return 0;
}

function weeklyStats(rows, columns) {
  const {
    labels,
    values,
  } = series(rows, columns);

  const all = mean(values);

  if (!hasDates() || !labels.length) {
    return {
      all,
      recent: null,
      prev: null,
      trend: null,
    };
  }

  const end = labels.at(-1);

  const recentFrom = shiftISO(
    end,
    {
      days: -13,
    }
  );

  const previousFrom = shiftISO(
    recentFrom,
    {
      months: -2,
    }
  );

  const recentValues = [];

  const previousValues = [];

  labels.forEach((date, index) => {
    if (date > end) {
      return;
    }

    if (date >= recentFrom) {
      recentValues.push(values[index]);
    } else if (date >= previousFrom) {
      previousValues.push(values[index]);
    }
  });

  const recent = mean(recentValues);

  const prev = mean(previousValues);

  return {
    all,
    recent,
    prev,
    trend: trendOf(recent, prev),
  };
}

function monthlyStats(rows, columns) {
  const all = mean(
    series(rows, columns).values
  );

  const reviews = reviewSeries(
    rows,
    columns
  );

  if (!reviews.length) {
    return {
      all,
      recent: null,
      prev: null,
      trend: null,
    };
  }

  const recent = reviews.at(-1).v;

  const prev = mean(
    reviews
      .slice(-4, -1)
      .map((item) => item.v)
  );

  return {
    all,
    recent,
    prev,
    trend: trendOf(recent, prev),
  };
}

/* ---------- KPI cards ---------- */

function kpiCard(title, statistics, subtitle) {
  const trend = statistics.trend == null
    ? null
    : TREND[statistics.trend];

  const arrow = trend
    ? `
      <span
        class="trend ${trend[1]}"
        title="${trend[2]}"
      >
        ${trend[0]}
      </span>
    `
    : `
      <span
        class="trend flat"
        title="Not enough data for a trend"
      >
        –
      </span>
    `;

  return `
    <div class="kpi">

      <div class="kpi-value">
        ${fmt(statistics.all)}
        ${arrow}
      </div>

      <div class="kpi-label">
        ${esc(title)}
      </div>

      <div class="kpi-sub">
        ${subtitle}
      </div>

    </div>
  `;
}

function renderKpis(rows) {
  const empty = {
    all: null,
    recent: null,
    prev: null,
    trend: null,
  };

  if (source === "weekly") {
    $("kpis").innerHTML = WEEKLY_METRICS
      .map((name) => {
        const index = findCol(name);

        const statistics = index === -1
          ? empty
          : weeklyStats(rows, [index]);

        return kpiCard(
          name,
          statistics,

          `14 d: ${fmt(statistics.recent)} · ` +
          `prev 2 mo: ${fmt(statistics.prev)}`
        );
      })
      .join("");

    return;
  }

  $("kpis").innerHTML = MONTHLY_SECTIONS
    .map((section) => {
      const found = section.cols
        .map(findCol)
        .filter((index) => index !== -1);

      const statistics = found.length
        ? monthlyStats(rows, found)
        : empty;

      return kpiCard(
        section.title,
        statistics,

        `latest: ${fmt(statistics.recent)} · ` +
        `prev 3: ${fmt(statistics.prev)}`
      );
    })
    .join("");
}

/* ---------- Charts ---------- */

function addChart(canvas, config) {
  if (!window.Chart) {
    canvas.parentElement.textContent =
      "Chart.js could not be loaded.";

    return;
  }

  instances.push(
    new window.Chart(canvas, config)
  );
}

function lineConfig(
  label,
  rows,
  columns,
  color,
  fill = false
) {
  const {
    labels,
    values,
  } = series(rows, columns);

  return {
    type: "line",

    data: {
      labels,

      datasets: [
        {
          label,

          data: values,

          borderColor: color,

          backgroundColor: fill
            ? color + "33"
            : color,

          fill,

          borderWidth: fill ? 3 : 2,

          tension: 0.25,

          pointRadius: 3,

          spanGaps: true,
        },
      ],
    },

    options: {
      maintainAspectRatio: false,

      plugins: {
        legend: {
          display: false,
        },

        tooltip: {
          callbacks: {
            label: (context) =>
              `${label}: ${fmt(context.parsed.y)}`,
          },
        },
      },

      scales: {
        x: {
          grid: {
            display: false,
          },
        },

        y: {
          min: 1,

          max: 5,

          ticks: {
            stepSize: 1,
          },

          grid: {
            display: false,
          },
        },
      },
    },
  };
}

/* ---------- Weekly notes ---------- */

function notesHtml(
  rows,
  scoreIndex,
  noteIndex,
  noteName
) {
  if (noteIndex === -1) {
    return `
      <div class="missing">
        Notes column "${esc(noteName)}" not found
      </div>
    `;
  }

  const typeIndex = findCol("Type");

  const items = sortByDate(rows)
    .filter(
      (row) =>
        row[noteIndex] != null &&
        String(row[noteIndex]).trim() !== ""
    )
    .reverse();

  if (!items.length) {
    return `
      <div class="notes-empty">
        No notes yet
      </div>
    `;
  }

  return `
    <div class="notes-title">
      Notes (${items.length})
    </div>

    <div class="notes-wrap">

      <table class="notes-table">

        <thead>
          <tr>
            <th>Date</th>
            <th>Type</th>
            <th>Score</th>
            <th>Note</th>
          </tr>
        </thead>

        <tbody>
          ${items.map(
            (row) => `
              <tr>
                <td>
                  ${esc(rowDate(row) || "")}
                </td>

                <td>
                  ${esc(typeIndex === -1 ? "" : row[typeIndex])}
                </td>

                <td class="num">
                  ${fmt(toNum(row[scoreIndex]))}
                </td>

                <td class="note">
                  ${esc(row[noteIndex])}
                </td>
              </tr>
            `
          ).join("")}
        </tbody>

      </table>

    </div>
  `;
}

function renderWeekly(rows) {
  const section = document.createElement(
    "section"
  );

  section.className = "category";

  section.innerHTML = `
    <h2>Weekly ratings</h2>

    <div class="grid wide"></div>
  `;

  $("sections").appendChild(section);

  const grid = section.querySelector(
    ".grid"
  );

  WEEKLY_METRICS.forEach((name, index) => {
    const color = COLORS[index % COLORS.length];

    const scoreIndex = findCol(name);

    const noteName = `${name} count`;

    const noteIndex = findCol(noteName);

    const card = document.createElement(
      "div"
    );

    card.className = "card card-metric";

    card.style.borderLeftColor = color;

    grid.appendChild(card);

    if (scoreIndex === -1) {
      card.innerHTML = `
        <div class="card-head">
          <span>${esc(name)}</span>
        </div>

        <div class="missing">
          Column "${esc(name)}" not found
        </div>
      `;

      return;
    }

    const columnName =
      data.columns[scoreIndex].name;

    card.innerHTML = `
      <div class="card-head">
        <span>${esc(columnName)}</span>
      </div>

      <div class="chart-box">
        <canvas></canvas>
      </div>

      ${notesHtml(
        rows,
        scoreIndex,
        noteIndex,
        noteName
      )}
    `;

    addChart(
      card.querySelector("canvas"),

      lineConfig(
        columnName,
        rows,
        scoreIndex,
        color
      )
    );
  });
}

/* ---------- Monthly latest review ---------- */

function skillList(
  title,
  items,
  kind,
  emptyText
) {
  const body = items.length
    ? items.map((skill) => {
      const value = kind === "diff"
        ? `
          <span class="${skill.diff > 0 ? "pos" : "neg"}">
            ${skill.diff > 0 ? "+" : ""}${fmt(skill.diff)}
          </span>

          <span class="muted">
            ${fmt(skill.before)} → ${fmt(skill.now)}
          </span>
        `
        : `<b>${fmt(skill.now)}</b>`;

      return `
        <li>
          <span>${esc(skill.name)}</span>

          <span class="val">
            ${value}
          </span>
        </li>
      `;
    }).join("")
    : `
      <li class="muted">
        ${esc(emptyText)}
      </li>
    `;

  return `
    <div>
      <h3>${esc(title)}</h3>

      <ul class="skill-list">
        ${body}
      </ul>
    </div>
  `;
}

function renderLatest(rows) {
  const box = $("latest");

  box.replaceChildren();

  box.hidden = source !== "monthly";

  if (source !== "monthly") {
    return;
  }

  const sections = MONTHLY_SECTIONS.map(
    (section) => ({
      title: section.title,

      indexes: section.cols
        .map(findCol)
        .filter((index) => index !== -1),
    })
  );

  const allColumns = sections.flatMap(
    (section) => section.indexes
  );

  const reviews = reviewSeries(
    rows,
    allColumns
  );

  if (!reviews.length) {
    box.innerHTML = `
      <section class="category">
        <h2>Latest review</h2>

        <div class="grid">
          <div class="card missing">
            No reviews found for this filter
          </div>
        </div>
      </section>
    `;

    return;
  }

  const latest = reviews.at(-1);

  const previous = reviews.at(-2) ?? null;

  const eventIndex = findCol("Event");

  const videoIndex = findCol("Video analysis?");

  const describe = (review) => [
    review.date,

    eventIndex === -1
      ? null
      : review.r[eventIndex],

    videoIndex === -1
      ? null
      : review.r[videoIndex],
  ].filter(Boolean).join(" · ");

  const skills = allColumns.map(
    (index) => ({
      name: data.columns[index].name,

      now: toNum(latest.r[index]),

      before: previous
        ? toNum(previous.r[index])
        : null,
    })
  );

  const rated = skills.filter(
    (skill) => skill.now != null
  );

  const strongest = [...rated]
    .sort((a, b) => b.now - a.now)
    .slice(0, 3);

  const weakest = [...rated]
    .sort((a, b) => a.now - b.now)
    .slice(0, 3);

  const changed = rated
    .filter((skill) => skill.before != null)
    .map((skill) => ({
      ...skill,

      diff: skill.now - skill.before,
    }));

  const improved = changed
    .filter((skill) => skill.diff > 0)
    .sort((a, b) => b.diff - a.diff)
    .slice(0, 3);

  const declined = changed
    .filter((skill) => skill.diff < 0)
    .sort((a, b) => a.diff - b.diff)
    .slice(0, 3);

  const noPrevious =
    "No previous review to compare";

  box.innerHTML = `
    <section class="category">

      <h2>Latest review</h2>

      <div class="grid latest-grid">

        <div class="card">

          <div class="card-head">
            <span>Section averages</span>
          </div>

          <div class="card-sub">
            Latest: ${esc(describe(latest))}

            ${
              previous
                ? ` · Previous: ${esc(describe(previous))}`
                : ""
            }
          </div>

          <div class="chart-box radar-box">
            <canvas></canvas>
          </div>

        </div>

        <div class="card">

          <div class="card-head">
            <span>Skills</span>
          </div>

          <div class="lists">

            ${skillList(
              "▲ Most improved",
              improved,
              "diff",
              previous
                ? "Nothing improved"
                : noPrevious
            )}

            ${skillList(
              "▼ Most declined",
              declined,
              "diff",
              previous
                ? "Nothing declined"
                : noPrevious
            )}

            ${skillList(
              "💪 Strongest",
              strongest,
              "value",
              "No ratings"
            )}

            ${skillList(
              "🎯 Weakest",
              weakest,
              "value",
              "No ratings"
            )}

          </div>

        </div>

      </div>

    </section>
  `;

  const datasets = [
    {
      label: latest.date
        ? `Latest (${latest.date})`
        : "Latest",

      data: sections.map(
        (section) =>
          rowMean(latest.r, section.indexes)
      ),

      borderColor: COLORS[0],

      backgroundColor: COLORS[0] + "33",

      pointRadius: 3,

      spanGaps: true,
    },
  ];

  if (previous) {
    datasets.push({
      label: previous.date
        ? `Previous (${previous.date})`
        : "Previous",

      data: sections.map(
        (section) =>
          rowMean(previous.r, section.indexes)
      ),

      borderColor: COLORS[1],

      backgroundColor: COLORS[1] + "22",

      borderDash: [5, 4],

      pointRadius: 3,

      spanGaps: true,
    });
  }

  addChart(
    box.querySelector("canvas"),

    {
      type: "radar",

      data: {
        labels: sections.map(
          (section) => section.title
        ),

        datasets,
      },

      options: {
        maintainAspectRatio: false,

        scales: {
          r: {
            min: 0,

            max: 5,

            ticks: {
              stepSize: 1,
            },
          },
        },

        plugins: {
          legend: {
            position: "bottom",
          },

          tooltip: {
            callbacks: {
              label: (context) =>
                `${context.dataset.label}: ${fmt(context.parsed.r)}`,
            },
          },
        },
      },
    }
  );
}

/* ---------- Monthly expandable graphs ---------- */

function loadOpenSections() {
  try {
    const value = JSON.parse(
      localStorage.getItem(
        "openSections"
      ) || "[]"
    );

    return new Set(
      Array.isArray(value)
        ? value
        : []
    );
  } catch {
    return new Set();
  }
}

const openSections = loadOpenSections();

function saveOpenSections() {
  try {
    localStorage.setItem(
      "openSections",
      JSON.stringify([...openSections])
    );
  } catch {
    // Continue without persisting the expanded sections.
  }
}

function renderSections(rows) {
  const root = $("sections");

  MONTHLY_SECTIONS.forEach(
    (sectionDefinition, sectionIndex) => {
      const color =
        COLORS[sectionIndex % COLORS.length];

      const found = sectionDefinition.cols
        .map(findCol)
        .filter((index) => index !== -1);

      const label =
        `Average · ${sectionDefinition.title}`;

      const key =
        `${source}:${sectionDefinition.title}`;

      const section =
        document.createElement("section");

      section.className = "category";

      section.innerHTML = `
        <h2>
          ${esc(sectionDefinition.title)}
        </h2>

        <div class="grid">

          <div
            class="card card-avg"
            style="border-left-color:${color}"
          >

            <div class="card-head">
              <span>${esc(label)}</span>

              <button
                type="button"
                class="toggle"
              ></button>
            </div>

            ${
              found.length
                ? `
                  <div class="chart-box">
                    <canvas></canvas>
                  </div>
                `
                : `
                  <div class="missing">
                    None of this section's columns were found.
                  </div>
                `
            }

          </div>

        </div>

        <div class="grid details"></div>
      `;

      root.appendChild(section);

      if (found.length) {
        addChart(
          section.querySelector("canvas"),

          lineConfig(
            label,
            rows,
            found,
            color,
            true
          )
        );
      }

      const button =
        section.querySelector(".toggle");

      const details =
        section.querySelector(".details");

      function update() {
        const open = openSections.has(key);

        details.hidden = !open;

        button.textContent = open
          ? "Hide graphs ▴"
          : `Show ${sectionDefinition.cols.length} graphs ▾`;

        button.setAttribute(
          "aria-expanded",
          String(open)
        );

        if (open && !details.childElementCount) {
          renderColumnCharts(
            sectionDefinition,
            details,
            rows,
            color
          );
        }
      }

      button.onclick = () => {
        if (openSections.has(key)) {
          openSections.delete(key);
        } else {
          openSections.add(key);
        }

        saveOpenSections();

        update();
      };

      update();
    }
  );
}

function renderColumnCharts(
  section,
  grid,
  rows,
  color
) {
  for (const name of section.cols) {
    const index = findCol(name);

    const card = document.createElement(
      "div"
    );

    card.className = "card";

    grid.appendChild(card);

    if (index === -1) {
      card.innerHTML = `
        <div class="card-head">
          <span>${esc(name)}</span>
        </div>

        <div class="missing">
          Column "${esc(name)}" not found in this sheet
        </div>
      `;

      continue;
    }

    const columnName =
      data.columns[index].name;

    card.innerHTML = `
      <div class="card-head">
        <span>${esc(columnName)}</span>
      </div>

      <div class="chart-box">
        <canvas></canvas>
      </div>
    `;

    addChart(
      card.querySelector("canvas"),

      lineConfig(
        columnName,
        rows,
        index,
        color
      )
    );
  }
}

/* ---------- Data table ---------- */

function renderTable(rows) {
  const columns = data.columns;

  const header = columns.map(
    (column) => `
      <th>${esc(column.name)}</th>
    `
  ).join("");

  const body = rows
    .slice(0, 200)
    .map((row) => {
      const cells = row.map(
        (value, index) => {
          if (columns[index].type === "number") {
            return `
              <td class="num">
                ${value == null ? "" : fmt(value)}
              </td>
            `;
          }

          return `
            <td>${esc(value)}</td>
          `;
        }
      ).join("");

      return `<tr>${cells}</tr>`;
    })
    .join("");

  $("dataTable").innerHTML = `
    <thead>
      <tr>${header}</tr>
    </thead>

    <tbody>${body}</tbody>
  `;

  $("tableNote").textContent =
    rows.length > 200
      ? `Showing first 200 of ${rows.length} rows`
      : "";
}

/* ---------- Render dashboard ---------- */

function render() {
  destroyCharts();

  const rows = filteredRows();

  renderKpis(rows);

  renderLatest(rows);

  $("sections").replaceChildren();

  if (source === "weekly") {
    renderWeekly(rows);
  } else {
    renderSections(rows);
  }

  renderTable(rows);
}

/* ---------- Initialize ---------- */

switchSource().catch(showError);