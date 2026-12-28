import { USE_STANCES, setting } from "../settings.mjs";
import { MODULE_ID } from "../InitiatorItems/data.mjs";
import { MANEUVER_TYPE } from "../ManeuverItems/data.mjs";

const SECTION_ID = `${MODULE_ID}-maneuver`;

export function registerCombatSection() {
  pf1.config.sheetSections.combat[SECTION_ID] = {
    label: "MERRITT_POW.ActorTab.CombatSection",
    filters: [{ type: MANEUVER_TYPE }],
    sort: 8_500
  };
  Hooks.on("renderCharacterSheetPF", markCombatSection);
  Hooks.on("renderNPCSheetPF", markCombatSection);
}

function availableNow(item) {
  const initiator = item?.$meta.initiator;
  if (!initiator?.system.settings.showInCombat) return false;
  if (item.system.subType === "stance") {
    return setting(USE_STANCES) && initiator._source.system.maneuvers.activeStance !== item.id;
  }
  return initiator.system.canInitiate(item.id);
}

function addUseControl(row, play) {
  const holder = row.querySelector(".item-actions .item-action");
  if (!holder || holder.querySelector(".roll")) return;
  const control = document.createElement("a");
  control.className = `item-control item-action action roll${play ? "" : " disabled"}`;
  if (play) control.dataset.action = "useItem";
  control.dataset.tooltip = "PF1.Use.Item.attack";
  control.innerHTML = `<i class="fa-solid fa-dice-d20" inert></i>`;
  holder.append(control);
}

function markCombatSection(sheet, element) {
  const list = element.querySelector(`.tab.combat .item-list[data-list="${SECTION_ID}"]`);
  if (!list) return;
  for (const row of list.querySelectorAll(".item[data-item-id]")) {
    const item = sheet.actor.items.get(row.dataset.itemId);
    if (!availableNow(item)) row.remove();
    else if (!item.actions.size) addUseControl(row, sheet.isPlay);
  }
  if (!list.querySelector(".item[data-item-id]")) list.remove();
}
