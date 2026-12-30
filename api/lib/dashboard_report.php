<?php
declare(strict_types=1);

/**
 * Database-backed dashboard reporting for the simplified production schema.
 * Explicit class/lab assignments define the denominator; timer_sessions supplies
 * attempts and outcomes. No browser-maintained business catalog is used.
 */

function dashboard_report_parse_date(?string $value, DateTimeImmutable $fallback): DateTimeImmutable
{
    $value = trim((string)$value);
    if ($value === '') {
        return $fallback;
    }
    $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $value, $fallback->getTimezone());
    $errors = DateTimeImmutable::getLastErrors();
    if (!$parsed || ($errors !== false && ($errors['warning_count'] > 0 || $errors['error_count'] > 0))) {
        throw new InvalidArgumentException('Invalid dashboard report date. Expected YYYY-MM-DD.');
    }
    return $parsed;
}

function dashboard_report_execute(PDO $pdo, string $sql, array $params = []): PDOStatement
{
    $stmt = $pdo->prepare($sql);
    foreach ($params as $key => $value) {
        $bindKey = str_starts_with((string)$key, ':') ? (string)$key : ':' . (string)$key;
        if (is_int($value)) {
            $stmt->bindValue($bindKey, $value, PDO::PARAM_INT);
        } elseif ($value === null) {
            $stmt->bindValue($bindKey, null, PDO::PARAM_NULL);
        } elseif (is_bool($value)) {
            $stmt->bindValue($bindKey, $value, PDO::PARAM_BOOL);
        } else {
            $stmt->bindValue($bindKey, (string)$value, PDO::PARAM_STR);
        }
    }
    $stmt->execute();
    return $stmt;
}

function dashboard_report_schema_flags(PDO $pdo): array
{
    return function_exists('rbac_schema_flags') ? rbac_schema_flags($pdo) : [];
}

function dashboard_report_common_cte(
    ?array $scope = null,
    array &$params = [],
    array $schemaFlags = []
): string {
    $isScoped = $scope !== null && strtoupper((string)($scope['data_scope'] ?? 'ALL')) !== 'ALL';
    $hasBusinessDomain = !empty($schemaFlags['has_region_business_domain']);
    $hasClassScope = !empty($schemaFlags['has_class_scope_columns']);
    $assignUnitJoins = $isScoped
        ? "\n      LEFT JOIN org_units rbac_ou_a ON rbac_ou_a.unit_id = roster.unit_id AND rbac_ou_a.is_active = TRUE\n      LEFT JOIN regions rbac_reg_a ON rbac_reg_a.region_id = rbac_ou_a.region_id AND rbac_reg_a.is_active = TRUE"
        : '';
    $assignScopeFilter = $isScoped && function_exists('rbac_users_predicate')
        ? "\n       AND (" . rbac_users_predicate($scope, $params, 'roster', 'rbac_reg_a', 'dr_assign', $hasBusinessDomain) . ")"
        : '';
    if ($isScoped && function_exists('rbac_training_class_visibility_sql')) {
        $classActiveFilter = "\n       AND (" . rbac_training_class_visibility_sql($scope, $params, 'training', 'dr_assign_cls', $schemaFlags) . ")";
    } else {
        $classActiveFilter = $hasClassScope ? "\n       AND training.deleted_at IS NULL" : '';
    }

    $peopleUnitJoins = $isScoped
        ? "\n      LEFT JOIN org_units rbac_ou_p ON rbac_ou_p.unit_id = roster.unit_id AND rbac_ou_p.is_active = TRUE\n      LEFT JOIN regions rbac_reg_p ON rbac_reg_p.region_id = rbac_ou_p.region_id AND rbac_reg_p.is_active = TRUE"
        : '';
    $peopleScopeFilter = $isScoped && function_exists('rbac_users_predicate')
        ? "\n       AND (" . rbac_users_predicate($scope, $params, 'roster', 'rbac_reg_p', 'dr_people', $hasBusinessDomain) . ")"
        : '';
    $includeFirebase = $scope === null || !empty($scope['include_unassigned_ftc']);
    $firebaseBranch = $includeFirebase ? <<<'SQL'

    UNION ALL
    SELECT 'firebase:' || LOWER(event.normalized_email) AS person_id,
           NULL::uuid AS user_id,
           NULL::varchar AS employee_id,
           LOWER(event.normalized_email) AS email
      FROM firebase_legacy_import_events event
      JOIN timer_sessions timer ON timer.id = event.timer_session_id
     WHERE event.account_group = 'KTV'
       AND event.resolution_status = 'imported'
       AND NULLIF(event.normalized_email, '') IS NOT NULL
       AND NOT COALESCE(timer.is_mock, FALSE)
       AND NOT EXISTS (
           SELECT 1
             FROM users roster
            WHERE roster.role = 'KTV'
              AND roster.is_terminated = FALSE
              AND LOWER(roster.email) = LOWER(event.normalized_email)
       )
     GROUP BY LOWER(event.normalized_email)
SQL : '';

    return <<<SQL
WITH assignment_pairs AS (
    SELECT DISTINCT
           roster.user_id::text AS person_id,
           lab.lab_id,
           GREATEST(
               assignment.assigned_at,
               COALESCE(class_assignment.assigned_at, assignment.assigned_at),
               enrollment.valid_from::timestamp,
               training.start_date::timestamp
           ) AS effective_from,
           NULLIF(
               LEAST(
                   COALESCE(enrollment.valid_to, 'infinity'::date),
                   COALESCE(class_assignment.due_at::date, 'infinity'::date),
                   COALESCE(assignment.due_at::date, 'infinity'::date)
               ),
               'infinity'::date
           ) AS effective_to
      FROM lab_assignments assignment
      JOIN class_enrollments enrollment ON enrollment.enrollment_id = assignment.enrollment_id
      JOIN training_classes training ON training.class_id = assignment.class_id_snapshot
      LEFT JOIN class_lab_assignments class_assignment
        ON class_assignment.class_lab_assignment_id = assignment.class_lab_assignment_id
      JOIN users roster ON roster.user_id = enrollment.user_id{$assignUnitJoins}
      JOIN curriculum_labs curriculum_lab ON curriculum_lab.curriculum_lab_id = assignment.curriculum_lab_id
      JOIN lab_catalog lab ON lab.lab_id = curriculum_lab.lab_id
      JOIN device_catalog device ON device.device_id = lab.device_id
     WHERE roster.role = 'KTV'
       AND roster.is_terminated = FALSE
       AND enrollment.is_mock = FALSE
       AND training.is_mock = FALSE{$classActiveFilter}{$assignScopeFilter}
       AND (
           enrollment.status <> 'withdrawn'
           OR enrollment.updated_at::date >= enrollment.valid_from
       )
       AND assignment.status <> 'waived'
       AND (
           class_assignment.class_lab_assignment_id IS NULL
           OR class_assignment.status IN ('assigned', 'active', 'closed')
       )
       AND lab.is_active = TRUE
       AND device.is_active = TRUE
),
reportable_people AS (
    SELECT roster.user_id::text AS person_id,
           roster.user_id,
           roster.employee_id,
           roster.email
      FROM users roster{$peopleUnitJoins}
     WHERE roster.role = 'KTV'
       AND roster.is_terminated = FALSE{$peopleScopeFilter}{$firebaseBranch}
),
reportable_identities AS (
    SELECT person_id, 'user:' || user_id::text AS identity_key
      FROM reportable_people WHERE user_id IS NOT NULL
    UNION
    SELECT person_id, 'email:' || LOWER(email)
      FROM reportable_people WHERE NULLIF(email, '') IS NOT NULL
    UNION
    SELECT person_id, 'employee:' || employee_id
      FROM reportable_people WHERE NULLIF(employee_id, '') IS NOT NULL
),
active_labs AS (
    SELECT lab.lab_id,
           lab.lab_name,
           lab.sort_order AS lab_sort_order,
           device.device_id,
           device.device_name,
           device.sort_order AS device_sort_order
      FROM lab_catalog lab
      JOIN device_catalog device ON device.device_id = lab.device_id
     WHERE lab.is_active = TRUE
       AND device.is_active = TRUE
),
all_valid_sessions AS (
    SELECT timer.id,
           identity.person_id,
           timer.lab_id,
           timer.device_id,
           COALESCE(timer.started_at, timer.finished_at, timer.created_at) AS occurred_at,
           timer.mode,
           timer.status,
           timer.is_passed,
           timer.completed_first_try,
           timer.practice_attempt_no,
           timer.attempt_sequence_complete,
           timer.seed_batch,
           (
               timer.is_passed IS TRUE
               AND timer.attempt_sequence_complete IS FALSE
               AND timer.seed_batch LIKE 'firebase-v1-%'
           ) AS is_historical_pass,
           timer.duration_sec
      FROM timer_sessions timer
      JOIN reportable_identities identity
        ON identity.identity_key = CASE
            WHEN timer.user_id IS NOT NULL THEN 'user:' || timer.user_id::text
            WHEN NULLIF(timer.email, '') IS NOT NULL THEN 'email:' || LOWER(timer.email)
            ELSE 'employee:' || COALESCE(timer.technician_id, '')
        END
     WHERE NOT COALESCE(timer.is_mock, FALSE)
       AND timer.status IN ('completed', 'failed')
),
catalog_sessions AS (
    SELECT session.id,
           session.person_id,
           lab.lab_id,
           lab.device_id,
           session.occurred_at,
           session.mode,
           session.status,
           session.is_passed,
           session.completed_first_try,
           session.practice_attempt_no,
           session.attempt_sequence_complete,
           session.seed_batch,
           session.is_historical_pass,
           session.duration_sec
      FROM all_valid_sessions session
      JOIN active_labs lab ON lab.lab_id = session.lab_id
),
resolved_sessions AS (
    SELECT session.*
      FROM catalog_sessions session
     WHERE EXISTS (
            SELECT 1
              FROM assignment_pairs assigned
             WHERE assigned.person_id = session.person_id
               AND assigned.lab_id = session.lab_id
               AND session.occurred_at >= assigned.effective_from
               AND (
                   assigned.effective_to IS NULL
                   OR session.occurred_at < assigned.effective_to::timestamp + INTERVAL '1 day'
               )
       )
),
numbered_sessions AS (
    SELECT session.*
      FROM resolved_sessions session
)
SQL;
}

