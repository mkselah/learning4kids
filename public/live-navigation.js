/**
 * Learning4Kids
 */

import {
  isValidSessionId,
  sessionDraftKey,
} from "/shared/session.js";

import {
  liveDraftKey,
} from "/shared/live.js";

function createLink(
  href,
  text,
  className = "nav-link"
) {
  const link = document.createElement("a");

  link.href = href;

  link.textContent = text;

  link.className = className;

  return link;
}

/* ---------- Header navigation ---------- */

function installHeaderNavigation() {
  const row = document.querySelector(
    "header .row"
  );

  if (!row) {
    return;
  }

  if (!row.querySelector('a[href="/sessions"]')) {
    row.appendChild(
      createLink("/sessions", "⚽ Sessions")
    );
  }

  if (!row.querySelector('a[href="/live"]')) {
    row.appendChild(
      createLink("/live", "🔴 Live")
    );
  }
}

/* ---------- Draft helpers ---------- */

function hasLiveDraft(sessionId) {
  try {
    return localStorage.getItem(
      liveDraftKey(sessionId)
    ) !== null;
  } catch {
    return false;
  }
}

function normalDraftNeedsSaving(sessionId) {
  try {
    const raw = localStorage.getItem(
      sessionDraftKey(sessionId)
    );

    if (raw === null) {
      return false;
    }

    const record = JSON.parse(raw);

    return (
      !record?.draft ||
      record.draft.sessionId !== sessionId ||
      Boolean(record.pending) ||
      record.dirty !== false ||
      Boolean(record.draft.deletedObservationIds?.length)
    );
  } catch {
    return true;
  }
}

/* ---------- Session history integration ---------- */

function createSessionLiveLink(id, active) {
  const hasDraft = hasLiveDraft(id);

  const href =
    active || hasDraft
      ? `/live?sessionId=${encodeURIComponent(id)}`
      : `/live?timeline=${encodeURIComponent(id)}`;

  const text = hasDraft
    ? "🟠 Resume live draft"
    : active
      ? "🔴 Live observation"
      : "⏱ View timeline";

  const link = createLink(
    href,
    text,
    "session-live-link"
  );

  link.dataset.liveSession = id;

  Object.assign(link.style, {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minHeight: "44px",
    padding: "0.6rem 0.85rem",
    marginTop: "0.5rem",
    marginLeft: "0.4rem",
    borderRadius: "8px",
    border: "1px solid #a9c4ef",
    background: hasDraft ? "#fff7dc" : "#eaf1ff",
    color: hasDraft ? "#854d0e" : "#174da9",
    fontWeight: "650",
    fontSize: "0.9rem",
    textDecoration: "none",
  });

  link.addEventListener("click", (event) => {
    if (
      active &&
      !hasLiveDraft(id) &&
      normalDraftNeedsSaving(id)
    ) {
      event.preventDefault();

      window.alert(
        "This session has unsaved changes or a pending request. Resume it and press Save all before entering live mode."
      );
    }
  });

  return link;
}

function installHistoryNavigation() {
  const history = document.getElementById(
    "historyList"
  );

  if (!history) {
    return;
  }

  function decorate() {
    const buttons = history.querySelectorAll(
      "button[data-open]"
    );

    for (const button of buttons) {
      const id = button.dataset.open;

      if (!isValidSessionId(id)) {
        continue;
      }

      const card = button.closest(
        ".history-card"
      );

      if (!card) {
        continue;
      }

      if (card.querySelector("[data-live-session]")) {
        continue;
      }

      const active = card.classList.contains(
        "active"
      );

      const link = createSessionLiveLink(
        id,
        active
      );

      button.insertAdjacentElement(
        "afterend",
        link
      );

      if (active && hasLiveDraft(id)) {
        const warning = document.createElement("p");

        warning.className = "subtle";

        warning.style.color = "#92400e";

        warning.textContent =
          "A live draft exists on this device. Resume it before making normal session changes.";

        card.appendChild(warning);
      }
    }
  }

  const observer = new MutationObserver(decorate);

  observer.observe(history, {
    childList: true,
    subtree: true,
  });

  decorate();

  window.addEventListener("storage", (event) => {
    if (
      event.key === null ||
      event.key.startsWith("learning4kids:live:")
    ) {
      history.querySelectorAll(
        "[data-live-session]"
      ).forEach((link) => link.remove());

      decorate();
    }
  });
}

/* ---------- Session editor shortcut ---------- */

function installEditorShortcut() {
  const actions = document.getElementById(
    "sessionActions"
  );

  const history = document.getElementById(
    "historyList"
  );

  const editor = document.getElementById(
    "editorView"
  );

  const save = document.getElementById(
    "saveBtn"
  );

  const badge = document.getElementById(
    "sessionBadge"
  );

  const status = document.getElementById(
    "draftStatus"
  );

  if (
    !actions ||
    !history ||
    !editor ||
    !save ||
    !badge ||
    !status
  ) {
    return;
  }

  let selectedSessionId = null;

  const button = document.createElement("button");

  button.id = "editorLiveBtn";

  button.type = "button";

  button.textContent = "🔴 Live";

  button.hidden = true;

  button.style.color = "#174da9";

  button.style.background = "#eaf1ff";

  button.style.borderColor = "#a6c1f3";

  actions.appendChild(button);

  history.addEventListener(
    "click",
    (event) => {
      const open = event.target.closest(
        "button[data-open]"
      );

      if (
        open &&
        !open.disabled &&
        isValidSessionId(open.dataset.open)
      ) {
        selectedSessionId = open.dataset.open;
      }
    },
    true
  );

  const newButton = document.getElementById(
    "newBtn"
  );

  newButton?.addEventListener(
    "click",
    () => {
      selectedSessionId = null;
    },
    true
  );

  function update() {
    const active =
      !editor.hidden &&
      badge.classList.contains("active");

    button.hidden = !active;

    button.disabled =
      save.disabled ||
      status.classList.contains("dirty");

    button.title = button.disabled
      ? "Save your session changes first."
      : "Open live observation.";
  }

  button.addEventListener("click", () => {
    if (button.disabled) {
      return;
    }

    if (!selectedSessionId) {
      location.href = "/live";

      return;
    }

    if (normalDraftNeedsSaving(selectedSessionId)) {
      window.alert(
        "Press Save all before entering live observation."
      );

      return;
    }

    location.href =
      `/live?sessionId=${encodeURIComponent(selectedSessionId)}`;
  });

  const observer = new MutationObserver(update);

  observer.observe(editor, {
    attributes: true,
    attributeFilter: ["hidden"],
  });

  observer.observe(save, {
    attributes: true,
    attributeFilter: ["disabled", "hidden"],
  });

  observer.observe(status, {
    attributes: true,
    attributeFilter: ["class"],
    childList: true,
  });

  observer.observe(badge, {
    attributes: true,
    attributeFilter: ["class"],
    childList: true,
  });

  update();
}

/* ---------- Initialize ---------- */

installHeaderNavigation();

if (location.pathname === "/sessions") {
  installHistoryNavigation();

  installEditorShortcut();
}