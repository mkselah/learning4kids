import {
  api,
} from "/api.js";

import {
  getSkills,
  getSkillDisplayName,
} from "/shared/skills.js";

import {
  formatPercentage,
  roundNumber,
  scoreForSource,
  aggregateStatistics,
} from "/shared/scoring.js";

import {
  createRequestId,
  localSessionDate,
} from "/shared/session.js";

import {
  EXERCISES,
  GOAL_METRICS,
  MIN_ACTIONS,
  developmentReport,
  calculateGoal,
  positionPerformance,
  evaluationComparison,
  achievementTimeline,
  monthRange,
  shiftDate,
  skillStatistics,
  finishedSessions,
} from "/shared/development.js";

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

const number = (value) =>
  Number.isFinite(value)
    ? String(roundNumber(value, 2))
    : "–";

const percent = (value) =>
  esc(formatPercentage(value));

const skillName = (id) =>
  getSkillDisplayName(
    id,
    { includeSection: true }
  );

const empty = (text) =>
  `<p class="empty">${esc(text)}</p>`;

function metric(label, value, style = "") {
  return `
    <div class="metric ${style}">
      <span>${esc(label)}</span>
      <strong>${esc(value)}</strong>
    </div>
  `;
}

function metrics(items) {
  return `
    <div class="metrics">
      ${items.join("")}
    </div>
  `;
}

function card(title, html, style = "") {
  return `
    <section class="card ${style}">
      <h2>${esc(title)}</h2>
      ${html}
    </section>
  `;
}

function table(headers, rows) {
  if (!rows.length) {
    return empty("No matching data.");
  }

  return `
    <div class="table-wrap">

      <table>

        <thead>
          <tr>
            ${headers.map(
              (header) => `<th>${esc(header)}</th>`
            ).join("")}
          </tr>
        </thead>

        <tbody>
          ${rows.join("")}
        </tbody>

      </table>

    </div>
  `;
}

function showMessage(text = "", style = "") {
  $("message").textContent = text;

  $("message").className = style;
}