function dashboard_report_metric(PDO $pdo, ?string $from, ?string $to, ?array $scope = null): array
{
    $where = [];
    $params = [];
    if ($from !== null) {
        $where[] = 'occurred_at >= CAST(:from_date AS date)';
        $params['from_date'] = $from;
    }
    if ($to !== null) {
        $where[] = "occurred_at < CAST(:to_date AS date) + INTERVAL '1 day'";
        $params['to_date'] = $to;
    }
    $predicate = $where ? 'WHERE ' . implode(' AND ', $where) : '';
    $progressWhere = '';
    if ($to !== null) {
        $progressWhere = "WHERE occurred_at < CAST(:progress_to_date AS date) + INTERVAL '1 day'";
        $params['progress_to_date'] = $to;
    }
    $cohortPredicate = 'TRUE';
    if ($to !== null) {
        $cohortPredicate = "pair.effective_from < CAST(:cohort_to_date AS date) + INTERVAL '1 day'
            AND (pair.effective_to IS NULL OR pair.effective_to >= CAST(:cohort_to_date AS date))";
        $params['cohort_to_date'] = $to;
    }

    $schemaFlags = dashboard_report_schema_flags($pdo);
    $sql = dashboard_report_common_cte($scope, $params, $schemaFlags) . ",\n" . <<<SQL
cohort_pairs AS (
    SELECT DISTINCT person_id, lab_id
      FROM assignment_pairs pair
     WHERE $cohortPredicate
),
activity_scoped AS (
    SELECT session.*
      FROM catalog_sessions session
     $predicate
),
progress_scoped AS (
    SELECT session.*
      FROM numbered_sessions session
      JOIN cohort_pairs cohort
        ON cohort.person_id = session.person_id AND cohort.lab_id = session.lab_id
     $progressWhere
),
pair_outcomes AS (
    SELECT person_id,
           lab_id,
           BOOL_OR(
                mode IN ('Thực hành', 'practice')
                AND is_passed IS TRUE
                AND (
                    attempt_sequence_complete IS TRUE
                    OR is_historical_pass
                )
           ) AS completed,
           MIN(practice_attempt_no) FILTER (
                WHERE mode IN ('Thực hành', 'practice')
                  AND is_passed IS TRUE
                  AND attempt_sequence_complete IS TRUE
           ) AS first_pass_attempt_no
      FROM progress_scoped
     GROUP BY person_id, lab_id
)
SELECT (SELECT COUNT(*) FROM cohort_pairs) AS assigned_count,
       COUNT(*) FILTER (WHERE activity_scoped.mode IN ('Thực hành', 'practice')) AS practice_attempts,
       COUNT(*) FILTER (WHERE activity_scoped.mode IN ('Thực hành', 'practice')) AS submitted_attempt_count,
       COUNT(*) FILTER (WHERE activity_scoped.mode IN ('Hướng dẫn', 'guide')) AS guide_attempts,
       COUNT(DISTINCT activity_scoped.person_id) FILTER (
           WHERE activity_scoped.mode IN ('Thực hành', 'practice')
             AND (
                 (
                     activity_scoped.is_passed IS NOT NULL
                     AND activity_scoped.attempt_sequence_complete IS TRUE
                 )
                 OR activity_scoped.is_historical_pass
             )
       ) AS participating_technicians,
       COUNT(*) FILTER (
           WHERE activity_scoped.mode IN ('Thực hành', 'practice')
             AND activity_scoped.status IN ('completed', 'Hoàn thành')
       ) AS activity_completed_count,
       COUNT(*) FILTER (
           WHERE activity_scoped.mode IN ('Thực hành', 'practice')
             AND activity_scoped.status IN ('completed', 'Hoàn thành')
             AND activity_scoped.is_passed IS NULL
       ) AS ungraded_completed_count,
       (SELECT COUNT(*) FROM pair_outcomes WHERE completed IS TRUE) AS completed_count,
       COUNT(*) FILTER (
            WHERE activity_scoped.mode IN ('Thực hành', 'practice')
              AND activity_scoped.is_passed IS NOT NULL
              AND activity_scoped.attempt_sequence_complete IS TRUE
       ) AS graded_count,
       COUNT(*) FILTER (
            WHERE activity_scoped.mode IN ('Thực hành', 'practice')
              AND activity_scoped.is_passed IS NOT NULL
              AND activity_scoped.attempt_sequence_complete IS TRUE
       ) AS rate_eligible_attempt_count,
       COUNT(*) FILTER (
            WHERE activity_scoped.mode IN ('Thực hành', 'practice')
              AND (
                  (
                      activity_scoped.is_passed IS NOT NULL
                      AND activity_scoped.attempt_sequence_complete IS TRUE
                  )
                  OR activity_scoped.is_historical_pass
              )
       ) AS recorded_practice_count,
       COUNT(*) FILTER (
            WHERE activity_scoped.mode IN ('Thực hành', 'practice')
              AND activity_scoped.is_historical_pass
       ) AS historical_pass_count,
       COUNT(*) FILTER (
            WHERE activity_scoped.mode IN ('Thực hành', 'practice')
              AND activity_scoped.is_passed IS TRUE
              AND activity_scoped.attempt_sequence_complete IS TRUE
       ) AS passed_count,
       COUNT(*) FILTER (
            WHERE activity_scoped.mode IN ('Thực hành', 'practice')
              AND activity_scoped.is_passed IS TRUE
              AND activity_scoped.attempt_sequence_complete IS TRUE
       ) AS passed_eligible_attempt_count,
       COUNT(*) FILTER (
            WHERE activity_scoped.mode IN ('Thực hành', 'practice')
              AND activity_scoped.attempt_sequence_complete IS FALSE
       ) AS legacy_incomplete_attempt_count,
       ROUND(100.0 * (SELECT COUNT(*) FROM pair_outcomes WHERE completed IS TRUE)
           / NULLIF((SELECT COUNT(*) FROM cohort_pairs), 0), 2) AS completion_rate,
       ROUND(100.0 * COUNT(*) FILTER (
            WHERE activity_scoped.mode IN ('Thực hành', 'practice')
              AND activity_scoped.is_passed IS TRUE
              AND activity_scoped.attempt_sequence_complete IS TRUE
        ) / NULLIF(COUNT(*) FILTER (
             WHERE activity_scoped.mode IN ('Thực hành', 'practice')
               AND activity_scoped.is_passed IS NOT NULL
               AND activity_scoped.attempt_sequence_complete IS TRUE
        ), 0), 2) AS pass_rate,
       ROUND(100.0 * (SELECT COUNT(*) FROM pair_outcomes WHERE first_pass_attempt_no = 1)
            / NULLIF((SELECT COUNT(*) FROM pair_outcomes WHERE first_pass_attempt_no IS NOT NULL), 0), 2) AS first_try_rate,
       ROUND(AVG(activity_scoped.duration_sec) FILTER (
            WHERE activity_scoped.mode IN ('Thực hành', 'practice')
              AND activity_scoped.is_passed IS NOT NULL
              AND activity_scoped.attempt_sequence_complete IS TRUE
              AND activity_scoped.duration_sec > 0
       )) AS avg_duration_sec,
       COUNT(*) FILTER (
            WHERE activity_scoped.mode IN ('Thực hành', 'practice')
              AND activity_scoped.is_passed IS NOT NULL
              AND activity_scoped.attempt_sequence_complete IS TRUE
              AND activity_scoped.duration_sec > 0
       ) AS duration_known_count,
       ROUND(100.0 * COUNT(*) FILTER (
            WHERE activity_scoped.mode IN ('Thực hành', 'practice')
              AND activity_scoped.is_passed IS NOT NULL
              AND activity_scoped.attempt_sequence_complete IS TRUE
              AND activity_scoped.duration_sec > 0
       ) / NULLIF(COUNT(*) FILTER (
            WHERE activity_scoped.mode IN ('Thực hành', 'practice')
              AND activity_scoped.is_passed IS NOT NULL
              AND activity_scoped.attempt_sequence_complete IS TRUE
        ), 0), 2) AS duration_coverage_rate
  FROM activity_scoped
SQL;
    $stmt = dashboard_report_execute($pdo, $sql, $params);
    return $stmt->fetch() ?: [];
}

/**
 * Compute current, previous, and lifetime overview summary metrics in a single
 * database round-trip so the shared assignment/session CTEs are scanned once
 * instead of three times.
 */
function dashboard_report_summary_metrics(
    PDO $pdo,
    string $from,
    string $to,
    string $compareFrom,
    string $compareTo,
    ?array $scope = null
): array {
    $params = [
        'current_from' => $from,
        'current_to' => $to,
        'previous_from' => $compareFrom,
        'previous_to' => $compareTo,
    ];
    $schemaFlags = dashboard_report_schema_flags($pdo);
    $sql = dashboard_report_common_cte($scope, $params, $schemaFlags) . ",\n" . <<<'SQL'
periods (period_key, from_date, to_date) AS (
    VALUES
        ('current',  CAST(:current_from AS date),  CAST(:current_to AS date)),
        ('previous', CAST(:previous_from AS date), CAST(:previous_to AS date)),
        ('lifetime', NULL::date,                   NULL::date)
),
cohort_pairs AS (
    SELECT DISTINCT p.period_key, p.to_date, pair.person_id, pair.lab_id
      FROM periods p
      JOIN assignment_pairs pair
        ON p.to_date IS NULL
        OR (
            pair.effective_from < p.to_date + INTERVAL '1 day'
            AND (pair.effective_to IS NULL OR pair.effective_to >= p.to_date)
        )
),
cohort_counts AS (
    SELECT period_key, COUNT(*) AS assigned_count
      FROM cohort_pairs
     GROUP BY period_key
),
pair_outcomes AS (
    SELECT cohort.period_key,
           cohort.person_id,
           cohort.lab_id,
           BOOL_OR(
               session.mode IN ('Thực hành', 'practice')
               AND session.is_passed IS TRUE
               AND (
                   session.attempt_sequence_complete IS TRUE
                   OR session.is_historical_pass
               )
           ) AS completed,
           MIN(session.practice_attempt_no) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS TRUE
                 AND session.attempt_sequence_complete IS TRUE
           ) AS first_pass_attempt_no
      FROM cohort_pairs cohort
      JOIN numbered_sessions session
        ON session.person_id = cohort.person_id
       AND session.lab_id = cohort.lab_id
       AND (cohort.to_date IS NULL OR session.occurred_at < cohort.to_date + INTERVAL '1 day')
     GROUP BY cohort.period_key, cohort.person_id, cohort.lab_id
),
pair_summary AS (
    SELECT period_key,
           COUNT(*) FILTER (WHERE completed IS TRUE) AS completed_count,
           COUNT(*) FILTER (WHERE first_pass_attempt_no = 1) AS first_try_passed_count,
           COUNT(*) FILTER (WHERE first_pass_attempt_no IS NOT NULL) AS first_try_eligible_count
      FROM pair_outcomes
     GROUP BY period_key
),
activity_summary AS (
    SELECT p.period_key,
           COUNT(*) FILTER (WHERE session.mode IN ('Thực hành', 'practice')) AS practice_attempts,
           COUNT(*) FILTER (WHERE session.mode IN ('Thực hành', 'practice')) AS submitted_attempt_count,
           COUNT(*) FILTER (WHERE session.mode IN ('Hướng dẫn', 'guide')) AS guide_attempts,
           COUNT(DISTINCT session.person_id) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND (
                     (
                         session.is_passed IS NOT NULL
                         AND session.attempt_sequence_complete IS TRUE
                     )
                     OR session.is_historical_pass
                 )
           ) AS participating_technicians,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.status IN ('completed', 'Hoàn thành')
           ) AS activity_completed_count,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.status IN ('completed', 'Hoàn thành')
                 AND session.is_passed IS NULL
           ) AS ungraded_completed_count,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS NOT NULL
                 AND session.attempt_sequence_complete IS TRUE
           ) AS graded_count,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS NOT NULL
                 AND session.attempt_sequence_complete IS TRUE
           ) AS rate_eligible_attempt_count,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND (
                     (
                         session.is_passed IS NOT NULL
                         AND session.attempt_sequence_complete IS TRUE
                     )
                     OR session.is_historical_pass
                 )
           ) AS recorded_practice_count,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_historical_pass
           ) AS historical_pass_count,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS TRUE
                 AND session.attempt_sequence_complete IS TRUE
           ) AS passed_count,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS TRUE
                 AND session.attempt_sequence_complete IS TRUE
           ) AS passed_eligible_attempt_count,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.attempt_sequence_complete IS FALSE
           ) AS legacy_incomplete_attempt_count,
           ROUND(AVG(session.duration_sec) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS NOT NULL
                 AND session.attempt_sequence_complete IS TRUE
                 AND session.duration_sec > 0
           )) AS avg_duration_sec,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS NOT NULL
                 AND session.attempt_sequence_complete IS TRUE
                 AND session.duration_sec > 0
           ) AS duration_known_count
      FROM periods p
      JOIN catalog_sessions session
        ON (p.from_date IS NULL OR session.occurred_at >= p.from_date)
       AND (p.to_date IS NULL OR session.occurred_at < p.to_date + INTERVAL '1 day')
     GROUP BY p.period_key
)
SELECT p.period_key,
       COALESCE(cohort.assigned_count, 0) AS assigned_count,
       COALESCE(act.practice_attempts, 0) AS practice_attempts,
       COALESCE(act.submitted_attempt_count, 0) AS submitted_attempt_count,
       COALESCE(act.guide_attempts, 0) AS guide_attempts,
       COALESCE(act.participating_technicians, 0) AS participating_technicians,
       COALESCE(act.activity_completed_count, 0) AS activity_completed_count,
       COALESCE(act.ungraded_completed_count, 0) AS ungraded_completed_count,
       COALESCE(pair.completed_count, 0) AS completed_count,
       COALESCE(act.graded_count, 0) AS graded_count,
       COALESCE(act.rate_eligible_attempt_count, 0) AS rate_eligible_attempt_count,
       COALESCE(act.recorded_practice_count, 0) AS recorded_practice_count,
       COALESCE(act.historical_pass_count, 0) AS historical_pass_count,
       COALESCE(act.passed_count, 0) AS passed_count,
       COALESCE(act.passed_eligible_attempt_count, 0) AS passed_eligible_attempt_count,
       COALESCE(act.legacy_incomplete_attempt_count, 0) AS legacy_incomplete_attempt_count,
       ROUND(100.0 * COALESCE(pair.completed_count, 0)
           / NULLIF(COALESCE(cohort.assigned_count, 0), 0), 2) AS completion_rate,
       ROUND(100.0 * COALESCE(act.passed_count, 0)
           / NULLIF(COALESCE(act.graded_count, 0), 0), 2) AS pass_rate,
       ROUND(100.0 * COALESCE(pair.first_try_passed_count, 0)
           / NULLIF(COALESCE(pair.first_try_eligible_count, 0), 0), 2) AS first_try_rate,
       act.avg_duration_sec,
       COALESCE(act.duration_known_count, 0) AS duration_known_count,
       ROUND(100.0 * COALESCE(act.duration_known_count, 0)
           / NULLIF(COALESCE(act.graded_count, 0), 0), 2) AS duration_coverage_rate
  FROM periods p
  LEFT JOIN cohort_counts cohort ON cohort.period_key = p.period_key
  LEFT JOIN pair_summary pair ON pair.period_key = p.period_key
  LEFT JOIN activity_summary act ON act.period_key = p.period_key
