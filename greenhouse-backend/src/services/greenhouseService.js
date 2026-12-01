const { randomUUID } = require('node:crypto');
const pool = require('../config/db');
const {
  ALLOWED_ACTUATORS,
  validateActuatorCommand
} = require('../rules/actuatorRules');
const { validateTelemetryPayload } = require('../rules/telemetryRules');
const {
  ALERT_DEDUP_MINUTES,
  PUMP_PULSE_SECONDS,
  OVERRIDE_TIMEOUT_SECONDS,
  evaluateTelemetryRules
} = require('../rules/ruleEngine');

const HARDWARE_CATEGORY_MAP = {
  IRRIGATION_PUMP: 'PUMP',
  VENTILATION_FAN: 'FAN',
  SHADE_NET: 'SHADE_NET'
};

const toNumber = (value) => (value === null || value === undefined ? null : Number(value));

const formatActuatorStatus = (actuatorType, action) => {
  if (actuatorType === 'SHADE_NET') {
    return action === 'TURN_ON' ? 'OPEN' : 'CLOSED';
  }
  return action === 'TURN_ON' ? 'ON' : 'OFF';
};

const getLatestWaterTankLevel = async (dbClient = pool) => {
  const { rows } = await dbClient.query(
    `
      SELECT water_tank_level
      FROM telemetry
      WHERE water_tank_level IS NOT NULL
      ORDER BY recorded_at DESC
      LIMIT 1
    `
  );

  return rows.length > 0 ? Number(rows[0].water_tank_level) : null;
};

const getZoneActuatorStatesMap = async (zoneId, dbClient = pool) => {
  const { rows } = await dbClient.query(
    `
      SELECT DISTINCT ON (d.hardware_category)
        d.hardware_category,
        ac.actuator_type,
        ac.action,
        ac.mode,
        ac.execution_status,
        ac.created_at
      FROM devices d
      LEFT JOIN actuator_commands ac ON ac.device_id = d.id
      WHERE d.zone_id = $1
        AND d.device_type = 'ACTUATOR_RELAY'
      ORDER BY d.hardware_category, ac.created_at DESC NULLS LAST
    `,
    [zoneId]
  );

  const lastPumpStopResult = await dbClient.query(
    `
      SELECT ac.created_at
      FROM actuator_commands ac
      JOIN devices d ON d.id = ac.device_id
      WHERE d.zone_id = $1
        AND ac.actuator_type = 'IRRIGATION_PUMP'
        AND ac.action = 'TURN_OFF'
      ORDER BY ac.created_at DESC
      LIMIT 1
    `,
    [zoneId]
  );

  const states = {
    IRRIGATION_PUMP: {
      isOn: false,
      status: 'OFF',
      mode: 'AUTO',
      isManualOverride: false,
      lastStoppedAt: lastPumpStopResult.rows[0]?.created_at || null
    },
    VENTILATION_FAN: {
      isOn: false,
      status: 'OFF',
      mode: 'AUTO',
      isManualOverride: false
    },
    SHADE_NET: {
      isOn: false,
      status: 'CLOSED',
      mode: 'AUTO',
      isManualOverride: false
    }
  };

  for (const row of rows) {
    const type =
      row.actuator_type ||
      Object.keys(HARDWARE_CATEGORY_MAP).find(
        (key) => HARDWARE_CATEGORY_MAP[key] === row.hardware_category
      );

    if (!type || !states[type]) continue;

    const isOn = row.action === 'TURN_ON' && row.execution_status !== 'COMPLETED';
    const isManualOverride =
      row.mode === 'MANUAL_OVERRIDE' &&
      row.execution_status === 'EXECUTING' &&
      row.created_at &&
      (Date.now() - new Date(row.created_at).getTime()) / 1000 < OVERRIDE_TIMEOUT_SECONDS;

    states[type] = {
      ...states[type],
      isOn,
      status: formatActuatorStatus(type, isOn ? 'TURN_ON' : 'TURN_OFF'),
      mode: isManualOverride ? 'MANUAL_OVERRIDE' : 'AUTO',
      isManualOverride,
      updatedAt: row.created_at || null
    };
  }

  return states;
};

