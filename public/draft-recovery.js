import {
  ALL_SKILLS,
  getSkillById,
} from "/shared/skills.js";

import {
  createObservationDraft,
  isValidSessionId,
} from "/shared/session.js";

import {
  MAX_ACTIONS,
  MAX_NOTES_LENGTH,
  hasObservation,
} from "/shared/observation.js";

import {
  isValidActionPoint,
} from "/shared/scoring.js";

function readMap(key) {
  const raw = localStorage.getItem(key);

  if (raw === null) {
    return {};
  }

  const value = JSON.parse(raw);

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new Error(
      `Invalid ${key} storage. Download your backup first.`
    );
  }

  return value;
}

function validObservation(taps, notes) {
  return (
    Array.isArray(taps) &&
    taps.length <= MAX_ACTIONS &&
    taps.every(isValidActionPoint) &&
    typeof notes === "string" &&
    notes.length <= MAX_NOTES_LENGTH
  );
}

function importKey(skillId) {
  return `learning4kids:guide-import:${skillId}`;
}

export function guideDrafts() {
  const tallies = readMap("guideTallies");
  const notes = readMap("guideNotes");

  const results = [];

  for (const skill of ALL_SKILLS) {
    const key = skill.legacyId;

    const taps = tallies[key] ?? [];
    const text = notes[key] ?? "";

    if (!validObservation(taps, text)) {
      throw new Error(
        `Invalid Guide draft: ${skill.name}. Original data retained.`
      );
    }

    if (!hasObservation(taps, text)) {
      continue;
    }

    const signature = JSON.stringify([taps, text]);

    if (
      localStorage.getItem(importKey(skill.id)) === signature
    ) {
      continue;
    }

    results.push({
      skillId: skill.id,
      source: skill.source,
      name: skill.name,
      section: skill.section,
      taps: [...taps],
      notes: text,
      signature,
    });
  }

  return results;
}

export function importGuideDraft(draft, item) {
  const skill = getSkillById(item.skillId);

  if (!skill) {
    throw new Error("Unknown skill.");
  }

  const existing = draft.observations[skill.id];

  if (
    existing &&
    hasObservation(existing.taps, existing.notes)
  ) {
    throw new Error(
      "This skill already contains observations. " +
      "Your existing observations have not been changed."
    );
  }

  if (!existing) {
    draft.selectedSkillIds.push(skill.id);
  }

  draft.observations[skill.id] = {
    ...(existing ?? createObservationDraft(skill.id)),
    taps: [...item.taps],
    notes: item.notes,
  };

  draft.guideImports ??= {};

  draft.guideImports[skill.id] = item.signature;
}

export function confirmGuideImports(draft, savedSession) {
  for (const [id, signature] of Object.entries(
    draft.guideImports ?? {}
  )) {
    const saved = savedSession.observations.find(
      (item) => item.skillId === id
    );

    if (!saved) {
      continue;
    }

    const [taps, notes] = JSON.parse(signature);

    if (
      saved.taps.length >= taps.length &&
      taps.every((point, index) => saved.taps[index] === point) &&
      (
        !notes.trim() ||
        saved.notes.includes(notes.trim())
      )
    ) {
      localStorage.setItem(
        importKey(id),
        signature
      );
    }
  }
}

function oldLiveKey(id) {
  return `learning4kids:live:v1:${id}`;
}

export function oldLiveDraft(id) {
  if (!isValidSessionId(id)) {
    return null;
  }

  const raw = localStorage.getItem(oldLiveKey(id));

  if (!raw) {
    return null;
  }

  if (
    localStorage.getItem(
      `learning4kids:live-recovered:${id}`
    ) === raw
  ) {
    return null;
  }

  const record = JSON.parse(raw);

  if (
    !record.live ||
    record.live.sessionId !== id
  ) {
    throw new Error("Unreadable old Live draft.");
  }

  return {
    raw,
    pending: Boolean(record.pending),
    live: record.live,
  };
}

