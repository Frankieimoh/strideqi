BEGIN;

-- Track Facility Focal validation of CQI activity progress.
ALTER TABLE action_updates
    ADD COLUMN validation_status varchar(20)
        NOT NULL DEFAULT 'self_reported'
        CHECK (
            validation_status IN (
                'pending',
                'validated',
                'returned',
                'self_reported'
            )
        ),
    ADD COLUMN reviewed_by uuid REFERENCES users(id),
    ADD COLUMN reviewed_at timestamptz,
    ADD COLUMN review_notes text,
    ADD CONSTRAINT chk_action_update_review_consistency
        CHECK (
            (
                validation_status IN ('pending', 'self_reported')
                AND reviewed_by IS NULL
                AND reviewed_at IS NULL
                AND review_notes IS NULL
            )
            OR
            (
                validation_status IN ('validated', 'returned')
                AND reviewed_by IS NOT NULL
                AND reviewed_at IS NOT NULL
                AND reviewed_by <> updated_by
                AND (
                    validation_status <> 'returned'
                    OR NULLIF(BTRIM(review_notes), '') IS NOT NULL
                )
            )
        );

CREATE INDEX idx_action_updates_pending_validation
    ON action_updates (action_plan_id, created_at DESC)
    WHERE validation_status = 'pending';

COMMIT;
