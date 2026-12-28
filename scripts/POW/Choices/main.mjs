import { MODULE_ID } from "../settings.mjs";
import { ChoiceBox } from "./box.mjs";
import { CHOICES_FLAG, choiceFields, featureDisciplines, hasChoices, ownValues, pickParent } from "./data.mjs";

const boxes = new Map();

export function openChoices(item) {
  if (!item?.actor || !hasChoices(item)) return null;
  let box = boxes.get(item.uuid);
  if (!box) {
    box = new ChoiceBox({ item, id: `${MODULE_ID}-choices-${item.uuid.replaceAll(".", "-")}` });
    boxes.set(item.uuid, box);
  }
  return box.render({ force: true });
}

function refreshBoxes(item) {
  for (const box of boxes.values()) {
    if (box.rendered && box.item.actor === item.actor) box.render();
  }
}

function inheritedValue({ kind }, parent) {
  if (kind === "initiator") return parent.$meta.initiator?.id;
  if (kind !== "discipline") return null;
  const source = choiceFields(parent).find((field) => field.kind === "availableDisciplines");
  return source ? Object.values(ownValues(parent)[source.key] ?? {}).find(Boolean) : null;
}

function inheritValues(item) {
  const parent = pickParent(item);
  if (!parent) return;
  const stored = ownValues(item);
  const values = Object.fromEntries(choiceFields(item).filter(({ key }) => !stored[key]).map((field) => [field.key, inheritedValue(field, parent)]).filter(([, value]) => value));
  if (!foundry.utils.isEmpty(values)) item.update({ flags: { [MODULE_ID]: { [CHOICES_FLAG]: { values } } } });
}

function onUpdateItem(item) {
  refreshBoxes(item);
  if (!item.actor || item.type !== "feat" || (!hasChoices(item) && !featureDisciplines(item).length)) return;
  const { initiator } = item.$meta;
  if (initiator?.sheet.rendered) initiator.sheet.render();
}

function onCreateItem(item, options, userId) {
  if (!item.actor) return;
  if (userId === game.user.id && hasChoices(item)) inheritValues(item);
  refreshBoxes(item);
}

function onDeleteItem(item) {
  const box = boxes.get(item.uuid);
  if (box) {
    boxes.delete(item.uuid);
    box.close();
  }
  refreshBoxes(item);
}

export function registerChoices() {
  const module = game.modules.get(MODULE_ID);
  module.api = { ...module.api, openChoices };
  Hooks.on("createItem", onCreateItem);
  Hooks.on("updateItem", onUpdateItem);
  Hooks.on("deleteItem", onDeleteItem);
}
