const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

require('dotenv').config({
  path: path.resolve(__dirname, '../.env')
});

const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_PORT = Number(process.env.DB_PORT || 5432);
const DB_NAME = process.env.DB_NAME || 'smart_greenhouse_db';
const DB_USER = process.env.DB_USER;
const DB_PASSWORD = process.env.DB_PASSWORD;
const DB_SSL = process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : false;

if (!DB_USER || !DB_PASSWORD) {
  console.error('Thiếu DB_USER hoặc DB_PASSWORD trong greenhouse-backend/.env');
  process.exit(1);
}

const isReset = process.argv.includes('--reset');

const ensureDatabaseExists = async () => {
  const adminClient = new Client({
    host: DB_HOST,
    port: DB_PORT,
    database: 'postgres',
    user: DB_USER,
    password: DB_PASSWORD,
    ssl: DB_SSL
  });

  try {
    await adminClient.connect();
    const { rows } = await adminClient.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [DB_NAME]
    );

    if (rows.length === 0) {
      const safeDbName = DB_NAME.replace(/[^a-zA-Z0-9_]/g, '');
      await adminClient.query(`CREATE DATABASE "${safeDbName}"`);
      console.log(`Đã tạo database mới: ${safeDbName}`);
    } else {
      console.log(`Database "${DB_NAME}" đã tồn tại.`);
    }
  } catch (error) {
    console.warn(`Bỏ qua bước tự tạo database (${error.message}). Sẽ thử kết nối trực tiếp tới "${DB_NAME}".`);
  } finally {
    await adminClient.end().catch(() => {});
  }
};

const run = async () => {
  await ensureDatabaseExists();

  const client = new Client({
    host: DB_HOST,
    port: DB_PORT,
    database: DB_NAME,
    user: DB_USER,
    password: DB_PASSWORD,
    ssl: DB_SSL
  });

  await client.connect();

  try {
    if (isReset) {
      console.log('Đang reset schema public để tạo lại 10 bảng sạch...');
      await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    }

    const migrationSql = fs.readFileSync(
      path.resolve(__dirname, 'migrations/001_initial_schema.sql'),
      'utf8'
    );
    const seedSql = fs.readFileSync(
      path.resolve(__dirname, 'seeds/001_initial_data.sql'),
      'utf8'
    );

    await client.query(migrationSql);
    console.log('Đã chạy migration: 001_initial_schema.sql (10 bảng).');

    await client.query(seedSql);
    console.log('Đã chạy seed: 001_initial_data.sql (3 zones, 12 devices, thresholds, telemetry).');

    const { rows } = await client.query(
      `
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
        ORDER BY table_name
      `
    );

    console.log(`Tổng số bảng hiện có (${rows.length}): ${rows.map((r) => r.table_name).join(', ')}`);
  } finally {
    await client.end();
  }
};

run().catch((error) => {
  console.error('Lỗi thiết lập database:', error.message);
  process.exit(1);
});

