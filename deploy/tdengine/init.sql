-- SPDX-FileCopyrightText: 2026 object not found
-- SPDX-License-Identifier: MIT

CREATE DATABASE IF NOT EXISTS onfenergy PRECISION 'ms' KEEP 3650;
CREATE STABLE IF NOT EXISTS onfenergy.samples (ts TIMESTAMP, power_kw DOUBLE, soc DOUBLE, temperature_c DOUBLE, load_kw DOUBLE, pv_kw DOUBLE, grid_kw DOUBLE) TAGS (tenant_id BIGINT, station_id BIGINT, device_id BIGINT);