const raiseIncidentIfNotDuplicate = async (
  dbClient,
  { zoneId, deviceId = null, code, priority, description }
) => {
  const existing = await dbClient.query(
    `
      SELECT id
      FROM incidents
      WHERE zone_id = $1
        AND status IN ('OPEN', 'IN_PROGRESS')
        AND description LIKE $2
        AND created_at >= NOW() - ($3 * INTERVAL '1 minute')
      LIMIT 1
    `,
    [zoneId, `[${code}]%`, ALERT_DEDUP_MINUTES]
  );

  if (existing.rows.length > 0) {
    return null;
  }

  const { rows } = await dbClient.query(
    `
      INSERT INTO incidents (
        zone_id,
        device_id,
        description,
        priority,
        status
      )
      VALUES ($1, $2, $3, $4, 'OPEN')
      RETURNING id, zone_id, description, priority, status, created_at
    `,
    [zoneId, deviceId, description, priority]
  );

  return rows[0];
};

const getLatestTelemetry = async (zoneId) => {
  const query = `
    SELECT
      z.zone_code,
      z.name AS zone_name,
      z.status,
      t.recorded_at,
      t.temperature,
      t.air_humidity,
      t.soil_humidity,
      t.light_lux,
      t.ec_value,
      t.ph_value,
      t.water_tank_level
    FROM zones z
    JOIN devices d
      ON d.zone_id = z.id
      AND d.device_type = 'SENSOR_NODE'
    JOIN LATERAL (
      SELECT *
      FROM telemetry
      WHERE device_id = d.id
      ORDER BY recorded_at DESC
      LIMIT 1
    ) t ON TRUE
    WHERE z.zone_code = $1
    ORDER BY t.recorded_at DESC
    LIMIT 1
  `;

  const { rows } = await pool.query(query, [zoneId]);

  if (rows.length === 0) {
    return null;
  }

  const row = rows[0];

  return {
    zoneId: row.zone_code,
    zoneName: row.zone_name,
    status: row.status,
    recordedAt: row.recorded_at,
    metrics: {
      temperature: toNumber(row.temperature),
      airHumidity: toNumber(row.air_humidity),
      soilHumidity: toNumber(row.soil_humidity),
      lightLux: toNumber(row.light_lux),
      ecValue: toNumber(row.ec_value),
      phValue: toNumber(row.ph_value),
      waterTankLevel: toNumber(row.water_tank_level)
    }
  };
};

const getTelemetryHistory = async (zoneCode, limit = 24) => {
  const safeLimit = Math.min(Math.max(Number(limit) || 24, 1), 200);

  const zoneResult = await pool.query(
    'SELECT id, zone_code, name FROM zones WHERE zone_code = $1 LIMIT 1',
    [zoneCode]
  );

  if (zoneResult.rows.length === 0) {
    return null;
  }

  const { rows } = await pool.query(
    `
      SELECT
        t.recorded_at,
        t.temperature,
        t.air_humidity,
        t.soil_humidity,
        t.light_lux,
        t.ec_value,
        t.ph_value,
        t.water_tank_level
      FROM telemetry t
      JOIN devices d ON d.id = t.device_id
      JOIN zones z ON z.id = d.zone_id
      WHERE z.zone_code = $1
      ORDER BY t.recorded_at DESC
      LIMIT $2
    `,
    [zoneCode, safeLimit]
  );

  return rows.reverse().map((row) => ({
    recordedAt: row.recorded_at,
    temperature: toNumber(row.temperature),
    airHumidity: toNumber(row.air_humidity),
    soilHumidity: toNumber(row.soil_humidity),
    lightLux: toNumber(row.light_lux),
    ecValue: toNumber(row.ec_value),
    phValue: toNumber(row.ph_value),
    waterTankLevel: toNumber(row.water_tank_level)
  }));
};

const getZoneActuators = async (zoneCode) => {
  const zoneResult = await pool.query(
    'SELECT id FROM zones WHERE zone_code = $1 LIMIT 1',
    [zoneCode]
  );

  if (zoneResult.rows.length === 0) {
    return null;
  }

  return getZoneActuatorStatesMap(zoneResult.rows[0].id);
};

