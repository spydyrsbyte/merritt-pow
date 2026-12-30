import { ITEM_TYPE, InitiatorData, MANEUVER_PATHS, MODULE_ID, isOwningPath, relistManeuver, stripManeuver } from "./data.mjs";
import { InitiatorSheet } from "./sheet.mjs";
import { MANEUVER_TYPE } from "../ManeuverItems/data.mjs";

export function registerInitiatorItemType() {
  CONFIG.Item.dataModels[ITEM_TYPE] = InitiatorData;
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Item, MODULE_ID, InitiatorSheet, {
    types: [ITEM_TYPE],
    makeDefault: true
  });
  Hooks.on("deleteItem", onDeleteManeuver);
  Hooks.on("deleteItem", onDeleteInitiator);
  Hooks.on("deleteItem", onDeleteFeature);
  Hooks.on("updateItem", onUpdateManeuver);
}

function onDeleteManeuver(item, options, userId) {
  if (userId !== game.user.id || item.type !== MANEUVER_TYPE || !item.actor) return;
  for (const initiator of item.actor.items) {
    if (initiator.type === ITEM_TYPE) stripManeuver(initiator, item.id);
  }
}

function onDeleteFeature(item, options, userId) {
  const actor = item.actor;
  if (userId !== game.user.id || item.type !== "feat" || !actor) return;
  for (const initiator of actor.items) {
    if (initiator.type !== ITEM_TYPE) continue;
    const { features } = initiator._source.system.settings;
    if (features.includes(item.id)) initiator.update({ "system.settings.features": features.filter((id) => actor.items.has(id)) });
  }
}

function ownedIds(initiator) {
  return MANEUVER_PATHS.filter(isOwningPath).flatMap((path) => foundry.utils.getProperty(initiator._source.system, path) ?? []);
}

function onDeleteInitiator(item, options, userId) {
  const actor = item.actor;
  if (userId !== game.user.id || item.type !== ITEM_TYPE || !actor) return;
  const kept = new Set(actor.items.filter((other) => other.type === ITEM_TYPE && other.id !== item.id).flatMap(ownedIds));
  const ids = [...new Set(ownedIds(item))].filter((id) => !kept.has(id) && actor.items.has(id));
  if (ids.length) return actor.deleteEmbeddedDocuments("Item", ids);
}

function onUpdateManeuver(item, changed, options, userId) {
  if (userId !== game.user.id || item.type !== MANEUVER_TYPE || !item.actor) return;
  const system = changed.system ?? {};
  if (!("level" in system) && !("subType" in system)) return;
  for (const initiator of item.actor.items) {
    if (initiator.type === ITEM_TYPE) relistManeuver(initiator, item);
  }
}
