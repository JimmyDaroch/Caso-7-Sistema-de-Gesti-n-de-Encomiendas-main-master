const { getDb, closeDb } = require('../db');
const { createDatabaseBackup } = require('../utils/backup');

try {
  const backup = createDatabaseBackup(getDb());
  console.log(`[backup] Copia creada: ${backup.filename}`);
} finally {
  closeDb();
}
