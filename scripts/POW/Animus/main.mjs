import { ITEM_TYPE, MANEUVER_LEVELS, MODULE_ID } from "../InitiatorItems/data.mjs";

export const ELEMENT_ENERGY = { air: "electric", earth: "acid", fire: "fire", water: "cold" };
export const ACTIVE_ELEMENT_TYPE = "activeElement";
export const ELEMENTAL_FLUX = "elemental-flux";
const EXTRA_POINTS_PREFIX = "merrittPowExtraAnimus.";
const POINTS_FLAG = "animusPoints";
const FEAT_SOURCE_FLAG = "animusSource";
const FEAT_START_FLAG = "animusStart";
const INITIATED_HOOK = `${MODULE_ID}.maneuverInitiated`;
const INITIATED_FLAG = "initiatedRound";
const ACTIVE_ELEMENT_CLASS = "merritt-pow-active-element";

function initiatorsOf(actor) {
  return actor?.items.filter((item) => item.type === ITEM_TYPE) ?? [];
}

function featStart(actor) {
  const formulas = (actor?.items ?? []).filter((item) => item.type === "feat" && item.isActive && item.getFlag(MODULE_ID, FEAT_START_FLAG));
  if (!formulas.length) return null;
  const totals = formulas.map((item) => Number(Roll.defaultImplementation.safeRollSync(item.getFlag(MODULE_ID, FEAT_START_FLAG), item.getRollData())?.total) || 0);
  return Math.max(1, ...totals.map(Math.floor));
}

export function animusStart(actor) {
  const replaced = featStart(actor);
  if (replaced !== null) return replaced;
  let start = actor?.items.some((item) => item.type === "feat" && item.isActive && item.getFlag(MODULE_ID, FEAT_SOURCE_FLAG) === "tap") ? 1 : null;
  for (const initiator of initiatorsOf(actor)) {
    const source = initiator.system.animusSource;
    if (source === "mystic") start = Math.max(start ?? 0, Math.max(1, 1 + initiator.system.settings.modifier.value));
    else if (source === "tap") start = Math.max(start ?? 0, 1);
  }
  return start;
}

export function hasAnimus(actor) {
  return animusStart(actor) !== null;
}

export function animusPoints(actor) {
  return Math.max(0, Number(actor?.getFlag(MODULE_ID, POINTS_FLAG)) || 0);
}

export function setAnimusPoints(actor, points) {
  return actor.setFlag(MODULE_ID, POINTS_FLAG, Math.max(0, Math.floor(points) || 0));
}

export function extraAnimus(config) {
  return Object.entries(config ?? {}).filter(([key]) => key.startsWith(EXTRA_POINTS_PREFIX)).reduce((sum, [, points]) => sum + (Number(points) || 0), 0);
}

export function clearAnimus(actor) {
  return actor.getFlag(MODULE_ID, POINTS_FLAG) === undefined ? null : actor.unsetFlag(MODULE_ID, POINTS_FLAG);
}

export function gainTurnAnimus(actor, first) {
  const start = animusStart(actor);
  if (start === null) return null;
  return setAnimusPoints(actor, first ? start : animusPoints(actor) + 1);
}

export function animusCap(initiator) {
  return 1 + Math.floor((Number(initiator?.system.settings.level) || 0) / 7);
}

function combatOf(actor) {
  return game.combats.find((combat) => combat.started && combat.combatants.some((combatant) => combatant.actor === actor)) ?? null;
}

export function recordInitiation(maneuver) {
  const { actor } = maneuver;
  Hooks.callAll(INITIATED_HOOK, maneuver);
  const combat = combatOf(actor);
  if (!combat || !hasAnimus(actor)) return null;
  return actor.setFlag(MODULE_ID, INITIATED_FLAG, { combat: combat.id, round: combat.round });
}

export function initiatedIn(actor, combat, round) {
  const initiated = actor?.getFlag(MODULE_ID, INITIATED_FLAG);
  return initiated?.combat === combat.id && initiated.round === round;
}

export function augmentLimits(item) {
  const { minPoints, maxPoints } = item.system.animus ?? {};
  if (!maxPoints || !hasAnimus(item.actor)) return null;
  const pool = animusPoints(item.actor);
  const rollData = { ...item.getRollData(), animusCap: animusCap(item.$meta?.initiator), animusPool: pool };
  const allowed = Roll.defaultImplementation.safeRollSync(maxPoints, rollData)?.total;
  const min = Math.max(1, Number(minPoints) || 1);
  return { min, max: Math.min(pool, Math.max(0, Math.floor(Number(allowed) || 0))), pool };
}

export function augmentFormula(formula, points, item) {
  if (!formula || !points) return 0;
  return Roll.defaultImplementation.safeRollSync(formula, { ...item.getRollData(), animus: points })?.total ?? 0;
}

export function activeElement(item) {
  const initiator = item?.type === ITEM_TYPE ? item : item?.$meta?.initiator;
  return initiator?.system.maneuvers.activeElement ?? "";
}

export function usesElements(initiator, maneuverType) {
  const known = initiator.system.maneuvers;
  const ids = MANEUVER_LEVELS.flatMap((level) => [...(known.known[level] ?? []), ...(known.stances[level] ?? [])]);
  return ids.some((id) => {
    const item = initiator.actor?.items.get(id);
    return item?.type === maneuverType && item.system.discipline === ELEMENTAL_FLUX;
  });
}

export function resolveDamageTypes(types, item) {
  const element = activeElement(item);
  const resolved = [...(types ?? [])].flatMap((type) => {
    if (type !== ACTIVE_ELEMENT_TYPE) return [type];
    return element ? [ELEMENT_ENERGY[element]] : [];
  });
  return resolved.length ? [...new Set(resolved)] : ["untyped"];
}

export function markElementLines(container, element) {
  if (!element) return;
  for (const label of container.querySelectorAll("li > strong:first-child, p > strong:first-child")) {
    const name = label.textContent.trim().replace(/:$/, "").toLowerCase();
    if (name === element) label.parentElement.classList.add(ACTIVE_ELEMENT_CLASS);
  }
}