SQL;
    $stmt = dashboard_report_execute($pdo, $sql, $params);
    $byKey = ['current' => [], 'previous' => [], 'lifetime' => []];
    foreach ($stmt->fetchAll() as $row) {
        $key = (string)($row['period_key'] ?? '');
        if ($key !== '' && array_key_exists($key, $byKey)) {
            unset($row['period_key']);
            $byKey[$key] = $row;
        }
    }
    return $byKey;
}

function dashboard_report_monthly(PDO $pdo, int $startYear, ?int $endYear = null, ?array $scope = null): array
{
    $endYear ??= $startYear;
    $params = [
        'year_start' => sprintf('%04d-01-01', $startYear),
        'year_end' => sprintf('%04d-01-01', $endYear),
    ];
    $schemaFlags = dashboard_report_schema_flags($pdo);
    $sql = dashboard_report_common_cte($scope, $params, $schemaFlags) . ",\n" . <<<'SQL'
months AS (
    SELECT month,
           LEAST(month + INTERVAL '1 month', CURRENT_DATE + INTERVAL '1 day') AS cutoff
      FROM generate_series(
               CAST(:year_start AS date),
               CAST(:year_end AS date) + INTERVAL '11 months',
               INTERVAL '1 month'
           ) AS generated(month)
),
month_cohort AS (
    SELECT DISTINCT months.month, months.cutoff, pair.person_id, pair.lab_id
      FROM months
      JOIN assignment_pairs pair
        ON pair.effective_from < months.cutoff
       AND (pair.effective_to IS NULL OR pair.effective_to >= (months.cutoff - INTERVAL '1 day')::date)
     WHERE months.month <= DATE_TRUNC('month', CURRENT_DATE)::date
),
scoped AS (
    SELECT numbered.*,
           DATE_TRUNC('month', occurred_at)::date AS month
      FROM catalog_sessions numbered
     WHERE occurred_at >= CAST(:year_start AS date)
       AND occurred_at < CAST(:year_end AS date) + INTERVAL '1 year'
),
attempt_metrics AS (
    SELECT scoped.month,
           COUNT(*) FILTER (WHERE mode IN ('Thực hành', 'practice')) AS practice_attempts,
           COUNT(*) FILTER (WHERE mode IN ('Thực hành', 'practice')) AS submitted_attempt_count,
           COUNT(*) FILTER (WHERE mode IN ('Hướng dẫn', 'guide')) AS guide_attempts,
           COUNT(DISTINCT scoped.person_id) FILTER (
               WHERE mode IN ('Thực hành', 'practice')
                 AND (
                     (is_passed IS NOT NULL AND attempt_sequence_complete IS TRUE)
                     OR is_historical_pass
                 )
           ) AS participating_technicians,
           COUNT(*) FILTER (
               WHERE mode IN ('Thực hành', 'practice')
                 AND is_passed IS NOT NULL
                 AND attempt_sequence_complete IS TRUE
           ) AS graded_count,
           COUNT(*) FILTER (
               WHERE mode IN ('Thực hành', 'practice')
                 AND is_passed IS NOT NULL
                 AND attempt_sequence_complete IS TRUE
           ) AS rate_eligible_attempt_count,
           COUNT(*) FILTER (
               WHERE mode IN ('Thực hành', 'practice')
                 AND (
                     (is_passed IS NOT NULL AND attempt_sequence_complete IS TRUE)
                     OR is_historical_pass
                 )
           ) AS recorded_practice_count,
           COUNT(*) FILTER (
               WHERE mode IN ('Thực hành', 'practice')
                 AND is_historical_pass
           ) AS historical_pass_count,
           COUNT(*) FILTER (
               WHERE mode IN ('Thực hành', 'practice')
                 AND is_passed IS TRUE
                 AND attempt_sequence_complete IS TRUE
           ) AS passed_count,
           COUNT(*) FILTER (
               WHERE mode IN ('Thực hành', 'practice')
                 AND is_passed IS TRUE
                 AND attempt_sequence_complete IS TRUE
           ) AS passed_eligible_attempt_count,
           COUNT(*) FILTER (
               WHERE mode IN ('Thực hành', 'practice')
                 AND attempt_sequence_complete IS FALSE
           ) AS legacy_incomplete_attempt_count,
           ROUND(AVG(duration_sec) FILTER (
               WHERE mode IN ('Thực hành', 'practice')
                 AND is_passed IS NOT NULL
                 AND attempt_sequence_complete IS TRUE
                 AND duration_sec > 0
           )) AS avg_duration_sec,
           COUNT(*) FILTER (
               WHERE mode IN ('Thực hành', 'practice')
                 AND is_passed IS NOT NULL
                 AND attempt_sequence_complete IS TRUE
                 AND duration_sec > 0
           ) AS duration_known_count
      FROM scoped
     GROUP BY scoped.month
),
pair_monthly_outcomes AS (
    SELECT session.person_id,
           session.lab_id,
           DATE_TRUNC('month', session.occurred_at)::date AS session_month,
           BOOL_OR(
               session.mode IN ('Thực hành', 'practice')
               AND session.is_passed IS TRUE
               AND (
                   session.attempt_sequence_complete IS TRUE
                   OR session.is_historical_pass
               )
           ) AS completed,
           MIN(session.practice_attempt_no) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS TRUE
                 AND session.attempt_sequence_complete IS TRUE
           ) AS first_pass_attempt_no
      FROM numbered_sessions session
     WHERE session.occurred_at < CURRENT_DATE + INTERVAL '1 day'
     GROUP BY session.person_id, session.lab_id, DATE_TRUNC('month', session.occurred_at)::date
),
monthly_pair_outcomes AS (
    SELECT cohort.month,
           cohort.person_id,
           cohort.lab_id,
           BOOL_OR(session.completed) AS completed,
           MIN(session.first_pass_attempt_no) AS first_pass_attempt_no
      FROM month_cohort cohort
      LEFT JOIN pair_monthly_outcomes session
        ON session.person_id = cohort.person_id
       AND session.lab_id = cohort.lab_id
       AND session.session_month <= cohort.month
     GROUP BY cohort.month, cohort.person_id, cohort.lab_id
),
pair_metrics AS (
    SELECT month,
           COUNT(*) AS assigned_count,
           COUNT(*) FILTER (WHERE completed IS TRUE) AS completed_count,
           COUNT(*) FILTER (WHERE first_pass_attempt_no = 1) AS first_try_count,
           COUNT(first_pass_attempt_no) AS first_try_eligible_count
      FROM monthly_pair_outcomes
     GROUP BY month
)
SELECT TO_CHAR(months.month, 'YYYY-MM') AS month,
       COALESCE(attempt.practice_attempts, 0) AS practice_attempts,
       COALESCE(attempt.submitted_attempt_count, 0) AS submitted_attempt_count,
       COALESCE(attempt.guide_attempts, 0) AS guide_attempts,
       COALESCE(attempt.participating_technicians, 0) AS participating_technicians,
       COALESCE(pair.assigned_count, 0) AS assigned_count,
       COALESCE(pair.completed_count, 0) AS completed_count,
       COALESCE(attempt.graded_count, 0) AS graded_count,
       COALESCE(attempt.rate_eligible_attempt_count, 0) AS rate_eligible_attempt_count,
       COALESCE(attempt.recorded_practice_count, 0) AS recorded_practice_count,
       COALESCE(attempt.historical_pass_count, 0) AS historical_pass_count,
       COALESCE(attempt.passed_count, 0) AS passed_count,
       COALESCE(attempt.passed_eligible_attempt_count, 0) AS passed_eligible_attempt_count,
       COALESCE(attempt.legacy_incomplete_attempt_count, 0) AS legacy_incomplete_attempt_count,
       ROUND(100.0 * COALESCE(pair.completed_count, 0)
           / NULLIF(pair.assigned_count, 0), 2) AS completion_rate,
       ROUND(100.0 * COALESCE(attempt.passed_count, 0) / NULLIF(attempt.graded_count, 0), 2) AS pass_rate,
       ROUND(100.0 * COALESCE(pair.first_try_count, 0)
           / NULLIF(pair.first_try_eligible_count, 0), 2) AS first_try_rate,
       attempt.avg_duration_sec,
       COALESCE(attempt.duration_known_count, 0) AS duration_known_count,
       ((months.month + INTERVAL '1 month') > DATE_TRUNC('month', CURRENT_DATE) + INTERVAL '1 month') AS is_future
  FROM months
  LEFT JOIN attempt_metrics attempt ON attempt.month = months.month
  LEFT JOIN pair_metrics pair ON pair.month = months.month
 ORDER BY months.month
SQL;
    $stmt = dashboard_report_execute($pdo, $sql, $params);
    return $stmt->fetchAll();
}

/**
 * Region reporting intentionally uses the current active roster, not class/lab
 * assignments. Every active technician is in scope for every active lab and
 * every valid session is considered, including sessions without an assignment.
 */
function dashboard_report_region_common_cte(
    ?array $scope = null,
    array &$params = [],
    array $schemaFlags = []
): string {
    $isScoped = $scope !== null && strtoupper((string)($scope['data_scope'] ?? 'ALL')) !== 'ALL';
    $hasVktvDomain = !empty($schemaFlags['has_v_ktv_business_domain']);
    $hasReportableKtv = !empty($schemaFlags['has_is_reportable_ktv']);
    $reportableFilter = $hasReportableKtv
        ? "\n       AND roster.is_reportable_ktv = TRUE"
        : '';
    $rosterScopeFilter = $isScoped && function_exists('rbac_ktv_directory_predicate')
        ? "\n       AND (" . rbac_ktv_directory_predicate($scope, $params, 'roster', 'dr_reg', $hasVktvDomain) . ")"
        : '';
    $includeFirebase = $scope === null || !empty($scope['include_unassigned_ftc']);
    $firebaseGuard = $includeFirebase ? '' : "\n       AND FALSE";

    return <<<SQL
WITH roster_people AS (
    SELECT roster.user_id::text AS person_id,
           roster.user_id,
           roster.employee_id,
           roster.display_name,
           roster.email,
           roster.region_id,
           COALESCE(NULLIF(roster.region_code, ''), 'FTC') AS region_code,
           COALESCE(NULLIF(roster.region_name, ''), NULLIF(roster.dashboard_region, ''), 'FTC') AS region_name,
           COALESCE(NULLIF(roster.dashboard_group, ''), NULLIF(roster.region_name, ''), 'FTC') AS dashboard_group,
           roster.unit_id,
           COALESCE(NULLIF(roster.unit_code, ''), 'FTC') AS unit_code,
           COALESCE(NULLIF(roster.branch_name, ''), NULLIF(roster.unit_name, ''), 'FTC') AS branch_name
      FROM v_ktv_directory roster
     WHERE roster.is_terminated = FALSE{$reportableFilter}
       AND COALESCE(BTRIM(roster.job_title), '') <> 'Đội trưởng Triển khai bảo trì'{$rosterScopeFilter}
),
firebase_ktv_people AS (
    SELECT 'firebase:' || LOWER(event.normalized_email) AS person_id,
           NULL::uuid AS user_id,
           NULL::varchar AS employee_id,
           MAX(NULLIF(timer.name, '')) AS display_name,
           LOWER(event.normalized_email) AS email,
           NULL::uuid AS region_id,
           'FTC'::varchar AS region_code,
           'FTC'::varchar AS region_name,
           'FTC'::varchar AS dashboard_group,
           NULL::uuid AS unit_id,
           'FTC'::varchar AS unit_code,
           'FTC'::varchar AS branch_name
      FROM firebase_legacy_import_events event
      JOIN timer_sessions timer ON timer.id = event.timer_session_id
     WHERE event.account_group = 'KTV'
       AND event.resolution_status = 'imported'
       AND NULLIF(event.normalized_email, '') IS NOT NULL
       AND NOT COALESCE(timer.is_mock, FALSE){$firebaseGuard}
       AND NOT EXISTS (
           SELECT 1
             FROM v_ktv_directory roster
            WHERE roster.is_terminated = FALSE
              AND LOWER(roster.email) = LOWER(event.normalized_email)
       )
     GROUP BY LOWER(event.normalized_email)
),
regional_people AS (
    SELECT * FROM roster_people
    UNION ALL
    SELECT * FROM firebase_ktv_people
),
regional_identities AS (
    SELECT person_id, 'user:' || user_id::text AS identity_key
      FROM regional_people WHERE user_id IS NOT NULL
    UNION
    SELECT person_id, 'email:' || LOWER(email)
      FROM regional_people WHERE NULLIF(email, '') IS NOT NULL
    UNION
    SELECT person_id, 'employee:' || employee_id
      FROM regional_people WHERE NULLIF(employee_id, '') IS NOT NULL
),
active_labs AS (
    SELECT lab.lab_id,
           lab.lab_name,
           lab.sort_order AS lab_sort_order,
           device.device_id,
           device.device_name,
           device.sort_order AS device_sort_order
      FROM lab_catalog lab
      JOIN device_catalog device ON device.device_id = lab.device_id
     WHERE lab.is_active = TRUE
       AND device.is_active = TRUE
),
numbered_sessions AS (
    SELECT timer.id,
           identity.person_id,
           lab.lab_id,
           lab.device_id,
           COALESCE(timer.started_at, timer.finished_at, timer.created_at) AS occurred_at,
           timer.mode,
           timer.status,
           timer.is_passed,
           timer.attempt_sequence_complete,
           timer.seed_batch,
           (
               timer.is_passed IS TRUE
               AND timer.attempt_sequence_complete IS FALSE
               AND timer.seed_batch LIKE 'firebase-v1-%'
           ) AS is_historical_pass,
           timer.duration_sec
      FROM timer_sessions timer
      JOIN active_labs lab ON lab.lab_id = timer.lab_id
      JOIN regional_identities identity
        ON identity.identity_key = CASE
            WHEN timer.user_id IS NOT NULL THEN 'user:' || timer.user_id::text
            WHEN NULLIF(timer.email, '') IS NOT NULL THEN 'email:' || LOWER(timer.email)
            ELSE 'employee:' || COALESCE(timer.technician_id, '')
        END
     WHERE NOT COALESCE(timer.is_mock, FALSE)
       AND timer.status IN ('completed', 'failed')
)
SQL;
}