function monthLabel(month) {
  return new Date(
    `${month}-01T12:00:00Z`
  ).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/* ---------- State ---------- */

let data = null;

let report = null;

let source = "weekly";

let month = localSessionDate().slice(0, 7);

let selectedDate = localSessionDate();

let currentPage = "overview";

let busy = false;

let editorMode = "";

let editing = null;

let pendingRequest = null;

let deferredInstall = null;

let selectedAnalysisId = "";

function records(kind) {
  return (data?.records ?? []).filter(
    (item) => item.kind === kind && !item.deletedAt
  );
}

function monthlyRecords(kind) {
  return records(kind)
    .filter((item) => item.date.startsWith(month))
    .sort((a, b) => b.date.localeCompare(a.date));
}

function allGoals(asOf = data.today) {
  return records("goal")
    .filter((goal) =>
      goal.skillId.startsWith(`${source}.`)
    )
    .map((goal) =>
      calculateGoal(goal, data.sessions, asOf)
    )
    .sort(
      (a, b) => a.dueDate.localeCompare(b.dueDate)
    );
}

/* ---------- Navigation ---------- */

function showPage(page) {
  const pages = [
    "overview",
    "goals",
    "training",
    "calendar",
    "reports",
  ];

  if (!pages.includes(page)) {
    page = "overview";
  }

  currentPage = page;

  for (const name of pages) {
    $(`${name}Page`).hidden = name !== page;
  }

  document.querySelectorAll("[data-page]")
    .forEach((button) => {
      const active = button.dataset.page === page;

      button.classList.toggle("selected", active);

      button.setAttribute(
        "aria-pressed",
        String(active)
      );
    });

  history.replaceState(
    null,
    "",
    `/overview#${page}`
  );

  window.scrollTo({
    top: 0,
    behavior: "instant",
  });
}

/* ---------- Loading ---------- */

function updateBusy() {
  $("refreshBtn").disabled = busy;

  $("source").disabled = busy;

  $("month").disabled = busy;

  $("quickGoalBtn").disabled = busy || !data;

  $("saveBtn").disabled = busy;

  $("closeEditorBtn").disabled = busy;

  $("saveBtn").textContent =
    busy
      ? "Saving…"
      : pendingRequest
        ? "Retry original save"
        : "Save";

  $("content").inert = busy;
}

async function load() {
  if (busy) {
    return;
  }

  busy = true;

  updateBusy();

  showMessage("Loading development data…");

  try {
    const result = await api(
      "/api/development",
      {},
      { timeout: 180000 }
    );

    if (
      !result.ok ||
      !Array.isArray(result.sessions) ||
      !Array.isArray(result.records) ||
      !Array.isArray(result.analyses)
    ) {
      throw new Error(
        "Invalid development response."
      );
    }

    if (!data) {
      month = result.today.slice(0, 7);

      selectedDate = result.today;
    }

    data = result;

    $("month").value = month;

    $("warning").hidden = !result.warnings?.length;

    $("warning").textContent =
      result.warnings?.join(" ") || "";

    $("content").hidden = false;

    render();

    showMessage();
  } catch (error) {
    showMessage(
      error.message +
      (data ? " Previously loaded data is still displayed." : ""),

      "error"
    );
  } finally {
    busy = false;

    updateBusy();
  }
}

/* ---------- Development summary ---------- */

function summaryHtml(current) {
  const st = current.statistics;

  const rating = scoreForSource(
    current.source,
    st
  );

  const maximum =
    current.source === "weekly" ? 3 : 5;

  return card(
    "📊 Development summary",

    `
      ${metrics([
        metric(
          "Finished sessions",
          current.current.length,
          "highlight"
        ),

        metric(
          "Recorded minutes",
          current.recordedDurations
            ? current.minutes
            : "–"
        ),

        metric(
          "Recorded actions",
          st.actions,
          "highlight"
        ),

        metric(
          "Raw percentage",
          formatPercentage(st.percentage),
          "positive"
        ),

        metric(
          "Calculated score",
          rating == null
            ? "–"
            : `${number(rating)}/${maximum}`
        ),

        metric(
          "Skills observed",
          `${current.observedSkills}/${current.skills.length}`
        ),

        metric(
          "Player rating",
          current.playerRating == null
            ? "–"
            : `${number(current.playerRating)}/5`
        ),

        metric(
          "Enjoyment",
          current.playerEnjoyment == null
            ? "–"
            : `${number(current.playerEnjoyment)}/5`,
          "positive"
        ),
      ])}

      <p class="subtle">
        ${esc(monthLabel(current.month))}
        · ${esc(current.source)} skills
        · ${esc(st.coverage.label)}
      </p>

      <p class="subtle">
        ${current.improved.length} improved skills,
        ${current.strengths.length} established strengths
        and ${current.priorities.length} development priorities.
      </p>

      <p class="subtle">
        Session counts and ratings include all finished sessions.
        Skill results use only the selected assessment.
      </p>
    `
  );
}

/* ---------- Skill lists ---------- */

function skillList(items, mode, limit = 5) {
  if (!items.length) {
    return empty(
      mode === "coverage"
        ? "All skills have at least 10 recorded actions."
        : "No qualifying skills for this period."
    );
  }

  function row(item) {
    const st = item.statistics;

    let result = percent(st.percentage);

    let details = `${st.actions} actions`;

    let style = "";

    if (mode === "improved") {
      result =
        `+${number(item.trend.difference)} pp`;

      details =
        `${formatPercentage(item.before.percentage)} → ` +
        formatPercentage(st.percentage);

      style = "green";
    }

    if (mode === "coverage") {
      result = `${st.actions}/${MIN_ACTIONS}`;

      details =
        `${MIN_ACTIONS - st.actions} more actions needed`;

      style = "orange";
    }

    if (mode === "strength") {
      style = "green";

      details +=
        ` · ${item.recordedSessions} sessions`;
    }

    return `
      <div class="skill-row">

        <div>

          <b>${esc(item.name)}</b>

          <small>
            ${esc(item.section)}
          </small>

          <small>
            ${esc(details)}
          </small>

        </div>

        <strong class="${style}">
          ${result}
        </strong>

      </div>
    `;
  }

  const visible = items.slice(0, limit);

  const remaining = items.slice(limit);

  return `
    ${visible.map(row).join("")}

    ${remaining.length
      ? `
        <details>

          <summary>
            Show ${remaining.length} more
          </summary>

          ${remaining.map(row).join("")}

        </details>
      `
      : ""}
  `;
}

/* ---------- Latest session ---------- */

function renderLatest() {
  const session = finishedSessions(
    data.sessions,
    "",
    data.today
  ).at(-1);

  if (!session) {
    $("latest").innerHTML = card(
      "⚽ Latest session",

      empty("Finish your first session to begin.")
    );

    return;
  }

  const items = session.observations.filter(
    (item) => item.source === source
  );

  const st = aggregateStatistics(items);

  const id = encodeURIComponent(
    session.sessionId
  );

  $("latest").innerHTML = card(
    "⚽ Latest finished session",

    `
      <h3>${esc(session.title)}</h3>

      <p class="subtle">

        ${esc([
          session.date,
          session.type,
          session.position,
          session.durationMinutes
            ? `${session.durationMinutes} min`
            : "",
        ].filter(Boolean).join(" · "))}

      </p>

      ${metrics([
        metric("Actions", st.actions),

        metric(
          "Percentage",
          formatPercentage(st.percentage),
          "positive"
        ),

        metric(
          "Player rating",
          session.playerRating == null
            ? "–"
            : `${session.playerRating}/5`
        ),
      ])}

      ${session.playerReflection
        ? `
          <p>
            <b>Player reflection:</b>
            ${esc(session.playerReflection)}
          </p>
        `
        : ""}

      <div class="actions">

        <a
          class="text-link"
          href="/sessions?sessionId=${id}"
        >
          Open session →
        </a>

        <a
          class="text-link"
          href="/analysis?sessionId=${id}"
        >
          AI analysis →
        </a>

        <a
          class="text-link"
          href="/live?timeline=${id}"
        >
          Timeline →
        </a>

      </div>
    `
  );
}

/* ---------- Goals ---------- */

function goalHtml(goal, editable = true) {
  const statusStyle =
    goal.achieved
      ? "done"
      : goal.progress == null
        ? "waiting"
        : "";

  return `
    <article class="goal">

      <div class="heading">

        <b>${esc(goal.title)}</b>

        <span class="badge ${statusStyle}">
          ${esc(goal.status)}
        </span>

      </div>

      <p>
        ${esc(skillName(goal.skillId))}
      </p>

      <p class="subtle">
        ${esc(GOAL_METRICS[goal.metric])}
      </p>

      <p class="subtle">
        ${esc(goal.date)} → ${esc(goal.dueDate)}
      </p>

      ${metrics([
        metric(
          "Baseline",
          formatPercentage(goal.baseline)
        ),

        metric(
          "Current",
          formatPercentage(goal.currentValue)
        ),

        metric(
          "Target",
          formatPercentage(goal.target),
          "highlight"
        ),
      ])}

      ${goal.progress != null
        ? `
          <progress
            max="100"
            value="${goal.progress}"
          ></progress>

          <p class="subtle">
            ${number(goal.progress)}% of target improvement
            · ${goal.actions} actions
          </p>
        `
        : `
          <p class="subtle">
            ${goal.actions}/${MIN_ACTIONS} actions
            required before progress is calculated.
          </p>
        `}

      ${goal.notes
        ? `<p>${esc(goal.notes)}</p>`
        : ""}

      ${editable
        ? `
          <div class="actions">

            <button
              data-goal-training="${esc(goal.id)}"
            >
              ＋ Training
            </button>

            <button
              class="danger"
              data-delete="${esc(goal.id)}"
            >
              Remove
            </button>

          </div>
        `
        : ""}

    </article>
  `;
}

function renderGoals() {
  const goals = allGoals();

  $("goals").innerHTML = goals.length
    ? goals.map((item) => goalHtml(item)).join("")
    : empty(
      "No goals yet. Create your first development goal."
    );

  const current = goals.filter(
    (item) =>
      item.dueDate >= data.today &&
      !item.achieved
  );

  $("currentGoals").innerHTML = current.length
    ? current.slice(0, 3)
      .map((item) => goalHtml(item, false))
      .join("")
    : empty("No active goals.");
}

/* ---------- AI recommendations ---------- */

function selectedAnalysis() {
  return data.analyses.find(
    (item) => item.analysisId === selectedAnalysisId
  ) ?? null;
}

function populateAnalyses() {
  const select = $("analysisSelect");

  select.replaceChildren();

  const analyses = data.analyses.filter(
    (item) =>
      item.source === source ||
      item.source === "combined"
  );

  for (const item of analyses) {
    select.add(
      new Option(
        `${item.from} → ${item.to} · ${item.source} · ${
          item.analyzedAt.slice(0, 10)
        }`,

        item.analysisId
      )
    );
  }

  if (
    analyses.some(
      (item) =>
        item.analysisId === selectedAnalysisId
    )
  ) {
    select.value = selectedAnalysisId;
  }

  if (!analyses.length) {
    select.add(
      new Option("No saved analyses", "")
    );
  }

  selectedAnalysisId = select.value;
}

function renderRecommendations() {
  const analysis = selectedAnalysis();

  if (!analysis) {
    $("recommendations").innerHTML = empty(
      "Generate an analysis on the AI page first."
    );

    $("aiExercises").innerHTML = empty(
      "No saved AI exercises."
    );

    return;
  }

  const followups = records("followup");

  $("recommendations").innerHTML = `
    <p>${esc(analysis.summary)}</p>

    <p class="subtle">
      Saved AI suggestions. They may no longer
      reflect the latest observations.
    </p>

    ${analysis.priorities.map((item) => `
      <div class="list-item">

        <b>${esc(item.skill)}</b>

        <p>${esc(item.target)}</p>

        <small>${esc(item.measurement)}</small>

        <small>${esc(item.timeframe)}</small>

        <button
          data-ai-goal="${esc(item.skill)}"
        >
          Create related goal
        </button>

      </div>
    `).join("")}

    <h3>Next-session recommendations</h3>

    ${analysis.recommendations.map((text, index) => {
      const saved = followups.find(
        (item) =>
          item.analysisId === analysis.analysisId &&
          item.index === index
      );

      return `
        <div class="list-item">

          <span
            class="badge ${
              saved?.status === "Completed"
                ? "done"
                : ""
            }"
          >
            ${esc(saved?.status || "Not started")}
          </span>

          <p>${esc(text)}</p>

          ${saved?.notes
            ? `<small>${esc(saved.notes)}</small>`
            : ""}

          <button data-followup="${index}">
            Update progress
          </button>

        </div>
      `;
    }).join("") || empty("No recommendations.")}

    ${analysis.followUp.length
      ? `
        <h3>AI follow-up assessment</h3>

        ${analysis.followUp.map((item) => `
          <div class="list-item">

            <b>${esc(item.recommendation)}</b>

            <p>${esc(item.status)}</p>

            <p>${esc(item.evidence)}</p>

            <small>
              Next step: ${esc(item.nextStep)}
            </small>

          </div>
        `).join("")}
      `
      : ""}
  `;

  $("aiExercises").innerHTML =
    analysis.exercises.length
      ? `
        <p class="subtle">
          From saved analysis:
          ${esc(analysis.from)} → ${esc(analysis.to)}
        </p>

        ${analysis.exercises.map((item, index) => `
          <details class="exercise">

            <summary>${esc(item.name)}</summary>

            <p><b>Purpose:</b> ${esc(item.purpose)}</p>

            <p><b>Setup:</b> ${esc(item.setup)}</p>

            <p>${esc(item.instructions)}</p>

            <p><b>Duration:</b> ${esc(item.duration)}</p>

            <p><b>Progression:</b> ${esc(item.progression)}</p>

            <p>
              <b>Success:</b>
              ${esc(item.successCriteria)}
            </p>

            <button data-ai-exercise="${index}">
              ＋ Plan activity
            </button>

          </details>
        `).join("")}
      `
      : empty("No exercises in this analysis.");
}

