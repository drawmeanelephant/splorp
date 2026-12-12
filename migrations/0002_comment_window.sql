CREATE INDEX IF NOT EXISTS idx_comments_window ON comments (target, author_ip_hash, created_at);
