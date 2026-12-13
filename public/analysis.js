/**
 * Learning4Kids
 * Existing monthly notes analysis.
 *
 * Phase 1C — Shared frontend API client.
 */

import {
  analysisApi,
} from "/api.js";

const $ = (id) => document.getElementById(id);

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

const SOURCE = "monthly";

let sessions = [];

let date = "";

let view = null;

let busy = false;

let loading = false;

let initializing = true;

let message = null;

let token = 0;

function setStatus(text) {
  $("status").textContent = text;
}

/* ---------- Browser storage ---------- */

function readLastDate() {
  try {
    return localStorage.getItem(
      "analysisDate"
    );
  } catch {
    return null;
  }
}

function storeLastDate(value) {
  try {
    localStorage.setItem(
      "analysisDate",
      value
    );
  } catch {
    // Continue without storing the selected date.
  }
}

/* ---------- Date selector ---------- */

function buildSelect() {
  if (!sessions.length) {
    $("session").innerHTML = `
      <option value="">
        No sessions found
      </option>
    `;

    return;
  }

  $("session").innerHTML = sessions
    .map((session) => {
      const tag = session.analyzed
        ? session.stale
          ? " · ⚠ outdated"
          : " · ✓ analyzed"
        : "";

      return `
        <option value="${esc(session.date)}">
          ${esc(session.date)}
          · ${session.entries} entries
          (${session.withNotes} with notes)${tag}
        </option>
      `;
    })
    .join("");

  $("session").value = date;
}

$("session").onchange = (event) => {
  if (busy) {
    return;
  }

  date = event.target.value;

  storeLastDate(date);

  openDate();
};

$("analyzeBtn").onclick = () => {
  analyze();
};

/* ---------- Initialize ---------- */

async function init() {
  initializing = true;

  render();

  try {
    const result = await analysisApi.sessions(
      SOURCE
    );

    sessions = result.sessions;

    const last = readLastDate();

    date = sessions.some(
      (session) => session.date === last
    )
      ? last
      : sessions[0]?.date || "";

    buildSelect();

    initializing = false;

    await openDate();
  } catch (error) {
    initializing = false;

    message = {
      kind: "err",
      text: error.message,
    };

    render();
  }
}

/* ---------- Open session date ---------- */

async function openDate() {
  const requestToken = ++token;

  view = null;

  message = null;

  loading = Boolean(date);

  render();

  if (!date) {
    return;
  }

  try {
    const result = await analysisApi.get(
      SOURCE,
      date
    );

    if (requestToken !== token) {
      return;
    }

    view = result;

    if (result.stale) {
      message = {
        kind: "warn",

        text:
          "New log entries were added after this analysis. Press Re-analyze to include them.",
      };
    }
  } catch (error) {
    if (requestToken !== token) {
      return;
    }

    message = {
      kind: "err",
      text: error.message,
    };
  } finally {
    if (requestToken === token) {
      loading = false;

      render();
    }
  }
}

/* ---------- Run AI analysis ---------- */

async function analyze() {
  if (
    !date ||
    busy ||
    loading ||
    initializing ||
    !view
  ) {
    return;
  }

  const selectedDate = date;

  busy = true;

  message = null;

  render();

  try {
    const result = await analysisApi.analyze(
      SOURCE,
      selectedDate
    );

    view = result;

    const session = sessions.find(
      (item) => item.date === selectedDate
    );

    if (session) {
      session.analyzed = true;

      session.stale = false;

      session.entries =
        result.entries.length;

      session.withNotes =
        result.entries.filter(
          (entry) => entry.notes
        ).length;
    }

    buildSelect();

    message = {
      kind: "ok",

      text:
        `Saved ✓ in tab "${result.tab}"`,
    };
  } catch (error) {
    message = {
      kind: "err",

      text:
        `Analysis not confirmed: ${error.message}`,
    };
  } finally {
    busy = false;

    render();
  }
}

/* ---------- Render helpers ---------- */