/**
 * Build the region x lab matrix in PostgreSQL when technician/branch details
 * are not requested. This keeps personal rows inside Neon and transfers only
 * the aggregate result to PHP.
 */
function dashboard_report_region_summary_rows(PDO $pdo, ?string $from, ?string $to, ?array $scope = null): array
{
    $activityWhere = [];
    $progressWhere = [];
    $params = [];
    if ($from !== null) {
        $activityWhere[] = 'session.occurred_at >= CAST(:activity_from_date AS date)';
        $params['activity_from_date'] = $from;
    }
    if ($to !== null) {
        $activityWhere[] = "session.occurred_at < CAST(:activity_to_date AS date) + INTERVAL '1 day'";
        $progressWhere[] = "session.occurred_at < CAST(:progress_to_date AS date) + INTERVAL '1 day'";
        $params['activity_to_date'] = $to;
        $params['progress_to_date'] = $to;
    }
    $activityPredicate = $activityWhere ? 'WHERE ' . implode(' AND ', $activityWhere) : '';
    $progressPredicate = $progressWhere ? 'WHERE ' . implode(' AND ', $progressWhere) : '';
    $schemaFlags = dashboard_report_schema_flags($pdo);
    $dataScope = strtoupper((string)($scope['data_scope'] ?? 'ALL'));
    $isScoped = $scope !== null && $dataScope !== 'ALL';
    $isBranchScope = $isScoped && $dataScope === 'BRANCH';
    $hasBusinessDomain = !empty($schemaFlags['has_region_business_domain']);
    $configuredRegionFilter = $isScoped && function_exists('rbac_region_org_predicate')
        ? "\n       AND (" . rbac_region_org_predicate($scope, $params, 'region', 'unit', 'dr_cfg', $hasBusinessDomain) . ")"
        : '';
    if ($isBranchScope) {
        $configuredBlock = <<<SQL
configured_regions AS (
    SELECT unit.unit_id AS region_id,
           unit.unit_code AS region_code,
           unit.unit_name AS region_name,
           NULL::varchar AS dashboard_group,
           unit.unit_name AS branch_name,
           0 AS scope_order
      FROM regions region
      JOIN org_units unit
        ON unit.region_id = region.region_id
       AND unit.is_active = TRUE
     WHERE region.is_active = TRUE{$configuredRegionFilter}
     GROUP BY unit.unit_id, unit.unit_code, unit.unit_name
),
unconfigured_regions AS (
    SELECT person.unit_id AS region_id,
           person.unit_code AS region_code,
           COALESCE(NULLIF(person.branch_name, ''), NULLIF(person.unit_code, ''), 'Chi nhánh') AS region_name,
           NULL::varchar AS dashboard_group,
           COALESCE(NULLIF(person.branch_name, ''), NULLIF(person.unit_code, ''), 'Chi nhánh') AS branch_name,
           1 AS scope_order
      FROM regional_people person
     WHERE NOT EXISTS (
         SELECT 1 FROM configured_regions configured
          WHERE configured.region_id IS NOT DISTINCT FROM person.unit_id
            AND configured.region_code = person.unit_code
     )
     GROUP BY person.unit_id, person.unit_code, COALESCE(NULLIF(person.branch_name, ''), NULLIF(person.unit_code, ''), 'Chi nhánh')
),
region_scopes AS (
    SELECT * FROM configured_regions
    UNION ALL
    SELECT * FROM unconfigured_regions
),
region_population AS (
    SELECT scope.region_id,
           scope.region_code,
           scope.region_name,
           scope.dashboard_group,
           scope.branch_name,
           scope.scope_order,
           COUNT(DISTINCT person.person_id)::bigint AS population_count
      FROM region_scopes scope
      LEFT JOIN regional_people person
        ON person.unit_id IS NOT DISTINCT FROM scope.region_id
       AND person.unit_code = scope.region_code
     GROUP BY scope.region_id, scope.region_code, scope.region_name, scope.dashboard_group, scope.branch_name, scope.scope_order
),
region_metrics AS (
    SELECT person.unit_id AS region_id,
           person.unit_code AS region_code,
           COALESCE(NULLIF(person.branch_name, ''), NULLIF(person.unit_code, ''), 'Chi nhánh') AS region_name,
           NULL::varchar AS dashboard_group,
           metric.lab_id,
           COUNT(*) FILTER (WHERE COALESCE(activity.recorded_practice_count, 0) > 0)::bigint AS attempted_count,
           COUNT(*) FILTER (WHERE progress.completed IS TRUE)::bigint AS completed_count,
           COALESCE(SUM(activity.submitted_attempt_count), 0)::bigint AS submitted_attempt_count,
           COALESCE(SUM(activity.attempt_count), 0)::bigint AS attempt_count,
           COALESCE(SUM(activity.recorded_practice_count), 0)::bigint AS recorded_practice_count,
           COALESCE(SUM(activity.historical_pass_count), 0)::bigint AS historical_pass_count,
           COALESCE(SUM(activity.pass_count), 0)::bigint AS pass_count,
           COALESCE(SUM(activity.incomplete_attempt_count), 0)::bigint AS incomplete_attempt_count
      FROM metric_pairs metric
      JOIN regional_people person USING (person_id)
      LEFT JOIN activity USING (person_id, lab_id)
      LEFT JOIN progress USING (person_id, lab_id)
     GROUP BY person.unit_id, person.unit_code, COALESCE(NULLIF(person.branch_name, ''), NULLIF(person.unit_code, ''), 'Chi nhánh'), metric.lab_id
)
SQL;
    } else {
        $configuredBlock = <<<SQL
configured_regions AS (
    SELECT region.region_id,
           region.region_code,
           region.region_name,
           region.dashboard_group,
           STRING_AGG(DISTINCT NULLIF(unit.unit_name, ''), ', ' ORDER BY NULLIF(unit.unit_name, '')) AS branch_name,
           0 AS scope_order
      FROM regions region
      LEFT JOIN org_units unit
        ON unit.region_id = region.region_id
       AND unit.is_active = TRUE
     WHERE region.is_active = TRUE{$configuredRegionFilter}
     GROUP BY region.region_id, region.region_code, region.region_name, region.dashboard_group
),
unconfigured_regions AS (
    SELECT person.region_id,
           person.region_code,
           person.region_name,
           person.dashboard_group,
           STRING_AGG(DISTINCT NULLIF(person.branch_name, ''), ', ' ORDER BY NULLIF(person.branch_name, '')) AS branch_name,
           1 AS scope_order
      FROM regional_people person
     WHERE NOT EXISTS (
         SELECT 1 FROM configured_regions configured
          WHERE configured.region_id IS NOT DISTINCT FROM person.region_id
            AND configured.region_code = person.region_code
     )
     GROUP BY person.region_id, person.region_code, person.region_name, person.dashboard_group
),
region_scopes AS (
    SELECT * FROM configured_regions
    UNION ALL
    SELECT * FROM unconfigured_regions
),
region_population AS (
    SELECT scope.region_id,
           scope.region_code,
           scope.region_name,
           scope.dashboard_group,
           scope.branch_name,
           scope.scope_order,
           COUNT(DISTINCT person.person_id)::bigint AS population_count
      FROM region_scopes scope
      LEFT JOIN regional_people person
        ON person.region_id IS NOT DISTINCT FROM scope.region_id
       AND person.region_code = scope.region_code
     GROUP BY scope.region_id, scope.region_code, scope.region_name, scope.dashboard_group, scope.branch_name, scope.scope_order
),
region_metrics AS (
    SELECT person.region_id,
           person.region_code,
           person.region_name,
           person.dashboard_group,
           metric.lab_id,
           COUNT(*) FILTER (WHERE COALESCE(activity.recorded_practice_count, 0) > 0)::bigint AS attempted_count,
           COUNT(*) FILTER (WHERE progress.completed IS TRUE)::bigint AS completed_count,
           COALESCE(SUM(activity.submitted_attempt_count), 0)::bigint AS submitted_attempt_count,
           COALESCE(SUM(activity.attempt_count), 0)::bigint AS attempt_count,
           COALESCE(SUM(activity.recorded_practice_count), 0)::bigint AS recorded_practice_count,
           COALESCE(SUM(activity.historical_pass_count), 0)::bigint AS historical_pass_count,
           COALESCE(SUM(activity.pass_count), 0)::bigint AS pass_count,
           COALESCE(SUM(activity.incomplete_attempt_count), 0)::bigint AS incomplete_attempt_count
      FROM metric_pairs metric
      JOIN regional_people person USING (person_id)
      LEFT JOIN activity USING (person_id, lab_id)
      LEFT JOIN progress USING (person_id, lab_id)
     GROUP BY person.region_id, person.region_code, person.region_name, person.dashboard_group, metric.lab_id
)
SQL;
    }
    $sql = dashboard_report_region_common_cte($scope, $params, $schemaFlags) . ",\n" . <<<SQL
activity AS (
    SELECT session.person_id,
           session.lab_id,
           COUNT(session.id) FILTER (WHERE session.mode IN ('Thực hành', 'practice')) AS submitted_attempt_count,
           COUNT(session.id) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS NOT NULL
                 AND session.attempt_sequence_complete IS TRUE
           ) AS attempt_count,
           COUNT(session.id) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND ((session.is_passed IS NOT NULL AND session.attempt_sequence_complete IS TRUE)
                      OR session.is_historical_pass)
           ) AS recorded_practice_count,
           COUNT(session.id) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice') AND session.is_historical_pass
           ) AS historical_pass_count,
           COUNT(session.id) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS TRUE
                 AND session.attempt_sequence_complete IS TRUE
           ) AS pass_count,
           COUNT(session.id) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.attempt_sequence_complete IS FALSE
           ) AS incomplete_attempt_count
      FROM numbered_sessions session
     $activityPredicate
     GROUP BY session.person_id, session.lab_id
),
progress AS (
    SELECT session.person_id,
           session.lab_id,
           BOOL_OR(
               session.mode IN ('Thực hành', 'practice')
               AND session.is_passed IS TRUE
               AND (session.attempt_sequence_complete IS TRUE OR session.is_historical_pass)
           ) AS completed
      FROM numbered_sessions session
     $progressPredicate
     GROUP BY session.person_id, session.lab_id
),
metric_pairs AS (
    SELECT person_id, lab_id FROM activity
    UNION
    SELECT person_id, lab_id FROM progress WHERE completed IS TRUE
),
{$configuredBlock}
SELECT population.region_id,
       population.region_code,
       population.region_name,
       population.dashboard_group,
       population.branch_name,
       lab.device_id,
       lab.device_name,
       lab.device_sort_order,
       lab.lab_id,
       lab.lab_name,
       lab.lab_sort_order,
       population.population_count,
       COALESCE(metrics.attempted_count, 0) AS attempted_count,
       COALESCE(metrics.completed_count, 0) AS completed_count,
       COALESCE(metrics.submitted_attempt_count, 0) AS submitted_attempt_count,
       COALESCE(metrics.attempt_count, 0) AS attempt_count,
       COALESCE(metrics.attempt_count, 0) AS rate_eligible_attempt_count,
       COALESCE(metrics.recorded_practice_count, 0) AS recorded_practice_count,
       COALESCE(metrics.historical_pass_count, 0) AS historical_pass_count,
       COALESCE(metrics.pass_count, 0) AS pass_count,
       COALESCE(metrics.pass_count, 0) AS passed_eligible_attempt_count,
       COALESCE(metrics.incomplete_attempt_count, 0) AS incomplete_attempt_count,
       COALESCE(metrics.incomplete_attempt_count, 0) AS legacy_incomplete_attempt_count
  FROM region_population population
 CROSS JOIN active_labs lab
  LEFT JOIN region_metrics metrics
    ON metrics.region_id IS NOT DISTINCT FROM population.region_id
   AND metrics.region_code = population.region_code
   AND metrics.lab_id = lab.lab_id
 ORDER BY population.scope_order, COALESCE(population.dashboard_group, population.region_name), population.region_name,
          lab.device_sort_order, lab.lab_sort_order, lab.lab_id
