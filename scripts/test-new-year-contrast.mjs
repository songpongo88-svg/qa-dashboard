import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { festivalThemeFor } from '../src/festivalThemes/model.mjs';
import { resolveLoginTheme } from '../src/loginThemes/model.mjs';

// Check the shared preview/dashboard palette against both themed surfaces
// and plain white rows (the Agent Performance table uses bg-white).
const css = readFileSync(new URL('../src/festivalThemes/festival.css', import.meta.url), 'utf8');
const block = css.match(/\[data-qa-festival-preview="festival-new-year"\]\)\s*\{([^}]+)\}/)?.[1];
assert.ok(block, 'New Year palette is present');
const palette = Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[a-f0-9]{6});/gi)].map(([, name, hex]) => [name, hex]));
function luminance(hex) {
  assert.match(hex, /^#[\da-f]{6}$/i);
  const channels = hex.slice(1).match(/../g).map(pair => parseInt(pair, 16) / 255)
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}
function readable(fg, bg) {
  const [a, b] = [luminance(fg), luminance(bg)].sort((x, y) => x - y);
  const ratio = (b + 0.05) / (a + 0.05);
  assert.ok(ratio >= 4.5, fg + ' on ' + bg + ' contrast ' + ratio.toFixed(2));
}
for (const bg of ['#ffffff', palette['special-card'], palette['special-inset'], palette['special-sidebar'], palette['special-page']]) {
  for (const token of ['special-ink', 'special-muted', 'special-accent', 'qa-theme-700']) readable(palette[token], bg);
}
readable(palette['festival-nav-ink'], palette['festival-nav']);
readable(palette['special-accent-ink'], palette['special-accent']);
const festivalId = 'festival-new-year';
const login = resolveLoginTheme(null, { festivalId });
assert.equal(login.id, festivalId);
assert.equal(login.image, festivalThemeFor(festivalId).image);
assert.ok(luminance(login.pale) > 0.8);
for (const fg of [login.deep, login.accent]) {
  readable(fg, '#ffffff');
  readable(fg, login.pale);
}
console.log('PASS New Year dashboard, sidebar and login palette contrast');
