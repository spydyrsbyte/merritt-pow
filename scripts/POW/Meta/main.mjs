import { ITEM_TYPE, MANEUVER_LEVELS, MODULE_ID, classFlag, losesInitiating } from "../InitiatorItems/data.mjs";
import { MANEUVER_TYPE } from "../ManeuverItems/data.mjs";
import { choiceValues, pickParent } from "../Choices/data.mjs";

const REGISTRY = Symbol.for("merritt.$meta");

export function registerMeta() {
  const proto = CONFIG.Item.documentClass.prototype;
  if (!Object.hasOwn(proto, REGISTRY)) {
    if ("$meta" in proto) {
      console.warn(`${MODULE_ID} | Item $meta already exists and was not defined by a Merritt module.`);
      return;
    }
    Object.defineProperty(proto, REGISTRY, { value: new Map() });
    Object.defineProperty(proto, "$meta", {
      configurable: true,
      get() {
        const meta = {};
        for (const [name, resolve] of proto[REGISTRY]) {
          Object.defineProperty(meta, name, { enumerable: true, get: () => resolve(this) });
        }
        return meta;
      }
    });
  }
  const registry = proto[REGISTRY];
  registry.set("class", resolveClass);
  registry.set("initiator", resolveInitiator);
  registry.set("spellcasting", resolveSpellcasting);
  registry.set("choices", resolveChoices);
}

function classByTag(actor, tag) {
  if (!actor || typeof tag !== "string" || !tag) return null;
  return (actor.itemTypes?.class ?? []).find((cls) => cls.system.tag === tag) ?? null;
}

function knowsManeuver(initiator, id) {
  const lists = initiator._source.system.maneuvers;
  return MANEUVER_LEVELS.some((level) => lists.known[level]?.includes(id) || lists.stances[level]?.includes(id));
}

function resolveClass(item) {
  if (item.type === "class") return item;
  if (item.type === ITEM_TYPE) return item.system.linkedClasses;
  if (item.type === MANEUVER_TYPE) return null;
  const own = classByTag(item.actor, item.system?.class);
  if (own) return own;
  const parent = pickParent(item);
  return parent ? resolveClass(parent) : null;
}

function resolveChoices(item) {
  return item.actor ? choiceValues(item, [resolveClass(item)].flat().find(Boolean)) : {};
}

function resolveInitiator(item) {
  const actor = item.actor;
  if (item.type === ITEM_TYPE) return item;
  if (!actor) return null;
  if (item.type === "class") {
    if (losesInitiating(item)) return null;
    const initiator = actor.items.get(classFlag(item).link);
    return initiator?.type === ITEM_TYPE ? initiator : null;
  }
  if (item.type === MANEUVER_TYPE) {
    return actor.items.find((other) => other.type === ITEM_TYPE && knowsManeuver(other, item.id)) ?? null;
  }
  const cls = resolveClass(item);
  return cls ? resolveInitiator(cls) : null;
}

function resolveSpellcasting(item) {
  const actor = item.actor;
  if (item.type === "spellcasting") return item;
  if (!actor || item.type === ITEM_TYPE || item.type === MANEUVER_TYPE) return null;
  if (item.type === "class") {
    const tag = item.system.tag;
    if (!tag) return null;
    return (actor.itemTypes?.spellcasting ?? []).find((profile) => profile.system.class === tag) ?? null;
  }
  const cls = resolveClass(item);
  return cls ? resolveSpellcasting(cls) : null;
}
