const fs = require('node:fs');
const path = require('node:path');

function getBackupDirectory() {
  return process.env.BACKUP_DIR || path.join(__dirname, '..', 'backups');
}

function createDatabaseBackup(db, directory = getBackupDirectory()) {
  fs.mkdirSync(directory, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `encomiendas-${stamp}.sqlite`;
  const target = path.resolve(directory, filename);

  // VACUUM INTO genera una copia consistente incluso cuando SQLite usa WAL.
  db.prepare('VACUUM INTO ?').run(target);
  return { filename, path: target };
}

function restoreLatestBackup(databasePath, directory = getBackupDirectory()) {
  if (!fs.existsSync(directory)) return null;
  const candidates = fs.readdirSync(directory)
    .filter((name) => /^encomiendas-.*\.sqlite$/.test(name))
    .sort()
    .reverse();
  if (!candidates.length) return null;

  const source = path.resolve(directory, candidates[0]);
  const target = path.resolve(databasePath);
  if (source === target) return null;

  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.rmSync(target + suffix, { force: true }); } catch {}
  }
  fs.copyFileSync(source, target);
  return { filename: candidates[0], path: source };
}

module.exports = { createDatabaseBackup, getBackupDirectory, restoreLatestBackup };
