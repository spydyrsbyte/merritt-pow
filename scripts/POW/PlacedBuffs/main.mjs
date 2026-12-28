import { MODULE_ID } from "../settings.mjs";

const PLACED_FLAG = "placed";
const EFFECT_FLAG = "maneuverEffect";
const LEVEL_NEEDED_FLAG = "levelNeeded";
const PLACE_QUERY = `${MODULE_ID}.placeBuff`;
const DROPPED_HOOK = `${MODULE_ID}.placedBuffDropped`;
const attackers = new Map();

function placement(item) {
  return item.type === "buff" ? item.getFlag(MODULE_ID, PLACED_FLAG) : undefined;
}

function buffsOn(actor) {
  return actor.itemTypes.buff.filter((buff) => buff.isActive && placement(buff));
}

export function placedBuffs(source) {
  const actors = new Set([
    ...game.actors,
    ...(canvas.scene?.tokens.map((token) => token.actor) ?? []),
    ...(game.combat?.combatants.map((combatant) => combatant.actor) ?? [])
  ]);
  return [...actors].filter(Boolean).flatMap(buffsOn).filter((buff) => placement(buff).by === source.uuid);
}

export function distanceBetween(first, second) {
  const cells = second.getOccupiedCells();
  return Math.min(...first.getOccupiedCells().flatMap((from) => cells.map((to) => canvas.grid.measurePath([from, to]).distance)));
}

function dropAboveLevel(data, level) {
  for (const [key, needed] of Object.entries(data.flags?.[MODULE_ID]?.[LEVEL_NEEDED_FLAG] ?? {})) {
    if (needed <= level) continue;
    if (key === "dr" || key === "eres") delete data.system[key];
    else for (const list of ["changes", "contextNotes", "scriptCalls"]) delete data.system[list]?.[key];
  }
}

export async function removePlacedBuffs({ source, target, buffs }) {
  const placed = target.itemTypes.buff.filter((item) => placement(item)?.by === source.uuid && buffs.includes(item._stats.compendiumSource));
  if (placed.length) await target.deleteEmbeddedDocuments("Item", placed.map((item) => item.id));
}

export function isSameBuff(item, { buff, data }) {
  if (data) return item.getFlag(MODULE_ID, EFFECT_FLAG) === data.flags?.[MODULE_ID]?.[EFFECT_FLAG];
  return item._stats.compendiumSource === buff;
}

async function buffSource({ buff, data }) {
  if (data) return foundry.utils.deepClone(data);
  const document = await fromUuid(buff);
  if (document?.type !== "buff") throw new Error(`${MODULE_ID} | "${buff}" is not a buff.`);
  return game.items.fromCompendium(document, { clearFolder: true });
}

export async function createPlacedBuff({ source, target, buff, data: own, duration, conditions, level, unique, flags, dictionary, system }) {
  const data = await buffSource({ buff, data: own });
  data.system.active = true;
  if (duration) foundry.utils.setProperty(data, "system.duration.value", String(duration));
  if (level !== undefined) {
    data.system.level = level;
    dropAboveLevel(data, level);
  }
  for (const [key, value] of Object.entries(dictionary ?? {})) foundry.utils.setProperty(data, `system.flags.dictionary.${key}`, Number(value) || 0);
  if (system) foundry.utils.mergeObject(data.system, system);
  if (conditions?.length) data.system.conditions = [...conditions];
  if (flags) foundry.utils.mergeObject(data, { flags: { [MODULE_ID]: flags } });
  foundry.utils.setProperty(data, `flags.${MODULE_ID}.${PLACED_FLAG}`, { by: source.uuid, dropped: target.system.attributes.hp.value <= 0, attacker: "" });
  const replaced = target.itemTypes.buff.filter((item) => placement(item) && (unique || placement(item).by === source.uuid) && isSameBuff(item, { buff, data: own }));
  if (replaced.length) await target.deleteEmbeddedDocuments("Item", replaced.map((item) => item.id));
  const [created] = await target.createEmbeddedDocuments("Item", [data]);
  return !!created;
}

async function onPlaceQuery({ source, target, ...data }, { user }) {
  const [sourceItem, targetActor] = await Promise.all([fromUuid(source), fromUuid(target)]);
  if (!sourceItem?.testUserPermission(user, "OWNER") || !(targetActor instanceof Actor)) return false;
  return createPlacedBuff({ ...data, source: sourceItem, target: targetActor });
}

export async function placeBuff({ source, target, ...options }) {
  if (target.isOwner) return createPlacedBuff({ ...options, source, target });
  const gm = game.users.activeGM;
  if (!gm) {
    ui.notifications.warn("MERRITT_POW.PlacedBuff.NoGM", { localize: true });
    return false;
  }
  return gm.query(PLACE_QUERY, { source: source.uuid, target: target.uuid, ...options });
}

function onConfigureDamage(actor, options) {
  if (!(options.value > 0)) return;
  const attacker = options.message ? options.message.itemSource?.actor ?? ChatMessage.getSpeakerActor(options.message.speaker) : null;
  if (attacker) attackers.set(actor.uuid, attacker.uuid);
  else attackers.delete(actor.uuid);
}

async function onUpdateActor(actor, changed, options, userId) {
  if (userId !== game.user.id) return;
  const value = foundry.utils.getProperty(changed, "system.attributes.hp.value");
  if (value === undefined) return;
  const attacker = attackers.get(actor.uuid) ?? "";
  attackers.delete(actor.uuid);
  const dropped = value <= 0;
  const updates = buffsOn(actor).filter((buff) => placement(buff).dropped !== dropped)
    .map((buff) => ({ _id: buff.id, [`flags.${MODULE_ID}.${PLACED_FLAG}`]: { ...placement(buff), dropped, attacker } }));
  if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);
}

function answersFor(actor) {
  const player = game.users.getDesignatedUser((user) => user.active && !user.isGM && actor.testUserPermission(user, "OWNER"));
  return player ?? game.users.activeGM;
}

function onUpdateItem(item, changed) {
  if (foundry.utils.getProperty(changed, `flags.${MODULE_ID}.${PLACED_FLAG}.dropped`) !== true) return;
  const placed = placement(item);
  const source = placed ? fromUuidSync(placed.by) : null;
  if (!source?.actor || !answersFor(source.actor)?.isSelf) return;
  Hooks.callAll(DROPPED_HOOK, source.actor, { source, target: item.actor, attacker: placed.attacker });
}

function onToggleItem(item, active) {
  if (active || !placement(item) || !game.user.isActiveGM || !item.actor?.items.has(item.id)) return;
  item.delete();
}

export function registerPlacedBuffs() {
  const module = game.modules.get(MODULE_ID);
  module.api = { ...module.api, placeBuff, placedBuffs, distanceBetween };
  CONFIG.queries[PLACE_QUERY] = onPlaceQuery;
  Hooks.on("pf1.damage.configure", onConfigureDamage);
  Hooks.on("updateActor", onUpdateActor);
  Hooks.on("updateItem", onUpdateItem);
  Hooks.on("pf1.item.toggle", onToggleItem);
}
