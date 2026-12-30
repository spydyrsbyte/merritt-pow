import { ALLOW_ZERO_LEVEL_MANEUVERS, DISCIPLINES, USE_STANCES, setting } from "../settings.mjs";
import { ELEMENTS, ITEM_TYPE, MANEUVER_LEVELS, MODULE_ID, addManeuver, maneuverPath, unreadyUpdate } from "../InitiatorItems/data.mjs";
import { animusPoints, hasAnimus, setAnimusPoints, usesElements } from "../Animus/main.mjs";
import { hasIllumination, illuminationPoints, setIlluminationPoints } from "../Candle/illumination.mjs";
import { MANEUVER_TYPE } from "../ManeuverItems/data.mjs";
import { maneuverKindLabel, maneuverKinds } from "../ManeuverKinds/main.mjs";
import { injectTab } from "../sheet-tab.mjs";
import { BROWSER_ID, browseFilters } from "../ManeuverBrowser/main.mjs";
import { cancelPicks, finishPick, pickState, togglePick } from "../Recovery/inline.mjs";
import { knownCounts, prerequisiteMessage, prerequisiteStatus } from "../Prerequisites/main.mjs";

const TAB_ID = `${MODULE_ID}-maneuvers`;
const INITIATOR_GROUP = `${MODULE_ID}-initiators`;
const FEATURE_TYPE = "feat";
const TEMPLATE = `modules/${MODULE_ID}/templates/actor-tab.hbs`;

export function registerActorTab() {
  Hooks.on("renderCharacterSheetPF", injectActorTab);
  Hooks.on("renderNPCSheetPF", injectActorTab);
  Hooks.on("closeActorSheetPF", cancelPicks);
}

function sheetModes(sheet) {
  const editable = sheet.isEditable && !sheet.isFragile;
  const edit = editable && sheet.isEdit;
  const play = editable && !!sheet.isPlay;
  return { editable, edit, play, showPlay: play || !edit };
}

function countLevels(lists) {
  return MANEUVER_LEVELS.reduce((sum, level) => sum + (lists[level]?.length ?? 0), 0);
}

function kindLabel(item) {
  return maneuverKindLabel(item.system.subType);
}

function prerequisiteEntry(item, tally) {
  const status = prerequisiteStatus(item, tally);
  return { valid: status.met, prerequisiteNote: status.met ? "" : prerequisiteMessage(item, status) };
}

function maneuverEntry(item, initiator, states, disciplines, prepareItem) {
  const row = prepareItem(item);
  return {
    id: item.id,
    name: item.name,
    img: item.img,
    level: item.system.level,
    kind: kindLabel(item),
    discipline: disciplines.get(item.system.discipline) ?? item.system.discipline,
    dc: item.getRollData().initiator?.dc ?? null,
    stance: item.system.subType === "stance",
    readied: states.readied.has(item.id),
    expended: states.expended.has(item.id),
    granted: states.granted.has(item.id),
    chosen: states.chosen.has(item.id),
    active: states.activeStance === item.id,
    usable: initiator.system.canInitiate(item.id),
    pickable: !!states.pick?.ids.has(item.id) && states.expended.has(item.id),
    picked: !!states.pick?.chosen.has(item.id),
    ...prerequisiteEntry(item, states.tally),
    defaultAction: row.defaultAction,
    hasAttack: row.hasAttack,
    attackSummary: row.attackSummary,
    hasDamage: row.hasDamage,
    hasRange: row.hasRange
  };
}

function recoversManeuvers(item) {
  const uses = Object.values(item.getFlag(MODULE_ID, "use") ?? {});
  return uses.some((use) => [use, ...(use.choose ?? [])].some((option) => option.recover !== undefined));
}

function featureEntry(item) {
  const single = item.actions.size === 1;
  return {
    id: item.id,
    name: item.name,
    img: item.img,
    disabled: !item.isActive,
    single,
    actions: [...item.actions].map((action) => ({ id: action.id, name: single ? item.name : action.name }))
  };
}

