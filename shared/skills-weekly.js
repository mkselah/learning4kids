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
          "Executes the intended action cleanly, accurately and with appropriate weight, control or placement.",
          "Executes the action successfully, but a small technical adjustment would improve it.",
          "Technical error makes the action difficult or requires recovery.",
          "Technical error prevents the intended action from being completed effectively."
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
          "Selects one of the best available options considering pressure, space, teammates, risk and game situation.",
          "Chooses a reasonable action, but misses a better forward option.",
          "Decision is difficult/late/risky, despite a clearly better alternative.",
          "Selects a clearly inappropriate option that creates avoidable danger or wastes an obvious opportunity."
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
          "Checks relevant space, pressure or teammates early enough and demonstrates awareness through preparation or positioning.",
          "Makes a useful check, but misses some relevant information or could update it sooner.",
          "Checks late or incompletely, limiting preparation for the next action.",
          "Doesnt scan for relevant information and remains visibly unaware of an important situation."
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
          "Creates or maintains a valuable passing option, creates space for a teammate or occupies a defender effectively.",
          "Provides a useful support option or maintains appropriate team spacing.",
          "Position or movement is slightly late, crowded or difficult to reach.",
          "Fails to provide needed support or occupies space that clearly restricts a teammate."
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
          "Effectively prevents danger, wins possession legally, forces play away from danger or protects a dangerous space.",
          "Maintains appropriate defensive shape, delays the opponent or provides useful cover.",
          "Reacts late or takes an imperfect position but still provides some defensive value.",
          "A clearly avoidable defensive error leaves a dangerous opponent or space unprotected."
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
          "Responds constructively to a challenge or mistake and actively engages in the next relevant action.",
          "Stays involved and positive, but without clear extra effort/bravery.",
          "Temporarily disengages but returns to the task independently or with encouragement.",
          "Remains disengaged from a relevant task despite a clear opportunity and appropriate support."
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
          "Demonstrates understanding and independently attempts the instruction in the next relevant situation.",
          "Understands and attempts the instruction with occasional assistance.",
          "Requires clarification or repeated reminders before attempting the instruction.",
          "Ignores instruction, breaks drill rule, stays unfocused, or does not apply correction after repeat."
        ]
      }
    ]
  }
]
);