const getZoneThresholds = async (zoneCode) => {
  const { rows } = await pool.query(
    `
      SELECT
        z.zone_code,
        th.temp_optimal_min,
        th.temp_optimal_max,
        th.temp_critical_high,
        th.soil_humid_min,
        th.soil_humid_max,
        th.target_ec,
        th.target_ph_min,
        th.target_ph_max,
        th.updated_at
      FROM zones z
      JOIN thresholds th ON th.zone_id = z.id
      WHERE z.zone_code = $1
      LIMIT 1
    `,
    [zoneCode]
  );

  if (rows.length === 0) return null;

  const row = rows[0];
  return {
    zoneId: row.zone_code,
    tempOptimalMin: toNumber(row.temp_optimal_min),
    tempOptimalMax: toNumber(row.temp_optimal_max),
    tempCriticalHigh: toNumber(row.temp_critical_high),
    soilHumidMin: toNumber(row.soil_humid_min),
    soilHumidMax: toNumber(row.soil_humid_max),
    targetEc: toNumber(row.target_ec),
    targetPhMin: toNumber(row.target_ph_min),
    targetPhMax: toNumber(row.target_ph_max),
    updatedAt: row.updated_at
  };
};

const updateZoneThresholds = async (zoneCode, payload) => {
  const {
    tempOptimalMin,
    tempOptimalMax,
    tempCriticalHigh,
    soilHumidMin,
    soilHumidMax,
    targetEc,
    targetPhMin,
    targetPhMax
  } = payload || {};

  const numericFields = [
    tempOptimalMin,
    tempOptimalMax,
    tempCriticalHigh,
    soilHumidMin,
    soilHumidMax,
    targetEc,
    targetPhMin,
    targetPhMax
  ];

  if (numericFields.some((val) => typeof val !== 'number' || !Number.isFinite(val))) {
    return {
      success: false,
      status: 422,
      errorCode: 'ERR_INVALID_THRESHOLDS',
      message: 'Tất cả các trường ngưỡng phải là số hợp lệ.'
    };
  }

  if (
    soilHumidMin < 0 ||
    soilHumidMax > 100 ||
    targetEc < 0 ||
    targetPhMin < 0 ||
    targetPhMax > 14 ||
    tempOptimalMin >= tempOptimalMax ||
    tempCriticalHigh <= tempOptimalMax ||
    soilHumidMin >= soilHumidMax ||
    targetPhMin >= targetPhMax
  ) {
    return {
      success: false,
      status: 422,
      errorCode: 'ERR_INVALID_THRESHOLDS',
      message: 'Giá trị ngưỡng không hợp lệ (ngưỡng dưới phải nhỏ hơn ngưỡng trên và nằm trong dải đo cho phép).'
    };
  }

  const { rows } = await pool.query(
    `
      UPDATE thresholds th
      SET
        temp_optimal_min = $2,
        temp_optimal_max = $3,
        temp_critical_high = $4,
        soil_humid_min = $5,
        soil_humid_max = $6,
        target_ec = $7,
        target_ph_min = $8,
        target_ph_max = $9,
        updated_at = CURRENT_TIMESTAMP
      FROM zones z
      WHERE th.zone_id = z.id
        AND z.zone_code = $1
      RETURNING
        z.zone_code,
        th.temp_optimal_min,
        th.temp_optimal_max,
        th.temp_critical_high,
        th.soil_humid_min,
        th.soil_humid_max,
        th.target_ec,
        th.target_ph_min,
        th.target_ph_max,
        th.updated_at
    `,
    [
      zoneCode,
      tempOptimalMin,
      tempOptimalMax,
      tempCriticalHigh,
      soilHumidMin,
      soilHumidMax,
      targetEc,
      targetPhMin,
      targetPhMax
    ]
  );

  if (rows.length === 0) {
    return {
      success: false,
      status: 404,
      errorCode: 'ERR_ZONE_NOT_FOUND',
      message: `Không tìm thấy cấu hình ngưỡng cho khu vực ${zoneCode}.`
    };
  }

  const row = rows[0];
  return {
    success: true,
    status: 200,
    data: {
      zoneId: row.zone_code,
      tempOptimalMin: toNumber(row.temp_optimal_min),
      tempOptimalMax: toNumber(row.temp_optimal_max),
      tempCriticalHigh: toNumber(row.temp_critical_high),
      soilHumidMin: toNumber(row.soil_humid_min),
      soilHumidMax: toNumber(row.soil_humid_max),
      targetEc: toNumber(row.target_ec),
      targetPhMin: toNumber(row.target_ph_min),
      targetPhMax: toNumber(row.target_ph_max),
      updatedAt: row.updated_at
    }
  };
};

