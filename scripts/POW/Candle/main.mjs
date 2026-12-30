import { ITEM_TYPE, MODULE_ID } from "../InitiatorItems/data.mjs";
import { ELEMENT_ENERGY } from "../Animus/main.mjs";
import { createPlacedBuff, placedBuffs } from "../PlacedBuffs/main.mjs";
import { encounterOf, illuminationPoints, registerIllumination, setIlluminationPoints } from "./illumination.mjs";
import { candleData, displace, nearestFree, pickPosition, sceneFeet, tokenDistance, tokenOf } from "./points.mjs";

const CANDLE_FLAG = "candle";
const EFFECTS_FLAG = "candleEffects";
const PROJECTED_FLAG = "projected";
const BONFIRE_FLAG = "bonfireSpent";
const FROM_CANDLE_FLAG = "fromCandle";
const SHARED_FLAG = "sharedManeuvers";
const CANDLE_QUERY = `${MODULE_ID}.candle`;
const AURA_FEET = 15;
const LIGHT_FEET = 5;
const CANDLE_IMAGE = "icons/sundries/lights/candle-lit-yellow.webp";
const syncs = new Map();

function candleFeature(actor) {
  return actor?.items.find((item) => item.type === "feat" && item.isActive && item.getFlag(MODULE_ID, CANDLE_FLAG)) ?? null;
}

function magicFeature(actor) {
  return actor?.items.find((item) => item.type === "feat" && item.isActive && item.getFlag(MODULE_ID, EFFECTS_FLAG)) ?? null;
}

function candlesOf(feature) {
  return game.scenes.contents.flatMap((scene) => scene.tokens.filter((token) => candleData(token)?.feature === feature.uuid));
}

function bonfireSpent(actor) {
  const combat = encounterOf(actor);
  return !!combat && magicFeature(actor)?.getFlag(MODULE_ID, BONFIRE_FLAG) === combat.id;
}

export function projectedEffects(actor) {
  const feature = magicFeature(actor);
  if (!feature) return [];
  const chosen = feature.getFlag(MODULE_ID, PROJECTED_FLAG) ?? {};
  const level = feature.$meta.class?.system.level ?? 0;
  return Object.entries(feature.getFlag(MODULE_ID, EFFECTS_FLAG))
    .filter(([kind, { level: needed }]) => needed <= level && (kind !== "bonfire" || !bonfireSpent(actor)))
    .map(([kind, { options }]) => options[chosen[kind]])
    .filter(Boolean);
}

function candleLight(actor) {
  const feet = LIGHT_FEET * illuminationPoints(actor);
  return { bright: sceneFeet(feet), dim: sceneFeet(2 * feet), color: "#ffd27a", alpha: 0.3, animation: { type: "torch", speed: 2, intensity: 2 } };
}

function radiated(feature) {
  const { actor } = feature;
  const initiator = feature.$meta.initiator;
  const points = illuminationPoints(actor);
  const level = feature.$meta.class?.system.level ?? 0;
  const modifier = Math.max(0, initiator?.system.settings.modifier.value ?? 0);
  const energy = ELEMENT_ENERGY[initiator?.system.maneuvers.activeElement] ?? "";
  const dictionary = {
    level: Math.min(points, level),
    modifier: Math.min(points, modifier),
    resistance: Math.min(points, level + modifier)
  };
  const effects = projectedEffects(actor).map(({ uuid, notSelf }) => ({ uuid, notSelf, energy, dictionary, level }));
  if (energy) effects.unshift({ uuid: feature.getFlag(MODULE_ID, CANDLE_FLAG).buff, energy, dictionary, level, system: { eres: [{ formula: "@dFlags.candleResistance.resistance", types: [energy] }] } });
  return effects;
}

function alliesAround(candle) {
  const distance = sceneFeet(AURA_FEET);
  const tokens = candle.parent.tokens.filter((token) => token.actor && token.disposition === candle.disposition && token.level === candle.level && tokenDistance(candle, token) <= distance);
  return new Set(tokens.map((token) => token.actor));
}

