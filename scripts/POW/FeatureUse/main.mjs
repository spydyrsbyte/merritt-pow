import { MODULE_ID } from "../settings.mjs";
import { applyAid, alliesNear } from "../Aid/main.mjs";
import { activeElement, animusPoints, setAnimusPoints } from "../Animus/main.mjs";
import { distanceBetween, placedBuffs } from "../PlacedBuffs/main.mjs";
import { bearersOf, buffRequest, canSpend, choose, evaluate, featureData, featureLevel, hasTaggedBuff, refillPool, spendPool, warnFeature } from "../Features/main.mjs";
import { leaveStances, registerSignatureStances } from "./stances.mjs";
import { pickSlot } from "../SpellSlots/main.mjs";
import { drawManeuvers, expendHeld, expendManeuvers, expendWithheld, initiateManeuvers, swapReadied } from "./maneuvers.mjs";

const USE_FLAG = "use";

function sceneDistance(feet) {
  return pf1.utils.convertDistance(feet)[0];
}

function tokenOf(actor, token) {
  return token?.object ?? token ?? actor.getActiveTokens()[0] ?? null;
}

function targetsFor(use, { actor, token, data }) {
  const to = use.to ?? "self";
  if (to === "self") return [actor];
  const own = tokenOf(actor, token);
  const feet = use.feet === undefined ? null : evaluate(use.feet, data);
  if (to === "allies") {
    if (!own) return warnFeature("NoToken") || null;
    const near = alliesNear(own, feet ?? 30).map((ally) => ally.actor).filter((ally) => !ally.statuses.has("dead"));
    const allies = new Set(near);
    if (use.notSelf) allies.delete(actor);
    else allies.add(actor);
    return [...allies];
  }
  if (to === "bearers") {
    const bearers = bearersOf(actor, use.tag).filter((other) => !other.statuses.has("dead"));
    return use.selfToo ? [actor, ...bearers.filter((other) => other !== actor)] : bearers;
  }
  if (to === "bearer") {
    const chosen = [...game.user.targets].map((target) => target.actor).filter((other) => other && (hasTaggedBuff(other, use.tag) || (use.selfToo && other === actor)));
    return chosen.length === 1 ? chosen : warnFeature("Bearer", { name: use.tagName }) || null;
  }
  const targets = [...game.user.targets].filter((target) => target.actor && (use.selfToo || target.actor !== actor));
  const max = use.max === undefined ? 1 : Math.max(1, evaluate(use.max, data));
  if (!targets.length && use.selfToo) return [actor];
  if (!targets.length || targets.length > max) return warnFeature("Targets", { max }) || null;
  if (feet !== null) {
    if (!own) return warnFeature("NoToken") || null;
    const far = targets.find((target) => distanceBetween(own, target) > sceneDistance(feet));
    if (far) return warnFeature("OutOfRange", { name: far.name, feet }) || null;
  }
  return [...new Set(targets.map((target) => target.actor))];
}

function poolCosts(use, data) {
  return [use.spend].flat().filter(Boolean).map(({ tag, cost = 1 }) => ({ tag, cost: evaluate(cost, data) })).filter(({ cost }) => cost > 0);
}

function requirementsMet(use, { item, actor, data }) {
  if ((use.level ?? 0) > featureLevel(item)) return warnFeature("NeedsLevel", { level: use.level });
  if (use.needs && !hasTaggedBuff(actor, use.needs.tag)) return warnFeature("Needs", { name: use.needs.name });
  if (use.when && !evaluate(use.when.formula, data)) return warnFeature("Unavailable", { reason: use.when.text });
  if (use.combat && !actor.inCombat) return warnFeature("Combat");
  const animus = evaluate(use.animus, data);
  if (animus > animusPoints(actor)) {
    ui.notifications.warn(game.i18n.format("MERRITT_POW.Animus.TooFew", { cost: animus, points: animusPoints(actor) }));
    return false;
  }
  return poolCosts(use, data).every((cost) => canSpend(actor, cost));
}

function belowLimit(use, targets, { item, data }) {
  if (!use.limit) return true;
  const max = Math.max(1, evaluate(use.limit, data));
  const uuids = new Set((use.buffs ?? []).map(({ uuid }) => uuid));
  const held = placedBuffs(item).filter((buff) => uuids.has(buff._stats.compendiumSource));
  const others = held.filter((buff) => !targets.includes(buff.actor));
  return others.length + targets.length <= max || warnFeature("LimitReached", { max });
}

