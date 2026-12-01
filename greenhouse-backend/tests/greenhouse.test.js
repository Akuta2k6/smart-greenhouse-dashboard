
const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../server');
const pool = require('../src/config/db');

let server;
let baseUrl;

before(async () => {
  server = app.listen(0);

  await new Promise((resolve) => {
    server.once('listening', resolve);
  });

  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  server.closeAllConnections();

  await new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });

  await pool.end();
});

const sendRequest = async (path, options = {}) => {
  return fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers
    }
  });
};

test('GET telemetry của zone hợp lệ trả về HTTP 200', async () => {
  const response = await sendRequest(
    '/api/v1/greenhouse/zones/ZONE-STRAWBERRY-01/telemetry/latest'
  );

  assert.equal(response.status, 200);
});

test('GET telemetry của zone không tồn tại trả về HTTP 404', async () => {
  const response = await sendRequest(
    '/api/v1/greenhouse/zones/ZONE-INVALID/telemetry/latest'
  );

  assert.equal(response.status, 404);
});

test('Điều khiển actuator hợp lệ trả về HTTP 200', async () => {
  const response = await sendRequest(
    '/api/v1/greenhouse/actuators/control',
    {
      method: 'POST',
      body: JSON.stringify({
        zoneId: 'ZONE-STRAWBERRY-01',
        actuatorType: 'VENTILATION_FAN',
        action: 'TURN_OFF'
      })
    }
  );

  assert.equal(response.status, 200);
});

test('Điều khiển zone không tồn tại trả về HTTP 404', async () => {
  const response = await sendRequest(
    '/api/v1/greenhouse/actuators/control',
    {
      method: 'POST',
      body: JSON.stringify({
        zoneId: 'ZONE-INVALID',
        actuatorType: 'VENTILATION_FAN',
        action: 'TURN_ON'
      })
    }
  );

  assert.equal(response.status, 404);
});

test('Actuator không hợp lệ trả về HTTP 400', async () => {
  const response = await sendRequest(
    '/api/v1/greenhouse/actuators/control',
    {
      method: 'POST',
      body: JSON.stringify({
        zoneId: 'ZONE-STRAWBERRY-01',
        actuatorType: 'INVALID_ACTUATOR',
        action: 'TURN_ON'
      })
    }
  );

  assert.equal(response.status, 400);
});

test('Action không hợp lệ trả về HTTP 400', async () => {
  const response = await sendRequest(
    '/api/v1/greenhouse/actuators/control',
    {
      method: 'POST',
      body: JSON.stringify({
        zoneId: 'ZONE-STRAWBERRY-01',
        actuatorType: 'VENTILATION_FAN',
        action: 'INVALID_ACTION'
      })
    }
  );

  assert.equal(response.status, 400);
});

test('Máy bơm bị chặn khi mực nước dưới 15%', async () => {
  const lowTankTs = new Date(Date.now() + 60000).toISOString();
  await pool.query(
    `
      INSERT INTO telemetry (device_id, recorded_at, temperature, air_humidity, soil_humidity, water_tank_level)
      SELECT id, $1, 23.5, 68.0, 64.0, 10.0
      FROM devices WHERE device_code = 'SNS-ZONE-01'
    `,
    [lowTankTs]
  );

  try {
    const response = await sendRequest(
      '/api/v1/greenhouse/actuators/control',
      {
        method: 'POST',
        body: JSON.stringify({
          zoneId: 'ZONE-STRAWBERRY-01',
          actuatorType: 'IRRIGATION_PUMP',
          action: 'TURN_ON'
        })
      }
    );

    assert.equal(response.status, 400);
  } finally {
    await pool.query(
      `DELETE FROM telemetry WHERE recorded_at = $1`,
      [lowTankTs]
    );
  }
});


