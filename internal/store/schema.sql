-- Character tables (schema main). Created if missing on every start; never
-- dropped by `tome import`. Child tables have no keys or foreign keys on
-- purpose: a save replaces a character's child rows wholesale in one
-- transaction, and DuckDB's index checks make delete-then-reinsert of the
-- same key inside one transaction fragile.

CREATE SEQUENCE IF NOT EXISTS character_id_seq START 1;

CREATE TABLE IF NOT EXISTS characters (
    id              INTEGER PRIMARY KEY DEFAULT nextval('character_id_seq'),
    name            VARCHAR NOT NULL,
    player          VARCHAR,
    species         VARCHAR,     -- ref.species.name
    lineage         VARCHAR,     -- ref.species_variants.name (lineage, legacy or ancestry)
    size            VARCHAR,     -- S or M (some species let you choose)
    background      VARCHAR,
    alignment       VARCHAR,
    deity           VARCHAR,     -- god, pantheon or ideal served
    title           VARCHAR,     -- epithet or rank ("Twilight Envoy")
    portrait        VARCHAR,     -- image as a data: URL (downscaled JPEG, PNG or WebP)
    xp              INTEGER DEFAULT 0,

    str             INTEGER DEFAULT 10,
    dex             INTEGER DEFAULT 10,
    con             INTEGER DEFAULT 10,
    int             INTEGER DEFAULT 10,
    wis             INTEGER DEFAULT 10,
    cha             INTEGER DEFAULT 10,

    max_hp          INTEGER DEFAULT 0,
    current_hp      INTEGER DEFAULT 0,
    temp_hp         INTEGER DEFAULT 0,
    death_successes INTEGER DEFAULT 0,
    death_failures  INTEGER DEFAULT 0,
    ac_bonus        INTEGER DEFAULT 0,   -- added to the computed AC (rings, cloaks, Defense style)
    speed           INTEGER DEFAULT 30,
    initiative_bonus INTEGER DEFAULT 0,
    inspiration     BOOLEAN DEFAULT false,  -- Heroic Inspiration
    exhaustion      INTEGER DEFAULT 0,      -- 0-6; -2 per level to d20 tests, -5 ft speed per level
    combat_round    INTEGER DEFAULT 0,      -- current round of combat; 0 = not in combat
    long_rests      INTEGER DEFAULT 0,      -- long rests taken

    cp INTEGER DEFAULT 0, sp INTEGER DEFAULT 0, ep INTEGER DEFAULT 0,
    gp INTEGER DEFAULT 0, pp INTEGER DEFAULT 0,

    personality     VARCHAR,
    ideals          VARCHAR,
    bonds           VARCHAR,
    flaws           VARCHAR,
    appearance      VARCHAR,
    backstory       VARCHAR,
    notes           VARCHAR,

    created_at      TIMESTAMP DEFAULT current_timestamp,
    updated_at      TIMESTAMP DEFAULT current_timestamp
);

-- One row per class (multiclassing = several rows).
CREATE TABLE IF NOT EXISTS character_classes (
    character_id INTEGER,
    position     INTEGER,
    class        VARCHAR,
    subclass     VARCHAR,     -- ref.subclasses.short_name
    level        INTEGER
);

-- Hit dice spent, by die size (6, 8, 10, 12). Totals come from class levels.
CREATE TABLE IF NOT EXISTS character_hit_dice (
    character_id INTEGER,
    die          INTEGER,
    used         INTEGER
);

-- Saving throws the character is proficient in.
-- Where the money went: bought, sold, found, spent. cp is the change in
-- copper (negative for money out); position 0 is the oldest entry.
CREATE TABLE IF NOT EXISTS character_money_log (
    character_id INTEGER NOT NULL,
    position     INTEGER,
    logged_at    VARCHAR,   -- local time, "2026-12-06 15:04:05"
    kind         VARCHAR,   -- bought, sold, found, spent
    text         VARCHAR,
    cp           BIGINT,
    journal_id   INTEGER DEFAULT 0  -- character_journal.entry_id it was logged from; 0 = none
);

-- Session journal: one entry per session, oldest first.
CREATE TABLE IF NOT EXISTS character_journal (
    character_id INTEGER NOT NULL,
    position     INTEGER,
    entry_id     INTEGER,   -- stable within the character, for links from the money log
    session_date VARCHAR,   -- "2026-12-06"
    title        VARCHAR,
    text         VARCHAR,
    xp           INTEGER DEFAULT 0  -- XP awarded; already added to characters.xp
);

-- Conditions in play (Prone, Poisoned...): names from the 2024 rules.
CREATE TABLE IF NOT EXISTS character_conditions (
    character_id INTEGER NOT NULL,
    condition    VARCHAR NOT NULL
);

