// Keep the browser's relative path as an evidence label. Never request a disk path.
export function picked(files) {
  return Array.from(files, (file) => ({
    file,
    name: file.webkitRelativePath || file.name,
  }));
}

export async function dropped(transfer) {
  // Capture entries synchronously while the drop event still owns the data store.
  const items = Array.from(transfer.items || [])
    .filter((item) => item.kind === "file")
    .map((item) => item.webkitGetAsEntry?.() || item.getAsFile());
  if (!items.length) return picked(transfer.files);
  const result = [];
  async function visit(entry, parent = "") {
    if (!entry) return;
    const name = parent + entry.name;
    try {
      if (entry.isDirectory) {
        const reader = entry.createReader();
        for (;;) {
          const batch = await new Promise((ok, fail) =>
            reader.readEntries(ok, fail),
          );
          if (!batch.length) break;
          for (const child of batch) await visit(child, name + "/");
        }
      } else {
        const file = entry.isFile
          ? await new Promise((ok, fail) => entry.file(ok, fail))
          : entry;
        result.push({ name, file });
      }
    } catch {
      result.push({ name, error: "읽기 권한이나 경로를 확인하세요." });
    }
  }
  for (const item of items) await visit(item);
  return result;
}