/* ---------- Training ---------- */

function renderTraining() {
  const activities = monthlyRecords("activity");

  const completed = activities.filter(
    (item) => item.completed
  );

  const minutes = completed.reduce(
    (sum, item) => sum + item.minutes,
    0
  );

  $("trainingSummary").innerHTML = metrics([
    metric("Activities", activities.length),

    metric(
      "Completed",
      completed.length,
      "positive"
    ),

    metric(
      "Training minutes",
      minutes,
      "highlight"
    ),
  ]);

  $("activities").innerHTML = activities.length
    ? activities.map((item) => `
      <div class="list-item">

        <div class="heading">

          <b>${esc(item.title)}</b>

          <span
            class="badge ${item.completed ? "done" : ""}"
          >
            ${item.completed ? "Completed" : "Planned"}
          </span>

        </div>

        <small>
          ${esc(item.date)} · ${item.minutes} minutes
        </small>

        ${item.skillId
          ? `<small>${esc(skillName(item.skillId))}</small>`
          : ""}

        ${item.notes
          ? `<p>${esc(item.notes)}</p>`
          : ""}

        <div class="actions">

          <button data-activity="${esc(item.id)}">
            Edit / complete
          </button>

          <button
            class="danger"
            data-delete="${esc(item.id)}"
          >
            Remove
          </button>

        </div>

      </div>
    `).join("")
    : empty("No training activities this month.");

  renderExercises();
}

