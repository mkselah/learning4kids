/**
 * Learning4Kids
 * Shared weekly skill definitions.
 *
 * Extracted from the original skill guide.
 *
 * Stable skill IDs must not be changed when
 * display names or descriptions are edited.
 *
 * Scoring descriptions are ordered:
 * [3 points, 2 points, 1 point, 0 points]
 *
 * Compatible with Node.js and browser ES modules.
 */

function freezeDefinitions(sections) {
  for (const section of sections) {
    for (const skill of section.skills) {
      Object.freeze(skill.levels);
      Object.freeze(skill.aliases);
      Object.freeze(skill);
    }

    Object.freeze(section.skills);
    Object.freeze(section);
  }

  return Object.freeze(sections);
}

export const WEEKLY_DEFINITIONS = freezeDefinitions(
[
  {
    "section": "Weekly",
    "skills": [
      {
        "id": "weekly.technical-execution",
        "source": "weekly",
        "section": "Weekly",
        "name": "Technical execution",
        "dashboardName": "Technical execution",
        "legacyId": "Weekly · Technical execution",
        "aliases": [],
        "note": "**Includes:** first touch, passing, ball control, dribbling, shooting, weak foot.",
        "levels": [
          "Action succeeds **and** improves play: controlled touch into space, completed forward/useful pass, successful dribble, shot on target, or weak-foot action works.",
          "Action succeeds and keeps possession, but does not improve play.",
          "Action is messy/heavy/slow, but he or team recovers possession.",
          "Action fails: possession lost, ball out, pass intercepted, dribble tackled, shot wasted, or touch gives opponent ball."
        ]
      },
      {
        "id": "weekly.decision-making",
        "source": "weekly",
        "section": "Weekly",
        "name": "Decision-making",
        "dashboardName": "Decision-making",
        "legacyId": "Weekly · Decision-making",
        "aliases": [],
        "note": "**Includes:** choosing pass, dribble, shoot, protect, or turn.",
        "levels": [
          "Chooses the best available action **and** it works: improves attack, escapes pressure, or prevents danger.",
          "Chooses a safe action that works, but misses a better forward option.",
          "Decision is late/risky/wrong, but team keeps ball or avoids danger.",
          "Decision causes loss, danger, or wasted chance: forced dribble, bad shot choice, held ball too long, or ignored open teammate."
        ]
      },
      {
        "id": "weekly.scanning-awareness",
        "source": "weekly",
        "section": "Weekly",
        "name": "Scanning and awareness",
        "dashboardName": "Scanning and awareness",
        "legacyId": "Weekly · Scanning and awareness",
        "aliases": [],
        "note": "**Includes:** looking before receiving, while playing, and while defending.",
        "levels": [
          "Scans/checks shoulder **and** uses the information correctly: turns away from pressure, finds open teammate, opens body, or tracks danger.",
          "Scans, but action is only safe/neutral. Possession or defensive shape is kept.",
          "Scan is late/incomplete, causing pressure or missed option, but no clear loss/danger.",
          "Does not scan and misses pressure, teammate, space, or runner, causing loss or danger."
        ]
      },
      {
        "id": "weekly.off-ball-movement-support",
        "source": "weekly",
        "section": "Weekly",
        "name": "Off-ball movement and support",
        "dashboardName": "Off-ball movement and support",
        "legacyId": "Weekly · Off-ball movement and support",
        "aliases": [],
        "note": "**Includes:** support angles, runs into space, movement after passing, availability.",
        "levels": [
          "Movement creates a clear useful option: open passing lane, forward run, support behind ball, or pulls defender away.",
          "Movement makes him available, but does not clearly improve attack.",
          "Movement is late/too close/too far, but he remains partly useful.",
          "Stands still, hides behind opponent, blocks teammate space, or is disconnected from play."
        ]
      },
      {
        "id": "weekly.defending-pressing-recovery",
        "source": "weekly",
        "section": "Weekly",
        "name": "Defending, pressing, and recovery",
        "dashboardName": "Defending, pressing, and recovery",
        "legacyId": "Weekly · Defending, pressing, and recovery",
        "aliases": [],
        "note": "**Includes:** pressing, recovery runs, duels, tracking, interceptions, blocks, tackles.",
        "levels": [
          "Defensive action wins ball, blocks shot/pass, forces turnover, tracks runner, or stops clear danger.",
          "Defensive action delays opponent or keeps good position, but does not win ball.",
          "Defensive action is late/weak, but still slows play slightly or he recovers.",
          "Stops, fails to recover, gets beaten easily, loses runner, or action creates danger."
        ]
      },
      {
        "id": "weekly.mentality-body-language",
        "source": "weekly",
        "section": "Weekly",
        "name": "Mentality and body language",
        "dashboardName": "Mentality and body language",
        "legacyId": "Weekly · Mentality and body language",
        "aliases": [],
        "note": "**Includes:** effort, bravery, reaction after mistakes, positivity.",
        "levels": [
          "After challenge/mistake, immediately tries again, sprints, asks for ball, encourages, or takes brave action.",
          "Stays involved and positive, but without clear extra effort/bravery.",
          "Shows frustration/hesitation briefly, but returns to play.",
          "Gives up, avoids action, complains, stops running, or negative reaction affects next play."
        ]
      },
      {
        "id": "weekly.coachability-listening",
        "source": "weekly",
        "section": "Weekly",
        "name": "Coachability and listening",
        "dashboardName": "Coachability and listening",
        "legacyId": "Weekly · Coachability and listening",
        "aliases": [],
        "note": "**Includes:** listening, applying corrections, focus, drill rules.",
        "levels": [
          "Listens first time **and** applies instruction/correction in next relevant action.",
          "Listens and follows task, but does not clearly apply correction yet.",
          "Needs repeated instruction or loses focus briefly, but then follows task.",
          "Ignores instruction, breaks drill rule, stays unfocused, or does not apply correction after repeat."
        ]
      }
    ]
  }
]
);
