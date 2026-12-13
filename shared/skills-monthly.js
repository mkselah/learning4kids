/**
 * Learning4Kids
 * Shared monthly skill definitions.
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

export const MONTHLY_DEFINITIONS = freezeDefinitions(
[
  {
    "section": "Technical skills",
    "skills": [
      {
        "id": "monthly.technical.first-touch",
        "source": "monthly",
        "section": "Technical skills",
        "name": "First touch / ball control",
        "dashboardName": "First touch/ball control",
        "legacyId": "Technical skills · First touch / ball control",
        "aliases": [
          "First touch",
          "Ball control",
          "First touch and ball control"
        ],
        "note": null,
        "levels": [
          "First touch is controlled **and** improves next action: into space, away from defender, toward goal/pass option, or sets up shot/pass. Possession kept.",
          "First touch is controlled and possession kept, but ball stops or does not improve next action.",
          "First touch is loose/heavy, but he recovers before opponent wins it.",
          "First touch loses possession, goes out, or gives opponent clear chance to win ball."
        ]
      },
      {
        "id": "monthly.technical.passing",
        "source": "monthly",
        "section": "Technical skills",
        "name": "Passing",
        "dashboardName": "Passing",
        "legacyId": "Technical skills · Passing",
        "aliases": [],
        "note": null,
        "levels": [
          "Pass reaches teammate **and** improves play: breaks line, creates chance, escapes pressure, or gives teammate forward advantage.",
          "Pass reaches teammate and keeps possession, but does not improve attack or pressure situation.",
          "Pass reaches teammate but is weak/late/behind and puts teammate under pressure, or deflects but team keeps ball.",
          "Pass goes to opponent/out, is not reachable, or creates immediate danger for own team."
        ]
      },
      {
        "id": "monthly.technical.dribbling",
        "source": "monthly",
        "section": "Technical skills",
        "name": "Dribbling / 1v1",
        "dashboardName": "Dribbling/1v1",
        "legacyId": "Technical skills · Dribbling / 1v1",
        "aliases": [
          "Dribbling",
          "1v1",
          "Dribbling / 1 vs 1"
        ],
        "note": null,
        "levels": [
          "Beats defender or escapes pressure while keeping possession, creating space to pass/shoot/continue attack.",
          "Keeps possession under pressure but does not beat defender or improve position.",
          "Attempts dribble, touch is poor or direction bad, but he recovers possession.",
          "Dribble loses ball, runs out of play, or defender wins it cleanly."
        ]
      },
      {
        "id": "monthly.technical.shooting",
        "source": "monthly",
        "section": "Technical skills",
        "name": "Shooting",
        "dashboardName": "Shooting",
        "legacyId": "Technical skills · Shooting",
        "aliases": [],
        "note": null,
        "levels": [
          "Shot is on target **and** has enough power/placement to challenge keeper or score.",
          "Shot is on target but easy to save, or narrowly misses from a realistic shooting position.",
          "Shot is blocked/mishit, but decision to shoot was reasonable.",
          "Shot is far off target, too weak to reach goal, or taken when a pass/dribble was clearly better."
        ]
      },
      {
        "id": "monthly.technical.finishing",
        "source": "monthly",
        "section": "Technical skills",
        "name": "Finishing",
        "dashboardName": "Finishing",
        "legacyId": "Technical skills · Finishing",
        "aliases": [],
        "note": null,
        "levels": [
          "Scores, or forces a difficult save from close/clear chance.",
          "Shot is on target from a clear chance but keeper saves comfortably.",
          "Makes contact but misses target or hits weakly from a clear chance.",
          "Does not get shot away, loses ball, or misses ball completely in a clear finishing moment."
        ]
      },
      {
        "id": "monthly.technical.weak-foot",
        "source": "monthly",
        "section": "Technical skills",
        "name": "Weak foot",
        "dashboardName": "Weak foot",
        "legacyId": "Technical skills · Weak foot",
        "aliases": [
          "Weaker foot"
        ],
        "note": "Score only actions using weak foot.",
        "levels": [
          "Weak-foot action succeeds and improves play: completed pass, controlled touch, successful dribble touch, or shot on target.",
          "Weak-foot action succeeds but does not improve play much: safe pass, controlled touch standing still, shot weak but on target.",
          "Weak-foot action partly works but creates pressure: poor touch recovered, weak pass reaches teammate under pressure, shot mishit but continues attack.",
          "Weak-foot action fails: lost possession, pass to opponent/out, missed shot badly, touch loses ball."
        ]
      },
      {
        "id": "monthly.technical.turns",
        "source": "monthly",
        "section": "Technical skills",
        "name": "Turns / change direction",
        "dashboardName": "Turns/change direction",
        "legacyId": "Technical skills · Turns / change direction",
        "aliases": [
          "Turns",
          "Change direction",
          "Change of direction"
        ],
        "note": null,
        "levels": [
          "Turn/change beats defender, escapes pressure, or creates clear forward space. Possession kept.",
          "Turn/change keeps possession and avoids pressure but does not beat defender or improve attack.",
          "Turn/change is slow or poorly timed but he recovers possession.",
          "Turn/change loses ball, runs out, or turns directly into defender."
        ]
      },
      {
        "id": "monthly.technical.body-feints",
        "source": "monthly",
        "section": "Technical skills",
        "name": "Finter / body feints",
        "dashboardName": "Finter/body feints",
        "legacyId": "Technical skills · Finter / body feints",
        "aliases": [
          "Finter",
          "Body feints"
        ],
        "note": null,
        "levels": [
          "Feint makes defender move/react and he beats defender or creates space to pass/shoot.",
          "Feint keeps possession and creates small space, but no defender is fully beaten.",
          "Feint attempted, defender does not react, but he keeps/recover ball.",
          "Feint causes loss of ball, bad touch, fall, or missed chance to pass/shoot."
        ]
      },
      {
        "id": "monthly.technical.top-for-bund",
        "source": "monthly",
        "section": "Technical skills",
        "name": "Top før bund",
        "dashboardName": "Top før bund",
        "legacyId": "Technical skills · Top før bund",
        "aliases": [
          "Top-før-bund",
          "Top for bund"
        ],
        "note": null,
        "levels": [
          "Uses body first to block/steer opponent, then wins ball or forces turnover/out.",
          "Uses body first and stops/slows opponent, but does not win ball.",
          "Some body contact, but goes for foot/ball too early and opponent keeps ball.",
          "No body use; dives foot-first, gets beaten, fouls, or creates danger."
        ]
      }
    ]
  },
  {
    "section": "Boldholder",
    "skills": [
      {
        "id": "monthly.boldholder.technique",
        "source": "monthly",
        "section": "Boldholder",
        "name": "Technique",
        "dashboardName": "Technique (boldholder)",
        "legacyId": "Boldholder · Technique",
        "aliases": [],
        "note": null,
        "levels": [
          "Uses controlled touch/dribble/pass/shot and keeps possession while improving play.",
          "Uses controlled technique and keeps possession, but play is not improved.",
          "Technique is loose/heavy/awkward, but he recovers possession.",
          "Technical action loses possession, goes out, or gives opponent the ball."
        ]
      },
      {
        "id": "monthly.boldholder.decision-making",
        "source": "monthly",
        "section": "Boldholder",
        "name": "Decision-making",
        "dashboardName": "Decision-making (boldholder)",
        "legacyId": "Boldholder · Decision-making",
        "aliases": [
          "Decision making"
        ],
        "note": null,
        "levels": [
          "Chooses an action that succeeds and improves attack: pass, dribble, shoot, turn, or protect.",
          "Chooses an action that succeeds and keeps possession, but better forward option was available.",
          "Chooses late/risky action that creates pressure, but team keeps ball.",
          "Choice causes possession loss, missed clear chance, or immediate danger."
        ]
      },
      {
        "id": "monthly.boldholder.scanning",
        "source": "monthly",
        "section": "Boldholder",
        "name": "Scanning",
        "dashboardName": "Scanning (boldholder)",
        "legacyId": "Boldholder · Scanning",
        "aliases": [],
        "note": null,
        "levels": [
          "Looks before receiving/action and uses information to choose successful next action.",
          "Looks before receiving/action, but choice is safe or does not improve play.",
          "Looks too late/only after receiving, causing delay or pressure, but possession kept.",
          "Does not scan, misses obvious option/pressure, and loses ball or attack breaks down."
        ]
      },
      {
        "id": "monthly.boldholder.timing",
        "source": "monthly",
        "section": "Boldholder",
        "name": "Timing",
        "dashboardName": "Timing (boldholder)",
        "legacyId": "Boldholder · Timing",
        "aliases": [],
        "note": null,
        "levels": [
          "Action happens at correct moment: before tackle, when teammate is open, or when space appears.",
          "Action succeeds but is slightly early/late and does not improve play.",
          "Delayed/rushed action creates pressure, but possession kept.",
          "Timing causes turnover, missed pass/shot chance, or defender wins ball."
        ]
      },
      {
        "id": "monthly.boldholder.body-orientation",
        "source": "monthly",
        "section": "Boldholder",
        "name": "Positioning / body orientation",
        "dashboardName": "Positioning/body orientation (boldholder)",
        "legacyId": "Boldholder · Positioning / body orientation",
        "aliases": [
          "Positioning",
          "Body orientation"
        ],
        "note": null,
        "levels": [
          "Body/touch faces next action and allows forward play or pressure escape.",
          "Body/touch allows possession but limits forward options.",
          "Closed body/poor angle causes pressure, but he recovers.",
          "Poor body position leads directly to losing ball or failed action."
        ]
      },
      {
        "id": "monthly.boldholder.pressure-handling",
        "source": "monthly",
        "section": "Boldholder",
        "name": "Pressure handling",
        "dashboardName": "Pressure handling (boldholder)",
        "legacyId": "Boldholder · Pressure handling",
        "aliases": [],
        "note": null,
        "levels": [
          "Under pressure, keeps ball and escapes, passes, shields, or wins foul.",
          "Under pressure, keeps ball safely but does not progress.",
          "Pressure causes poor touch/choice, but he recovers or team keeps ball.",
          "Pressure causes possession loss or dangerous turnover."
        ]
      },
      {
        "id": "monthly.boldholder.disguise",
        "source": "monthly",
        "section": "Boldholder",
        "name": "Maskering / disguise",
        "dashboardName": "Maskering/disguise (boldholder)",
        "legacyId": "Boldholder · Maskering / disguise",
        "aliases": [
          "Maskering",
          "Disguise"
        ],
        "note": null,
        "levels": [
          "Disguise/fake moves defender and creates successful pass, dribble, shot, or space.",
          "Uses disguise and keeps possession, but defender is not moved or play not improved.",
          "Attempts disguise but timing/technique weak; no advantage, but possession kept.",
          "Disguise attempt causes loss of ball, bad pass, or missed clear option."
        ]
      }
    ]
  },
  {
    "section": "Medspiller",
    "skills": [
      {
        "id": "monthly.medspiller.support-position",
        "source": "monthly",
        "section": "Medspiller",
        "name": "Support position / Positionering",
        "dashboardName": "Support position (medspiller)",
        "legacyId": "Medspiller · Support position / Positionering",
        "aliases": [
          "Support position",
          "Positionering"
        ],
        "note": null,
        "levels": [
          "Gives ballholder a clear passing option and helps attack: open body, reachable angle, not hidden behind defender, space to receive.",
          "Is available as a safe option, but does not improve attack: too flat, too close, or only backward/sideways option.",
          "Tries to support but is partly covered, too close/far, or pass would put him under immediate pressure.",
          "Not available: hidden behind defender, standing still in blocked lane, or too far to receive."
        ]
      },
      {
        "id": "monthly.medspiller.scanning",
        "source": "monthly",
        "section": "Medspiller",
        "name": "Scanning",
        "dashboardName": "Scanning (medspiller)",
        "legacyId": "Medspiller · Scanning",
        "aliases": [],
        "note": null,
        "levels": [
          "Looks away from ball before/during movement and adjusts position based on teammate, defender, or space.",
          "Looks around but does not clearly change position or body shape.",
          "Only looks after ball is already coming, causing late reaction or pressure.",
          "Does not scan and is surprised by defender, space, or pass."
        ]
      },
      {
        "id": "monthly.medspiller.movement",
        "source": "monthly",
        "section": "Medspiller",
        "name": "Movement / Bevægelse",
        "dashboardName": "Movement (medspiller)",
        "legacyId": "Medspiller · Movement / Bevægelse",
        "aliases": [
          "Movement",
          "Bevægelse",
          "Bevaegelse"
        ],
        "note": null,
        "levels": [
          "Moves to create/use space: changes speed or direction and becomes free/reachable.",
          "Moves into support position but without speed/direction change, or only stays safe.",
          "Moves late or into crowded/blocked space, but still partly available.",
          "No useful movement: stands still, follows defender, or blocks teammate’s space."
        ]
      },
      {
        "id": "monthly.medspiller.timing",
        "source": "monthly",
        "section": "Medspiller",
        "name": "Timing",
        "dashboardName": "Timing (medspiller)",
        "legacyId": "Medspiller · Timing",
        "aliases": [],
        "note": null,
        "levels": [
          "Movement happens at the right moment so he is open when ballholder can pass.",
          "Movement is slightly early/late but still available.",
          "Movement is too early/late, making pass difficult or pressured.",
          "Timing removes option: arrives after chance is gone or runs offside/out of play."
        ]
      },
      {
        "id": "monthly.medspiller.body-position",
        "source": "monthly",
        "section": "Medspiller",
        "name": "Body position / Kropsposition",
        "dashboardName": "Body position (medspiller)",
        "legacyId": "Medspiller · Body position / Kropsposition",
        "aliases": [
          "Body position",
          "Kropsposition"
        ],
        "note": null,
        "levels": [
          "Body is open to see ball and next action; can receive forward/sideways with first touch.",
          "Body can receive safely but mostly backward/closed.",
          "Body shape makes first touch difficult or invites pressure.",
          "Body position prevents receiving or causes immediate loss/danger."
        ]
      },
      {
        "id": "monthly.medspiller.communication",
        "source": "monthly",
        "section": "Medspiller",
        "name": "Communication",
        "dashboardName": "Communication (Medspiller)",
        "legacyId": "Medspiller · Communication",
        "aliases": [],
        "note": null,
        "levels": [
          "Clear useful call/gesture improves ballholder decision: “turn,” “man on,” “time,” “pass,” or points to space.",
          "Communicates availability but without extra information, e.g. calls name or asks for ball.",
          "Communicates late, unclear, or when not actually available.",
          "No communication when needed, or misleading call causes pressure/loss."
        ]
      },
      {
        "id": "monthly.medspiller.forfinteloeb",
        "source": "monthly",
        "section": "Medspiller",
        "name": "Forfinteløb",
        "dashboardName": "Forfinteløb (medspiller)",
        "legacyId": "Medspiller · Forfinteløb",
        "aliases": [
          "Forfinteloeb",
          "Fake run"
        ],
        "note": null,
        "levels": [
          "Fake run moves defender or creates space, then he becomes available or opens space for teammate.",
          "Fake run changes defender’s attention/position, but benefit is small or not used.",
          "Attempts fake run, but defender does not react or run is mistimed.",
          "No fake run when useful, or run blocks teammate/space."
        ]
      }
    ]
  },
  {
    "section": "Presspiller",
    "skills": [
      {
        "id": "monthly.presspiller.press-timing",
        "source": "monthly",
        "section": "Presspiller",
        "name": "Press timing",
        "dashboardName": "Press timing (presspiller)",
        "legacyId": "Presspiller · Press timing",
        "aliases": [],
        "note": null,
        "levels": [
          "Starts press immediately after clear trigger and arrives before opponent can turn/pass forward.",
          "Starts press after trigger but arrives late; opponent must still play sideways/back.",
          "Starts press late; opponent can turn or pass forward, but pressure affects action.",
          "No press after trigger, or presses so late opponent has free action."
        ]
      },
      {
        "id": "monthly.presspiller.press-angle",
        "source": "monthly",
        "section": "Presspiller",
        "name": "Press angle",
        "dashboardName": "Press angle (presspiller)",
        "legacyId": "Presspiller · Press angle",
        "aliases": [],
        "note": null,
        "levels": [
          "Curved/angled run blocks one clear option while pressuring ball.",
          "Run pressures ball but only partly blocks pass/dribble lane.",
          "Straight run allows opponent easy exit, but still adds some pressure.",
          "Wrong angle opens dangerous forward pass/dribble."
        ]
      },
      {
        "id": "monthly.presspiller.speed-intensity",
        "source": "monthly",
        "section": "Presspiller",
        "name": "Speed intensity",
        "dashboardName": "Speed intensity (presspiller)",
        "legacyId": "Presspiller · Speed intensity",
        "aliases": [
          "Speed / intensity",
          "Speed and intensity"
        ],
        "note": null,
        "levels": [
          "Sprint to close space, then slows under control within tackling distance.",
          "Fast run closes space but lacks final control or is slightly slow.",
          "Jog/half-speed press; opponent has time but notices pressure.",
          "No intensity; opponent plays freely."
        ]
      },
      {
        "id": "monthly.presspiller.body-position",
        "source": "monthly",
        "section": "Presspiller",
        "name": "Body position",
        "dashboardName": "Body position (presspiller)",
        "legacyId": "Presspiller · Body position",
        "aliases": [],
        "note": null,
        "levels": [
          "Side-on stance, knees bent, balanced, forces opponent away from danger.",
          "Mostly balanced but stance/feet allow one possible escape.",
          "Square/flat stance; easily turned, but delays slightly.",
          "Off-balance or wrong side; beaten immediately."
        ]
      },
      {
        "id": "monthly.presspiller.top-for-bund",
        "source": "monthly",
        "section": "Presspiller",
        "name": "Top-før-bund",
        "dashboardName": "Top-før-bund (presspiller)",
        "legacyId": "Presspiller · Top-før-bund",
        "aliases": [
          "Top før bund",
          "Top for bund"
        ],
        "note": null,
        "levels": [
          "Uses upper body/shoulder legally to control space before tackling with feet.",
          "Uses body first but not strongly enough to stop turn/drive.",
          "Uses feet first but avoids foul and slows opponent.",
          "Dives with foot, fouls, or gets beaten cleanly."
        ]
      },
      {
        "id": "monthly.presspiller.reaction-after-trigger",
        "source": "monthly",
        "section": "Presspiller",
        "name": "Reaction after trigger",
        "dashboardName": "Reaction after trigger (presspiller)",
        "legacyId": "Presspiller · Reaction after trigger",
        "aliases": [],
        "note": null,
        "levels": [
          "Reacts within 1 second to trigger: bad touch, back pass, loose ball, receiver facing own goal.",
          "Reacts within 2 seconds and still affects opponent.",
          "Reacts late but joins pressure.",
          "Does not react."
        ]
      },
      {
        "id": "monthly.presspiller.discipline",
        "source": "monthly",
        "section": "Presspiller",
        "name": "Discipline",
        "dashboardName": "Discipline (presspiller)",
        "legacyId": "Presspiller · Discipline",
        "aliases": [],
        "note": null,
        "levels": [
          "Presses only when trigger is there and stops/holds shape if press is beaten.",
          "Usually presses correct moment, but once overcommits.",
          "Chases ball too often, leaving space, but recovers sometimes.",
          "Constant chasing or gives up after beaten."
        ]
      },
      {
        "id": "monthly.presspiller.scanning",
        "source": "monthly",
        "section": "Presspiller",
        "name": "Scanning",
        "dashboardName": "Scanning (presspiller)",
        "legacyId": "Presspiller · Scanning",
        "aliases": [],
        "note": null,
        "levels": [
          "Checks ball, opponent, nearby pass options before/during press and blocks most dangerous option.",
          "Checks ball and opponent but misses one nearby option.",
          "Mostly watches ball only, but still pressures.",
          "Ball-watches only and leaves obvious dangerous option open."
        ]
      }
    ]
  },
  {
    "section": "Støttespiller",
    "skills": [
      {
        "id": "monthly.stoettespiller.cover-position",
        "source": "monthly",
        "section": "Støttespiller",
        "name": "Cover position",
        "dashboardName": "Cover position (Støttespiller)",
        "legacyId": "Støttespiller · Cover position",
        "aliases": [],
        "note": null,
        "levels": [
          "Takes position behind/inside press player so if presser is beaten, he can challenge or delay within 2 seconds.",
          "Covers generally correct side, but angle means opponent still has one easy escape route.",
          "Is near the press but not behind/inside enough to stop next action.",
          "No cover; opponent can beat presser and attack freely."
        ]
      },
      {
        "id": "monthly.stoettespiller.tracking",
        "source": "monthly",
        "section": "Støttespiller",
        "name": "Tracking",
        "dashboardName": "Tracking (Støttespiller)",
        "legacyId": "Støttespiller · Tracking",
        "aliases": [],
        "note": null,
        "levels": [
          "Tracks nearest dangerous runner until threat ends or teammate takes over.",
          "Tracks runner but loses distance/side briefly without immediate danger.",
          "Starts tracking but stops before threat ends.",
          "Does not track runner, creating free opponent or clear danger."
        ]
      },
      {
        "id": "monthly.stoettespiller.distance",
        "source": "monthly",
        "section": "Støttespiller",
        "name": "Distance",
        "dashboardName": "Distance (Støttespiller)",
        "legacyId": "Støttespiller · Distance",
        "aliases": [],
        "note": null,
        "levels": [
          "Stays close enough to help if presser is beaten, but far enough not to be beaten by same touch/pass.",
          "Slightly too close or far, but can still delay next action.",
          "Too close/far; cannot affect next action quickly.",
          "Distance makes support useless."
        ]
      },
      {
        "id": "monthly.stoettespiller.scanning",
        "source": "monthly",
        "section": "Støttespiller",
        "name": "Scanning",
        "dashboardName": "Scanning (Støttespiller)",
        "legacyId": "Støttespiller · Scanning",
        "aliases": [],
        "note": null,
        "levels": [
          "Looks at ball and checks runner/space before or during press, then adjusts position.",
          "Scans once but does not fully adjust.",
          "Looks only at ball but reacts late to runner/space.",
          "No scan; loses runner or leaves dangerous space."
        ]
      },
      {
        "id": "monthly.stoettespiller.blocking-lanes",
        "source": "monthly",
        "section": "Støttespiller",
        "name": "Blocking lanes",
        "dashboardName": "Blocking lanes (Støttespiller)",
        "legacyId": "Støttespiller · Blocking lanes",
        "aliases": [],
        "note": null,
        "levels": [
          "Position blocks pass/dribble lane behind presser and forces opponent away from goal/danger.",
          "Blocks one lane but leaves another clear dangerous lane.",
          "Tries to block but angle does not affect opponent’s choice.",
          "Blocks no lane; opponent has easy forward pass/dribble."
        ]
      },
      {
        "id": "monthly.stoettespiller.recovery-movement",
        "source": "monthly",
        "section": "Støttespiller",
        "name": "Recovery movement",
        "dashboardName": "Recovery movement (Støttespiller)",
        "legacyId": "Støttespiller · Recovery movement",
        "aliases": [],
        "note": null,
        "levels": [
          "After ball/opponent moves, sprints back goal-side or inside and can affect next action.",
          "Recovers in correct direction but too slow to affect immediate action.",
          "Reacts late or jogs, only becomes useful after danger reduces.",
          "Does not recover, stays ahead/wrong side."
        ]
      },
      {
        "id": "monthly.stoettespiller.communication",
        "source": "monthly",
        "section": "Støttespiller",
        "name": "Communication",
        "dashboardName": "Communication (Støttespiller)",
        "legacyId": "Støttespiller · Communication",
        "aliases": [],
        "note": null,
        "levels": [
          "Gives clear useful call before/during action: “left,” “right,” “cover,” “runner,” “I’m here.”",
          "Communicates, but late or not specific.",
          "Talks, but message does not help the press/support.",
          "No communication when support information is needed."
        ]
      }
    ]
  },
  {
    "section": "Mentality",
    "skills": [
      {
        "id": "monthly.mentality.confidence",
        "source": "monthly",
        "section": "Mentality",
        "name": "Confidence / bravery",
        "dashboardName": "Confidence/bravery",
        "legacyId": "Mentality · Confidence / bravery",
        "aliases": [
          "Confidence",
          "Bravery"
        ],
        "note": null,
        "levels": [
          "Actively tries challenging actions: asks for ball, goes into 1v1, shoots/passes forward, presses opponent, or tries again after failure.",
          "Participates normally and does not avoid the ball, but mostly chooses safe actions.",
          "Sometimes avoids involvement: hides behind opponents, hesitates, or gives ball away quickly to avoid pressure.",
          "Repeatedly avoids the ball, duels, shots, or defending when clearly involved."
        ]
      },
      {
        "id": "monthly.mentality.handling-mistakes",
        "source": "monthly",
        "section": "Mentality",
        "name": "Handling mistakes",
        "dashboardName": "Handling mistakes",
        "legacyId": "Mentality · Handling mistakes",
        "aliases": [],
        "note": null,
        "levels": [
          "After mistake, immediately continues: presses, recovers position, asks for ball again, or tries same skill again.",
          "Shows short frustration but returns to play within 5 seconds.",
          "Stops, complains, walks, or loses focus for more than 5 seconds, but later rejoins.",
          "Mistake causes him to quit the action, blame others, refuse to continue, or disrupt play."
        ]
      },
      {
        "id": "monthly.mentality.work-rate",
        "source": "monthly",
        "section": "Mentality",
        "name": "Work rate",
        "dashboardName": "Work rate",
        "legacyId": "Mentality · Work rate",
        "aliases": [],
        "note": null,
        "levels": [
          "Runs both ways: attacks, defends, presses, recovers, and supports repeatedly without needing reminders.",
          "Works hard in some phases, but sometimes stops after passing, losing ball, or being beaten.",
          "Needs repeated reminders to run, press, recover, or support.",
          "Mostly walks/stands during active play or avoids effort when team needs him."
        ]
      },
      {
        "id": "monthly.mentality.concentration",
        "source": "monthly",
        "section": "Mentality",
        "name": "Concentration",
        "dashboardName": "Concentration",
        "legacyId": "Mentality · Concentration",
        "aliases": [],
        "note": null,
        "levels": [
          "Follows play continuously: watches ball/opponents, reacts quickly, and is ready before receiving or defending.",
          "Mostly focused, with 1–2 short lapses that do not clearly hurt play.",
          "Several lapses: distracted, talking, looking away, late reactions, or misses instructions.",
          "Frequently disconnected from play; distraction directly causes lost ball, missed defensive action, or confusion."
        ]
      },
      {
        "id": "monthly.mentality.coachability",
        "source": "monthly",
        "section": "Mentality",
        "name": "Coachability / listening",
        "dashboardName": "Coachability/listening",
        "legacyId": "Mentality · Coachability / listening",
        "aliases": [
          "Coachability",
          "Listening",
          "Coachability and listening"
        ],
        "note": null,
        "levels": [
          "Listens, shows he understood, and applies instruction in next relevant action.",
          "Listens and tries instruction, but applies it inconsistently.",
          "Needs instruction repeated or only follows after reminder.",
          "Ignores, talks over, argues, or does opposite of clear instruction."
        ]
      },
      {
        "id": "monthly.mentality.teamwork",
        "source": "monthly",
        "section": "Mentality",
        "name": "Teamwork / kindness",
        "dashboardName": "Teamwork/kindness",
        "legacyId": "Mentality · Teamwork / kindness",
        "aliases": [
          "Teamwork",
          "Kindness"
        ],
        "note": null,
        "levels": [
          "Helps teammates: passes when teammate has better option, encourages, shares turns, supports after mistakes.",
          "Plays fairly and cooperates, but little active encouragement/help.",
          "Sometimes selfish, negative, excludes others, or complains, but corrects when reminded.",
          "Blames, mocks, refuses to pass/share, or disrupts teammate participation."
        ]
      },
      {
        "id": "monthly.mentality.communication",
        "source": "monthly",
        "section": "Mentality",
        "name": "Communication",
        "dashboardName": "Communication",
        "legacyId": "Mentality · Communication",
        "aliases": [],
        "note": null,
        "levels": [
          "Uses clear useful communication: calls for ball, warns “man on,” gives support option, or organizes defending.",
          "Communicates sometimes, but mostly simple calls like name/ball.",
          "Rare communication or calls too late/unclear to help play.",
          "Silent when communication is needed, or communication distracts/confuses teammates."
        ]
      },
      {
        "id": "monthly.mentality.enjoyment",
        "source": "monthly",
        "section": "Mentality",
        "name": "Enjoyment / fun",
        "dashboardName": "Enjoyment/fun",
        "legacyId": "Mentality · Enjoyment / fun",
        "aliases": [
          "Enjoyment",
          "Fun"
        ],
        "note": null,
        "levels": [
          "Smiles/laughs, stays engaged, asks to continue, and fun does not reduce focus.",
          "Enjoys session and participates, but energy/fun drops during harder parts.",
          "Mixed mood: complains, bored, or distracted, but still participates.",
          "Does not want to play, refuses activities, or fun-seeking repeatedly stops the session/play."
        ]
      }
    ]
  }
]
);
