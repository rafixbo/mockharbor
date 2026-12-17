'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const SCAN_DIRS = ['src', 'public', 'scripts', 'test'];

const SECRET_PATTERNS = [
  { name: 'GitHub personal access token', pattern: /ghp_[A-Za-z0-9]{20,}/ },
  { name: 'GitHub OAuth token', pattern: /gho_[A-Za-z0-9]{20,}/ },
  { name: 'AWS access key id', pattern: /AKIA[0-9A-Z]{16}/ },
  {
    name: 'private key block',
    pattern: /BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY/,
  },
  {
    name: 'hardcoded credential assignment',
    pattern: /pass(?:word|wd)\s*[:=]\s*['"][^'"]{4,}['"]/i,
  },
];

function collectJsFiles(dir, out) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue;
      collectJsFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      out.push(full);
    }
  }
  return out;
}

function main() {
  const files = [];
  for (const dir of SCAN_DIRS) {
    collectJsFiles(path.join(ROOT, dir), files);
  }
  files.sort();

  const failures = [];
  const self = path.resolve(__filename);

  for (const file of files) {
    const relative = path.relative(ROOT, file);
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch (error) {
      const detail = error.stderr ? error.stderr.toString().trim() : error.message;
      failures.push(`${relative}: syntax check failed\n${detail}`);
      continue;
    }

    if (path.resolve(file) === self) continue;
    const content = fs.readFileSync(file, 'utf8');
    for (const { name, pattern } of SECRET_PATTERNS) {
      if (pattern.test(content)) {
        failures.push(`${relative}: possible secret (${name})`);
      }
    }
  }

  if (failures.length > 0) {
    console.error(`lint failed (${failures.length} problem(s)):`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exitCode = 1;
    return;
  }

  console.log(`lint ok: ${files.length} files checked`);
}

main();
