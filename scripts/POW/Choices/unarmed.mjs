import { MODULE_ID } from "../settings.mjs";

const UNARMED_FEAT = "Compendium.pf1.feats.Item.2aTFNMs3pW6nUBlr";
const GRANTED_BY_FLAG = "grantedBy";

export async function syncUnarmedFeat(item, wanted) {
  const { actor } = item;
  const granted = actor.items.filter((other) => other.getFlag(MODULE_ID, GRANTED_BY_FLAG) === item.id);
  if (!wanted) {
    if (granted.length) await actor.deleteEmbeddedDocuments("Item", granted.map((other) => other.id));
    return;
  }
  const source = granted.length ? null : await fromUuid(UNARMED_FEAT);
  if (!source || actor.items.some((other) => other.type === source.type && other.name === source.name)) return;
  const data = game.items.fromCompendium(source, { clearFolder: true });
  foundry.utils.setProperty(data, `flags.${MODULE_ID}.${GRANTED_BY_FLAG}`, item.id);
  const [feat] = await actor.createEmbeddedDocuments("Item", [data]);
  if (feat) await item.createItemLink("children", feat);
}
