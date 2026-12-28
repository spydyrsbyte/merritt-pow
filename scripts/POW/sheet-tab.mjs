const renders = new WeakMap();

function nextToken(sheet, id) {
  const tokens = renders.get(sheet) ?? {};
  tokens[id] = (tokens[id] ?? 0) + 1;
  renders.set(sheet, tokens);
  return tokens[id];
}

function removeTab(sheet, nav, id, group) {
  nav.querySelector(`[data-tab="${id}"]`)?.remove();
  nav.parentElement.querySelector(`.tab[data-group="${group}"][data-tab="${id}"]`)?.remove();
  if (sheet.tabGroups[group] !== id) return;
  const first = nav.querySelector("[data-tab]")?.dataset.tab;
  if (first) sheet.changeTab(first, group, { force: true });
}

function placeLink(nav, link, after) {
  const anchor = after.map((tab) => nav.querySelector(`[data-tab="${tab}"]`)).find(Boolean);
  if (anchor) anchor.after(link);
  else nav.append(link);
}

export async function injectTab(sheet, element, { id, label, template, context, onRender, group = "primary", after = [] }) {
  const nav = element.querySelector(`nav.sheet-navigation[data-group="${group}"]`);
  if (!nav) return;
  const token = nextToken(sheet, id);
  const data = context();
  const html = data ? await foundry.applications.handlebars.renderTemplate(template, data) : null;
  if (renders.get(sheet)[id] !== token || !nav.isConnected) return;
  if (html === null) {
    removeTab(sheet, nav, id, group);
    return;
  }

  const active = sheet.tabGroups[group] === id;
  let link = nav.querySelector(`[data-tab="${id}"]`);
  if (!link) {
    link = document.createElement("a");
    link.className = "item";
    link.dataset.tab = id;
    link.dataset.group = group;
    link.dataset.action = "tab";
    link.textContent = game.i18n.localize(label);
    placeLink(nav, link, after);
  }
  link.classList.toggle("active", active);

  const holder = document.createElement("template");
  holder.innerHTML = html.trim();
  const section = holder.content.firstElementChild;
  section.classList.toggle("active", active);
  const existing = nav.parentElement.querySelector(`.tab[data-group="${group}"][data-tab="${id}"]`);
  if (existing) existing.replaceWith(section);
  else nav.parentElement.append(section);
  if (active) {
    for (const other of nav.querySelectorAll(`[data-tab]:not([data-tab="${id}"])`)) other.classList.remove("active");
    for (const other of nav.parentElement.querySelectorAll(`.tab[data-group="${group}"]:not([data-tab="${id}"])`)) other.classList.remove("active");
  }

  onRender?.(section, sheet.isEditable);
}
