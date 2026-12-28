import { DISCIPLINES, DISCIPLINES_MENU, MODULE_ID, setting } from "../settings.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

function uniqueId(name, taken) {
  const base = String(name ?? "").slugify({ strict: true }) || "discipline";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

export class DisciplinesConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-disciplines`,
    tag: "form",
    classes: ["merritt-pow", "disciplines-config"],
    window: { title: "MERRITT_POW.Disciplines.Title", resizable: true },
    position: { width: 820, height: 620 },
    form: { handler: DisciplinesConfig.onChangeForm, submitOnChange: true, closeOnSubmit: false },
    actions: {
      selectDiscipline: DisciplinesConfig.onSelectDiscipline,
      addDiscipline: DisciplinesConfig.onAddDiscipline,
      removeDiscipline: DisciplinesConfig.onRemoveDiscipline,
      save: DisciplinesConfig.onSave
    }
  };

  static PARTS = {
    form: { template: `modules/${MODULE_ID}/templates/disciplines-config.hbs` },
    footer: { template: "templates/generic/form-footer.hbs" }
  };

  #rows = null;
  #selected = 0;

  get #current() {
    return this.#rows?.[this.#selected] ?? null;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    this.#rows ??= foundry.utils.deepClone(setting(DISCIPLINES) ?? []);
    if (this.#selected >= this.#rows.length) this.#selected = Math.max(this.#rows.length - 1, 0);
    const skills = await pf1.utils.packs.generateSkillCache();
    const current = this.#current;
    return Object.assign(context, {
      rows: this.#rows.map((row, index) => ({
        index,
        name: row.name || game.i18n.localize("MERRITT_POW.Disciplines.Unnamed"),
        selected: index === this.#selected
      })),
      current,
      weaponGroups: pf1.config.weaponGroups,
      skills: Object.fromEntries(
        Object.entries(skills ?? {})
          .map(([id, skill]) => [id, skill.fullName ?? skill.label])
          .sort(([, a], [, b]) => a.localeCompare(b))
      ),
      buttons: [{ type: "button", action: "save", icon: "fa-solid fa-save", label: "SETTINGS.Save" }]
    });
  }

  #capture() {
    const current = this.#current;
    if (!current || !this.form) return;
    const data = new foundry.applications.ux.FormDataExtended(this.form).object;
    if ("name" in data) current.name = String(data.name ?? "");
    if ("weaponGroups" in data) current.weaponGroups = [...(data.weaponGroups ?? [])];
    if ("skill" in data) current.skill = String(data.skill ?? "");
    if ("description" in data) current.description = String(data.description ?? "");
  }

  static onChangeForm(event) {
    this.#capture();
    if (event.target?.name !== "name") return;
    const label = this.element.querySelector(`[data-action="selectDiscipline"][data-index="${this.#selected}"]`);
    if (label) label.textContent = this.#current.name || game.i18n.localize("MERRITT_POW.Disciplines.Unnamed");
  }

  static onSelectDiscipline(event, target) {
    this.#capture();
    this.#selected = Number(target.dataset.index);
    this.render();
  }

  static onAddDiscipline() {
    this.#capture();
    this.#rows.push({ id: "", name: "", weaponGroups: [], skill: "", description: "" });
    this.#selected = this.#rows.length - 1;
    this.render();
  }

  static onRemoveDiscipline() {
    this.#capture();
    this.#rows.splice(this.#selected, 1);
    this.render();
  }

  static async onSave() {
    this.#capture();
    const taken = new Set(this.#rows.map((row) => row.id).filter(Boolean));
    for (const row of this.#rows) {
      row.name = row.name.trim();
      if (!row.id) row.id = uniqueId(row.name, taken);
    }
    await game.settings.set(MODULE_ID, DISCIPLINES, this.#rows);
    await this.close();
  }
}

export function registerDisciplinesMenu() {
  game.settings.registerMenu(MODULE_ID, DISCIPLINES_MENU, {
    name: "MERRITT_POW.Disciplines.Title",
    label: "MERRITT_POW.Disciplines.Label",
    hint: "MERRITT_POW.Disciplines.Hint",
    icon: "fa-solid fa-swords",
    type: DisciplinesConfig,
    restricted: true
  });
}