async function leaveGroup({ name, max = 1 }, { actor, use, data }) {
  const chosen = new Set((use.buffs ?? []).map(({ uuid }) => uuid));
  const held = actor.itemTypes.buff.filter((buff) => buff.isActive && buff.getFlag(MODULE_ID, "group") === name && !chosen.has(buff._stats.compendiumSource));
  const kept = Math.max(0, evaluate(max, data) - 1);
  const left = held.slice(0, Math.max(0, held.length - kept));
  if (left.length) await actor.deleteEmbeddedDocuments("Item", left.map((buff) => buff.id));
}

async function pickOption(use, { item, action }) {
  const options = use.choose.filter((option) => (option.level ?? 0) <= featureLevel(item));
  if (!options.length) return warnFeature("NeedsLevel", { level: Math.min(...use.choose.map((option) => option.level)) }) || null;
  const element = activeElement(item);
  const matching = element && options.find((option) => option.element === element);
  if (matching) return matching;
  if (options.length === 1) return options[0];
  const picked = await choose({ title: action.name, options: options.map((option, index) => ({ value: String(index), label: option.name })) });
  return picked === null || picked === undefined ? null : options[Number(picked)];
}

async function pickAmount({ max, min = 1, label }, { action, data }) {
  const limit = evaluate(max, data);
  if (limit < min) return warnFeature("NoneLeft") || null;
  if (limit === min) return min;
  const options = Array.from({ length: limit - min + 1 }, (_, index) => ({ value: String(min + index), label: `${min + index}${label ? ` ${label}` : ""}` }));
  const picked = await choose({ title: action.name, options });
  return picked === null || picked === undefined ? null : Number(picked);
}

async function rollTotal(formula, data) {
  const roll = await new pf1.dice.RollPF(String(formula), data).evaluate({ allowInteractive: false });
  return Math.max(0, roll.total);
}

async function recoverManeuvers(use, { item, data }) {
  const initiator = item.$meta.initiator;
  if (!initiator) return warnFeature("NoInitiator") || null;
  if (!initiator.system.maneuvers.expended.length) {
    return use.recoverOnly ? warnFeature("NoneExpended") || null : [];
  }
  const recovered = await initiator.system.recover(Math.max(1, evaluate(use.recover, data)), use.recoverLevel === undefined ? 9 : evaluate(use.recoverLevel, data));
  return recovered.length ? recovered : null;
}

function hasFeature(item, tag) {
  return item.actor.items.some((other) => other.type === "feat" && other.isActive && other.system.tag === tag);
}

function extended(target, { tag, rounds }, item) {
  const held = target.itemTypes.buff.find((buff) => buff.isActive && buff.system.tag === tag && buff.getFlag(MODULE_ID, "placed")?.by === item.uuid);
  if (!held) return [];
  const { value, start } = held.system._source.duration;
  return [{ buff: held._stats.compendiumSource, level: held.system.level, dictionary: held.system.flags?.dictionary ?? {}, system: { duration: { value: String((Number(value) || 0) + rounds), start } } }];
}

function aidFrom(use, data, healing, item) {
  const buffs = (use.buffs ?? []).filter((buff) => (buff.needsLevel ?? 0) <= data.classLevel && data.classLevel < (buff.belowLevel ?? Infinity) && (!buff.feature || hasFeature(item, buff.feature))).map((buff) => buffRequest(buff, data));
  return {
    ...(healing && { healing }),
    ...(use.nonlethal && { nonlethal: evaluate(use.nonlethal, data) }),
    ...(use.removeConditions && { removeConditions: use.removeConditions }),
    ...(use.temporary && { temporary: { buff: use.temporary.uuid, amount: evaluate(use.temporary.amount, data), ...(use.temporary.duration !== undefined && { duration: evaluate(use.temporary.duration, data) }) } }),
    ...(use.replaces && { replaces: use.replaces }),
    buffs
  };
}

function applyLinks(use, data) {
  return (use.apply ?? []).map(({ uuid, name, level }) => ({ text: `@Apply[${uuid};level=${level === undefined ? data.classLevel : evaluate(level, data)}]{${name}}` }));
}

