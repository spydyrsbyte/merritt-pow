import { ALLOWED_SOURCEBOOKS, DISCIPLINES, MODULE_ID, USE_STANCES, setting } from "../settings.mjs";
import { MANEUVER_TYPE } from "../ManeuverItems/data.mjs";
import { maneuverKindLabel, maneuverKinds } from "../ManeuverKinds/main.mjs";

export const BROWSER_ID = "maneuvers";
const INDEX_FIELDS = ["system.description.summary", "system.prerequisite"];
const ENTRY_TEMPLATE = `modules/${MODULE_ID}/templates/browser-entries.hbs`;
const RESULTS_TEMPLATE = `modules/${MODULE_ID}/templates/browser-results.hbs`;

function disciplineNames() {
  return new Map((setting(DISCIPLINES) ?? []).map((discipline) => [discipline.id, discipline.name]));
}

function requiresText(count) {
  return count ? String(count) : game.i18n.localize("MERRITT_POW.Browser.RequiresNone");
}

function sortedChoices(choices, compare) {
  return new foundry.utils.Collection([...choices].sort(compare).map((choice) => [String(choice.key), choice]));
}

function createManeuverBrowser() {
  const { CompendiumBrowser, filters } = pf1.applications.compendiumBrowser;
  const { CheckboxFilter } = filters;
  const byLabel = (a, b) => pf1.utils.i18n.sortCollator.compare(a.label, b.label);

  class DisciplineFilter extends CheckboxFilter {
    static id = "discipline";
    static label = "MERRITT_POW.Maneuver.Discipline";
    static type = MANEUVER_TYPE;
    static indexField = "system.discipline";

    prepareChoices() {
      super.prepareChoices();
      const names = disciplineNames();
      for (const choice of this.choices) choice.label = names.get(choice.key) ?? choice.key;
      this.choices = sortedChoices(this.choices, byLabel);
    }
  }

  class LevelFilter extends CheckboxFilter {
    static id = "level";
    static label = "MERRITT_POW.Maneuver.Level";
    static type = MANEUVER_TYPE;
    static indexField = "system.level";
    static autoSort = false;

    prepareChoices() {
      super.prepareChoices();
      this.choices = sortedChoices(this.choices, (a, b) => a.key - b.key);
    }
  }

  class KindFilter extends CheckboxFilter {
    static id = "type";
    static label = "MERRITT_POW.ActorTab.Kind";
    static type = MANEUVER_TYPE;
    static indexField = "system.subType";
    static autoSort = false;

    prepareChoices() {
      this.choices = new foundry.utils.Collection(maneuverKinds().filter((kind) => kind !== "stance" || setting(USE_STANCES)).map((kind) => [
        kind,
        { key: kind, label: maneuverKindLabel(kind) }
      ]));
    }
  }

  return class ManeuverBrowser extends CompendiumBrowser {
    static typeName = "MERRITT_POW.Browser.Title";
    static ENTRY_TEMPLATE = ENTRY_TEMPLATE;
    static PARTS = {
      ...super.PARTS,
      results: { ...super.PARTS.results, template: RESULTS_TEMPLATE, templates: [ENTRY_TEMPLATE] }
    };
    static icon = "fa-solid fa-swords";
    static filterClasses = [
      filters.common.PackFilter,
      DisciplineFilter,
      LevelFilter,
      KindFilter,
      filters.common.SourceFilter,
      filters.common.TagFilter
    ];

    static sortOrders = {
      ...super.sortOrders,
      level: { property: "system.level", label: "MERRITT_POW.Maneuver.Level", numeric: true }
    };

    static _prepareIndexing() {
      super._prepareIndexing();
      for (const field of INDEX_FIELDS) {
        if (!CONFIG.Item.compendiumIndexFields.includes(field)) CONFIG.Item.compendiumIndexFields.push(field);
      }
    }

    static _mapEntry(entry, pack) {
      const result = super._mapEntry(entry, pack);
      const system = result.system ?? {};
      const discipline = disciplineNames().get(system.discipline) ?? system.discipline ?? "";
      result.__maneuver = {
        level: system.level,
        discipline,
        kind: system.subType ? maneuverKindLabel(system.subType) : "",
        requires: requiresText(system.prerequisite ?? 0)
      };
      return result;
    }

    _filterEntry(entry, pack) {
      if (!super._filterEntry(entry, pack)) return false;
      return setting(USE_STANCES) || entry.system?.subType !== "stance";
    }

    isPackIncluded(pack) {
      if (!super.isPackIncluded(pack)) return false;
      return (setting(ALLOWED_SOURCEBOOKS) ?? []).includes(pack.collection);
    }
  };
}

function onSettingChange(document) {
  if (document.key === `${MODULE_ID}.${USE_STANCES}`) resetManeuverBrowser();
}

export function registerManeuverBrowser() {
  pf1.applications.compendiumBrowser.CompendiumBrowser.BROWSERS[BROWSER_ID] = createManeuverBrowser();
  Hooks.on("createSetting", onSettingChange);
  Hooks.on("updateSetting", onSettingChange);
}

export function resetManeuverBrowser() {
  const compendiums = pf1.applications.compendiums;
  const browser = compendiums?.[BROWSER_ID];
  if (!browser) return;
  browser.close();
  compendiums[BROWSER_ID] = new browser.constructor();
}

export function browseFilters({ levels, kinds, disciplines }) {
  return [
    levels?.length && `level=${levels.join(",")}`,
    kinds?.length && `type=${kinds.join(",")}`,
    disciplines?.length && `discipline=${disciplines.join(",")}`
  ].filter(Boolean).join(";");
}
