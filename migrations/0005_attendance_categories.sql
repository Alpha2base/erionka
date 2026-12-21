-- How each check-in was recorded (scanned QR, typed code, or marked by hand by a lecturer),
-- and whether a course is Compulsory, Elective or Optional.
ALTER TABLE checkins ADD COLUMN method TEXT;        -- 'scan', 'code' or 'manual'; older rows are empty
ALTER TABLE checkins ADD COLUMN marked_by TEXT;     -- the lecturer who marked it by hand
ALTER TABLE courses ADD COLUMN category TEXT NOT NULL DEFAULT 'C' CHECK (category IN ('C', 'E', 'O'));
