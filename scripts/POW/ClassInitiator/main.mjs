import { ARCHETYPE_TYPE, CLASS_FLAG, ITEM_TYPE, MODULE_ID, classArchetypes, classFlag, losesInitiating } from "../InitiatorItems/data.mjs";

const PRESTIGE = "prestige";

export function registerClassInitiator() {
  Hooks.on("createItem", onCreateClass);
  Hooks.on("createItem", onCreateArchetype);
  Hooks.on("deleteItem", onDeleteArchetype);
}

function initiatorsOf(actor) {
  return actor.items.filter((item) => item.type === ITEM_TYPE);
}

function hasNumbers(maneuvers) {
  return Object.values(foundry.utils.flattenObject(maneuvers ?? {})).some((value) => value !== null && value !== "");
}

export function isInitiatorClass(cls) {
  const { modifier, level } = classFlag(cls);
  if (modifier) return true;
  return Object.values(level?.delta ?? {}).some((delta) => hasNumbers(delta?.maneuvers));
}

function givesInitiating(cls) {
  return classArchetypes(cls).some(isInitiatorClass);
}

function startingSettings(cls) {
  const flags = [cls, ...classArchetypes(cls)].map(classFlag);
  const latest = (key) => flags.findLast((flag) => flag[key])?.[key];
  return { modifier: latest("modifier"), access: latest("access"), animus: latest("animus") };
}

export async function createInitiator(cls) {
  const actor = cls.actor;
  if (!actor) return null;
  const { modifier, access, animus } = startingSettings(cls);
  const settings = {
    ...(modifier && { modifier: { link: modifier } }),
    ...(access && { access }),
    ...(animus && { animus })
  };
  const [initiator] = await actor.createEmbeddedDocuments("Item", [{ name: cls.name, type: ITEM_TYPE, img: cls.img, system: { settings } }]);
  if (initiator) await cls.setFlag(MODULE_ID, `${CLASS_FLAG}.link`, initiator.id);
  return initiator ?? null;
}

async function linkInitiator(cls, initiator) {
  await cls.setFlag(MODULE_ID, `${CLASS_FLAG}.link`, initiator.id);
  const { animus } = classFlag(cls);
  if (animus === "mystic" && initiator.system.settings.animus !== animus) await initiator.update({ "system.settings.animus": animus });
}

async function askInitiator(cls, initiators) {
  const { createFormGroup, createSelectInput } = foundry.applications.fields;
  const options = initiators.map((item) => ({ value: item.id, label: item.name }));
  const input = createSelectInput({ name: "initiator", options, value: options[0].value });
  const id = await foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.format("MERRITT_POW.ClassInitiator.Title", { class: cls.name }) },
    classes: ["merritt-pow"],
    content: createFormGroup({ label: "MERRITT_POW.ClassInitiator.Link", input, localize: true }).outerHTML,
    ok: {
      label: "MERRITT_POW.ClassInitiator.Confirm",
      callback: (event, button) => button.form.elements.initiator.value
    },
    rejectClose: false
  });
  return id ? cls.actor.items.get(id) : null;
}

async function onCreateClass(item, options, userId) {
  const actor = item.actor;
  if (userId !== game.user.id || item.type !== "class" || !actor || !(isInitiatorClass(item) || givesInitiating(item))) return;
  const initiators = initiatorsOf(actor);
  if (initiators.some((initiator) => initiator.id === classFlag(item).link)) return;
  if (item.system.subType !== PRESTIGE || !initiators.length) return createInitiator(item);
  const initiator = initiators.length === 1 ? initiators[0] : await askInitiator(item, initiators);
  if (initiator) await linkInitiator(item, initiator);
}

function archetypeClass(item, userId) {
  if (userId !== game.user.id || item.type !== ARCHETYPE_TYPE) return null;
  return item.actor?.items.find((other) => other.type === "class" && other.system.tag === item.system.class) ?? null;
}

function isUnused(initiator, cls) {
  const { known, activeStance } = initiator._source.system.maneuvers;
  if (activeStance || Object.values(known).flat().length) return false;
  return !initiator.actor.items.some((item) => item !== cls && item.type === "class" && classFlag(item).link === initiator.id);
}

async function onCreateArchetype(item, options, userId) {
  const cls = archetypeClass(item, userId);
  if (!cls) return;
  const initiator = item.actor.items.get(classFlag(cls).link);
  if (classFlag(item).lost) {
    if (initiator && isUnused(initiator, cls)) await initiator.delete();
    return;
  }
  if (!initiator && !isInitiatorClass(cls) && !losesInitiating(cls) && isInitiatorClass(item)) await createInitiator(cls);
}

async function onDeleteArchetype(item, options, userId) {
  const cls = archetypeClass(item, userId);
  if (!cls || losesInitiating(cls)) return;
  const initiator = item.actor.items.get(classFlag(cls).link);
  if (isInitiatorClass(cls) || givesInitiating(cls)) {
    if (!initiator && classFlag(item).lost) await createInitiator(cls);
    return;
  }
  if (initiator && isInitiatorClass(item) && isUnused(initiator, cls)) await initiator.delete();
}
