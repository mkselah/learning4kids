import {
  getSkillLevels,
  searchSkills,
  getSkillById,
} from "/shared/skills.js";

import {
  MONTHLY_SCALE,
} from "/shared/scoring.js";

import {
  guideDrafts,
  downloadOldDrafts,
} from "/draft-recovery.js";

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

const rich = (text) =>
  esc(text).replace(
    /\*\*(.+?)\*\*/g,
    "<b>$1</b>"
  );

let source =
  location.hash === "#monthly"
    ? "monthly"
    : "weekly";

let favouritesOnly = false;

let favourites = new Set();

let favouritesReadable = true;

function warning(text) {
  $("warning").hidden = false;

  $("warning").textContent = text;
}

function loadFavourites() {
  try {
    const saved = JSON.parse(
      localStorage.getItem("guideFavourites") || "[]"
    );

    if (!Array.isArray(saved)) {
      throw new Error();
    }

    favourites = new Set(
      saved.filter((id) => getSkillById(id))
    );
  } catch {
    favouritesReadable = false;

    warning(
      "Existing favourites could not be read. They have not been overwritten."
    );
  }
}

function toggleFavourite(id) {
  if (!favouritesReadable || !getSkillById(id)) {
    return;
  }

  const updated = new Set(favourites);

  if (updated.has(id)) {
    updated.delete(id);
  } else {
    updated.add(id);
  }

  try {
    localStorage.setItem(
      "guideFavourites",
      JSON.stringify([...updated])
    );

    favourites = updated;

    render();
  } catch {
    warning("Could not save favourites on this device.");
  }
}

function renderDraftNotice() {
  try {
    const drafts = guideDrafts();

    if (!drafts.length) {
      return;
    }

    $("draftNotice").innerHTML = `
      <section class="card storage-warning">

        <b>${drafts.length} previous Guide drafts found.</b>

        <p>
          Open an active session to import your existing
          observations.
        </p>

        <div class="row">

          <a href="/sessions">
            Open Sessions
          </a>

          <button id="backupBtn">
            Download backup
          </button>

        </div>

      </section>
    `;
  } catch (error) {
    warning(error.message);

    $("draftNotice").innerHTML = `
      <button id="backupBtn">
        Download original drafts
      </button>
    `;
  }

  if ($("backupBtn")) {
    $("backupBtn").onclick = downloadOldDrafts;
  }
}

function skillHtml(skill) {
  const favourite = favourites.has(skill.id);

  return `
    <section class="card" style="margin-top:0.8rem">

      <div class="skill-heading">

        <div>

          <div class="skill-section">
            ${esc(skill.section)}
          </div>

          <h2 class="skill-title">
            ${esc(skill.name)}
          </h2>

        </div>

        <button
          type="button"
          class="favourite-btn"
          data-favourite="${esc(skill.id)}"
          aria-pressed="${favourite}"
          aria-label="${favourite
            ? "Remove from favourites"
            : "Add to favourites"}"
          ${favouritesReadable ? "" : "disabled"}
        >
          ${favourite ? "★" : "☆"}
        </button>

      </div>

      ${skill.note
        ? `
          <div class="skill-note">
            ${rich(skill.note)}
          </div>
        `
        : ""}

      <details>

        <summary>Scoring descriptions</summary>

        <ul class="levels">

          ${getSkillLevels(skill.id).map(
            ({ points, description }) => `
              <li class="level c${points}">

                <span class="level-pts">
                  ${points}
                </span>

                <span class="level-text">
                  ${rich(description)}
                </span>

              </li>
            `
          ).join("")}

        </ul>

      </details>

    </section>
  `;
}

function render() {
  const query = $("search").value;

  const skills = favouritesOnly
    ? [
      ...searchSkills("weekly", query),
      ...searchSkills("monthly", query),
    ].filter((skill) => favourites.has(skill.id))
    : searchSkills(source, query);

  $("weeklyBtn").setAttribute(
    "aria-pressed",
    String(!favouritesOnly && source === "weekly")
  );

  $("monthlyBtn").setAttribute(
    "aria-pressed",
    String(!favouritesOnly && source === "monthly")
  );

  $("favouritesFilter").setAttribute(
    "aria-pressed",
    String(favouritesOnly)
  );

  $("favouritesFilter").textContent =
    `★ Favourites (${favourites.size})`;

  $("resultCount").textContent =
    `${skills.length} skills`;

  $("skills").innerHTML = skills.length
    ? skills.map(skillHtml).join("")
    : `
      <section class="card empty-state">
        <h2>No matching skills</h2>

        <p>
          Try another search or select another category.
        </p>
      </section>
    `;
}

function selectSource(value) {
  source = value;

  favouritesOnly = false;

  $("search").value = "";

  history.replaceState(null, "", `#${source}`);

  render();
}

$("weeklyBtn").onclick = () => selectSource("weekly");

$("monthlyBtn").onclick = () => selectSource("monthly");

$("favouritesFilter").onclick = () => {
  favouritesOnly = !favouritesOnly;

  render();
};

$("search").oninput = render;

$("clearBtn").onclick = () => {
  $("search").value = "";

  render();
};

$("skills").onclick = (event) => {
  const button = event.target.closest("[data-favourite]");

  if (button) {
    toggleFavourite(button.dataset.favourite);
  }
};

$("monthlyScale").innerHTML = `
  <table class="scale">

    <thead>
      <tr>
        <th>Percentage</th>
        <th>Rating</th>
      </tr>
    </thead>

    <tbody>

      ${MONTHLY_SCALE.map((item) => `
        <tr>
          <td>${esc(item.label)}</td>
          <td>${item.score}/5</td>
        </tr>
      `).join("")}

    </tbody>

  </table>
`;

loadFavourites();

renderDraftNotice();

render();
