import fs from "node:fs";
import path from "node:path";

export function writeConfigJson(f: string, next: object, maybeBackup: (copy: () => void) => void) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  maybeBackup(() => fs.copyFileSync(f, `${f}.bak`));
  const tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
  try {
    fs.renameSync(tmp, f);
  } catch {
    // Windows can refuse the swap while another process has the file open; fall back to a plain copy.
    fs.copyFileSync(tmp, f);
    fs.rmSync(tmp, { force: true });
  }
}