async function applyRadiance(feature) {
  if (!feature.actor?.items.has(feature.id)) return;
  const candles = candlesOf(feature);
  const light = candleLight(feature.actor);
  for (const candle of candles) {
    if (candle.light.bright !== light.bright || candle.light.dim !== light.dim) await candle.update({ light });
  }
  const effects = feature.isActive ? radiated(feature) : [];
  const allies = new Set(candles.flatMap((candle) => [...alliesAround(candle)]));
  const held = placedBuffs(feature).filter((buff) => buff.getFlag(MODULE_ID, FROM_CANDLE_FLAG));
  const wanted = [...allies].flatMap((ally) => effects.filter(({ notSelf }) => !notSelf || ally !== feature.actor).map((effect) => ({ ally, effect })));
  const matches = (buff, { ally, effect }) => buff.actor === ally && buff._stats.compendiumSource === effect.uuid && buff.getFlag(MODULE_ID, FROM_CANDLE_FLAG).energy === effect.energy;
  for (const buff of held) {
    const match = wanted.find((entry) => matches(buff, entry));
    if (!match) {
      await buff.delete();
      continue;
    }
    match.held = true;
    const changed = Object.entries(match.effect.dictionary).filter(([key, value]) => buff.system.flags?.dictionary?.[key] !== value);
    if (changed.length) await buff.update(Object.fromEntries(changed.map(([key, value]) => [`system.flags.dictionary.${key}`, value])));
  }
  for (const { ally, effect, held: present } of wanted) {
    if (present) continue;
    const { uuid, dictionary, level, system, energy } = effect;
    await createPlacedBuff({ source: feature, target: ally, buff: uuid, level, dictionary, system, flags: { [FROM_CANDLE_FLAG]: { energy } } });
  }
}

function syncCandle(feature) {
  if (!feature || !game.user.isActiveGM) return null;
  const waiting = syncs.get(feature.uuid);
  if (waiting?.queued) return waiting.run;
  const state = { queued: true };
  state.run = (waiting?.run ?? Promise.resolve()).then(() => {
    state.queued = false;
    return applyRadiance(feature);
  }).catch((error) => console.error(`${MODULE_ID} | The candle of "${feature.actor?.name}" could not be updated.`, error));
  syncs.set(feature.uuid, state);
  return state.run;
}

function syncScene(scene) {
  if (!game.user.isActiveGM) return;
  const features = new Set(scene.tokens.contents.map((token) => candleData(token)?.feature).filter(Boolean));
  for (const uuid of features) syncCandle(fromUuidSync(uuid));
}

async function placeCandle({ feature, scene, position, follows }) {
  const [candle, ...extra] = candlesOf(feature).sort((a, b) => Number(b.parent.id === scene.id) - Number(a.parent.id === scene.id));
  for (const token of candle && candle.parent.id !== scene.id ? [candle, ...extra] : extra) await token.delete();
  const flags = { [MODULE_ID]: { [CANDLE_FLAG]: { feature: feature.uuid, follows } } };
  if (candle?.parent.id === scene.id) {
    const { x, y, elevation, level } = position;
    await candle.move({ x, y, elevation, level }, { constrainOptions: { ignoreWalls: true, ignoreCost: true } });
    await candle.update({ flags });
  }
  else {
    const source = scene.tokens.find((token) => token.actor === feature.actor);
    await scene.createEmbeddedDocuments("Token", [{
      ...position,
      name: game.i18n.format("MERRITT_POW.Candle.Token", { name: feature.actor.name }),
      actorId: null,
      width: 1,
      height: 1,
      texture: { src: CANDLE_IMAGE, scaleX: 0.5, scaleY: 0.5 },
      disposition: source?.disposition ?? CONST.TOKEN_DISPOSITIONS.FRIENDLY,
      displayName: CONST.TOKEN_DISPLAY_MODES.HOVER,
      displayBars: CONST.TOKEN_DISPLAY_MODES.NONE,
      light: candleLight(feature.actor),
      sort: 100,
      flags
    }]);
  }
  await syncCandle(feature);
  return true;
}

