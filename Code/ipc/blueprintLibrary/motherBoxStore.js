const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { TIERS } = require('./motherBoxData.js');

function filePath() {
  return path.join(app.getPath('userData'), 'blueprint-library', 'motherbox.json');
}

function write(tiers) {
  const file = filePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ tiers }, null, 2), 'utf-8');
  fs.renameSync(tmp, file);
}

function load() {
  const file = filePath();
  if (fs.existsSync(file)) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf-8'));
      if (data && Array.isArray(data.tiers)) return data.tiers;
    } catch (err) {
      console.error('[Main] Mother Box file is unreadable:', err.message);
    }
    fs.copyFileSync(file, file + '.corrupt-' + Date.now());
  }
  const tiers = JSON.parse(JSON.stringify(TIERS));
  write(tiers);
  return tiers;
}

function findCategory(tiers, tierId, categoryName) {
  const tier = tiers.find(t => t.id === tierId);
  const category = tier && tier.categories.find(c => c.name === categoryName);
  if (!category) throw new Error('Category not found');
  return category;
}

function saveItem({ tierId, category, originalName, item }) {
  const tiers = load();
  const target = findCategory(tiers, tierId, category);
  const next = {
    name: String(item.name || '').trim(),
    description: String(item.description || '').trim(),
    tags: (item.tags || []).map(t => String(t).trim()).filter(Boolean),
  };
  if (!next.name) throw new Error('A name is required');
  if (next.name !== originalName && target.items.some(i => i.name === next.name)) {
    throw new Error('That name already exists here');
  }
  if (originalName) {
    const index = target.items.findIndex(i => i.name === originalName);
    if (index === -1) throw new Error('Item not found');
    target.items[index] = next;
  } else {
    target.items.push(next);
  }
  write(tiers);
  return { success: true };
}

function deleteItem({ tierId, category, name }) {
  const tiers = load();
  const target = findCategory(tiers, tierId, category);
  target.items = target.items.filter(i => i.name !== name);
  write(tiers);
  return { success: true };
}

module.exports = { load, saveItem, deleteItem };