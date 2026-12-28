import { MODULE_ID } from "../InitiatorItems/data.mjs";
import { MANEUVER_TYPE, createManeuverData } from "./data.mjs";
import { createManeuverSheet } from "./sheet.mjs";

export function registerManeuverItemType() {
  CONFIG.Item.dataModels[MANEUVER_TYPE] = createManeuverData();
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Item, MODULE_ID, createManeuverSheet(), {
    types: [MANEUVER_TYPE],
    makeDefault: true
  });
}