async function exhaustBonfire({ buff }) {
  const feature = fromUuidSync(buff.getFlag(MODULE_ID, "placed")?.by ?? "");
  const actor = feature?.actor;
  const magic = magicFeature(actor);
  if (!magic || !projectedEffects(actor).some(({ uuid }) => uuid === buff._stats.compendiumSource)) return false;
  await magic.update({ [`flags.${MODULE_ID}.${PROJECTED_FLAG}.bonfire`]: "", [`flags.${MODULE_ID}.${BONFIRE_FLAG}`]: encounterOf(actor)?.id ?? "" });
  await setIlluminationPoints(actor, 1);
  return true;
}

function sharedInitiator(buff) {
  return fromUuidSync(buff.getFlag(MODULE_ID, "placed")?.by ?? "")?.$meta.initiator ?? null;
}

export function sharedManeuvers(buff) {
  const initiator = sharedInitiator(buff);
  if (!initiator) return [];
  const { readied } = initiator._source.system.maneuvers;
  const { expendedIds } = initiator.system;
  return (buff.getFlag(MODULE_ID, SHARED_FLAG) ?? []).filter((id) => readied.includes(id) && !expendedIds.includes(id)).map((id) => initiator.actor.items.get(id)).filter(Boolean);
}

async function expendShared({ buff, maneuver }) {
  const initiator = sharedInitiator(buff);
  if (!sharedManeuvers(buff).some(({ id }) => id === maneuver)) return false;
  const { expended, granted } = initiator._source.system.maneuvers;
  const update = { "system.maneuvers.expended": [...expended, maneuver] };
  if (initiator.system.usesGranted && initiator.system.inEncounter) update["system.maneuvers.granted.current"] = [...new Set([...granted.current, maneuver])];
  await initiator.update(update);
  return true;
}

const OPERATIONS = { place: placeCandle, exhaust: exhaustBonfire, expend: expendShared };

async function runOperation({ operation, feature, buff, scene, ...data }, user) {
  const subject = await fromUuid(feature ?? buff);
  if (!subject?.testUserPermission(user, "OWNER") || !Object.hasOwn(OPERATIONS, operation)) return false;
  return OPERATIONS[operation]({ ...data, ...(feature ? { feature: subject, scene: game.scenes.get(scene) } : { buff: subject }) });
}

function request(data) {
  if (game.user.isGM) return runOperation(data, game.user);
  const gm = game.users.activeGM;
  if (!gm) {
    ui.notifications.warn("MERRITT_POW.PlacedBuff.NoGM", { localize: true });
    return false;
  }
  return gm.query(CANDLE_QUERY, data);
}

function warn(key) {
  ui.notifications.warn(`MERRITT_POW.Candle.${key}`, { localize: true });
  return false;
}

export function summonCandle(feature) {
  const token = tokenOf(feature.actor);
  if (!token) return warn("NoToken");
  const { x, y, elevation, level } = token;
  return request({ operation: "place", feature: feature.uuid, scene: token.parent.id, position: { x, y, elevation, level }, follows: true });
}

export async function moveCandle(feature) {
  const candle = candlesOf(feature).find((token) => token.parent === canvas.scene);
  if (!candle) return warn("NoCandle");
  const feet = feature.actor.system.movement?.land?.total ?? 30;
  const position = await pickPosition({ token: candle, feet });
  if (!position) return false;
  const token = tokenOf(feature.actor);
  const follows = !!token && tokenDistance(token, candle, position) === 0;
  return request({ operation: "place", feature: feature.uuid, scene: candle.parent.id, position, follows });
}

