import { MODULE_ID } from "../InitiatorItems/data.mjs";
import { MANEUVER_TYPE } from "../ManeuverItems/data.mjs";
import { chooseManeuvers } from "../ManeuverChoice/main.mjs";
import { evaluate } from "../Features/main.mjs";
import { applyOwnEffects, effectLinks } from "../ManeuverEffects/main.mjs";
import { ACTIVE_ELEMENT_TYPE, ELEMENTAL_FLUX, ELEMENT_ENERGY, activeElement, animusPoints, augmentFormula, augmentLimits, extraAnimus, hasAnimus, markElementLines, recordInitiation, resolveDamageTypes, setAnimusPoints } from "../Animus/main.mjs";

export const STRIKE_CONFIG_KEY = "merrittPowStrikeId";
export const PAYMENT_CONFIG_KEY = "merrittPowPayment";
export const ANIMUS_CONFIG_KEY = "merrittPowAnimusPoints";
export const PAID_CONFIG_KEY = "merrittPowPaid";
export const STRIKE_WEAPONS = ["", "melee", "ranged", "any"];
const WEAPON_FLAG = "strikeWeapon";
const DESCRIPTIONS_KEY = "merrittPowStrikeDescriptions";
const TYPE_LABELS = new Set(["Discipline", "Level"]);

export function ridesOnWeapon(item) {
  return item?.type === MANEUVER_TYPE && item.system.subType !== "stance" && !!item.system.strike?.weapon;
}

export function weaponFits(item, action) {
  if (!action?.isWeapon || !action.hasAttack || action.item?.type === MANEUVER_TYPE) return false;
  const weapon = item.system.strike.weapon;
  return weapon === "any" || (weapon === "ranged") === action.isRanged;
}

export function isStandardStrike(item) {
  if (item?.type !== MANEUVER_TYPE || item.system.subType !== "strike") return false;
  if (item.actions.size) return [...item.actions].some((action) => action.toObject().activation?.type === "standard");
  return item.system.strike.activation === "standard";
}

function paymentFor(item, shared) {
  const options = shared?.useOptions;
  const id = options?.[STRIKE_CONFIG_KEY] === item.id ? options[PAYMENT_CONFIG_KEY] : null;
  return id && item.$meta?.initiator?.system.payments(item.id).some((payment) => payment.id === id) ? id : null;
}

function usableNow(item, shared) {
  const initiator = item.$meta?.initiator;
  return !!initiator && (shared?.useOptions?.[PAID_CONFIG_KEY] === item.id || initiator.system.canUse(item.id) || !!paymentFor(item, shared));
}

function usableStrikes(actor, action, shared) {
  return (actor?.items ?? []).filter((item) => ridesOnWeapon(item) && (item.system.subType === "strike" || shared?.config?.[STRIKE_CONFIG_KEY] === item.id) && weaponFits(item, action) && usableNow(item, shared));
}

export function selectedStrike(shared) {
  const id = shared?.config?.[STRIKE_CONFIG_KEY];
  if (!id) return null;
  const item = shared.action?.actor?.items.get(id);
  return ridesOnWeapon(item) && weaponFits(item, shared.action) ? item : null;
}

export function usedManeuver(shared) {
  const strike = selectedStrike(shared);
  if (strike) return strike;
  const item = shared?.action?.item;
  return item?.type === MANEUVER_TYPE ? item : null;
}

export function addSave(shared, { type, dc, description }) {
  if (!type) return;
  const label = pf1.config.savingThrows[type]?.label ?? type;
  shared.templateData.footnotes ??= [];
  if (shared.save) shared.templateData.footnotes.push({ text: `@Save[${type};dc=${dc}]${description ? ` ${description}` : ""}` });
  else {
    shared.save = type;
    shared.saveDC = dc;
    if (description) shared.templateData.footnotes.push({ text: `${label}: ${description}` });
  }
}

