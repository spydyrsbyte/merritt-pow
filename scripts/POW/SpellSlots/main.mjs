import { choose, evaluate, warnFeature } from "../Features/main.mjs";

function levelLabel(profile, level, left) {
  return game.i18n.format("MERRITT_POW.Feature.SlotLevel", { profile: profile.name, level, left });
}

function spontaneousSlots(profile, fits) {
  return Object.entries(profile.system.levels).filter(([level, { value }]) => fits(Number(level)) && value > 0).map(([level, { value }]) => ({
    level: Number(level),
    label: levelLabel(profile, level, value),
    spend: () => profile.update({ [`system.levels.${level}.value`]: value - 1 })
  }));
}

function preparedSlots(profile, fits) {
  return profile.system.items.filter((spell) => !spell.system.atWill && fits(spell.system.level) && spell.charges > 0).map((spell) => ({
    level: spell.system.level,
    label: game.i18n.format("MERRITT_POW.Feature.PreparedSpell", { spell: spell.name, level: spell.system.level, left: spell.charges }),
    spend: () => spell.addCharges(-1)
  }));
}

export function openSlots(actor, { kinds, min = 1, max = 9 }) {
  const fits = (level) => level >= min && level <= max;
  return actor.itemTypes.spellcasting
    .filter((profile) => (!kinds || kinds.includes(profile.system.kind)) && !profile.system.spellPoints.enabled)
    .flatMap((profile) => (profile.system.spontaneous ? spontaneousSlots(profile, fits) : preparedSlots(profile, fits)))
    .sort((first, second) => first.level - second.level);
}

export async function pickSlot(actor, { kinds, min, max }, { title, data }) {
  const slots = openSlots(actor, { kinds, ...(min !== undefined && { min: evaluate(min, data) }), ...(max !== undefined && { max: evaluate(max, data) }) });
  if (!slots.length) return warnFeature("NoSlot") || null;
  const picked = await choose({ title, options: slots.map(({ label }, index) => ({ value: String(index), label })) });
  return picked === null || picked === undefined ? null : slots[Number(picked)];
}
