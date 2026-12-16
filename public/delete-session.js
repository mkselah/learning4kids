import {
  api,
} from "/api.js";

import {
  createRequestId,
  isValidSessionId,
  sessionDraftKey,
} from "/shared/session.js";

import {
  liveDraftKey,
} from "/shared/live.js";

let deleting = false;

const pendingDeletions = new Map();

/* ---------- Local drafts ---------- */

function readDrafts(sessionId) {
  try {
    const sessionKey = sessionDraftKey(
      sessionId
    );

    const liveKey = liveDraftKey(
      sessionId
    );

    return {
      sessionKey,

      liveKey,

      ordinary: localStorage.getItem(
        sessionKey
      ),

      live: localStorage.getItem(
        liveKey
      ),
    };
  } catch {
    throw new Error(
      "Local drafts cannot be checked. Enable browser storage before deleting."
    );
  }
}

function inspectDrafts(drafts) {
  const messages = [];

  for (const [name, raw] of [
    ["Session", drafts.ordinary],

    ["Live", drafts.live],
  ]) {
    if (raw === null) {
      continue;
    }

    let record;

    try {
      record = JSON.parse(raw);
    } catch {
      throw new Error(
        `${name} draft is unreadable. Back it up before deleting this session.`
      );
    }

    if (record?.pending) {
      throw new Error(
        `${name} save confirmation is pending. Resolve it before deleting this session.`
      );
    }

    if (name === "Live") {
      if (record?.live?.timer?.running) {
        throw new Error(
          "Pause the live timer and close live observation before deleting."
        );
      }

      messages.push(
        `Live draft: ${record?.live?.events?.length ?? 0} unsaved events.`
      );
    }

    if (
      name === "Session" &&
      record?.dirty
    ) {
      messages.push(
        "The session has unsaved local changes."
      );
    }
  }

  return messages;
}

function draftsUnchanged(sessionId, original) {
  const current = readDrafts(sessionId);

  return (
    current.ordinary === original.ordinary &&
    current.live === original.live
  );
}

function clearConfirmedDrafts(drafts) {
  let changed = false;

  try {
    for (const [key, original] of [
      [drafts.sessionKey, drafts.ordinary],

      [drafts.liveKey, drafts.live],
    ]) {
      const current =
        localStorage.getItem(key);

      if (current === original) {
        if (current !== null) {
          localStorage.removeItem(key);
        }
      } else {
        changed = true;
      }
    }
  } catch {
    changed = true;
  }

  return !changed;
}

/* ---------- Delete request ---------- */

async function deleteSession(
  sessionId,
  button
) {
  if (
    deleting ||
    !isValidSessionId(sessionId)
  ) {
    return;
  }

  deleting = true;

  const originalLabel = button.textContent;

  button.disabled = true;

  button.textContent = "Checking…";

  try {
    let pending = pendingDeletions.get(
      sessionId
    );

    if (!pending) {
      const result = await api(
        "/api/session/get",

        {
          sessionId,
        }
      );

      const session = result.session;

      if (
        !session ||
        session.sessionId !== sessionId ||
        session.status !== "active"
      ) {
        throw new Error(
          "Only active sessions can be deleted."
        );
      }

      const drafts = readDrafts(sessionId);

      const warnings = inspectDrafts(
        drafts
      );

      const information =
        session.information;

      const title =
        information.title ||
        information.type;

      const confirmed = window.confirm(
        "Delete this active session?\n\n" +

        `${title}\n` +
        `${information.date}\n` +

        `Session ID: ${sessionId.slice(-8)}\n` +

        `${session.observations.length} saved observations\n` +

        `${session.summary.totalActions} saved actions\n\n` +

        (
          warnings.length
            ? warnings.join("\n") + "\n\n"
            : ""
        ) +

        "The session and its saved observations will be hidden from the app.\n\n" +

        "Local drafts for this session will be removed after confirmation.\n\n" +

        "Existing spreadsheet rows will be preserved as soft-deleted records.\n\n" +

        "There is no restore button in the app."
      );

      if (!confirmed) {
        return;
      }

      if (!draftsUnchanged(sessionId, drafts)) {
        throw new Error(
          "The local draft changed while confirming. Reload before deleting."
        );
      }

      pending = {
        drafts,

        body: {
          sessionId,

          expectedRevision:
            session.revision,

          requestId: createRequestId(),

          confirmed: true,
        },
      };

      pendingDeletions.set(
        sessionId,
        pending
      );
    } else {
      const retry = window.confirm(
        "Retry the original deletion request?\n\n" +
        "The previous request was not confirmed."
      );

      if (!retry) {
        return;
      }

      if (
        !draftsUnchanged(
          sessionId,
          pending.drafts
        )
      ) {
        throw new Error(
          "The local draft has changed. Refresh and check the saved session."
        );
      }
    }

    button.textContent = "Deleting…";

    const result = await api(
      "/api/session/delete",

      pending.body,

      {
        timeout: 120000,
      }
    );

    if (
      result.ok !== true ||
      result.deleted !== true ||
      result.sessionId !== sessionId ||
      !result.deletedAt
    ) {
      throw new Error(
        "The server did not confirm deletion."
      );
    }

    pendingDeletions.delete(sessionId);

    const cleared = clearConfirmedDrafts(
      pending.drafts
    );

    if (!cleared) {
      window.alert(
        "Session deleted. A newer or inaccessible local draft was preserved."
      );
    }

    location.replace(
      location.pathname === "/live"
        ? "/live"
        : "/sessions"
    );
  } catch (error) {
    const definitive =
      error.status >= 400 &&
      error.status < 500 &&
      ![408, 429].includes(error.status);

    if (definitive) {
      pendingDeletions.delete(sessionId);
    }

    window.alert(
      pendingDeletions.has(sessionId)
        ? (
          `Deletion not confirmed: ${error.message}\n\n` +
          "Local drafts have been retained. Retry using the same button."
        )
        : error.message
    );
  } finally {
    deleting = false;

    button.disabled = false;

    button.textContent =
      pendingDeletions.has(sessionId)
        ? "Retry deletion"
        : originalLabel;
  }
}

