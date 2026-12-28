import { ALLOW_ZERO_LEVEL_MANEUVERS, DISCIPLINES, USE_STANCES, setting } from "../settings.mjs";
import { disciplineLabel } from "../Disciplines/import.mjs";
import { MANEUVER_LEVELS, MODULE_ID } from "../InitiatorItems/data.mjs";
import { maneuverKindLabel, maneuverKinds } from "../ManeuverKinds/main.mjs";
import { STRIKE_WEAPONS } from "../Strikes/main.mjs";
import { ACTIVE_ELEMENT_TYPE } from "../Animus/main.mjs";
import { EFFECT_TARGETS } from "../ManeuverEffects/main.mjs";
import { addEffect, editEffect, removeEffect } from "./effects.mjs";

const PF1_ITEMS = "systems/pf1/templates/items";

function splitList(text) {
  return String(text ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
}

function damageTypeChoices() {
  const types = pf1.registry.damageTypes.map((type) => [type.id, type.name]);
  return Object.fromEntries([[ACTIVE_ELEMENT_TYPE, game.i18n.localize("MERRITT_POW.Element.DamageType")], ...types]);
}

function skillChoices() {
  const skills = Object.entries(pf1.utils.packs.skills ?? {}).filter(([, skill]) => !skill.subskills);
  return Object.fromEntries(skills.map(([id, skill]) => [id, skill.fullName ?? skill.label]).sort(([, first], [, second]) => first.localeCompare(second, game.i18n.lang)));
}

export function createManeuverSheet() {
  const { ActionItemSheetPF } = pf1.applications.item.abstract;

  return class ManeuverSheet extends ActionItemSheetPF {
    static DEFAULT_OPTIONS = {
      classes: ["merritt-pow-maneuver"],
      window: { icon: "fa-solid fa-hand-fist" },
      actions: {
        addManeuverEffect: ManeuverSheet.#onAddEffect,
        editManeuverEffect: ManeuverSheet.#onEditEffect,
        removeManeuverEffect: ManeuverSheet.#onRemoveEffect
      }
    };

    static PARTS = {
      ...super.PARTS,
      header: {
        template: `modules/${MODULE_ID}/templates/maneuver-header.hbs`,
        templates: [
          "systems/pf1/templates/internal/header-notifications.hbs",
          "systems/pf1/templates/internal/content-source-view.hbs",
          `${PF1_ITEMS}/parts/item-summary.hbs`
        ]
      },
      sidebar: {
        template: `modules/${MODULE_ID}/templates/maneuver-sidebar.hbs`,
        templates: [...super.PARTS.sidebar.templates]
      },
      description: {
        ...super.PARTS.description,
        template: `${PF1_ITEMS}/tabs/immaterial-description.hbs`,
        templates: [`${PF1_ITEMS}/parts/item-instructions.hbs`]
      },
      details: {
        template: `modules/${MODULE_ID}/templates/maneuver-details.hbs`,
        templates: [
          `${PF1_ITEMS}/parts/item-actions.hbs`,
          `${PF1_ITEMS}/parts/item-action-summary.hbs`,
          `${PF1_ITEMS}/parts/item-notes.hbs`,
          `${PF1_ITEMS}/parts/item-tags.hbs`,
          `${PF1_ITEMS}/parts/item-tag.hbs`
        ],
        scrollable: [""]
      }
    };

    async _prepareContext(options) {
      const context = await super._prepareContext(options);
      const system = this.item.system;
      const levels = MANEUVER_LEVELS.filter((level) => level > 0 || level === system.level || setting(ALLOW_ZERO_LEVEL_MANEUVERS));
      const levelLabel = (level) => game.i18n.format("MERRITT_POW.Initiator.ManeuverLevel", { level });
      const disciplines = Object.fromEntries((setting(DISCIPLINES) ?? []).map((discipline) => [discipline.id, discipline.name || discipline.id]));
      if (system.discipline && !(system.discipline in disciplines)) {
        disciplines[system.discipline] = disciplineLabel(system.discipline);
      }
      return Object.assign(context, {
        disciplines,
        disciplineLabel: disciplines[system.discipline] ?? "",
        maneuverKinds: Object.fromEntries(maneuverKinds()
          .filter((kind) => kind !== "stance" || setting(USE_STANCES) || system.subType === kind)
          .map((kind) => [kind, maneuverKindLabel(kind)])),
        maneuverKindLabel: maneuverKindLabel(system.subType),
        maneuverLevels: Object.fromEntries(levels.map((level) => [level, levelLabel(level)])),
        maneuverLevelLabel: levelLabel(system.level),
        descriptors: [...(system.descriptors?.base ?? [])].join(", "),
        usesWeapon: system.subType !== "stance",
        abilityActivationTypes: pf1.config.abilityActivationTypes,
        savingThrows: Object.fromEntries(Object.entries(pf1.config.savingThrows).map(([id, save]) => [id, save.label ?? save])),
        skills: skillChoices(),
        effectTargets: Object.fromEntries(EFFECT_TARGETS.map((target) => [target, `MERRITT_POW.Effect.Targets.${target}`])),
        maneuverEffects: Object.entries(system.effects ?? {}).map(([key, effect]) => ({ key, ...effect, near: effect.to === "allies" || effect.to === "others", img: effect.buff?.img ?? this.item.img })),
        strikeWeapons: Object.fromEntries(STRIKE_WEAPONS.map((weapon) => [weapon, `MERRITT_POW.Strike.Weapons.${weapon || "own"}`])),
        damageTypeChoices: damageTypeChoices(),
        strikeDamageTypes: [...(system.strike?.damageTypes ?? [])]
      });
    }

    static async #onAddEffect() {
      if (this.isEditable) await addEffect(this.item);
    }

    static #onEditEffect(event, target) {
      editEffect(this.item, target.closest("[data-effect]").dataset.effect, this.isEditable);
    }

    static async #onRemoveEffect(event, target) {
      if (this.isEditable) await removeEffect(this.item, target.closest("[data-effect]").dataset.effect);
    }

    _processFormData(event, form, formData) {
      const data = super._processFormData(event, form, formData);
      if (typeof data.system?.descriptors === "string") data.system.descriptors = splitList(data.system.descriptors);
      return data;
    }
  };
}
