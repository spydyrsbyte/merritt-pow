import { MODULE_ID } from "../settings.mjs";

export const CHOICES_FLAG = "classChoices";
export const DISCIPLINES_FLAG = "disciplines";
export const DISCIPLINE_VALUES = "disciplines";
export const DEITY_VALUE = "deityAlignment";
export const CHOICE_ALIGNMENTS = {
  good: ["lg", "ng", "cg"],
  neutralGoodEvil: ["ln", "tn", "cn"],
  evil: ["le", "ne", "ce"],
  lawful: ["lg", "ln", "le"],
  neutralLawChaos: ["ng", "tn", "ne"],
  chaotic: ["cg", "cn", "ce"]
};
const FEATURE_TYPE = "feat";
const PICK_FLAG = "flags.merritt-qol.pick";
const AXES = [
  { neutral: "neutralGoodEvil", ends: ["good", "evil"] },
  { neutral: "neutralLawChaos", ends: ["lawful", "chaotic"] }
];

export function choiceFields(item) {
  const fields = item.getFlag(MODULE_ID, CHOICES_FLAG)?.fields;
  return Array.isArray(fields) ? fields : [];
}

export function ownValues(item) {
  return item.getFlag(MODULE_ID, CHOICES_FLAG)?.values ?? {};
}

export function disciplineChoices(item) {
  const choices = item.getFlag(MODULE_ID, DISCIPLINES_FLAG)?.choice;
  if (!Array.isArray(choices)) return [];
  return choices.filter((choice) => choice && typeof choice === "object").map((choice) => ({
    count: Math.max(1, Math.floor(Number(choice.count)) || 1),
    options: choice.options ?? [],
    alignment: choice.alignment ?? "",
    ...(choice.trade && { trade: true }),
    ...(choice.all && { all: true })
  }));
}

export function hasChoices(item) {
  return item.type === FEATURE_TYPE && (choiceFields(item).length > 0 || disciplineChoices(item).length > 0);
}

export function isPicked(item) {
  return !!foundry.utils.getProperty(item, PICK_FLAG);
}

export function pickParent(item) {
  return item.actor?.items.get(foundry.utils.getProperty(item, PICK_FLAG)?.parent) ?? null;
}

export function classFeatures(cls) {
  return (cls?.actor?.itemTypes.feat ?? []).filter((item) => item.system.class === cls.system.tag);
}

export function choiceValues(item, cls) {
  const shared = Object.assign({}, ...classFeatures(cls).filter(hasChoices).map(ownValues));
  for (const { key } of choiceFields(item)) delete shared[key];
  return { ...shared, ...ownValues(item) };
}

export function fieldSlots(field, cls) {
  if (!field.levels) return field.count ?? 1;
  const level = Number(cls?.system.level) || 0;
  return field.levels.filter((needed) => needed <= level).length;
}

export function choiceApplies(choice, alignment) {
  return !choice.alignment || !!CHOICE_ALIGNMENTS[choice.alignment]?.includes(alignment);
}

function optionsFor(choices, condition) {
  return choices.filter((choice) => choice.alignment === condition).flatMap((choice) => choice.options);
}

export function barredDisciplines(choices, choice, alignment) {
  if (choice.options.length || choice.trade) return [];
  return AXES.filter(({ neutral }) => CHOICE_ALIGNMENTS[neutral].includes(alignment)).flatMap(({ ends }) => ends.flatMap((end) => optionsFor(choices, end)));
}

export function opposedDisciplines(choices, discipline) {
  return AXES.flatMap(({ ends: [first, second] }) => {
    const sides = [optionsFor(choices, first), optionsFor(choices, second)];
    if (sides[0].includes(discipline)) return sides[1];
    return sides[1].includes(discipline) ? sides[0] : [];
  });
}

function chosenDisciplines(item) {
  const { [DEITY_VALUE]: alignment = "", [DISCIPLINE_VALUES]: chosen = {} } = ownValues(item);
  const choices = disciplineChoices(item);
  return choices.flatMap((choice, index) => {
    if (choice.trade || !choiceApplies(choice, alignment)) return [];
    if (choice.all) return choice.options;
    const barred = barredDisciplines(choices, choice, alignment);
    return Array.from({ length: choice.count }, (_, slot) => chosen[index]?.[slot])
      .filter((id) => id && (!choice.options.length || choice.options.includes(id)) && !barred.includes(id));
  });
}

export function tradedDisciplines(item) {
  const chosen = ownValues(item)[DISCIPLINE_VALUES] ?? {};
  return disciplineChoices(item).flatMap((choice, index) => {
    if (!choice.trade) return [];
    return Array.from({ length: choice.count }, (_, slot) => chosen[index]?.[slot]).filter((id) => id && (!choice.options.length || choice.options.includes(id)));
  });
}

export function featureDisciplines(item) {
  return [...(item.getFlag(MODULE_ID, DISCIPLINES_FLAG)?.list ?? []), ...chosenDisciplines(item)];
}
