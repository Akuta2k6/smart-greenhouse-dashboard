const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateTelemetryPayload } = require('../src/rules/telemetryRules');

test('validateTelemetryPayload chấp nhận payload hợp lệ', () => {
  const result = validateTelemetryPayload({
    deviceCode: 'SNS-ZONE-01',
    recordedAt: '2026-11-26T09:00:00.000Z',
    temperature: 23.5,
    airHumidity: 68.0,
    soilHumidity: 62.0,
    waterTankLevel: 80.0
  });

  assert.equal(result.valid, true);
});

test('validateTelemetryPayload từ chối khi thiếu deviceCode', () => {
  const result = validateTelemetryPayload({
    temperature: 23.5,
    airHumidity: 68.0,
    soilHumidity: 62.0
  });

  assert.equal(result.valid, false);
  assert.equal(result.status, 400);
  assert.equal(result.errorCode, 'ERR_INVALID_DEVICE_CODE');
});

test('validateTelemetryPayload từ chối nhiệt độ lỗi cảm biến (-127°C)', () => {
  const result = validateTelemetryPayload({
    deviceCode: 'SNS-ZONE-01',
    temperature: -127,
    airHumidity: 68.0,
    soilHumidity: 62.0
  });

  assert.equal(result.valid, false);
  assert.equal(result.status, 422);
  assert.equal(result.errorCode, 'ERR_TELEMETRY_OUT_OF_RANGE');
});

test('validateTelemetryPayload từ chối độ ẩm vượt quá 100%', () => {
  const result = validateTelemetryPayload({
    deviceCode: 'SNS-ZONE-01',
    temperature: 23.5,
    airHumidity: 105,
    soilHumidity: 62.0
  });

  assert.equal(result.valid, false);
  assert.equal(result.status, 422);
  assert.equal(result.errorCode, 'ERR_TELEMETRY_OUT_OF_RANGE');
});

