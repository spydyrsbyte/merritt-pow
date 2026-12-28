import { MODULE_ID } from "../settings.mjs";
import { applyAid } from "../Aid/main.mjs";
import { addSave, usedManeuver } from "../Strikes/main.mjs";
import { DISCIPLINES, setting } from "../settings.mjs";
import { activeElement, animusPoints, resolveDamageTypes, setAnimusPoints } from "../Animus/main.mjs";
import { bearersOf, buffRequest, canSpend, evaluate, featureData, featureLevel, hasTaggedBuff, poolCharges, spendPool } from "../Features/main.mjs";

const OPTIONS_FLAG = "attackOptions";
const GROUP_CLASS = "merritt-pow-attack-option";

function fieldName(item, key) {
  return `merrittPowOption_${item.id}_${key}`;
}

function maneuverFits(option, item, shared) {
  if (!option.maneuver) return true;
  const maneuver = usedManeuver(shared);
  if (!maneuver) return false;
  if (option.maneuver !== true && ![option.maneuver].flat().includes(maneuver.system.subType)) return false;
  if (option.discipline && maneuver.system.discipline !== option.discipline) return false;
  return !option.own || maneuver.$meta.initiator === item.$meta.initiator;
}

function isUnarmed(action) {
  return /unarmed/i.test(`${action.item.name} ${action.name}`);
}

function isDisciplineWeapon(discipline, action) {
  const held = new Set(action.item.system.weaponGroups ?? []);
  return (setting(DISCIPLINES) ?? []).find((entry) => entry.id === discipline)?.weaponGroups.some((group) => held.has(group)) ?? false;
}

function weaponFits(option, action) {
  if (option.disciplineWeapon && !isUnarmed(action) && !isDisciplineWeapon(option.disciplineWeapon, action)) return false;
  if (option.tags && !option.tags.includes(action.item.system.tag)) return false;
  if (option.unarmed && !isUnarmed(action)) return false;
  if (option.baseTypes) {
    const types = action.item.system.baseTypes?.length ? action.item.system.baseTypes : [action.item.name];
    if (!option.baseTypes.some((name) => types.some((type) => type.toLowerCase().includes(name.toLowerCase())))) return false;
  }
  if (!option.groups) return true;
  const held = new Set(action.item.system.weaponGroups ?? []);
  return option.groups.some((group) => held.has(group));
}

function optionData(item, action, extra) {
  return featureData(item, { maneuverLevel: Number(extra?.maneuver?.system.level) || 0, critMult: Number(action.ability?.critMult) || 2, spellLevel: action.item.type === "spell" ? action.item.system.level : 0, ...extra });
}

function elementSource(item) {
  if (item.$meta?.initiator) return item;
  return fromUuidSync(item.getFlag(MODULE_ID, "placed")?.by ?? "") ?? item;
}

function fits(option, item, action, shared) {
  if (option.element && activeElement(elementSource(item)) !== option.element) return false;
  if (option.weaponOnly && !["mwak", "rwak", "twak"].includes(action.actionType)) return false;
  if ((option.level ?? 0) > featureLevel(item) || featureLevel(item) >= (option.belowLevel ?? Infinity)) return false;
  if (option.spells ? action.item.type !== "spell" : !option.any && !action.hasAttack) return false;
  if (option.spellKinds && !option.spellKinds.includes(action.item.system.getProfile?.()?.system.kind)) return false;
  if (option.types && !option.types.includes(action.actionType)) return false;
  if (option.own && !option.maneuver && action.item !== item) return false;
  if (!maneuverFits(option, item, shared) || !weaponFits(option, action)) return false;
  if (option.needs && !hasTaggedBuff(item.actor, option.needs)) return false;
  return !option.when || !!evaluate(option.when, optionData(item, action));
}

function optionsFor(action, shared) {
  const maneuver = usedManeuver(shared);
  return (action?.actor?.items ?? []).filter((item) => item.isActive || item === maneuver).flatMap((item) => Object.entries(item.getFlag(MODULE_ID, OPTIONS_FLAG) ?? {})
    .filter(([, option]) => fits(option, item, action, shared))
    .map(([key, option]) => ({ item, key, option, name: fieldName(item, key) })));
}

function marked({ tag, maneuver, feature, shared: byAnyone }, item, shared) {
  if (maneuver && usedManeuver(shared)?.system.subType !== maneuver) return false;
  if (feature && !item.actor.items.some((other) => other.type === "feat" && other.isActive && other.system.tag === feature)) return false;
  return [...game.user.targets].some((target) => target.actor?.itemTypes.buff.some((buff) => buff.isActive && buff.system.tag === tag && (byAnyone || fromUuidSync(buff.getFlag(MODULE_ID, "placed")?.by ?? "")?.actor === item.actor)));
}

function defaultFor(option, item, shared) {
  if (option.checked || (option.ready && hasTaggedBuff(item.actor, option.ready))) return 1;
  return [option.target ?? []].flat().some((mark) => marked(typeof mark === "string" ? { tag: mark } : mark, item, shared)) ? 1 : 0;
}