async function runUse({ item, actor, action, token, shared }) {
  const stored = item.getFlag(MODULE_ID, USE_FLAG)?.[action.id];
  if (!stored) return true;
  let use = stored;
  if (use.choose) {
    const option = await pickOption(use, { item, action });
    if (!option) return false;
    use = { ...use, ...option, name: undefined, note: [use.note, option.name, option.note].filter(Boolean).join(": ") };
  }
  let data = featureData(item);
  if (use.amount) {
    const amount = await pickAmount(use.amount, { action, data });
    if (amount === null) return false;
    data = featureData(item, { amount });
  }
  if (!requirementsMet(use, { item, actor, data })) return false;
  const slot = use.slot ? await pickSlot(actor, use.slot, { title: action.name, data }) : null;
  if (use.slot && !slot) return false;
  if (slot) data = { ...data, slot: slot.level };
  const names = [];
  const targets = targetsFor(use, { actor, token, data });
  if (!targets || !belowLimit(use, targets, { item, data })) return false;
  if (use.expendWithheld && !(await expendWithheld(item))) return false;
  if (use.expend) {
    const expended = await expendManeuvers(use.expend, { item, data });
    if (!expended) return false;
    data = { ...data, maneuverLevel: Math.max(...expended.map((maneuver) => Number(maneuver.system.level) || 0)) };
    names.push(...expended.map((maneuver) => game.i18n.format("MERRITT_POW.Feature.Expended", { name: maneuver.name })));
  }
  if (use.expendHeld) {
    const held = await expendHeld(item);
    if (!held) return false;
    data = { ...data, held: held.length };
    names.push(...held.map((maneuver) => game.i18n.format("MERRITT_POW.Feature.Expended", { name: maneuver.name })));
  }
  if (use.recover) {
    const recovered = await recoverManeuvers(use, { item, data });
    if (!recovered) return false;
    data = { ...data, recoveredLevel: Math.max(0, ...recovered.map((maneuver) => Number(maneuver.system.level) || 0)) };
  }
  if (use.draw) {
    if (!item.$meta.initiator) return warnFeature("NoInitiator");
    const drawn = await drawManeuvers(item.$meta.initiator, evaluate(use.draw, data));
    names.push(...drawn.map((maneuver) => game.i18n.format("MERRITT_POW.Feature.Drawn", { name: maneuver.name })));
  }
  const healing = use.healing ? await rollTotal(use.healing, data) : 0;
  if (use.initiate && !(await initiateManeuvers(use.initiate, { item, data }))) return false;
  if (use.swap && !(await swapReadied(use.swap, { item, data }))) return false;
  const aid = aidFrom(use, data, healing, item);
  if (use.ends) {
    const ended = actor.itemTypes.buff.filter((buff) => buff.isActive && buff.system.tag === use.ends);
    if (ended.length) await actor.deleteEmbeddedDocuments("Item", ended.map((buff) => buff.id));
  }
  if (use.stance) await leaveStances(actor);
  if (use.group) await leaveGroup(use.group, { actor, use, data });
  for (const target of targets) {
    if (use.extend) aid.buffs = extended(target, use.extend, item);
    if (!(await applyAid({ source: item, target, aid }))) return false;
  }
  if (use.selfBuffs) await applyAid({ source: item, target: actor, aid: aidFrom({ buffs: use.selfBuffs }, data, 0, item) });
  for (const { tag, cost } of poolCosts(use, data)) await spendPool(actor, tag, cost);
  const animus = evaluate(use.animus, data);
  if (slot) await slot.spend();
  if (animus) await setAnimusPoints(actor, animusPoints(actor) - animus);
  if (use.refill) await refillPool(actor, use.refill.tag, evaluate(use.refill.amount ?? 1, data));
  const notes = [
    ...names.map((text) => ({ text })),
    use.note && { text: pf1.dice.RollPF.replaceFormulaData(use.note, data) },
    healing && { text: game.i18n.format("MERRITT_POW.Feature.Healed", { points: healing }) },
    ...applyLinks(use, data)
  ].filter(Boolean);
  (shared.templateData.footnotes ??= []).push(...notes);
  return true;
}

export async function useFeature({ item, actor, action, token, shared }) {
  if (shared.reject) return;
  if (!(await runUse({ item, actor, action, token, shared }))) shared.reject = true;
}

export async function endFeatureBuffs({ item, actor, buffs }) {
  await applyAid({ source: item, target: actor, aid: { replaces: buffs } });
}

export function registerFeatureUse() {
  const module = game.modules.get(MODULE_ID);
  module.api = { ...module.api, useFeature, endFeatureBuffs, bearersOf, canSpend, spendPool, refillPool, drawManeuvers };
  registerSignatureStances();
}