function renderExercises() {
  const query = $("exerciseSearch").value
    .trim()
    .toLowerCase();

  const html = EXERCISES.map((item, index) => {
    const searchable = [
      item.name,
      item.category,
      item.instructions,
    ].join(" ").toLowerCase();

    if (!searchable.includes(query)) {
      return "";
    }

    return `
      <details class="exercise">

        <summary>
          ${esc(item.name)} · ${item.minutes} min
        </summary>

        <p>
          <span class="badge">
            ${esc(item.category)}
          </span>
        </p>

        <p>${esc(item.instructions)}</p>

        <p>
          <b>Challenge:</b>
          ${esc(item.target)}
        </p>

        <button data-exercise="${index}">
          ＋ Plan activity
        </button>

      </details>
    `;
  }).join("");

  $("exercises").innerHTML =
    html || empty("No matching exercises.");
}

/* ---------- Milestones ---------- */

function renderMilestones() {
  const items = records("milestone")
    .sort((a, b) => b.date.localeCompare(a.date));

  $("milestones").innerHTML = items.length
    ? items.map((item) => `
      <div class="list-item">

        <b>🏆 ${esc(item.title)}</b>

        <small>${esc(item.date)}</small>

        <p>${esc(item.notes)}</p>

        <button
          class="danger"
          data-delete="${esc(item.id)}"
        >
          Remove
        </button>

      </div>
    `).join("")
    : empty("No personal milestones yet.");

  const timeline = achievementTimeline(
    data.sessions,
    data.records,
    data.today
  );

  function eventHtml(item) {
    return `
      <div class="timeline-item">

        <b>${esc(item.title)}</b>

        <small>
          ${esc(item.date)} · ${esc(item.type)}
        </small>

        ${item.notes
          ? `<p>${esc(item.notes)}</p>`
          : ""}

      </div>
    `;
  }

  $("timeline").innerHTML = timeline.length
    ? `
      ${timeline.slice(0, 8).map(eventHtml).join("")}

      ${timeline.length > 8
        ? `
          <details>

            <summary>
              Earlier achievements (${timeline.length - 8})
            </summary>

            ${timeline.slice(8).map(eventHtml).join("")}

          </details>
        `
        : ""}
    `
    : empty(
      "Your achievements will appear here."
    );
}

/* ---------- Positions ---------- */

function positionsHtml() {
  const positions = positionPerformance(
    report.current,
    source
  );

  if (!positions.length) {
    return empty(
      "Enter a playing position when creating sessions."
    );
  }

  return `
    ${table(
      ["Position", "Sessions", "Actions", "Raw %"],

      positions.map((item) => `
        <tr>

          <td>${esc(item.position)}</td>

          <td>${item.sessions}</td>

          <td>${item.statistics.actions}</td>

          <td>
            ${percent(item.statistics.percentage)}

            ${item.statistics.actions < MIN_ACTIONS
              ? "<br><small>Limited</small>"
              : ""}
          </td>

        </tr>
      `)
    )}

    <p class="subtle">
      Different positions may contain different
      skills and numbers of recorded actions.
    </p>
  `;
}

/* ---------- Calendar ---------- */

function calendarEvents() {
  const events = [];

  for (const session of finishedSessions(data.sessions)) {
    events.push({
      date: session.date,
      title: session.title || session.type,
      icon: "🔵",
      label: "Finished session",
      sessionId: session.sessionId,
    });
  }

  for (const item of data.records) {
    if (item.kind === "activity") {
      events.push({
        date: item.date,
        icon: "🟢",
        title: item.title,

        label:
          `${item.minutes} min · ` +
          (item.completed ? "Completed" : "Planned"),

        activityId: item.id,
      });
    }

    if (item.kind === "milestone") {
      events.push({
        date: item.date,
        title: item.title,
        icon: "🏆",
        label: "Personal milestone",
      });
    }

    if (item.kind === "goal") {
      events.push({
        date: item.dueDate,
        title: item.title,
        icon: "🟠",
        label: "Goal deadline",
      });
    }
  }

  return events;
}

function renderCalendar() {
  const { from, to } = monthRange(month);

  const first = new Date(`${from}T00:00:00Z`);

  const offset = (first.getUTCDay() + 6) % 7;

  const days = Number(to.slice(-2));

  const events = calendarEvents();

  $("calendarTitle").textContent = monthLabel(month);

  let html = "<span></span>".repeat(offset);

  for (let day = 1; day <= days; day++) {
    const date =
      `${month}-${String(day).padStart(2, "0")}`;

    const matching = events.filter(
      (item) => item.date === date
    );

    const icons = [
      ...new Set(
        matching.map((item) => item.icon)
      ),
    ];

    html += `
      <button
        type="button"

        class="calendar-day
          ${date === data.today ? "today" : ""}
          ${date === selectedDate ? "selected" : ""}
          ${matching.length ? "has-events" : ""}"

        data-date="${date}"

        aria-label="${date}, ${matching.length} events"
      >

        ${day}

        <small>
          ${icons.join("")}
        </small>

      </button>
    `;
  }

  $("calendarGrid").innerHTML = html;

  $("dayTitle").textContent = selectedDate;

  const dayEvents = events.filter(
    (item) => item.date === selectedDate
  );

  $("dayEvents").innerHTML = dayEvents.length
    ? dayEvents.map((item) => `
      <div class="list-item">

        <b>
          ${item.icon} ${esc(item.title)}
        </b>

        <small>${esc(item.label)}</small>

        ${item.sessionId
          ? `
            <a
              class="text-link"
              href="/sessions?sessionId=${
                encodeURIComponent(item.sessionId)
              }"
            >
              Open session →
            </a>
          `
          : ""}

        ${item.activityId
          ? `
            <button data-activity="${esc(item.activityId)}">
              Edit activity
            </button>
          `
          : ""}

      </div>
    `).join("")
    : empty("No events on this date.");
}

function changeMonth(amount) {
  const date = new Date(
    `${month}-01T00:00:00Z`
  );

  date.setUTCMonth(date.getUTCMonth() + amount);

  month = date.toISOString().slice(0, 7);

  selectedDate = `${month}-01`;

  $("month").value = month;

  render();
}

/* ---------- Reports ---------- */

