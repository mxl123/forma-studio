-- All times are UTC. Credentials never appear in audit or revision records.
CREATE TABLE users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password BLOB NOT NULL,
    created TEXT NOT NULL
) STRICT;
CREATE TABLE sessions (
    digest BLOB PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_expiry ON sessions(expires);

CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    version INTEGER NOT NULL CHECK (version>=1),
    kind TEXT NOT NULL CHECK(kind IN ('app','h5','web')),
    status TEXT NOT NULL CHECK(status IN ('draft','review','approved')),
    updated TEXT NOT NULL
) STRICT;
CREATE TABLE members (
    project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id),
    role TEXT NOT NULL CHECK (role IN ('owner','editor','commenter','viewer')),
    archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1)),
    PRIMARY KEY (project,user_id)
) STRICT;
CREATE UNIQUE INDEX project_owner ON members(project) WHERE role='owner';
CREATE INDEX memberships ON members(user_id);

-- Append-only content. All addressed objects include project in their key.
CREATE TABLE revisions (
    project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    title TEXT NOT NULL,
    status TEXT NOT NULL,
    document TEXT NOT NULL,
    design TEXT NOT NULL CHECK(json_valid(design)),
    author TEXT NOT NULL REFERENCES users(id),
    via TEXT NOT NULL,
    note TEXT NOT NULL,
    created TEXT NOT NULL,
    PRIMARY KEY (project,version)
) STRICT;

CREATE TABLE threads (
    id TEXT PRIMARY KEY,
    project TEXT NOT NULL,
    version INTEGER NOT NULL,
    anchor TEXT NOT NULL CHECK(json_valid(anchor)),
    resolved INTEGER NOT NULL DEFAULT 0 CHECK (resolved IN (0,1)),
    created TEXT NOT NULL,
    FOREIGN KEY (project,version) REFERENCES revisions(project,version) ON DELETE CASCADE
) STRICT;
CREATE INDEX threads_by_project ON threads(project,resolved);
CREATE TABLE posts (
    id TEXT PRIMARY KEY,
    thread TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    author TEXT NOT NULL REFERENCES users(id),
    via TEXT NOT NULL,
    body TEXT NOT NULL,
    created TEXT NOT NULL
) STRICT;
CREATE INDEX posts_by_thread ON posts(thread);

-- Removing a membership revokes its tokens, including after a later re-invitation.
CREATE TABLE tokens (
    id TEXT PRIMARY KEY,
    digest BLOB NOT NULL UNIQUE,
    project TEXT NOT NULL,
    user_id TEXT NOT NULL,
    label TEXT NOT NULL,
    scope TEXT NOT NULL CHECK (scope IN ('read','comment','edit')),
    expires INTEGER NOT NULL,
    created TEXT NOT NULL,
    FOREIGN KEY (project,user_id) REFERENCES members(project,user_id) ON DELETE CASCADE
) STRICT;
CREATE INDEX tokens_by_member ON tokens(project,user_id);
CREATE TABLE shares (
    id TEXT PRIMARY KEY,
    digest BLOB NOT NULL UNIQUE,
    project TEXT NOT NULL,
    version INTEGER NOT NULL,
    status TEXT NOT NULL,
    expires INTEGER NOT NULL,
    created TEXT NOT NULL,
    FOREIGN KEY (project,version) REFERENCES revisions(project,version) ON DELETE CASCADE
) STRICT;
CREATE INDEX shares_by_project ON shares(project);

CREATE TABLE events (
    id INTEGER PRIMARY KEY,
    project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    author TEXT NOT NULL REFERENCES users(id),
    via TEXT NOT NULL,
    action TEXT NOT NULL,
    created TEXT NOT NULL
) STRICT;
CREATE INDEX events_by_project ON events(project,id);
PRAGMA user_version=2;
