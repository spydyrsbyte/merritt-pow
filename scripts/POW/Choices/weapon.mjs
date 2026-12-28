const WEAPON_PACK = "pf1.weapons-and-ammo";
export const UNARMED_STRIKE = "Unarmed Strike";

let weapons = null;

async function loadWeapons() {
  if (weapons) return weapons;
  const index = await game.packs.get(WEAPON_PACK)?.getIndex({ fields: ["system.baseTypes", "system.weaponGroups", "system.subType"] });
  weapons = (index ?? []).filter((entry) => entry.type === "weapon").map((entry) => ({
    name: entry.name,
    types: entry.system?.baseTypes ?? [],
    groups: entry.system?.weaponGroups ?? [],
    category: entry.system?.subType ?? ""
  }));
  return weapons;
}

export async function weaponOptions(allowed) {
  const names = allowed ?? new Set([UNARMED_STRIKE, ...(await loadWeapons()).flatMap((weapon) => weapon.types)]);
  return Object.fromEntries([...names].sort((a, b) => a.localeCompare(b)).map((name) => [name, name]));
}

export async function weaponProficiencies(field, weapon) {
  if (!weapon || !field.proficient) return [];
  if (!field.martialGroup) return [weapon];
  const all = await loadWeapons();
  const groups = new Set((all.find((entry) => entry.name === weapon) ?? all.find((entry) => entry.types.includes(weapon)))?.groups ?? []);
  const related = all.filter((entry) => entry.category === "martial" && entry.groups.some((group) => groups.has(group)));
  return [...new Set([weapon, ...related.flatMap((entry) => entry.types)])];
}