const getIncidents = async (zoneCode = null) => {
  const params = [];
  let whereClause = '';

  if (zoneCode) {
    params.push(zoneCode);
    whereClause = 'WHERE z.zone_code = $1';
  }

  const { rows } = await pool.query(
    `
      SELECT
        i.id,
        z.zone_code,
        z.name AS zone_name,
        i.description,
        i.priority,
        i.status,
        i.created_at
      FROM incidents i
      JOIN zones z ON z.id = i.zone_id
      ${whereClause}
      ORDER BY i.created_at DESC
      LIMIT 50
    `,
    params
  );

  return rows.map((row) => {
    const codeMatch = row.description.match(/^\[([A-Z0-9_]+)\]\s*(.*)$/);
    return {
      id: Number(row.id),
      zoneId: row.zone_code,
      zoneName: row.zone_name,
      code: codeMatch ? codeMatch[1] : 'INCIDENT',
      message: codeMatch ? codeMatch[2] : row.description,
      priority: row.priority,
      status: row.status,
      createdAt: row.created_at
    };
  });
};

const resolveIncident = async (incidentId) => {
  const { rows } = await pool.query(
    `
      UPDATE incidents
      SET status = 'RESOLVED'
      WHERE id = $1
      RETURNING id, status
    `,
    [incidentId]
  );

  return rows.length > 0 ? rows[0] : null;
};

