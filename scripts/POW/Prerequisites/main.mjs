import { DISCIPLINES, MODULE_ID, setting } from "../settings.mjs";
import { ITEM_TYPE, MANEUVER_LEVELS, unreadyUpdate } from "../InitiatorItems/data.mjs";
import { MANEUVER_TYPE } from "../ManeuverItems/data.mjs";
import { DISCIPLINES_FLAG, hasChoices } from "../Choices/data.mjs";

function knownIds(initiator) {
  const known = initiator._source.system.maneuvers.known;
  return MANEUVER_LEVELS.flatMap((level) => known[level] ?? []);
}

function countsTowards(item) {
  return item?.type === MANEUVER_TYPE;
}

export function knownCounts(actor) {
  const counts = new Map();
  const known = new Set();
  const linked = new Map();
  for (const initiator of actor?.items ?? []) {
    if (initiator.type !== ITEM_TYPE) continue;
    for (const group of initiator.system.linkedDisciplines) {
      for (const discipline of group) linked.set(discipline, new Set([...(linked.get(discipline) ?? []), ...group]));
    }
    for (const id of knownIds(initiator)) {
      const item = actor.items.get(id);
      if (known.has(id) || !countsTowards(item)) continue;
      known.add(id);
      counts.set(item.system.discipline, (counts.get(item.system.discipline) ?? 0) + 1);
    }
  }
  return { counts, known, linked };
}

export function prerequisiteStatus(item, tally = knownCounts(item.actor)) {
  const required = item.system.prerequisite ?? 0;
  const disciplines = [...(tally.linked.get(item.system.discipline) ?? [item.system.discipline])];
  const have = disciplines.reduce((sum, discipline) => sum + (tally.counts.get(discipline) ?? 0), 0);
  return { required, have, met: have >= required };
}

export function prerequisiteMessage(item, status) {
  const discipline = (setting(DISCIPLINES) ?? []).find((entry) => entry.id === item.system.discipline)?.name ?? item.system.discipline;
  return game.i18n.format("MERRITT_POW.ActorTab.PrerequisiteNotMet", { name: item.name, required: status.required, discipline, have: status.have });
}

export async function validateReadied(actor) {
  const tally = knownCounts(actor);
  const names = [];
  for (const initiator of actor.items) {
    if (initiator.type !== ITEM_TYPE) continue;
    const lists = initiator._source.system.maneuvers;
    const invalid = lists.readied.filter((id) => {
      const item = actor.items.get(id);
      return item?.type === MANEUVER_TYPE && !prerequisiteStatus(item, tally).met;
    });
    if (!invalid.length) continue;
    names.push(...invalid.map((id) => actor.items.get(id).name));
    await initiator.update(unreadyUpdate(lists, invalid));
  }
  if (names.length) ui.notifications.info(game.i18n.format("MERRITT_POW.ActorTab.UnreadiedInvalid", { names: names.join(", ") }));
}

function onItemChange(item, ...args) {
  const userId = args.at(-1);
  if (userId !== game.user.id || !item.actor) return;
  if (item.type !== MANEUVER_TYPE && item.type !== ITEM_TYPE && !hasChoices(item) && !item.getFlag(MODULE_ID, DISCIPLINES_FLAG)) return;
  validateReadied(item.actor);
}

export function registerPrerequisiteHooks() {
  Hooks.on("updateItem", onItemChange);
  Hooks.on("deleteItem", onItemChange);
}