function list(items) {
  if (!Array.isArray(items) || !items.length) {
    return `
      <p class="muted">
        Nothing noted
      </p>
    `;
  }

  return `
    <ul class="points">
      ${items.map(
        (item) => `
          <li>${esc(item)}</li>
        `
      ).join("")}
    </ul>
  `;
}

function focusCard(
  label,
  focus,
  className
) {
  return `
    <div class="card ${className}">

      <div class="focus-label">
        ${esc(label)}
      </div>

      <h3>
        ${esc(focus?.area)}
      </h3>

      <p>
        ${esc(focus?.why)}
      </p>

      <p class="ideas">
        <b>Try:</b>
        ${esc(focus?.ideas)}
      </p>

    </div>
  `;
}

function notesTable(entries) {
  return `
    <details class="panel">

      <summary>
        📝 Log entries used (${entries.length})
      </summary>

      <div class="table-wrap">

        <table class="notes-table">

          <thead>

            <tr>
              <th>Section</th>
              <th>Skill</th>
              <th>Notes</th>
            </tr>

          </thead>

          <tbody>

            ${entries.map(
              (entry) => `
                <tr>

                  <td>
                    ${esc(entry.section)}
                  </td>

                  <td>
                    ${esc(entry.skill)}
                  </td>

                  <td class="note">
                    ${
                      entry.notes
                        ? esc(entry.notes)
                        : `<span class="none">(no notes)</span>`
                    }
                  </td>

                </tr>
              `
            ).join("")}

          </tbody>

        </table>

      </div>

    </details>
  `;
}

/* ---------- Render page ---------- */

function render() {
  const saved = view?.saved;

  const button = $("analyzeBtn");

  const hasNotes = Boolean(
    view?.entries?.some(
      (entry) => entry.notes
    )
  );

  button.disabled =
    !date ||
    busy ||
    loading ||
    initializing ||
    !view ||
    !hasNotes;

  button.textContent = busy
    ? "Analyzing…"
    : saved
      ? "Re-analyze"
      : "Analyze";

  $("session").disabled =
    busy || initializing;

  if (initializing) {
    setStatus("Loading sessions…");
  } else if (busy) {
    setStatus(
      "Asking the AI. This may take a moment…"
    );
  } else if (loading) {
    setStatus("Loading session…");
  } else {
    setStatus("");
  }

  let html = "";

  if (message) {
    html += `
      <div class="msg ${message.kind}">
        ${esc(message.text)}
      </div>
    `;
  }

  if (initializing) {
    html += `
      <div class="card empty">
        Loading sessions…
      </div>
    `;
  } else if (!date && !message) {
    html += `
      <div class="card empty">
        No sessions found in the skill log yet.
      </div>
    `;
  } else if (loading) {
    html += `
      <div class="card empty">
        Loading…
      </div>
    `;
  } else if (view && !saved) {
    html += `
      <div class="card empty">

        No analysis saved for
        ${esc(date)} yet.

        <br>

        ${
          hasNotes
            ? "Press <b>Analyze</b>."
            : "This session has no written notes to analyze."
        }

      </div>
    `;
  } else if (saved?.analysis) {
    const analysis = saved.analysis;

    html += `
      <div class="card">

        <h2>
          Summary · ${esc(date)}
        </h2>

        <p>
          ${esc(analysis.summary)}
        </p>

        <div class="meta">
          Analyzed ${esc(saved.analyzedAt)}
          · ${esc(saved.entryCount)} entries
        </div>

      </div>

      <div class="cols">

        <div class="card good">

          <h2>💪 Strengths</h2>

          ${list(analysis.strengths)}

        </div>

        <div class="card bad">

          <h2>🎯 Weaknesses</h2>

          ${list(analysis.weaknesses)}

        </div>

      </div>

      <div class="cols">

        ${focusCard(
          "Main focus · next 1–2 weeks",
          analysis.main_focus,
          "main"
        )}

        ${focusCard(
          "Secondary focus",
          analysis.secondary_focus,
          "second"
        )}

      </div>
    `;
  }

  if (view?.entries?.length) {
    html += notesTable(
      view.entries
    );
  }

  $("result").innerHTML = html;
}

/* ---------- Start ---------- */

init();