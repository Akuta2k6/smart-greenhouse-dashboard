const { randomUUID } = require('node:crypto');
const pool = require('../config/db');
const {
  NODE_OFFLINE_SECONDS,
  OVERRIDE_TIMEOUT_SECONDS
} = require('../rules/ruleEngine');
const { raiseIncidentIfNotDuplicate } = require('./greenhouseService');

const runWatchdogCycle = async () => {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Auto-stop irrigation pumps whose pulse duration has expired
    const expiredPumps = await client.query(
      `
        SELECT ac.id, ac.device_id
        FROM actuator_commands ac
        WHERE ac.actuator_type = 'IRRIGATION_PUMP'
          AND ac.action = 'TURN_ON'
          AND ac.execution_status = 'EXECUTING'
          AND ac.duration_seconds IS NOT NULL
          AND ac.created_at + (ac.duration_seconds * INTERVAL '1 second') <= NOW()
      `
    );

    for (const row of expiredPumps.rows) {
      await client.query(
        `UPDATE actuator_commands SET execution_status = 'COMPLETED' WHERE id = $1`,
        [row.id]
      );
      await client.query(
        `
          INSERT INTO actuator_commands (
            device_id,
            command_id,
            actuator_type,
            action,
            duration_seconds,
            mode,
            execution_status
          )
          VALUES ($1, $2, 'IRRIGATION_PUMP', 'TURN_OFF', NULL, 'AUTO', 'COMPLETED')
        `,
        [row.device_id, `CMD-${randomUUID()}`]
      );
    }

    // 2. Expire MANUAL_OVERRIDE commands older than OVERRIDE_TIMEOUT_SECONDS
    await client.query(
      `
        UPDATE actuator_commands
        SET execution_status = 'COMPLETED'
        WHERE mode = 'MANUAL_OVERRIDE'
          AND execution_status = 'EXECUTING'
          AND created_at + ($1 * INTERVAL '1 second') <= NOW()
      `,
      [OVERRIDE_TIMEOUT_SECONDS]
    );

    // 3. Detect offline sensor nodes (> NODE_OFFLINE_SECONDS without telemetry)
    const offlineNodes = await client.query(
      `
        SELECT d.id, d.zone_id, d.device_code, z.zone_code
        FROM devices d
        JOIN zones z ON z.id = d.zone_id
        WHERE d.device_type = 'SENSOR_NODE'
          AND d.status = 'ACTIVE'
          AND d.last_seen_at IS NOT NULL
          AND d.last_seen_at + ($1 * INTERVAL '1 second') <= NOW()
      `,
      [NODE_OFFLINE_SECONDS]
    );

    for (const node of offlineNodes.rows) {
      await client.query(
        `UPDATE devices SET status = 'OFFLINE' WHERE id = $1`,
        [node.id]
      );
      await client.query(
        `UPDATE zones SET status = 'OFFLINE' WHERE id = $1`,
        [node.zone_id]
      );
      await raiseIncidentIfNotDuplicate(client, {
        zoneId: node.zone_id,
        deviceId: node.id,
        code: 'ERR_NODE_OFFLINE',
        priority: 'HIGH',
        description: `[ERR_NODE_OFFLINE] Cảm biến ${node.device_code} mất kết nối quá ${NODE_OFFLINE_SECONDS} giây.`
      });
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Lỗi Watchdog:', error.message);
  } finally {
    client.release();
  }
};

const startWatchdog = (intervalMs = 5000) => {
  const timer = setInterval(() => {
    runWatchdogCycle().catch((error) => {
      console.error('Lỗi chu kỳ Watchdog:', error.message);
    });
  }, intervalMs);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  return timer;
};

module.exports = {
  runWatchdogCycle,
  startWatchdog
};

