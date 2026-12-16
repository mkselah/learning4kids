import {
  api,
} from "/api.js";

import {
  formatPercentage,
  roundNumber,
} from "/shared/scoring.js";

import {
  getSkillDisplayName,
} from "/shared/skills.js";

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

const periods = {
  single: "Single session",
  last3: "Last 3 sessions",
  last5: "Last 5 sessions",
  last10: "Last 10 sessions",
  days7: "Last 7 days",
  days30: "Last 30 days",
  days90: "Last 90 days",
  months6: "Last 6 months",
  custom: "Custom period",
  season: "Entire season",
};

let overview = null;

let preview = null;

let busy = false;

let initialized = false;

let archived = [];

function money(value) {
  return Number.isFinite(value)
    ? `$${value.toFixed(6)}`
    : "Unknown";
}

function number(value) {
  return Number.isFinite(value)
    ? String(roundNumber(value, 2))
    : "–";
}

function time(value) {
  const date = new Date(value);

  return Number.isFinite(date.getTime())
    ? date.toLocaleString()
    : String(value ?? "");
}

function message(kind, text) {
  $("message").className = `message ${kind}`;

  $("message").textContent = text;

  $("message").hidden = !text;
}

function clearMessage() {
  message("", "");
}

function metric(label, value, highlight = false) {
  return `
    <div class="metric${highlight ? " highlight" : ""}">
      <span>${esc(label)}</span>
      <strong>${esc(value)}</strong>
    </div>
  `;
}

function card(title, content, style = "") {
  return `
    <section class="card ${style}">
      <h2>${esc(title)}</h2>
      ${content}
    </section>
  `;
}

function paragraph(text) {
  return `<p>${esc(text)}</p>`;
}

function list(items) {
  if (!Array.isArray(items) || !items.length) {
    return `<p class="subtle">–</p>`;
  }

  return `
    <ul>
      ${items.map(
        (item) => `<li>${esc(item)}</li>`
      ).join("")}
    </ul>
  `;
}

function field(label, value) {
  if (value == null || value === "") {
    return "";
  }

  return `
    <p><b>${esc(label)}:</b> ${esc(value)}</p>
  `;
}

/* ---------- Controls ---------- */

function updateControls() {
  $("filters").disabled = busy;

  $("refreshBtn").disabled = busy;

  $("previewBtn").disabled =
    busy ||
    !overview ||
    (
      $("period").value === "single" &&
      !$("session").value
    );

  $("legacyBtn").disabled = busy;

  const available = Boolean(
    preview &&
    !preview.tooLarge &&
    preview.configured
  );

  $("generateBtn").disabled =
    busy || !available;

  $("regenerateBtn").disabled =
    busy || !available;

  $("regenerateBtn").hidden =
    !preview?.saved;

  $("generateBtn").textContent =
    preview?.saved && !preview.stale
      ? "View current saved analysis · no cost"
      : "🧠 Generate OpenAI analysis";

  document.querySelectorAll(
    "[data-history], [data-legacy]"
  ).forEach((button) => {
    button.disabled = busy;
  });
}

async function run(operation, loadingText) {
  if (busy) {
    return;
  }

  busy = true;

  updateControls();

  message("info", loadingText);

  try {
    await operation();
  } catch (error) {
    message(
      "err",
      error.message || "The operation failed."
    );
  } finally {
    busy = false;

    updateControls();
  }
}

/* ---------- Session selection ---------- */

function populateSessions(preferredId = "") {
  const source = $("source").value;

  const historical = $("includeHistorical").checked;

  const select = $("session");

  const existing = preferredId || select.value;

  select.replaceChildren();

  const available = (overview?.sessions ?? [])
    .filter(
      (item) =>
        (historical || !item.historical) &&
        (
          source === "combined" ||
          item.sources.includes(source)
        )
    );

  for (const item of available) {
    const label = [
      item.date,

      item.title || item.type,

      item.historical ? "Historical group" : "",

      `${item.observations} observations`,

      item.historical
        ? ""
        : item.sessionId.slice(-6),
    ].filter(Boolean).join(" · ");

    select.add(
      new Option(label, item.sessionId)
    );
  }

  if (!available.length) {
    select.add(
      new Option("No matching sessions", "")
    );
  }

  if (
    available.some(
      (item) => item.sessionId === existing
    )
  ) {
    select.value = existing;
  }
}

