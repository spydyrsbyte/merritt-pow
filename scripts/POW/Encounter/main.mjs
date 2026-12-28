import { ITEM_TYPE, MODULE_ID } from "../InitiatorItems/data.mjs";
import { clearAnimus, gainTurnAnimus, hasAnimus, initiatedIn, animusPoints, setAnimusPoints } from "../Animus/main.mjs";
import { clearIllumination, gainIllumination, hasIllumination } from "../Candle/illumination.mjs";

const BEGUN_FLAG = "encounterBegun";
const GRANTED_ROUNDS_FLAG = "grantedRounds";
const ANIMUS_ROUNDS_FLAG = "animusRounds";
const ROUNDS_ENDED_FLAG = "roundsEnded";

export function registerEncounterHooks() {
  Hooks.on("combatTurnChange", onTurnChange);
  Hooks.on("deleteCombat", onDeleteCombat);
}

function initiatorsOf(actor) {
  return actor?.items.filter((item) => item.type === ITEM_TYPE) ?? [];
}

async function forEachInitiator(combatants, run) {
  const actors = new Set(Array.from(combatants, (combatant) => combatant?.actor).filter(Boolean));
  for (const actor of actors) {
    for (const initiator of initiatorsOf(actor)) await run(initiator);
  }
}

function advanced(previous, current) {
  return current.round > previous.round || (current.round === previous.round && current.turn > previous.turn);
}

async function beginEncounter(combat) {
  if (combat.getFlag(MODULE_ID, BEGUN_FLAG)) return;
  await combat.setFlag(MODULE_ID, BEGUN_FLAG, true);
  await forEachInitiator(combat.combatants, (initiator) => initiator.system.beginEncounter());
}

async function endTurn(combatant, round) {
  const rounds = combatant.getFlag(MODULE_ID, GRANTED_ROUNDS_FLAG) ?? [];
  if (rounds.includes(round)) return;
  await combatant.setFlag(MODULE_ID, GRANTED_ROUNDS_FLAG, [...rounds, round]);
  await forEachInitiator([combatant], (initiator) => initiator.system.endTurn());
}

async function startTurn(combat, current) {
  const combatant = combat.combatants.get(current.combatantId);
  const actor = combatant?.actor;
  if (!actor || (!hasAnimus(actor) && !hasIllumination(actor))) return;
  const rounds = combatant.getFlag(MODULE_ID, ANIMUS_ROUNDS_FLAG) ?? [];
  if (rounds.includes(current.round)) return;
  await combatant.setFlag(MODULE_ID, ANIMUS_ROUNDS_FLAG, [...rounds, current.round]);
  await gainTurnAnimus(actor, !rounds.length);
  await gainIllumination(actor, 1);
}

async function endRound(combat, round) {
  const ended = combat.getFlag(MODULE_ID, ROUNDS_ENDED_FLAG) ?? [];
  if (ended.includes(round)) return;
  await combat.setFlag(MODULE_ID, ROUNDS_ENDED_FLAG, [...ended, round]);
  const actors = new Set(combat.combatants.map((combatant) => combatant.actor).filter(Boolean));
  for (const actor of actors) {
    if (hasAnimus(actor) && initiatedIn(actor, combat, round)) await setAnimusPoints(actor, animusPoints(actor) + 1);
  }
}

async function onTurnChange(combat, previous, current) {
  if (!game.user.isActiveGM) return;
  if (!previous.round && current.round > 0) {
    await beginEncounter(combat);
    return startTurn(combat, current);
  }
  if (!advanced(previous, current)) return;
  const ended = combat.combatants.get(previous.combatantId);
  if (ended) await endTurn(ended, previous.round);
  if (current.round > previous.round) await endRound(combat, previous.round);
  return startTurn(combat, current);
}

async function onDeleteCombat(combat) {
  if (!game.user.isActiveGM) return;
  const actors = new Set(combat.combatants.map((combatant) => combatant.actor).filter(Boolean));
  for (const actor of actors) {
    await clearAnimus(actor);
    await clearIllumination(actor);
  }
  if (!combat.getFlag(MODULE_ID, BEGUN_FLAG)) return;
  return forEachInitiator(combat.combatants, (initiator) => initiator.system.endEncounter());
}