function renderReport() {
  const activities = monthlyRecords("activity")
    .filter((item) => item.completed);

  const trainingMinutes = activities.reduce(
    (sum, item) => sum + item.minutes,
    0
  );

  const range = monthRange(month);

  const reportEnd =
    range.to < data.today
      ? range.to
      : data.today;

  const goals = allGoals(reportEnd)
    .filter((item) =>
      item.date <= reportEnd &&
      item.dueDate >= range.from
    );

  const milestones = monthlyRecords("milestone");

  const observed = report.skills.filter(
    (item) => item.statistics.actions > 0
  );

  $("report").innerHTML = `
    ${card(
      "⚽ Learning4Kids · Development report",

      `
        <h3>${esc(monthLabel(month))}</h3>

        <p>
          Assessment: ${esc(source)}
        </p>

        <p class="subtle">
          Generated ${esc(data.today)}.
          Based on finished sessions currently stored.
        </p>
      `
    )}

    ${summaryHtml(report)}

    ${card(
      "📈 Most improved",

      skillList(
        report.improved,
        "improved",
        100
      )
    )}

    ${card(
      "💪 Established strengths",

      skillList(
        report.strengths,
        "strength",
        100
      )
    )}

    ${card(
      "🎯 Development priorities",

      skillList(
        report.priorities,
        "priority",
        100
      )
    )}

    ${card(
      "📋 Recorded skills",

      table(
        [
          "Skill",
          "Actions",
          "Previous",
          "Current",
          "Trend",
        ],

        observed.map((item) => `
          <tr>

            <td>
              ${esc(skillName(item.skillId))}
            </td>

            <td>${item.statistics.actions}</td>

            <td>
              ${percent(item.before.percentage)}
            </td>

            <td>
              ${percent(item.statistics.percentage)}
            </td>

            <td>
              ${esc(item.trend.label)}
            </td>

          </tr>
        `)
      )
    )}

    ${card(
      "👀 Observation coverage",

      `
        <p>
          ${report.needsObservations.length}
          skills have fewer than ${MIN_ACTIONS} actions.
        </p>

        ${skillList(
          report.needsObservations,
          "coverage",
          100
        )}
      `
    )}

    ${card(
      "🎯 Goals during this month",

      goals.length
        ? goals.map(
          (item) => goalHtml(item, false)
        ).join("")
        : empty("No goals for this period.")
    )}

    ${card(
      "⚽ Training activities",

      `
        ${metrics([
          metric(
            "Completed activities",
            activities.length
          ),

          metric(
            "Training minutes",
            trainingMinutes
          ),
        ])}

        ${activities.map((item) => `
          <div class="list-item">

            ${esc(item.date)}
            · ${esc(item.title)}
            · ${item.minutes} min

          </div>
        `).join("")}

        <p class="subtle">
          Logged training activities are shown separately
          from recorded sessions to avoid double counting.
        </p>
      `
    )}

    ${card(
      "📍 Playing positions",
      positionsHtml()
    )}

    ${card(
      "🏆 Personal milestones",

      milestones.length
        ? milestones.map((item) => `
          <div class="list-item">

            <b>${esc(item.title)}</b>

            <small>${esc(item.date)}</small>

            <p>${esc(item.notes)}</p>

          </div>
        `).join("")
        : empty("No personal milestones this month.")
    )}
  `;

  renderEvaluations();
}

/* ---------- Evaluations ---------- */

function renderEvaluations() {
  const comparison = evaluationComparison(
    report.current,
    data.records
  );

  $("evaluations").innerHTML = `
    ${metrics([
      metric(
        "Paired sessions",
        comparison.pairedCount
      ),

      metric(
        "Parent average",
        number(comparison.parentAverage),
        "highlight"
      ),

      metric(
        "Player average",
        number(comparison.playerAverage),
        "positive"
      ),

      metric(
        "Parent − player",
        number(comparison.difference)
      ),
    ])}

    ${table(
      [
        "Session",
        "Parent /5",
        "Player /5",
        "Fun /5",
        "Difference",
        "Action",
      ],

      comparison.items.map((item) => `
        <tr>

          <td>
            ${esc(item.title)}
            <br>
            <small>${esc(item.date)}</small>
          </td>

          <td>${number(item.parentRating)}</td>

          <td>${number(item.playerRating)}</td>

          <td>${number(item.enjoyment)}</td>

          <td>${number(item.difference)}</td>

          <td>

            <button
              class="no-print"
              data-evaluation="${esc(item.sessionId)}"
            >
              ${item.parentRating == null ? "Rate" : "Edit"}
            </button>

          </td>

        </tr>
      `)
    )}

    ${comparison.items
      .filter((item) => item.notes)
      .map((item) => `
        <div class="list-item">

          <b>${esc(item.date)} · Parent reflection</b>

          <p>${esc(item.notes)}</p>

        </div>
      `).join("")}

    ${report.current
      .filter((item) =>
        item.playerReflection ||
        item.playerStrengths ||
        item.playerImprovements
      )
      .map((item) => `
        <div class="list-item">

          <b>${esc(item.date)} · Player reflection</b>

          ${item.playerStrengths
            ? `<p>Strengths: ${esc(item.playerStrengths)}</p>`
            : ""}

          ${item.playerImprovements
            ? `<p>Improve: ${esc(item.playerImprovements)}</p>`
            : ""}

          ${item.playerReflection
            ? `<p>${esc(item.playerReflection)}</p>`
            : ""}

        </div>
      `).join("")}
  `;
}

/* ---------- Editor helpers ---------- */

function field(
  label,
  name,
  value = "",
  type = "text",
  attributes = ""
) {
  return `
    <label>

      ${esc(label)}

      <input
        name="${esc(name)}"
        type="${esc(type)}"
        value="${esc(value)}"
        ${attributes}
      >

    </label>
  `;
}

function notesField(value = "") {
  return `
    <label>

      Notes

      <textarea
        name="notes"
        rows="4"
        maxlength="3000"
      >${esc(value)}</textarea>

    </label>
  `;
}

