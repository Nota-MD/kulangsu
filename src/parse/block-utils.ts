export function frontMatterEnd(lines: string[]): number {
  if (lines[0]?.trim() !== "---") return -1;
  for (let index = 1; index < lines.length; index += 1) {
    const value = lines[index]!.trim();
    if (value === "---" || value === "...") {
      if (index === 1) return -1;
      const inner = lines.slice(1, index);
      const allBlank = inner.every((line) => line.trim() === "");
      const yamlLike = inner.some((line) =>
        /^[ \t]*(?:[A-Za-z0-9_.-]+[ \t]*:|-[ \t]|#)/.test(line),
      );
      return allBlank || yamlLike ? index : -1;
    }
  }
  return -1;
}
