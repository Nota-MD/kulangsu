import type { ImageMenuItem } from "./image-menu.ts";

function showMenu(
  document: Document,
  items: ImageMenuItem[],
  onAction: (action: string) => void,
): HTMLElement {
  const menu = document.createElement("div");
  menu.className = "ne-image-menu ty-image-menu";
  menu.setAttribute("role", "menu");
  const list = document.createElement("div");
  list.className = "ne-image-menu-list";
  for (const item of items) {
    if (item.separator) {
      const separator = document.createElement("div");
      separator.className = "ne-image-menu-separator";
      list.append(separator);
      continue;
    }
    if (item.children && item.children.length > 0) {
      const group = document.createElement("div");
      group.className = "ne-image-menu-group";
      const label = document.createElement("div");
      label.className = "ne-image-menu-submenu-label";
      label.textContent = item.label;
      const submenu = document.createElement("div");
      submenu.className = "ne-image-menu-submenu";
      for (const child of item.children) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "ne-image-menu-item";
        button.setAttribute("data-image-action", child.action ?? "");
        button.setAttribute("role", "menuitem");
        button.textContent = child.checked ? `${child.label} \u2713` : child.label;
        if (child.disabled) button.disabled = true;
        button.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (child.action) onAction(child.action);
        });
        submenu.append(button);
      }
      group.append(label, submenu);
      list.append(group);
      continue;
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ne-image-menu-item";
    button.setAttribute("data-image-action", item.action ?? "");
    button.setAttribute("role", "menuitem");
    button.textContent = item.checked ? `${item.label} \u2713` : item.label;
    if (item.disabled) button.disabled = true;
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (item.action) onAction(item.action);
    });
    list.append(button);
  }
  menu.append(list);
  return menu;
}

export function openImageContextMenu(
  document: Document,
  items: ImageMenuItem[],
  x: number,
  y: number,
  onAction: (action: string) => void,
): () => void {
  document.querySelectorAll(".ne-image-menu").forEach((node) => node.remove());
  const menu = showMenu(document, items, (action) => {
    cleanup();
    onAction(action);
  });
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  document.body.append(menu);
  const rect = menu.getBoundingClientRect();
  if (rect.right > window.innerWidth) {
    menu.style.left = `${Math.max(0, window.innerWidth - rect.width - 4)}px`;
  }
  if (rect.bottom > window.innerHeight) {
    menu.style.top = `${Math.max(0, window.innerHeight - rect.height - 4)}px`;
  }
  const onDocumentDown = (event: Event): void => {
    if (event.target instanceof Node && menu.contains(event.target)) return;
    cleanup();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") cleanup();
  };
  function cleanup(): void {
    menu.remove();
    document.removeEventListener("mousedown", onDocumentDown, true);
    document.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("blur", cleanup);
  }
  document.addEventListener("mousedown", onDocumentDown, true);
  document.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("blur", cleanup);
  return cleanup;
}