function skillOptions(
  selected = "",
  optional = false
) {
  const sources = optional
    ? ["weekly", "monthly"]
    : [source];

  return `
    <label>

      Skill

      <select
        name="skillId"
        ${optional ? "" : "required"}
      >

        <option value="">
          ${optional ? "General training" : "Select skill"}
        </option>

        ${sources.map((assessment) => `
          <optgroup label="${esc(assessment)}">

            ${getSkills(assessment).map((skill) => `
              <option
                value="${esc(skill.id)}"
                ${skill.id === selected ? "selected" : ""}
              >
                ${esc(skillName(skill.id))}
              </option>
            `).join("")}

          </optgroup>
        `).join("")}

      </select>

    </label>
  `;
}

function openEditor(
  mode,
  title,
  html,
  existing = null
) {
  if (!data || busy || pendingRequest) {
    if (pendingRequest) {
      showMessage(
        "Resolve your pending save first.",
        "error"
      );
    }

    return;
  }

  editorMode = mode;

  editing = existing;

  $("editorTitle").textContent = title;

  $("editorFields").innerHTML = html;

  $("editorMessage").textContent = "";

  $("editor").showModal();

  updateBusy();
}

/* ---------- Goal editor ---------- */

function openGoal(title = "") {
  const start = shiftDate(data.today, 1);

  openEditor(
    "goal",
    "🎯 New development goal",

    `
      ${field(
        "Goal title",
        "title",
        title,
        "text",
        'required maxlength="500"'
      )}

      ${skillOptions()}

      <label>

        Measurement

        <select name="metric">

          ${Object.entries(GOAL_METRICS)
            .map(([value, label]) => `
              <option value="${esc(value)}">
                ${esc(label)}
              </option>
            `).join("")}

        </select>

      </label>

      ${field(
        "Start date",
        "date",
        start,
        "date",
        "required"
      )}

      ${field(
        "Review date",
        "dueDate",
        shiftDate(start, 30),
        "date",
        "required"
      )}

      <p id="baselineInfo" class="subtle"></p>

      ${field(
        "Target (%)",
        "target",
        "",
        "number",
        'required min="0" max="100" step="0.1"'
      )}

      ${notesField()}

      <p class="subtle">
        The baseline uses the 30 calendar days before
        the start date. At least 10 actions are required.
      </p>
    `
  );

  updateBaseline();
}

function updateBaseline() {
  if (
    editorMode !== "goal" ||
    !$("baselineInfo")
  ) {
    return;
  }

  const form = $("editorForm");

  const skillId = form.elements.skillId.value;

  const date = form.elements.date.value;

  const measurement = form.elements.metric.value;

  if (!skillId || !date) {
    $("baselineInfo").textContent =
      "Select a skill to see its baseline.";

    return;
  }

  try {
    const from = shiftDate(date, -30);

    const end = shiftDate(date, -1);

    const st = skillStatistics(
      data.sessions,
      skillId,
      from,
      end < data.today ? end : data.today
    );

    $("baselineInfo").textContent =
      `Baseline: ${formatPercentage(st[measurement])} ` +
      `· ${st.actions} actions` +
      (
        st.actions < MIN_ACTIONS
          ? " · More observations needed."
          : ""
      );
  } catch {
    $("baselineInfo").textContent =
      "Select a valid date.";
  }
}

/* ---------- Activity editor ---------- */

function openActivity(
  item = {},
  existing = null
) {
  openEditor(
    "activity",

    existing
      ? "⚽ Edit training"
      : "⚽ Training activity",

    `
      ${field(
        "Activity",
        "title",
        item.title ?? "",
        "text",
        'required maxlength="500"'
      )}

      ${field(
        "Date",
        "date",
        item.date ?? data.today,
        "date",
        "required"
      )}

      ${field(
        "Duration (minutes)",
        "minutes",
        item.minutes ?? 10,
        "number",
        'required min="1" max="1440" step="1"'
      )}

      ${skillOptions(
        item.skillId ?? "",
        true
      )}

      ${notesField(item.notes ?? "")}

      <label class="check">

        <input
          name="completed"
          type="checkbox"
          ${item.completed ? "checked" : ""}
        >

        Training completed

      </label>
    `,

    existing
  );
}

/* ---------- Milestone editor ---------- */

function openMilestone() {
  openEditor(
    "milestone",
    "🏆 Personal achievement",

    `
      ${field(
        "Achievement",
        "title",
        "",
        "text",
        'required maxlength="500" placeholder="First goal with my weak foot"'
      )}

      ${field(
        "Date",
        "date",
        data.today,
        "date",
        `required max="${data.today}"`
      )}

      ${notesField()}
    `
  );
}

/* ---------- Parent evaluation ---------- */

function openEvaluation(sessionId = "") {
  const sessions = [...report.current].reverse();

  if (!sessions.length) {
    showMessage(
      "No finished sessions in this month.",
      "error"
    );

    return;
  }

  const selectedId =
    sessionId || sessions[0].sessionId;

  const existing = records("evaluation").find(
    (item) => item.sessionId === selectedId
  );

  openEditor(
    "evaluation",
    "👨‍👦 Parent evaluation",

    `
      <label>

        Session

        <select name="sessionId" required>

          ${sessions.map((session) => `
            <option
              value="${esc(session.sessionId)}"
              ${
                session.sessionId === selectedId
                  ? "selected"
                  : ""
              }
            >
              ${esc(session.date)}
              · ${esc(session.title)}
              · ${esc(session.sessionId.slice(-6))}
            </option>
          `).join("")}

        </select>

      </label>

      <label>

        Parent rating — How did the player perform?

        <select name="rating" required>

          <option value="">Select rating</option>

          ${[1, 2, 3, 4, 5].map((value) => `
            <option
              value="${value}"
              ${
                existing?.rating === value
                  ? "selected"
                  : ""
              }
            >
              ${value}/5
            </option>
          `).join("")}

        </select>

      </label>

      ${notesField(existing?.notes ?? "")}

      <p class="subtle">
        The player's own rating is recorded separately
        in Sessions → Information → Player self-evaluation.
      </p>
    `,

    existing ?? null
  );
}

