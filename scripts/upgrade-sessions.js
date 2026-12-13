/**
 * Learning4Kids
 * Phase 2A — Spreadsheet upgrade utility.
 *
 * Preview:
 * npm run sessions:preview
 *
 * Apply:
 * npm run sessions:upgrade
 */

import {
  getSessionSheetId,
  planSessionUpgrade,
  upgradeSessionSchema,
} from "../lib/session-schema.js";

import {
  SESSION_SCHEMA_VERSION,
  SESSION_HEADER,
  SESSION_OBSERVATION_HEADER,
} from "../shared/session.js";

/* ---------- Arguments ---------- */

const argumentsList = process.argv.slice(2);

const apply = argumentsList.includes(
  "--apply"
);

const unknownArguments =
  argumentsList.filter(
    (argument) => argument !== "--apply"
  );

if (unknownArguments.length) {
  console.error(
    "Unknown arguments:",
    unknownArguments.join(", ")
  );

  process.exit(1);
}

/* ---------- Output ---------- */

function printHeading() {
  console.log("");

  console.log(
    "Learning4Kids — Session spreadsheet upgrade"
  );

  console.log(
    "==========================================="
  );

  console.log("");

  console.log(
    `Schema version: ${SESSION_SCHEMA_VERSION}`
  );

  console.log(
    `Mode: ${apply ? "APPLY" : "PREVIEW ONLY"}`
  );

  console.log("");

  console.log(
    `Session columns: ${SESSION_HEADER.length}`
  );

  console.log(
    `Observation columns: ${SESSION_OBSERVATION_HEADER.length}`
  );

  console.log("");
}

function printPlan(plan) {
  console.log(
    `Spreadsheet: ${plan.spreadsheetTitle}`
  );

  console.log("");

  console.table(
    plan.operations.map((operation) => ({
      Tab: operation.tab,

      Action: operation.action,

      Columns: operation.columns,
    }))
  );

  console.log("");

  console.log(
    `Google Sheets update operations: ${plan.requests.length}`
  );

  console.log("");
}

/* ---------- Main ---------- */

async function main() {
  printHeading();

  const sheetId = getSessionSheetId();

  console.log(
    "Reading spreadsheet structure..."
  );

  console.log("");

  const plan = await planSessionUpgrade(
    sheetId
  );

  printPlan(plan);

  if (!plan.requiresUpgrade) {
    console.log(
      "✓ Session spreadsheet structure is already current."
    );

    console.log("");

    console.log(
      "No spreadsheet changes required."
    );

    console.log("");

    return;
  }

  if (!apply) {
    console.log(
      "PREVIEW ONLY — No spreadsheet changes were made."
    );

    console.log("");

    console.log(
      "Review the spreadsheet name and planned operations."
    );

    console.log("");

    console.log(
      "To apply the upgrade:"
    );

    console.log("");

    console.log(
      "  npm run sessions:upgrade"
    );

    console.log("");

    return;
  }

  console.log(
    "Applying session spreadsheet upgrade..."
  );

  console.log("");

  const result = await upgradeSessionSchema(
    sheetId
  );

  console.log(
    "✓ Spreadsheet structure verified."
  );

  console.log("");

  console.table([
    {
      Tab: result.tabs.sessions.title,

      Columns:
        result.tabs.sessions.header.length,

      Status: "Ready",
    },

    {
      Tab: result.tabs.observations.title,

      Columns:
        result.tabs.observations.header.length,

      Status: "Ready",
    },
  ]);

  console.log("");

  console.log(
    result.upgraded
      ? "✓ Session spreadsheet upgrade completed."
      : "✓ Session spreadsheet was already current."
  );

  console.log("");

  console.log(
    "Existing Skill log and Notes analysis tabs were not rewritten."
  );

  console.log("");
}

main().catch((error) => {
  console.error("");

  console.error(
    "Session spreadsheet upgrade failed."
  );

  console.error("");

  console.error(error.message);

  console.error("");

  console.error(
    "Run npm run sessions:preview to check the current structure."
  );

  console.error("");

  process.exitCode = 1;
});