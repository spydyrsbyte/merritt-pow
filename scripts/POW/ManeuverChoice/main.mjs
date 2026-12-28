export async function chooseManeuvers({ title, choices, confirm }) {
  const { createFormGroup, createSelectInput } = foundry.applications.fields;
  const content = choices.map(({ name, label, items }) => {
    const options = items.map((item) => ({ value: item.id, label: game.i18n.format("MERRITT_POW.ManeuverChoice.Entry", { name: item.name, level: item.system.level }) }));
    return createFormGroup({ label, input: createSelectInput({ name, options, value: options[0]?.value }), localize: true }).outerHTML;
  }).join("");
  return foundry.applications.api.DialogV2.prompt({
    window: { title },
    classes: ["merritt-pow", "maneuver-choice-dialog"],
    content,
    ok: {
      label: confirm,
      callback: (event, button) => Object.fromEntries(choices.map(({ name }) => [name, button.form.elements[name].value]))
    },
    rejectClose: false
  });
}
