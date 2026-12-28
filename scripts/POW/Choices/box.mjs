import { DISCIPLINES, MODULE_ID, setting } from "../settings.mjs";
import { disciplineLabel } from "../Disciplines/import.mjs";
import { CHOICES_FLAG, DEITY_VALUE, DISCIPLINES_FLAG, DISCIPLINE_VALUES, barredDisciplines, choiceApplies, choiceFields, choiceValues, classFeatures, disciplineChoices, featureDisciplines, fieldSlots, isPicked, opposedDisciplines } from "./data.mjs";
import { syncUnarmedFeat } from "./unarmed.mjs";
import { UNARMED_STRIKE, weaponOptions, weaponProficiencies } from "./weapon.mjs";
import { ITEM_TYPE, MANEUVER_LEVELS } from "../InitiatorItems/data.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const VALUES_PATH = `flags.${MODULE_ID}.${CHOICES_FLAG}.values`;

function select(path, options, value, label = "") {
  const known = value in options;
  return { name: `${VALUES_PATH}.${path}`, options, value: known ? value : "", label };
}

function named(names, ids) {
  return Object.fromEntries([...new Set(ids)].map((id) => [id, names[id] ?? disciplineLabel(id)]));
}

function alignmentRow({ values }) {
  const alignments = Object.fromEntries(Object.entries(pf1.config.alignments).map(([key, label]) => [key, game.i18n.localize(label)]));
  return { label: game.i18n.localize("MERRITT_POW.Choices.DeityAlignment"), selects: [select(DEITY_VALUE, alignments, values[DEITY_VALUE] ?? "")] };
}

function choiceKind(choice) {
  if (choice.trade) return game.i18n.localize("MERRITT_POW.Choices.GivenUp");
  if (!choice.alignment) return game.i18n.localize(choice.options.length ? "MERRITT_POW.Choices.Discipline" : "MERRITT_POW.Choices.AnyDiscipline");
  return game.i18n.format("MERRITT_POW.Choices.Deity", { alignment: game.i18n.localize(`MERRITT_POW.Disciplines.Alignments.${choice.alignment}`) });
}

function tradeOptions(item, cls) {
  return classFeatures(cls).filter((other) => other !== item && !isPicked(other)).flatMap(featureDisciplines);
}

function disciplineRows({ item, values, names, cls }) {
  const choices = disciplineChoices(item);
  if (!choices.length) return [];
  const byDeity = choices.some((choice) => choice.alignment);
  const alignment = values[DEITY_VALUE] ?? "";
  if (byDeity && !alignment) return [alignmentRow({ values }), { hint: "MERRITT_POW.Choices.NeedsAlignment" }];
  const list = item.getFlag(MODULE_ID, DISCIPLINES_FLAG)?.list ?? [];
  const stored = values[DISCIPLINE_VALUES] ?? {};
  const open = choices.map((choice, index) => ({ choice, index })).filter(({ choice }) => !choice.all && choiceApplies(choice, alignment));
  const taken = open.flatMap(({ choice, index }) => Array.from({ length: choice.count }, (_, slot) => ({ index, slot, id: stored[index]?.[slot] })));
  const rows = open.map(({ choice, index }) => {
    const barred = barredDisciplines(choices, choice, alignment);
    const offered = choice.trade ? tradeOptions(item, cls) : Object.keys(names);
    const base = (choice.options.length ? choice.options : offered).filter((id) => !barred.includes(id) && !list.includes(id));
    return {
      label: game.i18n.format("MERRITT_POW.Choices.Choose", { kind: choiceKind(choice), count: choice.count }),
      selects: Array.from({ length: choice.count }, (_, slot) => {
        const others = taken.filter((entry) => entry.index !== index || entry.slot !== slot).map((entry) => entry.id);
        return select(`${DISCIPLINE_VALUES}.${index}.${slot}`, named(names, base.filter((id) => !others.includes(id))), stored[index]?.[slot] ?? "");
      })
    };
  });
  return byDeity ? [alignmentRow({ values }), ...rows] : rows;
}

