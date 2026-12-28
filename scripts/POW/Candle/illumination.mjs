import { MODULE_ID } from "../settings.mjs";

const POINTS_FLAG = "illuminationPoints";
const POOL_FLAG = "illumination";
const MINIMUM_FLAG = "illuminationMinimum";
const INITIATED_HOOK = `${MODULE_ID}.maneuverInitiated`;

function featureWith(actor, flag) {
  return actor?.items.find((item) => item.type === "feat" && item.isActive && item.getFlag(MODULE_ID, flag)) ?? null;
}

export function hasIllumination(actor) {
  return !!featureWith(actor, POOL_FLAG);
}

function illuminationMinimum(actor) {
  const raised = featureWith(actor, MINIMUM_FLAG);
  return raised ? Math.max(1, raised.$meta.initiator?.system.settings.modifier.value ?? 1) : 1;
}

export function illuminationPoints(actor) {
  return Math.max(0, Number(actor?.getFlag(MODULE_ID, POINTS_FLAG) ?? illuminationMinimum(actor)) || 0);
}

export function setIlluminationPoints(actor, points) {
  return actor.setFlag(MODULE_ID, POINTS_FLAG, Math.max(1, Math.floor(points) || 0));
}

export function clearIllumination(actor) {
  return actor.getFlag(MODULE_ID, POINTS_FLAG) === undefined ? null : actor.unsetFlag(MODULE_ID, POINTS_FLAG);
}

export function encounterOf(actor) {
  return game.combats.find((combat) => combat.started && combat.combatants.some((combatant) => combatant.actor === actor)) ?? null;
}

export function gainIllumination(actor, points) {
  if (!hasIllumination(actor) || !encounterOf(actor)) return null;
  return setIlluminationPoints(actor, illuminationPoints(actor) + points);
}

function onInitiated(maneuver) {
  if (maneuver.system.subType === "boost") gainIllumination(maneuver.actor, 1);
}

export function registerIllumination() {
  const module = game.modules.get(MODULE_ID);
  module.api = { ...module.api, illuminationPoints, setIlluminationPoints, gainIllumination, encounterOf };
  Hooks.on(INITIATED_HOOK, onInitiated);
}