function updateEvaluationEditor() {
  const form = $("editorForm");

  const id = form.elements.sessionId.value;

  editing = records("evaluation").find(
    (item) => item.sessionId === id
  ) ?? null;

  form.elements.rating.value =
    editing?.rating ?? "";

  form.elements.notes.value =
    editing?.notes ?? "";
}

/* ---------- Follow-up editor ---------- */

function openFollowup(index) {
  const analysis = selectedAnalysis();

  if (!analysis) {
    return;
  }

  const existing = records("followup").find(
    (item) =>
      item.analysisId === analysis.analysisId &&
      item.index === index
  );

  const recommendation =
    analysis.recommendations[index];

  openEditor(
    "followup",

    "🧠 Recommendation progress",

    `
      <p>${esc(recommendation)}</p>

      <input
        type="hidden"
        name="analysisId"
        value="${esc(analysis.analysisId)}"
      >

      <input
        type="hidden"
        name="index"
        value="${index}"
      >

      <input
        type="hidden"
        name="title"
        value="${esc(recommendation)}"
      >

      <label>

        Status

        <select name="status">

          ${[
            "Planned",
            "Practising",
            "Completed",
            "Review",
          ].map((status) => `
            <option
              value="${status}"
              ${
                existing?.status === status
                  ? "selected"
                  : ""
              }
            >
              ${status}
            </option>
          `).join("")}

        </select>

      </label>

      ${field(
        "Review date",
        "date",
        data.today,
        "date",
        "required"
      )}

      ${notesField(existing?.notes ?? "")}
    `,

    existing ?? null
  );
}

/* ---------- Saving ---------- */

function editorRecord() {
  const form = $("editorForm");

  const input = Object.fromEntries(
    new FormData(form)
  );

  const record = {
    ...input,
    kind: editorMode,
  };

  if (editorMode === "goal") {
    record.target = Number(input.target);
  }

  if (editorMode === "activity") {
    record.minutes = Number(input.minutes);

    record.completed =
      form.elements.completed.checked;
  }

  if (editorMode === "evaluation") {
    record.rating = Number(input.rating);
  }

  if (editorMode === "followup") {
    record.index = Number(input.index);
  }

  return record;
}

async function submitRequest(request) {
  if (busy) {
    return;
  }

  busy = true;

  pendingRequest = request;

  updateBusy();

  $("editorMessage").textContent = "";

  try {
    const result = await api(
      "/api/development/save",

      request,

      { timeout: 120000 }
    );

    if (
      result.ok !== true ||
      !result.record ||
      result.record.requestId !== request.requestId
    ) {
      throw new Error(
        "The server did not confirm the save."
      );
    }

    const saved = result.record;

    const current = data.records.find(
      (item) => item.id === saved.id
    );

    if (!current || current.revision <= saved.revision) {
      data.records = data.records.filter(
        (item) => item.id !== saved.id
      );

      if (!saved.deletedAt) {
        data.records.push(saved);
      }
    }

    pendingRequest = null;

    if ($("editor").open) {
      $("editor").close();
    }

    if (
      saved.kind === "activity" &&
      !saved.deletedAt
    ) {
      month = saved.date.slice(0, 7);

      selectedDate = saved.date;

      $("month").value = month;
    }

    render();

    showMessage(
      result.duplicate
        ? "The original save was already completed."
        : "✓ Saved to Google Sheets.",

      "success"
    );
  } catch (error) {
    const definitive =
      error.status >= 400 &&
      error.status < 500 &&
      ![408, 429].includes(error.status);

    if (definitive) {
      pendingRequest = null;
    }

    const message = definitive
      ? error.message
      : (
        `Save not confirmed: ${error.message} ` +
        "Retry the original save."
      );

    if ($("editor").open) {
      $("editorMessage").textContent = message;

      $("editorFields")
        .querySelectorAll("input, select, textarea")
        .forEach((element) => {
          element.disabled = Boolean(pendingRequest);
        });
    } else {
      showMessage(message, "error");

      if (pendingRequest) {
        const retry = document.createElement("button");

        retry.textContent = "Retry original request";

        retry.onclick = () =>
          submitRequest(pendingRequest);

        $("message").appendChild(retry);
      }
    }
  } finally {
    busy = false;

    updateBusy();
  }
}

async function saveEditor(event) {
  event.preventDefault();

  if (pendingRequest) {
    await submitRequest(pendingRequest);

    return;
  }

  const requestId = createRequestId();

  await submitRequest({
    operation: "save",

    requestId,

    id: editing?.id ?? requestId,

    expectedRevision:
      editing?.revision ?? 0,

    record: editorRecord(),
  });
}

async function removeRecord(id) {
  if (busy || pendingRequest) {
    return;
  }

  const record = data.records.find(
    (item) => item.id === id
  );

  if (!record) {
    return;
  }

  if (
    !window.confirm(
      `Remove "${record.title}"?\n\n` +
      "The history will remain in Google Sheets."
    )
  ) {
    return;
  }

  await submitRequest({
    operation: "delete",

    id,

    requestId: createRequestId(),

    expectedRevision: record.revision,

    confirmed: true,
  });
}

/* ---------- Complete rendering ---------- */

function render() {
  if (!data) {
    return;
  }

  report = developmentReport(
    data.sessions,
    source,
    month,
    data.today
  );

  $("subtitle").textContent =
    `${monthLabel(month)} · ` +
    `${report.current.length} finished sessions · ` +
    `${report.statistics.actions} recorded actions`;

  $("summary").innerHTML = summaryHtml(report);

  $("improved").innerHTML = skillList(
    report.improved,
    "improved"
  );

  $("strengths").innerHTML = skillList(
    report.strengths,
    "strength"
  );

  $("priorities").innerHTML = skillList(
    report.priorities,
    "priority"
  );

  $("coverage").innerHTML = skillList(
    report.needsObservations,
    "coverage"
  );

  $("positions").innerHTML = positionsHtml();

  renderLatest();

  renderGoals();

  renderTraining();

  renderMilestones();

  populateAnalyses();

  renderRecommendations();

  renderCalendar();

  renderReport();
}

/* ---------- Events ---------- */

