// リポジトリ直下の .env を読み込む。Node 標準の process.loadEnvFile を使い、依存を足さない。

import { fileURLToPath } from "node:url";

/** リポジトリ直下の .env（packages/env/src から 3 つ上）。実行したディレクトリによらず同じファイルを読む。 */
export const DEFAULT_ENV_PATH = fileURLToPath(new URL("../../../.env", import.meta.url));

/**
 * R23・R24: .env があれば読み込んで true を返す。無ければ何もせず false を返す。
 * 既に設定されている環境変数は上書きしない（process.loadEnvFile の挙動）。
 */
export function loadDotEnv(path: string = DEFAULT_ENV_PATH): boolean {
  try {
    process.loadEnvFile(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}