function amountOf({ item, option, name }, shared) {
  if (option.always) return option.target ? defaultFor(option, item, shared) : 1;
  const stored = shared?.config?.[name];
  return stored === undefined ? defaultFor(option, item, shared) : Number(stored) || 0;
}

export function chosenOptions(action, shared) {
  return optionsFor(action, shared).map((entry) => ({ ...entry, amount: amountOf(entry, shared) })).filter(({ amount }) => amount > 0);
}

export function optionAttacks({ item, option, amount }, action) {
  return option.attacks ? Math.max(0, evaluate(option.attacks, optionData(item, action, { amount }))) : 0;
}

export function optionMultiplier({ item, option, amount }, action) {
  return option.multiplier ? Math.max(1, evaluate(option.multiplier, optionData(item, action, { amount }))) : 1;
}

function maxAmount({ item, option }, action) {
  if (!option.amount) return 1;
  const limit = evaluate(option.amount, optionData(item, action));
  const held = option.spend ? Math.floor(poolCharges(item.actor, option.spend.tag) / (option.spend.each ?? 1)) : limit;
  return Math.max(0, Math.min(limit, held));
}

function onRenderActionDialog(app, element) {
  for (const previous of element.querySelectorAll(`.${GROUP_CLASS}`)) previous.remove();
  const section = element.querySelector("section[data-tooltip-class]") ?? element.querySelector("section");
  if (!section) return;
  const { createFormGroup, createSelectInput } = foundry.applications.fields;
  let before = [...section.querySelectorAll(".merritt-pow-strike, .merritt-pow-animus")].at(-1);
  for (const entry of optionsFor(app.action, app.shared).filter(({ option }) => !option.always)) {
    const max = maxAmount(entry, app.action);
    const value = String(Math.min(max, amountOf(entry, app.shared)));
    app.shared.config[entry.name] = value;
    const no = { value: "0", label: game.i18n.localize("MERRITT_POW.Feature.No") };
    const options = entry.option.amount
      ? [no, ...Array.from({ length: max }, (_, index) => ({ value: String(index + 1), label: String(index + 1) }))]
      : [no, { value: "1", label: game.i18n.localize("MERRITT_POW.Feature.Yes") }];
    const group = createFormGroup({ label: entry.option.label ?? entry.item.name, input: createSelectInput({ name: entry.name, value, options }) });
    group.classList.add(GROUP_CLASS);
    if (before) before.after(group);
    else section.prepend(group);
    before = group;
  }
}

function pushChange(changes, formula, target, type, item) {
  if (!formula) return;
  changes.push(new pf1.models.components.MetaChange({ formula: String(formula), operator: "add", target, type: type ?? "untyped", value: formula, flavor: item.name }));
}

function onAttackConfigure(action, config, rollOptions, { rollData, changes, options }) {
  const shared = options?.shared;
  for (const { item, option, amount } of chosenOptions(action, shared)) {
    if (option.first && rollData?.attackCount > 0) continue;
    const data = optionData(item, action, { amount, attackCount: rollData?.attackCount ?? 0, maneuver: usedManeuver(shared), ...(option.bearers && { bearers: bearersOf(item.actor, option.bearers).length }) });
    if (option.attack) pushChange(changes, evaluate(option.attack, data), "~attackCore", option.type, item);
    if (option.confirm && options?.critical) pushChange(changes, evaluate(option.confirm, data), "~attackCore", option.type, item);
    if (option.threat) rollOptions.critical = Math.min(rollOptions.critical ?? 20, (rollOptions.critical ?? 20) - evaluate(option.threat, data));
  }
}

function onDamageConfigure(action, options, { rollData, parts, changes }) {
  const shared = options?.shared;
  for (const { item, option, amount } of chosenOptions(action, shared)) {
    if (option.first && rollData?.attackCount > 0) continue;
    const data = optionData(item, action, { amount, attackCount: rollData?.attackCount ?? 0, maneuver: usedManeuver(shared), ...(option.bearers && { bearers: bearersOf(item.actor, option.bearers).length }) });
    if (option.damage) pushChange(changes, evaluate(option.damage, data), "damage", option.type, item);
    if (!option.dice || (rollData?.critCount > 0 && !option.multiplied)) continue;
    const { count, size, bonus } = option.dice;
    const total = evaluate(count, data);
    const extra = evaluate(bonus, data);
    if (total <= 0 && (count || extra <= 0)) continue;
    parts.push({ base: `${total > 0 ? `${total}d${evaluate(size, data)}${extra ? ` + ${extra}` : ""}` : extra}[${pf1.utils.formula.safeFlair(item.name)}]`, extra: [], damageType: option.damageTypes?.length ? resolveDamageTypes(option.damageTypes, elementSource(item)) : [], type: "normal" });
  }
}

function costOf({ option, amount }, data) {
  return option.spend ? evaluate(option.spend.cost ?? amount * (option.spend.each ?? 1), data) : 0;
}

