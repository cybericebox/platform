-- The organiser's own words on the button a person agrees with; empty: the default text of the site.
ALTER TABLE event_page_gates
    ADD COLUMN agree_text text NOT NULL DEFAULT ''
        CONSTRAINT event_page_gates_agree_text_length CHECK (char_length(agree_text) <= 60);
