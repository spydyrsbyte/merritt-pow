import { ALLOW_ZERO_LEVEL_INITIATORS, USE_STANCES, setting } from "../settings.mjs";
import { createInitiator } from "../ClassInitiator/main.mjs";
import { ACCESS_TYPES, ANIMUS_SOURCES, CLASS_FLAG, CLASS_LEVELS, DEFAULT_LEVEL_FORMULA, ITEM_TYPE, MODULE_ID, classFlag } from "../InitiatorItems/data.mjs";
import { injectTab } from "../sheet-tab.mjs";

const TAB_ID = MODULE_ID;
const TEMPLATE = `modules/${MODULE_ID}/templates/class-tab.hbs`;

export function registerClassTab() {
  Hooks.on("renderClassSheetPF", injectClassTab);
}

function classTabContext(sheet) {
  const flag = classFlag(sheet.item);
  const actor = sheet.item.actor;
  const base = `flags.${MODULE_ID}.${CLASS_FLAG}`;
  const levels = CLASS_LEVELS.filter((level) => level > 0 || setting(ALLOW_ZERO_LEVEL_INITIATORS));
  const initiators = (actor?.items ?? []).filter((item) => item.type === ITEM_TYPE);
  return {
    base,
    link: flag.link ?? "",
    onActor: !!actor,
    hasInitiators: initiators.length > 0,
    initiators: Object.fromEntries(initiators.map((item) => [item.id, item.name])),
    abilities: pf1.config.abilities,
    modifier: flag.modifier ?? "",
    accessTypes: Object.fromEntries(ACCESS_TYPES.map((type) => [type, `MERRITT_POW.Initiator.AccessTypes.${type}`])),
    access: flag.access ?? "",
    animusSources: Object.fromEntries(ANIMUS_SOURCES.map((source) => [source, `MERRITT_POW.Animus.Sources.${source}`])),
    animus: flag.animus ?? "",
    levelFormula: flag.level?.value ?? "",
    defaultFormula: DEFAULT_LEVEL_FORMULA,
    useStances: setting(USE_STANCES),
    rows: levels.map((level) => {
      const maneuvers = flag.level?.delta?.[level]?.maneuvers ?? {};
      return {
        level,
        path: `${base}.level.delta.${level}.maneuvers`,
        stances: maneuvers.stances ?? "",
        known: maneuvers.known ?? "",
        readied: maneuvers.readied ?? "",
        grantedInitial: maneuvers.granted?.initial ?? "",
        grantedTotal: maneuvers.granted?.total ?? ""
      };
    })
  };
}

function injectClassTab(sheet, element) {
  return injectTab(sheet, element, {
    id: TAB_ID,
    label: "MERRITT_POW.ClassTab.Label",
    template: TEMPLATE,
    context: () => classTabContext(sheet),
    onRender: (section, editable) => {
      if (editable) attachListeners(sheet, section);
      else for (const input of section.querySelectorAll("input, select, multi-select, button")) input.disabled = true;
    }
  });
}

function attachListeners(sheet, section) {
  const item = sheet.item;
  for (const button of section.querySelectorAll("[data-pow-create]")) {
    button.addEventListener("click", async () => {
      button.disabled = true;
      await createInitiator(item);
    });
  }
}
