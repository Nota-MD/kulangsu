let strictMode = true;

export function setStrictMode(enabled: boolean): void {
  strictMode = enabled;
}

export function isStrictMode(): boolean {
  return strictMode;
}
