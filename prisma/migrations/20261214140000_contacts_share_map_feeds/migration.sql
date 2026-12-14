-- Per data owner opt-out for the Google Maps Partner Program and OpenStreetMap feeds.
-- Existing data owners stay in both feeds.

ALTER TABLE `contacts`
  ADD COLUMN `ShareGoogleMaps` TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN `ShareOpenStreetMap` TINYINT(1) NOT NULL DEFAULT 1;
