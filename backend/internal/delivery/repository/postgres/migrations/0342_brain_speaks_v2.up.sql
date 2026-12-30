-- Whether the connected Cyber Brain is known to serve the protocol v2. Once known it is not guessed again: a controller
-- that does not answer is then an outage, never a reason to speak the old protocol.
ALTER TABLE brain_connections
    ADD COLUMN speaks_v2 boolean NOT NULL DEFAULT false;
