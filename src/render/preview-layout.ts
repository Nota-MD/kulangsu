const observers = new WeakMap<HTMLElement, { panel: HTMLElement; observer: ResizeObserver }>();

function applyMargin(block: HTMLElement, panel: HTMLElement): void {
  const height = panel.getBoundingClientRect().height;
  const extra = block.classList.contains("md-diagram") ? 40 : 50;
  block.style.marginBottom = `${Math.ceil(height + extra)}px`;
}

export function syncPreviewPanelLayout(block: HTMLElement): void {
  const panel = block.querySelector<HTMLElement>(":scope > .md-fences-adv-panel");
  const active =
    block.classList.contains("md-fences-advanced") &&
    block.classList.contains("md-focus");
  const current = observers.get(block);
  if (!panel || !active) {
    if (current) {
      current.observer.disconnect();
      observers.delete(block);
    }
    if (block.style.marginBottom) block.style.removeProperty("margin-bottom");
    return;
  }
  applyMargin(block, panel);
  if (current?.panel === panel) return;
  current?.observer.disconnect();
  const observer = new ResizeObserver(() => applyMargin(block, panel));
  observer.observe(panel);
  observers.set(block, { panel, observer });
}

export function releasePreviewPanelLayout(block: HTMLElement): void {
  const current = observers.get(block);
  if (!current) return;
  current.observer.disconnect();
  observers.delete(block);
}