SQL;
    $stmt = dashboard_report_execute($pdo, $sql, $params);
    return $stmt->fetchAll();
}

/**
 * Compact monthly activity by the technician's current dashboard region.
 * This replaces downloading raw session rows just to draw the overview chart.
 */
function dashboard_report_monthly_regions(PDO $pdo, int $startYear, ?int $endYear = null, ?array $scope = null): array
{
    $endYear ??= $startYear;
    $params = [
        'year_start' => sprintf('%04d-01-01', $startYear),
        'year_end' => sprintf('%04d-01-01', $endYear),
    ];
    $schemaFlags = dashboard_report_schema_flags($pdo);
    $dataScope = strtoupper((string)($scope['data_scope'] ?? 'ALL'));
    $isScoped = $scope !== null && $dataScope !== 'ALL';
    $isBranchScope = $isScoped && $dataScope === 'BRANCH';
    $hasVktvDomain = !empty($schemaFlags['has_v_ktv_business_domain']);
    $rosterScopeFilter = $isScoped && function_exists('rbac_ktv_directory_predicate')
        ? "\n       AND (" . rbac_ktv_directory_predicate($scope, $params, 'roster', 'dr_mr', $hasVktvDomain) . ")"
        : '';
    $includeFirebase = $scope === null || !empty($scope['include_unassigned_ftc']);
    $firebaseGuard = $includeFirebase ? '' : "\n       AND FALSE";
    $locationExpr = $isBranchScope
        ? "COALESCE(\n               NULLIF(roster.branch_name, ''),\n               NULLIF(roster.unit_name, ''),\n               NULLIF(roster.unit_code, ''),\n               'Chi nhánh'\n           )"
        : "COALESCE(\n               NULLIF(roster.dashboard_region, ''),\n               NULLIF(roster.region_name, ''),\n               NULLIF(roster.region_code, ''),\n               'FTC'\n           )";

    $sql = dashboard_report_common_cte($scope, $params, $schemaFlags) . ",\n" . <<<SQL
people_locations AS (
    SELECT roster.user_id::text AS person_id,
           {$locationExpr} AS region
      FROM v_ktv_directory roster
     WHERE roster.is_terminated = FALSE
       AND COALESCE(BTRIM(roster.job_title), '') <> 'Đội trưởng Triển khai bảo trì'{$rosterScopeFilter}
    UNION ALL
    SELECT 'firebase:' || LOWER(event.normalized_email) AS person_id,
           'FTC' AS region
      FROM firebase_legacy_import_events event
      JOIN timer_sessions timer ON timer.id = event.timer_session_id
     WHERE event.account_group = 'KTV'
       AND event.resolution_status = 'imported'
       AND NULLIF(event.normalized_email, '') IS NOT NULL
       AND NOT COALESCE(timer.is_mock, FALSE){$firebaseGuard}
       AND NOT EXISTS (
           SELECT 1
             FROM v_ktv_directory roster
            WHERE roster.is_terminated = FALSE
              AND LOWER(roster.email) = LOWER(event.normalized_email)
       )
     GROUP BY LOWER(event.normalized_email)
),
region_population AS (
    SELECT location.region,
           COUNT(DISTINCT location.person_id) AS headcount
      FROM people_locations location
     GROUP BY location.region
),
months AS (
    SELECT month::date AS month
      FROM generate_series(
               CAST(:year_start AS date),
               CAST(:year_end AS date) + INTERVAL '11 months',
               INTERVAL '1 month'
           ) AS generated(month)
),
activity AS (
    SELECT DATE_TRUNC('month', session.occurred_at)::date AS month,
           location.region,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND (
                     (session.is_passed IS NOT NULL AND session.attempt_sequence_complete IS TRUE)
                     OR session.is_historical_pass
                 )
           ) AS recorded_practice_count,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS NOT NULL
                 AND session.attempt_sequence_complete IS TRUE
           ) AS rate_eligible_attempt_count,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS TRUE
                 AND session.attempt_sequence_complete IS TRUE
           ) AS passed_eligible_attempt_count,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_historical_pass
           ) AS historical_pass_count,
           COUNT(DISTINCT session.person_id) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS TRUE
                 AND (
                     session.attempt_sequence_complete IS TRUE
                     OR session.is_historical_pass
                 )
           ) AS passed_technicians
      FROM catalog_sessions session
      JOIN people_locations location ON location.person_id = session.person_id
     WHERE session.occurred_at >= CAST(:year_start AS date)
       AND session.occurred_at < CAST(:year_end AS date) + INTERVAL '1 year'
     GROUP BY DATE_TRUNC('month', session.occurred_at)::date, location.region
)
SELECT TO_CHAR(months.month, 'YYYY-MM') AS month,
       population.region,
       population.headcount,
       COALESCE(activity.recorded_practice_count, 0) AS recorded_practice_count,
       COALESCE(activity.rate_eligible_attempt_count, 0) AS rate_eligible_attempt_count,
       COALESCE(activity.passed_eligible_attempt_count, 0) AS passed_eligible_attempt_count,
       COALESCE(activity.historical_pass_count, 0) AS historical_pass_count,
       COALESCE(activity.passed_technicians, 0) AS passed_technicians
  FROM months
 CROSS JOIN region_population population
  LEFT JOIN activity
    ON activity.month = months.month
   AND activity.region = population.region
 ORDER BY months.month, population.region
SQL;
    $stmt = dashboard_report_execute($pdo, $sql, $params);
    return $stmt->fetchAll();
}

function dashboard_report_daily_regions(PDO $pdo, string $from, string $to, ?array $scope = null): array
{
    $params = [
        'range_start' => $from,
        'range_end' => $to,
    ];
    $schemaFlags = dashboard_report_schema_flags($pdo);
    $dataScope = strtoupper((string)($scope['data_scope'] ?? 'ALL'));
    $isScoped = $scope !== null && $dataScope !== 'ALL';
    $isBranchScope = $isScoped && $dataScope === 'BRANCH';
    $hasVktvDomain = !empty($schemaFlags['has_v_ktv_business_domain']);
    $rosterScopeFilter = $isScoped && function_exists('rbac_ktv_directory_predicate')
        ? "\n       AND (" . rbac_ktv_directory_predicate($scope, $params, 'roster', 'dr_dr', $hasVktvDomain) . ")"
        : '';
    $includeFirebase = $scope === null || !empty($scope['include_unassigned_ftc']);
    $firebaseGuard = $includeFirebase ? '' : "\n       AND FALSE";
    $locationExpr = $isBranchScope
        ? "COALESCE(\n               NULLIF(roster.branch_name, ''),\n               NULLIF(roster.unit_name, ''),\n               NULLIF(roster.unit_code, ''),\n               'Chi nhánh'\n           )"
        : "COALESCE(\n               NULLIF(roster.dashboard_region, ''),\n               NULLIF(roster.region_name, ''),\n               NULLIF(roster.region_code, ''),\n               'FTC'\n           )";

    $sql = dashboard_report_common_cte($scope, $params, $schemaFlags) . ",\n" . <<<SQL
people_locations AS (
    SELECT roster.user_id::text AS person_id,
           {$locationExpr} AS region
      FROM v_ktv_directory roster
     WHERE roster.is_terminated = FALSE
       AND COALESCE(BTRIM(roster.job_title), '') <> 'Đội trưởng Triển khai bảo trì'{$rosterScopeFilter}
    UNION ALL
    SELECT 'firebase:' || LOWER(event.normalized_email) AS person_id,
           'FTC' AS region
      FROM firebase_legacy_import_events event
      JOIN timer_sessions timer ON timer.id = event.timer_session_id
     WHERE event.account_group = 'KTV'
       AND event.resolution_status = 'imported'
       AND NULLIF(event.normalized_email, '') IS NOT NULL
       AND NOT COALESCE(timer.is_mock, FALSE){$firebaseGuard}
       AND NOT EXISTS (
           SELECT 1
             FROM v_ktv_directory roster
            WHERE roster.is_terminated = FALSE
              AND LOWER(roster.email) = LOWER(event.normalized_email)
       )
     GROUP BY LOWER(event.normalized_email)
),
region_population AS (
    SELECT location.region,
           COUNT(DISTINCT location.person_id) AS headcount
      FROM people_locations location
     GROUP BY location.region
),
days AS (
    SELECT day::date AS day
      FROM generate_series(
               CAST(:range_start AS date),
               CAST(:range_end AS date),
               INTERVAL '1 day'
           ) AS generated(day)
),
range_sessions AS (
    SELECT session.occurred_at::date AS day,
           location.region,
           session.person_id,
           session.mode,
           session.is_passed,
           session.attempt_sequence_complete,
           session.is_historical_pass
      FROM catalog_sessions session
      JOIN people_locations location ON location.person_id = session.person_id
     WHERE session.occurred_at >= CAST(:range_start AS date)
       AND session.occurred_at < CAST(:range_end AS date) + INTERVAL '1 day'
),
activity AS (
    SELECT session.day,
           session.region,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND (
                     (session.is_passed IS NOT NULL AND session.attempt_sequence_complete IS TRUE)
                     OR session.is_historical_pass
                 )
           ) AS recorded_practice_count,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS NOT NULL
                 AND session.attempt_sequence_complete IS TRUE
           ) AS rate_eligible_attempt_count,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS TRUE
                 AND session.attempt_sequence_complete IS TRUE
           ) AS passed_eligible_attempt_count,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_historical_pass
           ) AS historical_pass_count,
           COUNT(DISTINCT session.person_id) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS TRUE
                 AND (
                     session.attempt_sequence_complete IS TRUE
                     OR session.is_historical_pass
                 )
           ) AS passed_technicians
      FROM range_sessions session
     GROUP BY session.day, session.region
),
period_activity AS (
    SELECT session.region,
           COUNT(*) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND (
                     (session.is_passed IS NOT NULL AND session.attempt_sequence_complete IS TRUE)
                     OR session.is_historical_pass
                 )
           ) AS period_recorded_practice_count,
           COUNT(DISTINCT session.person_id) FILTER (
               WHERE session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS TRUE
                 AND (
                     session.attempt_sequence_complete IS TRUE
                     OR session.is_historical_pass
                 )
           ) AS period_passed_technicians
      FROM range_sessions session
     GROUP BY session.region
)
SELECT TO_CHAR(days.day, 'YYYY-MM-DD') AS day,
       population.region,
       population.headcount,
       COALESCE(activity.recorded_practice_count, 0) AS recorded_practice_count,
       COALESCE(activity.rate_eligible_attempt_count, 0) AS rate_eligible_attempt_count,
       COALESCE(activity.passed_eligible_attempt_count, 0) AS passed_eligible_attempt_count,
       COALESCE(activity.historical_pass_count, 0) AS historical_pass_count,
       COALESCE(activity.passed_technicians, 0) AS passed_technicians,
       COALESCE(period_activity.period_passed_technicians, 0) AS period_passed_technicians,
       COALESCE(period_activity.period_recorded_practice_count, 0) AS period_recorded_practice_count
  FROM days
 CROSS JOIN region_population population
  LEFT JOIN activity
    ON activity.day = days.day
   AND activity.region = population.region
  LEFT JOIN period_activity
    ON period_activity.region = population.region
 ORDER BY days.day, population.region
SQL;
    $stmt = dashboard_report_execute($pdo, $sql, $params);
    return $stmt->fetchAll();
}

function dashboard_report_weekly_regions(PDO $pdo, string $monday, string $sunday, ?array $scope = null): array
{
    return dashboard_report_daily_regions($pdo, $monday, $sunday, $scope);
}

