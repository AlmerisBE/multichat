module.exports = {
    up: async (run) => {
        // Sessions & métriques analytiques
        await run(`CREATE INDEX IF NOT EXISTS idx_stream_sessions_user_start ON stream_sessions(user_id, start_time DESC)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_stream_metrics_session_ts ON stream_metrics_log(session_id, timestamp ASC)`);

        // Flux d'activité & historique de chat en direct
        await run(`CREATE INDEX IF NOT EXISTS idx_stream_events_user_ts ON stream_events(user_id, timestamp DESC)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_chat_log_session_ts ON chat_messages_log(session_id, timestamp DESC)`);

        // Planification & Overlays
        await run(`CREATE INDEX IF NOT EXISTS idx_stream_schedule_user_start ON stream_schedule(user_id, start_time ASC)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_overlays_user_created ON overlays(user_id, created_at DESC)`);

        // Authentification & Widgets OBS
        await run(`CREATE INDEX IF NOT EXISTS idx_users_widget_key ON users(widget_key) WHERE widget_key IS NOT NULL`);
        await run(`CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)`);
    }
};