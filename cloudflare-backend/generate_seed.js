const fs = require('fs');
const path = require('path');

const htmlPath = path.join(__dirname, '..', 'ai_studio_standalone_index.html');
const outPath = path.join(__dirname, 'seed.sql');

const html = fs.readFileSync(htmlPath, 'utf8');

const perfMatch = html.match(/const SEED_PERFORMERS = (\[.*?\]);/);
const itemsMatch = html.match(/const SEED_ITEMS = (\[.*?\]);/);

if (!perfMatch || !itemsMatch) {
  throw new Error('Could not find SEED_PERFORMERS or SEED_ITEMS in ai_studio_standalone_index.html');
}

const performers = JSON.parse(perfMatch[1]);
const items = JSON.parse(itemsMatch[1]);

function sqlStr(val) {
  if (val === undefined || val === null) return "''";
  return "'" + String(val).replace(/'/g, "''") + "'";
}

const lines = [];
lines.push('-- Auto-generated D1 seed data from live Tradición Inventory snapshot');
lines.push('-- Performers: ' + performers.length + ' | Inventory Items: ' + items.length);
lines.push('');

for (const p of performers) {
  const email = (p.email || '').trim().toLowerCase();
  if (!email) continue;
  lines.push(
    `INSERT OR REPLACE INTO performers (email, name, pin, role, gender, excluded) VALUES (` +
    `${sqlStr(email)}, ${sqlStr((p.name || '').trim())}, ${sqlStr((p.pin || '2026').toString().trim())}, ` +
    `${sqlStr((p.role || 'Dancer').trim())}, ${sqlStr((p.gender || '').trim())}, ${p.excluded ? 1 : 0});`
  );
}

lines.push('');

for (let i = 0; i < items.length; i++) {
  const it = items[i];
  const rowIndex = Number.isInteger(it.rowIndex) ? it.rowIndex : (i + 2);
  lines.push(
    `INSERT OR REPLACE INTO inventory_items (row_index, item_id, description, pic_url, cost, status, notes, assigned, type, location, sex) VALUES (` +
    `${rowIndex}, ${sqlStr(it.id || '')}, ${sqlStr(it.description || 'Unlabeled Costume/Prop')}, ` +
    `${sqlStr(it.picUrl || '')}, ${sqlStr(it.cost || '')}, ${sqlStr(it.status || '-')}, ` +
    `${sqlStr(it.notes || '')}, ${sqlStr((it.assigned || '').trim().toLowerCase())}, ` +
    `${sqlStr(it.type || 'General')}, ${sqlStr(it.location || '')}, ${sqlStr(it.sex || '')});`
  );
}

fs.writeFileSync(outPath, lines.join('\n') + '\n', 'utf8');
console.log(`Generated ${outPath} with ${performers.length} performers and ${items.length} inventory items.`);
