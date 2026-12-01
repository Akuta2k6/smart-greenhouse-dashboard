const express = require('express');
const router = express.Router();

const deviceAuth = require('../middleware/deviceAuth');
const {
  getTelemetryLatest,
  getTelemetryHistoryHandler,
  getZoneThresholdsHandler,
  updateZoneThresholdsHandler,
  getIncidentsHandler,
  resolveIncidentHandler,
  postTelemetry
} = require('../controllers/telemetryController');

const {
  getZoneActuatorsHandler,
  controlActuatorHandler
} = require('../controllers/actuatorController');

router.post(
  '/greenhouse/telemetry',
  deviceAuth,
  postTelemetry
);

router.get(
  '/greenhouse/zones/:zoneId/telemetry/latest',
  getTelemetryLatest
);

router.get(
  '/greenhouse/zones/:zoneId/telemetry/history',
  getTelemetryHistoryHandler
);

router.get(
  '/greenhouse/zones/:zoneId/actuators',
  getZoneActuatorsHandler
);

router.get(
  '/greenhouse/zones/:zoneId/thresholds',
  getZoneThresholdsHandler
);

router.put(
  '/greenhouse/zones/:zoneId/thresholds',
  updateZoneThresholdsHandler
);

router.get(
  '/greenhouse/incidents',
  getIncidentsHandler
);

router.patch(
  '/greenhouse/incidents/:incidentId/resolve',
  resolveIncidentHandler
);

router.post(
  '/greenhouse/actuators/control',
  controlActuatorHandler
);

module.exports = router;