export async function teleportToCandle(feature) {
  const token = tokenOf(feature.actor);
  const candle = candlesOf(feature).find((other) => other.parent === token?.parent);
  if (!token) return warn("NoToken");
  if (!candle) return warn("NoCandle");
  const spot = nearestFree(token, candle);
  if (!spot) return warn("Occupied");
  await displace(token, { ...spot, elevation: candle.elevation, level: candle.level });
  return true;
}

export async function teleportBeside(buff) {
  const keeper = tokenOf(fromUuidSync(buff.getFlag(MODULE_ID, "placed")?.by ?? "")?.actor);
  const token = tokenOf(buff.actor);
  if (!token || !keeper) return warn("NoToken");
  const position = await pickPosition({ token, from: keeper, feet: 5, mustBeFree: true });
  if (!position) return false;
  await displace(token, position);
  return true;
}

export function triggerBonfire(buff) {
  return request({ operation: "exhaust", buff: buff.uuid });
}

export function expendSharedManeuver(buff, maneuver) {
  return request({ operation: "expend", buff: buff.uuid, maneuver });
}

export function alliesWithin(actor, targets, feet) {
  const token = tokenOf(actor);
  if (!token) return [];
  const distance = sceneFeet(feet);
  return targets.filter((target) => target.document.disposition === token.disposition && target.actor && target.actor !== actor && tokenDistance(token, target.document) <= distance);
}

function onUpdateToken(token, changed) {
  if (!game.user.isActiveGM || !["x", "y", "elevation", "level", "width", "height", "disposition"].some((key) => key in changed)) return;
  const feature = candleFeature(token.actor);
  const candle = feature ? token.parent.tokens.find((other) => candleData(other)?.feature === feature.uuid) : null;
  if (candle && candleData(candle).follows && ["x", "y", "elevation", "level"].some((key) => candle[key] !== token[key])) {
    const { x, y, elevation, level } = token;
    candle.move({ x, y, elevation, level }, { constrainOptions: { ignoreWalls: true, ignoreCost: true } });
  }
  syncScene(token.parent);
}

function onDeleteToken(token) {
  if (!game.user.isActiveGM) return;
  const placed = candleData(token);
  if (placed) syncCandle(fromUuidSync(placed.feature));
  syncScene(token.parent);
}

function onUpdateActor(actor, changed) {
  if (changed.flags?.[MODULE_ID] || changed.system?.abilities) syncCandle(candleFeature(actor));
}

function onUpdateItem(item) {
  if (item.actor && (item.type === ITEM_TYPE || item.type === "class" || item.getFlag(MODULE_ID, EFFECTS_FLAG) || item.getFlag(MODULE_ID, CANDLE_FLAG))) syncCandle(candleFeature(item.actor));
}

async function onDeleteItem(item) {
  if (!game.user.isActiveGM || !item.actor) return;
  if (!item.getFlag(MODULE_ID, CANDLE_FLAG)) return onUpdateItem(item);
  for (const candle of candlesOf(item)) await candle.delete();
  for (const buff of placedBuffs(item)) await buff.delete();
}

export function registerCandle() {
  registerIllumination();
  const module = game.modules.get(MODULE_ID);
  module.api = { ...module.api, summonCandle, moveCandle, teleportToCandle, teleportBeside, triggerBonfire, bonfireSpent, sharedManeuvers, expendSharedManeuver, alliesWithin };
  CONFIG.queries[CANDLE_QUERY] = (data, { user }) => runOperation(data, user);
  Hooks.on("updateToken", onUpdateToken);
  Hooks.on("createToken", (token) => syncScene(token.parent));
  Hooks.on("deleteToken", onDeleteToken);
  Hooks.on("updateActor", onUpdateActor);
  Hooks.on("updateItem", onUpdateItem);
  Hooks.on("deleteItem", onDeleteItem);
  Hooks.on("deleteCombat", (combat) => new Set(combat.combatants.map(({ actor }) => actor)).forEach((actor) => syncCandle(candleFeature(actor))));
  Hooks.once("ready", () => game.scenes.forEach(syncScene));
}
