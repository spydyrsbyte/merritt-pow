import { ITEM_TYPE, MODULE_ID } from "../InitiatorItems/data.mjs";
import { alliesNear, applyAid } from "../Aid/main.mjs";
import { evaluate, warnFeature } from "../Features/main.mjs";
import { placedBuffs } from "../PlacedBuffs/main.mjs";

export const EFFECT_TARGETS = ["self", "target", "allies", "others"];
const EFFECT_FLAG = "maneuverEffect";
const MANEUVER_TYPE = `${MODULE_ID}.maneuver`;
const LINK = /@ManeuverEffect\[(?<uuid>[^\];]+);(?<key>[^\];]+);(?<level>-?\d+);(?<mod>-?\d+)\]\{(?<label>[^}]*)\}/g;
const INITIATOR_VALUE = /@initiator\.level|@initiator\.mod|@initiation\b|@initiator\b(?!\.)/g;

function initiatorValues(maneuver) {
  const { initiator } = maneuver.getRollData();
  return { level: initiator?.level ?? 0, mod: initiator?.mod ?? 0 };
}

function withValues(text, { level, mod }) {
  return String(text ?? "").replace(INITIATOR_VALUE, (match) => `(${match === "@initiator.level" || match === "@initiator" ? level : mod})`);
}

export function defaultEffectBuff(maneuver) {
  return { name: maneuver.name, img: maneuver.img, type: "buff", system: { subType: "temp", duration: { units: "round", value: "1", end: "initiative" } }, flags: {} };
}

function buffData(maneuver, key, effect, values, rollData) {
  if (foundry.utils.isEmpty(effect.buff)) return null;
  const data = JSON.parse(withValues(JSON.stringify(effect.buff), values));
  const { value } = data.system?.duration ?? {};
  if (value) data.system.duration.value = String(Math.max(1, evaluate(value, rollData)));
  foundry.utils.setProperty(data, `flags.${MODULE_ID}.${EFFECT_FLAG}`, `${maneuver.name}.${key}`);
  return { data, level: Math.max(1, values.level) };
}

async function rolled(formula, rollData) {
  if (!formula) return 0;
  const roll = await new pf1.dice.RollPF(formula, rollData).evaluate({ allowInteractive: false });
  return Math.max(0, Math.floor(roll.total));
}

function targetsOf(maneuver, effect, rollData) {
  const { actor } = maneuver;
  if (effect.to === "self") return [actor];
  if (effect.to === "target") {
    const targets = [...game.user.targets].map((target) => target.actor).filter(Boolean);
    const chosen = targets.length ? targets : canvas.tokens?.controlled.map((token) => token.actor).filter(Boolean) ?? [];
    return chosen.length ? [...new Set(chosen)] : warnFeature("SelectTarget") || null;
  }
  const token = actor.getActiveTokens()[0];
  if (!token) return warnFeature("NoToken") || null;
  const near = alliesNear(token, evaluate(effect.feet, rollData) || 30).map((ally) => ally.actor).filter((ally) => ally !== actor && !ally.statuses.has("dead"));
  return [...new Set(effect.to === "allies" ? [actor, ...near] : near)];
}

export async function applyManeuverEffect(maneuver, key, values = initiatorValues(maneuver)) {
  const effect = maneuver.system.effects?.[key];
  if (!effect) return false;
  const rollData = maneuver.getRollData();
  const text = (formula) => withValues(formula, values);
  const targets = targetsOf(maneuver, effect, rollData);
  if (!targets) return false;
  const healing = await rolled(text(effect.healing), rollData);
  const temporary = await rolled(text(effect.temporary), rollData);
  for (const target of targets) {
    const buff = buffData(maneuver, key, effect, values, rollData) ?? (temporary ? { data: defaultEffectBuff(maneuver) } : null);
    const aid = { ...(healing && { healing }), ...(temporary ? { temporary: { data: buff.data, amount: temporary } } : { buffs: buff ? [buff] : [] }) };
    if (!(await applyAid({ source: maneuver, target, aid }))) return false;
  }
  const points = [healing && game.i18n.format("MERRITT_POW.Feature.Healed", { points: healing }), temporary && game.i18n.format("MERRITT_POW.Effect.Temporary", { points: temporary })].filter(Boolean);
  ui.notifications.info(game.i18n.format("MERRITT_POW.Effect.Applied", { name: [effect.name || maneuver.name, ...points].join(", "), targets: targets.map((target) => target.name).join(", ") }));
  return true;
}

export async function applyOwnEffects(maneuver) {
  for (const [key, effect] of Object.entries(maneuver.system.effects ?? {})) if (effect.auto) await applyManeuverEffect(maneuver, key);
}

export function effectLinks(maneuver) {
  const { level, mod } = initiatorValues(maneuver);
  return Object.entries(maneuver.system.effects ?? {}).filter(([, effect]) => !effect.auto)
    .map(([key, effect]) => ({ text: `@ManeuverEffect[${maneuver.uuid};${key};${Math.floor(level)};${Math.floor(mod)}]{${effect.name || maneuver.name}}` }));
}

function enrichLink({ groups }) {
  const { uuid, key, level, mod, label } = groups;
  const link = document.createElement("a");
  link.classList.add("content-link", "merritt-pow-effect");
  Object.assign(link.dataset, { uuid, key, level, mod });
  const icon = document.createElement("i");
  icon.classList.add("fa-solid", "fa-angles-right");
  link.append(icon, ` ${label}`);
  return link;
}

async function onClick(event) {
  const link = event.target.closest?.("a.merritt-pow-effect");
  if (!link) return;
  event.preventDefault();
  event.stopPropagation();
  const { uuid, key, level, mod } = link.dataset;
  const maneuver = await fromUuid(uuid);
  if (!maneuver?.actor) return warnFeature("ManeuverGone");
  if (!maneuver.isOwner) return warnFeature("NotOwner", { name: maneuver.actor.name });
  await applyManeuverEffect(maneuver, key, { level: Number(level), mod: Number(mod) });
}

function lastsWithStance(stance, buff) {
  const [name, key] = (buff.getFlag(MODULE_ID, EFFECT_FLAG) ?? "").split(/\.(?=[^.]*$)/);
  return name === stance.name && !!stance.system.effects?.[key]?.auto && buff.system.duration.units === "perm";
}

function removesBuff(actor, userId) {
  const user = game.users.get(userId);
  return (user && actor.testUserPermission(user, "OWNER") ? user : game.users.activeGM)?.isSelf ?? false;
}

async function onStanceChanged(initiator, changed, options, userId) {
  if (initiator.type !== ITEM_TYPE || !initiator.actor || foundry.utils.getProperty(changed, "system.maneuvers.activeStance") === undefined) return;
  const ended = initiator.actor.items.filter((item) => item.type === MANEUVER_TYPE && item.system.subType === "stance" && !item.isActive);
  for (const buff of ended.flatMap((stance) => placedBuffs(stance).filter((entry) => lastsWithStance(stance, entry)))) {
    if (removesBuff(buff.actor, userId)) await buff.delete();
  }
}

export function registerManeuverEffects() {
  CONFIG.TextEditor.enrichers.push({ id: `${MODULE_ID}.effect`, pattern: LINK, enricher: enrichLink });
  document.addEventListener("click", onClick, { capture: true });
  Hooks.on("updateItem", onStanceChanged);
}