function featureChoices(actor, added) {
  const features = actor.items
    .filter((item) => item.type === FEATURE_TYPE && item.actions.size && !added.includes(item.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  return [
    { label: "MERRITT_POW.ActorTab.FeaturesRecovery", features: features.filter(recoversManeuvers) },
    { label: "MERRITT_POW.ActorTab.FeaturesOther", features: features.filter((item) => !recoversManeuvers(item)) }
  ].filter((group) => group.features.length).map(({ label, features }) => ({ label, features: features.map(({ id, name }) => ({ id, name })) }));
}

function initiatorContext(initiator, actor, disciplines, useStances, unassigned, prepareItem, tally) {
  const system = initiator.system;
  const lists = system.maneuvers;
  const totals = system.settings.maneuvers;
  const pick = pickState(initiator);
  const featureIds = initiator._source.system.settings.features;
  const modifierCount = Math.max(1, system.settings.modifier.value);
  const states = {
    pick,
    readied: new Set(lists.readied),
    expended: new Set(system.expendedIds),
    granted: new Set(system.grantedIds),
    chosen: new Set(lists.granted.initial),
    activeStance: lists.activeStance,
    tally
  };
  const maneuvers = (ids) => (ids ?? [])
    .map((id) => actor.items.get(id))
    .filter((item) => item?.type === MANEUVER_TYPE && (useStances || item.system.subType !== "stance"))
    .map((item) => maneuverEntry(item, initiator, states, disciplines, prepareItem));

  const start = setting(ALLOW_ZERO_LEVEL_MANEUVERS) ? 0 : 1;
  const reach = Math.min(MANEUVER_LEVELS.at(-1), Math.max(1, Math.ceil(system.settings.level / 2)));
  const browseDisciplines = system.settings.availableDisciplines;
  const levelKinds = useStances ? maneuverKinds().filter((kind) => kind !== "stance") : [];
  const levels = MANEUVER_LEVELS
    .map((level) => ({
      level,
      label: game.i18n.format("MERRITT_POW.Initiator.ManeuverLevel", { level }),
      entries: maneuvers(lists.known[level]),
      browse: browseFilters({ levels: [level], kinds: levelKinds, disciplines: browseDisciplines })
    }))
    .filter((group) => group.entries.length || (group.level >= start && group.level <= reach));
  const readied = maneuvers([...new Set([...lists.readied, ...system.freelyReadied, ...(pick?.ids ?? [])])]).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));

  return {
    id: initiator.id,
    name: initiator.name,
    level: system.settings.level,
    mod: system.settings.modifier.value,
    ability: pf1.config.abilities[system.settings.modifier.ability] ?? "",
    reach,
    counts: {
      known: { value: countLevels(lists.known), max: totals.known },
      readied: { value: states.readied.size, max: totals.readied },
      stances: { value: countLevels(lists.stances), max: totals.stances },
      chosen: { value: lists.granted.initial.length, max: totals.granted.initial },
      granted: { value: lists.readied.filter((id) => states.granted.has(id)).length, max: totals.granted.total }
    },
    usesGranted: system.usesGranted,
    features: featureIds.map((id) => actor.items.get(id)).filter(Boolean).map(featureEntry),
    featureChoices: featureChoices(actor, featureIds),
    hasExpended: system.expendedIds.length > 0,
    modifierCount,
    pick: pick ? { count: pick.count, chosen: pick.chosen.size } : null,
    animus: hasAnimus(actor) ? { points: animusPoints(actor) } : null,
    illumination: hasIllumination(actor) ? { points: illuminationPoints(actor) } : null,
    element: usesElements(initiator, MANEUVER_TYPE) || hasIllumination(actor) ? {
      value: lists.activeElement,
      choices: Object.fromEntries(ELEMENTS.map((element) => [element, `MERRITT_POW.Element.${element}`]))
    } : null,
    levels,
    readied,
    stances: useStances ? MANEUVER_LEVELS.flatMap((level) => maneuvers(lists.stances[level])) : [],
    browseStances: browseFilters({ levels: MANEUVER_LEVELS.filter((level) => level <= reach), kinds: ["stance"], disciplines: browseDisciplines }),
    unassigned: unassigned.map((item) => ({ id: item.id, name: item.name, img: item.img, level: item.system.level, kind: kindLabel(item) }))
  };
}

function owningIds(initiator) {
  const lists = initiator.system.maneuvers;
  return MANEUVER_LEVELS.flatMap((level) => [...(lists.known[level] ?? []), ...(lists.stances[level] ?? [])]);
}

