const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  PUMP_PULSE_SECONDS,
  isPumpInCooldown,
  evaluateTelemetryRules
} = require('../src/rules/ruleEngine');
const { validateActuatorCommand } = require('../src/rules/actuatorRules');

test('Rule Engine tự động bật bơm 120s khi đất khô và bồn nước đủ', () => {
  const result = evaluateTelemetryRules({
    metrics: {
      temperature: 23.0,
      airHumidity: 68.0,
      soilHumidity: 52.0,
      waterTankLevel: 70.0
    },
    thresholds: {
      tempOptimalMax: 25.0,
      tempCriticalHigh: 30.0,
      soilHumidMin: 60.0,
      soilHumidMax: 75.0
    },
    pumpState: { isRunning: false, lastStoppedAt: null, isManualOverride: false }
  });

  assert.equal(result.zoneStatus, 'WARNING');
  assert.equal(result.commandsToIssue.length, 1);
  assert.equal(result.commandsToIssue[0].actuatorType, 'IRRIGATION_PUMP');
  assert.equal(result.commandsToIssue[0].action, 'TURN_ON');
  assert.equal(result.commandsToIssue[0].durationSeconds, PUMP_PULSE_SECONDS);
});

test('Rule Engine không bật bơm khi đang trong thời gian cooldown 15 phút', () => {
  const nowMs = Date.now();
  const fiveMinutesAgo = new Date(nowMs - 5 * 60 * 1000).toISOString();

  assert.equal(isPumpInCooldown(fiveMinutesAgo, nowMs), true);

  const result = evaluateTelemetryRules({
    metrics: {
      temperature: 23.0,
      airHumidity: 68.0,
      soilHumidity: 50.0,
      waterTankLevel: 70.0
    },
    thresholds: { soilHumidMin: 60.0, soilHumidMax: 75.0 },
    pumpState: { isRunning: false, lastStoppedAt: fiveMinutesAgo, isManualOverride: false },
    nowMs
  });

  assert.equal(
    result.commandsToIssue.some((c) => c.actuatorType === 'IRRIGATION_PUMP'),
    false
  );
});

test('Rule Engine tắt bơm sớm và cảnh báo úng rễ khi độ ẩm đất >= 75%', () => {
  const result = evaluateTelemetryRules({
    metrics: {
      temperature: 22.0,
      airHumidity: 70.0,
      soilHumidity: 78.0,
      waterTankLevel: 70.0
    },
    thresholds: { soilHumidMin: 60.0, soilHumidMax: 75.0 },
    pumpState: { isRunning: true, lastStoppedAt: null, isManualOverride: false }
  });

  assert.equal(result.commandsToIssue[0].actuatorType, 'IRRIGATION_PUMP');
  assert.equal(result.commandsToIssue[0].action, 'TURN_OFF');
  assert.equal(result.alertsToRaise.some((a) => a.code === 'ERR_ROOT_ROT_RISK'), true);
});

test('Rule Engine áp dụng hysteresis cho quạt thông gió (không tắt khi ẩm vẫn > 75%)', () => {
  const keepOnResult = evaluateTelemetryRules({
    metrics: {
      temperature: 24.5,
      airHumidity: 77.0,
      soilHumidity: 65.0,
      waterTankLevel: 70.0
    },
    thresholds: { tempOptimalMax: 25.0, tempCriticalHigh: 30.0 },
    fanState: { isOn: true, isManualOverride: false }
  });

  assert.equal(
    keepOnResult.commandsToIssue.some((c) => c.actuatorType === 'VENTILATION_FAN'),
    false
  );

  const turnOffResult = evaluateTelemetryRules({
    metrics: {
      temperature: 23.5,
      airHumidity: 74.0,
      soilHumidity: 65.0,
      waterTankLevel: 70.0
    },
    thresholds: { tempOptimalMax: 25.0, tempCriticalHigh: 30.0 },
    fanState: { isOn: true, isManualOverride: false }
  });

  assert.equal(turnOffResult.commandsToIssue[0].actuatorType, 'VENTILATION_FAN');
  assert.equal(turnOffResult.commandsToIssue[0].action, 'TURN_OFF');
});

test('validateActuatorCommand chặn bật bơm khi chưa có dữ liệu mực nước (null) hoặc < 15%', () => {
  const unknownTank = validateActuatorCommand({
    zoneExists: true,
    waterTankLevel: null,
    payload: {
      zoneId: 'ZONE-STRAWBERRY-01',
      actuatorType: 'IRRIGATION_PUMP',
      action: 'TURN_ON'
    }
  });
  assert.equal(unknownTank.valid, false);
  assert.equal(unknownTank.errorCode, 'ERR_WATER_TANK_UNKNOWN');

  const lowTank = validateActuatorCommand({
    zoneExists: true,
    waterTankLevel: 12.0,
    payload: {
      zoneId: 'ZONE-STRAWBERRY-01',
      actuatorType: 'IRRIGATION_PUMP',
      action: 'TURN_ON'
    }
  });
  assert.equal(lowTank.valid, false);
  assert.equal(lowTank.errorCode, 'ERR_WATER_TANK_DEPLETED');
});

