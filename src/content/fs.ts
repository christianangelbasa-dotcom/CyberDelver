import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { ContentFs } from '../gen/content.js';

export type { ContentFs };

export function nodeContentFs(dataRoot: string): ContentFs {
  return {
    readText(relativePath: string): string {
      return readFileSync(join(dataRoot, relativePath), 'utf8');
    },
    list(relativeDir: string): string[] {
      return readdirSync(join(dataRoot, relativeDir));
    },
  };
}

export function readJson<T>(fs: ContentFs, relativePath: string): T {
  return JSON.parse(fs.readText(relativePath)) as T;
}
