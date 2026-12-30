/** Small building blocks shared by the control center pages. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
export function button(text: string, className = 'cb-r04-button'): HTMLButtonElement {
  const node = el('button', className, text);
  node.type = 'button';
  return node;
}
/** Irreversible actions ask for a second click within five seconds. */
export function confirmButton(text: string, action: () => void) {
  const node = button(text);
  let timer: number | undefined;
  const reset = () => {
    window.clearTimeout(timer);
    timer = undefined;
    node.textContent = text;
  };
  node.addEventListener('click', () => {
    if (timer === undefined) {
      node.textContent = 'Emin misin? Silmek için yeniden tıkla';
      timer = window.setTimeout(reset, 5000);
      return;
    }
    reset();
    action();
  });
  return { node, reset };
}
export const date = (value: string) =>
  new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