function updateFields() {
  const period = $("period").value;

  $("sessionField").hidden = period !== "single";

  $("fromField").hidden = period !== "custom";

  $("toField").hidden = period !== "custom";

  populateSessions();

  updateControls();
}

function invalidatePreview() {
  preview = null;

  $("previewCard").hidden = true;

  $("result").replaceChildren();

  clearMessage();

  updateControls();
}

function options() {
  return {
    source: $("source").value,

    period: $("period").value,

    language: $("language").value,

    sessionId: $("session").value,

    from: $("from").value,

    to: $("to").value,

    compare: $("compare").checked,

    followUp: $("followUp").checked,

    includeHistorical:
      $("includeHistorical").checked,

    includeNotes:
      $("includeNotes").checked,
  };
}

/* ---------- Usage ---------- */

function renderUsage(usage) {
  $("usage").innerHTML = `
    <div class="metrics">

      ${metric("Saved requests", usage.requests)}

      ${metric("Completed", usage.completed)}

      ${metric("Incomplete", usage.failed)}

      ${metric("Input tokens", usage.inputTokens)}

      ${metric(
        "Cached input tokens",
        usage.cachedInputTokens
      )}

      ${metric("Output tokens", usage.outputTokens)}

      ${metric("Total tokens", usage.totalTokens)}

      ${metric(
        "Estimated cost",
        money(usage.estimatedCostUSD),
        true
      )}

    </div>

    <p class="subtle">
      Cost is estimated using the server pricing settings
      at the time of generation. Unknown-cost requests:
      ${esc(usage.unknownCostRequests)}.
      This is not an OpenAI billing statement.
    </p>
  `;
}

/* ---------- Input preview ---------- */

function renderSkills(skills) {
  if (!skills.length) {
    return `
      <p class="subtle">
        No verified numerical skill observations.
      </p>
    `;
  }

  return `
    <table>

      <thead>
        <tr>
          <th>Skill</th>
          <th>Source</th>
          <th>Actions</th>
          <th>Percentage</th>
          <th>Score</th>
          <th>0 / 1 / 2 / 3</th>
          <th>Coverage</th>
        </tr>
      </thead>

      <tbody>

        ${skills.map((item) => `
          <tr>

            <td>
              ${esc(
                getSkillDisplayName(
                  item.skillId,
                  { includeSection: true }
                )
              )}
            </td>

            <td>${esc(item.source)}</td>

            <td>${esc(item.actions)}</td>

            <td>${esc(
              formatPercentage(item.percentage)
            )}</td>

            <td>
              ${esc(
                item.score == null
                  ? "–"
                  : `${number(item.score)}/${
                    item.source === "weekly" ? 3 : 5
                  }`
              )}
            </td>

            <td>${esc(
              item.counts0to3.join(" / ")
            )}</td>

            <td>${esc(item.coverage)}</td>

          </tr>
        `).join("")}

      </tbody>

    </table>
  `;
}

function renderPreview() {
  if (!preview) {
    return;
  }

  $("previewCard").hidden = false;

  const input = preview.preview;

  const actions = input.current.skills.reduce(
    (total, item) => total + item.actions,
    0
  );

  $("previewSummary").innerHTML = `
    <p>
      ${esc(preview.from)} → ${esc(preview.to)}
    </p>

    <div class="metrics">

      ${metric(
        "Finished sessions",
        input.current.finishedSessions,
        true
      )}

      ${metric(
        "Historical groups",
        input.current.historicalGroups
      )}

      ${metric(
        "Observations",
        preview.observationCount
      )}

      ${metric(
        "Verified actions",
        actions,
        true
      )}

      ${metric(
        "Skills",
        input.current.skills.length
      )}

      ${metric(
        "Previous groups",
        input.historicalComparison.previousSessionGroups
      )}

      ${metric(
        "Analysis versions",
        preview.history.length
      )}

      ${metric(
        "Input characters",
        preview.characterCount.toLocaleString()
      )}

    </div>

    ${
      preview.tooLarge
        ? `
          <div class="message err">
            Input exceeds
            ${esc(preview.maximumCharacters)}
            characters. Disable notes or shorten the period.
          </div>
        `
        : ""
    }

    ${
      !preview.configured
        ? `
          <div class="message warn">
            OPENAI_API_KEY is not configured.
          </div>
        `
        : ""
    }
  `;

  $("skillsTable").innerHTML = renderSkills(
    input.current.skills
  );

  $("previewText").textContent = JSON.stringify(
    input,
    null,
    2
  );

  $("instructions").textContent =
    preview.instructions;

  $("outdated").innerHTML = preview.saved
    ? preview.stale
      ? `
        <div class="message warn">
          ⚠ The saved analysis is outdated.
          The input, scoring definitions, model
          or coaching instructions have changed.
        </div>
      `
      : `
        <div class="message ok">
          ✓ A matching analysis already exists.
        </div>
      `
    : "";

  if (preview.saved) {
    renderAnalysis(preview.saved);
  } else {
    $("result").replaceChildren();
  }

  renderUsage(preview.usage);

  updateControls();
}

