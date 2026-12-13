// Emberfall Wardens — make.fun hand-in program (Node 22, standard library only).
//
// The game is a static, offline, turn-based tactics campaign under game/: five heroes
// (Warden, Lantern Archer, Ember Mage, Tide Medic, Skirmisher) fight ash-spawn across
// four missions on a 12x9 grid with terrain cover, high ground, ember hazards, attack
// previews, status effects, a protect-the-lantern holdout, a beacon run and a boss.
// This program's only job is the hand-in: copy game/ and screenshots/ beside this file
// into the output directory and write dossier.json with the kit's buildDossier, so the
// judge sees exactly the screenshots and source outline of the shipped game.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Outside the grader MAKEFUN_OUTPUT_DIR stands in for /output. Two runs over the same
// repository write byte-identical output: nothing here reads a clock, a random source
// or the network, and the dossier library sorts everything it lists.

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The gate's caps for this bounty. Only text_max_bytes shapes the dossier bytes; the
// rest make this program refuse exactly what the scorer would refuse (a fifth
// screenshot, an oversized image, a game tree past its file/byte/path budgets).
const gateCaps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyTree(name: string): void {
  const from = join(repoRoot, name);
  const to = join(outputDir, name);
  mkdirSync(to, { recursive: true });
  if (existsSync(from)) cpSync(from, to, { recursive: true });
}

function describeTree(name: string): string {
  const root = join(outputDir, name);
  let files = 0;
  let bytes = 0;
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) {
        files += 1;
        bytes += statSync(path).size;
      }
    }
  };
  if (existsSync(root)) walk(root);
  return `${name}/: ${files} file${files === 1 ? '' : 's'}, ${bytes} bytes`;
}

mkdirSync(outputDir, { recursive: true });
copyTree('game');
copyTree('screenshots');

try {
  const dossier = buildDossier(outputDir, gateCaps);
  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  console.log('Emberfall Wardens — hand-in complete');
  console.log(describeTree('game'));
  console.log(describeTree('screenshots'));
  console.log(`dossier.json: ${dossier.length} bytes`);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: buildDossier refused this entry: ${err.message}`);
    console.error('Check screenshots/ holds 3-4 JPEG/PNG images at most 256 KiB each,');
    console.error('and game/index.html exists with every reference inside game/.');
    process.exitCode = 1;
  } else {
    throw err;
  }
}
