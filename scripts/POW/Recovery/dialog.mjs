function limitChoices(element, count) {
  const boxes = [...element.querySelectorAll("input[name=recover]")];
  const update = () => {
    const full = boxes.filter((box) => box.checked).length >= count;
    for (const box of boxes) box.disabled = full && !box.checked;
  };
  for (const box of boxes) box.addEventListener("change", update);
  update();
}

export async function chooseExpended(items, count, template) {
  const content = await foundry.applications.handlebars.renderTemplate(template, {
    count,
    entries: items.map((item) => ({ id: item.id, name: item.name, img: item.img }))
  });
  return foundry.applications.api.DialogV2.wait({
    window: { title: "MERRITT_POW.Recovery.Title" },
    classes: ["merritt-pow", "recover-dialog"],
    content,
    buttons: [{
      action: "recover",
      label: "MERRITT_POW.Recovery.Recover",
      icon: "fa-solid fa-rotate-left",
      default: true,
      callback: (event, button) => [...button.form.querySelectorAll("input[name=recover]:checked")].map((input) => input.value)
    }],
    render: (event, dialog) => limitChoices(dialog.element, count)
  });
}