function dashboard_report_branch_drilldown(
    PDO $pdo,
    ?string $from,
    ?string $to,
    ?array $activeLabIds = null,
    ?array $scope = null
): array {
    $progressWhere = [];
    $params = [];
    $inActivityWindow = 'TRUE';
    if ($from !== null) {
        $inActivityWindow = 'session.occurred_at >= CAST(:activity_from_date AS date)';
        $params['activity_from_date'] = $from;
    }
    if ($to !== null) {
        $progressWhere[] = "session.occurred_at < CAST(:progress_to_date AS date) + INTERVAL '1 day'";
        $params['progress_to_date'] = $to;
    }
    $progressPredicate = $progressWhere ? 'WHERE ' . implode(' AND ', $progressWhere) : '';
    $schemaFlags = dashboard_report_schema_flags($pdo);
    $sql = dashboard_report_region_common_cte($scope, $params, $schemaFlags) . ",\n" . <<<SQL
pair_stats AS (
    SELECT session.person_id,
           session.lab_id,
           COUNT(session.id) FILTER (
               WHERE $inActivityWindow
                 AND session.mode IN ('Thực hành', 'practice')
           ) AS submitted_attempt_count,
           COUNT(session.id) FILTER (
               WHERE $inActivityWindow
                 AND session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS NOT NULL
                 AND session.attempt_sequence_complete IS TRUE
           ) AS attempt_count,
           COUNT(session.id) FILTER (
               WHERE $inActivityWindow
                 AND session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS NOT NULL
                 AND session.attempt_sequence_complete IS TRUE
           ) AS rate_eligible_attempt_count,
           COUNT(session.id) FILTER (
               WHERE $inActivityWindow
                 AND session.mode IN ('Thực hành', 'practice')
                 AND (
                     (
                         session.is_passed IS NOT NULL
                         AND session.attempt_sequence_complete IS TRUE
                     )
                     OR session.is_historical_pass
                 )
           ) AS recorded_practice_count,
           COUNT(session.id) FILTER (
               WHERE $inActivityWindow
                 AND session.mode IN ('Thực hành', 'practice')
                 AND session.is_historical_pass
           ) AS historical_pass_count,
           COUNT(session.id) FILTER (
               WHERE $inActivityWindow
                 AND session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS TRUE
                 AND session.attempt_sequence_complete IS TRUE
           ) AS pass_count,
           COUNT(session.id) FILTER (
               WHERE $inActivityWindow
                 AND session.mode IN ('Thực hành', 'practice')
                 AND session.is_passed IS TRUE
                 AND session.attempt_sequence_complete IS TRUE
           ) AS passed_eligible_attempt_count,
           COUNT(session.id) FILTER (
               WHERE $inActivityWindow
                 AND session.mode IN ('Thực hành', 'practice')
                 AND session.attempt_sequence_complete IS FALSE
           ) AS incomplete_attempt_count,
           COUNT(session.id) FILTER (
               WHERE $inActivityWindow
                 AND session.mode IN ('Thực hành', 'practice')
                 AND session.attempt_sequence_complete IS FALSE
           ) AS legacy_incomplete_attempt_count,
           BOOL_OR(
               session.mode IN ('Thực hành', 'practice')
               AND session.is_passed IS TRUE
               AND (
                   session.attempt_sequence_complete IS TRUE
                   OR session.is_historical_pass
               )
           ) AS completed
      FROM numbered_sessions session
     $progressPredicate
     GROUP BY session.person_id, session.lab_id
    HAVING COUNT(session.id) FILTER (WHERE $inActivityWindow) > 0
        OR BOOL_OR(
               session.mode IN ('Thực hành', 'practice')
               AND session.is_passed IS TRUE
               AND (
                   session.attempt_sequence_complete IS TRUE
                   OR session.is_historical_pass
               )
           ) IS TRUE
)
SELECT person.*,
       lab.device_id,
       lab.device_name,
       lab.device_sort_order,
       lab.lab_id,
       lab.lab_name,
       lab.lab_sort_order,
       COALESCE(stats.submitted_attempt_count, 0) AS submitted_attempt_count,
       COALESCE(stats.attempt_count, 0) AS attempt_count,
       COALESCE(stats.rate_eligible_attempt_count, 0) AS rate_eligible_attempt_count,
       COALESCE(stats.recorded_practice_count, 0) AS recorded_practice_count,
       COALESCE(stats.historical_pass_count, 0) AS historical_pass_count,
       COALESCE(stats.pass_count, 0) AS pass_count,
       COALESCE(stats.passed_eligible_attempt_count, 0) AS passed_eligible_attempt_count,
       COALESCE(stats.incomplete_attempt_count, 0) AS incomplete_attempt_count,
       COALESCE(stats.legacy_incomplete_attempt_count, 0) AS legacy_incomplete_attempt_count,
       COALESCE(stats.completed, FALSE) AS completed
  FROM pair_stats stats
  JOIN regional_people person USING (person_id)
  JOIN active_labs lab USING (lab_id)
 ORDER BY COALESCE(person.dashboard_group, person.region_name), person.region_name,
          person.branch_name, person.display_name, person.employee_id,
          lab.device_sort_order, lab.lab_sort_order, lab.lab_id
SQL;
    $stmt = dashboard_report_execute($pdo, $sql, $params);

    $regions = [];
    $isScoped = $scope !== null && strtoupper((string)($scope['data_scope'] ?? 'ALL')) !== 'ALL';
    $hasBusinessDomain = !empty($schemaFlags['has_region_business_domain']);
    $orgParams = [];
    $orgFilter = $isScoped && function_exists('rbac_region_org_predicate')
        ? "\n           AND (" . rbac_region_org_predicate($scope, $orgParams, 'region', 'unit', 'dr_bd_org', $hasBusinessDomain) . ")"
        : '';
    $organizationRows = dashboard_report_execute(
        $pdo,
        "SELECT region.region_id, region.region_code, region.region_name, region.dashboard_group,
                unit.unit_id, unit.unit_code, unit.unit_name
           FROM regions region
           LEFT JOIN org_units unit
             ON unit.region_id = region.region_id
            AND unit.is_active = TRUE
          WHERE region.is_active = TRUE{$orgFilter}
          ORDER BY COALESCE(region.dashboard_group, region.region_name), region.region_name, unit.unit_name, unit.unit_code",
        $orgParams
    )->fetchAll();
    foreach ($organizationRows as $organization) {
        $regionKey = (string)$organization['region_id'] . '|' . (string)$organization['region_code'];
        if (!isset($regions[$regionKey])) {
            $regions[$regionKey] = [
                'region' => [
                    'region_id' => $organization['region_id'],
                    'code' => (string)$organization['region_code'],
                    'name' => (string)$organization['region_name'],
                    'dashboard_group' => $organization['dashboard_group'] ?? null,
                ],
                'branches' => [],
            ];
        }
        if ($organization['unit_id'] !== null) {
            $unitKey = (string)$organization['unit_id'] . '|' . (string)$organization['unit_code'];
            $regions[$regionKey]['branches'][$unitKey] = [
                'unit_id' => $organization['unit_id'],
                'unit_code' => (string)$organization['unit_code'],
                'name' => (string)$organization['unit_name'],
                'cells' => [],
                'total' => ['population_count' => 0, 'attempted_count' => 0, 'completed_count' => 0, 'attempt_count' => 0, 'recorded_practice_count' => 0, 'historical_pass_count' => 0, 'incomplete_attempt_count' => 0],
                'technicians' => [],
            ];
        }
    }
    $rosterParams = [];
    $rosterRows = dashboard_report_execute(
        $pdo,
        dashboard_report_region_common_cte($scope, $rosterParams, $schemaFlags) . "\n"
        . "SELECT person_id, user_id, employee_id, display_name, email,
                  region_id, region_code, region_name, dashboard_group,
                  unit_id, unit_code, branch_name
             FROM regional_people
            ORDER BY COALESCE(dashboard_group, region_name), region_name,
                     branch_name, display_name, employee_id",
        $rosterParams
    )->fetchAll();
    foreach ($rosterRows as $roster) {
        $regionKey = (string)$roster['region_id'] . '|' . (string)$roster['region_code'];
        $unitKey = (string)$roster['unit_id'] . '|' . (string)$roster['unit_code'];
        if (!isset($regions[$regionKey])) {
            $regions[$regionKey] = [
                'region' => [
                    'region_id' => $roster['region_id'] ?? null,
                    'code' => (string)$roster['region_code'],
                    'name' => (string)$roster['region_name'],
                    'dashboard_group' => $roster['dashboard_group'] ?? null,
                ],
                'branches' => [],
            ];
        }
        if (!isset($regions[$regionKey]['branches'][$unitKey])) {
            $regions[$regionKey]['branches'][$unitKey] = [
                'unit_id' => $roster['unit_id'] ?? null,
                'unit_code' => (string)$roster['unit_code'],
                'name' => (string)$roster['branch_name'],
                'cells' => [],
                'total' => ['population_count' => 0, 'attempted_count' => 0, 'completed_count' => 0, 'attempt_count' => 0, 'recorded_practice_count' => 0, 'historical_pass_count' => 0, 'incomplete_attempt_count' => 0],
                'technicians' => [],
            ];
        }
        $personKey = (string)$roster['person_id'];
        $regions[$regionKey]['branches'][$unitKey]['technicians'][$personKey] = [
            'user_id' => $roster['user_id'] ?? null,
            'employee_id' => (string)($roster['employee_id'] ?? ''),
            'display_name' => (string)($roster['display_name'] ?? ''),
            'email' => (string)($roster['email'] ?? ''),
            'cells' => [],
            'total' => ['pass_count' => 0, 'attempt_count' => 0, 'recorded_practice_count' => 0, 'historical_pass_count' => 0, 'incomplete_attempt_count' => 0],
        ];
    }

    if ($activeLabIds === null) {
        $activeLabIds = $pdo->query(
            'SELECT lab.lab_id
               FROM lab_catalog lab
               JOIN device_catalog device ON device.device_id = lab.device_id
              WHERE lab.is_active = TRUE AND device.is_active = TRUE
              ORDER BY device.sort_order, device.device_id, lab.sort_order, lab.lab_id'
        )->fetchAll(PDO::FETCH_COLUMN);
    }
    foreach ($regions as &$region) {
        foreach ($region['branches'] as &$branch) {
            $population = count($branch['technicians']);
            foreach ($activeLabIds as $activeLabId) {
                $branch['cells'][(string)$activeLabId] = [
                    'population_count' => $population,
                    'attempted_count' => 0,
                    'completed_count' => 0,
                    'submitted_attempt_count' => 0,
                    'attempt_count' => 0,
                    'rate_eligible_attempt_count' => 0,
                    'recorded_practice_count' => 0,
                    'historical_pass_count' => 0,
                    'pass_count' => 0,
                    'passed_eligible_attempt_count' => 0,
                    'incomplete_attempt_count' => 0,
                    'legacy_incomplete_attempt_count' => 0,
                ];
                $branch['total']['population_count'] += $population;
            }
        }
        unset($branch);
    }
    unset($region);
    while ($row = $stmt->fetch()) {
        $regionKey = (string)($row['region_id'] ?? '') . '|' . (string)$row['region_code'];
        $unitKey = (string)($row['unit_id'] ?? '') . '|' . (string)$row['unit_code'];
        $personKey = (string)$row['person_id'];
        $labId = (string)$row['lab_id'];
        if (!isset($regions[$regionKey])) {
            $regions[$regionKey] = [
                'region' => [
                    'region_id' => $row['region_id'] ?? null,
                    'code' => (string)$row['region_code'],
                    'name' => (string)$row['region_name'],
                    'dashboard_group' => $row['dashboard_group'] ?? null,
                ],
                'branches' => [],
            ];
        }
        if (!isset($regions[$regionKey]['branches'][$unitKey])) {
            $regions[$regionKey]['branches'][$unitKey] = [
                'unit_id' => $row['unit_id'] ?? null,
                'unit_code' => (string)$row['unit_code'],
                'name' => (string)$row['branch_name'],
                'cells' => [],
                'total' => ['population_count' => 0, 'attempted_count' => 0, 'completed_count' => 0, 'attempt_count' => 0, 'recorded_practice_count' => 0, 'historical_pass_count' => 0, 'incomplete_attempt_count' => 0],
                'technicians' => [],
            ];
        }
        $branch =& $regions[$regionKey]['branches'][$unitKey];
        if (!isset($branch['cells'][$labId])) {
            $branch['cells'][$labId] = ['population_count' => 0, 'attempted_count' => 0, 'completed_count' => 0, 'submitted_attempt_count' => 0, 'attempt_count' => 0, 'rate_eligible_attempt_count' => 0, 'recorded_practice_count' => 0, 'historical_pass_count' => 0, 'pass_count' => 0, 'passed_eligible_attempt_count' => 0, 'incomplete_attempt_count' => 0, 'legacy_incomplete_attempt_count' => 0];
        }
        $submittedAttempts = (int)$row['submitted_attempt_count'];
        $attempts = (int)$row['attempt_count'];
        $recordedPractices = (int)$row['recorded_practice_count'];
        $historicalPasses = (int)$row['historical_pass_count'];
        $passes = (int)$row['pass_count'];
        $incompleteAttempts = (int)$row['incomplete_attempt_count'];
        $completed = in_array($row['completed'], [true, 1, '1', 't', 'true'], true);
        $branch['cells'][$labId]['attempted_count'] += $recordedPractices > 0 ? 1 : 0;
        $branch['cells'][$labId]['completed_count'] += $completed ? 1 : 0;
        $branch['cells'][$labId]['submitted_attempt_count'] += $submittedAttempts;
        $branch['cells'][$labId]['attempt_count'] += $attempts;
        $branch['cells'][$labId]['rate_eligible_attempt_count'] += $attempts;
        $branch['cells'][$labId]['recorded_practice_count'] += $recordedPractices;
        $branch['cells'][$labId]['historical_pass_count'] += $historicalPasses;
        $branch['cells'][$labId]['pass_count'] += $passes;
        $branch['cells'][$labId]['passed_eligible_attempt_count'] += $passes;
        $branch['cells'][$labId]['incomplete_attempt_count'] += $incompleteAttempts;
        $branch['cells'][$labId]['legacy_incomplete_attempt_count'] += $incompleteAttempts;
        $branch['total']['attempted_count'] += $recordedPractices > 0 ? 1 : 0;
        $branch['total']['completed_count'] += $completed ? 1 : 0;
        $branch['total']['submitted_attempt_count'] = ($branch['total']['submitted_attempt_count'] ?? 0) + $submittedAttempts;
        $branch['total']['attempt_count'] += $attempts;
        $branch['total']['rate_eligible_attempt_count'] = ($branch['total']['rate_eligible_attempt_count'] ?? 0) + $attempts;
        $branch['total']['recorded_practice_count'] += $recordedPractices;
        $branch['total']['historical_pass_count'] += $historicalPasses;
        $branch['total']['pass_count'] = ($branch['total']['pass_count'] ?? 0) + $passes;
        $branch['total']['passed_eligible_attempt_count'] = ($branch['total']['passed_eligible_attempt_count'] ?? 0) + $passes;
        $branch['total']['incomplete_attempt_count'] += $incompleteAttempts;
        $branch['total']['legacy_incomplete_attempt_count'] = ($branch['total']['legacy_incomplete_attempt_count'] ?? 0) + $incompleteAttempts;
        if (!isset($branch['technicians'][$personKey])) {
            $branch['technicians'][$personKey] = [
                'user_id' => $row['user_id'] ?? null,
                'employee_id' => (string)($row['employee_id'] ?? ''),
                'display_name' => (string)($row['display_name'] ?? ''),
                'email' => (string)($row['email'] ?? ''),
                'cells' => [],
                'total' => ['pass_count' => 0, 'attempt_count' => 0, 'recorded_practice_count' => 0, 'historical_pass_count' => 0, 'incomplete_attempt_count' => 0],
            ];
        }
        $technician =& $branch['technicians'][$personKey];
        $technician['cells'][$labId] = [
            'submitted_attempt_count' => $submittedAttempts,
            'pass_count' => $passes,
            'attempt_count' => $attempts,
            'rate_eligible_attempt_count' => $attempts,
            'recorded_practice_count' => $recordedPractices,
            'historical_pass_count' => $historicalPasses,
            'passed_eligible_attempt_count' => $passes,
            'incomplete_attempt_count' => $incompleteAttempts,
            'legacy_incomplete_attempt_count' => $incompleteAttempts,
            'pass_rate' => $attempts ? round(100 * $passes / $attempts, 2) : null,
        ];
        $technician['total']['submitted_attempt_count'] = ($technician['total']['submitted_attempt_count'] ?? 0) + $submittedAttempts;
        $technician['total']['pass_count'] += $passes;
        $technician['total']['attempt_count'] += $attempts;
        $technician['total']['rate_eligible_attempt_count'] = ($technician['total']['rate_eligible_attempt_count'] ?? 0) + $attempts;
        $technician['total']['recorded_practice_count'] += $recordedPractices;
        $technician['total']['historical_pass_count'] += $historicalPasses;
        $technician['total']['passed_eligible_attempt_count'] = ($technician['total']['passed_eligible_attempt_count'] ?? 0) + $passes;
        $technician['total']['incomplete_attempt_count'] += $incompleteAttempts;
        $technician['total']['legacy_incomplete_attempt_count'] = ($technician['total']['legacy_incomplete_attempt_count'] ?? 0) + $incompleteAttempts;
        unset($technician, $branch);
    }

    foreach ($regions as &$region) {
        foreach ($region['branches'] as &$branch) {
            foreach ($branch['cells'] as &$cell) {
                $cell['completion_rate'] = $cell['population_count']
                    ? round(100 * $cell['completed_count'] / $cell['population_count'], 2)
                    : null;
            }
            unset($cell);
            $branch['total']['completion_rate'] = $branch['total']['population_count']
                ? round(100 * $branch['total']['completed_count'] / $branch['total']['population_count'], 2)
                : null;
            foreach ($branch['technicians'] as &$technician) {
                $technician['total']['pass_rate'] = $technician['total']['attempt_count']
                    ? round(100 * $technician['total']['pass_count'] / $technician['total']['attempt_count'], 2)
                    : null;
            }
            unset($technician);
            $branch['technicians'] = array_values($branch['technicians']);
        }
        unset($branch);
        $region['branches'] = array_values($region['branches']);
    }
    unset($region);
    return ['regions' => array_values($regions)];
}

