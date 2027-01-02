const { ipcMain } = require('electron');
const { save } = require('../../database/db.js');
const { db } = require('./db.js');
const { loadRulesData } = require('./rulesLoader.js');

function queryRows(sql, params) {
  const result = db().exec(sql, params);
  return result.length ? result[0].values : [];
}

function lastId() {
  return queryRows('SELECT last_insert_rowid()')[0][0];
}

function ensureCategory(cat) {
  const found = queryRows('SELECT id FROM blueprint_categories WHERE name = ?', [cat.name]);
  if (found.length) return { id: found[0][0], created: false };
  db().run('INSERT INTO blueprint_categories (name, type) VALUES (?, ?)', [cat.name, cat.type]);
  return { id: lastId(), created: true };
}

// Each built-in rule file is added once. After that the database is the only
// source, so renames, edits and deletes made by the user are never undone.
function seedFromRules() {
  const { categories, blueprints } = loadRulesData();

  db().run('CREATE TABLE IF NOT EXISTS blueprint_seed_log (seed_key TEXT PRIMARY KEY)');

  const logged = new Set(queryRows('SELECT seed_key FROM blueprint_seed_log').map(r => r[0]));
  const firstRun = logged.size === 0;
  const oldCategories = new Set(queryRows('SELECT name FROM blueprint_categories').map(r => r[0]));
  const oldBlueprints = new Set(queryRows(
    `SELECT bc.name, b.name FROM blueprints b
     JOIN blueprint_categories bc ON b.category_id = bc.id`
  ).map(r => r[0] + '\n' + r[1]));

  let catCount = 0;
  let bpCount = 0;
  let logCount = 0;

  for (const cat of categories) {
    for (const bp of blueprints[cat.name] || []) {
      if (logged.has(bp.seedKey)) continue;

      const alreadyThere = oldBlueprints.has(cat.name + '\n' + bp.name);
      const handledByOldSeed = firstRun && oldCategories.has(cat.name);

      if (!alreadyThere && !handledByOldSeed) {
        const category = ensureCategory(cat);
        if (category.created) catCount++;
        db().run(
          'INSERT INTO blueprints (category_id, name, description, pseudo_code, tags) VALUES (?, ?, ?, ?, ?)',
          [category.id, bp.name, bp.description, bp.pseudo_code, bp.tags]
        );
        bpCount++;
      }

      db().run('INSERT OR IGNORE INTO blueprint_seed_log (seed_key) VALUES (?)', [bp.seedKey]);
      logCount++;
    }
  }

  if (logCount) save();

  if (catCount === 0 && bpCount === 0) {
    return { seeded: false, reason: 'Already seeded' };
  }
  return { seeded: true, categories: catCount, blueprints: bpCount };
}

function register() {
  // ── Category CRUD ──

  ipcMain.handle('blueprint:getCategories', () => {
    return queryRows(`
      SELECT bc.id, bc.name, bc.type, bc.created_at,
             (SELECT COUNT(*) FROM blueprints b WHERE b.category_id = bc.id) AS blueprint_count
      FROM blueprint_categories bc ORDER BY bc.type, bc.name
    `).map(r => ({
      id: r[0], name: r[1], type: r[2], createdAt: r[3], blueprintCount: r[4],
    }));
  });

  ipcMain.handle('blueprint:createCategory', (event, { name, type }) => {
    db().run('INSERT INTO blueprint_categories (name, type) VALUES (?, ?)', [name, type]);
    const id = lastId();
    save();
    return { id };
  });

  ipcMain.handle('blueprint:renameCategory', (event, { id, name }) => {
    db().run('UPDATE blueprint_categories SET name = ? WHERE id = ?', [name, id]);
    save();
    return { success: true };
  });

  ipcMain.handle('blueprint:deleteCategory', (event, { id }) => {
    db().run('DELETE FROM blueprints WHERE category_id = ?', [id]);
    db().run('DELETE FROM blueprint_categories WHERE id = ?', [id]);
    save();
    return { success: true };
  });

  // ── Blueprint CRUD ──

  ipcMain.handle('blueprint:getByCategory', (event, { categoryId }) => {
    return queryRows(
      'SELECT id, category_id, name, description, tags, created_at, updated_at FROM blueprints WHERE category_id = ? ORDER BY name',
      [categoryId]
    ).map(r => ({
      id: r[0], categoryId: r[1], name: r[2], description: r[3],
      tags: r[4], createdAt: r[5], updatedAt: r[6],
    }));
  });

  ipcMain.handle('blueprint:getOne', (event, { id }) => {
    const rows = queryRows('SELECT * FROM blueprints WHERE id = ?', [id]);
    if (!rows.length) return null;
    const r = rows[0];
    return {
      id: r[0], categoryId: r[1], name: r[2], description: r[3],
      pseudoCode: r[4], tags: r[5], createdAt: r[6], updatedAt: r[7],
    };
  });

  ipcMain.handle('blueprint:create', (event, { categoryId, name, description, pseudoCode, tags }) => {
    db().run(
      'INSERT INTO blueprints (category_id, name, description, pseudo_code, tags) VALUES (?, ?, ?, ?, ?)',
      [categoryId, name, description || '', pseudoCode, tags || '']
    );
    const id = lastId();
    save();
    return { id };
  });

  ipcMain.handle('blueprint:update', (event, { id, name, description, pseudoCode, tags, categoryId }) => {
    db().run(
      'UPDATE blueprints SET name=?, description=?, pseudo_code=?, tags=?, category_id=?, updated_at=datetime(\'now\') WHERE id=?',
      [name, description || '', pseudoCode, tags || '', categoryId, id]
    );
    save();
    return { success: true };
  });

  ipcMain.handle('blueprint:delete', (event, { id }) => {
    db().run('DELETE FROM blueprints WHERE id = ?', [id]);
    save();
    return { success: true };
  });

  // ── Search ──

  ipcMain.handle('blueprint:search', (event, { query }) => {
    if (!query || !query.trim()) return [];
    const q = '%' + query.trim() + '%';
    return queryRows(
      `SELECT b.id, b.name, b.description, b.tags, bc.name AS category_name, bc.type
       FROM blueprints b JOIN blueprint_categories bc ON b.category_id = bc.id
       WHERE b.name LIKE ? OR b.description LIKE ? OR b.tags LIKE ?
       ORDER BY b.name LIMIT 50`,
      [q, q, q]
    ).map(r => ({
      id: r[0], name: r[1], description: r[2], tags: r[3],
      categoryName: r[4], type: r[5],
    }));
  });

  // ── Seed ──

  ipcMain.handle('blueprint:seed', () => seedFromRules());
}

module.exports = { register };