function actorTabContext(sheet) {
  const actor = sheet.actor;
  const initiators = actor.items.filter((item) => item.type === ITEM_TYPE);
  if (!initiators.length) return null;
  const useStances = setting(USE_STANCES);
  const disciplines = new Map((setting(DISCIPLINES) ?? []).map((discipline) => [discipline.id, discipline.name]));
  const owned = new Set(initiators.flatMap(owningIds));
  const unassigned = actor.items.filter((item) => item.type === MANEUVER_TYPE && !owned.has(item.id) && (useStances || item.system.subType !== "stance"));
  const prepareItem = (item) => sheet.constructor._prepareItem(item);
  const tally = knownCounts(actor);
  const blocks = initiators.map((initiator) => initiatorContext(initiator, actor, disciplines, useStances, unassigned, prepareItem, tally));
  const current = blocks.find((block) => block.id === sheet.tabGroups[INITIATOR_GROUP]) ?? blocks[0];
  for (const block of blocks) block.cssClass = block === current ? "active" : "";
  return { ...sheetModes(sheet), useStances, browseCategory: BROWSER_ID, partId: TAB_ID, group: INITIATOR_GROUP, initiators: blocks };
}

function injectActorTab(sheet, element) {
  return injectTab(sheet, element, {
    id: TAB_ID,
    label: "MERRITT_POW.ActorTab.Label",
    template: TEMPLATE,
    after: ["spells", "skills"],
    context: () => actorTabContext(sheet),
    onRender: (section) => activateTab(sheet, section)
  });
}

function warnIfFull(initiator, path) {
  const kind = path.split(".")[1];
  const max = initiator.system.settings.maneuvers[kind];
  if (countLevels(initiator.system.maneuvers[kind]) < max) return;
  const list = game.i18n.localize(kind === "stances" ? "MERRITT_POW.Initiator.Stances" : "MERRITT_POW.Initiator.Known");
  ui.notifications.warn(game.i18n.format("MERRITT_POW.ActorTab.OverMax", { list, max }));
}

function learn(initiator, item) {
  const path = maneuverPath(item);
  if (!path) {
    ui.notifications.warn("MERRITT_POW.ActorTab.NoStances", { localize: true });
    return null;
  }
  const status = prerequisiteStatus(item, knownCounts(initiator.actor));
  if (!status.met) {
    ui.notifications.warn(prerequisiteMessage(item, status));
    return null;
  }
  const list = foundry.utils.getProperty(initiator._source.system, path) ?? [];
  if (item.parent !== initiator.actor || !list.includes(item.id)) warnIfFull(initiator, path);
  return addManeuver(initiator, path, item);
}

function setReadied(initiator, id, on) {
  const lists = initiator._source.system.maneuvers;
  if (!on) return initiator.update(unreadyUpdate(lists, [id]));
  const max = initiator.system.settings.maneuvers.readied;
  if (lists.readied.length >= max) {
    ui.notifications.warn(game.i18n.format("MERRITT_POW.ActorTab.ReadiedFull", { max }));
    return null;
  }
  const item = initiator.actor.items.get(id);
  const status = item ? prerequisiteStatus(item) : null;
  if (status && !status.met) {
    ui.notifications.warn(prerequisiteMessage(item, status));
    return null;
  }
  return initiator.update({ "system.maneuvers.readied": [...new Set([...lists.readied, id])] });
}

function setChosen(initiator, id, on) {
  const lists = initiator._source.system.maneuvers;
  const chosen = lists.granted.initial;
  if (!on) return initiator.update({ "system.maneuvers.granted.initial": chosen.filter((entry) => entry !== id) });
  if (!lists.readied.includes(id)) return null;
  const max = initiator.system.settings.maneuvers.granted.initial;
  if (chosen.length >= max) {
    ui.notifications.warn(game.i18n.format("MERRITT_POW.ActorTab.ChosenFull", { max }));
    return null;
  }
  return initiator.update({ "system.maneuvers.granted.initial": [...new Set([...chosen, id])] });
}

function restoreManeuver(initiator, id) {
  const expended = initiator._source.system.maneuvers.expended;
  if (!expended.includes(id)) return null;
  return initiator.update({ "system.maneuvers.expended": expended.filter((entry) => entry !== id) });
}

function addFeature(initiator, item) {
  if (item?.parent !== initiator.actor) {
    ui.notifications.warn("MERRITT_POW.ActorTab.FeatureNotOwned", { localize: true });
    return null;
  }
  if (!item.actions.size) {
    ui.notifications.warn(game.i18n.format("MERRITT_POW.ActorTab.FeatureNoActions", { name: item.name }));
    return null;
  }
  const { features } = initiator._source.system.settings;
  if (features.includes(item.id)) return null;
  return initiator.update({ "system.settings.features": [...features, item.id] });
}

