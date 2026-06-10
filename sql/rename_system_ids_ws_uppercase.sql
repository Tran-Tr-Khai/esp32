-- Migration: rename system_id from lowercase (ws2100, ws2700) to uppercase (WS2100, WS2700)
-- Run once against the database that hosts the waterAlarm schema.

-- wa_status_history
UPDATE waterAlarm.wa_status_history
SET system_id = 'WS2100'
WHERE system_id = 'ws2100';

UPDATE waterAlarm.wa_status_history
SET system_id = 'WS2700'
WHERE system_id = 'ws2700';

-- device_connection_log
UPDATE waterAlarm.device_connection_log
SET system_id = 'WS2100'
WHERE system_id = 'ws2100';

UPDATE waterAlarm.device_connection_log
SET system_id = 'WS2700'
WHERE system_id = 'ws2700';
