import { MODULE_ID } from "../settings.mjs";
import { chooseUpdate } from "../Choices/action.mjs";
import { CHOICE_ALIGNMENTS, DISCIPLINES_FLAG, disciplineChoices } from "../Choices/data.mjs";
import { disciplineOptions } from "./import.mjs";

const TEMPLATE = `modules/${MODULE_ID}/templates/feature-disciplines.hbs`;
const LABEL = "MERRITT_POW.Initiator.Disciplines";
const ROW = "merritt-pow-disciplines-trait";
const renders = new WeakMap();

function sortedOptions(ids, chosen) {
  return Object.entries(disciplineOptions(ids)).map(([value, label]) => ({ value, label, selected: chosen.includes(value) }))
    .sort((a, b) => pf1.utils.i18n.sortCollator.compare(a.label, b.label));
}

function featureContext(item, editable) {
  const list = item.getFlag(MODULE_ID, DISCIPLINES_FLAG)?.list ?? [];
  const choices = disciplineChoices(item).map((choice) => {
    const options = sortedOptions(choice.options, choice.options);
    const chosen = options.filter(({ selected }) => selected).map(({ label }) => label).join(", ");
    return { ...choice, options, chosen, any: !choice.options.length };
  });
  return {
    row: ROW,
    label: LABEL,
    editable,
    options: sortedOptions(list, list),
    chosen: sortedOptions(list, list).filter(({ selected }) => selected),
    choices,
    alignments: Object.fromEntries(Object.keys(CHOICE_ALIGNMENTS).map((key) => [key, `MERRITT_POW.Disciplines.Alignments.${key}`]))
  };
}

function editDisciplines(item, choices) {
  const name = `flags.${MODULE_ID}.${DISCIPLINES_FLAG}.list`;
  const open = Object.values(item.apps).find((app) => app instanceof pf1.applications.TraitSelector && app.options.name === name);
  const selector = open ?? new pf1.applications.TraitSelector({
    document: item,
    name,
    title: game.i18n.localize(LABEL),
    subject: DISCIPLINES_FLAG,
    choices,
    hasCustom: false
  });
  selector.render({ force: true, focus: true });
}

function saveChoices(item, change, system = {}) {
  const choices = disciplineChoices(item);
  change(choices);
  return item.update({ system, flags: { [MODULE_ID]: { [DISCIPLINES_FLAG]: { choice: choices } } } });
}

function changeChoice(choice, input) {
  const { powField } = input.dataset;
  if (input.type === "checkbox") choice[powField] = input.checked;
  else choice[powField] = powField === "count" ? Math.max(1, Math.floor(Number(input.value)) || 1) : input.value;
}

function activateRow(row, item, { options }) {
  row.querySelector("[data-edit-disciplines]").addEventListener("click", () => editDisciplines(item, options));
  row.addEventListener("change", (event) => {
    event.stopPropagation();
    const index = event.target.closest("[data-pow-choice]")?.dataset.powChoice;
    const input = event.target.closest("[data-pow-field]");
    if (index && input) saveChoices(item, (choices) => changeChoice(choices[index], input));
  });
  row.querySelector("[data-pow-add-choice]").addEventListener("click", () => saveChoices(item, (choices) => choices.push({ count: 1, options: [], alignment: "" }), chooseUpdate(item)));
  for (const button of row.querySelectorAll("[data-pow-remove-choice]")) {
    button.addEventListener("click", () => saveChoices(item, (choices) => choices.splice(button.dataset.powRemoveChoice, 1)));
  }
}

async function injectDisciplines(sheet, element) {
  const item = sheet.item;
  const classSkills = element.querySelector('.tab[data-tab="changes"] .granted-traits .trait.class-skill');
  if (!classSkills || item.type !== "feat") return;
  const token = (renders.get(sheet) ?? 0) + 1;
  renders.set(sheet, token);
  const context = featureContext(item, sheet.isEditable);
  const html = await foundry.applications.handlebars.renderTemplate(TEMPLATE, context);
  if (renders.get(sheet) !== token || !classSkills.isConnected) return;
  classSkills.parentElement.querySelector(`.${ROW}`)?.remove();
  const holder = document.createElement("template");
  holder.innerHTML = html.trim();
  const row = holder.content.firstElementChild;
  if (sheet.isEditable) activateRow(row, item, context);
  classSkills.after(row);
}

export function registerFeatureDisciplines() {
  Hooks.on("renderItemSheetPF", injectDisciplines);
}
