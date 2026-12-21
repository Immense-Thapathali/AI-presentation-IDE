#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(process.env.PRESENT_PROJECT_DIR || './project');
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const issues = [];
try {
  const deck = read('deck.json');
  const ids = new Set();
  for (const [index, entry] of (deck.slides || []).entries()) {
    const id = String(entry.id || '');
    if (!id) { issues.push({ severity: 'error', message: `Slide ${index + 1} has no id` }); continue; }
    if (ids.has(id)) issues.push({ severity: 'error', slide_id: id, message: 'Duplicate slide id' });
    ids.add(id);
    const directory = path.resolve(root, entry.directory || `slides/${id}`);
    if (!directory.startsWith(root + path.sep)) { issues.push({ severity: 'error', slide_id: id, message: 'Slide directory escapes project root' }); continue; }
    const source = path.join(directory, 'slide.json');
    if (!fs.existsSync(source)) { issues.push({ severity: 'error', slide_id: id, message: 'Missing slide.json' }); continue; }
    const slide = JSON.parse(fs.readFileSync(source, 'utf8'));
    if (!slide.title?.trim()) issues.push({ severity: 'error', slide_id: id, message: 'Slide title is empty' });
    const elementIds = new Set();
    for (const el of slide.elements || []) {
      if (!el.id) issues.push({ severity: 'error', slide_id: id, message: 'Element has no id' });
      if (elementIds.has(el.id)) issues.push({ severity: 'error', slide_id: id, element_id: el.id, message: 'Duplicate element id' });
      elementIds.add(el.id);
      if (!['eyebrow','title','subtitle','body','equation','cards','diagram','image'].includes(el.type)) issues.push({ severity: 'warning', slide_id: id, element_id: el.id, message: `Unknown element type: ${el.type}` });
      const validGeometry = ['x','y','w','h'].every((k) => Number.isFinite(el[k]));
      if (!validGeometry) issues.push({ severity: 'error', slide_id: id, element_id: el.id, message: 'Geometry must contain numeric x, y, w, h' });
      else if (el.x < 0 || el.y < 0 || el.w <= 0 || el.h <= 0 || el.x + el.w > 100 || el.y + el.h > 100) issues.push({ severity: 'warning', slide_id: id, element_id: el.id, message: 'Element extends beyond the 16:9 slide bounds' });
      if (['title','subtitle','body','equation'].includes(el.type) && !el.text?.trim()) issues.push({ severity: 'warning', slide_id: id, element_id: el.id, message: 'Text element is empty' });
      if (el.type === 'image' && el.assetUrl) {
        const name = path.basename(decodeURIComponent(String(el.assetUrl).split('/').pop()));
        if (!fs.existsSync(path.join(root, 'assets', name))) issues.push({ severity: 'error', slide_id: id, element_id: el.id, message: `Missing image asset: ${name}` });
      }
    }
  }
  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  console.log(JSON.stringify({ project: root, slides: ids.size, valid: errors === 0, errors, warnings, issues }, null, 2));
  process.exitCode = errors ? 1 : 0;
} catch (error) {
  console.error(`Present validation failed: ${error.message}`);
  process.exitCode = 2;
}
