-- The text of the button once the person has agreed; empty: the site's default.
ALTER TABLE event_page_gates
    ADD COLUMN agreed_text text NOT NULL DEFAULT ''
        CONSTRAINT event_page_gates_agreed_text_length CHECK (char_length(agreed_text) <= 40);
