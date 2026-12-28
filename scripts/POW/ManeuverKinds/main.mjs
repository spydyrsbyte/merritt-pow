import { MODULE_ID } from "../InitiatorItems/data.mjs";

export const MANEUVER_KIND_HOOK = `${MODULE_ID}.registerManeuverKinds`;
export const DEFAULT_MANEUVER_KIND = "strike";
const CORE_KINDS = [DEFAULT_MANEUVER_KIND, "boost", "counter", "stance"];
const KIND_ID = /^[a-z][a-zA-Z0-9]*$/;
const kinds = new Map();

export function registerManeuverKind({ id, label } = {}) {
  const key = String(id ?? "").trim();
  if (!KIND_ID.test(key)) throw new Error(`${MODULE_ID} | Invalid maneuver type "${id}"`);
  if (kinds.has(key)) throw new Error(`${MODULE_ID} | Maneuver type "${key}" is already registered`);
  kinds.set(key, { id: key, label: label || `MERRITT_POW.Maneuver.Kinds.${key}` });
}

export function maneuverKinds() {
  return [...kinds.keys()];
}

export function maneuverKindLabel(kind) {
  const entry = kinds.get(kind);
  return entry ? game.i18n.localize(entry.label) : String(kind ?? "");
}

export function registerManeuverKinds() {
  for (const id of CORE_KINDS) registerManeuverKind({ id });
  Hooks.callAll(MANEUVER_KIND_HOOK, { register: registerManeuverKind });
}
