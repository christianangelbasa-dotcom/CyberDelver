import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { ContentFs, FloorContent } from './content.js';
import { loadFloorContent } from './content.js';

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

export function loadFloorContentFromDisk(dataRoot: string): FloorContent {
  return loadFloorContent(nodeContentFs(dataRoot));
}