function dashboard_report_matrix(PDO $pdo, ?string $from, ?string $to, bool $includeBranchDrilldown = true, ?array $scope = null): array
{
    $branchDrilldown = ['regions' => []];

    $catalogRows = $pdo->query(
        'SELECT device.device_id, device.device_name, device.sort_order AS device_sort_order,
                lab.lab_id, lab.lab_name, lab.sort_order AS lab_sort_order
           FROM device_catalog device
           JOIN lab_catalog lab ON lab.device_id = device.device_id
          WHERE device.is_active = TRUE AND lab.is_active = TRUE
          ORDER BY device.sort_order, device.device_id, lab.sort_order, lab.lab_id'
    )->fetchAll();
    $groups = [];
    $labMetadata = [];
    foreach ($catalogRows as $row) {
        $deviceId = (string)$row['device_id'];
        if (!isset($groups[$deviceId])) {
            $groups[$deviceId] = [
                'device' => ['device_id' => $deviceId, 'name' => (string)$row['device_name']],
                'labs' => [],
            ];
        }
        $groups[$deviceId]['labs'][] = [
            'lab_id' => (string)$row['lab_id'],
            'name' => (string)$row['lab_name'],
        ];
        $labMetadata[(string)$row['lab_id']] = $row;
    }

    $isBranchScope = $scope !== null && strtoupper((string)($scope['data_scope'] ?? 'ALL')) === 'BRANCH';
    if ($includeBranchDrilldown) {
        // The analytics view needs technician details. Reuse its drill-down for
        // region or branch totals so the expensive detailed query still runs only once.
        $branchDrilldown = dashboard_report_branch_drilldown($pdo, $from, $to, array_keys($labMetadata), $scope);
        $rowsByRegionLab = [];
        foreach (($branchDrilldown['regions'] ?? []) as $region) {
            $regionMeta = $region['region'] ?? [];
            foreach (($region['branches'] ?? []) as $branch) {
                foreach (($branch['cells'] ?? []) as $labId => $cell) {
                    if (!isset($labMetadata[(string)$labId])) {
                        continue;
                    }
                    $catalog = $labMetadata[(string)$labId];
                    if ($isBranchScope) {
                        $unitCode = (string)($branch['unit_code'] ?? 'FTC');
                        $unitLabel = trim((string)($branch['name'] ?? '')) ?: $unitCode;
                        $key = (string)($branch['unit_id'] ?? '') . '|' . $unitCode . '|' . (string)$labId;
                        $rowRegionId = $branch['unit_id'] ?? null;
                        $rowRegionCode = $unitCode;
                        $rowRegionName = $unitLabel;
                        $rowDashboardGroup = null;
                    } else {
                        $key = (string)($regionMeta['region_id'] ?? '') . '|'
                            . (string)($regionMeta['code'] ?? '') . '|'
                            . (string)$labId;
                        $rowRegionId = $regionMeta['region_id'] ?? null;
                        $rowRegionCode = (string)($regionMeta['code'] ?? 'FTC');
                        $rowRegionName = (string)($regionMeta['name'] ?? 'FTC');
                        $rowDashboardGroup = $regionMeta['dashboard_group'] ?? null;
                    }
                    if (!isset($rowsByRegionLab[$key])) {
                        $rowsByRegionLab[$key] = [
                            'region_id' => $rowRegionId,
                            'region_code' => $rowRegionCode,
                            'region_name' => $rowRegionName,
                            'dashboard_group' => $rowDashboardGroup,
                            'branch_names' => [],
                            'device_id' => (string)$catalog['device_id'],
                            'device_name' => (string)$catalog['device_name'],
                            'device_sort_order' => (int)$catalog['device_sort_order'],
                            'lab_id' => (string)$catalog['lab_id'],
                            'lab_name' => (string)$catalog['lab_name'],
                            'lab_sort_order' => (int)$catalog['lab_sort_order'],
                            'population_count' => 0,
                            'attempted_count' => 0,
                            'completed_count' => 0,
                            'submitted_attempt_count' => 0,
                            'attempt_count' => 0,
                            'rate_eligible_attempt_count' => 0,
                            'recorded_practice_count' => 0,
                            'historical_pass_count' => 0,
                            'pass_count' => 0,
                            'passed_eligible_attempt_count' => 0,
                            'incomplete_attempt_count' => 0,
                            'legacy_incomplete_attempt_count' => 0,
                        ];
                    }
                    $aggregate =& $rowsByRegionLab[$key];
                    $branchName = trim((string)($branch['name'] ?? $branch['unit_code'] ?? ''));
                    if ($branchName !== '') {
                        $aggregate['branch_names'][$branchName] = true;
                    }
                    foreach (['population_count', 'attempted_count', 'completed_count', 'submitted_attempt_count', 'attempt_count', 'rate_eligible_attempt_count', 'recorded_practice_count', 'historical_pass_count', 'pass_count', 'passed_eligible_attempt_count', 'incomplete_attempt_count', 'legacy_incomplete_attempt_count'] as $metric) {
                        $aggregate[$metric] += (int)($cell[$metric] ?? 0);
                    }
                    unset($aggregate);
                }
            }
        }
        $rows = [];
        foreach ($rowsByRegionLab as $aggregate) {
            $branchNames = array_keys($aggregate['branch_names']);
            sort($branchNames, SORT_NATURAL | SORT_FLAG_CASE);
            unset($aggregate['branch_names']);
            $aggregate['branch_name'] = implode(', ', $branchNames);
            $aggregate['completion_rate'] = $aggregate['population_count']
                ? round(100 * $aggregate['completed_count'] / $aggregate['population_count'], 2)
                : null;
            $rows[] = $aggregate;
        }
    } else {
        $rows = dashboard_report_region_summary_rows($pdo, $from, $to, $scope);
        foreach ($rows as &$row) {
            $population = (int)($row['population_count'] ?? 0);
            $row['completion_rate'] = $population
                ? round(100 * (int)($row['completed_count'] ?? 0) / $population, 2)
                : null;
        }
        unset($row);
    }

    $regionRows = [];
    $grandCells = [];
    $grandTotal = ['population_count' => 0, 'attempted_count' => 0, 'completed_count' => 0, 'submitted_attempt_count' => 0, 'attempt_count' => 0, 'rate_eligible_attempt_count' => 0, 'recorded_practice_count' => 0, 'historical_pass_count' => 0, 'pass_count' => 0, 'passed_eligible_attempt_count' => 0, 'incomplete_attempt_count' => 0, 'legacy_incomplete_attempt_count' => 0];
    foreach ($rows as $row) {
        $regionKey = (string)($row['region_id'] ?? '') . '|' . (string)($row['region_code'] ?? '') . '|' . (string)$row['region_name'];
        if (!isset($regionRows[$regionKey])) {
            $regionRows[$regionKey] = [
                'region' => [
                    'region_id' => $row['region_id'] ?? null,
                    'code' => (string)$row['region_code'],
                    'name' => (string)$row['region_name'],
                    'dashboard_group' => $row['dashboard_group'] ?? null,
                    'branch_name' => $row['branch_name'] ?? null,
                ],
                'cells' => [],
                'total' => ['population_count' => 0, 'attempted_count' => 0, 'completed_count' => 0, 'submitted_attempt_count' => 0, 'attempt_count' => 0, 'rate_eligible_attempt_count' => 0, 'recorded_practice_count' => 0, 'historical_pass_count' => 0, 'pass_count' => 0, 'passed_eligible_attempt_count' => 0, 'incomplete_attempt_count' => 0, 'legacy_incomplete_attempt_count' => 0],
            ];
        }
        $cell = [
            'population_count' => (int)$row['population_count'],
            'attempted_count' => (int)$row['attempted_count'],
            'completed_count' => (int)$row['completed_count'],
            'submitted_attempt_count' => (int)$row['submitted_attempt_count'],
            'attempt_count' => (int)$row['attempt_count'],
            'rate_eligible_attempt_count' => (int)$row['rate_eligible_attempt_count'],
            'recorded_practice_count' => (int)$row['recorded_practice_count'],
            'historical_pass_count' => (int)$row['historical_pass_count'],
            'pass_count' => (int)$row['pass_count'],
            'passed_eligible_attempt_count' => (int)$row['passed_eligible_attempt_count'],
            'incomplete_attempt_count' => (int)$row['incomplete_attempt_count'],
            'legacy_incomplete_attempt_count' => (int)$row['legacy_incomplete_attempt_count'],
            'completion_rate' => $row['completion_rate'] === null ? null : (float)$row['completion_rate'],
        ];
        $labId = (string)$row['lab_id'];
        $regionRows[$regionKey]['cells'][$labId] = $cell;
        foreach (['population_count', 'attempted_count', 'completed_count', 'submitted_attempt_count', 'attempt_count', 'rate_eligible_attempt_count', 'recorded_practice_count', 'historical_pass_count', 'pass_count', 'passed_eligible_attempt_count', 'incomplete_attempt_count', 'legacy_incomplete_attempt_count'] as $metric) {
            $regionRows[$regionKey]['total'][$metric] += $cell[$metric];
            $grandTotal[$metric] += $cell[$metric];
            $grandCells[$labId][$metric] = ($grandCells[$labId][$metric] ?? 0) + $cell[$metric];
        }
    }
    foreach ($regionRows as &$regionRow) {
        $population = $regionRow['total']['population_count'];
        $regionRow['total']['completion_rate'] = $population
            ? round(100 * $regionRow['total']['completed_count'] / $population, 2)
            : null;
    }
    unset($regionRow);
    foreach ($grandCells as &$cell) {
        $cell['completion_rate'] = $cell['population_count']
            ? round(100 * $cell['completed_count'] / $cell['population_count'], 2)
            : null;
    }
    unset($cell);
    $grandTotal['completion_rate'] = $grandTotal['population_count']
        ? round(100 * $grandTotal['completed_count'] / $grandTotal['population_count'], 2)
        : null;

    return [
        'device_groups' => array_values($groups),
        'rows' => array_values($regionRows),
        'branch_drilldown' => $includeBranchDrilldown ? $branchDrilldown : ['regions' => []],
        'grand_total' => ['cells' => $grandCells, 'total' => $grandTotal],
        'data_quality' => [
            'location_source' => 'current_roster',
            'scope' => 'all_active_technicians_x_active_labs',
            'submitted_attempt_count' => (int)($grandTotal['submitted_attempt_count'] ?? 0),
            'rate_eligible_attempt_count' => (int)($grandTotal['rate_eligible_attempt_count'] ?? 0),
            'recorded_practice_count' => (int)($grandTotal['recorded_practice_count'] ?? 0),
            'historical_pass_count' => (int)($grandTotal['historical_pass_count'] ?? 0),
            'passed_eligible_attempt_count' => (int)($grandTotal['passed_eligible_attempt_count'] ?? 0),
            'legacy_incomplete_attempt_count' => (int)($grandTotal['legacy_incomplete_attempt_count'] ?? 0),
            'incomplete_attempt_count' => (int)($grandTotal['incomplete_attempt_count'] ?? 0),
            'incomplete_attempt_policy' => 'completion_evidence_only_excluded_from_attempt_rates',
        ],
    ];
}

