/** Give focus back after the confirmation closes, unless the person has already moved to another control. */
export function restoreDraftFocus(field: HTMLElement | null) {
  if (!field) return;
  const doc = field.ownerDocument;
  const closing = doc.activeElement;
  const idle = () => !doc.activeElement || doc.activeElement === doc.body;
  requestAnimationFrame(() => {
    if (field.isConnected && (idle() || doc.activeElement === closing)) field.focus();
  });
  // Removing the closing surface can leave focus on the page after its exit animation.
  window.setTimeout(() => {
    if (field.isConnected && idle()) field.focus();
  }, 300);
}