async function loadPreview() {
  await run(async () => {
    preview = null;

    $("previewCard").hidden = true;

    $("result").replaceChildren();

    preview = await api(
      "/api/ai/preview",
      options(),
      { timeout: 180000 }
    );

    renderPreview();

    message(
      "ok",
      "Preview ready. No request has been sent to OpenAI."
    );
  }, "Preparing football observations…");
}

/* ---------- Report rendering ---------- */

function focusCard(label, focus, style) {
  if (!focus) {
    return "";
  }

  return card(
    label,

    `
      <h3>${esc(focus.area)}</h3>

      ${paragraph(focus.why)}

      ${field("Try", focus.ideas)}
    `,

    style
  );
}

function reportHtml(analysis) {
  if (!analysis) {
    return "";
  }

  let html = "";

  html += card(
    "📋 Summary",
    paragraph(analysis.summary)
  );

  html += card(
    "💪 Strengths",
    list(analysis.strengths),
    "good"
  );

  html += card(
    "🎯 Areas for improvement",
    list(analysis.weaknesses),
    "improve"
  );

  html += focusCard(
    "Main focus",
    analysis.main_focus,
    "focus"
  );

  html += focusCard(
    "Secondary focus",
    analysis.secondary_focus,
    "secondary"
  );

  if (analysis.evidence?.length) {
    html += card(
      "📊 Evidence",
      list(analysis.evidence)
    );
  }

  if (analysis.coverage) {
    html += card(
      "Observation coverage",
      paragraph(analysis.coverage)
    );
  }

  for (const [title, value] of [
    ["⚽ Technical analysis", analysis.technicalAnalysis],

    ["🧩 Tactical analysis", analysis.tacticalAnalysis],

    ["🧠 Mentality", analysis.mentalityAnalysis],

    [
      "📈 Historical development",
      analysis.historicalComparison,
    ],

    [
      "Training versus matches",
      analysis.trainingVsMatch,
    ],

    [
      "Opponent-level comparison",
      analysis.opponentComparison,
    ],
  ]) {
    if (value) {
      html += card(title, paragraph(value));
    }
  }

  if (analysis.developmentPriorities?.length) {
    html += `<h2>🎯 Development priorities</h2>`;

    for (const item of analysis.developmentPriorities) {
      html += card(
        item.skill,

        [
          field("Evidence", item.evidence),
          field("Baseline", item.baseline),
          field("Target", item.target),
          field("Measurement", item.measurement),
          field("Timeframe", item.timeframe),
        ].join(""),

        "priority"
      );
    }
  }

  if (analysis.exercises?.length) {
    html += `<h2>⚽ Recommended exercises</h2>`;

    for (const exercise of analysis.exercises) {
      html += card(
        exercise.name,

        [
          field("Purpose", exercise.purpose),
          field("Setup", exercise.setup),
          field("Instructions", exercise.instructions),
          field("Duration", exercise.duration),
          field("Progression", exercise.progression),

          field(
            "Success criteria",
            exercise.successCriteria
          ),
        ].join(""),

        "exercise"
      );
    }
  }

  if (analysis.nextSession?.length) {
    html += card(
      "📅 Next-session recommendations",
      list(analysis.nextSession),
      "focus"
    );
  }

  if (analysis.recommendationFollowUp?.length) {
    html += `<h2>🔄 Recommendation follow-up</h2>`;

    for (const item of analysis.recommendationFollowUp) {
      html += card(
        item.recommendation,

        [
          field("Status", item.status),
          field("Evidence", item.evidence),
          field("Next step", item.nextStep),
        ].join("")
      );
    }
  }

  if (analysis.childFeedback) {
    html += card(
      "⭐ Feedback for the player",

      paragraph(analysis.childFeedback),

      "child"
    );
  }

  if (analysis.limitations?.length) {
    html += card(
      "Observation limitations",
      list(analysis.limitations),
      "limits"
    );
  }

  return html;
}