function skillInPlace(actor, id, parts, changes, config) {
  const skill = actor?.getSkillInfo(id);
  if (!skill) return;
  parts.length = 0;
  changes.length = 0;
  config.proficient = true;
  config.secondaryPenalty = "0";
  parts.push(`${skill.mod}[${pf1.utils.formula.safeFlair(skill.fullName ?? id)}]`);
}

function resolved(formula, maneuver, extra = {}) {
  return pf1.dice.RollPF.replaceFormulaData(formula, { ...maneuver.getRollData(), ...extra }, { missing: "0" });
}

function baseDamage(action, rollData) {
  const formula = action.damage?.parts?.[0]?.formula;
  return formula ? `(${pf1.dice.RollPF.replaceFormulaData(formula, rollData ?? action.getRollData(), { missing: "0" })})` : "0";
}

function animusSpent(shared) {
  return Math.max(0, Math.floor(Number(shared?.config?.[ANIMUS_CONFIG_KEY]) || 0));
}

function weaponLabel(item) {
  return game.i18n.localize(`MERRITT_POW.Strike.Weapons.${item.system.strike.weapon}`);
}

function prepareDescription(shared, strike) {
  shared[DESCRIPTIONS_KEY] ??= new Map();
  const descriptions = shared[DESCRIPTIONS_KEY];
  if (descriptions.has(strike.id)) return;
  descriptions.set(strike.id, null);
  CONFIG.ux.TextEditor.enrichHTML(strike.system.description.value ?? "", { rollData: strike.getRollData(), relativeTo: strike, secrets: strike.isOwner })
    .then((html) => descriptions.set(strike.id, html));
}

function strikeDescription(shared, strike) {
  return shared[DESCRIPTIONS_KEY]?.get(strike.id) ?? `<p>${Handlebars.escapeExpression(strike.system.description.summary ?? "")}</p>`;
}

function splitDescription(html) {
  const container = document.createElement("div");
  container.innerHTML = html ?? "";
  const rule = container.querySelector("hr");
  if (!rule) return { header: "", body: container };
  const header = document.createElement("div");
  while (rule.previousSibling) header.prepend(rule.previousSibling);
  rule.remove();
  return { header: header.innerHTML, body: container };
}

function statisticsHeader(html, extra) {
  const source = document.createElement("div");
  source.innerHTML = html;
  const entries = [...source.querySelectorAll("p")].flatMap((paragraph) => {
    const label = paragraph.querySelector("strong");
    if (!label) return [];
    const text = label.textContent.trim();
    label.remove();
    return [{ label: Handlebars.escapeExpression(text), value: paragraph.innerHTML.trim(), type: TYPE_LABELS.has(text) }];
  });
  if (!entries.length && !extra.length) return html;
  entries.push(...extra.map((entry) => ({ label: Handlebars.escapeExpression(entry.label), value: Handlebars.escapeExpression(entry.value), type: false })));
  const type = entries.filter((entry) => entry.type)
    .map((entry) => `<div class="detail"><label>${entry.label}</label> <span class="value">${entry.value}</span></div>`).join("");
  const effects = entries.filter((entry) => !entry.type)
    .map((entry) => `<label>${entry.label}</label> <span class="value">${entry.value}</span><br>`).join("");
  return `<header class="statistics merritt-pow-strike">${type ? `<div class="type">${type}</div>` : ""}${effects ? `<div class="effects">${effects}</div>` : ""}</header>`;
}

function cardExtras(maneuver, points) {
  const extra = [];
  const element = activeElement(maneuver);
  if (maneuver.system.discipline === ELEMENTAL_FLUX) {
    extra.push({ label: game.i18n.localize("MERRITT_POW.Element.Label"), value: element ? game.i18n.localize(`MERRITT_POW.Element.${element}`) : game.i18n.localize("MERRITT_POW.Element.None") });
  }
  if (points) extra.push({ label: game.i18n.localize("MERRITT_POW.Animus.Label"), value: String(points) });
  return extra;
}