const controlActuator = async (payload) => {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const { zoneId, actuatorType, action } = payload || {};
    const zoneResult = zoneId
      ? await client.query('SELECT id FROM zones WHERE zone_code = $1 LIMIT 1', [zoneId])
      : { rows: [] };

    const zoneExists = zoneResult.rows.length > 0;
    const waterTankLevel = await getLatestWaterTankLevel(client);

    const validation = validateActuatorCommand({
      zoneExists,
      waterTankLevel,
      supportedActuators: ALLOWED_ACTUATORS,
      payload
    });

    if (!validation.valid) {
      await client.query('ROLLBACK');
      return {
        success: false,
        status: validation.status,
        errorCode: validation.errorCode,
        message: validation.message
      };
    }

    const hardwareCategory = HARDWARE_CATEGORY_MAP[actuatorType];
    const durationSeconds =
      actuatorType === 'IRRIGATION_PUMP' && action === 'TURN_ON'
        ? PUMP_PULSE_SECONDS
        : null;

    const deviceResult = await client.query(
      `
        SELECT d.id
        FROM devices d
        WHERE d.zone_id = $1
          AND d.hardware_category = $2
          AND d.device_type = 'ACTUATOR_RELAY'
          AND d.status = 'ACTIVE'
        LIMIT 1
      `,
      [zoneResult.rows[0].id, hardwareCategory]
    );

    if (deviceResult.rows.length === 0) {
      await client.query('ROLLBACK');

      return {
        success: false,
        status: 404,
        errorCode: 'ERR_ACTUATOR_DEVICE_NOT_FOUND',
        message: `Không tìm thấy thiết bị ${actuatorType} đang hoạt động tại khu vực ${zoneId}.`
      };
    }

    const commandId = `CMD-${randomUUID()}`;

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
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `,
      [
        deviceResult.rows[0].id,
        commandId,
        actuatorType,
        action,
        durationSeconds,
        'MANUAL_OVERRIDE',
        'EXECUTING'
      ]
    );

    await client.query('COMMIT');

    const actuatorStatus = formatActuatorStatus(actuatorType, action);

    return {
      success: true,
      status: 200,
      message: `Lệnh điều khiển ${actuatorType} thành công (${action}).`,
      data: {
        commandId,
        zoneId,
        actuatorType,
        action,
        actuatorStatus,
        status: 'EXECUTING',
        executedAt: new Date().toISOString()
      }
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const ingestTelemetry = async (payload) => {
  const validation = validateTelemetryPayload(payload);

  if (!validation.valid) {
    if (payload && typeof payload.deviceCode === 'string' && payload.deviceCode.trim()) {
      try {
        const deviceRes = await pool.query(
          `
            SELECT id, zone_id
            FROM devices
            WHERE device_code = $1 AND device_type = 'SENSOR_NODE'
            LIMIT 1
          `,
          [payload.deviceCode.trim()]
        );
        if (deviceRes.rows.length > 0) {
          const dev = deviceRes.rows[0];
          await raiseIncidentIfNotDuplicate(pool, {
            zoneId: dev.zone_id,
            deviceId: dev.id,
            code: 'ERR_SENSOR_MALFUNCTION',
            priority: 'HIGH',
            description: `[ERR_SENSOR_MALFUNCTION] Thiết bị ${payload.deviceCode} gửi dữ liệu lỗi: ${validation.message}`
          });
        }
      } catch (logError) {
        console.error('Không thể ghi nhận sự cố cảm biến lỗi:', logError.message);
      }
    }

    return {
      success: false,
      status: validation.status,
      errorCode: validation.errorCode,
      message: validation.message
    };
  }

  const {
    deviceCode,
    recordedAt,
    temperature,
    airHumidity,
    soilHumidity,
    lightLux = null,
    ecValue = null,
    phValue = null,
    waterTankLevel = null
  } = payload;

  const recordedTimestamp = recordedAt
    ? new Date(recordedAt).toISOString()
    : new Date().toISOString();

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const deviceResult = await client.query(
      `
        SELECT d.id, d.zone_id, d.status, z.zone_code
        FROM devices d
        JOIN zones z ON z.id = d.zone_id
        WHERE d.device_code = $1
          AND d.device_type = 'SENSOR_NODE'
        LIMIT 1
      `,
      [deviceCode]
    );

    if (deviceResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return {
        success: false,
        status: 404,
        errorCode: 'ERR_DEVICE_NOT_FOUND',
        message: `Không tìm thấy cảm biến ${deviceCode}.`
      };
    }

    const device = deviceResult.rows[0];
    if (device.status === 'FAULTY' || device.status === 'MAINTENANCE') {
      await client.query('ROLLBACK');
      return {
        success: false,
        status: 403,
        errorCode: 'ERR_DEVICE_DISABLED',
        message: `Thiết bị ${deviceCode} đang ở trạng thái ${device.status}.`
      };
    }

    const insertResult = await client.query(
      `
        INSERT INTO telemetry (
          device_id,
          recorded_at,
          temperature,
          air_humidity,
          soil_humidity,
          light_lux,
          ec_value,
          ph_value,
          water_tank_level
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (device_id, recorded_at) DO NOTHING
        RETURNING recorded_at
      `,
      [
        device.id,
        recordedTimestamp,
        temperature,
        airHumidity,
        soilHumidity,
        lightLux,
        ecValue,
        phValue,
        waterTankLevel
      ]
    );

    await client.query(
      `
        UPDATE devices
        SET last_seen_at = CURRENT_TIMESTAMP,
            status = 'ACTIVE'
        WHERE id = $1
      `,
      [device.id]
    );

    const isDuplicate = insertResult.rows.length === 0;
    let automationSummary = { zoneStatus: null, commandsIssued: [], alertsRaised: [] };

    if (!isDuplicate) {
      const thresholdResult = await client.query(
        `
          SELECT
            temp_optimal_min,
            temp_optimal_max,
            temp_critical_high,
            soil_humid_min,
            soil_humid_max
          FROM thresholds
          WHERE zone_id = $1
          LIMIT 1
        `,
        [device.zone_id]
      );

      const thRow = thresholdResult.rows[0];
      const thresholds = thRow
        ? {
            tempOptimalMin: toNumber(thRow.temp_optimal_min),
            tempOptimalMax: toNumber(thRow.temp_optimal_max),
            tempCriticalHigh: toNumber(thRow.temp_critical_high),
            soilHumidMin: toNumber(thRow.soil_humid_min),
            soilHumidMax: toNumber(thRow.soil_humid_max)
          }
        : {};

      const actuatorStates = await getZoneActuatorStatesMap(device.zone_id, client);
      const effectiveTankLevel =
        waterTankLevel !== null && waterTankLevel !== undefined
          ? waterTankLevel
          : await getLatestWaterTankLevel(client);

      const ruleResult = evaluateTelemetryRules({
        metrics: {
          temperature,
          airHumidity,
          soilHumidity,
          waterTankLevel: effectiveTankLevel
        },
        thresholds,
        pumpState: {
          isRunning: actuatorStates.IRRIGATION_PUMP.isOn,
          lastStoppedAt: actuatorStates.IRRIGATION_PUMP.lastStoppedAt,
          isManualOverride: actuatorStates.IRRIGATION_PUMP.isManualOverride
        },
        fanState: {
          isOn: actuatorStates.VENTILATION_FAN.isOn,
          isManualOverride: actuatorStates.VENTILATION_FAN.isManualOverride
        },
        shadeState: {
          isOn: actuatorStates.SHADE_NET.isOn,
          isManualOverride: actuatorStates.SHADE_NET.isManualOverride
        }
      });

      await client.query(
        'UPDATE zones SET status = $1 WHERE id = $2',
        [ruleResult.zoneStatus, device.zone_id]
      );

      for (const cmd of ruleResult.commandsToIssue) {
        const hardwareCategory = HARDWARE_CATEGORY_MAP[cmd.actuatorType];
        const actDeviceRes = await client.query(
          `
            SELECT id
            FROM devices
            WHERE zone_id = $1
              AND hardware_category = $2
              AND device_type = 'ACTUATOR_RELAY'
              AND status = 'ACTIVE'
            LIMIT 1
          `,
          [device.zone_id, hardwareCategory]
        );

        if (actDeviceRes.rows.length > 0) {
          const commandId = `CMD-${randomUUID()}`;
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
              VALUES ($1, $2, $3, $4, $5, 'AUTO', $6)
            `,
            [
              actDeviceRes.rows[0].id,
              commandId,
              cmd.actuatorType,
              cmd.action,
              cmd.durationSeconds,
              cmd.action === 'TURN_ON' ? 'EXECUTING' : 'COMPLETED'
            ]
          );
          automationSummary.commandsIssued.push({ commandId, ...cmd });
        }
      }

      for (const alert of ruleResult.alertsToRaise) {
        const created = await raiseIncidentIfNotDuplicate(client, {
          zoneId: device.zone_id,
          deviceId: device.id,
          code: alert.code,
          priority: alert.priority,
          description: alert.description
        });
        if (created) {
          automationSummary.alertsRaised.push(alert.code);
        }
      }

      automationSummary.zoneStatus = ruleResult.zoneStatus;
    }

    await client.query('COMMIT');

    return {
      success: true,
      status: isDuplicate ? 200 : 201,
      message: isDuplicate
        ? 'Bản ghi telemetry trùng lặp đã được bỏ qua.'
        : 'Đã tiếp nhận và lưu dữ liệu telemetry.',
      data: {
        deviceCode,
        zoneId: device.zone_code,
        recordedAt: recordedTimestamp,
        duplicate: isDuplicate,
        automation: automationSummary
      }
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

module.exports = {
  getLatestTelemetry,
  getTelemetryHistory,
  getZoneActuators,
  getZoneThresholds,
  updateZoneThresholds,
  getIncidents,
  resolveIncident,
  controlActuator,
  ingestTelemetry,
  raiseIncidentIfNotDuplicate
};
