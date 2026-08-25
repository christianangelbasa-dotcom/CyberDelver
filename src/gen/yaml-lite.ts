/**
 * Minimal YAML 1.2 subset for vault files.
 * Supports maps, lists, scalars, quoted keys, and `|` literal blocks
 * (required so ASCII `#` walls are not treated as comments).
 */

export type YamlValue =
  | null
  | boolean
  | number
  | string
  | YamlValue[]
  | { [key: string]: YamlValue };

type Line = { raw: string; indent: number; content: string };

function indentOf(s: string): number {
  let n = 0;
  while (n < s.length && s[n] === ' ') n++;
  return n;
}

function stripComment(content: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && content[i - 1] !== '\\') inDouble = !inDouble;
    else if (ch === '#' && !inSingle && !inDouble) {
      if (i === 0 || content[i - 1] === ' ' || content[i - 1] === '\t') {
        return content.slice(0, i).trimEnd();
      }
    }
  }
  return content;
}

function preprocess(text: string): Line[] {
  return text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((raw) => {
      const indent = indentOf(raw);
      return { raw, indent, content: raw.slice(indent) };
    });
}

function unquote(s: string): string {
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function parseScalar(s: string): YamlValue {
  const t = s.trim();
  if (t === '' || t === 'null' || t === '~') return null;
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (/^-?\d+$/.test(t)) return Number.parseInt(t, 10);
  if (/^-?\d+\.\d+$/.test(t)) return Number.parseFloat(t);
  return unquote(t);
}

function isCommentOrBlank(line: Line): boolean {
  return line.content === '' || line.content.startsWith('#');
}

function parseKeyValue(content: string): { key: string; rest: string } | null {
  const m = content.match(/^((?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[A-Za-z0-9_.-]+))\s*:\s*(.*)$/);
  if (!m) return null;
  return { key: unquote(m[1]!), rest: m[2]! };
}

function parseBlock(lines: Line[], start: number, minIndent: number): { value: YamlValue; next: number } {
  let i = start;
  while (i < lines.length && isCommentOrBlank(lines[i]!)) i++;
  if (i >= lines.length) return { value: null, next: i };

  const first = lines[i]!;
  if (first.indent < minIndent) return { value: null, next: i };

  if (first.content.startsWith('- ')) {
    return parseList(lines, i, first.indent);
  }
  return parseMap(lines, i, first.indent);
}

function parseList(lines: Line[], start: number, indent: number): { value: YamlValue; next: number } {
  const out: YamlValue[] = [];
  let i = start;
  while (i < lines.length) {
    while (i < lines.length && isCommentOrBlank(lines[i]!)) i++;
    if (i >= lines.length) break;
    const line = lines[i]!;
    if (line.indent < indent) break;
    if (line.indent > indent) {
      throw new Error(`YAML list indent error at line ${i + 1}: ${line.raw}`);
    }
    if (!line.content.startsWith('- ')) break;
    const rest = stripComment(line.content.slice(2));
    const kv = parseKeyValue(rest);
    if (kv && kv.rest === '') {
      const nested = parseBlock(lines, i + 1, indent + 1);
      out.push({ [kv.key]: nested.value });
      i = nested.next;
    } else if (kv && (kv.rest === '|' || kv.rest === '>')) {
      const lit = parseLiteral(lines, i + 1, indent + 2);
      out.push({ [kv.key]: lit.value });
      i = lit.next;
    } else if (kv) {
      const child: { [k: string]: YamlValue } = { [kv.key]: parseScalar(kv.rest) };
      const nested = peekNestedMap(lines, i + 1, indent + 2, child);
      out.push(nested.value);
      i = nested.next;
    } else if (rest === '' || rest === '|' || rest === '>') {
      if (rest === '|' || rest === '>') {
        const lit = parseLiteral(lines, i + 1, indent + 2);
        out.push(lit.value);
        i = lit.next;
      } else {
        const nested = parseBlock(lines, i + 1, indent + 1);
        out.push(nested.value);
        i = nested.next;
      }
    } else {
      out.push(parseScalar(rest));
      i++;
    }
  }
  return { value: out, next: i };
}

function peekNestedMap(
  lines: Line[],
  start: number,
  indent: number,
  seed: { [k: string]: YamlValue },
): { value: { [k: string]: YamlValue }; next: number } {
  let i = start;
  while (i < lines.length && isCommentOrBlank(lines[i]!)) i++;
  if (i < lines.length && lines[i]!.indent >= indent && parseKeyValue(lines[i]!.content)) {
    const rest = parseMap(lines, i, indent);
    return { value: { ...seed, ...(rest.value as object) }, next: rest.next };
  }
  return { value: seed, next: start };
}

function parseMap(lines: Line[], start: number, indent: number): { value: YamlValue; next: number } {
  const out: { [key: string]: YamlValue } = {};
  let i = start;
  while (i < lines.length) {
    while (i < lines.length && isCommentOrBlank(lines[i]!)) i++;
    if (i >= lines.length) break;
    const line = lines[i]!;
    if (line.indent < indent) break;
    if (line.indent > indent) {
      throw new Error(`YAML map indent error at line ${i + 1}: ${line.raw}`);
    }
    if (line.content.startsWith('- ')) break;
    const kv = parseKeyValue(stripComment(line.content));
    if (!kv) {
      throw new Error(`YAML expected key: at line ${i + 1}: ${line.raw}`);
    }
    if (kv.rest === '|' || kv.rest === '>') {
      const lit = parseLiteral(lines, i + 1, indent + 1);
      out[kv.key] = lit.value;
      i = lit.next;
    } else if (kv.rest === '') {
      let j = i + 1;
      while (j < lines.length && isCommentOrBlank(lines[j]!)) j++;
      if (j < lines.length && lines[j]!.indent > indent) {
        const nested = parseBlock(lines, j, indent + 1);
        out[kv.key] = nested.value;
        i = nested.next;
      } else {
        out[kv.key] = null;
        i = j;
      }
    } else {
      out[kv.key] = parseScalar(kv.rest);
      i++;
    }
  }
  return { value: out, next: i };
}

function parseLiteral(lines: Line[], start: number, minIndent: number): { value: string; next: number } {
  const buf: string[] = [];
  let i = start;
  let blockIndent: number | null = null;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.content === '' && (i + 1 >= lines.length || lines[i + 1]!.indent < (blockIndent ?? minIndent))) {
      break;
    }
    if (line.content !== '' && line.indent < minIndent) break;
    if (line.content === '' && blockIndent === null) {
      buf.push('');
      i++;
      continue;
    }
    if (blockIndent === null) {
      if (line.content === '') {
        i++;
        continue;
      }
      blockIndent = line.indent;
    }
    if (line.indent < blockIndent && line.content !== '') break;
    buf.push(line.raw.slice(blockIndent));
    i++;
  }
  while (buf.length > 0 && buf[buf.length - 1] === '') buf.pop();
  return { value: buf.join('\n'), next: i };
}

export function parseYaml(text: string): YamlValue {
  const lines = preprocess(text);
  const { value } = parseBlock(lines, 0, 0);
  return value;
}

export function asRecord(v: YamlValue): { [key: string]: YamlValue } {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    throw new Error('YAML: expected mapping');
  }
  return v;
}

export function asString(v: YamlValue | undefined, fallback = ''): string {
  if (v === null || v === undefined) return fallback;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v);
  throw new Error('YAML: expected string');
}

export function asNumber(v: YamlValue | undefined, fallback: number): number {
  if (v === null || v === undefined) return fallback;
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  throw new Error('YAML: expected number');
}

export function asBoolean(v: YamlValue | undefined, fallback: boolean): boolean {
  if (v === null || v === undefined) return fallback;
  if (typeof v === 'boolean') return v;
  throw new Error('YAML: expected boolean');
}

export function asStringArray(v: YamlValue | undefined): string[] {
  if (v === null || v === undefined) return [];
  if (!Array.isArray(v)) throw new Error('YAML: expected list');
  return v.map((x) => asString(x));
}