function onActionInit(actionUse) {
  const { shared } = actionUse;
  const preset = shared.useOptions?.[STRIKE_CONFIG_KEY];
  if (preset) shared.config[STRIKE_CONFIG_KEY] ??= preset;
  const strike = selectedStrike(shared);
  if (strike) prepareDescription(shared, strike);
}

function dialogSection(element) {
  return element.querySelector("section[data-tooltip-class]") ?? element.querySelector("section");
}

function addStrikeSelect(app, section, strikes) {
  const selected = app.shared.config[STRIKE_CONFIG_KEY] ?? "";
  if (!strikes.length && !selected) return null;
  if (section.querySelector(`[name="${STRIKE_CONFIG_KEY}"]`)) return null;
  const { createFormGroup, createSelectInput } = foundry.applications.fields;
  const input = createSelectInput({
    name: STRIKE_CONFIG_KEY,
    value: selected,
    blank: game.i18n.localize("MERRITT_POW.Strike.None"),
    options: strikes.map((item) => ({ value: item.id, label: item.name }))
  });
  const group = createFormGroup({ label: "MERRITT_POW.Strike.Label", input, localize: true });
  group.classList.add("select", "merritt-pow-strike");
  section.prepend(group);
  return group;
}

function addAnimusInput(app, section, after) {
  const maneuver = usedManeuver(app.shared);
  const limits = maneuver ? augmentLimits(maneuver) : null;
  if (!limits || section.querySelector(`[name="${ANIMUS_CONFIG_KEY}"]`)) return;
  const value = Math.min(animusSpent(app.shared), limits.max);
  app.shared.config[ANIMUS_CONFIG_KEY] = value;
  const { createFormGroup, createNumberInput } = foundry.applications.fields;
  const input = createNumberInput({ name: ANIMUS_CONFIG_KEY, value, min: 0, max: limits.max, step: 1 });
  input.classList.add("attribute");
  const group = createFormGroup({
    label: "MERRITT_POW.Animus.Spend",
    hint: game.i18n.format("MERRITT_POW.Animus.SpendHint", { min: limits.min, max: limits.max, pool: limits.pool }),
    input,
    localize: true
  });
  group.classList.add("merritt-pow-animus");
  if (after) after.after(group);
  else section.prepend(group);
}

function onRenderActionDialog(app, element) {
  const section = dialogSection(element);
  if (!section) return;
  const strikes = usableStrikes(app.actor, app.action, app.shared);
  for (const strike of strikes) prepareDescription(app.shared, strike);
  const strikeGroup = addStrikeSelect(app, section, strikes) ?? section.querySelector(".merritt-pow-strike");
  addAnimusInput(app, section, strikeGroup);
}

function onAttackConfigure(action, config, rollOptions, { rollData, parts, changes, options }) {
  const strike = selectedStrike(options?.shared);
  if (strike?.system.strike.skill) skillInPlace(action.actor, strike.system.strike.skill, parts, changes, config);
  const bonus = strike?.system.strike.attackBonus;
  if (bonus) parts.push(`(${resolved(bonus, strike, { attackCount: rollData?.attackCount ?? 0 })})[${pf1.utils.formula.safeFlair(strike.name)}]`);
}