function dashboard_report_payload(PDO $pdo, array $query, ?array $rbacScope = null): array
{
    $cohort = trim((string)($query['cohort'] ?? 'assigned_as_of_period_end'));
    if ($cohort !== 'assigned_as_of_period_end') {
        throw new InvalidArgumentException('Unsupported dashboard report cohort.');
    }
    $scope = trim((string)($query['scope'] ?? 'period'));
    if (!in_array($scope, ['period', 'lifetime'], true)) {
        throw new InvalidArgumentException('Unsupported dashboard report scope.');
    }
    $appTimezoneName = function_exists('normalize_app_timezone') && function_exists('env_value')
        ? normalize_app_timezone(env_value('APP_TIMEZONE'))
        : 'Asia/Ho_Chi_Minh';
    $appTimezone = new DateTimeZone($appTimezoneName);
    $today = new DateTimeImmutable('today', $appTimezone);
    $defaultStart = $today->modify('first day of this month');
    $defaultEnd = $today;
    $from = $scope === 'lifetime' ? null : dashboard_report_parse_date($query['from'] ?? null, $defaultStart);
    $to = $scope === 'lifetime' ? null : dashboard_report_parse_date($query['to'] ?? null, $defaultEnd);
    if ($from !== null && $to !== null && $to < $from) {
        throw new InvalidArgumentException('Dashboard report end date must not be before start date.');
    }

    $includeBranchDrilldown = !array_key_exists('include_branch_drilldown', $query)
        || filter_var($query['include_branch_drilldown'], FILTER_VALIDATE_BOOLEAN);
    $section = trim((string)($query['section'] ?? 'full'));
    if (!in_array($section, ['full', 'summary', 'trends', 'matrix'], true)) {
        throw new InvalidArgumentException('Unsupported dashboard report section.');
    }
    $periodMode = trim((string)($query['period_mode'] ?? ''));
    if (!in_array($periodMode, ['', 'month', 'week', 'day'], true)) {
        throw new InvalidArgumentException('Unsupported dashboard report period mode.');
    }
    if ($periodMode === 'day' && $from !== null && $to !== null) {
        $daySpan = (int)$from->diff($to)->format('%a') + 1;
        if ($daySpan > 366) {
            throw new InvalidArgumentException('Dashboard daily report range must not exceed 366 days.');
        }
    }
    $trendYearRaw = trim((string)($query['trend_year'] ?? ''));
    $trendYear = null;
    if ($trendYearRaw !== '') {
        if (!preg_match('/^\d{4}$/', $trendYearRaw)) {
            throw new InvalidArgumentException('Invalid dashboard report trend year.');
        }
        $trendYear = (int)$trendYearRaw;
        if ($trendYear < 2000 || $trendYear > 2100) {
            throw new InvalidArgumentException('Invalid dashboard report trend year.');
        }
    }
    $includeSummary = in_array($section, ['full', 'summary'], true);
    $includeTrends = in_array($section, ['full', 'trends'], true);
    $includeMatrix = in_array($section, ['full', 'matrix'], true);
    $reportStartYear = $scope === 'lifetime' ? (int)$today->format('Y') : (int)$from->format('Y');
    $reportEndYear = $scope === 'lifetime' ? $reportStartYear : (int)$to->format('Y');
    $trendStartYear = $trendYear ?? $reportStartYear;
    $trendEndYear = $trendYear ?? $reportEndYear;

    $current = null;
    $previous = null;
    $lifetime = null;
    if ($includeSummary) {
        if ($scope === 'lifetime') {
            $current = dashboard_report_metric($pdo, null, null, $rbacScope);
            $previous = $current;
            $lifetime = $current;
        } else {
            $previousEndDefault = $from->modify('-1 day');
            $periodLength = (int)$from->diff($to)->format('%a');
            $previousStartDefault = $previousEndDefault->modify('-' . $periodLength . ' days');
            $compareFrom = dashboard_report_parse_date($query['compare_from'] ?? null, $previousStartDefault);
            $compareTo = dashboard_report_parse_date($query['compare_to'] ?? null, $previousEndDefault);
            $summaryMetrics = dashboard_report_summary_metrics(
                $pdo,
                $from->format('Y-m-d'),
                $to->format('Y-m-d'),
                $compareFrom->format('Y-m-d'),
                $compareTo->format('Y-m-d'),
                $rbacScope
            );
            $current = $summaryMetrics['current'];
            $previous = $summaryMetrics['previous'];
            $lifetime = $summaryMetrics['lifetime'];
        }
    }
    $monthly = $includeTrends ? dashboard_report_monthly($pdo, $trendStartYear, $trendEndYear, $rbacScope) : [];
    $monthlyRegions = $includeTrends ? dashboard_report_monthly_regions($pdo, $trendStartYear, $trendEndYear, $rbacScope) : [];
    $weeklyMondayStr = trim((string)($query['week_monday'] ?? ''));
    if ($weeklyMondayStr !== '') {
        $weekMondayDate = dashboard_report_parse_date($weeklyMondayStr, $today->modify('monday this week'));
        $weekSundayDate = $weekMondayDate->modify('+6 days');
    } elseif ($from !== null && $to !== null && (int)$from->diff($to)->format('%a') === 6) {
        $weekMondayDate = $from;
        $weekSundayDate = $to;
    } else {
        $weekMondayDate = $today->modify('monday this week');
        $weekSundayDate = $weekMondayDate->modify('+6 days');
    }
    $weeklyRegions = [];
    $dailyRegions = [];
    $dailyPeriod = null;
    if ($includeTrends) {
        if ($periodMode === 'day' && $from !== null && $to !== null) {
            $dailyRegions = dashboard_report_daily_regions(
                $pdo,
                $from->format('Y-m-d'),
                $to->format('Y-m-d'),
                $rbacScope
            );
            $dailyPeriod = [
                'from' => $from->format('Y-m-d'),
                'to' => $to->format('Y-m-d'),
            ];
        } elseif ($periodMode === 'week' || $periodMode === '') {
            $weeklyRegions = dashboard_report_weekly_regions(
                $pdo,
                $weekMondayDate->format('Y-m-d'),
                $weekSundayDate->format('Y-m-d'),
                $rbacScope
            );
            $dailyRegions = $weeklyRegions;
            $dailyPeriod = [
                'from' => $weekMondayDate->format('Y-m-d'),
                'to' => $weekSundayDate->format('Y-m-d'),
            ];
        }
    }
    $matrix = $includeMatrix
        ? dashboard_report_matrix(
            $pdo,
            $from?->format('Y-m-d'),
            $to?->format('Y-m-d'),
            $includeBranchDrilldown,
            $rbacScope
        )
        : null;

    return [
        'meta' => [
            'source' => 'database',
            'section' => $section,
            'scope' => $scope,
            'scope_info' => $rbacScope !== null ? [
                'role_code' => $rbacScope['role_code'] ?? null,
                'data_scope' => $rbacScope['data_scope'] ?? 'ALL',
                'grouping' => strtoupper((string)($rbacScope['data_scope'] ?? 'ALL')) === 'BRANCH' ? 'branch' : 'region',
                'label' => $rbacScope['label'] ?? 'Toàn quốc (TINPNC + SOC + FTC)',
                'region_codes' => $rbacScope['region_codes'] ?? [],
                'unit_codes' => $rbacScope['unit_codes'] ?? [],
            ] : null,
            'period_mode' => $periodMode !== '' ? $periodMode : 'month',
            'trend_year' => $trendYear,
            'cohort' => 'assigned_as_of_period_end',
            'metric_semantics' => [
                'assigned_count' => 'KTV-lab assignments effective at the period end.',
                'attempt_metrics' => 'Recorded practice combines rate-eligible attempts with mapped historical passed results.',
                'recorded_practice_count' => 'Displayed recorded-practice count: rate-eligible attempts plus mapped Firebase historical passed results.',
                'historical_pass_count' => 'Mapped Firebase passed results used as completion evidence and displayed activity, but excluded from attempt-based rates.',
                'submitted_attempt_count' => 'Audit-only count of submitted practice attempts mapped to the active V2 lab catalog, including incomplete imported legacy attempts.',
                'rate_eligible_attempt_count' => 'Official practice-attempt count: attempts with a recorded result and complete attempt-sequence evidence; this is also the pass-rate denominator.',
                'passed_eligible_attempt_count' => 'Passed practice attempts with complete attempt-sequence evidence; this is the pass-rate numerator.',
                'legacy_incomplete_attempt_count' => 'Audit count of practice rows lacking complete attempt-sequence evidence.',
                'completion_metrics' => 'Cumulative passed KTV-lab outcomes through period end, including mapped historical passed evidence.',
                'pass_rate' => 'Passed practice attempts divided by graded practice attempts with complete attempt evidence in the selected period.',
                'first_try_rate' => 'Passed assignments whose first recorded passing attempt is attempt 1, divided by passed assignments with reliable attempt-number evidence.',
                'region_matrix' => 'All active technicians in the current region roster are in scope for every active lab; sessions do not require an assignment.',
            ],
            'data_quality' => $matrix['data_quality'] ?? [],
            'includes_branch_drilldown' => $includeMatrix && $includeBranchDrilldown,
            'period' => [
                'from' => $from?->format('Y-m-d'),
                'to' => $to?->format('Y-m-d'),
                'label' => $scope === 'lifetime'
                    ? 'Dữ liệu lũy kế'
                    : $from->format('d/m/Y') . ' – ' . $to->format('d/m/Y'),
            ],
            'generated_at' => (new DateTimeImmutable('now', $appTimezone))->format(DATE_ATOM),
        ],
        'summary' => $includeSummary ? ['current' => $current, 'previous' => $previous, 'lifetime' => $lifetime] : null,
        'monthly' => $monthly,
        'monthly_regions' => $monthlyRegions,
        'weekly_regions' => $weeklyRegions,
        'weekly_period' => [
            'monday' => $weekMondayDate->format('Y-m-d'),
            'sunday' => $weekSundayDate->format('Y-m-d'),
        ],
        'daily_regions' => $dailyRegions,
        'daily_period' => $dailyPeriod,
        'matrix' => $matrix,
    ];
}
