import { ALLOWED_SOURCEBOOKS, MODULE_ID, SOURCEBOOKS_MENU, setting } from "../settings.mjs";
import { importPackDisciplines, packDisciplines } from "../Disciplines/import.mjs";
import { resetManeuverBrowser } from "../ManeuverBrowser/main.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const LIBRARY_ID = `${MODULE_ID}-library`;
const DEFAULT_SOURCEBOOKS = [`${LIBRARY_ID}.path-of-war`, `${LIBRARY_ID}.path-of-war-expanded`];

function sourcebookPacks() {
  return game.packs
    .filter((pack) => packDisciplines(pack).length)
    .sort((a, b) => a.metadata.packageName.localeCompare(b.metadata.packageName) || a.metadata.label.localeCompare(b.metadata.label));
}

export class SourcebooksConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-sourcebooks`,
    tag: "form",
    classes: ["merritt-pow", "sourcebooks-config"],
    window: { title: "MERRITT_POW.Sourcebooks.Title", resizable: true },
    position: { width: 560, height: "auto" },
    form: { handler: SourcebooksConfig.onSubmit, closeOnSubmit: true }
  };

  static PARTS = {
    form: { template: `modules/${MODULE_ID}/templates/sourcebooks-config.hbs` },
    footer: { template: "templates/generic/form-footer.hbs" }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const allowed = new Set(setting(ALLOWED_SOURCEBOOKS) ?? []);
    return Object.assign(context, {
      packs: sourcebookPacks().map((pack) => ({
        id: pack.collection,
        label: pack.metadata.label,
        packageTitle: game.modules.get(pack.metadata.packageName)?.title ?? pack.metadata.packageName,
        disciplines: packDisciplines(pack).map((discipline) => discipline.name).join(", "),
        allowed: allowed.has(pack.collection)
      })),
      buttons: [{ type: "submit", icon: "fa-solid fa-save", label: "SETTINGS.Save" }]
    });
  }

  static async onSubmit(event, form) {
    const chosen = [...form.querySelectorAll("input[data-pack]:checked")].map((input) => input.dataset.pack);
    await game.settings.set(MODULE_ID, ALLOWED_SOURCEBOOKS, chosen);
  }
}

function currentPackId(id) {
  if (game.packs.has(id) || !id.startsWith(`${MODULE_ID}.`)) return id;
  const moved = `${LIBRARY_ID}${id.slice(MODULE_ID.length)}`;
  return game.packs.has(moved) ? moved : id;
}

export async function importSourcebooks() {
  if (!game.users.activeGM?.isSelf) return;
  const allowed = setting(ALLOWED_SOURCEBOOKS) ?? [];
  const current = [...new Set(allowed.map(currentPackId))];
  if (foundry.utils.equals(current, allowed)) return importPackDisciplines();
  await game.settings.set(MODULE_ID, ALLOWED_SOURCEBOOKS, current);
}

export function registerSourcebooks() {
  const fields = foundry.data.fields;
  game.settings.register(MODULE_ID, ALLOWED_SOURCEBOOKS, {
    scope: "world",
    config: false,
    type: new fields.ArrayField(new fields.StringField({ required: true, blank: false })),
    default: DEFAULT_SOURCEBOOKS,
    onChange: () => {
      resetManeuverBrowser();
      return importPackDisciplines();
    }
  });
  game.settings.registerMenu(MODULE_ID, SOURCEBOOKS_MENU, {
    name: "MERRITT_POW.Sourcebooks.Title",
    label: "MERRITT_POW.Sourcebooks.Label",
    hint: "MERRITT_POW.Sourcebooks.Hint",
    icon: "fa-solid fa-books",
    type: SourcebooksConfig,
    restricted: true
  });
}
