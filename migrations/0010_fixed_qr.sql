-- A lecturer may choose a QR code that stays the same for the whole check-in (1) instead of one that changes every 10 seconds (0).
ALTER TABLE meetings ADD COLUMN qr_static INTEGER NOT NULL DEFAULT 0;
