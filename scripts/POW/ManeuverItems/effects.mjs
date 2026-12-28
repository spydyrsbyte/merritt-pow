import { defaultEffectBuff } from "../ManeuverEffects/main.mjs";

const open = new Map();

function buffDocument(maneuver, key, editable) {
  const stored = maneuver.system.effects[key].buff;
  const source = foundry.utils.isEmpty(stored) ? defaultEffectBuff(maneuver) : foundry.utils.deepClone(stored);
  const level = editable ? CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER : CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER;
  const buff = new Item.implementation({ ...source, type: "buff", _id: foundry.utils.randomID(), ownership: { default: level } });
  buff.update = async (changes) => {
    if (!editable || !maneuver.system.effects[key]) return buff;
    buff.updateSource(changes);
    const { name, img, type, system, flags } = buff.toObject();
    await maneuver.update({ [`system.effects.${key}.buff`]: foundry.data.operators.ForcedReplacement.create({ name, img, type, system, flags }) });
    if (buff.sheet.rendered) buff.sheet.render();
    return buff;
  };
  return buff;
}

export async function addEffect(maneuver) {
  const key = foundry.utils.randomID(8);
  await maneuver.update({ [`system.effects.${key}`]: { name: maneuver.name, to: "self", buff: defaultEffectBuff(maneuver) } });
}

export function editEffect(maneuver, key, editable) {
  const id = `${maneuver.uuid}.${key}`;
  const shown = open.get(id);
  if (shown?.sheet.rendered) return shown.sheet.bringToFront();
  const buff = buffDocument(maneuver, key, editable);
  open.set(id, buff);
  return buff.sheet.render({ force: true });
}

export async function removeEffect(maneuver, key) {
  const id = `${maneuver.uuid}.${key}`;
  const shown = open.get(id);
  open.delete(id);
  await maneuver.update({ [`system.effects.${key}`]: foundry.data.operators.ForcedDeletion.create() });
  if (shown?.sheet.rendered) await shown.sheet.close({ submitted: true });
}