function augmentsFit(chosen, action, shared) {
  const augments = chosen.filter(({ option }) => option.augment && option.animus);
  if (!augments.length) return true;
  if (Number(shared.config.merrittPowAnimusPoints)) {
    ui.notifications.warn("MERRITT_POW.Mystic.MixedAugments", { localize: true });
    return false;
  }
  const limit = Math.max(...augments.map(({ item, option }) => evaluate(option.augment, optionData(item, action))));
  const total = augments.reduce((sum, { option, amount }) => sum + option.animus * amount, 0);
  return total <= limit || (ui.notifications.warn(game.i18n.format("MERRITT_POW.Mystic.OverLimit", { limit })), false);
}

function onActionPrepared(actionUse) {
  const { shared, action } = actionUse;
  const chosen = chosenOptions(action, shared);
  if (!augmentsFit(chosen, action, shared)) return false;
  const totals = new Map();
  for (const entry of chosen) {
    const { item, option, amount } = entry;
    const data = optionData(item, action, { amount, maneuver: usedManeuver(shared), ...(option.bearers && { bearers: bearersOf(item.actor, option.bearers).length }) });
    const cost = costOf(entry, data);
    if (cost) totals.set(option.spend.tag, (totals.get(option.spend.tag) ?? 0) + cost);
    if (option.dc && shared.saveDC) shared.saveDC += evaluate(option.dc, data);
  }
  for (const [tag, cost] of totals) {
    if (!canSpend(actionUse.actor, { tag, cost })) return false;
  }
  const animus = chosen.reduce((sum, { option, amount }) => sum + (Number(option.animus) || 0) * amount, 0);
  if (animus > animusPoints(actionUse.actor)) {
    ui.notifications.warn(game.i18n.format("MERRITT_POW.Animus.TooFew", { cost: animus, points: animusPoints(actionUse.actor) }));
    return false;
  }
  if (chosen.some(({ option }) => option.touch)) shared.config.touch = true;
  for (const { item, option, amount } of chosen.filter(({ option }) => option.save)) {
    const data = optionData(item, action, { amount, maneuver: usedManeuver(shared) });
    addSave(shared, { ...option.save, dc: evaluate(option.save.dc, data) });
  }
  for (const { item, option, amount } of chosen) {
    if (option.quiet) continue;
    const data = optionData(item, action, { amount, maneuver: usedManeuver(shared), ...(option.bearers && { bearers: bearersOf(item.actor, option.bearers).length }) });
    const note = option.note ? pf1.dice.RollPF.replaceFormulaData(option.note, data) : "";
    const label = option.label ?? item.name;
    (shared.templateData.footnotes ??= []).push({ text: note ? `${label}: ${note}` : label });
    for (const { uuid, name, level } of option.apply ?? []) {
      shared.templateData.footnotes.push({ text: `@Apply[${uuid};level=${level === undefined ? data.classLevel : evaluate(level, data)}]{${name}}` });
    }
  }
  return true;
}

async function onActionFinished(actionUse) {
  const { shared, action, actor } = actionUse;
  for (const entry of chosenOptions(action, shared)) {
    const { item, option, amount } = entry;
    const data = optionData(item, action, { amount, maneuver: usedManeuver(shared), ...(option.bearers && { bearers: bearersOf(item.actor, option.bearers).length }) });
    const cost = costOf(entry, data);
    if (cost) await spendPool(actor, option.spend.tag, cost);
    if (option.animus) await setAnimusPoints(actor, animusPoints(actor) - option.animus * amount);
    if (option.ends) {
      const ended = actor.itemTypes.buff.filter((buff) => buff.isActive && buff.system.tag === option.ends);
      if (ended.length) await actor.deleteEmbeddedDocuments("Item", ended.map((buff) => buff.id));
    }
    if (option.once && item.type === "buff" && actor.items.has(item.id)) await item.delete();
    if (option.bearerBuffs) {
      const bearers = [actor, ...bearersOf(actor, option.bearerBuffs.tag).filter((other) => other !== actor)];
      for (const target of bearers) await applyAid({ source: item, target, aid: { buffs: option.bearerBuffs.buffs.map((buff) => buffRequest(buff, data)) } });
    }
    if (option.temporary) await applyAid({ source: item, target: actor, aid: { temporary: { buff: option.temporary.uuid, amount: evaluate(option.temporary.amount, data), stacks: option.temporary.stacks }, buffs: [] } });
    if (option.selfBuffs) await applyAid({ source: item, target: actor, aid: { buffs: option.selfBuffs.map((buff) => buffRequest(buff, data)) } });
  }
}

export function registerAttackOptions() {
  Hooks.on("renderActionDialog", onRenderActionDialog);
  Hooks.on("pf1.action.attack.configure", onAttackConfigure);
  Hooks.on("pf1.action.damage.configure", onDamageConfigure);
  Hooks.on("pf1.action.prepared", onActionPrepared);
  Hooks.on("pf1.action.finished", onActionFinished);
}
