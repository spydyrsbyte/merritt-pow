import { ALLOW_ZERO_LEVEL_INITIATORS, NON_INITIATOR_MULTIPLIER, USE_STANCES, setting } from "../settings.mjs";
import { chooseExpended } from "../Recovery/dialog.mjs";
import { pickOnSheet } from "../Recovery/inline.mjs";
import { postRecovered } from "../Recovery/message.mjs";
import { DISCIPLINES_FLAG, featureDisciplines, isPicked, tradedDisciplines } from "../Choices/data.mjs";

export const MODULE_ID = "merritt-pow";
export const ITEM_TYPE = `${MODULE_ID}.initiator`;
export const MANEUVER_LEVELS = Array.from({ length: 10 }, (_, level) => level);
export const CLASS_LEVELS = Array.from({ length: 21 }, (_, level) => level);
export const DEFAULT_LEVEL_FORMULA = "@item.level";
export const CLASS_FLAG = "initiator";
export const ARCHETYPE_TYPE = "merritt-qol.archetype";
export const ACCESS_TYPES = ["readied", "granted"];
export const ANIMUS_SOURCES = ["none", "mystic", "tap"];
export const ELEMENTS = ["air", "earth", "fire", "water"];
const LINK_DISCIPLINES_HOOK = `${MODULE_ID}.linkDisciplines`;
const ASSOCIATE_WEAPONS_HOOK = `${MODULE_ID}.associateWeapons`;
const PAY_MANEUVER_HOOK = `${MODULE_ID}.payManeuver`;
const READY_MANEUVERS_HOOK = `${MODULE_ID}.readyManeuvers`;
const MANEUVER_TOTALS_HOOK = `${MODULE_ID}.maneuverTotals`;
const DRAW_MANEUVER_HOOK = `${MODULE_ID}.drawManeuver`;
const MANEUVER_DC_HOOK = `${MODULE_ID}.maneuverDC`;
const RECOVER_TEMPLATE = `modules/${MODULE_ID}/templates/recover-dialog.hbs`;

function idList() {
  const fields = foundry.data.fields;
  return new fields.ArrayField(new fields.StringField({ required: true, blank: false }));
}

function levelLists() {
  const fields = foundry.data.fields;
  return new fields.SchemaField(Object.fromEntries(MANEUVER_LEVELS.map((level) => [String(level), idList()])));
}

export const MANEUVER_PATHS = [
  ...MANEUVER_LEVELS.flatMap((level) => [`maneuvers.known.${level}`, `maneuvers.stances.${level}`]),
  "maneuvers.readied",
  "maneuvers.expended",
  "maneuvers.granted.current",
  "maneuvers.granted.initial"
];

export function isOwningPath(path) {
  return /^maneuvers\.(known|stances)\./.test(path);
}

export function maneuverPath(item) {
  const stance = item.system.subType === "stance";
  if (stance && !setting(USE_STANCES)) return null;
  return `maneuvers.${stance ? "stances" : "known"}.${item.system.level}`;
}

export function relistManeuver(initiator, item) {
  const source = initiator._source.system;
  const id = item.id;
  const listAt = (path) => foundry.utils.getProperty(source, path) ?? [];
  const holding = MANEUVER_PATHS.filter((path) => isOwningPath(path) && listAt(path).includes(id));
  const target = maneuverPath(item);
  if (!holding.length || (holding.length === 1 && holding[0] === target)) return null;
  if (!target) return stripManeuver(initiator, id);
  const without = (list) => list.filter((entry) => entry !== id);
  const update = {};
  for (const path of holding) update[`system.${path}`] = without(listAt(path));
  update[`system.${target}`] = [...(update[`system.${target}`] ?? listAt(target)), id];
  if (target.startsWith("maneuvers.stances.")) {
    for (const path of MANEUVER_PATHS.filter((path) => !isOwningPath(path))) update[`system.${path}`] = without(listAt(path));
  }
  else if (source.maneuvers.activeStance === id) {
    update["system.maneuvers.activeStance"] = "";
  }
  return initiator.update(update);
}

export function unreadyUpdate(lists, ids) {
  const drop = new Set(ids);
  const without = (list) => list.filter((entry) => !drop.has(entry));
  return {
    "system.maneuvers.readied": without(lists.readied),
    "system.maneuvers.expended": without(lists.expended),
    "system.maneuvers.granted.current": without(lists.granted.current),
    "system.maneuvers.granted.initial": without(lists.granted.initial)
  };
}

