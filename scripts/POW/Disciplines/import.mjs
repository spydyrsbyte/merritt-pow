import { ALLOWED_SOURCEBOOKS, DISCIPLINES, IMPORTED_DISCIPLINES, MODULE_ID, setting } from "../settings.mjs";

export function packDisciplines(pack) {
  const list = pack.metadata.flags?.[MODULE_ID]?.disciplines;
  return Array.isArray(list) ? list : [];
}

export function disciplineLabel(id) {
  const known = (setting(DISCIPLINES) ?? []).find((discipline) => discipline.id === id);
  if (known) return known.name || id;
  const listed = game.packs.contents.flatMap(packDisciplines).find((discipline) => discipline.id === id);
  if (listed) return game.i18n.format("MERRITT_POW.Maneuver.DisciplineNotAllowed", { name: listed.name || id });
  return game.i18n.format("MERRITT_POW.Maneuver.UnknownDiscipline", { id });
}

export function disciplineOptions(ids) {
  const options = Object.fromEntries((setting(DISCIPLINES) ?? []).map((discipline) => [discipline.id, discipline.name || discipline.id]));
  for (const id of ids) options[id] ??= disciplineLabel(id);
  return options;
}

export async function importPackDisciplines() {
  if (!game.users.activeGM?.isSelf) return;
  const disciplines = foundry.utils.deepClone(setting(DISCIPLINES) ?? []);
  const imported = new Set(setting(IMPORTED_DISCIPLINES) ?? []);
  const present = new Set(disciplines.map((discipline) => discipline.id));
  const allowed = new Set(setting(ALLOWED_SOURCEBOOKS) ?? []);
  let changed = false;

  for (const pack of game.packs) {
    if (!allowed.has(pack.collection)) continue;
    for (const discipline of packDisciplines(pack)) {
      const id = String(discipline?.id ?? "").trim();
      if (!id || imported.has(id)) continue;
      imported.add(id);
      changed = true;
      if (present.has(id)) continue;
      present.add(id);
      disciplines.push({
        id,
        name: String(discipline.name ?? ""),
        weaponGroups: Array.isArray(discipline.weaponGroups) ? discipline.weaponGroups : [],
        skill: String(discipline.skill ?? ""),
        description: String(discipline.description ?? "")
      });
    }
  }

  if (!changed) return;
  await game.settings.set(MODULE_ID, DISCIPLINES, disciplines);
  await game.settings.set(MODULE_ID, IMPORTED_DISCIPLINES, [...imported]);
}
