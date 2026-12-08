-- The rules reference, loaded by `tome import` from data files (see
-- docs/data-format.md). Every load drops and rebuilds the whole schema.
-- Coded columns keep the values the sheet uses: see the maps in format.go.

CREATE SCHEMA ref;

-- One row per data file loaded.
CREATE TABLE ref.sources (
    title       VARCHAR,
    version     VARCHAR,
    license     VARCHAR,
    attribution VARCHAR,
    url         VARCHAR,
    file        VARCHAR,
    records     INTEGER,
    imported_at TIMESTAMP
);

-- Every table's source column is the title of the file its row came from.

CREATE TABLE ref.skills (
    name    VARCHAR PRIMARY KEY,
    ability VARCHAR,           -- str/dex/con/int/wis/cha
    text    VARCHAR,
    source  VARCHAR
);

CREATE TABLE ref.conditions (
    name   VARCHAR PRIMARY KEY,
    text   VARCHAR,
    source VARCHAR
);

CREATE TABLE ref.languages (
    name             VARCHAR PRIMARY KEY,
    type             VARCHAR,  -- standard / rare
    typical_speakers VARCHAR,
    script           VARCHAR,
    source           VARCHAR
);

CREATE TABLE ref.species (
    name          VARCHAR PRIMARY KEY,
    size          VARCHAR,     -- "M", "S", or "S/M" (choose)
    speed         INTEGER,
    darkvision    INTEGER,
    creature_type VARCHAR,
    text          VARCHAR,
    source        VARCHAR
);

-- Lineages, legacies and ancestries.
CREATE TABLE ref.species_variants (
    species VARCHAR,
    name    VARCHAR,
    text    VARCHAR,           -- the traits the variant adds or replaces
    source  VARCHAR,
    PRIMARY KEY (species, name)
);

CREATE TABLE ref.backgrounds (
    name      VARCHAR PRIMARY KEY,
    abilities VARCHAR[],       -- increase these: +2/+1, or +1 to all three
    feat      VARCHAR,         -- origin feat as printed, e.g. "Magic Initiate (Cleric)"
    feat_ref  VARCHAR,         -- ref.feats.name, e.g. "Magic Initiate"
    skills    VARCHAR[],
    tools     VARCHAR[],
    text      VARCHAR,
    source    VARCHAR
);

CREATE TABLE ref.feats (
    name         VARCHAR PRIMARY KEY,
    category     VARCHAR,      -- Origin / General / Fighting Style / Epic Boon
    repeatable   BOOLEAN,
    prerequisite VARCHAR,
    ability_text VARCHAR,
    text         VARCHAR,
    source       VARCHAR
);

CREATE TABLE ref.optional_features (
    name         VARCHAR,
    kind         VARCHAR,      -- Eldritch Invocation, Metamagic, ...
    prerequisite VARCHAR,
    text         VARCHAR,
    source       VARCHAR
);

CREATE TABLE ref.classes (
    name                 VARCHAR PRIMARY KEY,
    hit_die              INTEGER,
    saves                VARCHAR[],
    spellcasting_ability VARCHAR,
    caster_progression   VARCHAR,  -- full / artificer (half, rounded up) / pact / NULL
    subclass_title       VARCHAR,
    armor                VARCHAR[],
    weapons              VARCHAR[],
    tools                VARCHAR[],
    skill_choices        JSON,     -- {"choose": {"from": [...], "count": n}}
    spell_slots          JSON,     -- 20 rows (class level 1-20) of slots per spell level 1-9
    prepared_spells      JSON,     -- prepared spells by class level (20 values)
    cantrips             JSON,     -- cantrips known by class level
    weapon_masteries     JSON,     -- {"1": 2, "4": 3}: weapons you can master from that level
    feat_grants          JSON,     -- [{"level": 2, "category": "fighting_style"}]
    text                 VARCHAR,
    source               VARCHAR
);

CREATE TABLE ref.subclasses (
    class                VARCHAR,
    name                 VARCHAR,
    short_name           VARCHAR,
    caster_progression   VARCHAR,  -- full, 1/2, 1/3 or pact
    spellcasting_ability VARCHAR,
    text                 VARCHAR,
    source               VARCHAR,
    PRIMARY KEY (class, short_name)
);

CREATE TABLE ref.class_features (
    class    VARCHAR,
    subclass VARCHAR,          -- subclass short name; NULL for class features
    name     VARCHAR,
    level    INTEGER,
    text     VARCHAR,
    source   VARCHAR
);

CREATE TABLE ref.spells (
    name           VARCHAR PRIMARY KEY,
    level          INTEGER,    -- 0 = cantrip
    school         VARCHAR,
    casting_time   VARCHAR,
    range          VARCHAR,
    components     VARCHAR,
    duration       VARCHAR,
    concentration  BOOLEAN,
    ritual         BOOLEAN,
    classes        VARCHAR[],
    text           VARCHAR,
    attack         VARCHAR,    -- M (melee) / R (ranged) spell attack
    saves          VARCHAR[],  -- full ability names: "dexterity"
    damage_types   VARCHAR[],
    conditions     VARCHAR[],
    heals          BOOLEAN,
    scaling        JSON,       -- cantrip dice by character level: {"1": "1d10", "5": "2d10"}
    source         VARCHAR
);

CREATE TABLE ref.items (
    name            VARCHAR PRIMARY KEY,
    type            VARCHAR,   -- M, R, A, LA, MA, HA, S, G, T, AT, GS, INS, SCF, FD, MNT, TAH, VEH
    type_name       VARCHAR,
    weight          DOUBLE,    -- lb
    value_cp        INTEGER,   -- copper pieces
    weapon_category VARCHAR,   -- simple / martial
    damage          VARCHAR,
    damage_versatile VARCHAR,
    damage_type     VARCHAR,
    properties      VARCHAR[], -- F finesse, L light, H heavy, 2H, V, T, R reach, A ammo, LD loading
    mastery         VARCHAR,   -- weapon mastery property: Cleave, Graze, Nick, Push, Sap, Slow, Topple, Vex
    range           VARCHAR,   -- "80/320"
    ac              INTEGER,
    stealth_disadvantage BOOLEAN,
    strength_req    INTEGER,   -- heavy armor: speed -10 ft below this Strength
    text            VARCHAR,
    source          VARCHAR
);

CREATE TABLE ref.weapon_masteries (
    name   VARCHAR PRIMARY KEY,
    text   VARCHAR,
    source VARCHAR
);