function renderAnalysis(record) {
  if (!record?.analysis) {
    $("result").replaceChildren();
    return;
  }

  const usage = record.usage ?? {};

  const outdated = Boolean(
    preview &&
    record.scopeHash === preview.scopeHash &&
    record.contentHash !== preview.contentHash
  );

  $("result").innerHTML = `
    <section class="card">

      <div class="heading">

        <h2>Football analysis</h2>

        <span class="badge">
          Version ${esc(record.version)}
        </span>

      </div>

      <p class="subtle">

        ${esc(time(record.analyzedAt))}
        · ${esc(record.model)}
        · ${esc(record.options.language.toUpperCase())}

      </p>

      <p>

        ${esc(record.from)} → ${esc(record.to)}
        · ${esc(record.options.source)}
        · ${esc(periods[record.options.period])}

      </p>

      <p class="subtle">

        ${esc(record.sessionCount)} session groups
        · ${esc(record.observationCount)} observations
        · ${esc(usage.totalTokens ?? "–")} tokens
        · ${esc(money(usage.estimatedCostUSD))}

      </p>

      ${
        outdated
          ? `
            <div class="message warn">
              This saved version does not match
              the current evidence.
            </div>
          `
          : ""
      }

      <p class="subtle">
        AI-generated coaching suggestions.
        Review important conclusions against your observations.
      </p>

    </section>

    ${reportHtml(record.analysis)}
  `;
}

/* ---------- Generation ---------- */

async function generate(force = false) {
  if (!preview || busy || preview.tooLarge) {
    return;
  }

  if (
    !force &&
    preview.saved &&
    !preview.stale
  ) {
    renderAnalysis(preview.saved);

    message(
      "ok",
      "Current saved analysis loaded without an OpenAI request."
    );

    $("result").scrollIntoView();

    return;
  }

  const confirmed = window.confirm(
    "Send the previewed football data and coaching instructions to OpenAI?\n\n" +
    `Model: ${preview.model}\n` +
    `Session groups: ${preview.sessionCount}\n` +
    `Observations: ${preview.observationCount}\n\n` +
    "Check that notes contain no identifying or sensitive information.\n\n" +
    "OpenAI usage may incur a cost."
  );

  if (!confirmed) {
    return;
  }

  await run(async () => {
    const result = await api(
      "/api/ai/generate",

      {
        ...preview.options,

        confirmed: true,

        contentHash: preview.contentHash,

        force,
      },

      {
        timeout: 240000,
      }
    );

    preview = result;

    if (overview && result.saved) {
      overview.history = [
        result.saved,

        ...overview.history.filter(
          (record) =>
            record.analysisId !== result.saved.analysisId
        ),
      ];

      overview.usage = result.usage;
    }

    renderPreview();

    renderHistory();

    message(
      "ok",

      result.cached
        ? "Existing analysis loaded without additional cost."
        : `✓ Version ${result.saved.version} saved in "${result.tab}".`
    );

    $("result").scrollIntoView({
      behavior: "smooth",
    });
  }, "OpenAI is analysing the football observations…");
}

/* ---------- History ---------- */

function renderHistory() {
  const history = overview?.history ?? [];

  $("historyHeading").textContent =
    `📚 Analysis history (${history.length})`;

  if (!history.length) {
    $("history").innerHTML = `
      <p class="subtle">
        No new OpenAI analyses saved yet.
      </p>
    `;

    return;
  }

  $("history").innerHTML = history.map(
    (record, index) => `
      <div class="history-entry">

        <b>
          ${esc(record.from)} → ${esc(record.to)}
        </b>

        <span class="badge">
          v${esc(record.version)}
        </span>

        <p class="subtle">

          ${esc(record.options.source)}
          · ${esc(periods[record.options.period])}
          · ${esc(record.options.language.toUpperCase())}
          · ${esc(time(record.analyzedAt))}

        </p>

        <p class="subtle">

          ${esc(record.model)}
          · ${esc(money(record.usage?.estimatedCostUSD))}

        </p>

        <button
          type="button"
          data-history="${index}"
        >
          View analysis and check evidence
        </button>

      </div>
    `
  ).join("");
}