$("refreshBtn").onclick = () => {
  if (pendingRequest) {
    submitRequest(pendingRequest);

    return;
  }

  load();
};

$("source").onchange = () => {
  source = $("source").value;

  render();
};

$("month").onchange = () => {
  if (!$("month").value) {
    $("month").value = month;

    return;
  }

  month = $("month").value;

  selectedDate = data.today.startsWith(month)
    ? data.today
    : `${month}-01`;

  render();
};

$("quickGoalBtn").onclick = () => {
  showPage("goals");

  openGoal();
};

$("newGoalBtn").onclick = () => openGoal();

$("newActivityBtn").onclick = () =>
  openActivity({
    date: data.today.startsWith(month)
      ? data.today
      : `${month}-01`,
  });

$("addMilestoneBtn").onclick = openMilestone;

$("newMilestoneBtn").onclick = openMilestone;

$("newEvaluationBtn").onclick = () =>
  openEvaluation();

$("exerciseSearch").oninput = renderExercises;

$("analysisSelect").onchange = () => {
  selectedAnalysisId = $("analysisSelect").value;

  renderRecommendations();
};

$("previousMonthBtn").onclick = () =>
  changeMonth(-1);

$("nextMonthBtn").onclick = () =>
  changeMonth(1);

$("todayBtn").onclick = () => {
  month = data.today.slice(0, 7);

  selectedDate = data.today;

  $("month").value = month;

  render();
};

$("calendarActivityBtn").onclick = () =>
  openActivity({
    date: selectedDate,
  });

$("pdfBtn").onclick = () => {
  const original = document.title;

  document.title =
    `Learning4Kids-${source}-${month}`;

  window.print();

  document.title = original;
};

$("editorForm").onsubmit = saveEditor;

$("editorForm").addEventListener(
  "change",

  (event) => {
    if (editorMode === "goal") {
      updateBaseline();
    }

    if (
      editorMode === "evaluation" &&
      event.target.name === "sessionId"
    ) {
      updateEvaluationEditor();
    }
  }
);

function closeEditor() {
  if (busy) {
    return;
  }

  if (pendingRequest) {
    const confirmed = window.confirm(
      "The save has not been confirmed. " +
      "Closing will discard the retry request. " +
      "Check Google Sheets before creating another record."
    );

    if (!confirmed) {
      return;
    }

    pendingRequest = null;
  }

  $("editor").close();
}

$("closeEditorBtn").onclick = closeEditor;

$("editor").addEventListener("cancel", (event) => {
  event.preventDefault();

  closeEditor();
});

document.addEventListener("click", (event) => {
  const button = event.target.closest("button");

  if (!button || button.disabled || busy) {
    return;
  }

  const action = button.dataset;

  if (action.page) {
    showPage(action.page);

    return;
  }

  if (action.go) {
    showPage(action.go);

    return;
  }

  if (!data) {
    return;
  }

  if (action.date) {
    selectedDate = action.date;

    renderCalendar();

    return;
  }

  if (action.delete) {
    removeRecord(action.delete);

    return;
  }

  if (action.activity) {
    const existing = records("activity").find(
      (item) => item.id === action.activity
    );

    if (existing) {
      openActivity(existing, existing);
    }

    return;
  }

  if (action.goalTraining) {
    const goal = records("goal").find(
      (item) => item.id === action.goalTraining
    );

    if (goal) {
      openActivity({
        title: goal.title,
        skillId: goal.skillId,
        date: data.today,
        notes: goal.notes,
      });
    }

    return;
  }

  if (action.exercise !== undefined) {
    const exercise = EXERCISES[
      Number(action.exercise)
    ];

    if (exercise) {
      openActivity({
        title: exercise.name,
        minutes: exercise.minutes,

        notes:
          `${exercise.instructions}\n\n` +
          `Challenge: ${exercise.target}`,
      });
    }

    return;
  }

  if (action.aiExercise !== undefined) {
    const exercise = selectedAnalysis()
      ?.exercises[Number(action.aiExercise)];

    if (exercise) {
      openActivity({
        title: exercise.name,

        notes: [
          exercise.purpose,
          exercise.setup,
          exercise.instructions,
          exercise.duration,
          exercise.progression,
          exercise.successCriteria,
        ].join("\n\n").slice(0, 3000),
      });
    }

    return;
  }

  if (action.aiGoal !== undefined) {
    openGoal(action.aiGoal);

    return;
  }

  if (action.followup !== undefined) {
    openFollowup(Number(action.followup));

    return;
  }

  if (action.evaluation) {
    openEvaluation(action.evaluation);
  }
});

/* ---------- PWA ---------- */

function updateConnection() {
  $("connection").textContent = navigator.onLine
    ? "● Online"
    : "● Offline · Reconnect to load or save development data.";

  $("connection").className = navigator.onLine
    ? "green"
    : "orange";
}

window.addEventListener("online", updateConnection);

window.addEventListener("offline", updateConnection);

window.addEventListener(
  "beforeinstallprompt",

  (event) => {
    event.preventDefault();

    deferredInstall = event;

    $("installBtn").hidden = false;
  }
);

$("installBtn").onclick = async () => {
  if (!deferredInstall) {
    return;
  }

  await deferredInstall.prompt();

  await deferredInstall.userChoice;

  deferredInstall = null;

  $("installBtn").hidden = true;
};

window.addEventListener("appinstalled", () => {
  $("installBtn").hidden = true;

  deferredInstall = null;

  showMessage(
    "✓ Learning4Kids installed.",
    "success"
  );
});

if (
  "serviceWorker" in navigator &&
  window.isSecureContext
) {
  navigator.serviceWorker.register("/sw.js")
    .catch((error) => {
      console.warn(
        "Service worker registration failed:",
        error
      );
    });
}

window.addEventListener(
  "beforeunload",

  (event) => {
    if (busy || pendingRequest) {
      event.preventDefault();

      event.returnValue = "";
    }
  }
);

/* ---------- Initialize ---------- */

$("month").value = month;

updateConnection();

showPage(
  location.hash.slice(1) || "overview"
);

load();
