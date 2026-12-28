import { DISCIPLINES, NON_INITIATOR_MULTIPLIER, USE_STANCES, setting } from "../settings.mjs";
import { disciplineLabel } from "../Disciplines/import.mjs";
import { ACCESS_TYPES, ANIMUS_SOURCES, MODULE_ID, classInitiatorLevel, linksTo } from "./data.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

function disciplineContext(system, skills) {
  const { availableDisciplines: available, disciplines: chosen } = system.settings;
  const { linkedDisciplines, associatedWeapons } = system;
  const known = new Map((setting(DISCIPLINES) ?? []).map((discipline) => [discipline.id, discipline]));
  const options = Object.fromEntries([...known.values()].map((discipline) => [discipline.id, discipline.name || discipline.id]));
  for (const id of [...available, ...chosen]) options[id] ??= disciplineLabel(id);
  const rows = available.map((id) => {
    const discipline = known.get(id);
    const linked = [...new Set([id, ...linkedDisciplines.filter((group) => group.includes(id)).flat()])].map((entry) => known.get(entry)).filter(Boolean);
    const weaponGroups = new Set(linked.flatMap((entry) => entry.weaponGroups ?? []));
    const linkedSkills = new Set(linked.map((entry) => entry.skill).filter(Boolean));
    return {
      id,
      name: disciplineLabel(id),
      weaponGroups: [...[...weaponGroups].map((group) => game.i18n.localize(pf1.config.weaponGroups[group] ?? group)), ...associatedWeapons].join(", "),
      skill: [...linkedSkills].map((skill) => skills[skill]?.fullName ?? skill).join(" / ")
    };
  });
  return { options, rows };
}

function calculatedContext(item) {
  const actor = item.actor;
  if (!actor) return null;
  const settings = item.system.settings;
  const classes = (actor.itemTypes?.class ?? []).filter((cls) => cls.system.subType !== "mythic");
  const linked = classes.filter((cls) => linksTo(cls, item));
  const otherLevels = classes.filter((cls) => !linked.includes(cls)).reduce((sum, cls) => sum + (Number(cls.system.level) || 0), 0);
  const multiplier = Number(setting(NON_INITIATOR_MULTIPLIER)) || 0;
  return {
    level: settings.level,
    mod: settings.modifier.value,
    maneuvers: settings.maneuvers,
    classes: linked.map((cls) => ({ id: cls.id, name: cls.name, level: cls.system.level, initiatorLevel: classInitiatorLevel(cls) })),
    other: { levels: otherLevels, multiplier, initiatorLevel: otherLevels * multiplier }
  };
}

export class InitiatorSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["pf1", "merritt-pow", "initiator-sheet"],
    position: { width: 560, height: "auto" },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      openClass: InitiatorSheet.onOpenClass
    }
  };

  static PARTS = {
    sheet: { template: `modules/${MODULE_ID}/templates/initiator-sheet.hbs`, scrollable: [".initiator-body"] }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const item = this.item;
    const system = item.system;
    const skills = await pf1.utils.packs.generateSkillCache();
    return Object.assign(context, {
      item,
      system,
      abilities: pf1.config.abilities,
      accessTypes: Object.fromEntries(ACCESS_TYPES.map((type) => [type, `MERRITT_POW.Initiator.AccessTypes.${type}`])),
      animusSources: Object.fromEntries(ANIMUS_SOURCES.map((source) => [source, `MERRITT_POW.Animus.Sources.${source}`])),
      usesGranted: system.usesGranted,
      useStances: setting(USE_STANCES),
      disciplines: disciplineContext(system, skills),
      calculated: calculatedContext(item)
    });
  }

  static onOpenClass(event, target) {
    this.item.actor?.items.get(target.dataset.classId)?.sheet.render(true);
  }
}