async function openHistory(index) {
  const record = overview.history[index];

  if (!record) {
    return;
  }

  invalidatePreview();

  const selected = record.options;

  $("source").value = selected.source;

  $("period").value = selected.period;

  $("language").value = selected.language;

  $("compare").checked = selected.compare;

  $("followUp").checked = selected.followUp;

  $("includeHistorical").checked =
    selected.includeHistorical;

  $("includeNotes").checked = selected.includeNotes;

  if (selected.from) {
    $("from").value = selected.from;
  }

  if (selected.to) {
    $("to").value = selected.to;
  }

  updateFields();

  if (selected.sessionId) {
    $("session").value = selected.sessionId;
  }

  await run(async () => {
    try {
      preview = await api(
        "/api/ai/preview",

        selected,

        { timeout: 180000 }
      );

      renderPreview();

      message(
        preview.contentHash === record.contentHash
          ? "ok"
          : "warn",

        preview.contentHash === record.contentHash
          ? "This version matches the current evidence."
          : "This version is outdated."
      );
    } catch (error) {
      preview = null;

      message(
        "warn",
        `Saved report loaded. Current evidence could not be checked: ${error.message}`
      );
    }

    renderAnalysis(record);

    $("result").scrollIntoView();
  }, "Checking saved analysis against current observations…");
}

/* ---------- Legacy archive ---------- */

async function loadLegacy() {
  await run(async () => {
    const result = await api(
      "/api/ai/legacy"
    );

    archived = result.records;

    $("legacy").innerHTML = archived.length
      ? archived.map((item, index) => `
        <div class="history-entry">

          <b>
            ${esc(item.date)}
            · ${esc(item.source)}
          </b>

          <p class="subtle">
            ${esc(item.record?.analyzedAt)}
          </p>

          <button
            type="button"
            data-legacy="${index}"
          >
            View original analysis
          </button>

        </div>
      `).join("")
      : `<p>No original analyses found.</p>`;

    message(
      "ok",
      `${archived.length} original analyses loaded.`
    );
  }, "Loading original Notes analysis records…");
}

function openLegacy(index) {
  const entry = archived[index];

  if (!entry) {
    return;
  }

  invalidatePreview();

  $("result").innerHTML = `
    <section class="card">

      <span class="badge">
        Original analysis · read-only
      </span>

      <h2>
        ${esc(entry.date)}
        · ${esc(entry.source)}
      </h2>

      <p class="subtle">
        ${esc(entry.record?.analyzedAt)}
      </p>

    </section>

    ${reportHtml(entry.record?.analysis)}
  `;

  $("result").scrollIntoView();
}

/* ---------- Initialization ---------- */

async function initialize() {
  await run(async () => {
    overview = await api(
      "/api/ai/overview",
      {},
      { timeout: 180000 }
    );

    $("modelInfo").textContent =
      `OpenAI · ${overview.model} · ` +
      (
        overview.configured
          ? "Ready"
          : "API key missing"
      );

    if (!initialized) {
      $("language").value = overview.language;

      $("to").value = overview.today;

      $("from").value = overview.today;

      const params = new URLSearchParams(
        location.search
      );

      const sessionId = params.get("sessionId");

      if (sessionId) {
        $("period").value = "single";

        $("source").value = "combined";

        $("compare").checked = false;

        $("includeHistorical").checked =
          sessionId.startsWith("legacy:");

        populateSessions(sessionId);

        $("session").value = sessionId;

        if (!$("session").value) {
          throw new Error(
            "The selected session is unavailable or not finished."
          );
        }
      }

      initialized = true;
    }

    preview = null;

    $("previewCard").hidden = true;

    $("result").replaceChildren();

    updateFields();

    renderHistory();

    renderUsage(overview.usage);

    message(
      "ok",
      `${overview.sessions.length} available session groups. Select a period and preview the data.`
    );
  }, "Loading football sessions and analysis history…");
}

/* ---------- Events ---------- */

$("filters").addEventListener(
  "change",
  () => {
    invalidatePreview();

    updateFields();
  }
);

$("previewBtn").onclick = loadPreview;

$("generateBtn").onclick =
  () => generate(false);

$("regenerateBtn").onclick =
  () => generate(true);

$("refreshBtn").onclick = initialize;

$("legacyBtn").onclick = loadLegacy;

$("history").onclick = (event) => {
  const button = event.target.closest(
    "[data-history]"
  );

  if (button && !busy) {
    openHistory(Number(button.dataset.history));
  }
};

$("legacy").onclick = (event) => {
  const button = event.target.closest(
    "[data-legacy]"
  );

  if (button && !busy) {
    openLegacy(Number(button.dataset.legacy));
  }
};

window.addEventListener(
  "beforeunload",

  (event) => {
    if (busy) {
      event.preventDefault();

      event.returnValue = "";
    }
  }
);

initialize();