function onDamageConfigure(action, options, { rollData, parts }) {
  if (action.item?.type === MANEUVER_TYPE) for (const part of parts) if (part.damageType?.includes(ACTIVE_ELEMENT_TYPE)) part.damageType = resolveDamageTypes(part.damageType, action.item);
  if (rollData?.critCount > 0) return;
  const shared = options?.shared;
  const maneuver = usedManeuver(shared);
  if (!maneuver) return;
  const strike = selectedStrike(shared);
  const types = resolveDamageTypes(maneuver.system.strike?.damageTypes, maneuver);
  const flair = pf1.utils.formula.safeFlair(maneuver.name);
  if (strike?.system.strike.damage) parts.push({ base: `(${resolved(strike.system.strike.damage, strike, { attackCount: rollData?.attackCount ?? 0, baseDamage: baseDamage(action, rollData) })})[${flair}]`, extra: [], damageType: types, type: "normal" });
  const points = animusSpent(shared);
  const formula = maneuver.system.animus?.damage;
  if (!points || !formula || (strike && !strike.system.strike.damage)) return;
  const label = pf1.utils.formula.safeFlair(`${maneuver.name} ${game.i18n.localize("MERRITT_POW.Animus.Label")}`);
  parts.push({ base: `(${resolved(formula, maneuver, { animus: points })})[${label}]`, extra: [], damageType: types, type: "normal" });
}

function checkAnimus(shared, maneuver) {
  const points = animusSpent(shared);
  const cost = points + extraAnimus(shared.config);
  const pool = animusPoints(maneuver.actor);
  if (cost > pool) {
    ui.notifications.warn(game.i18n.format("MERRITT_POW.Animus.TooFew", { cost, points: pool }));
    return false;
  }
  if (!points) return true;
  const limits = augmentLimits(maneuver);
  if (limits && points >= limits.min && points <= limits.max) return true;
  ui.notifications.warn(game.i18n.format("MERRITT_POW.Animus.Invalid", { name: maneuver.name, points, min: limits?.min ?? 0, max: limits?.max ?? 0 }));
  return false;
}

function onActionPrepared(actionUse) {
  const { shared } = actionUse;
  const maneuver = usedManeuver(shared);
  if (!maneuver) return true;
  const strike = selectedStrike(shared);
  if (strike && !usableNow(strike, shared)) {
    ui.notifications.warn(game.i18n.format("MERRITT_POW.Strike.NotUsable", { name: strike.name }));
    return false;
  }
  if (!checkAnimus(shared, maneuver)) return false;
  if (strike) {
    const { save, touch } = strike.system.strike;
    const rollData = strike.getRollData();
    if (touch) shared.config.touch = true;
    if (save.type) addSave(shared, { ...save, dc: evaluate(save.dc || "@initiator.dc", rollData) });
    for (const { text, type } of Object.values(strike.system.notes ?? {})) if (type === "footer") (shared.templateData.footnotes ??= []).push({ text: pf1.dice.RollPF.replaceFormulaData(text, rollData) });
  }
  (shared.templateData.footnotes ??= []).push(...effectLinks(maneuver));
  const dcBonus = augmentFormula(maneuver.system.animus?.dc, animusSpent(shared), maneuver);
  if (dcBonus && shared.saveDC) shared.saveDC += dcBonus;
  if (strike) {
    shared.templateData.footnotes.push({ text: `@UUID[${strike.uuid}]{${strike.name}}` });
  }
  return true;
}

function onMessageConfigure(actionUse) {
  const { shared } = actionUse;
  if (shared.save) shared.templateData.hasSave = true;
  const maneuver = usedManeuver(shared);
  if (!maneuver) return true;
  const strike = selectedStrike(shared);
  const { templateData } = shared;
  templateData.description ??= {};
  const key = templateData.identified ? "identified" : "normal";
  let weaponHTML = "";
  let source = templateData.description[key];
  if (strike) {
    templateData.name = `${strike.name} : ${templateData.name}`;
    const weaponSource = templateData.identified ? actionUse.item.system.description?.value : actionUse.item.system.description?.unidentified;
    weaponHTML = weaponSource?.trim() ? templateData.description[key] : "";
    source = strikeDescription(shared, strike);
  }
  const { header, body } = splitDescription(source);
  markElementLines(body, activeElement(maneuver));
  const extra = cardExtras(maneuver, animusSpent(shared) + extraAnimus(shared.config));
  if (header || extra.length) templateData.headerDescription = `${statisticsHeader(header, extra)}${templateData.headerDescription ?? ""}`;
  const summary = maneuver.system.description.summary?.trim();
  if (summary) templateData.summary = summary;
  templateData.description[key] = weaponHTML ? `${body.innerHTML}<hr>${weaponHTML}` : body.innerHTML;
  return true;
}