/* ---------- Delete button ---------- */

function createButton(sessionId) {
  const button = document.createElement(
    "button"
  );

  button.type = "button";

  button.className = "danger";

  button.dataset.deleteSession = sessionId;

  button.textContent = "🗑 Delete session";

  Object.assign(button.style, {
    marginTop: "0.55rem",

    marginLeft: "0.4rem",

    minHeight: "44px",

    color: "#b91c1c",

    borderColor: "#efb3b3",

    background: "#fff5f5",

    borderRadius: "8px",

    fontWeight: "650",
  });

  button.addEventListener(
    "click",

    (event) => {
      event.preventDefault();

      event.stopPropagation();

      deleteSession(
        sessionId,
        button
      );
    }
  );

  return button;
}

/* ---------- Sessions history ---------- */

function installSessionButtons() {
  const list = document.getElementById(
    "historyList"
  );

  if (!list) {
    return;
  }

  const requestedId = new URLSearchParams(
    location.search
  ).get("sessionId");

  let opened = false;

  function decorate() {
    const buttons = list.querySelectorAll(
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

      if (
        card.classList.contains("active") &&
        !card.querySelector(
          "[data-delete-session]"
        )
      ) {
        card.appendChild(
          createButton(id)
        );
      }

      if (
        !opened &&
        requestedId === id
      ) {
        opened = true;

        openWhenReady(button);
      }
    }
  }

  const observer = new MutationObserver(
    decorate
  );

  observer.observe(list, {
    childList: true,
    subtree: true,
  });

  decorate();
}

function openWhenReady(button) {
  let attempts = 0;

  function open() {
    if (!button.isConnected) {
      return;
    }

    if (!button.disabled) {
      history.replaceState(
        null,
        "",
        "/sessions"
      );

      button.click();

      return;
    }

    attempts++;

    if (attempts < 100) {
      setTimeout(open, 100);
    }
  }

  setTimeout(open, 0);
}

/* ---------- Live session selection ---------- */

function installLiveButtons() {
  const list = document.getElementById(
    "activeList"
  );

  if (!list) {
    return;
  }

  function decorate() {
    const buttons = list.querySelectorAll(
      "button[data-live]"
    );

    for (const button of buttons) {
      const id = button.dataset.live;

      if (!isValidSessionId(id)) {
        continue;
      }

      const card = button.closest(
        ".session-card"
      );

      if (
        !card ||
        card.querySelector(
          "[data-delete-session]"
        )
      ) {
        continue;
      }

      card.appendChild(
        createButton(id)
      );
    }
  }

  const observer = new MutationObserver(
    decorate
  );

  observer.observe(list, {
    childList: true,
    subtree: true,
  });

  decorate();
}

/* ---------- Initialize ---------- */

if (location.pathname === "/sessions") {
  installSessionButtons();
}

if (location.pathname === "/live") {
  installLiveButtons();
}