export function stripManeuver(initiator, id) {
  const source = initiator._source.system;
  const update = {};
  for (const path of MANEUVER_PATHS) {
    const list = foundry.utils.getProperty(source, path) ?? [];
    if (list.includes(id)) update[`system.${path}`] = list.filter((entry) => entry !== id);
  }
  if (source.maneuvers.activeStance === id) update["system.maneuvers.activeStance"] = "";
  return foundry.utils.isEmpty(update) ? null : initiator.update(update);
}

export async function addManeuver(initiator, path, item) {
  const actor = initiator.actor;
  if (!actor) {
    ui.notifications.warn("MERRITT_POW.Initiator.NeedsActor", { localize: true });
    return null;
  }
  let id = item.parent === actor ? item.id : null;
  if (!id) {
    if (!isOwningPath(path)) {
      ui.notifications.warn("MERRITT_POW.Initiator.LearnFirst", { localize: true });
      return null;
    }
    const source = item.toObject();
    delete source._id;
    const [created] = await actor.createEmbeddedDocuments("Item", [source]);
    id = created?.id;
  }
  if (!id) return null;
  const list = foundry.utils.getProperty(initiator._source.system, path) ?? [];
  if (!list.includes(id)) await initiator.update({ [`system.${path}`]: [...list, id] });
  return id;
}

export function classFlag(cls) {
  return cls.getFlag(MODULE_ID, CLASS_FLAG) ?? {};
}

export function classArchetypes(cls) {
  return (cls.actor?.items ?? []).filter((item) => item.type === ARCHETYPE_TYPE && item.system.class === cls.system.tag).sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id));
}

export function losesInitiating(cls) {
  return classArchetypes(cls).some((archetype) => classFlag(archetype).lost);
}

function addManeuverTotals(totals, delta) {
  const maneuvers = delta?.maneuvers ?? {};
  totals.stances += Number(maneuvers.stances) || 0;
  totals.known += Number(maneuvers.known) || 0;
  totals.readied += Number(maneuvers.readied) || 0;
  totals.granted.initial += Number(maneuvers.granted?.initial) || 0;
  totals.granted.total += Number(maneuvers.granted?.total) || 0;
}

export function linksTo(cls, item) {
  const link = classFlag(cls).link;
  if (!link || !item?.actor || losesInitiating(cls)) return false;
  return item.actor === cls.actor && item.id === link;
}

export function classInitiatorLevel(cls) {
  const formula = classFlag(cls).level?.value || DEFAULT_LEVEL_FORMULA;
  const total = Roll.defaultImplementation.safeRollSync(formula, cls.getRollData())?.total;
  return Number.isFinite(total) ? total : 0;
}

function randomIndex(length) {
  return Math.floor(CONFIG.Dice.randomUniform() * length);
}

function countedClasses(item) {
  const actor = item?.actor;
  if (!actor) return [];
  return (actor.itemTypes?.class ?? []).filter((cls) => cls.system.subType !== "mythic");
}

