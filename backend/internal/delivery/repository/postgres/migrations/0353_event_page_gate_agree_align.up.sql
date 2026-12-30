-- Where the button of agreement stands on an obligatory page.
ALTER TABLE event_page_gates
    ADD COLUMN agree_align text NOT NULL DEFAULT 'left'
        CONSTRAINT event_page_gates_agree_align_known CHECK (agree_align IN ('left', 'center', 'right'));