test('Máy bơm được lưu vào PostgreSQL với thời gian tưới tối đa 120 giây', async () => {
  const okTankTs = new Date(Date.now() + 65000).toISOString();
  let commandId;

  await pool.query(
    `
      INSERT INTO telemetry (device_id, recorded_at, temperature, air_humidity, soil_humidity, water_tank_level)
      SELECT id, $1, 23.5, 68.0, 64.0, 50.0
      FROM devices WHERE device_code = 'SNS-ZONE-01'
    `,
    [okTankTs]
  );

  try {
    const response = await sendRequest(
      '/api/v1/greenhouse/actuators/control',
      {
        method: 'POST',
        body: JSON.stringify({
          zoneId: 'ZONE-STRAWBERRY-01',
          actuatorType: 'IRRIGATION_PUMP',
          action: 'TURN_ON',
          durationSeconds: 500
        })
      }
    );

    const result = await response.json();

    assert.equal(response.status, 200);
    assert.equal(result.success, true);

    commandId = result.data.commandId;

    const { rows } = await pool.query(
      `
        SELECT actuator_type, action, duration_seconds, execution_status
        FROM actuator_commands
        WHERE command_id = $1
      `,
      [commandId]
    );

    assert.equal(rows.length, 1);
    assert.equal(rows[0].actuator_type, 'IRRIGATION_PUMP');
    assert.equal(rows[0].action, 'TURN_ON');
    assert.equal(rows[0].duration_seconds, 120);
    assert.equal(rows[0].execution_status, 'EXECUTING');
  } finally {
    if (commandId) {
      await pool.query(
        'DELETE FROM actuator_commands WHERE command_id = $1',
        [commandId]
      );
    }

    await pool.query(
      `DELETE FROM telemetry WHERE recorded_at = $1`,
      [okTankTs]
    );
  }
});

test('POST telemetry không có device token trả về HTTP 401', async () => {
  const response = await sendRequest('/api/v1/greenhouse/telemetry', {
    method: 'POST',
    body: JSON.stringify({
      deviceCode: 'SNS-ZONE-01',
      temperature: 23.5,
      airHumidity: 68.0,
      soilHumidity: 62.0
    })
  });

  assert.equal(response.status, 401);
});

test('POST telemetry ngoài dải đo (-127°C) trả về HTTP 422', async () => {
  const response = await sendRequest('/api/v1/greenhouse/telemetry', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.DEVICE_API_TOKEN || 'dev-device-token'}`
    },
    body: JSON.stringify({
      deviceCode: 'SNS-ZONE-01',
      temperature: -127,
      airHumidity: 68.0,
      soilHumidity: 62.0
    })
  });

  assert.equal(response.status, 422);
});

test('POST telemetry hợp lệ trả về 201 và gửi trùng (deviceCode, recordedAt) trả về 200', async () => {
  const recordedAt = '2026-11-26T09:00:00.000Z';
  const payload = {
    deviceCode: 'SNS-ZONE-01',
    recordedAt,
    temperature: 24.1,
    airHumidity: 67.5,
    soilHumidity: 61.0,
    lightLux: 25000,
    ecValue: 1.45,
    phValue: 6.0,
    waterTankLevel: 80.0
  };

  try {
    const firstResponse = await sendRequest('/api/v1/greenhouse/telemetry', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.DEVICE_API_TOKEN || 'dev-device-token'}`
      },
      body: JSON.stringify(payload)
    });

    const firstBody = await firstResponse.json();
    assert.equal(firstResponse.status, 201);
    assert.equal(firstBody.success, true);
    assert.equal(firstBody.data.duplicate, false);

    const secondResponse = await sendRequest('/api/v1/greenhouse/telemetry', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.DEVICE_API_TOKEN || 'dev-device-token'}`
      },
      body: JSON.stringify(payload)
    });

    const secondBody = await secondResponse.json();
    assert.equal(secondResponse.status, 200);
    assert.equal(secondBody.success, true);
    assert.equal(secondBody.data.duplicate, true);
  } finally {
    await pool.query(
      `
        DELETE FROM telemetry
        WHERE recorded_at = $1
          AND device_id = (SELECT id FROM devices WHERE device_code = 'SNS-ZONE-01')
      `,
      [recordedAt]
    );
  }
});
