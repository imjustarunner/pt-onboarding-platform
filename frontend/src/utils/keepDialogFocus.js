// Native modal dialogs make the document inert. Wrap Tab at the edges so
// keyboard focus also stays out of browser chrome, including in nested modals.
export function keepDialogFocus(event) {
  const dialog = event.currentTarget;
  if (event.defaultPrevented || event.target.closest('dialog[open]') !== dialog) return;
  const tabbable = [...dialog.querySelectorAll(
    'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable="true"]'
  )].filter(element => element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length);
  const first = tabbable[0], last = tabbable.at(-1);
  const focused = dialog.ownerDocument.activeElement;
  if (!first) {
    event.preventDefault();
  } else if (event.shiftKey ? focused === first || !tabbable.includes(focused) : focused === last) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}
