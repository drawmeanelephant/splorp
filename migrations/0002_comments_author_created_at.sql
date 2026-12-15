CREATE INDEX IF NOT EXISTS idx_comments_author_created_at ON comments (author_ip_hash, created_at);