function removeFeature(initiator, id) {
  const { features } = initiator._source.system.settings;
  return initiator.update({ "system.settings.features": features.filter((entry) => entry !== id) });
}

async function createManeuver(initiator, level, kind) {
  const actor = initiator.actor;
  const name = Item.implementation.defaultName({ type: MANEUVER_TYPE, parent: actor });
  const [created] = await actor.createEmbeddedDocuments("Item", [{ name, type: MANEUVER_TYPE, system: { level, subType: kind } }]);
  if (!created) return;
  await learn(initiator, created);
  created.sheet.render(true);
}

function onAction(sheet, event, target) {
  event.stopPropagation();
  const actor = sheet.actor;
  const initiator = actor.items.get(target.closest("[data-initiator]")?.dataset.initiator);
  if (!initiator) return;
  const id = target.closest("[data-item-id]")?.dataset.itemId;
  const item = id ? actor.items.get(id) : null;
  switch (target.dataset.powAction) {
    case "ready": return setReadied(initiator, id, target.checked) ?? (target.checked = false);
    case "choose": return setChosen(initiator, id, target.checked) ?? (target.checked = false);
    case "stance":
    case "use": return item?.use({ event, token: sheet.activeToken });
    case "useFeature": return item?.use({ actionId: target.dataset.actionId, event, token: sheet.activeToken });
    case "addFeature": return target.value && addFeature(initiator, actor.items.get(target.value));
    case "removeFeature": return removeFeature(initiator, id);
    case "recover": return initiator.system.recover(Number(target.dataset.count));
    case "pickExpended": return togglePick(initiator, id);
    case "finishPick": return finishPick(initiator, true);
    case "cancelPick": return finishPick(initiator, false);
    case "restore": return restoreManeuver(initiator, id);
    case "learn": return item && learn(initiator, item);
    case "create": return createManeuver(initiator, Number(target.dataset.level), target.dataset.kind);
    case "editInitiator": return initiator.sheet.render(true);
    case "element": return initiator.update({ "system.maneuvers.activeElement": target.value });
    case "illumination": return setIlluminationPoints(actor, illuminationPoints(actor) + Number(target.dataset.delta));
    case "animus": return setAnimusPoints(actor, animusPoints(actor) + Number(target.dataset.delta));
  }
}

async function onDrop(sheet, event, zone) {
  event.preventDefault();
  event.stopPropagation();
  if (!sheet.isEditable || !sheet.isEdit) return;
  const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
  if (data?.type !== "Item" || !data.uuid) return;
  const item = await fromUuid(data.uuid);
  const initiator = sheet.actor.items.get(zone.dataset.initiator);
  if (!initiator) return;
  if (item?.type === FEATURE_TYPE) return addFeature(initiator, item);
  if (item?.type !== MANEUVER_TYPE) return ui.notifications.warn("MERRITT_POW.ActorTab.NotManeuverOrFeature", { localize: true });
  await learn(initiator, item);
}

function reopenSummaries(sheet, section) {
  for (const expandedId of sheet._expandedItems ?? []) {
    const [partId, , tab, list, itemId] = expandedId.split(".");
    if (partId !== TAB_ID) continue;
    const elem = section.querySelector(`.tab[data-tab="${tab}"] .item-list[data-list="${list}"] .item[data-item-id="${itemId}"]`);
    if (elem) sheet._toggleItemSummary(null, elem, { animation: false, id: expandedId, collapse: false });
    else sheet._expandedItems.delete(expandedId);
  }
}

function activateTab(sheet, section) {
  const editable = sheet.isEditable && !sheet.isFragile;
  for (const control of section.querySelectorAll("[data-pow-action]")) {
    if (!editable) control.disabled = true;
    const type = control.matches("input[type=checkbox], select") ? "change" : "click";
    control.addEventListener(type, (event) => {
      if (type === "click") event.preventDefault();
      onAction(sheet, event, control);
    });
  }
  for (const row of section.querySelectorAll(".item[data-item-id]")) {
    const item = sheet.actor.items.get(row.dataset.itemId);
    if (!item) continue;
    row.draggable = true;
    row.addEventListener("dragstart", (event) => {
      event.stopPropagation();
      event.dataTransfer.setData("text/plain", JSON.stringify(item.toDragData()));
    });
  }
  for (const zone of section.querySelectorAll(".tab[data-initiator]")) {
    zone.addEventListener("dragover", (event) => event.preventDefault());
    zone.addEventListener("drop", (event) => onDrop(sheet, event, zone));
  }
  reopenSummaries(sheet, section);
}
