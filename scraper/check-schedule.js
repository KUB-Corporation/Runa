'use strict';

const fs = require('fs');
const path = require('path');
const {
  getKyivTomorrowDateStr,
  isValidTomorrowRecord
} = require('./fetch-schedule');

const statusPath = path.resolve(__dirname, '..', 'app', 'www', 'status.json');
const status = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
const expectedTomorrow = getKyivTomorrowDateStr();

if (!status.updatedAt || !status.queues || ['mock', 'fallback_empty'].includes(status.sourceStatus)) {
  throw new Error('status.json is missing live schedule data');
}
if (!isValidTomorrowRecord(status.tomorrow, expectedTomorrow)) {
  throw new Error(`status.json has no complete tomorrow schedule for ${expectedTomorrow}`);
}

console.log(`[check] Tomorrow schedule valid for ${expectedTomorrow}: 12/12 subqueues.`);
