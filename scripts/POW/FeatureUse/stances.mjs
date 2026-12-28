import { MODULE_ID } from "../settings.mjs";
import { ITEM_TYPE } from "../InitiatorItems/data.mjs";

const SIGNATURE_FLAG = "signatureStance";

function signatureStances(actor) {
  return actor.itemTypes.buff.filter((buff) => buff.getFlag(MODULE_ID, SIGNATURE_FLAG));
}

async function endSignatureStances(actor) {
  const held = signatureStances(actor);
  if (held.length) await actor.deleteEmbeddedDocuments("Item", held.map((buff) => buff.id));
}

export async function leaveStances(actor) {
  await endSignatureStances(actor);
  const updates = actor.items.filter((item) => item.type === ITEM_TYPE && item.system.maneuvers.activeStance)
    .map((item) => ({ _id: item.id, "system.maneuvers.activeStance": "" }));
  if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);
}

function onUpdateItem(item, changed, options, userId) {
  if (game.userId !== userId || item.type !== ITEM_TYPE || !item.actor) return;
  if (foundry.utils.getProperty(changed, "system.maneuvers.activeStance")) endSignatureStances(item.actor);
}

export function registerSignatureStances() {
  Hooks.on("updateItem", onUpdateItem);
}
