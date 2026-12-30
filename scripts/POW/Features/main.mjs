import { MODULE_ID } from "../settings.mjs";
import { ITEM_TYPE } from "../InitiatorItems/data.mjs";

export function warnFeature(key, data = {}) {
  ui.notifications.warn(game.i18n.format(`MERRITT_POW.Feature.${key}`, data));
  return false;
}

export function featureData(item, extra = {}) {
  const initiator = item.$meta?.initiator;
  const rollData = item.getRollData();
  return {
    ...rollData,
    initiation: initiator?.system.settings.modifier.value ?? rollData.initiation ?? 0,
    initiator: initiator?.system.settings.level ?? rollData.initiator ?? 0,
    classLevel: featureLevel(item),
    held: initiator?.system.usableManeuvers.length ?? 0,
    expendable: initiator?.system.expendableManeuvers.length ?? 0,
    expended: initiator?.system.expendedIds.length ?? 0,
    ...extra
  };
}

export function featureLevel(item) {
  return item.$meta?.class?.system.level ?? item.actor?.system.attributes?.hd?.total ?? 0;
}

const DICE = /(?<![\w.@])(\d*)d(\d+)\b/g;

function rollDice(match, count, faces) {
  let total = 0;
  for (let die = 0; die < Number(count || 1); die++) total += Math.ceil(CONFIG.Dice.randomUniform() * Number(faces)) || 1;
  return String(total);
}

export function evaluate(formula, data) {
  if (typeof formula === "number") return formula;
  if (!formula) return 0;
  return pf1.dice.RollPF.safeRollSync(String(formula).replace(DICE, rollDice), data).total || 0;
}

export function evaluateAll(formulas, data) {
  return Object.fromEntries(Object.entries(formulas ?? {}).map(([key, formula]) => [key, evaluate(formula, data)]));
}

const measured = new WeakSet();

function addRollData(document, rollData) {
  if (!(document instanceof Actor)) return;
  const settings = document.items.filter((item) => item.type === ITEM_TYPE).map((item) => item.system.settings);
  rollData.initiation = settings.length ? Math.max(...settings.map(({ modifier }) => Number(modifier?.value) || 0)) : 0;
  rollData.expended = Math.max(0, ...document.items.filter((item) => item.type === ITEM_TYPE).map((item) => item.system.expendedIds.length));
  if (measured.has(document)) return;
  measured.add(document);
  try {
    rollData.initiator = Math.max(0, ...settings.map(({ level }) => Number(level) || 0));
  } finally {
    measured.delete(document);
  }
}

export function registerFeatureData() {
  Hooks.on("pf1.rollData", addRollData);
}

function pools(actor, tag) {
  return actor.items.filter((item) => item.system.tag === tag && item.isActive && item.system.uses?.per);
}

export function poolCharges(actor, tag) {
  return pools(actor, tag).reduce((sum, item) => sum + Math.max(0, item.charges), 0);
}

export function canSpend(actor, { tag, cost }) {
  const held = pools(actor, tag);
  if (!held.length) return warnFeature("NoPool");
  const points = poolCharges(actor, tag);
  return cost <= points || warnFeature("TooFew", { name: held[0].name, cost, points });
}

export async function spendPool(actor, tag, cost) {
  let left = cost;
  for (const item of pools(actor, tag)) {
    const taken = Math.min(left, Math.max(0, item.charges));
    if (taken) await item.addCharges(-taken);
    left -= taken;
  }
}

export async function refillPool(actor, tag, amount) {
  let left = amount;
  for (const item of pools(actor, tag)) {
    const added = Math.min(left, Math.max(0, item.maxCharges - item.charges));
    if (added) await item.addCharges(added);
    left -= added;
  }
  return amount - left;
}

export function buffRequest({ uuid, level, duration, values, conditions, unique }, data) {
  return {
    buff: uuid,
    level: level === undefined ? data.classLevel : evaluate(level, data),
    ...(duration !== undefined && { duration: Math.max(1, evaluate(duration, data)) }),
    dictionary: evaluateAll(values, data),
    ...(conditions && { conditions }),
    ...(unique && { unique })
  };
}

export function hasTaggedBuff(actor, tag) {
  return !!actor?.itemTypes.buff.some((buff) => buff.isActive && buff.system.tag === tag);
}

export async function choose({ title, options }) {
  const { createFormGroup, createSelectInput } = foundry.applications.fields;
  const input = createSelectInput({ name: "choice", options, value: options[0]?.value });
  return foundry.applications.api.DialogV2.prompt({
    window: { title },
    classes: [MODULE_ID],
    content: createFormGroup({ label: game.i18n.localize("MERRITT_POW.Feature.Choice"), input }).outerHTML,
    ok: { label: "MERRITT_POW.Feature.Choose", callback: (event, button) => button.form.elements.choice.value },
    rejectClose: false
  });
}

export function bearersOf(actor, tag) {
  const actors = new Set([
    ...(canvas.scene?.tokens.map((token) => token.actor) ?? []),
    ...(game.combat?.combatants.map((combatant) => combatant.actor) ?? [])
  ]);
  return [...actors].filter((other) => other?.itemTypes.buff.some((buff) => buff.isActive && buff.system.tag === tag && fromUuidSync(buff.getFlag(MODULE_ID, "placed")?.by ?? "")?.actor === actor));
}