const KINDS = {
  weapon: async ({ field, values }) => [{ label: field.label, selects: [select(field.key, await weaponOptions(field.options), values[field.key] ?? "")] }],

  availableDisciplines: ({ field, values, cls, names, initiator }) => {
    const count = fieldSlots(field, cls);
    if (!count) return [];
    if (!initiator) return [{ label: field.label, hint: "MERRITT_POW.Choices.NeedsInitiator" }];
    const choices = classFeatures(cls).flatMap(disciplineChoices);
    const available = initiator.system.settings.availableDisciplines;
    const stored = values[field.key] ?? {};
    const slots = Array.from({ length: count }, (_, slot) => stored[slot] ?? "");
    return [{
      label: field.label,
      selects: slots.map((value, slot) => {
        const others = slots.filter((id, other) => id && other !== slot);
        const excluded = field.unopposed ? others.flatMap((id) => opposedDisciplines(choices, id)) : [];
        return select(`${field.key}.${slot}`, named(names, available.filter((id) => !others.includes(id) && !excluded.includes(id))), value);
      })
    }];
  },

  options: ({ field, values }) => [{ label: field.label, selects: [select(field.key, field.options, values[field.key] ?? "")] }],

  skill: ({ field, values, actor }) => [{
    label: field.label,
    selects: [select(field.key, Object.fromEntries(actor.itemTypes.skill.filter((item) => item.system.grouping === field.grouping).map((item) => [item.system.fullIdentifier, item.system.fullName])), values[field.key] ?? "")]
  }],

  discipline: ({ field, values, names }) => [{ label: field.label, selects: [select(field.key, names, values[field.key] ?? "")] }],

  initiator: ({ field, values, actor }) => [{
    label: field.label,
    selects: [select(field.key, Object.fromEntries(actor.items.filter((item) => item.type === ITEM_TYPE).map((item) => [item.id, item.name])), values[field.key] ?? "")]
  }],

  knownManeuvers: ({ field, values, names, initiator }) => {
    const disciplines = Object.entries(values[field.disciplines] ?? {}).filter(([, id]) => id);
    if (!initiator || !disciplines.length) return [{ label: field.label, hint: "MERRITT_POW.Choices.NeedsDisciplines" }];
    const known = MANEUVER_LEVELS.flatMap((level) => initiator.system.maneuvers.known[level] ?? []).map((id) => initiator.actor.items.get(id)).filter((item) => item?.system.subType === field.maneuver);
    return [{
      label: field.label,
      selects: disciplines.map(([slot, id]) => select(
        `${field.key}.${slot}`,
        Object.fromEntries(known.filter((item) => item.system.discipline === id).map((item) => [item.id, item.name])),
        values[field.key]?.[slot] ?? "",
        names[id] ?? id
      ))
    }];
  }
};

export class ChoiceBox extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["merritt-pow", "choice-box"],
    window: { resizable: true },
    position: { width: 520, height: "auto" },
    form: { handler: ChoiceBox.onChangeForm, submitOnChange: true, closeOnSubmit: false }
  };

  static PARTS = {
    form: { template: `modules/${MODULE_ID}/templates/choice-box.hbs` },
    footer: { template: "templates/generic/form-footer.hbs" }
  };

  constructor({ item, ...options }) {
    super(options);
    this.item = item;
  }

  get title() {
    return this.item.name;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const { item } = this;
    const { class: cls, initiator } = item.$meta;
    const names = Object.fromEntries((setting(DISCIPLINES) ?? []).map((discipline) => [discipline.id, discipline.name || discipline.id]));
    const scope = { item, actor: item.actor, values: choiceValues(item, cls), cls, initiator, names };
    const rows = disciplineRows(scope);
    for (const field of choiceFields(item)) rows.push(...await KINDS[field.kind]({ ...scope, field }));
    if (!rows.length) rows.push({ hint: "MERRITT_POW.Choices.NothingToChoose" });
    return Object.assign(context, {
      rows,
      editable: item.isOwner,
      buttons: [{ type: "button", action: "close", icon: "fa-solid fa-check", label: "MERRITT_POW.Choices.Done" }]
    });
  }

  static async onChangeForm(event, form, formData) {
    const { item } = this;
    if (!item.isOwner) return;
    const update = { ...formData.object };
    const fields = choiceFields(item);
    const field = fields.find(({ kind }) => kind === "weapon");
    const weapon = field ? update[`${VALUES_PATH}.${field.key}`] ?? "" : "";
    if (field) update["system.weaponProf"] = await weaponProficiencies(field, weapon);
    for (const { key, change } of fields.filter(({ kind }) => kind === "skill")) {
      const skill = update[`${VALUES_PATH}.${key}`];
      update[`system.changes.${change}.target`] = skill ? `skill.${skill}` : "";
    }
    await item.update(update);
    if (field?.unarmedFeat) await syncUnarmedFeat(item, weapon === UNARMED_STRIKE);
  }
}
