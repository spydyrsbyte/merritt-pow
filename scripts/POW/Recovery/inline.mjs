const picks = new WeakMap();

function redraw(sheet) {
  if (sheet.rendered) sheet.render();
}

function listSheet(initiator) {
  const sheet = initiator.actor?.sheet;
  if (!sheet?.rendered || sheet.minimized) return null;
  const list = sheet.element.querySelector(`.tab.merritt-pow-maneuvers.active .merritt-pow-initiator.active[data-initiator="${initiator.id}"] .item-list[data-list="readied"]`);
  return list ? sheet : null;
}

export function pickState(initiator) {
  return picks.get(initiator) ?? null;
}

export function pickOnSheet(initiator, items, count) {
  const sheet = listSheet(initiator);
  if (!sheet) return null;
  finishPick(initiator, false);
  return new Promise((resolve) => {
    picks.set(initiator, { sheet, count, resolve, ids: new Set(items.map((item) => item.id)), chosen: new Set() });
    redraw(sheet);
  });
}

export function finishPick(initiator, accepted) {
  const pick = picks.get(initiator);
  if (!pick) return;
  picks.delete(initiator);
  pick.resolve(accepted ? [...pick.chosen] : []);
  redraw(pick.sheet);
}

export function togglePick(initiator, id) {
  const pick = picks.get(initiator);
  if (!pick?.ids.has(id)) return;
  if (!pick.chosen.delete(id)) pick.chosen.add(id);
  if (pick.chosen.size >= pick.count) finishPick(initiator, true);
  else redraw(pick.sheet);
}

export function cancelPicks(sheet) {
  for (const item of sheet.actor?.items ?? []) {
    if (picks.get(item)?.sheet === sheet) finishPick(item, false);
  }
}
