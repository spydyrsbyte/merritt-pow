export const MODULE_ID = "merritt-pow";

export const DISCIPLINES = "disciplines";
export const DISCIPLINES_MENU = "disciplinesMenu";
export const IMPORTED_DISCIPLINES = "importedDisciplines";
export const ALLOWED_SOURCEBOOKS = "allowedSourcebooks";
export const SOURCEBOOKS_MENU = "sourcebooksMenu";
export const USE_STANCES = "useStances";
export const ALLOW_ZERO_LEVEL_MANEUVERS = "allowZeroLevelManeuvers";
export const ALLOW_ZERO_LEVEL_INITIATORS = "allowZeroLevelInitiators";
export const NON_INITIATOR_MULTIPLIER = "nonInitiatorMultiplier";
export const MANEUVER_BASE_DC = "maneuverBaseDC";
export const SETTINGS = [
  DISCIPLINES,
  IMPORTED_DISCIPLINES,
  ALLOWED_SOURCEBOOKS,
  USE_STANCES,
  ALLOW_ZERO_LEVEL_MANEUVERS,
  ALLOW_ZERO_LEVEL_INITIATORS,
  NON_INITIATOR_MULTIPLIER,
  MANEUVER_BASE_DC
];

export function registerSettings() {
  const fields = foundry.data.fields;
  const text = () => new fields.StringField({ required: true, blank: true, initial: "" });
  game.settings.register(MODULE_ID, DISCIPLINES, {
    scope: "world",
    config: false,
    type: new fields.ArrayField(new fields.SchemaField({
      id: text(),
      name: text(),
      weaponGroups: new fields.ArrayField(new fields.StringField({ required: true, blank: false })),
      skill: text(),
      description: new fields.HTMLField({ required: true, blank: true, initial: "" })
    })),
    default: []
  });
  game.settings.register(MODULE_ID, IMPORTED_DISCIPLINES, {
    scope: "world",
    config: false,
    type: new fields.ArrayField(new fields.StringField({ required: true, blank: false })),
    default: []
  });
  game.settings.register(MODULE_ID, USE_STANCES, {
    name: "MERRITT_POW.Settings.UseStances.Name",
    hint: "MERRITT_POW.Settings.UseStances.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });
  game.settings.register(MODULE_ID, ALLOW_ZERO_LEVEL_MANEUVERS, {
    name: "MERRITT_POW.Settings.AllowZeroLevelManeuvers.Name",
    hint: "MERRITT_POW.Settings.AllowZeroLevelManeuvers.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false
  });
  game.settings.register(MODULE_ID, ALLOW_ZERO_LEVEL_INITIATORS, {
    name: "MERRITT_POW.Settings.AllowZeroLevelInitiators.Name",
    hint: "MERRITT_POW.Settings.AllowZeroLevelInitiators.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false
  });
  game.settings.register(MODULE_ID, NON_INITIATOR_MULTIPLIER, {
    name: "MERRITT_POW.Settings.NonInitiatorMultiplier.Name",
    hint: "MERRITT_POW.Settings.NonInitiatorMultiplier.Hint",
    scope: "world",
    config: true,
    type: new fields.NumberField({ required: true, nullable: false, min: 0, initial: 0.5 }),
    default: 0.5
  });
  game.settings.register(MODULE_ID, MANEUVER_BASE_DC, {
    name: "MERRITT_POW.Settings.ManeuverBaseDC.Name",
    hint: "MERRITT_POW.Settings.ManeuverBaseDC.Hint",
    scope: "world",
    config: true,
    type: new fields.StringField({ required: true, blank: false, initial: "@item.level + @initiator.mod + 10" }),
    default: "@item.level + @initiator.mod + 10"
  });
}

export function setting(key) {
  return game.settings.get(MODULE_ID, key);
}
