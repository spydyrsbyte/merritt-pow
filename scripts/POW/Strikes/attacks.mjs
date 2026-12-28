import { chosenOptions, optionAttacks, optionMultiplier } from "../AttackOptions/main.mjs";
import { evaluate } from "../Features/main.mjs";
import { selectedStrike } from "./main.mjs";

function copyOf(attack, number) {
  return new pf1.components.AttackInstance(game.i18n.format("MERRITT_POW.Strike.AttackNumber", { number }), {
    bonuses: attack.bonuses.map(({ formula, flavor }) => ({ formula, flavor }))
  });
}

function arrangeAttacks(actionUse) {
  const { shared, action } = actionUse;
  const strike = selectedStrike(shared);
  const extra = chosenOptions(action, shared).reduce((sum, entry) => sum + optionAttacks(entry, action), 0);
  if (!strike && !extra) return;
  let count = extra;
  if (strike) {
    const { attacks, fullAttack, sameBonus } = strike.system.strike;
    const stated = attacks ? evaluate(attacks, strike.getRollData()) : 1;
    if (fullAttack) {
      shared.config.fullAttack = true;
      if (shared.attacks.length <= 1) {
        shared.attacks = action.getAttacks({ full: true, rollData: actionUse.rollData });
        actionUse._updateExtraAttacksFromConfig();
      }
    }
    else shared.attacks = shared.attacks.slice(0, 1);
    if (fullAttack && sameBonus && shared.attacks.length) shared.attacks = shared.attacks.map((attack, index) => index ? copyOf(shared.attacks[0], index + 1) : attack);
    count += Math.max(0, fullAttack ? (attacks ? stated : 0) : stated - 1);
  }
  const [first] = shared.attacks;
  if (!first) return;
  const added = Array.from({ length: count }, (_, index) => copyOf(first, shared.attacks.length + index + 1));
  shared.attacks.push(...added);
  actionUse._indexAttacks();
  actionUse._assignDefaultAmmo(shared.attacks.filter((attack) => !attack.hasAmmo));
}

function damageMultiplier(action, shared) {
  const formula = selectedStrike(shared)?.system.strike.multiplier;
  const stated = formula ? evaluate(formula, { ...action.getRollData(), critMult: Number(action.ability?.critMult) || 2 }) : 1;
  return Math.max(1, stated) + chosenOptions(action, shared).reduce((sum, entry) => sum + optionMultiplier(entry, action) - 1, 0);
}

async function strikeDamage(roll, action, options) {
  const { shared, critical, data } = options;
  if (!shared?.config || action.isHealing) return roll.call(action, options);
  const strike = selectedStrike(shared);
  if (strike?.system.strike.replacesDamage) {
    if (critical) return [];
    const flair = `[${pf1.utils.formula.safeFlair(strike.name)}]`;
    return (await roll.call(action, options)).filter((part) => part.formula.includes(flair));
  }
  const rolls = await roll.call(action, options);
  if (critical) return rolls;
  const { critCount } = data ?? {};
  for (let repeat = 1; repeat < damageMultiplier(action, shared); repeat++) {
    if (data) data.critCount = 1;
    rolls.push(...(await roll.call(action, { ...options, critical: true })).filter((part) => part.options.type !== "crit"));
    if (data) data.critCount = critCount;
  }
  return rolls;
}

export function registerStrikeAttacks() {
  const { rollDamage } = pf1.models.components.Action.prototype;
  pf1.models.components.Action.prototype.rollDamage = function (options = {}) {
    return strikeDamage(rollDamage, this, options);
  };
  const { prototype } = pf1.components.ActionUse;
  const select = prototype._applyAttackSelection;
  prototype._applyAttackSelection = function () {
    select.call(this);
    arrangeAttacks(this);
  };
}
