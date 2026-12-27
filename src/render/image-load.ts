import { stripCacheQuery } from "./image-resolve.ts";

export interface ImageLoadStore {
  loaded: Set<string>;
  failed: Set<string>;
  epoch: number;
  reset(): void;
}

export function createImageLoadStore(): ImageLoadStore {
  const store: ImageLoadStore = {
    loaded: new Set<string>(),
    failed: new Set<string>(),
    epoch: 0,
    reset() {
      store.loaded.clear();
      store.failed.clear();
      store.epoch += 1;
    },
  };
  return store;
}

const defaultStore = createImageLoadStore();

export function defaultImageLoadStore(): ImageLoadStore {
  return defaultStore;
}

export function imageLoadKey(url: string): string {
  return stripCacheQuery(url);
}

export function applyImageLoadState(
  outer: HTMLElement,
  image: HTMLImageElement,
  loadUrl: string,
  store: ImageLoadStore,
): void {
  if (!loadUrl) return;
  const key = imageLoadKey(loadUrl);
  const sync = (): void => {
    if (store.loaded.has(key)) {
      outer.classList.add("md-img-loaded");
      outer.classList.remove("md-img-error");
      outer.setAttribute("data-image-state", "loaded");
      outer.removeAttribute("data-hint");
      return;
    }
    if (store.failed.has(key)) {
      outer.classList.add("md-img-error");
      outer.classList.remove("md-img-loaded");
      outer.setAttribute("data-image-state", "error");
      outer.setAttribute("data-hint", "image load failed");
      return;
    }
    outer.classList.remove("md-img-loaded", "md-img-error");
    outer.setAttribute("data-image-state", "loading");
  };
  if (store.loaded.has(key) || store.failed.has(key)) {
    sync();
    return;
  }
  outer.setAttribute("data-image-state", "loading");
  image.addEventListener("load", () => {
    if (image.getAttribute("data-load-key") !== key) return;
    store.loaded.add(key);
    store.failed.delete(key);
    sync();
  });
  image.addEventListener("error", () => {
    if (image.getAttribute("data-load-key") !== key) return;
    store.failed.add(key);
    store.loaded.delete(key);
    sync();
  });
}

export function refreshImageElements(
  root: HTMLElement,
  store: ImageLoadStore,
  cacheBust?: number,
): void {
  store.failed.clear();
  store.loaded.clear();
  store.epoch += 1;
  for (const image of Array.from(root.querySelectorAll<HTMLImageElement>("img[data-image-src]"))) {
    const raw = image.getAttribute("data-image-src") ?? "";
    if (!raw) continue;
    const base = stripCacheQuery(raw);
    const next = cacheBust
      ? `${base}${base.includes("?") ? "&" : "?"}lastModify=${Math.floor(cacheBust)}`
      : base;
    image.setAttribute("data-load-key", imageLoadKey(next));
    image.src = next;
  }
}
