-- Status reports go with their engagement when it is deleted, as its subtasks, notes and updates do. Only sample
-- engagements are ever deleted (replaced by app.demo_engagements); a real engagement and its reports stay on record.

ALTER TABLE engagement_reports
    DROP CONSTRAINT engagement_reports_engagement_id_fkey,
    ADD CONSTRAINT engagement_reports_engagement_id_fkey
        FOREIGN KEY (engagement_id) REFERENCES engagements (id) ON DELETE CASCADE;

ALTER TABLE engagement_report_recipients
    DROP CONSTRAINT engagement_report_recipients_report_id_fkey,
    ADD CONSTRAINT engagement_report_recipients_report_id_fkey
        FOREIGN KEY (report_id) REFERENCES engagement_reports (id) ON DELETE CASCADE;
