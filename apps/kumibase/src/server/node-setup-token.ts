import { constants } from "node:fs";
import { mkdir, open } from "node:fs/promises";
import { dirname } from "node:path";

import { SetupToken } from "@kumibase/platform-domain";

import { privateDirectoryPath } from "./node-log-store.ts";

/** The bootstrap credential is a private file, never an operational log record. */
export async function localSetupToken(path: string): Promise<string> {
  privateDirectoryPath(path);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  let file;
  try {
    file = await open(path, "wx", 0o600);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    const existing = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const info = await existing.stat();
      if (!info.isFile() || info.nlink !== 1 || info.size > 512 || (info.mode & 0o077) !== 0)
        throw new Error("unsafe_setup_token_file", { cause: error });
      return SetupToken.of((await existing.readFile("utf8")).trim()).value;
    } finally {
      await existing.close();
    }
  }
  try {
    const token = SetupToken.generate().value;
    await file.writeFile(token + "\n", "utf8");
    await file.sync();
    return token;
  } finally {
    await file.close();
  }
}
