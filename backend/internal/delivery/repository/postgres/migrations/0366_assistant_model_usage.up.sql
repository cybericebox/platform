-- What the models of Cyber Brain were used for, summed per day: no chat, no module, no person. endpoint is the address of
-- the model server the role was served by when the calls were read, so that a price can belong to address and model.
-- The tokens of calls the server gave no cost for are kept apart (unpriced_*): a price can be applied to them later.
CREATE TABLE assistant_model_usage
(
    day                          date             NOT NULL,
    endpoint                     text             NOT NULL,
    role_key                     text             NOT NULL,
    model                        text             NOT NULL,
    calls                        bigint           NOT NULL DEFAULT 0,
    failed_calls                 bigint           NOT NULL DEFAULT 0,
    -- Calls the server said nothing about the tokens of.
    calls_without_tokens         bigint           NOT NULL DEFAULT 0,
    -- input_tokens holds cached_input_tokens too.
    input_tokens                 bigint           NOT NULL DEFAULT 0,
    cached_input_tokens          bigint           NOT NULL DEFAULT 0,
    output_tokens                bigint           NOT NULL DEFAULT 0,
    -- The cost the server said, in its own unit, and of how many calls.
    cost                         double precision NOT NULL DEFAULT 0,
    costed_calls                 bigint           NOT NULL DEFAULT 0,
    unpriced_input_tokens        bigint           NOT NULL DEFAULT 0,
    unpriced_cached_input_tokens bigint           NOT NULL DEFAULT 0,
    unpriced_output_tokens       bigint           NOT NULL DEFAULT 0,
    PRIMARY KEY (day, endpoint, role_key, model)
);

-- Days some events of were lost: the figures of such a day are not complete.
CREATE TABLE assistant_model_usage_gaps
(
    day date PRIMARY KEY
);

-- How far the events of the connected brain are read. source names the brain and the tenant the mark belongs to.
CREATE TABLE assistant_model_usage_mark
(
    only_row boolean     PRIMARY KEY DEFAULT true CHECK (only_row),
    source   text        NOT NULL,
    mark     text        NOT NULL,
    read_at  timestamptz NOT NULL
);