CREATE TABLE IF NOT EXISTS character_saves (
    character_id INTEGER,
    ability      VARCHAR      -- str/dex/con/int/wis/cha
);

-- Skills the character is proficient in; expertise doubles the bonus.
CREATE TABLE IF NOT EXISTS character_skills (
    character_id INTEGER,
    skill        VARCHAR,     -- ref.skills.name
    expertise    BOOLEAN DEFAULT false
);

-- Armor training, weapon and tool proficiencies, languages, and weapon masteries.
CREATE TABLE IF NOT EXISTS character_proficiencies (
    character_id INTEGER,
    kind         VARCHAR,     -- armor / weapon / tool / language / mastery (a weapon name)
    name         VARCHAR
);

CREATE TABLE IF NOT EXISTS character_items (
    character_id INTEGER,
    position     INTEGER,
    name         VARCHAR,     -- matches ref.items.name when it is an item in the rules
    quantity     INTEGER DEFAULT 1,
    weight       DOUBLE,      -- per item; NULL = use reference weight
    equipped     BOOLEAN DEFAULT false,
    attuned      BOOLEAN DEFAULT false,
    notes        VARCHAR
);

CREATE TABLE IF NOT EXISTS character_spells (
    character_id INTEGER,
    position     INTEGER,
    name         VARCHAR,     -- ref.spells.name
    class        VARCHAR,     -- which class it is cast through
    prepared     BOOLEAN DEFAULT false,
    notes        VARCHAR,
    always_prepared BOOLEAN DEFAULT false, -- oath/domain spells etc.; not counted against the limit
    times_cast   INTEGER DEFAULT 0,       -- times cast with the Cast button
    last_cast    INTEGER DEFAULT 0        -- characters.long_rests + 1 when last cast; 0 = never
);

-- Spell slots spent, by slot level (1-9). Level 0 holds pact magic slots.
CREATE TABLE IF NOT EXISTS character_spell_slots (
    character_id INTEGER,
    level        INTEGER,
    used         INTEGER
);

-- Limited-use resources: Rage, Ki, Channel Divinity, Bardic Inspiration...
CREATE TABLE IF NOT EXISTS character_resources (
    character_id INTEGER,
    position     INTEGER,
    name         VARCHAR,
    max          INTEGER,
    used         INTEGER DEFAULT 0,
    reset        VARCHAR      -- short / short-one (one use per short rest, all on long) / long / none
);

-- Feats (origin feat, fighting styles, ASIs, epic boons), invocations and
-- custom traits. Class and species traits come from ref and are not copied here.
CREATE TABLE IF NOT EXISTS character_features (
    character_id INTEGER,
    position     INTEGER,
    name         VARCHAR,
    source       VARCHAR,     -- feat / species / class / background / other
    text         VARCHAR
);

-- Where each ability score came from: the base score (standard array, point
-- buy or roll) and the background's increase. Optional; anything else in the
-- final score (feats, ASIs) is the difference.
CREATE TABLE IF NOT EXISTS character_ability_origins (
    character_id INTEGER,
    ability      VARCHAR,     -- str/dex/con/int/wis/cha
    base         INTEGER,
    background   INTEGER DEFAULT 0
);

-- Spells cast since the last long rest, in order: which slot each used.
-- The sheet uses it for the cast log, Undo, and the one-slot-per-turn warning.
CREATE TABLE IF NOT EXISTS character_casts (
    character_id INTEGER,
    position     INTEGER,
    spell        VARCHAR,
    slot_level   INTEGER,     -- 1-9 = that slot level; 0 = a pact slot; -1 = no slot (free cast, ritual)
    resource     VARCHAR,     -- the character_resources use spent instead of a slot (free casts)
    round        INTEGER      -- combat round it was cast in; 0 = outside combat
);

-- Effects switched on at the table (Shield of Faith, Sacred Weapon, Rage...)
-- that change the numbers on the sheet while active.
CREATE TABLE IF NOT EXISTS character_effects (
    character_id INTEGER,
    name         VARCHAR,
    rounds_left  INTEGER DEFAULT 0,  -- rounds until it runs out (10 per minute); 0 = not timed
    target       VARCHAR,            -- '' or 'me' = on you; 'other' = on someone else; 'both' = you and others
    who          VARCHAR             -- who else it's on (free text)
);

-- Saved versions of each character, for the History panel. A save within
-- a few minutes of the last unlabelled version updates it rather than
-- adding one; labelled saves ("Long rest", "Restored …") always add one.
-- data is the character as JSON without its portrait.
CREATE TABLE IF NOT EXISTS character_versions (
    character_id INTEGER,
    version      INTEGER,
    started_at   VARCHAR,     -- first save folded into this version
    saved_at     VARCHAR,     -- last save folded into this version
    label        VARCHAR,
    changes      VARCHAR,     -- JSON list of Change, against the version before
    data         VARCHAR
);
