-- Back office presentation for a token id (GET /metadata/:id.json): a skill
-- released from the back office gets its own name, art and story instead of
-- the effect type's defaults. Every column is optional; NULL keeps the default.
CREATE TABLE skill_meta (
  skill_id int PRIMARY KEY CHECK (skill_id > 0),
  name text,
  description text,
  image text CHECK (image IS NULL OR image ~ '^https://'),
  featured_number int CHECK (featured_number BETWEEN 1 AND 25),
  updated_at timestamptz NOT NULL DEFAULT now()
);
