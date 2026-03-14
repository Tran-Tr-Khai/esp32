-- ============================================================
-- Document Management System - Schema
-- Run this script once against your primary database.
-- ============================================================

-- ── Teams ────────────────────────────────────────────────────
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'doc_teams')
BEGIN
    CREATE TABLE doc_teams (
        id         INT IDENTITY(1,1) PRIMARY KEY,
        name       NVARCHAR(100) NOT NULL,
        icon       NVARCHAR(50)  NOT NULL DEFAULT 'folder',
        created_at DATETIME      NOT NULL DEFAULT GETDATE()
    );
    PRINT 'Created doc_teams';
END

-- Seed default teams (only if table is empty)
IF NOT EXISTS (SELECT 1 FROM doc_teams)
BEGIN
    INSERT INTO doc_teams (name, icon) VALUES
        (N'Automation', 'cpu'),
        (N'Electrical', 'zap'),
        (N'Water',      'droplet'),
        (N'Mechanical', 'tool');
    PRINT 'Seeded doc_teams with 4 default teams';
END

-- ── Folders ──────────────────────────────────────────────────
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'doc_folders')
BEGIN
    CREATE TABLE doc_folders (
        id               INT IDENTITY(1,1) PRIMARY KEY,
        name             NVARCHAR(200) NOT NULL,
        team_id          INT           NOT NULL,
        parent_folder_id INT           NULL,
        created_at       DATETIME      NOT NULL DEFAULT GETDATE(),

        CONSTRAINT fk_doc_folders_team   FOREIGN KEY (team_id)
            REFERENCES doc_teams(id),

        -- No ON DELETE CASCADE on self-reference to avoid MSSQL multi-path error.
        -- Deletion is handled programmatically in the model layer.
        CONSTRAINT fk_doc_folders_parent FOREIGN KEY (parent_folder_id)
            REFERENCES doc_folders(id)
    );

    CREATE INDEX ix_doc_folders_team   ON doc_folders (team_id);
    CREATE INDEX ix_doc_folders_parent ON doc_folders (parent_folder_id);
    PRINT 'Created doc_folders';
END

-- ── Chapters ─────────────────────────────────────────────────
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'doc_chapters')
BEGIN
    CREATE TABLE doc_chapters (
        id          INT IDENTITY(1,1) PRIMARY KEY,
        title       NVARCHAR(300) NOT NULL,
        description NVARCHAR(MAX) NULL,
        folder_id   INT           NOT NULL,
        created_at  DATETIME      NOT NULL DEFAULT GETDATE(),
        updated_at  DATETIME      NOT NULL DEFAULT GETDATE(),

        CONSTRAINT fk_doc_chapters_folder FOREIGN KEY (folder_id)
            REFERENCES doc_folders(id)
    );

    CREATE INDEX ix_doc_chapters_folder ON doc_chapters (folder_id);
    PRINT 'Created doc_chapters';
END

-- ── Attachments ──────────────────────────────────────────────
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'doc_attachments')
BEGIN
    CREATE TABLE doc_attachments (
        id          INT IDENTITY(1,1) PRIMARY KEY,
        chapter_id  INT           NOT NULL,
        file_type   NVARCHAR(10)  NOT NULL,
        file_name   NVARCHAR(300) NOT NULL,
        file_url    NVARCHAR(500) NOT NULL,
        file_size   INT           NOT NULL DEFAULT 0,
        created_at  DATETIME      NOT NULL DEFAULT GETDATE(),

        CONSTRAINT chk_doc_attachments_type CHECK (file_type IN ('image', 'pdf')),

        CONSTRAINT fk_doc_attachments_chapter FOREIGN KEY (chapter_id)
            REFERENCES doc_chapters(id)
    );

    CREATE INDEX ix_doc_attachments_chapter ON doc_attachments (chapter_id);
    PRINT 'Created doc_attachments';
END

PRINT 'Document management schema ready.';