async function onActionFinished(actionUse) {
  const { shared } = actionUse;
  const maneuver = usedManeuver(shared);
  if (!maneuver) return;
  const points = animusSpent(shared) + extraAnimus(shared.config);
  if (points) await setAnimusPoints(maneuver.actor, animusPoints(maneuver.actor) - points);
  await applyOwnEffects(maneuver);
  const strike = selectedStrike(shared);
  const initiator = strike?.$meta?.initiator;
  if (!initiator) return;
  const expended = initiator._source.system.maneuvers.expended;
  await initiator.update({
    "system.maneuvers.expended": [...new Set([...expended, paymentFor(strike, shared) ?? strike.id])],
    [`flags.${MODULE_ID}.${WEAPON_FLAG}`]: `${actionUse.item.id}.${actionUse.action.id}`
  });
  await recordInitiation(strike);
}

function weaponChoices(strike) {
  return strike.actor.items.contents.flatMap((item) => [...(item.actions ?? [])]
    .filter((action) => weaponFits(strike, action))
    .map((action) => ({
      value: `${item.id}.${action.id}`,
      label: item.actions.size > 1 ? `${item.name}: ${action.name}` : item.name
    })));
}

async function chooseWeapon(strike, choices) {
  if (choices.length === 1) return choices[0].value;
  const last = strike.$meta.initiator.getFlag(MODULE_ID, WEAPON_FLAG);
  const { createFormGroup, createSelectInput } = foundry.applications.fields;
  const input = createSelectInput({ name: "weapon", options: choices, value: choices.some((choice) => choice.value === last) ? last : choices[0].value });
  const content = createFormGroup({ label: "MERRITT_POW.Strike.Weapon", input, localize: true }).outerHTML;
  return foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.format("MERRITT_POW.Strike.Choose", { name: strike.name }) },
    classes: ["merritt-pow", "strike-weapon-dialog"],
    content,
    ok: {
      label: "MERRITT_POW.Strike.Attack",
      icon: "fa-solid fa-swords",
      callback: (event, button) => button.form.elements.weapon.value
    },
    rejectClose: false
  });
}

export async function useStrike(strike, options = {}) {
  const choices = weaponChoices(strike);
  if (!choices.length) {
    ui.notifications.warn(game.i18n.format("MERRITT_POW.Strike.NoWeapon", { name: strike.name, weapon: weaponLabel(strike) }));
    return null;
  }
  const chosen = await chooseWeapon(strike, choices);
  if (!chosen) return null;
  const [itemId, actionId] = chosen.split(".");
  const weapon = strike.actor.items.get(itemId);
  return weapon?.use({ ...options, actionId, fullAttack: strike.system.strike.fullAttack, [STRIKE_CONFIG_KEY]: strike.id });
}

export function registerStrikeHooks() {
  const module = game.modules.get(MODULE_ID);
  module.api = { ...module.api, chooseManeuvers, isStandardStrike, usedManeuver, animusPoints, setAnimusPoints, hasAnimus, elementEnergy: ELEMENT_ENERGY };
  Hooks.on("pf1.action.init", onActionInit);
  Hooks.on("renderActionDialog", onRenderActionDialog);
  Hooks.on("pf1.action.attack.configure", onAttackConfigure);
  Hooks.on("pf1.action.damage.configure", onDamageConfigure);
  Hooks.on("pf1.action.prepared", onActionPrepared);
  Hooks.on("pf1.action.message.configure", onMessageConfigure);
  Hooks.on("pf1.action.finished", onActionFinished);
}
