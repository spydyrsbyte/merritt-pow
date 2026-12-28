import { MODULE_ID } from "../settings.mjs";
import { createPlacedBuff, distanceBetween, isSameBuff, removePlacedBuffs } from "../PlacedBuffs/main.mjs";

const AID_QUERY = `${MODULE_ID}.applyAid`;
const TEMPORARY_FLAG = "temporaryHitPoints";
const TEMPORARY_OPTION = "merrittPowTemporaryHitPoints";

function healthKey(actor) {
  return game.settings.get("pf1", "healthConfig").getActorConfig(actor).rules?.useWoundsAndVigor ? "vigor" : "hp";
}

function setTemporary(actor, value) {
  return actor.update({ [`system.attributes.${healthKey(actor)}.temp`]: Math.max(0, value) }, { [TEMPORARY_OPTION]: true });
}

function temporaryOn(item) {
  return item.type === "buff" ? item.getFlag(MODULE_ID, TEMPORARY_FLAG) : undefined;
}

async function grantTemporary(source, target, { buff, data, amount, duration, stacks }) {
  const replaced = target.itemTypes.buff.filter((item) => temporaryOn(item) && isSameBuff(item, { buff, data }) && item.getFlag(MODULE_ID, "placed")?.by === source.uuid);
  const held = replaced.reduce((sum, item) => sum + temporaryOn(item).remaining, 0);
  const points = amount + (stacks ? held : 0);
  const total = Math.max(0, (target.system.attributes[healthKey(target)].temp || 0) - held) + points;
  if (replaced.length) await target.deleteEmbeddedDocuments("Item", replaced.map((item) => item.id), { [TEMPORARY_OPTION]: true });
  await setTemporary(target, total);
  return createPlacedBuff({ source, target, buff, data, duration, level: points, flags: { [TEMPORARY_FLAG]: { remaining: points, seen: total } } });
}

async function restoreAbilities(target, { abilityDamage = {}, abilityDrain = {} }) {
  const update = {};
  for (const [path, amounts] of [["damage", abilityDamage], ["drain", abilityDrain]]) {
    for (const [ability, amount] of Object.entries(amounts)) {
      const current = target.system.abilities[ability]?.[path] ?? 0;
      if (current > 0 && amount > 0) update[`system.abilities.${ability}.${path}`] = Math.max(0, current - amount);
    }
  }
  if (!foundry.utils.isEmpty(update)) await target.update(update);
}

async function revive(target) {
  if (!target.statuses.has("dead")) return;
  const { value } = target.system.attributes.hp;
  if (value <= -target.system.abilities.con.total) return;
  await target.setConditions({ dead: false, ...(value < 0 && { stable: true }) });
}

async function applyAidTo({ source, target, aid }) {
  await restoreAbilities(target, aid);
  if (aid.healing > 0) await target.applyDamage(-aid.healing);
  if (aid.revive) await revive(target);
  if (aid.nonlethal > 0) await target.applyDamage(aid.nonlethal, { asNonlethal: true });
  const removed = (aid.removeConditions ?? []).filter((id) => target.statuses.has(id));
  if (removed.length) await target.setConditions(Object.fromEntries(removed.map((id) => [id, false])));
  if (aid.temporary?.amount > 0) await grantTemporary(source, target, aid.temporary);
  if (aid.replaces?.length) await removePlacedBuffs({ source, target, buffs: aid.replaces });
  for (const buff of aid.buffs ?? []) await createPlacedBuff({ ...buff, source, target });
  return true;
}

async function onAidQuery({ source, target, aid }, { user }) {
  const [sourceDocument, targetActor] = await Promise.all([fromUuid(source), fromUuid(target)]);
  if (!sourceDocument?.testUserPermission(user, "OWNER") || !(targetActor instanceof Actor)) return false;
  return applyAidTo({ source: sourceDocument, target: targetActor, aid });
}

export async function applyAid({ source, target, aid }) {
  if (target.isOwner) return applyAidTo({ source, target, aid });
  const gm = game.users.activeGM;
  if (!gm) {
    ui.notifications.warn("MERRITT_POW.PlacedBuff.NoGM", { localize: true });
    return false;
  }
  return gm.query(AID_QUERY, { source: source.uuid, target: target.uuid, aid });
}

export function alliesNear(token, feet) {
  const range = pf1.utils.convertDistance(feet)[0];
  return canvas.tokens.placeables.filter((other) => other.actor && other.document.disposition === token.document.disposition && distanceBetween(token, other) <= range);
}

async function onUpdateActor(actor, changed, options) {
  if (!game.user.isActiveGM) return;
  const temp = foundry.utils.getProperty(changed, `system.attributes.${healthKey(actor)}.temp`);
  if (temp === undefined) return;
  const buffs = actor.itemTypes.buff.filter(temporaryOn);
  if (!buffs.length) return;
  let lost = options[TEMPORARY_OPTION] ? 0 : Math.max(0, temporaryOn(buffs[0]).seen - temp);
  const spent = [];
  const updates = [];
  for (const buff of buffs) {
    const { remaining } = temporaryOn(buff);
    const taken = Math.min(remaining, lost);
    lost -= taken;
    if (remaining - taken > 0) updates.push({ _id: buff.id, [`flags.${MODULE_ID}.${TEMPORARY_FLAG}`]: { remaining: remaining - taken, seen: temp } });
    else spent.push(buff.id);
  }
  if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);
  if (spent.length) await actor.deleteEmbeddedDocuments("Item", spent, { [TEMPORARY_OPTION]: true });
}

function onDeleteItem(item, options) {
  if (!game.user.isActiveGM || options[TEMPORARY_OPTION] || !item.actor) return;
  const temporary = temporaryOn(item);
  if (!temporary?.remaining) return;
  const current = item.actor.system.attributes[healthKey(item.actor)].temp || 0;
  setTemporary(item.actor, current - temporary.remaining);
}

export function registerAid() {
  const module = game.modules.get(MODULE_ID);
  module.api = { ...module.api, applyAid, alliesNear };
  CONFIG.queries[AID_QUERY] = onAidQuery;
  Hooks.on("updateActor", onUpdateActor);
  Hooks.on("deleteItem", onDeleteItem);
}
