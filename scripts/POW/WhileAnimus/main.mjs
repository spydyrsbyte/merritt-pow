import { MODULE_ID } from "../settings.mjs";
import { animusPoints, hasAnimus } from "../Animus/main.mjs";
import { applyAid } from "../Aid/main.mjs";
import { placedBuffs } from "../PlacedBuffs/main.mjs";

const NEEDED_FLAG = "whileAnimus";
const pending = new Map();

function neededBy(item) {
  return item.type === "feat" ? Number(item.getFlag(MODULE_ID, NEEDED_FLAG)) || 0 : 0;
}

function stateUpdate(item, disabled) {
  const { per, max } = item.system.uses ?? {};
  return { _id: item.id, "system.disabled": disabled, ...(!disabled && per === "combat" && { "system.uses.value": max }) };
}

async function applyState(actor) {
  const points = hasAnimus(actor) ? animusPoints(actor) : 0;
  const changed = actor.items.filter((item) => neededBy(item) && !!item.system.disabled !== points < neededBy(item));
  if (!changed.length) return;
  const ended = changed.filter((item) => points < neededBy(item));
  await actor.updateEmbeddedDocuments("Item", changed.map((item) => stateUpdate(item, ended.includes(item))));
  for (const source of ended) {
    for (const buff of placedBuffs(source)) await applyAid({ source, target: buff.actor, aid: { replaces: [buff._stats.compendiumSource] } });
  }
}

function syncState(actor) {
  const run = (pending.get(actor.uuid) ?? Promise.resolve()).then(() => applyState(actor)).catch((error) => console.error(`${MODULE_ID} | The animus features of "${actor.name}" could not be updated.`, error));
  pending.set(actor.uuid, run);
  return run;
}

function onUpdateActor(actor, changed, options, userId) {
  if (userId === game.user.id && changed.flags?.[MODULE_ID]) syncState(actor);
}

function onCreateItem(item, options, userId) {
  if (userId === game.user.id && item.actor && neededBy(item)) syncState(item.actor);
}

function addRollData(document, rollData) {
  if (document instanceof Actor) rollData.animusPoints = animusPoints(document);
}

export function registerWhileAnimus() {
  Hooks.on("pf1.rollData", addRollData);
  Hooks.on("updateActor", onUpdateActor);
  Hooks.on("createItem", onCreateItem);
}