export class InitiatorData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    const fields = foundry.data.fields;
    const text = () => new fields.StringField({ required: true, blank: true, initial: "" });
    return {
      maneuvers: new fields.SchemaField({
        stances: levelLists(),
        known: levelLists(),
        readied: idList(),
        expended: idList(),
        granted: new fields.SchemaField({
          current: idList(),
          initial: idList()
        }),
        activeStance: text(),
        activeElement: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", ...ELEMENTS] })
      }),
      settings: new fields.SchemaField({
        modifier: new fields.SchemaField({
          link: text()
        }),
        disciplines: idList(),
        features: idList(),
        showInCombat: new fields.BooleanField({ required: true, initial: true }),
        access: new fields.StringField({ required: true, blank: false, choices: ACCESS_TYPES, initial: ACCESS_TYPES[0] }),
        animus: new fields.StringField({ required: true, blank: false, choices: ANIMUS_SOURCES, initial: ANIMUS_SOURCES[0] })
      })
    };
  }

  static migrateData(source) {
    const disciplines = source.settings?.disciplines;
    if (Array.isArray(disciplines)) {
      source.settings.disciplines = disciplines
        .map((entry) => (typeof entry === "string" ? entry : entry?.id))
        .filter((id) => typeof id === "string" && id);
    }
    return super.migrateData(source);
  }

  async _preUpdate(changes, options, user) {
    const allowed = await super._preUpdate(changes, options, user);
    const lists = changes.system?.maneuvers;
    if (lists?.expended) lists.expended = this.#withoutLevelZero(lists.expended);
    return allowed;
  }

  prepareDerivedData() {
    super.prepareDerivedData();
    Object.defineProperties(this.settings, {
      level: { get: () => this.#level(), configurable: true },
      maneuvers: { get: () => this.#maneuvers(), configurable: true },
      availableDisciplines: { get: () => this.#availableDisciplines(), configurable: true }
    });
    Object.defineProperties(this.settings.modifier, {
      ability: { get: () => this.#ability(), configurable: true },
      value: { get: () => this.#modifier(), configurable: true }
    });
  }

  get linkedClasses() {
    return countedClasses(this.parent).filter((cls) => linksTo(cls, this.parent));
  }

  get animusSource() {
    return this.#archetypeFlags().findLast((flag) => flag.animus)?.animus ?? this.settings.animus;
  }

  get usesGranted() {
    return (this.#archetypeFlags().findLast((flag) => flag.access)?.access ?? this.settings.access) === "granted";
  }

  get inEncounter() {
    return !!this.parent?.actor?.inCombat;
  }

  get grantedIds() {
    const { granted } = this.parent._source.system.maneuvers;
    return this.inEncounter ? granted.current : granted.initial;
  }

  get expendedIds() {
    return this.#withoutLevelZero(this.parent._source.system.maneuvers.expended);
  }

  canUse(id) {
    if (this.expendedIds.includes(id)) return false;
    if (this.freelyReadied.includes(id)) return true;
    return this.isReadied(id) && (!this.usesGranted || this.grantedIds.includes(id));
  }

  isReadied(id) {
    return this.parent._source.system.maneuvers.readied.includes(id) || this.freelyReadied.includes(id);
  }

  get freelyReadied() {
    return [...new Set(this.#gather(READY_MANEUVERS_HOOK))];
  }

  dcBonus(maneuver) {
    return this.#gather(MANEUVER_DC_HOOK, maneuver).reduce((sum, bonus) => sum + bonus, 0);
  }

  get usableManeuvers() {
    const { readied } = this.parent._source.system.maneuvers;
    return [...new Set([...readied, ...this.freelyReadied])].filter((id) => this.canUse(id)).map((id) => this.parent.actor?.items.get(id)).filter(Boolean);
  }

  get expendableManeuvers() {
    return this.usableManeuvers.filter((maneuver) => maneuver.system.level > 0);
  }

  get linkedDisciplines() {
    return this.#gather(LINK_DISCIPLINES_HOOK);
  }

  get associatedWeapons() {
    return [...new Set(this.#gather(ASSOCIATE_WEAPONS_HOOK))];
  }

  payments(id) {
    const maneuver = this.parent?.actor?.items.get(id);
    return maneuver ? [...new Set(this.#gather(PAY_MANEUVER_HOOK, maneuver))].filter((payment) => payment.system.level > 0) : [];
  }

  canInitiate(id) {
    return this.canUse(id) || this.payments(id).length > 0;
  }

  #withoutLevelZero(ids) {
    return ids.filter((id) => this.parent.actor?.items.get(id)?.system.level !== 0);
  }

  #gather(hook, ...args) {
    const gathered = [];
    if (this.parent?.actor) Hooks.callAll(hook, this.parent, ...args, gathered);
    return gathered;
  }

  #grantedGroup() {
    const { readied, granted } = this.parent._source.system.maneuvers;
    const totals = this.settings.maneuvers.granted;
    const group = granted.initial.filter((id) => readied.includes(id)).slice(0, totals.initial);
    const pool = readied.filter((id) => !group.includes(id));
    while (group.length < totals.total && pool.length) group.push(...pool.splice(randomIndex(pool.length), 1));
    return group;
  }

  beginEncounter() {
    return this.parent.update({
      "system.maneuvers.expended": [],
      "system.maneuvers.granted.current": this.usesGranted ? this.#grantedGroup() : []
    });
  }

  endTurn() {
    if (!this.usesGranted || this.#gather(DRAW_MANEUVER_HOOK).length) return null;
    const { readied, granted } = this.parent._source.system.maneuvers;
    const withheld = readied.filter((id) => !granted.current.includes(id));
    if (!withheld.length) return this.beginEncounter();
    return this.parent.update({ "system.maneuvers.granted.current": [...granted.current, withheld[randomIndex(withheld.length)]] });
  }

  endEncounter() {
    const update = { "system.maneuvers.expended": [], "system.maneuvers.granted.current": [] };
    return this.parent.update(update);
  }

  async recover(count, maxLevel = 9) {
    const item = this.parent;
    const actor = item?.actor;
    if (!actor) return [];
    const items = this.expendedIds.map((id) => actor.items.get(id)).filter((entry) => entry && (Number(entry.system.level) || 0) <= maxLevel);
    if (!items.length) {
      ui.notifications.info("MERRITT_POW.Recovery.NoneExpended", { localize: true });
      return [];
    }
    const limit = count === undefined || count === null ? items.length : Math.max(0, Math.floor(Number(count)) || 0);
    if (!limit) return [];
    const ids = limit >= items.length ? items.map((entry) => entry.id) : await (pickOnSheet(item, items, limit) ?? chooseExpended(items, limit, RECOVER_TEMPLATE));
    if (!ids?.length) return [];
    const chosen = new Set(ids);
    const update = { "system.maneuvers.expended": this.expendedIds.filter((id) => !chosen.has(id)) };
    if (this.usesGranted && this.inEncounter) {
      const current = item._source.system.maneuvers.granted.current;
      update["system.maneuvers.granted.current"] = [...new Set([...current, ...chosen])];
    }
    await item.update(update);
    const recovered = items.filter((entry) => chosen.has(entry.id));
    await postRecovered(actor, recovered);
    return recovered;
  }

  #level() {
    let linked = 0;
    let other = 0;
    for (const cls of countedClasses(this.parent)) {
      if (linksTo(cls, this.parent)) linked += classInitiatorLevel(cls);
      else other += Number(cls.system.level) || 0;
    }
    return Math.floor(linked + other * (Number(setting(NON_INITIATOR_MULTIPLIER)) || 0));
  }

  #archetypeFlags() {
    return this.linkedClasses.flatMap(classArchetypes).map(classFlag);
  }

  #ability() {
    return this.#archetypeFlags().findLast((flag) => flag.modifier)?.modifier ?? this.settings.modifier.link;
  }

  #availableDisciplines() {
    const flags = this.#archetypeFlags();
    const added = flags.flatMap((flag) => flag.disciplines?.added ?? []);
    const features = (this.parent?.actor?.itemTypes.feat ?? []).filter((item) => item.getFlag(MODULE_ID, DISCIPLINES_FLAG) && item.isActive && item.$meta.initiator === this.parent);
    const removed = new Set([...flags.flatMap((flag) => flag.disciplines?.removed ?? []), ...features.flatMap(tradedDisciplines)]);
    const ofClass = features.filter((item) => !isPicked(item)).flatMap(featureDisciplines);
    const picked = features.filter(isPicked).flatMap(featureDisciplines);
    return [...new Set([...[...ofClass, ...this.settings.disciplines].filter((id) => !removed.has(id)), ...added, ...picked])];
  }

  #modifier() {
    const ability = this.settings.modifier.ability;
    return ability ? Number(this.parent?.actor?.system.abilities?.[ability]?.mod) || 0 : 0;
  }

  #maneuvers() {
    const totals = { stances: 0, known: 0, readied: 0, granted: { initial: 0, total: 0 } };
    const start = setting(ALLOW_ZERO_LEVEL_INITIATORS) ? 0 : 1;
    for (const cls of this.linkedClasses) {
      const top = Math.min(Number(cls.system.level) || 0, CLASS_LEVELS.at(-1));
      for (const source of [cls, ...classArchetypes(cls)]) {
        const delta = classFlag(source).level?.delta ?? {};
        for (let level = start; level <= top; level++) addManeuverTotals(totals, delta[level]);
      }
    }
    for (const maneuvers of this.#gather(MANEUVER_TOTALS_HOOK)) addManeuverTotals(totals, { maneuvers });
    const atLeastZero = (count) => Math.max(0, count);
    return {
      stances: atLeastZero(totals.stances),
      known: atLeastZero(totals.known),
      readied: atLeastZero(totals.readied),
      granted: { initial: atLeastZero(totals.granted.initial), total: atLeastZero(totals.granted.total) }
    };
  }
}
