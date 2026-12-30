import { ITEM_TYPE, MANEUVER_LEVELS, MODULE_ID } from "../InitiatorItems/data.mjs";
import { MANEUVER_BASE_DC, USE_STANCES, setting } from "../settings.mjs";
import { PAID_CONFIG_KEY, PAYMENT_CONFIG_KEY, STRIKE_WEAPONS, ridesOnWeapon, useStrike } from "../Strikes/main.mjs";
import { EFFECT_TARGETS } from "../ManeuverEffects/main.mjs";
import { recordInitiation } from "../Animus/main.mjs";
import { chooseManeuvers } from "../ManeuverChoice/main.mjs";
import { DEFAULT_MANEUVER_KIND } from "../ManeuverKinds/main.mjs";

export const MANEUVER_TYPE = `${MODULE_ID}.maneuver`;

export function createManeuverData() {
  const { ActionItemModel } = pf1.models.item.abstract;

  return class ManeuverData extends ActionItemModel {
    static metadata = Object.freeze({
      ...super.metadata,
      type: MANEUVER_TYPE,
      label: `TYPES.Item.${MANEUVER_TYPE}`
    });

    static defineSchema() {
      const fields = foundry.data.fields;
      return {
        ...super.defineSchema({ subType: DEFAULT_MANEUVER_KIND }),
        discipline: new fields.StringField({ required: true, blank: true, initial: "" }),
        level: new fields.NumberField({
          required: true,
          nullable: false,
          integer: true,
          min: MANEUVER_LEVELS[0],
          max: MANEUVER_LEVELS.at(-1),
          initial: 1
        }),
        prerequisite: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
        descriptors: new fields.SetField(new fields.StringField({ required: true, blank: false })),
        strike: new fields.SchemaField({
          weapon: new fields.StringField({ required: true, blank: true, initial: "", choices: STRIKE_WEAPONS }),
          attackBonus: new pf1.models.fields.FormulaField(),
          damage: new pf1.models.fields.FormulaField(),
          damageTypes: new fields.SetField(new fields.StringField({ required: true, blank: false })),
          activation: new fields.StringField({ required: true, blank: false, initial: "standard" }),
          attacks: new pf1.models.fields.FormulaField(),
          fullAttack: new fields.BooleanField({ initial: false }),
          sameBonus: new fields.BooleanField({ initial: false }),
          multiplier: new pf1.models.fields.FormulaField(),
          replacesDamage: new fields.BooleanField({ initial: false }),
          touch: new fields.BooleanField({ initial: false }),
          skill: new fields.StringField({ required: true, blank: true, initial: "" }),
          save: new fields.SchemaField({
            type: new fields.StringField({ required: true, blank: true, initial: "" }),
            dc: new pf1.models.fields.FormulaField(),
            description: new fields.StringField({ required: true, blank: true, initial: "" })
          })
        }),
        check: new fields.SchemaField({
          skill: new fields.StringField({ required: true, blank: true, initial: "" }),
          bonus: new pf1.models.fields.FormulaField()
        }),
        effects: new fields.TypedObjectField(new fields.SchemaField({
          name: new fields.StringField({ required: true, blank: true, initial: "" }),
          to: new fields.StringField({ required: true, blank: false, initial: "self", choices: EFFECT_TARGETS }),
          feet: new pf1.models.fields.FormulaField(),
          auto: new fields.BooleanField({ initial: false }),
          healing: new pf1.models.fields.FormulaField(),
          temporary: new pf1.models.fields.FormulaField(),
          buff: new fields.ObjectField()
        })),
        animus: new fields.SchemaField({
          minPoints: new fields.NumberField({ required: true, nullable: false, integer: true, min: 1, initial: 1 }),
          maxPoints: new pf1.models.fields.FormulaField(),
          damage: new pf1.models.fields.FormulaField(),
          dc: new pf1.models.fields.FormulaField()
        })
      };
    }

    getDefaultChargeFormula() {
      return "0";
    }

    async use({ actionId, ...options } = {}) {
      const item = this.parent;
      const initiator = item.$meta.initiator;
      if (!initiator) {
        ui.notifications.warn("MERRITT_POW.ActorTab.NotKnown", { localize: true });
        return null;
      }
      const lists = initiator._source.system.maneuvers;
      if (this.subType === "stance") {
        if (!setting(USE_STANCES)) {
          ui.notifications.warn("MERRITT_POW.ActorTab.NoStances", { localize: true });
          return null;
        }
        if (lists.activeStance !== item.id) await initiator.update({ "system.maneuvers.activeStance": item.id });
        await recordInitiation(item);
        return item.actions.size ? this.#useAction(actionId, options) : null;
      }
      const blocked = !initiator.system.isReadied(item.id) ? "NotReadied"
        : initiator.system.expendedIds.includes(item.id) ? "AlreadyExpended"
          : !initiator.system.canUse(item.id) ? "NotGranted"
            : null;
      const payments = blocked ? initiator.system.payments(item.id) : [];
      if (blocked && !payments.length) {
        ui.notifications.warn(`MERRITT_POW.ActorTab.${blocked}`, { localize: true });
        return null;
      }
      const payment = blocked ? await chooseManeuvers({
        title: game.i18n.format("MERRITT_POW.Payment.Title", { name: item.name }),
        confirm: "MERRITT_POW.Payment.Initiate",
        choices: [{ name: "expended", label: "MERRITT_POW.Payment.Expend", items: payments }]
      }) : { expended: item.id };
      if (!payment) return null;
      const checked = await this.#rollCheck();
      if (checked === false) return null;
      const expend = () => initiator.update({ "system.maneuvers.expended": [...new Set([...initiator._source.system.maneuvers.expended, payment.expended])] });
      if (ridesOnWeapon(item)) {
        if (checked) await expend();
        return useStrike(item, { ...options, ...(checked ? { [PAID_CONFIG_KEY]: item.id } : blocked && { [PAYMENT_CONFIG_KEY]: payment.expended }) });
      }
      const used = await this.#useAction(actionId, options);
      if (!used) return used;
      await expend();
      await recordInitiation(item);
      return used;
    }

    async #rollCheck() {
      const { skill, bonus } = this.check;
      if (!skill) return null;
      const item = this.parent;
      if (!item.actor.getSkillInfo(skill)) return null;
      const total = bonus ? Roll.defaultImplementation.safeRollSync(bonus, item.getRollData())?.total ?? 0 : 0;
      return !!(await item.actor.rollSkill(skill, { ...(total && { bonus: String(total) }) }));
    }

    async #useAction(actionId, options) {
      const item = this.parent;
      if (!item.actions.size) return this.displayCard(undefined, { token: options.token });
      let action;
      if (actionId) action = item.actions.get(actionId);
      else if (item.actions.size > 1 && options.skipDialog !== true) {
        const chosen = await pf1.applications.ActionSelector.open({ document: item });
        if (!chosen) return null;
        action = item.actions.get(chosen);
      }
      else action = item.defaultAction;
      if (!action) {
        ui.notifications.error("PF1.Warning.NoActionInItem", { format: { item: item.name, action: actionId ?? _loc("PF1.NonApplicable") } });
        return null;
      }
      return action.use(options);
    }

    getRollData(options = {}) {
      const result = super.getRollData(options);
      const initiator = this.parent?.$meta?.initiator;
      if (!initiator) return result;
      result.initiator = { level: initiator.system.settings.level, mod: initiator.system.settings.modifier.value };
      result.initiator.dc = Roll.defaultImplementation.safeRollSync(setting(MANEUVER_BASE_DC), result)?.total ?? 0;
      result.initiator.dc += initiator.system.dcBonus(this.parent);
      return result;
    }

    get isActive() {
      const item = this.parent;
      if (this.subType !== "stance" || !item?.actor) return false;
      return item.actor.items.some((other) => other.type === ITEM_TYPE && other._source.system.maneuvers?.activeStance === item.id);
    }
  };
}