export function recoverOldLiveDraft(session, draft) {
  const record = oldLiveDraft(session.sessionId);

  if (!record) {
    throw new Error("No old Live draft found.");
  }

  if (record.pending) {
    throw new Error(
      "This old Live save was not confirmed. " +
      "Check Google Sheets and download the backup before editing."
    );
  }

  const live = record.live;

  if (
    live.baseRevision !== session.revision ||
    draft.baseRevision !== session.revision ||
    session.status !== "active"
  ) {
    throw new Error(
      "The old draft belongs to another revision. " +
      "Download it and compare it with the saved session."
    );
  }

  if (
    !Array.isArray(live.selectedSkillIds) ||
    !live.observations ||
    !Array.isArray(live.events)
  ) {
    throw new Error("Invalid old Live draft.");
  }

  const updated = structuredClone(draft);

  for (const id of live.selectedSkillIds) {
    const item = live.observations[id];

    const skill = getSkillById(id);

    if (
      !skill ||
      !item ||
      item.skillId !== id ||
      item.source !== skill.source ||
      !validObservation(item.taps, item.notes)
    ) {
      throw new Error("Invalid observation in old Live draft.");
    }

    const original = session.observations.find(
      (observation) => observation.skillId === id
    );

    if (original) {
      if (
        original.observationId !== item.observationId ||
        !Array.isArray(item.baseTaps) ||
        JSON.stringify(original.taps) !==
          JSON.stringify(item.baseTaps) ||
        !original.taps.every(
          (point, index) => item.taps[index] === point
        )
      ) {
        throw new Error(
          "Saved observations differ from the old draft."
        );
      }
    }

    if (!hasObservation(item.taps, item.notes)) {
      continue;
    }

    if (!updated.observations[id]) {
      updated.selectedSkillIds.push(id);
    }

    updated.observations[id] = {
      observationId:
        original?.observationId ??
        createObservationDraft(id).observationId,

      skillId: id,
      source: skill.source,
      taps: [...item.taps],
      notes: item.notes,
    };
  }

  const annotations = live.events
    .filter((event) =>
      event.type === "note" ||
      event.type === "moment"
    )
    .map((event) => {
      const skill = getSkillById(event.skillId);

      const name = skill
        ? `${skill.name}: `
        : "";

      const prefix = event.type === "moment"
        ? "★ "
        : "";

      return `${prefix}${name}${event.text || "Important moment"}`;
    });

  if (annotations.length) {
    const notes = [
      updated.information.sessionNotes,
      ...annotations,
    ].filter(Boolean).join("\n");

    if (notes.length > 10000) {
      throw new Error(
        "Recovered notes exceed the session limit. Download the backup."
      );
    }

    updated.information.sessionNotes = notes;
  }

  updated.recoveredLive = record.raw;

  return updated;
}

export function confirmLiveRecovery(draft) {
  if (!draft.recoveredLive) {
    return;
  }

  const id = draft.sessionId;

  const raw = localStorage.getItem(oldLiveKey(id));

  if (raw === draft.recoveredLive) {
    localStorage.setItem(
      `learning4kids:live-recovered:${id}`,
      raw
    );
  }
}

export function downloadJSON(filename, data) {
  const blob = new Blob(
    [JSON.stringify(data, null, 2)],
    { type: "application/json" }
  );

  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");

  link.href = url;
  link.download = filename;

  link.click();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadOldDrafts() {
  const backup = {};

  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);

    if (
      key === "guideTallies" ||
      key === "guideNotes" ||
      key === "guideFavourites" ||
      key?.startsWith("guideSession:") ||
      key?.startsWith("learning4kids:live:v1:") ||
      key?.startsWith("learning4kids:session:v1:") ||
      key === "learning4kids:new-session:v1"
    ) {
      backup[key] = localStorage.getItem(key);
    }
  }

  downloadJSON(
    "learning4kids-drafts-backup.json",
    backup
  );
}
